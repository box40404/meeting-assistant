// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { MeetingAiError, type MeetingAiErrorKind } from "@/lib/ai/errors";
import { SYSTEM_INSTRUCTIONS } from "@/lib/ai/prompt";
import { OpenAIProvider } from "@/lib/ai/providers/openai";
import { MAX_OUTPUT_TOKENS } from "@/lib/ai/providers/types";
import { config, fakeFetch, json, KEYS, MODELS, responsesApiBody, withTasks } from "../helpers";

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

describe("OpenAIProvider (Responses API): HTTP-запрос", () => {
  it("отправляет запрос в Responses API с ключом, моделью, системным промптом и strict JSON Schema", async () => {
    const { fetch, calls } = fakeFetch(() => json(responsesApiBody(withTasks)));
    const text = await new OpenAIProvider(config("openai"), { fetch }).generate(request());

    expect(JSON.parse(text)).toEqual(withTasks);
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call?.url).toBe("https://api.openai.com/v1/responses");
    expect(call?.method).toBe("POST");
    expect(call?.headers.get("authorization")).toBe(`Bearer ${KEYS.openai}`);
    expect(call?.body).toMatchObject({
      model: MODELS.openai,
      instructions: SYSTEM_INSTRUCTIONS,
      input: "USER-INPUT-WITH-TRANSCRIPT",
      store: false,
      max_output_tokens: MAX_OUTPUT_TOKENS,
    });
    expect(call?.body.text).toMatchObject({ format: { type: "json_schema", strict: true, name: "meeting_summary" } });
    expect(call?.body).not.toHaveProperty("tools");
  });

  it("не повторяет запросы на уровне SDK (повторы — в общем слое): одна ошибка 503 = один HTTP-запрос", async () => {
    const { fetch, calls } = fakeFetch(() => json({ error: { message: "x" } }, 503));
    await expect(new OpenAIProvider(config("openai"), { fetch }).generate(request())).rejects.toMatchObject({
      status: 503,
    });
    expect(calls).toHaveLength(1);
  });
});

describe("OpenAIProvider: разбор ответа", () => {
  const run = (body: unknown) => {
    const { fetch } = fakeFetch(() => json(body));
    return new OpenAIProvider(config("openai"), { fetch }).generate(request());
  };

  it.each<[string, unknown, MeetingAiErrorKind]>([
    ["отказ модели", { ...responsesApiBody(""), output: [{ type: "message", content: [{ type: "refusal", refusal: "Нет" }] }] }, "refused"],
    ["неполный ответ", { id: "r", object: "response", status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: [] }, "incomplete"],
    ["статус failed", { id: "r", object: "response", status: "failed", output: [] }, "upstream_error"],
    ["пустой ответ", { id: "r", object: "response", status: "completed", output: [] }, "invalid_output"],
    ["ответ из пробелов", responsesApiBody("   "), "invalid_output"],
  ])("%s → %s", async (_name, body, kind) => {
    expect(await failure(run(body))).toBe(kind);
  });
});

describe("OpenAIProvider: обратная совместимость настроек SDK", () => {
  it("по-прежнему передаёт организацию и проект из окружения (как до рефакторинга)", async () => {
    vi.stubEnv("OPENAI_ORG_ID", "org-test");
    vi.stubEnv("OPENAI_PROJECT_ID", "proj-test");
    const { fetch, calls } = fakeFetch(() => json(responsesApiBody(withTasks)));
    await new OpenAIProvider(config("openai"), { fetch }).generate(request());
    expect(calls[0]?.headers.get("openai-organization")).toBe("org-test");
    expect(calls[0]?.headers.get("openai-project")).toBe("proj-test");
  });
});
