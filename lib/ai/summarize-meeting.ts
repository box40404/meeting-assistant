import "server-only";
import { readAiConfig } from "@/lib/ai/config";
import { parseMeetingResultText } from "@/lib/ai/parse-result";
import { SYSTEM_INSTRUCTIONS, buildUserInput } from "@/lib/ai/prompt";
import { createProvider, type ProviderDeps } from "@/lib/ai/providers/factory";
import { runWithRetry, type RetryOptions } from "@/lib/ai/retry";
import type { MeetingResult } from "@/types/meeting";

export type SummarizeOptions = ProviderDeps & {
  signal?: AbortSignal;
  /** Вызывается перед каждым обращением к модели, включая повторы. */
  onModelCall?: () => void;
  /** Подмена паузы/случайности/числа повторов — для быстрых детерминированных тестов. */
  retry?: Pick<RetryOptions, "sleep" | "random" | "now" | "maxRetries">;
};

/**
 * Единая точка вызова модели и общая для всех провайдеров логика: конфигурация → промпт → адаптер
 * (ограниченные повторы в рамках общего срока) → разбор JSON → Zod. Возвращает проверенный
 * результат или бросает MeetingAiError.
 */
export async function summarizeMeeting(
  transcript: string,
  options: SummarizeOptions = {},
): Promise<MeetingResult> {
  const config = readAiConfig();
  const provider = createProvider(config, options);
  const user = buildUserInput(transcript, crypto.randomUUID());

  const text = await runWithRetry(
    (signal) => {
      options.onModelCall?.();
      return provider.generate({
        system: SYSTEM_INSTRUCTIONS,
        user,
        signal,
        timeoutMs: config.timeoutMs,
        onExtraModelCall: options.onModelCall,
      });
    },
    { timeoutMs: config.timeoutMs, signal: options.signal, provider: provider.name, ...options.retry },
  );

  return parseMeetingResultText(text, provider.name);
}
