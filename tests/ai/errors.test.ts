// @vitest-environment node
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { describe, expect, it } from "vitest";
import {
  MeetingAiError,
  classifyProviderError,
  isRetryableError,
  parseRetryAfterMs,
  type MeetingAiErrorKind,
} from "@/lib/ai/errors";

const openaiError = (status: number, headers = new Headers()) =>
  OpenAI.APIError.generate(status, { message: "detail sk-secret" }, "detail sk-secret", headers);
const anthropicError = (status: number, headers = new Headers()) =>
  Anthropic.APIError.generate(
    status,
    { type: "error", error: { type: "api_error", message: "detail sk-secret" } },
    "detail sk-secret",
    headers,
  );

const STATUS_TABLE: [number, MeetingAiErrorKind][] = [
  [400, "upstream_error"],
  [401, "not_configured"],
  [402, "not_configured"],
  [403, "not_configured"],
  [404, "not_configured"], // неверное имя модели — ошибка конфигурации, а не временный сбой
  [408, "timeout"],
  [422, "upstream_error"],
  [429, "rate_limited"],
  [500, "upstream_unavailable"],
  [502, "upstream_unavailable"],
  [503, "upstream_unavailable"],
  [504, "upstream_unavailable"],
  [529, "upstream_unavailable"],
];

describe.each([
  ["OpenAI SDK", openaiError],
  ["Anthropic SDK", anthropicError],
])("classifyProviderError: HTTP-статусы (%s)", (_sdk, make) => {
  it.each(STATUS_TABLE)("HTTP %i → %s", (status, kind) => {
    const error = classifyProviderError(make(status), "google");
    expect(error).toBeInstanceOf(MeetingAiError);
    expect(error.kind).toBe(kind);
    expect(error.upstreamStatus).toBe(status);
    expect(error.provider).toBe("google");
  });

  it("не копирует текст ошибки провайдера в message и detail", () => {
    const error = classifyProviderError(make(401));
    expect(error.message).not.toContain("sk-secret");
    expect(error.detail ?? "").not.toContain("sk-secret");
  });

  it("читает Retry-After из заголовков ответа", () => {
    const error = classifyProviderError(make(429, new Headers({ "retry-after": "7" })));
    expect(error.retryAfterMs).toBe(7_000);
  });
});

describe("classifyProviderError: сеть, таймаут, отмена", () => {
  it.each([
    ["OpenAI: таймаут", () => new OpenAI.APIConnectionTimeoutError(), "timeout"],
    ["Anthropic: таймаут", () => new Anthropic.APIConnectionTimeoutError(), "timeout"],
    ["OpenAI: сеть", () => new OpenAI.APIConnectionError({ message: "ECONNRESET" }), "upstream_unavailable"],
    ["Anthropic: сеть", () => new Anthropic.APIConnectionError({ message: "ECONNRESET" }), "upstream_unavailable"],
    ["OpenAI: отмена", () => new OpenAI.APIUserAbortError(), "aborted"],
    ["Anthropic: отмена", () => new Anthropic.APIUserAbortError(), "aborted"],
    ["нативный AbortError", () => new DOMException("x", "AbortError"), "aborted"],
    ["нативный TimeoutError", () => new DOMException("x", "TimeoutError"), "timeout"],
    ["неизвестное исключение", () => new Error("boom"), "upstream_error"],
    ["не Error", () => "строка", "upstream_error"],
  ] as [string, () => unknown, MeetingAiErrorKind][])("%s → %s", (_name, make, kind) => {
    expect(classifyProviderError(make()).kind).toBe(kind);
  });

  it("уже классифицированную ошибку возвращает без изменений", () => {
    const original = new MeetingAiError("refused", { provider: "anthropic" });
    expect(classifyProviderError(original, "openai")).toBe(original);
  });
});

describe("isRetryableError", () => {
  it.each<[MeetingAiErrorKind, number | undefined, boolean]>([
    ["rate_limited", 429, true],
    ["upstream_unavailable", 503, true],
    ["upstream_unavailable", 529, true],
    ["timeout", 408, true],
    ["timeout", undefined, false], // общий срок вышел — повторять нечем
    ["not_configured", 401, false],
    ["upstream_error", 400, false],
    ["refused", undefined, false],
    ["incomplete", undefined, false],
    ["invalid_output", undefined, false],
    ["aborted", undefined, false],
  ])("%s (HTTP %s) → повтор: %s", (kind, upstreamStatus, expected) => {
    expect(isRetryableError(new MeetingAiError(kind, { upstreamStatus }))).toBe(expected);
  });
});

describe("parseRetryAfterMs", () => {
  const now = () => Date.parse("2026-12-21T10:00:00Z");

  it("секунды", () => expect(parseRetryAfterMs(new Headers({ "retry-after": "3" }))).toBe(3_000));
  it("дробные секунды", () => expect(parseRetryAfterMs(new Headers({ "retry-after": "0.5" }))).toBe(500));
  it("retry-after-ms приоритетнее", () => {
    expect(parseRetryAfterMs(new Headers({ "retry-after-ms": "250", "retry-after": "9" }))).toBe(250);
  });
  it("HTTP-дата", () => {
    expect(parseRetryAfterMs(new Headers({ "retry-after": "Mon, 21 Dec 2026 10:00:05 GMT" }), now)).toBe(5_000);
  });
  it("дата в прошлом → 0", () => {
    expect(parseRetryAfterMs(new Headers({ "retry-after": "Mon, 21 Dec 2026 09:00:00 GMT" }), now)).toBe(0);
  });
  it("обычный объект заголовков", () => {
    expect(parseRetryAfterMs({ "retry-after": "2" })).toBe(2_000);
  });
  it.each([[undefined], [null], [new Headers()], [new Headers({ "retry-after": "soon" })], [new Headers({ "retry-after": "" })]])(
    "нет или нечитаемо → undefined",
    (headers) => expect(parseRetryAfterMs(headers as Headers)).toBeUndefined(),
  );
});
