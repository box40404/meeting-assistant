import "server-only";
import type { AiConfig } from "@/lib/ai/config";
import { buildGeminiResponseSchema } from "@/lib/ai/json-schema";
import {
  createChatCompletionText,
  type ChatClient,
} from "@/lib/ai/providers/chat-completions";
import { createOpenAISdkClient } from "@/lib/ai/providers/openai-sdk";
import {
  STRUCTURED_OUTPUT_NAME,
  type AiProvider,
  type ProviderRequest,
} from "@/lib/ai/providers/types";

export const GOOGLE_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/";

/**
 * Gemini через OpenAI SDK, Chat Completions. Структурированный вывод — `response_format: json_schema`
 * (документированный Google способ) со схемой из общей Zod-схемы. Gemini гарантирует синтаксис JSON,
 * но не прикладные правила, поэтому общая Zod-валидация обязательна.
 */
export class GoogleProvider implements AiProvider {
  readonly name = "google" as const;
  private readonly client: ChatClient;
  private readonly model: string;

  constructor(config: AiConfig, deps: { client?: ChatClient; fetch?: typeof fetch } = {}) {
    this.model = config.model;
    this.client =
      deps.client ??
      createOpenAISdkClient({
        apiKey: config.apiKey,
        baseURL: GOOGLE_BASE_URL,
        timeoutMs: config.timeoutMs,
        fetch: deps.fetch,
      });
  }

  generate(request: ProviderRequest): Promise<string> {
    return createChatCompletionText(
      this.client,
      this.name,
      {
        model: this.model,
        responseFormat: {
          type: "json_schema",
          json_schema: { name: STRUCTURED_OUTPUT_NAME, strict: true, schema: buildGeminiResponseSchema() },
        },
      },
      request,
    );
  }
}
