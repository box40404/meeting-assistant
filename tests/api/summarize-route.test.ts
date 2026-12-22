// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/meetings/summarize/route";
import { MeetingAiError, type MeetingAiErrorKind } from "@/lib/ai/errors";
import { summarizeMeeting } from "@/lib/ai/summarize-meeting";
import { MAX_REQUEST_BODY_BYTES, MAX_TRANSCRIPT_CHARS } from "@/lib/constants";
import type { ApiErrorBody } from "@/types/meeting";

// LLM изолирован: Route Handler тестируется без обращения к провайдеру.
vi.mock("@/lib/ai/summarize-meeting", () => ({ summarizeMeeting: vi.fn() }));
const summarize = vi.mocked(summarizeMeeting);

const URL = "http://localhost/api/meetings/summarize";

function post(body: unknown, init: RequestInit = {}) {
  return POST(
    new Request(URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
      ...init,
    }),
  );
}

const ok = {
  summary: "Обсудили запуск тарифа.",
  tasks: [{ description: "Прислать сравнение", assignee: "Марина", deadline: "до среды" }],
};

beforeEach(() => {
  summarize.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/meetings/summarize: успешные сценарии", () => {
  it("возвращает 200 и результат модели; передаёт текст и сигнал отмены", async () => {
    summarize.mockResolvedValue(ok);
    const response = await post({ transcript: "Анна: начинаем." });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/application\/json/);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(ok);
    expect(summarize).toHaveBeenCalledTimes(1);
    expect(summarize.mock.calls[0]?.[0]).toBe("Анна: начинаем.");
    expect(summarize.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("не меняет и не обрезает текст расшифровки", async () => {
    summarize.mockResolvedValue(ok);
    const transcript = "  Анна: привет\n\nИгорь: пока  ";
    await post({ transcript });
    expect(summarize.mock.calls[0]?.[0]).toBe(transcript);
  });

  it("корректно отдаёт пустой список задач", async () => {
    summarize.mockResolvedValue({ summary: "Без договорённостей.", tasks: [] });
    const body = await (await post({ transcript: "Просто разговор." })).json();
    expect(body.tasks).toEqual([]);
  });

  it("корректно отдаёт задачу без ответственного и без срока", async () => {
    summarize.mockResolvedValue({
      summary: "Итог.",
      tasks: [{ description: "Подготовить рассылку", assignee: null, deadline: null }],
    });
    const body = await (await post({ transcript: "…" })).json();
    expect(body.tasks[0]).toEqual({ description: "Подготовить рассылку", assignee: null, deadline: null });
  });

  it("принимает текст ровно на границе лимита", async () => {
    summarize.mockResolvedValue(ok);
    const response = await post({ transcript: "а".repeat(MAX_TRANSCRIPT_CHARS) });
    expect(response.status).toBe(200);
  });
});

describe("POST /api/meetings/summarize: некорректный ввод (модель не вызывается)", () => {
  const cases: [string, unknown, number, string][] = [
    ["пустой текст", { transcript: "" }, 400, "empty_transcript"],
    ["только пробелы и переводы строк", { transcript: " \n\t  " }, 400, "empty_transcript"],
    ["нет поля transcript", {}, 400, "invalid_request"],
    ["transcript не строка", { transcript: 123 }, 400, "invalid_request"],
    ["transcript = null", { transcript: null }, 400, "invalid_request"],
    ["тело — не объект", [1, 2, 3], 400, "invalid_request"],
    ["невалидный JSON", "{ это не json", 400, "invalid_request"],
    ["пустое тело", "", 400, "invalid_request"],
    ["слишком длинный текст", { transcript: "а".repeat(MAX_TRANSCRIPT_CHARS + 1) }, 413, "transcript_too_long"],
  ];

  it.each(cases)("%s", async (_name, body, status, code) => {
    const response = await post(body);
    const json = (await response.json()) as ApiErrorBody;
    expect(response.status).toBe(status);
    expect(json.error.code).toBe(code);
    expect(json.error.message).toEqual(expect.any(String));
    expect(summarize).not.toHaveBeenCalled();
  });

  it("отклоняет тело запроса больше допустимого размера", async () => {
    const response = await post("x".repeat(MAX_REQUEST_BODY_BYTES + 1));
    expect(response.status).toBe(413);
    expect(summarize).not.toHaveBeenCalled();
  });
});

describe("POST /api/meetings/summarize: ошибки обработки", () => {
  const cases: [MeetingAiErrorKind, number, string][] = [
    ["not_configured", 503, "not_configured"],
    ["rate_limited", 429, "rate_limited"],
    ["timeout", 504, "timeout"],
    ["upstream_unavailable", 503, "upstream_unavailable"],
    ["upstream_error", 502, "upstream_error"],
    ["refused", 422, "model_refused"],
    ["incomplete", 502, "incomplete_output"],
    ["invalid_output", 502, "invalid_output"],
    ["aborted", 499, "client_closed"],
  ];

  it.each(cases)("%s → HTTP %i (%s)", async (kind, status, code) => {
    summarize.mockRejectedValue(new MeetingAiError(kind));
    const response = await post({ transcript: "Текст встречи" });
    const json = (await response.json()) as ApiErrorBody;
    expect(response.status).toBe(status);
    expect(json.error.code).toBe(code);
  });

  it("неизвестное исключение → 500 без технических деталей", async () => {
    summarize.mockRejectedValue(new Error("Unexpected token at /srv/app/node_modules/x.js:1"));
    const response = await post({ transcript: "Текст встречи" });
    const text = await response.text();
    expect(response.status).toBe(500);
    expect(text).not.toMatch(/node_modules|Unexpected token|\.js:/);
  });

  it("не раскрывает ключи, сообщения SDK, стек и текст расшифровки в ответе и логах", async () => {
    const secretTranscript = "СЕКРЕТНАЯ расшифровка: бюджет проекта";
    const leaky = new MeetingAiError("upstream_error", {
      cause: new Error("401 Incorrect API key provided: sk-proj-SECRET123. at Object.<anonymous> (/app/x.js:10:5)"),
      upstreamStatus: 401,
    });
    summarize.mockRejectedValue(leaky);

    const response = await post({ transcript: secretTranscript });
    const body = await response.text();
    expect(body).not.toMatch(/sk-|SECRET123|Incorrect API key|\.js:|at Object|OpenAI/);
    expect(body).not.toContain(secretTranscript);

    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).not.toMatch(/sk-|SECRET123|СЕКРЕТНАЯ|at Object/);
  });

  it("все ошибки имеют единый формат { error: { code, message } } и не кэшируются", async () => {
    summarize.mockRejectedValue(new MeetingAiError("rate_limited"));
    const response = await post({ transcript: "Текст" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    const json = await response.json();
    expect(Object.keys(json)).toEqual(["error"]);
    expect(Object.keys(json.error).sort()).toEqual(["code", "message"]);
  });
});

describe("POST /api/meetings/summarize: тело без Content-Length (chunked)", () => {
  function streamRequest(stream: ReadableStream<Uint8Array>) {
    return POST(
      new Request(URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: stream,
        duplex: "half",
      } as RequestInit),
    );
  }

  it("огромное тело отклоняется 413 до полного чтения (защита памяти сервера)", async () => {
    let pulls = 0;
    const total = 800; // 800 × 64 КБ ≈ 50 МБ «отправлено»
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pulls >= total) return controller.close();
        pulls += 1;
        controller.enqueue(new Uint8Array(64 * 1024).fill(97));
      },
    });

    const response = await streamRequest(stream);

    expect(response.status).toBe(413);
    expect((await response.json()).error.code).toBe("transcript_too_long");
    expect(summarize).not.toHaveBeenCalled();
    // Лимит тела 1 МБ ≈ 16 кусков по 64 КБ: читаем лишь немного больше, а не все 800.
    expect(pulls).toBeLessThan(60);
  });

  it("обычный запрос, пришедший по частям, обрабатывается как раньше", async () => {
    summarize.mockResolvedValue(ok);
    const enc = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(enc.encode('{"transcript":"Анна: '));
        controller.enqueue(enc.encode('начинаем."}'));
        controller.close();
      },
    });

    const response = await streamRequest(stream);

    expect(response.status).toBe(200);
    expect(summarize.mock.calls[0]?.[0]).toBe("Анна: начинаем.");
  });

  it("текст из одних невидимых символов отклоняется как пустой, модель не вызывается", async () => {
    const response = await post({ transcript: "\u200b\u200b\ufeff" });
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("empty_transcript");
    expect(summarize).not.toHaveBeenCalled();
  });
});

