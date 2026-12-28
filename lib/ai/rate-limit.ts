import "server-only";
import { MeetingAiError } from "@/lib/ai/errors";

export const MODEL_CALLS_PER_MINUTE = 5;
const WINDOW_MS = 60_000;

/** Время последних обращений к модели. Один общий счётчик на процесс сервера. */
const calls: number[] = [];

/**
 * Занимает место под один вызов модели в скользящем окне или бросает `rate_limited`.
 * Лимит общий, а не по IP: заголовки с адресом клиента без доверенного прокси подделываются,
 * а цель — ограничить расходы. При нескольких экземплярах приложения у каждого свой счётчик.
 */
export function takeModelCallSlot(now: number = performance.now()): void {
  while (calls[0] !== undefined && now - calls[0] >= WINDOW_MS) calls.shift();
  if (calls[0] !== undefined && calls.length >= MODEL_CALLS_PER_MINUTE) {
    throw new MeetingAiError("rate_limited", {
      local: true,
      retryAfterMs: WINDOW_MS - (now - calls[0]),
      detail: `локальный лимит: ${MODEL_CALLS_PER_MINUTE} вызовов модели в минуту`,
    });
  }
  calls.push(now);
}

/** Только для тестов. */
export function resetModelCallLimit(): void {
  calls.length = 0;
}
