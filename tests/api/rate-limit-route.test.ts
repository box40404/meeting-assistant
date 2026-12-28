// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/meetings/summarize/route";
import { resetModelCallLimit } from "@/lib/ai/rate-limit";
import { fakeFetch, json, stubAllProviderEnv, successBody, withTasks } from "../ai/helpers";

// Здесь суммаризация не подменяется: проверяется, что маршрут действительно подключает лимит.

const post = (body: unknown = { transcript: "Анна: сделаю отчёт." }, headers: Record<string, string> = {}) =>
  POST(
    new Request("http://localhost/api/meetings/summarize", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );

function upstream(status = 200) {
  const fake = fakeFetch(() =>
    status === 200 ? json(successBody("openai", withTasks)) : json({ error: { message: "x" } }, status, { "retry-after": "0" }),
  );
  vi.stubGlobal("fetch", fake.impl);
  return fake;
}

const statuses = async (count: number) => {
  const result: number[] = [];
  for (let i = 0; i < count; i += 1) result.push((await post()).status);
  return result;
};

beforeEach(() => {
  resetModelCallLimit();
  stubAllProviderEnv("openai");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/meetings/summarize: лимит 5 обращений к модели в минуту", () => {
  it("шестой запрос получает 429 с Retry-After, и модель не вызывается", async () => {
    const { calls } = upstream();
    expect(await statuses(5)).toEqual([200, 200, 200, 200, 200]);

    const blocked = await post();
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).error.code).toBe("rate_limited");
    const retryAfter = Number(blocked.headers.get("retry-after"));
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);
    expect(calls).toHaveLength(5);
  });

  it("через минуту запросы снова проходят", async () => {
    const realNow = performance.now.bind(performance);
    let offset = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => realNow() + offset);
    try {
      upstream();
      await statuses(5);
      expect((await post()).status).toBe(429);
      offset = 60_000;
      expect((await post()).status).toBe(200);
    } finally {
      clock.mockRestore();
    }
  });

  it("отклонённые по вводу или источнику запросы лимит не расходуют", async () => {
    const { calls } = upstream();
    for (let i = 0; i < 6; i += 1) {
      expect((await post({ transcript: "   " })).status).toBe(400);
      expect((await post(undefined, { Origin: "https://evil.example" })).status).toBe(403);
    }
    expect(await statuses(5)).toEqual([200, 200, 200, 200, 200]);
    expect(calls).toHaveLength(5);
  });

  it("повторы при сбое провайдера расходуют тот же лимит: всего не больше 5 обращений", async () => {
    const { calls } = upstream(503);
    expect(await statuses(3)).toEqual([503, 503, 429]);
    expect(calls).toHaveLength(5);
  });
});
