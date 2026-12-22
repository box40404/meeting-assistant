/** Максимальная длина расшифровки в символах. Текст никогда не обрезается молча. */
export const MAX_TRANSCRIPT_CHARS = 120_000;

/**
 * Жёсткий предел размера тела запроса (байты). 120 000 символов кириллицы — это
 * около 240 КБ в UTF-8, лимит оставляет запас на JSON-экранирование.
 */
export const MAX_REQUEST_BODY_BYTES = 1_000_000;

export const SUMMARIZE_ENDPOINT = "/api/meetings/summarize";
