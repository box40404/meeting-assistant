import "server-only";
import { MeetingAiError, classifyProviderError, isRetryableError } from "@/lib/ai/errors";
import type { AiProviderName } from "@/lib/ai/providers/types";

/**
 * Число ПОВТОРОВ после первой попытки (всего попыток — MAX_RETRIES + 1).
 * Повторы выполняет только этот модуль; SDK вызываются с maxRetries: 0, чтобы
 * политика была одна для всех провайдеров и укладывалась в общий срок.
 */
export const MAX_RETRIES = 1;
const BASE_DELAY_MS = 500;
const MAX_DELAY_MS = 8_000;

export type RetryOptions = {
  /** Общий бюджет времени на ВСЮ операцию (все попытки и паузы между ними). */
  timeoutMs: number;
  signal?: AbortSignal;
  provider?: AiProviderName;
  maxRetries?: number;
  /** Подмена для тестов. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  random?: () => number;
  now?: () => number;
};

/**
 * Пауза перед повтором: экспоненциальная (500 мс, 1 с, 2 с … до 8 с) с «равным jitter»
 * (случайная половина), чтобы параллельные клиенты не повторяли запросы синхронно.
 * Если провайдер прислал Retry-After, ждём не меньше этого времени.
 */
export function computeRetryDelayMs(
  retryIndex: number,
  retryAfterMs?: number,
  random: () => number = Math.random,
): number {
  const exponential = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** retryIndex);
  const jittered = exponential / 2 + random() * (exponential / 2);
  return retryAfterMs === undefined ? jittered : Math.max(retryAfterMs, jittered);
}

export function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Выполняет `operation` с ограниченным числом повторов временных ошибок
 * (429, 5xx, 529, сеть) в рамках ОДНОГО общего срока.
 *
 * Не повторяются: ошибки авторизации и конфигурации, отказ модели, неполный или
 * некорректный ответ (повторная генерация — это новые расходы без гарантии результата),
 * отмена клиентом и исчерпанный срок. Другой провайдер не подставляется никогда.
 */
export async function runWithRetry<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  const {
    timeoutMs,
    signal: clientSignal,
    provider,
    maxRetries = MAX_RETRIES,
    sleep = abortableSleep,
    random = Math.random,
    now = () => performance.now(),
  } = options;

  // Единый срок на всю операцию, включая повторы. Без него таймаут применялся бы
  // к каждой попытке отдельно, и обработка могла бы длиться и стоить в разы больше.
  const deadline = AbortSignal.timeout(timeoutMs);
  const signal = clientSignal ? AbortSignal.any([clientSignal, deadline]) : deadline;
  const startedAt = now();

  const normalize = (raw: unknown): MeetingAiError => {
    // Исход, который уже определил адаптер (отказ модели, неполный ответ), важнее состояния сигналов:
    // иначе настоящая причина терялась бы, если срок истёк в тот же момент.
    if (raw instanceof MeetingAiError) return raw;
    // Клиент отменил запрос — это «отмена», что бы ни сообщил SDK.
    if (clientSignal?.aborted) return new MeetingAiError("aborted", { cause: raw, provider });
    // Срок вышел, а клиент не отменял: SDK сообщит об «отмене», но это таймаут.
    if (deadline.aborted) return new MeetingAiError("timeout", { cause: raw, provider });
    return classifyProviderError(raw, provider);
  };

  for (let retryIndex = 0; ; retryIndex += 1) {
    if (signal.aborted) throw normalize(signal.reason);

    try {
      return await operation(signal);
    } catch (raw) {
      const error = normalize(raw);
      if (retryIndex >= maxRetries || !isRetryableError(error)) throw error;

      const delay = computeRetryDelayMs(retryIndex, error.retryAfterMs, random);
      const remaining = timeoutMs - (now() - startedAt);
      if (delay >= remaining) throw error;

      try {
        await sleep(delay, signal);
      } catch (abortReason) {
        throw normalize(abortReason);
      }
    }
  }
}
