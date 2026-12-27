import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import type { AiProviderName } from "@/lib/ai/providers/types";

export type MeetingAiErrorKind =
  | "not_configured"
  | "rate_limited"
  | "timeout"
  | "upstream_unavailable"
  | "upstream_error"
  | "refused"
  | "incomplete"
  | "invalid_output"
  | "aborted";

type ErrorOptions = {
  cause?: unknown;
  upstreamStatus?: number;
  provider?: AiProviderName;
  /** Короткое пояснение для ЛОГОВ. Только константы кода (имена переменных и т. п.), никаких данных запроса и ключей. */
  detail?: string;
  retryAfterMs?: number;
  /** Отказ нашего собственного лимита, а не провайдера: повторять бессмысленно. */
  local?: boolean;
};

/**
 * Внутренняя ошибка интеграции с моделью. `message`, `detail` и `cause` — только для
 * логов/отладки, пользователю они никогда не показываются (см. lib/api/error-response.ts).
 */
export class MeetingAiError extends Error {
  readonly kind: MeetingAiErrorKind;
  readonly upstreamStatus?: number;
  readonly provider?: AiProviderName;
  readonly detail?: string;
  readonly retryAfterMs?: number;
  readonly local: boolean;

  constructor(kind: MeetingAiErrorKind, options?: ErrorOptions) {
    super(`MeetingAiError: ${kind}`, { cause: options?.cause });
    this.name = "MeetingAiError";
    this.kind = kind;
    this.upstreamStatus = options?.upstreamStatus;
    this.provider = options?.provider;
    this.detail = options?.detail;
    this.retryAfterMs = options?.retryAfterMs;
    this.local = options?.local ?? false;
  }
}

export function isRetryableError(error: MeetingAiError): boolean {
  if (error.local) return false;
  if (error.kind === "rate_limited" || error.kind === "upstream_unavailable") return true;
  // 408 от самого провайдера (не наш общий срок: он обрабатывается отдельно в retry.ts).
  return error.kind === "timeout" && error.upstreamStatus === 408;
}

type HeadersLike = Headers | Record<string, string | null | undefined> | null | undefined;

function readHeader(headers: HeadersLike, name: string): string | null {
  if (!headers) return null;
  if (typeof (headers as Headers).get === "function") return (headers as Headers).get(name);
  const value = (headers as Record<string, string | null | undefined>)[name];
  return value ?? null;
}

export function parseRetryAfterMs(headers: HeadersLike, now: () => number = Date.now): number | undefined {
  const ms = Number(readHeader(headers, "retry-after-ms"));
  if (Number.isFinite(ms) && ms >= 0 && readHeader(headers, "retry-after-ms") !== null) return ms;

  const raw = readHeader(headers, "retry-after");
  if (raw === null || raw.trim() === "") return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(raw);
  if (!Number.isNaN(date)) return Math.max(0, date - now());
  return undefined;
}

function classifyStatus(status: number | undefined): MeetingAiErrorKind {
  // 401/402/403 — неверный ключ, нет средств, нет доступа; 404 — несуществующая модель или адрес
  // (типичная опечатка в <ПРОВАЙДЕР>_MODEL). Это проблема конфигурации, а не временный сбой.
  if (status === 401 || status === 402 || status === 403 || status === 404) return "not_configured";
  if (status === 429) return "rate_limited";
  if (status === 408) return "timeout";
  // 500, 502, 503, 504 и 529 (перегрузка Anthropic).
  if (typeof status === "number" && status >= 500) return "upstream_unavailable";
  // 400 и прочие 4xx: запрос не принят, повтор того же запроса бесполезен.
  return "upstream_error";
}

const isAbort = (e: unknown) =>
  e instanceof OpenAI.APIUserAbortError ||
  e instanceof Anthropic.APIUserAbortError ||
  (e instanceof Error && e.name === "AbortError");
const isTimeout = (e: unknown) =>
  e instanceof OpenAI.APIConnectionTimeoutError ||
  e instanceof Anthropic.APIConnectionTimeoutError ||
  (e instanceof Error && e.name === "TimeoutError");
const isConnection = (e: unknown) =>
  e instanceof OpenAI.APIConnectionError || e instanceof Anthropic.APIConnectionError;

/** Приводит исключение SDK (OpenAI или Anthropic) или сети к MeetingAiError. Тексты исходных ошибок остаются только в `cause`. */
export function classifyProviderError(error: unknown, provider?: AiProviderName): MeetingAiError {
  if (error instanceof MeetingAiError) return error;

  // Порядок важен: Timeout и UserAbort — подклассы более общих ошибок.
  if (isAbort(error)) return new MeetingAiError("aborted", { cause: error, provider });
  if (isTimeout(error)) return new MeetingAiError("timeout", { cause: error, provider });
  if (isConnection(error)) return new MeetingAiError("upstream_unavailable", { cause: error, provider });

  if (error instanceof OpenAI.APIError || error instanceof Anthropic.APIError) {
    const status = error.status;
    return new MeetingAiError(classifyStatus(status), {
      cause: error,
      provider,
      upstreamStatus: status,
      retryAfterMs: parseRetryAfterMs(error.headers as HeadersLike),
    });
  }
  return new MeetingAiError("upstream_error", { cause: error, provider });
}
