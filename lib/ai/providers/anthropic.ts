import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { Message } from "@anthropic-ai/sdk/resources/messages/messages";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { AiConfig } from "@/lib/ai/config";
import { MeetingAiError } from "@/lib/ai/errors";
import { MAX_OUTPUT_TOKENS, type AiProvider, type ProviderRequest } from "@/lib/ai/providers/types";
import { modelOutputSchema } from "@/lib/validation/meeting";

export type AnthropicClient = Pick<Anthropic, "messages">;

type JsonOutputFormat = { type: "json_schema"; schema: Record<string, unknown> };

let cachedFormat: JsonOutputFormat | undefined;

/** Модели, о которых уже предупредили (одно предупреждение на процесс). */
const warnedModels = new Set<string>();

/** Только для тестов. */
export function resetAnthropicFallbackWarnings(): void {
  warnedModels.clear();
}

/**
 * Схема для output_config.format строится из общей Zod-схемы помощником SDK: он приводит её к подмножеству,
 * понятному API (additionalProperties: false, без неподдерживаемых ограничений). Передаём только `type`
 * и `schema`: функция `parse` помощника не нужна, разбор выполняет lib/ai/parse-result.ts.
 */
function structuredOutputFormat(): JsonOutputFormat {
  cachedFormat ??= { type: "json_schema", schema: zodOutputFormat(modelOutputSchema).schema };
  return cachedFormat;
}

/**
 * Ответ 400 вида «эта модель/запрос не поддерживает structured outputs». Различия между
 * моделями Anthropic учитываем реактивно: подтверждённого списка моделей без поддержки
 * у нас нет, поэтому сначала пробуем строгий режим, а при ЯВНОМ отказе API — один раз
 * повторяем запрос без output_config.
 */
function isStructuredOutputRejection(error: unknown): boolean {
  return (
    error instanceof Anthropic.APIError &&
    error.status === 400 &&
    /output_config|structured[\s_-]*output|json_schema|output_format/i.test(error.message)
  );
}

export function extractMessageText(message: Message): string {
  switch (message.stop_reason) {
    case "refusal":
      throw new MeetingAiError("refused", { provider: "anthropic" });
    case "max_tokens":
    case "model_context_window_exceeded":
      // Ответ оборван на лимите: он может не соответствовать схеме.
      throw new MeetingAiError("incomplete", { provider: "anthropic" });
    case "end_turn":
    case "stop_sequence":
      break;
    default:
      // tool_use / pause_turn / null: инструменты не передаются, такой ответ — сбой.
      throw new MeetingAiError("invalid_output", {
        provider: "anthropic",
        detail: `stop_reason=${String(message.stop_reason)}`,
      });
  }

  const text = message.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");
  if (text.trim().length === 0) {
    throw new MeetingAiError("invalid_output", { provider: "anthropic", detail: "пустой ответ модели" });
  }
  return text;
}

/**
 * Anthropic Claude: официальный SDK, Messages API. Системный промпт идёт в `system`, расшифровка в
 * сообщении пользователя; формат — через `output_config.format`. Без tools и prefill (prefill
 * несовместим с JSON outputs).
 */
export class AnthropicProvider implements AiProvider {
  readonly name = "anthropic" as const;
  private readonly client: AnthropicClient;
  private readonly model: string;
  /**
   * API уже ответил, что не принимает output_config для этой модели. Запоминаем на время жизни
   * адаптера (он один на все повторы запроса), чтобы повторы не «зондировали» строгий режим заново.
   */
  private structuredRejected = false;

  constructor(config: AiConfig, deps: { client?: AnthropicClient; fetch?: typeof fetch } = {}) {
    this.model = config.model;
    this.client =
      deps.client ??
      new Anthropic({
        apiKey: config.apiKey,
        maxRetries: 0,
        timeout: config.timeoutMs,
        ...(deps.fetch ? { fetch: deps.fetch } : {}),
      });
  }

  async generate(request: ProviderRequest): Promise<string> {
    if (!this.structuredRejected) {
      try {
        return extractMessageText(await this.create(request, true));
      } catch (error) {
        if (!isStructuredOutputRejection(error)) throw error;
        this.structuredRejected = true;
        this.warnAboutFallback();
      }
    }
    // Единственный запасной путь: JSON по инструкции промпта + обязательная Zod-валидация выше по стеку.
    return extractMessageText(await this.create(request, false));
  }

  /** Деградацию нельзя делать тихой: без строгой схемы выше доля невалидных ответов. */
  private warnAboutFallback(): void {
    if (warnedModels.has(this.model)) return;
    warnedModels.add(this.model);
    console.warn(
      "[anthropic] API не принял output_config (structured outputs); используется JSON по инструкции промпта с проверкой Zod. Проверьте ANTHROPIC_MODEL.",
      { model: this.model },
    );
  }

  private create({ system, user, signal, timeoutMs }: ProviderRequest, structured: boolean): Promise<Message> {
    return this.client.messages.create(
      {
        model: this.model,
        max_tokens: MAX_OUTPUT_TOKENS,
        system,
        messages: [{ role: "user", content: user }],
        ...(structured ? { output_config: { format: structuredOutputFormat() } } : {}),
      },
      { signal, timeout: timeoutMs, maxRetries: 0 },
    );
  }
}
