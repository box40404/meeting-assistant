// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { MeetingAiError, type MeetingAiErrorKind } from "@/lib/ai/errors";
import { buildGeminiResponseSchema } from "@/lib/ai/json-schema";
import { SYSTEM_INSTRUCTIONS } from "@/lib/ai/prompt";
import { GOOGLE_BASE_URL, GoogleProvider } from "@/lib/ai/providers/google";
import { MAX_OUTPUT_TOKENS } from "@/lib/ai/providers/types";
import { chatCompletionBody, config, fakeFetch, json, KEYS, MODELS, withTasks } from "../helpers";

const request = () => ({
  system: SYSTEM_INSTRUCTIONS,
  user: "USER-INPUT-WITH-TRANSCRIPT",
  signal: new AbortController().signal,
  timeoutMs: 5_000,
});

async function failure(promise: Promise<unknown>): Promise<MeetingAiErrorKind | "other"> {
  try {
    await promise;
  } catch (error) {
    return error instanceof MeetingAiError ? error.kind : "other";
  }
  throw new Error("Ожидалась ошибка");
}

describe("GoogleProvider (Gemini, Chat Completions через OpenAI SDK): HTTP-запрос", () => {
  it("адрес — официальный OpenAI-совместимый endpoint Google, Chat Completions, а не Responses API", async () => {
    expect(GOOGLE_BASE_URL).toBe("https://generativelanguage.googleapis.com/v1beta/openai/");
    const { fetch, calls } = fakeFetch(() => json(chatCompletionBody(withTasks)));
    await new GoogleProvider(config("google"), { fetch }).generate(request());
    expect(calls[0]?.url).toBe("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
    expect(calls[0]?.method).toBe("POST");
  });

  it("ключ GOOGLE_API_KEY передаётся как Bearer, модель — из GOOGLE_MODEL", async () => {
    const { fetch, calls } = fakeFetch(() => json(chatCompletionBody(withTasks)));
    await new GoogleProvider(config("google"), { fetch }).generate(request());
    expect(calls[0]?.headers.get("authorization")).toBe(`Bearer ${KEYS.google}`);
    expect(calls[0]?.body.model).toBe(MODELS.google);
  });

  it("системный промпт — отдельным system-сообщением, расшифровка — user-сообщением, без изменений", async () => {
    const { fetch, calls } = fakeFetch(() => json(chatCompletionBody(withTasks)));
    await new GoogleProvider(config("google"), { fetch }).generate(request());
    expect(calls[0]?.body.messages).toEqual([
      { role: "system", content: SYSTEM_INSTRUCTIONS },
      { role: "user", content: "USER-INPUT-WITH-TRANSCRIPT" },
    ]);
  });

  it("структурированный вывод: response_format = json_schema (strict) со схемой, построенной из общей Zod-схемы", async () => {
    const { fetch, calls } = fakeFetch(() => json(chatCompletionBody(withTasks)));
    await new GoogleProvider(config("google"), { fetch }).generate(request());
    expect(calls[0]?.body.response_format).toEqual({
      type: "json_schema",
      json_schema: { name: "meeting_summary", strict: true, schema: buildGeminiResponseSchema() },
    });
    expect(calls[0]?.body.max_tokens).toBe(MAX_OUTPUT_TOKENS);
    // Параметры, которых нет в совместимом API Gemini, не отправляются.
    expect(calls[0]?.body).not.toHaveProperty("store");
    expect(calls[0]?.body).not.toHaveProperty("tools");
  });

  it("не отправляет Google заголовки организации/проекта OpenAI из окружения и игнорирует OPENAI_BASE_URL", async () => {
    vi.stubEnv("OPENAI_ORG_ID", "org-private");
    vi.stubEnv("OPENAI_PROJECT_ID", "proj-private");
    vi.stubEnv("OPENAI_BASE_URL", "https://proxy.example.com/v1");
    const { fetch, calls } = fakeFetch(() => json(chatCompletionBody(withTasks)));
    await new GoogleProvider(config("google"), { fetch }).generate(request());
    expect(calls[0]?.host).toBe("generativelanguage.googleapis.com");
    expect(calls[0]?.headers.get("openai-organization")).toBeNull();
    expect(calls[0]?.headers.get("openai-project")).toBeNull();
    expect(calls[0]?.headers.get("authorization")).not.toContain(KEYS.openai);
  });

  it("повторов на уровне SDK нет: ошибка 500 = один HTTP-запрос", async () => {
    const { fetch, calls } = fakeFetch(() => json({ error: { message: "x" } }, 500));
    await expect(new GoogleProvider(config("google"), { fetch }).generate(request())).rejects.toMatchObject({ status: 500 });
    expect(calls).toHaveLength(1);
  });
});

describe("GoogleProvider: разбор ответа (finish_reason, отказ, пустой ответ)", () => {
  const run = (body: unknown) => {
    const { fetch } = fakeFetch(() => json(body));
    return new GoogleProvider(config("google"), { fetch }).generate(request());
  };

  it("возвращает текст из choices[0].message.content", async () => {
    expect(JSON.parse(await run(chatCompletionBody(withTasks)))).toEqual(withTasks);
  });

  it.each<[string, unknown, MeetingAiErrorKind]>([
    ["finish_reason=length (лимит токенов)", chatCompletionBody('{"summary":"обрыв', "length"), "incomplete"],
    ["finish_reason=content_filter (блокировка)", chatCompletionBody(null, "content_filter"), "refused"],
    ["поле refusal", chatCompletionBody(null, "stop", { refusal: "Не могу" }), "refused"],
    ["finish_reason=tool_calls", chatCompletionBody(withTasks, "tool_calls"), "invalid_output"],
    ["content = null", chatCompletionBody(null), "invalid_output"],
    ["content из пробелов", chatCompletionBody("  \n "), "invalid_output"],
    ["нет choices", { id: "x", object: "chat.completion", created: 1, model: "m", choices: [] }, "invalid_output"],
  ])("%s → %s", async (_name, body, kind) => {
    expect(await failure(run(body))).toBe(kind);
  });

  it("не-JSON возвращает как текст: разбор и отказ — в общем слое (parse-result), а не в адаптере", async () => {
    expect(await run(chatCompletionBody("это не json"))).toBe("это не json");
  });
});
