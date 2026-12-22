// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MeetingAiError, type MeetingAiErrorKind } from "@/lib/ai/errors";
import { SYSTEM_INSTRUCTIONS } from "@/lib/ai/prompt";
import { AnthropicProvider, resetAnthropicFallbackWarnings } from "@/lib/ai/providers/anthropic";
import { MAX_OUTPUT_TOKENS } from "@/lib/ai/providers/types";
import { anthropicMessageBody, config, fakeFetch, json, KEYS, MODELS, withTasks } from "../helpers";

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

type Schema = {
  properties?: Record<string, Schema>;
  items?: Schema;
  required?: string[];
  additionalProperties?: unknown;
};
function walk(node: unknown, visit: (node: unknown) => void) {
  visit(node);
  if (Array.isArray(node)) node.forEach((child) => walk(child, visit));
  else if (node && typeof node === "object") Object.values(node).forEach((child) => walk(child, visit));
}
type Body = { output_config?: { format?: { type: string; schema: Schema } } } & Record<string, unknown>;

describe("AnthropicProvider (Messages API через @anthropic-ai/sdk): HTTP-запрос", () => {
  it("адрес, ключ ANTHROPIC_API_KEY в заголовке авторизации SDK, модель из ANTHROPIC_MODEL", async () => {
    const { fetch, calls } = fakeFetch(() => json(anthropicMessageBody(withTasks)));
    await new AnthropicProvider(config("anthropic"), { fetch }).generate(request());
    expect(calls[0]?.url).toBe("https://api.anthropic.com/v1/messages");
    expect(calls[0]?.method).toBe("POST");
    // Актуальная версия SDK передаёт ключ как Bearer; проверяем именно наш ключ, а не само имя заголовка.
    expect(calls[0]?.headers.get("authorization")).toBe(`Bearer ${KEYS.anthropic}`);
    expect(calls[0]?.headers.get("anthropic-version")).toBeTruthy();
    expect(calls[0]?.body.model).toBe(MODELS.anthropic);
  });

  it("системный промпт — в параметре system, расшифровка — единственное user-сообщение (без prefill и tools)", async () => {
    const { fetch, calls } = fakeFetch(() => json(anthropicMessageBody(withTasks)));
    await new AnthropicProvider(config("anthropic"), { fetch }).generate(request());
    const body = calls[0]?.body;
    expect(body?.system).toBe(SYSTEM_INSTRUCTIONS);
    expect(body?.messages).toEqual([{ role: "user", content: "USER-INPUT-WITH-TRANSCRIPT" }]);
    expect(body?.max_tokens).toBe(MAX_OUTPUT_TOKENS);
    expect(body).not.toHaveProperty("tools");
  });

  it("JSON Schema передаётся через output_config.format, построена из общей Zod-схемы и следует документированным правилам (проверка инвариантов)", async () => {
    const { fetch, calls } = fakeFetch(() => json(anthropicMessageBody(withTasks)));
    await new AnthropicProvider(config("anthropic"), { fetch }).generate(request());
    const format = (calls[0]?.body as Body).output_config?.format;
    expect(format?.type).toBe("json_schema");
    const schema = format?.schema as Schema;

    // Схему строит помощник SDK, он может выносить повторяющиеся части в $defs/$ref (API это поддерживает).
    // Поэтому проверяем инварианты по ВСЕМ объектам схемы, а не по конкретной раскладке.
    const objects: Schema[] = [];
    walk(schema, (node) => {
      if ((node as { type?: unknown }).type === "object") objects.push(node as Schema);
    });
    expect(objects.length).toBeGreaterThanOrEqual(2); // корень и задача
    for (const object of objects) expect(object.additionalProperties).toBe(false); // для Anthropic обязательно false
    expect(schema.required).toEqual(["summary", "tasks"]);
    expect(objects.some((o) => JSON.stringify(o.required) === JSON.stringify(["description", "assignee", "deadline"]))).toBe(true);

    // Не-схемные поля помощника SDK (функция parse) в запрос не попадают.
    expect(format).not.toHaveProperty("parse");
    // Ограничения, которые API не поддерживает в strict-режиме, отсутствуют.
    expect(JSON.stringify(schema)).not.toMatch(/minLength|maxLength|"minimum"|"maximum"|oneOf|"not"/);
    // Устаревшее beta-поле и beta-заголовок не используются.
    expect(calls[0]?.body).not.toHaveProperty("output_format");
    expect(calls[0]?.headers.get("anthropic-beta")).toBeNull();
  });

  it("не подмешивает ANTHROPIC_AUTH_TOKEN из окружения", async () => {
    vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "token-from-env");
    const { fetch, calls } = fakeFetch(() => json(anthropicMessageBody(withTasks)));
    await new AnthropicProvider(config("anthropic"), { fetch }).generate(request());
    expect(calls[0]?.headers.get("authorization")).toBe(`Bearer ${KEYS.anthropic}`);
    expect(JSON.stringify([...(calls[0]?.headers.entries() ?? [])])).not.toContain("token-from-env");
  });
});

