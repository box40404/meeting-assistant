import "server-only";
import { MeetingAiError } from "@/lib/ai/errors";
import { AI_PROVIDERS, type AiProviderName } from "@/lib/ai/providers/types";

export type AiConfig = {
  provider: AiProviderName;
  apiKey: string;
  model: string;
  timeoutMs: number;
};

/** Провайдер по умолчанию: развёртывания, где заданы только OPENAI_*, работают без изменений. */
export const DEFAULT_AI_PROVIDER: AiProviderName = "openai";

const DEFAULT_TIMEOUT_MS = 90_000;
/** Потолок: должен оставаться меньше `maxDuration` Route Handler (120 с) и клиентского таймаута (125 с). */
export const MAX_TIMEOUT_MS = 110_000;

export const PROVIDER_ENV: Record<AiProviderName, { apiKey: string; model: string }> = {
  openai: { apiKey: "OPENAI_API_KEY", model: "OPENAI_MODEL" },
  google: { apiKey: "GOOGLE_API_KEY", model: "GOOGLE_MODEL" },
  deepseek: { apiKey: "DEEPSEEK_API_KEY", model: "DEEPSEEK_MODEL" },
  anthropic: { apiKey: "ANTHROPIC_API_KEY", model: "ANTHROPIC_MODEL" },
};

const nonEmpty = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};

export function resolveProvider(raw: string | undefined): AiProviderName {
  const value = nonEmpty(raw)?.toLowerCase();
  if (value === undefined) return DEFAULT_AI_PROVIDER;
  const known = AI_PROVIDERS.find((name) => name === value);
  if (known) return known;
  // Само значение в лог не выводим: по ошибке туда могли вставить секрет.
  throw new MeetingAiError("not_configured", {
    detail: `AI_PROVIDER содержит неподдерживаемое значение; допустимо: ${AI_PROVIDERS.join(", ")}`,
  });
}

/**
 * Читает настройки из окружения при каждом вызове (а не при импорте), чтобы
 * отсутствие ключа превращалось в обработанную ошибку, а не в падение сборки.
 *
 * Нужны только ключ и модель АКТИВНОГО провайдера: переменные остальных не читаются.
 * Модель намеренно не имеет значения по умолчанию в коде: её выбирает <PROVIDER>_MODEL.
 */
export function readAiConfig(env: NodeJS.ProcessEnv = process.env): AiConfig {
  const provider = resolveProvider(env.AI_PROVIDER);
  const names = PROVIDER_ENV[provider];

  const apiKey = nonEmpty(env[names.apiKey]);
  if (!apiKey) {
    throw new MeetingAiError("not_configured", { provider, detail: `не задана переменная ${names.apiKey}` });
  }
  const model = nonEmpty(env[names.model]);
  if (!model) {
    throw new MeetingAiError("not_configured", { provider, detail: `не задана переменная ${names.model}` });
  }

  // AI_TIMEOUT_MS — основной параметр; OPENAI_TIMEOUT_MS поддерживается как прежнее имя.
  const parsedTimeout = Number(nonEmpty(env.AI_TIMEOUT_MS) ?? nonEmpty(env.OPENAI_TIMEOUT_MS));
  const timeoutMs =
    Number.isFinite(parsedTimeout) && parsedTimeout >= 1_000
      ? Math.min(parsedTimeout, MAX_TIMEOUT_MS)
      : DEFAULT_TIMEOUT_MS;

  return { provider, apiKey, model, timeoutMs };
}
