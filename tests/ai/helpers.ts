import { vi } from "vitest";
import type { AiConfig } from "@/lib/ai/config";
import type { AiProviderName } from "@/lib/ai/providers/types";

export const KEYS: Record<AiProviderName, string> = {
  openai: "sk-openai-TEST-KEY-123",
  google: "AIza-google-TEST-KEY-456",
  deepseek: "sk-deepseek-TEST-KEY-789",
  anthropic: "sk-ant-TEST-KEY-abc",
};

export const MODELS: Record<AiProviderName, string> = {
  openai: "openai-test-model",
  google: "gemini-test-model",
  deepseek: "deepseek-test-model",
  anthropic: "claude-test-model",
};

export const HOSTS: Record<AiProviderName, string> = {
  openai: "api.openai.com",
  google: "generativelanguage.googleapis.com",
  deepseek: "api.deepseek.com",
  anthropic: "api.anthropic.com",
};

export const PROVIDERS: AiProviderName[] = ["openai", "google", "deepseek", "anthropic"];

export const config = (provider: AiProviderName, extra: Partial<AiConfig> = {}): AiConfig => ({
  provider,
  apiKey: KEYS[provider],
  model: MODELS[provider],
  timeoutMs: 90_000,
  ...extra,
});

export function stubAllProviderEnv(active: AiProviderName, extra: Record<string, string> = {}) {
  vi.stubEnv("AI_PROVIDER", active);
  vi.stubEnv("AI_TIMEOUT_MS", "");
  vi.stubEnv("OPENAI_TIMEOUT_MS", "");
  vi.stubEnv("OPENAI_API_KEY", KEYS.openai);
  vi.stubEnv("OPENAI_MODEL", MODELS.openai);
  vi.stubEnv("GOOGLE_API_KEY", KEYS.google);
  vi.stubEnv("GOOGLE_MODEL", MODELS.google);
  vi.stubEnv("DEEPSEEK_API_KEY", KEYS.deepseek);
  vi.stubEnv("DEEPSEEK_MODEL", MODELS.deepseek);
  vi.stubEnv("ANTHROPIC_API_KEY", KEYS.anthropic);
  vi.stubEnv("ANTHROPIC_MODEL", MODELS.anthropic);
  for (const [name, value] of Object.entries(extra)) vi.stubEnv(name, value);
}

export const withTasks = {
  summary: "Обсудили запуск тарифа.\n\nРешения: цену фиксируем после среды.",
  tasks: [
    { description: "Прислать сравнение по конкурентам", assignee: "Марина", deadline: "до среды" },
    { description: "Согласовать рассылку с юристами", assignee: null, deadline: null },
  ],
};

export type RecordedRequest = {
  url: string;
  host: string;
  method: string;
  headers: Headers;
  body: Record<string, unknown>;
};

export type Handler = (request: RecordedRequest, index: number) => Response | Promise<Response>;

/** Подменяет fetch: записывает реальные HTTP-запросы SDK и отвечает по сценарию. Сеть не используется. */
export function fakeFetch(handler: Handler) {
  const calls: RecordedRequest[] = [];
  const impl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const recorded: RecordedRequest = {
      url,
      host: new URL(url).host,
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      body: typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {},
    };
    calls.push(recorded);
    const index = calls.length - 1;
    // Как настоящий fetch: прерывается по сигналу.
    const aborted = new Promise<never>((_, reject) => {
      const signal = init?.signal;
      if (!signal) return;
      const fail = () => reject(new DOMException("The operation was aborted.", "AbortError"));
      if (signal.aborted) fail();
      else signal.addEventListener("abort", fail, { once: true });
    });
    return Promise.race([Promise.resolve(handler(recorded, index)), aborted]);
  });
  return { fetch: impl as unknown as typeof fetch, calls, impl };
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const text = (payload: unknown) => (typeof payload === "string" ? payload : JSON.stringify(payload));

export const responsesApiBody = (payload: unknown) => ({
  id: "resp_test",
  object: "response",
  status: "completed",
  output: [
    {
      type: "message",
      id: "msg_test",
      role: "assistant",
      status: "completed",
      content: [{ type: "output_text", text: text(payload), annotations: [] }],
    },
  ],
});

export const chatCompletionBody = (
  payload: unknown,
  finishReason: string | null = "stop",
  message: Record<string, unknown> = {},
) => ({
  id: "chatcmpl-test",
  object: "chat.completion",
  created: 1,
  model: "m",
  choices: [
    {
      index: 0,
      message: { role: "assistant", content: payload === null ? null : text(payload), ...message },
      finish_reason: finishReason,
    },
  ],
});

export const anthropicMessageBody = (payload: unknown, stopReason: string | null = "end_turn") => ({
  id: "msg_test",
  type: "message",
  role: "assistant",
  model: "m",
  content: payload === null ? [] : [{ type: "text", text: text(payload) }],
  stop_reason: stopReason,
  stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 },
});

export const successBody = (provider: AiProviderName, payload: unknown) =>
  provider === "openai"
    ? responsesApiBody(payload)
    : provider === "anthropic"
      ? anthropicMessageBody(payload)
      : chatCompletionBody(payload);

/** Тело ошибки в формате провайдера. Содержит «секрет», которого не должно быть в ответах приложения. */
export const errorBody = (provider: AiProviderName, message = "Invalid key sk-LEAK-SECRET-999") =>
  provider === "anthropic"
    ? { type: "error", error: { type: "api_error", message } }
    : { error: { message, type: "invalid_request_error", code: null } };
