import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SummarizeRequestError, requestSummary } from "@/features/meeting/api-client";

const fetchMock = vi.fn();

/**
 * fetch, который «висит», пока его не отменят — как зависший запрос.
 * Как и настоящий fetch, отклоняется сразу, если сигнал уже отменён.
 */
function hangingFetch() {
  return (_url: string, init: RequestInit) =>
    new Promise((_resolve, reject) => {
      const abort = () => reject(new DOMException("Aborted", "AbortError"));
      if (init.signal?.aborted) return abort();
      init.signal?.addEventListener("abort", abort);
    });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("requestSummary: таймаут и отмена", () => {
  it("по истечении клиентского таймаута отдаёт понятное сообщение, а не сетевую ошибку", async () => {
    fetchMock.mockImplementation(hangingFetch());

    const promise = requestSummary("текст");
    const assertion = expect(promise).rejects.toMatchObject({
      constructor: SummarizeRequestError,
      message: expect.stringContaining("Не дождались ответа"),
    });
    await vi.advanceTimersByTimeAsync(125_001);
    await assertion;
  });

  it("отмена снаружи пробрасывается как есть (не превращается в сообщение для пользователя)", async () => {
    fetchMock.mockImplementation(hangingFetch());
    const controller = new AbortController();

    const promise = requestSummary("текст", controller.signal);
    const assertion = expect(promise).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    await assertion;
  });

  it("уже отменённый сигнал сразу даёт AbortError и не оставляет таймер", async () => {
    fetchMock.mockImplementation(hangingFetch());
    const controller = new AbortController();
    controller.abort();

    await expect(requestSummary("текст", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("не оставляет таймеров после успешного ответа и после ошибки", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ summary: "ок", tasks: [] }), { status: 200 }),
    );
    await requestSummary("текст");
    expect(vi.getTimerCount()).toBe(0);

    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 500 }));
    await expect(requestSummary("текст")).rejects.toBeInstanceOf(SummarizeRequestError);
    expect(vi.getTimerCount()).toBe(0);
  });
});
