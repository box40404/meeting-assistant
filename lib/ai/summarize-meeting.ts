import "server-only";
import type { Response as ModelResponse } from "openai/resources/responses/responses";
import { readAiConfig } from "@/lib/ai/config";
import { parseMeetingResultText } from "@/lib/ai/parse-result";
import { SYSTEM_INSTRUCTIONS, buildUserInput } from "@/lib/ai/prompt";
import { extractResponsesText } from "@/lib/ai/providers/openai";
import { createProvider, type ProviderDeps } from "@/lib/ai/providers/factory";
import type { AiProvider } from "@/lib/ai/providers/types";
import { runWithRetry, type RetryOptions } from "@/lib/ai/retry";
import type { MeetingResult } from "@/types/meeting";

export type SummarizeOptions = ProviderDeps & {
  signal?: AbortSignal;
  /** Готовый адаптер вместо создаваемого из окружения — для тестов оркестрации. */
  provider?: AiProvider;
  /** Подмена паузы/случайности/числа повторов — для быстрых детерминированных тестов. */
  retry?: Pick<RetryOptions, "sleep" | "random" | "now" | "maxRetries">;
};

/**
 * Единая точка вызова модели и общая для всех провайдеров логика: конфигурация → промпт → адаптер
 * (ограниченные повторы в рамках общего срока) → разбор JSON → Zod. Возвращает проверенный
 * результат или бросает MeetingAiError.
 */
export async function summarizeMeeting(
  transcript: string,
  options: SummarizeOptions = {},
): Promise<MeetingResult> {
  const config = readAiConfig();
  const provider = options.provider ?? createProvider(config, options);
  const user = buildUserInput(transcript, crypto.randomUUID());

  const text = await runWithRetry(
    (signal) => provider.generate({ system: SYSTEM_INSTRUCTIONS, user, signal, timeoutMs: config.timeoutMs }),
    { timeoutMs: config.timeoutMs, signal: options.signal, provider: provider.name, ...options.retry },
  );

  return parseMeetingResultText(text, provider.name);
}

/** Превращает ответ OpenAI Responses API в проверенный MeetingResult (сохранено для обратной совместимости). */
export function parseModelResponse(response: ModelResponse): MeetingResult {
  return parseMeetingResultText(extractResponsesText(response), "openai");
}
