import "server-only";
import type { AiConfig } from "@/lib/ai/config";
import {
  createChatCompletionText,
  type ChatClient,
} from "@/lib/ai/providers/chat-completions";
import { createOpenAISdkClient } from "@/lib/ai/providers/openai-sdk";
import type { AiProvider, ProviderRequest } from "@/lib/ai/providers/types";

export const DEEPSEEK_BASE_URL = "https://api.deepseek.com";

/**
 * DeepSeek через OpenAI SDK, Chat Completions.
 *
 * Есть только «JSON Output» (`response_format: {type: "json_object"}`): он гарантирует синтаксис JSON,
 * но не схему. Форму ответа держат общий системный промпт (в нём есть слово «JSON» и пример структуры,
 * как требует документация DeepSeek) и обязательная Zod-валидация. Пустой ответ и finish_reason=length
 * считаются ошибками.
 */
export class DeepSeekProvider implements AiProvider {
  readonly name = "deepseek" as const;
  private readonly client: ChatClient;
  private readonly model: string;

  constructor(config: AiConfig, deps: { client?: ChatClient; fetch?: typeof fetch } = {}) {
    this.model = config.model;
    this.client =
      deps.client ??
      createOpenAISdkClient({
        apiKey: config.apiKey,
        baseURL: DEEPSEEK_BASE_URL,
        timeoutMs: config.timeoutMs,
        fetch: deps.fetch,
      });
  }

  generate(request: ProviderRequest): Promise<string> {
    return createChatCompletionText(
      this.client,
      this.name,
      { model: this.model, responseFormat: { type: "json_object" } },
      request,
    );
  }
}
