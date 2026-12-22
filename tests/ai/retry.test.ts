// @vitest-environment node
import OpenAI from "openai";
import { describe, expect, it, vi } from "vitest";
import { MeetingAiError, type MeetingAiErrorKind } from "@/lib/ai/errors";
import { abortableSleep, computeRetryDelayMs, runWithRetry } from "@/lib/ai/retry";

const apiError = (status: number, headers = new Headers()) =>
  OpenAI.APIError.generate(status, { message: "x" }, "x", headers);

const fastSleep = () => vi.fn<(ms: number) => Promise<void>>(async () => {});

async function kindOf(promise: Promise<unknown>): Promise<MeetingAiErrorKind> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof MeetingAiError) return error.kind;
    throw error;
  }
  throw new Error("Ожидалась ошибка, но вызов завершился успешно");
}

describe("computeRetryDelayMs: exponential backoff с jitter", () => {
  it("растёт экспоненциально (по верхней границе jitter)", () => {
    const upper = [0, 1, 2, 3].map((i) => computeRetryDelayMs(i, undefined, () => 1));
    expect(upper).toEqual([500, 1_000, 2_000, 4_000]);
  });

  it("нижняя граница jitter — половина экспоненты, поэтому паузы не синхронны у разных клиентов", () => {
    expect(computeRetryDelayMs(1, undefined, () => 0)).toBe(500);
    expect(computeRetryDelayMs(1, undefined, () => 1)).toBe(1_000);
    expect(computeRetryDelayMs(1, undefined, () => 0.5)).toBe(750);
  });

  it("ограничена сверху", () => {
    expect(computeRetryDelayMs(20, undefined, () => 1)).toBe(8_000);
  });

  it("Retry-After задаёт нижнюю границу паузы", () => {
    expect(computeRetryDelayMs(0, 5_000, () => 1)).toBe(5_000);
    // …но если собственная пауза больше, берётся она.
    expect(computeRetryDelayMs(4, 100, () => 1)).toBe(8_000);
  });
});

describe("abortableSleep", () => {
  it("прерывается сигналом, не дожидаясь паузы", async () => {
    const controller = new AbortController();
    const startedAt = Date.now();
    const promise = abortableSleep(60_000, controller.signal);
    controller.abort(new Error("stop"));
    await expect(promise).rejects.toThrow("stop");
    expect(Date.now() - startedAt).toBeLessThan(1_000);
  });

  it("с уже сработавшим сигналом сразу отклоняется", async () => {
    await expect(abortableSleep(10, AbortSignal.abort())).rejects.toBeDefined();
  });
});

