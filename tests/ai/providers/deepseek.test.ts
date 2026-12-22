// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { MeetingAiError, type MeetingAiErrorKind } from "@/lib/ai/errors";
import { SYSTEM_INSTRUCTIONS } from "@/lib/ai/prompt";
import { DEEPSEEK_BASE_URL, DeepSeekProvider } from "@/lib/ai/providers/deepseek";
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

describe("DeepSeekProvider (Chat Completions через OpenAI SDK): HTTP-запрос", () => {
  it("адрес — официальный endpoint DeepSeek, ключ DEEPSEEK_API_KEY, модель DEEPSEEK_MODEL", async () => {
    expect(DEEPSEEK_BASE_URL).toBe("https://api.deepseek.com");
    const { fetch, calls } = fakeFetch(() => json(chatCompletionBody(withTasks)));
    await new DeepSeekProvider(config("deepseek"), { fetch }).generate(request());
    expect(calls[0]?.url).toBe("https://api.deepseek.com/chat/completions");
    expect(calls[0]?.headers.get("authorization")).toBe(`Bearer ${KEYS.deepseek}`);
    expect(calls[0]?.body.model).toBe(MODELS.deepseek);
  });

  it("передаёт общий системный промпт и пользовательское сообщение без изменений", async () => {
    const { fetch, calls } = fakeFetch(() => json(chatCompletionBody(withTasks)));
    await new DeepSeekProvider(config("deepseek"), { fetch }).generate(request());
    expect(calls[0]?.body.messages).toEqual([
      { role: "system", content: SYSTEM_INSTRUCTIONS },
      { role: "user", content: "USER-INPUT-WITH-TRANSCRIPT" },
    ]);
  });

  it("использует JSON Output (json_object) и max_tokens; строгую JSON Schema НЕ заявляет", async () => {
    const { fetch, calls } = fakeFetch(() => json(chatCompletionBody(withTasks)));
    await new DeepSeekProvider(config("deepseek"), { fetch }).generate(request());
    expect(calls[0]?.body.response_format).toEqual({ type: "json_object" });
    expect(JSON.stringify(calls[0]?.body)).not.toContain("json_schema");
    expect(calls[0]?.body.max_tokens).toBe(MAX_OUTPUT_TOKENS);
  });

  it("общий промпт выполняет требование документации DeepSeek к JSON Output: слово «json» и пример структуры", () => {
    expect(SYSTEM_INSTRUCTIONS).toMatch(/json/i);
    expect(SYSTEM_INSTRUCTIONS).toContain('"summary"');
    expect(SYSTEM_INSTRUCTIONS).toContain('"tasks"');
  });

  it("не отправляет DeepSeek заголовки организации/проекта OpenAI из окружения", async () => {
    vi.stubEnv("OPENAI_ORG_ID", "org-private");
    vi.stubEnv("OPENAI_PROJECT_ID", "proj-private");
    const { fetch, calls } = fakeFetch(() => json(chatCompletionBody(withTasks)));
    await new DeepSeekProvider(config("deepseek"), { fetch }).generate(request());
    expect(calls[0]?.headers.get("openai-organization")).toBeNull();
    expect(calls[0]?.headers.get("openai-project")).toBeNull();
  });
});

describe("DeepSeekProvider: разбор ответа", () => {
  const run = (body: unknown) => {
    const { fetch } = fakeFetch(() => json(body));
    return new DeepSeekProvider(config("deepseek"), { fetch }).generate(request());
  };

  it("возвращает текст ответа", async () => {
    expect(JSON.parse(await run(chatCompletionBody(withTasks)))).toEqual(withTasks);
  });

  it.each<[string, unknown, MeetingAiErrorKind]>([
    ["пробелы вместо JSON при finish_reason=stop (поведение JSON Output)", chatCompletionBody("      ", "stop"), "invalid_output"],
    ["пустой content", chatCompletionBody(""), "invalid_output"],
    ["неполная генерация (finish_reason=length)", chatCompletionBody('{"summary":"x","tasks":[', "length"), "incomplete"],
    ["блокировка (content_filter)", chatCompletionBody(null, "content_filter"), "refused"],
  ])("%s → %s", async (_name, body, kind) => {
    expect(await failure(run(body))).toBe(kind);
  });

  it("повторов на уровне SDK нет: 503 = один HTTP-запрос", async () => {
    const { fetch, calls } = fakeFetch(() => json({ error: { message: "busy" } }, 503));
    await expect(new DeepSeekProvider(config("deepseek"), { fetch }).generate(request())).rejects.toMatchObject({ status: 503 });
    expect(calls).toHaveLength(1);
  });
});
