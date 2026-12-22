import { describe, expect, it } from "vitest";
import { splitSummary } from "@/features/meeting/format-summary";

describe("splitSummary", () => {
  it("делит текст на абзацы по пустой строке", () => {
    expect(splitSummary("Первый абзац.\n\nВторой абзац.")).toEqual([
      { kind: "paragraph", text: "Первый абзац." },
      { kind: "paragraph", text: "Второй абзац." },
    ]);
  });

  it("выделяет абзац «Решения:» в отдельный блок без префикса", () => {
    expect(splitSummary("Обсудили запуск.\n\nРешения: цену фиксируем после среды.")).toEqual([
      { kind: "paragraph", text: "Обсудили запуск." },
      { kind: "decisions", text: "цену фиксируем после среды." },
    ]);
  });

  it("если формат не соблюдён, оставляет обычный абзац; пустые абзацы отбрасывает", () => {
    expect(splitSummary("Решения:\n\n\n\nЕщё текст")).toEqual([
      { kind: "paragraph", text: "Решения:" },
      { kind: "paragraph", text: "Ещё текст" },
    ]);
  });
});
