import "server-only";
import OpenAI from "openai";

/**
 * Создаёт клиент OpenAI SDK. Им пользуются три провайдера (OpenAI, Gemini, DeepSeek),
 * поэтому настройки безопасности собраны в одном месте:
 *  - maxRetries: 0 — повторы выполняет lib/ai/retry.ts (единая политика и общий срок);
 *  - organization/project: null — SDK иначе подставил бы OPENAI_ORG_ID / OPENAI_PROJECT_ID
 *    из окружения и отправил бы их в заголовках стороннему API (Google, DeepSeek);
 *  - baseURL для Google/DeepSeek задаётся явно и перекрывает OPENAI_BASE_URL.
 */
export function createOpenAISdkClient(options: {
  apiKey: string;
  baseURL?: string;
  timeoutMs: number;
  fetch?: typeof fetch;
}): OpenAI {
  return new OpenAI({
    apiKey: options.apiKey,
    ...(options.baseURL ? { baseURL: options.baseURL } : {}),
    organization: options.baseURL ? null : undefined,
    project: options.baseURL ? null : undefined,
    maxRetries: 0,
    timeout: options.timeoutMs,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
}
