import { describe, expect, it } from "vitest";
import { MAX_TRANSCRIPT_CHARS } from "@/lib/constants";
import { checkTranscript } from "@/lib/validation/transcript";

describe("checkTranscript", () => {
  it("принимает обычный текст", () => {
    expect(checkTranscript("Анна: начинаем встречу.")).toBeNull();
  });

  it.each([["пустая строка", ""], ["пробелы и переводы строк", "  \n\t  "]])(
    "отклоняет: %s",
    (_name, text) => {
      expect(checkTranscript(text)?.kind).toBe("empty");
    },
  );

  it.each([
    ["пробел неразрывный", "\u00a0\u00a0"],
    ["пробел нулевой ширины U+200B", "\u200b\u200b"],
    ["BOM и word joiner", "\ufeff\u2060"],
    ["смесь невидимых символов", " \u200b\n\ufeff\t"],
  ])("считает пустым: %s", (_name, text) => {
    expect(checkTranscript(text)?.kind).toBe("empty");
  });

  it("невидимые символы рядом с текстом не мешают и текст не меняется", () => {
    expect(checkTranscript("\u200bПривет\u200b")).toBeNull();
  });

  it("принимает текст ровно на границе лимита и отклоняет превышение", () => {
    expect(checkTranscript("а".repeat(MAX_TRANSCRIPT_CHARS))).toBeNull();
    const problem = checkTranscript("а".repeat(MAX_TRANSCRIPT_CHARS + 1));
    expect(problem?.kind).toBe("too_long");
    expect(problem?.message).toMatch(/не обрезается/);
  });
});
