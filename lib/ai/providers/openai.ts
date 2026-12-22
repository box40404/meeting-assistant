import "server-only";
import type OpenAI from "openai";
import type { Response as ModelResponse } from "openai/resources/responses/responses";
import { zodTextFormat } from "openai/helpers/zod";
import type { AiConfig } from "@/lib/ai/config";
import { MeetingAiError } from "@/lib/ai/errors";
import { createOpenAISdkClient } from "@/lib/ai/providers/openai-sdk";
import {
  MAX_OUTPUT_TOKENS,
  STRUCTURED_OUTPUT_NAME,
  type AiProvider,
  type ProviderRequest,
} from "@/lib/ai/providers/types";
import { modelOutputSchema } from "@/lib/validation/meeting";

export type ResponsesClient = Pick<OpenAI, "responses">;

/** Достаёт текст из ответа Responses API; отказ, неполный и пустой ответы — ошибки, а не «успех». */
export function extractResponsesText(response: ModelResponse): string {
  if (response.status === "incomplete") {
    throw new MeetingAiError("incomplete", { provider: "openai" });
  }
  if (response.status === "failed" || response.status === "cancelled") {
    throw new MeetingAiError("upstream_error", { provider: "openai" });
  }

  let text = "";
  for (const item of response.output) {
    if (item.type !== "message") continue;
    for (const part of item.content) {
      if (part.type === "refusal") {
        throw new MeetingAiError("refused", { provider: "openai" });
      }
      if (part.type === "output_text") {
        text += part.text;
      }
    }
  }

  if (text.trim().length === 0) {
    throw new MeetingAiError("invalid_output", { provider: "openai" });
  }
  return text;
}

/** OpenAI: Responses API + Structured Outputs (strict JSON Schema из Zod-схемы). */
export class OpenAIProvider implements AiProvider {
  readonly name = "openai" as const;
  private readonly client: ResponsesClient;
  private readonly model: string;

  constructor(config: AiConfig, deps: { client?: ResponsesClient; fetch?: typeof fetch } = {}) {
    this.model = config.model;
    this.client =
      deps.client ??
      createOpenAISdkClient({ apiKey: config.apiKey, timeoutMs: config.timeoutMs, fetch: deps.fetch });
  }

  async generate({ system, user, signal, timeoutMs }: ProviderRequest): Promise<string> {
    const response = await this.client.responses.create(
      {
        model: this.model,
        instructions: system,
        input: user,
        text: { format: zodTextFormat(modelOutputSchema, STRUCTURED_OUTPUT_NAME) },
        max_output_tokens: MAX_OUTPUT_TOKENS,
        // Не просим провайдера сохранять ответ: расшифровки могут быть конфиденциальными.
        store: false,
      },
      { signal, timeout: timeoutMs, maxRetries: 0 },
    );
    return extractResponsesText(response);
  }
}