describe("runWithRetry: повторы временных ошибок", () => {
  it("успех с первой попытки: одна попытка и никаких пауз", async () => {
    const sleep = fastSleep();
    const operation = vi.fn(async () => "ok");
    await expect(runWithRetry(operation, { timeoutMs: 5_000, sleep })).resolves.toBe("ok");
    expect(operation).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it.each([429, 500, 502, 503, 529])("HTTP %i повторяется один раз и затем успешно завершается", async (status) => {
    const sleep = fastSleep();
    const operation = vi.fn<(s: AbortSignal) => Promise<string>>()
      .mockRejectedValueOnce(apiError(status))
      .mockResolvedValueOnce("ok");
    await expect(runWithRetry(operation, { timeoutMs: 5_000, sleep, random: () => 0 })).resolves.toBe("ok");
    expect(operation).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep.mock.calls[0]?.[0]).toBe(250); // 500 мс / 2 при random = 0
  });

  it("число повторов ограничено: после исчерпания бросает последнюю ошибку", async () => {
    const operation = vi.fn(async () => {
      throw apiError(503);
    });
    expect(await kindOf(runWithRetry(operation, { timeoutMs: 5_000, sleep: fastSleep() }))).toBe("upstream_unavailable");
    expect(operation).toHaveBeenCalledTimes(2); // 1 попытка + 1 повтор
  });

  it("maxRetries настраивается и не допускает бесконечных повторов", async () => {
    const operation = vi.fn(async () => {
      throw apiError(529);
    });
    await kindOf(runWithRetry(operation, { timeoutMs: 60_000, sleep: fastSleep(), maxRetries: 3 }));
    expect(operation).toHaveBeenCalledTimes(4);
    const none = vi.fn(async () => {
      throw apiError(529);
    });
    await kindOf(runWithRetry(none, { timeoutMs: 60_000, sleep: fastSleep(), maxRetries: 0 }));
    expect(none).toHaveBeenCalledTimes(1);
  });

  it("сетевая ошибка тоже считается временной", async () => {
    const operation = vi.fn<(s: AbortSignal) => Promise<string>>()
      .mockRejectedValueOnce(new OpenAI.APIConnectionError({ message: "ECONNRESET" }))
      .mockResolvedValueOnce("ok");
    await expect(runWithRetry(operation, { timeoutMs: 5_000, sleep: fastSleep() })).resolves.toBe("ok");
  });

  it("учитывает Retry-After: пауза не короче, чем попросил провайдер", async () => {
    const sleep = fastSleep();
    const operation = vi.fn<(s: AbortSignal) => Promise<string>>()
      .mockRejectedValueOnce(apiError(429, new Headers({ "retry-after": "3" })))
      .mockResolvedValueOnce("ok");
    await runWithRetry(operation, { timeoutMs: 60_000, sleep, random: () => 0 });
    expect(sleep.mock.calls[0]?.[0]).toBe(3_000);
  });

  it("если Retry-After не помещается в оставшийся бюджет, повтор не выполняется и пауза не ждётся", async () => {
    const sleep = fastSleep();
    const operation = vi.fn(async () => {
      throw apiError(429, new Headers({ "retry-after": "30" }));
    });
    expect(await kindOf(runWithRetry(operation, { timeoutMs: 10_000, sleep }))).toBe("rate_limited");
    expect(operation).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("общий бюджет учитывает уже потраченное время (первая попытка «съела» почти всё)", async () => {
    let clock = 0;
    const now = () => clock;
    const sleep = fastSleep();
    const operation = vi.fn(async () => {
      clock += 9_900; // попытка заняла 9,9 с из 10
      throw apiError(503);
    });
    expect(await kindOf(runWithRetry(operation, { timeoutMs: 10_000, sleep, now, random: () => 1 }))).toBe(
      "upstream_unavailable",
    );
    expect(operation).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });
});

describe("runWithRetry: постоянные ошибки не повторяются", () => {
  it.each<[string, () => unknown, MeetingAiErrorKind]>([
    ["400 — некорректный запрос", () => apiError(400), "upstream_error"],
    ["401 — авторизация", () => apiError(401), "not_configured"],
    ["402 — нет средств", () => apiError(402), "not_configured"],
    ["403 — нет доступа", () => apiError(403), "not_configured"],
    ["отказ модели", () => new MeetingAiError("refused"), "refused"],
    ["неполный ответ", () => new MeetingAiError("incomplete"), "incomplete"],
    ["некорректный JSON", () => new MeetingAiError("invalid_output"), "invalid_output"],
    ["ошибка конфигурации", () => new MeetingAiError("not_configured"), "not_configured"],
  ])("%s: ровно одна попытка", async (_name, make, kind) => {
    const operation = vi.fn(async () => {
      throw make();
    });
    expect(await kindOf(runWithRetry(operation, { timeoutMs: 5_000, sleep: fastSleep() }))).toBe(kind);
    expect(operation).toHaveBeenCalledTimes(1);
  });
});

describe("runWithRetry: срок и отмена", () => {
  it("зависший запрос завершается по общему сроку как timeout, без повторов", async () => {
    const operation = vi.fn(
      (signal: AbortSignal) =>
        new Promise<never>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new OpenAI.APIUserAbortError()));
        }),
    );
    const startedAt = Date.now();
    expect(await kindOf(runWithRetry(operation, { timeoutMs: 150 }))).toBe("timeout");
    expect(Date.now() - startedAt).toBeLessThan(1_500);
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("отмена клиентом — это aborted, а не timeout", async () => {
    const controller = new AbortController();
    const operation = vi.fn(
      (signal: AbortSignal) =>
        new Promise<never>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new OpenAI.APIUserAbortError()));
        }),
    );
    const promise = runWithRetry(operation, { timeoutMs: 60_000, signal: controller.signal });
    controller.abort();
    expect(await kindOf(promise)).toBe("aborted");
  });

  it("уже отменённый сигнал: запрос к провайдеру даже не начинается", async () => {
    const operation = vi.fn(async () => "ok");
    expect(await kindOf(runWithRetry(operation, { timeoutMs: 5_000, signal: AbortSignal.abort() }))).toBe("aborted");
    expect(operation).not.toHaveBeenCalled();
  });

  it("отмена во время паузы между попытками прерывает ожидание и повтор не выполняется", async () => {
    const controller = new AbortController();
    const operation = vi.fn(async () => {
      throw apiError(503, new Headers({ "retry-after": "20" }));
    });
    const startedAt = Date.now();
    const promise = runWithRetry(operation, { timeoutMs: 60_000, signal: controller.signal });
    setTimeout(() => controller.abort(), 50);
    expect(await kindOf(promise)).toBe("aborted");
    expect(Date.now() - startedAt).toBeLessThan(2_000);
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("каждой попытке передаётся один и тот же общий сигнал (отмена доходит до SDK)", async () => {
    const seen: AbortSignal[] = [];
    const operation = vi.fn(async (signal: AbortSignal) => {
      seen.push(signal);
      if (seen.length === 1) throw apiError(503);
      return "ok";
    });
    await runWithRetry(operation, { timeoutMs: 5_000, sleep: fastSleep() });
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(seen[1]);
  });

  it("исход, определённый адаптером (отказ модели), не подменяется таймаутом, если срок истёк одновременно", async () => {
    const operation = async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
      throw new MeetingAiError("refused", { provider: "openai" });
    };
    expect(await kindOf(runWithRetry(operation, { timeoutMs: 50 }))).toBe("refused");
  });

  it("если клиент отменил запрос, а SDK сообщил обычную сетевую ошибку, результат — aborted, а не сбой апстрима", async () => {
    const controller = new AbortController();
    const operation = async () => {
      controller.abort();
      throw new TypeError("fetch failed");
    };
    expect(await kindOf(runWithRetry(operation, { timeoutMs: 5_000, signal: controller.signal, maxRetries: 0 }))).toBe(
      "aborted",
    );
  });

  it("провайдер указывается в ошибке для логов", async () => {
    const operation = vi.fn(async () => {
      throw apiError(401);
    });
    await expect(runWithRetry(operation, { timeoutMs: 5_000, provider: "deepseek" })).rejects.toMatchObject({
      kind: "not_configured",
      provider: "deepseek",
    });
  });
});
