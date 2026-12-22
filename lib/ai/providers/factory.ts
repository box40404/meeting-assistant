import "server-only";
import type { AiConfig } from "@/lib/ai/config";
import { MeetingAiError } from "@/lib/ai/errors";
import { AnthropicProvider, type AnthropicClient } from "@/lib/ai/providers/anthropic";
import { DeepSeekProvider } from "@/lib/ai/providers/deepseek";
import { GoogleProvider } from "@/lib/ai/providers/google";
import { OpenAIProvider } from "@/lib/ai/providers/openai";
import type { ChatClient } from "@/lib/ai/providers/chat-completions";
import type { ResponsesClient } from "@/lib/ai/providers/openai";
import type { AiProvider } from "@/lib/ai/providers/types";

/** Подмена зависимостей — для тестов. В обычной работе клиенты создаются из конфигурации. */
export type ProviderDeps = {
  /** Клиент OpenAI SDK (для openai: `responses`, для google/deepseek: `chat`). */
  client?: Partial<ResponsesClient & ChatClient>;
  anthropicClient?: AnthropicClient;
  /** Подмена fetch: позволяет проверять реальные HTTP-запросы SDK без сети. */
  fetch?: typeof fetch;
};

/**
 * Создаёт адаптер активного провайдера. Всегда ровно один: автоматического
 * переключения на другого провайдера при ошибках нет и быть не должно.
 */
export function createProvider(config: AiConfig, deps: ProviderDeps = {}): AiProvider {
  const { client, anthropicClient, fetch: fetchImpl } = deps;
  switch (config.provider) {
    case "openai":
      return new OpenAIProvider(config, {
        client: client?.responses ? { responses: client.responses } : undefined,
        fetch: fetchImpl,
      });
    case "google":
      return new GoogleProvider(config, { client: client?.chat ? { chat: client.chat } : undefined, fetch: fetchImpl });
    case "deepseek":
      return new DeepSeekProvider(config, { client: client?.chat ? { chat: client.chat } : undefined, fetch: fetchImpl });
    case "anthropic":
      return new AnthropicProvider(config, { client: anthropicClient, fetch: fetchImpl });
    default: {
      const exhaustive: never = config.provider;
      throw new MeetingAiError("not_configured", { detail: `неизвестный провайдер: ${String(exhaustive)}` });
    }
  }
}
