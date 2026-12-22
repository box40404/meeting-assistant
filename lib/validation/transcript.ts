import { MAX_TRANSCRIPT_CHARS } from "@/lib/constants";

export type TranscriptProblem =
  | { kind: "empty"; message: string }
  | { kind: "too_long"; message: string };

const nf = new Intl.NumberFormat("ru-RU");

export const EMPTY_TRANSCRIPT_MESSAGE = "Вставьте текст расшифровки встречи, чтобы начать.";

export function tooLongMessage(length?: number): string {
  const limit = nf.format(MAX_TRANSCRIPT_CHARS);
  if (length === undefined) {
    return `Расшифровка слишком длинная: максимум ${limit} символов.`;
  }
  const excess = nf.format(length - MAX_TRANSCRIPT_CHARS);
  return `Расшифровка слишком длинная: максимум ${limit} символов, сейчас на ${excess} больше. Сократите текст — автоматически он не обрезается.`;
}

/** Пробельные и «нулевой ширины» символы (U+200B–200D, U+2060, U+FEFF), которые `trim()` не убирает. */
const INVISIBLE = /[\s\u200B-\u200D\u2060\uFEFF]/g;

/**
 * Единые правила для клиента и сервера. Не зависит от Zod, чтобы не попадать
 * в клиентский бандл. Невидимые символы игнорируются только для проверки «пусто / не пусто», сам текст не меняется.
 */
export function checkTranscript(text: string): TranscriptProblem | null {
  if (text.replace(INVISIBLE, "").length === 0) {
    return { kind: "empty", message: EMPTY_TRANSCRIPT_MESSAGE };
  }
  if (text.length > MAX_TRANSCRIPT_CHARS) {
    return { kind: "too_long", message: tooLongMessage(text.length) };
  }
  return null;
}
