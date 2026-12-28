/**
 * Общий контракт AI-провайдера. Адаптер отвечает только за своё API:
 * собрать запрос, отправить, проверить статус завершения (refusal / incomplete /
 * пустой ответ) и вернуть СЫРОЙ текст модели. Разбор JSON и проверка Zod-схемой —
 * общие для всех провайдеров (lib/ai/parse-result.ts) и в адаптерах не дублируются.
 */

export const AI_PROVIDERS = ["openai", "google", "deepseek", "anthropic"] as const;
export type AiProviderName = (typeof AI_PROVIDERS)[number];

/**
 * Лимит выходных токенов. Для моделей с «рассуждениями» в него входят и «мысли»,
 * поэтому значение с запасом: резюме и список задач занимают малую часть.
 */
export const MAX_OUTPUT_TOKENS = 16_000;

/** Имя структурированного ответа для провайдеров, которым оно нужно (OpenAI, Gemini). */
export const STRUCTURED_OUTPUT_NAME = "meeting_summary";

export type ProviderRequest = {
  system: string;
  /** Пользовательское сообщение с расшифровкой (данные, а не инструкции). */
  user: string;
  /** Общий сигнал: срок на всю обработку + отмена клиентом. */
  signal: AbortSignal;
  /** Таймаут одного HTTP-запроса. Повторы выполняет lib/ai/retry.ts, SDK повторов не делает. */
  timeoutMs: number;
  /**
   * Первый запрос каждой попытки уже учтён вызывающим кодом. Адаптер вызывает это только перед
   * ДОПОЛНИТЕЛЬНЫМ обращением к API внутри той же попытки; вызов может бросить и отменить его.
   */
  onExtraModelCall?: () => void;
};

export interface AiProvider {
  readonly name: AiProviderName;
  /**
   * Возвращает текст ответа модели. Бросает MeetingAiError для отказа модели,
   * неполной генерации и пустого ответа; ошибки SDK/сети пробрасывает как есть —
   * их классифицирует общий слой повторов.
   */
  generate(request: ProviderRequest): Promise<string>;
}
