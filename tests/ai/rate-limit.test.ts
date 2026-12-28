// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MeetingAiError, isRetryableError } from "@/lib/ai/errors";
import { MODEL_CALLS_PER_MINUTE, resetModelCallLimit, takeModelCallSlot } from "@/lib/ai/rate-limit";
import { summarizeMeeting } from "@/lib/ai/summarize-meeting";
import { PROVIDERS, fakeFetch, json, stubAllProviderEnv, successBody, withTasks } from "./helpers";

const fill = (at = 0) => {
  for (let i = 0; i < MODEL_CALLS_PER_MINUTE; i += 1) takeModelCallSlot(at + i);
};

const thrownBy = (action: () => void) => {
  try {
    action();
  } catch (error) {
    return error as MeetingAiError;
  }
  throw new Error("Ожидался отказ лимита");
};

beforeEach(() => resetModelCallLimit());

describe("лимит обращений к модели: скользящее окно", () => {
  it("пропускает 5 вызовов в минуту, шестой отклоняет с временем ожидания", () => {
    expect(MODEL_CALLS_PER_MINUTE).toBe(5);
    expect(() => fill(1_000)).not.toThrow();
    const error = thrownBy(() => takeModelCallSlot(11_000));
    expect(error).toBeInstanceOf(MeetingAiError);
    expect(error).toMatchObject({ kind: "rate_limited", local: true, retryAfterMs: 50_000 });
  });

  it("место освобождается, когда самый старый вызов выходит из окна, — по одному", () => {
    fill(1_000);
    expect(() => takeModelCallSlot(60_999)).toThrow();
    expect(() => takeModelCallSlot(61_000)).not.toThrow();
    expect(() => takeModelCallSlot(61_000)).toThrow();
  });

  it("отклонённые попытки не занимают места и не продлевают блокировку", () => {
    fill(0);
    for (let at = 10; at < 50_000; at += 1_000) expect(() => takeModelCallSlot(at)).toThrow();
    expect(() => takeModelCallSlot(60_004)).not.toThrow();
  });

  it("перевод системных часов не снимает и не продлевает блокировку", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      for (let i = 0; i < MODEL_CALLS_PER_MINUTE; i += 1) takeModelCallSlot();
      vi.setSystemTime(Date.now() + 3_600_000); // вперёд: раньше это обнуляло лимит
      expect(() => takeModelCallSlot()).toThrow();
      vi.setSystemTime(Date.now() - 7_200_000); // назад: раньше это блокировало больше чем на час
      expect(thrownBy(() => takeModelCallSlot()).retryAfterMs).toBeLessThanOrEqual(60_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it("локальный отказ не считается временной ошибкой: ждать минуту и повторять нельзя", () => {
    fill();
    expect(isRetryableError(thrownBy(() => takeModelCallSlot(100)))).toBe(false);
  });
});

describe.each(PROVIDERS)("лимит действует для провайдера %s", (provider) => {
  beforeEach(() => stubAllProviderEnv(provider));

  it("отказ до обращения к API: HTTP-запрос не уходит", async () => {
    const { fetch, calls } = fakeFetch(() => json(successBody(provider, withTasks)));
    const onModelCall = () => {
      throw new MeetingAiError("rate_limited", { local: true });
    };
    await expect(summarizeMeeting("…", { fetch, onModelCall })).rejects.toMatchObject({ kind: "rate_limited", local: true });
    expect(calls).toHaveLength(0);
  });

  it("каждая попытка, включая повтор, считается отдельным вызовом", async () => {
    const onModelCall = vi.fn();
    const { fetch } = fakeFetch((_request, index) =>
      index === 0 ? json({ error: { message: "busy" } }, 503) : json(successBody(provider, withTasks)),
    );
    await summarizeMeeting("…", { fetch, onModelCall, retry: { sleep: async () => {} } });
    expect(onModelCall).toHaveBeenCalledTimes(2);
  });
});

describe("лимит и запасной путь Anthropic", () => {
  it("повторный запрос без output_config тоже расходует лимит", async () => {
    stubAllProviderEnv("anthropic");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const onModelCall = vi.fn();
    const { fetch } = fakeFetch((request) =>
      request.body.output_config
        ? json({ type: "error", error: { type: "invalid_request_error", message: "output_config is not supported" } }, 400)
        : json(successBody("anthropic", withTasks)),
    );
    await summarizeMeeting("…", { fetch, onModelCall });
    expect(onModelCall).toHaveBeenCalledTimes(2);
  });
});