describe("AnthropicProvider: stop_reason и содержимое ответа", () => {
  const run = (body: unknown) => {
    const { fetch } = fakeFetch(() => json(body));
    return new AnthropicProvider(config("anthropic"), { fetch }).generate(request());
  };

  it("end_turn: возвращает текст", async () => {
    expect(JSON.parse(await run(anthropicMessageBody(withTasks)))).toEqual(withTasks);
  });

  it("склеивает несколько текстовых блоков и игнорирует нетекстовые", async () => {
    const body = {
      ...anthropicMessageBody(""),
      content: [
        { type: "thinking", thinking: "...", signature: "s" },
        { type: "text", text: '{"summary":"Итог",' },
        { type: "text", text: '"tasks":[]}' },
      ],
    };
    expect(JSON.parse(await run(body))).toEqual({ summary: "Итог", tasks: [] });
  });

  it.each<[string, unknown, MeetingAiErrorKind]>([
    ["stop_reason=refusal — отказ модели", anthropicMessageBody(null, "refusal"), "refused"],
    ["stop_reason=max_tokens — лимит токенов", anthropicMessageBody('{"summary":"обрыв', "max_tokens"), "incomplete"],
    ["stop_reason=model_context_window_exceeded", anthropicMessageBody('{"summary":"x', "model_context_window_exceeded"), "incomplete"],
    ["stop_reason=tool_use (инструменты не передавались)", anthropicMessageBody(withTasks, "tool_use"), "invalid_output"],
    ["stop_reason=pause_turn", anthropicMessageBody(withTasks, "pause_turn"), "invalid_output"],
    ["stop_reason отсутствует", anthropicMessageBody(withTasks, null), "invalid_output"],
    ["пустой content", anthropicMessageBody(null), "invalid_output"],
    ["текст из пробелов", anthropicMessageBody("   "), "invalid_output"],
  ])("%s → %s", async (_name, body, kind) => {
    expect(await failure(run(body))).toBe(kind);
  });

  it("при refusal содержимое не разбирается как результат, даже если оно похоже на JSON", async () => {
    expect(await failure(run(anthropicMessageBody(withTasks, "refusal")))).toBe("refused");
  });

  it("не-JSON возвращает как текст: разбор — в общем слое (parse-result)", async () => {
    expect(await run(anthropicMessageBody("это не json"))).toBe("это не json");
  });
});

describe("AnthropicProvider: ошибки API (повторы — в общем слое, SDK не повторяет)", () => {
  it.each([400, 401, 403, 429, 500, 529])("HTTP %i → одно обращение к API и ошибка SDK со статусом", async (status) => {
    const { fetch, calls } = fakeFetch(() =>
      json({ type: "error", error: { type: "api_error", message: "oops" } }, status),
    );
    await expect(new AnthropicProvider(config("anthropic"), { fetch }).generate(request())).rejects.toMatchObject({ status });
    expect(calls).toHaveLength(1);
  });
});

describe("AnthropicProvider: запасной путь, если structured outputs не поддерживаются", () => {
  beforeEach(() => {
    resetAnthropicFallbackWarnings();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  const rejection = (message: string) =>
    json({ type: "error", error: { type: "invalid_request_error", message } }, 400);

  it("явный отказ API от output_config → ровно один повтор без output_config; результат всё равно возвращается текстом для общей Zod-проверки", async () => {
    const { fetch, calls } = fakeFetch((_req, i) =>
      i === 0 ? rejection("output_config.format: structured outputs are not supported for this model") : json(anthropicMessageBody(withTasks)),
    );
    const text = await new AnthropicProvider(config("anthropic"), { fetch }).generate(request());
    expect(JSON.parse(text)).toEqual(withTasks);
    expect(calls).toHaveLength(2);
    expect(calls[0]?.body).toHaveProperty("output_config");
    expect(calls[1]?.body).not.toHaveProperty("output_config");
    expect(calls[1]?.body.system).toBe(SYSTEM_INSTRUCTIONS);
    expect(calls[1]?.body.messages).toEqual(calls[0]?.body.messages);
  });

  it("деградация не тихая: одно предупреждение в лог на модель (без ключа), даже при нескольких запросах", async () => {
    const { fetch } = fakeFetch((req) =>
      req.body.output_config ? rejection("output_config is not supported") : json(anthropicMessageBody(withTasks)),
    );
    await new AnthropicProvider(config("anthropic"), { fetch }).generate(request());
    await new AnthropicProvider(config("anthropic"), { fetch }).generate(request());
    const warn = vi.mocked(console.warn);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).toContain(MODELS.anthropic);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(KEYS.anthropic);
  });

  it("после отказа адаптер больше не зондирует строгий режим: следующий вызов сразу идёт без output_config", async () => {
    const { fetch, calls } = fakeFetch((req) =>
      req.body.output_config ? rejection("output_config is not supported") : json(anthropicMessageBody(withTasks)),
    );
    const provider = new AnthropicProvider(config("anthropic"), { fetch });
    await provider.generate(request());
    await provider.generate(request());
    expect(calls.map((c) => Boolean(c.body.output_config))).toEqual([true, false, false]);
  });

  it("запасной путь не зацикливается: повторный 400 пробрасывается", async () => {
    const { fetch, calls } = fakeFetch(() => rejection("output_config is not supported"));
    await expect(new AnthropicProvider(config("anthropic"), { fetch }).generate(request())).rejects.toMatchObject({ status: 400 });
    expect(calls).toHaveLength(2);
  });

  it("400 по другой причине запасной путь не включает", async () => {
    const { fetch, calls } = fakeFetch(() => rejection("max_tokens: must be greater than 0"));
    await expect(new AnthropicProvider(config("anthropic"), { fetch }).generate(request())).rejects.toMatchObject({ status: 400 });
    expect(calls).toHaveLength(1);
  });

  it.each([401, 429, 500, 529])("HTTP %i запасной путь не включает (это не вопрос поддержки модели)", async (status) => {
    const { fetch, calls } = fakeFetch(() =>
      json({ type: "error", error: { type: "api_error", message: "output_config" } }, status),
    );
    await expect(new AnthropicProvider(config("anthropic"), { fetch }).generate(request())).rejects.toMatchObject({ status });
    expect(calls).toHaveLength(1);
  });
});
