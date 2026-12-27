import "server-only";
import type { AiConfig } from "@/lib/ai/config";
import { MeetingAiError } from "@/lib/ai/errors";
import { AnthropicProvider } from "@/lib/ai/providers/anthropic";
import { DeepSeekProvider } from "@/lib/ai/providers/deepseek";
import { GoogleProvider } from "@/lib/ai/providers/google";
import { OpenAIProvider } from "@/lib/ai/providers/openai";
import type { AiProvider } from "@/lib/ai/providers/types";

export type ProviderDeps = {
  /** Подмена fetch: позволяет проверять реальные HTTP-запросы SDK без сети. */
  fetch?: typeof fetch;
};

/**
 * Создаёт адаптер активного провайдера. Всегда ровно один: автоматического
 * переключения на другого провайдера при ошибках нет и быть не должно.
 */
export function createProvider(config: AiConfig, deps: ProviderDeps = {}): AiProvider {
  switch (config.provider) {
    case "openai":
      return new OpenAIProvider(config, deps);
    case "google":
      return new GoogleProvider(config, deps);
    case "deepseek":
      return new DeepSeekProvider(config, deps);
    case "anthropic":
      return new AnthropicProvider(config, deps);
    default: {
      const exhaustive: never = config.provider;
      throw new MeetingAiError("not_configured", { detail: `неизвестный провайдер: ${String(exhaustive)}` });
    }
  }
}
