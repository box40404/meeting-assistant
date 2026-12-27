// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/meetings/summarize/route";
import { summarizeMeeting } from "@/lib/ai/summarize-meeting";
import { checkRequestSource, type RequestSourceVerdict } from "@/lib/api/request-guard";

vi.mock("@/lib/ai/summarize-meeting", () => ({ summarizeMeeting: vi.fn() }));
const summarize = vi.mocked(summarizeMeeting);

const URL = "http://app.local/api/meetings/summarize";
const JSON_TYPE = { "content-type": "application/json" };
// Объект вместо Request: настоящий Request не позволяет задать Host.
const verdict = (headers: Record<string, string>) =>
  checkRequestSource({ url: URL, headers: new Headers(headers) } as Request);

describe("checkRequestSource", () => {
  it.each<[string, Record<string, string>, RequestSourceVerdict]>([
    ["нет Content-Type", {}, "unsupported_media_type"],
    ["text/plain (уходит с чужого сайта без preflight)", { "content-type": "text/plain" }, "unsupported_media_type"],
    ["данные формы", { "content-type": "application/x-www-form-urlencoded" }, "unsupported_media_type"],
    ["похожий, но другой тип", { "content-type": "application/jsonp" }, "unsupported_media_type"],
    ["JSON с параметрами и в другом регистре", { "content-type": "Application/JSON; charset=utf-8" }, "ok"],
    ["не браузер: ни Origin, ни Sec-Fetch-Site", JSON_TYPE, "ok"],
    ["Sec-Fetch-Site: same-origin", { ...JSON_TYPE, "sec-fetch-site": "same-origin" }, "ok"],
    ["Sec-Fetch-Site: none", { ...JSON_TYPE, "sec-fetch-site": "none" }, "ok"],
    ["Sec-Fetch-Site: cross-site", { ...JSON_TYPE, "sec-fetch-site": "cross-site" }, "foreign_origin"],
    ["Sec-Fetch-Site: same-site (соседний поддомен)", { ...JSON_TYPE, "sec-fetch-site": "same-site" }, "foreign_origin"],
    ["прокси переписал Host, но браузер сказал same-origin", { ...JSON_TYPE, "sec-fetch-site": "same-origin", origin: "https://public.example", host: "internal:3000" }, "ok"],
    ["http без Sec-Fetch-Site: Origin совпадает с Host", { ...JSON_TYPE, origin: "http://app.local", host: "app.local" }, "ok"],
    ["http: чужой Origin", { ...JSON_TYPE, origin: "http://evil.example", host: "app.local" }, "foreign_origin"],
    ["http: тот же хост, другой порт", { ...JSON_TYPE, origin: "http://app.local:8080", host: "app.local" }, "foreign_origin"],
    ["прокси передаёт X-Forwarded-Host", { ...JSON_TYPE, origin: "https://public.example", host: "internal", "x-forwarded-host": "public.example" }, "ok"],
    ["без Host берётся адрес запроса", { ...JSON_TYPE, origin: "http://app.local" }, "ok"],
    ["Origin: null (sandbox, file://)", { ...JSON_TYPE, origin: "null", host: "app.local" }, "foreign_origin"],
  ])("%s → %s", (_name, headers, expected) => {
    expect(verdict(headers)).toBe(expected);
  });
});

describe("POST /api/meetings/summarize: защита источника", () => {
  const post = (headers: Record<string, string>) =>
    POST(new Request(URL, { method: "POST", headers, body: JSON.stringify({ transcript: "Анна: ок." }) }));

  beforeEach(() => {
    summarize.mockReset();
    summarize.mockResolvedValue({ summary: "Итог.", tasks: [] });
  });

  it.each([
    [415, { "Content-Type": "text/plain" }],
    [403, { "Content-Type": "application/json", "Sec-Fetch-Site": "cross-site" }],
    [403, { "Content-Type": "application/json", Origin: "https://evil.example" }],
  ])("отвечает %i и не вызывает модель", async (status, headers) => {
    const response = await post(headers as Record<string, string>);
    expect(response.status).toBe(status);
    expect((await response.json()).error.code).toBe("invalid_request");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(summarize).not.toHaveBeenCalled();
  });

  it("запрос собственного интерфейса проходит", async () => {
    const response = await post({ "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" });
    expect(response.status).toBe(200);
    expect(summarize).toHaveBeenCalledTimes(1);
  });
});
