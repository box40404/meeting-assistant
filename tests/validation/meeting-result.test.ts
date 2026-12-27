import { describe, expect, it } from "vitest";
import { meetingResultSchema } from "@/lib/validation/meeting";

const task = { description: "Подготовить отчёт", assignee: null, deadline: null };
const parse = (summary: string, tasks: unknown[]) => meetingResultSchema.parse({ summary, tasks });
const accepts = (tasks: unknown[]) => meetingResultSchema.safeParse({ summary: "Итог", tasks }).success;
const field = (value: string) => parse("Итог", [{ ...task, assignee: value, deadline: value }]).tasks[0];

describe("заглушки вместо null", () => {
  it.each([
    "null", "NULL", "None", "undefined", "n/a", "-", "–", "—", "нет", "Неизвестно",
    "не указан", " Не указано. ", "не назначен", "не названа", "не определён",
    "Имя ответственного или null", "Исходная формулировка срока или null",
  ])("%j → ответственный и срок не названы", (value) => {
    expect(field(value)).toMatchObject({ assignee: null, deadline: null });
  });

  it.each(["Анна", "Нетребко", "Нина", "отдел None-QA", "до пятницы", "не позже среды", "не указан в договоре"])(
    "%j остаётся как есть",
    (value) => {
      expect(field(value)).toMatchObject({ assignee: value, deadline: value });
    },
  );
});

describe("задачи без описания", () => {
  it("отбрасываются, остальные сохраняются в прежнем порядке", () => {
    const tasks = [
      { ...task, description: "Первая" },
      { ...task, description: "  " },
      { ...task, description: "Вторая" },
      { ...task, description: "" },
    ];
    expect(parse("Итог", tasks).tasks.map((t) => t.description)).toEqual(["Первая", "Вторая"]);
  });

  it("если без описания все задачи, это сбой модели, а не «задач не было»", () => {
    expect(accepts([{ ...task, description: " " }, { ...task, description: "" }])).toBe(false);
  });

  it("неверные типы по-прежнему отклоняют ответ: молча терять настоящую задачу нельзя", () => {
    expect(accepts([task, { ...task, assignee: 5 }])).toBe(false);
    expect(accepts([task, { ...task, description: 7 }])).toBe(false);
    expect(accepts([task, null])).toBe(false);
  });
});

describe("превышение объёма обрезается с видимой пометкой", () => {
  const many = (count: number) => Array.from({ length: count }, (_, i) => ({ ...task, description: `Задача ${i + 1}` }));

  it("ровно 100 задач — без пометки", () => {
    const result = parse("Итог", many(100));
    expect(result.tasks).toHaveLength(100);
    expect(result.summary).toBe("Итог");
  });

  it("101 задача → первые 100 и пометка в резюме отдельным абзацем", () => {
    const result = parse("Итог", many(101));
    expect(result.tasks).toHaveLength(100);
    expect(result.tasks.at(-1)?.description).toBe("Задача 100");
    expect(result.summary).toBe("Итог\n\nПоказаны первые 100 задач из 101.");
  });

  it("пустые задачи не входят в подсчёт", () => {
    const result = parse("Итог", [...many(100), { ...task, description: " " }]);
    expect(result.summary).toBe("Итог");
  });

  it("длинное резюме обрезается до 8000 знаков с многоточием, пометка о задачах при этом не теряется", () => {
    const summary = parse("а".repeat(9_000), many(150)).summary;
    expect(summary).toHaveLength(8_000);
    expect(summary).toMatch(/а…\n\nПоказаны первые 100 задач из 150\.$/);
    expect(parse("б".repeat(8_000), []).summary).toBe("б".repeat(8_000));
  });

  it("длинные описание, ответственный и срок обрезаются, а не отклоняют ответ", () => {
    const [result] = parse("Итог", [{ description: "д".repeat(5_000), assignee: "а".repeat(500), deadline: "с".repeat(500) }]).tasks;
    expect(result?.description).toHaveLength(1_000);
    expect(result?.assignee).toHaveLength(200);
    expect(result?.deadline).toHaveLength(200);
    expect(result?.description.endsWith("…")).toBe(true);
  });
});
