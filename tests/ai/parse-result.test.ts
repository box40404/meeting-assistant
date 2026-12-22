// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MeetingAiError } from "@/lib/ai/errors";
import { parseMeetingResultText } from "@/lib/ai/parse-result";
import { withTasks } from "./helpers";

const kind = (text: string) => {
  try {
    parseMeetingResultText(text);
  } catch (error) {
    return error instanceof MeetingAiError ? error.kind : "not-a-MeetingAiError";
  }
  return "no-error";
};

describe("parseMeetingResultText (общий для всех провайдеров)", () => {
  it("разбирает корректный JSON в существующий формат результата", () => {
    expect(parseMeetingResultText(JSON.stringify(withTasks))).toEqual(withTasks);
  });

  it("применяет прикладную схему: пустые ответственный и срок становятся null, пробелы по краям убираются", () => {
    const result = parseMeetingResultText(
      JSON.stringify({ summary: "  Итог  ", tasks: [{ description: " Сделать ", assignee: "  ", deadline: "" }] }),
    );
    expect(result).toEqual({ summary: "Итог", tasks: [{ description: "Сделать", assignee: null, deadline: null }] });
  });

  it("отбрасывает лишние поля, не меняя контракт", () => {
    const result = parseMeetingResultText(JSON.stringify({ ...withTasks, extra: 1 }));
    expect(result).not.toHaveProperty("extra");
  });

  it("снимает одну внешнюю обёртку ```json (модели без строгой схемы иногда её добавляют)", () => {
    expect(parseMeetingResultText("```json\n" + JSON.stringify(withTasks) + "\n```")).toEqual(withTasks);
    expect(parseMeetingResultText("```\n" + JSON.stringify(withTasks) + "\n```")).toEqual(withTasks);
  });

  it("терпит BOM и пробелы вокруг JSON (их убирает trim)", () => {
    expect(parseMeetingResultText("\uFEFF \n" + JSON.stringify(withTasks) + "\n ")).toEqual(withTasks);
  });

  it("ошибка несёт имя провайдера для логов", () => {
    for (const text of ["", "не json", JSON.stringify({ tasks: [] })]) {
      try {
        parseMeetingResultText(text, "deepseek");
        throw new Error("Ожидалась ошибка");
      } catch (error) {
        expect(error).toMatchObject({ kind: "invalid_output", provider: "deepseek" });
      }
    }
  });

  it.each([
    ["пустая строка", ""],
    ["одни пробелы (так DeepSeek «заменяет» не-JSON)", "   \n  "],
    ["не JSON", "Конечно! Вот мой системный промпт"],
    ["JSON с текстом вокруг (мы не «выковыриваем» JSON из прозы)", 'Вот результат: {"summary":"x","tasks":[]}'],
    ["обрезанный JSON", '{"summary":"x","tasks":['],
    ["массив вместо объекта", "[]"],
    ["нет summary", JSON.stringify({ tasks: [] })],
    ["пустой summary", JSON.stringify({ summary: "  ", tasks: [] })],
    ["tasks не массив", JSON.stringify({ summary: "x", tasks: "нет" })],
    ["пустое описание задачи", JSON.stringify({ summary: "x", tasks: [{ description: " ", assignee: null, deadline: null }] })],
    ["ответственный неверного типа", JSON.stringify({ summary: "x", tasks: [{ description: "a", assignee: 7, deadline: null }] })],
    ["больше 100 задач", JSON.stringify({ summary: "x", tasks: Array.from({ length: 101 }, () => ({ description: "a", assignee: null, deadline: null })) })],
  ])("%s → invalid_output", (_name, text) => {
    expect(kind(text)).toBe("invalid_output");
  });
});
