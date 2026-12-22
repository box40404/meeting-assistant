import { SUMMARIZE_ENDPOINT } from "@/lib/constants";
import type { ApiErrorBody, MeetingResult } from "@/types/meeting";

/** Чуть больше серверного таймаута, чтобы сервер успел ответить понятной ошибкой. */
const CLIENT_TIMEOUT_MS = 125_000;

const MESSAGES = {
  network: "Не удалось связаться с сервером. Проверьте подключение к интернету и повторите попытку.",
  timeout: "Не дождались ответа. Повторите попытку или сократите текст.",
  generic: "Не удалось обработать расшифровку. Повторите попытку.",
  badResponse: "Получен некорректный ответ сервера. Повторите попытку.",
} as const;

/** Ошибка с текстом, безопасным для показа пользователю. */
export class SummarizeRequestError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const isNullableString = (value: unknown) => value === null || typeof value === "string";

/** Лёгкая проверка формы ответа нашего же API (Zod на клиент не тащим). */
export function isMeetingResult(value: unknown): value is MeetingResult {
  if (!isRecord(value) || typeof value.summary !== "string" || !Array.isArray(value.tasks)) {
    return false;
  }
  return value.tasks.every(
    (task) =>
      isRecord(task) &&
      typeof task.description === "string" &&
      isNullableString(task.assignee) &&
      isNullableString(task.deadline),
  );
}

function errorMessageFrom(body: unknown): string | null {
  if (!isRecord(body)) return null;
  const error = (body as Partial<ApiErrorBody>).error;
  return isRecord(error) && typeof error.message === "string" && error.message ? error.message : null;
}

/**
 * Отправляет расшифровку на собственный API приложения.
 * Отмену по `signal` (например, при закрытии страницы) пробрасывает как есть,
 * все остальные сбои превращает в SummarizeRequestError.
 *
 * Таймаут и объединение сигналов сделаны вручную: `AbortSignal.any()` недоступен
 * в части поддерживаемых браузеров (например, Safari до 17.4), и с ним форма там не работала бы.
 */
export async function requestSummary(transcript: string, signal?: AbortSignal): Promise<MeetingResult> {
  const controller = new AbortController();
  let timedOut = false;

  const abortFromOutside = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener("abort", abortFromOutside, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, CLIENT_TIMEOUT_MS);

  try {
    let response: Response;
    try {
      response = await fetch(SUMMARIZE_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript }),
        signal: controller.signal,
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      if (timedOut) throw new SummarizeRequestError(MESSAGES.timeout);
      throw new SummarizeRequestError(MESSAGES.network);
    }

    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      // Тело не JSON (или чтение прервано) — разберём ниже по статусу.
    }
    if (timedOut) throw new SummarizeRequestError(MESSAGES.timeout);

    if (!response.ok) {
      throw new SummarizeRequestError(errorMessageFrom(body) ?? MESSAGES.generic);
    }
    if (!isMeetingResult(body)) {
      throw new SummarizeRequestError(MESSAGES.badResponse);
    }
    return body;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abortFromOutside);
  }
}
