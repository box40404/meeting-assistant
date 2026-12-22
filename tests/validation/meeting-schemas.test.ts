import { zodTextFormat } from "openai/helpers/zod";
import { describe, expect, it } from "vitest";
import { MAX_TRANSCRIPT_CHARS } from "@/lib/constants";
import {
  meetingResultSchema,
  modelOutputSchema,
  summarizeRequestSchema,
} from "@/lib/validation/meeting";

describe("summarizeRequestSchema", () => {
  it("принимает корректный запрос", () => {
    expect(summarizeRequestSchema.safeParse({ transcript: "Текст" }).success).toBe(true);
  });

  it.each([
    ["нет поля", {}],
    ["не строка", { transcript: 42 }],
    ["null", { transcript: null }],
    ["не объект", "строка"],
  ])("отклоняет некорректную форму: %s", (_name, body) => {
    expect(summarizeRequestSchema.safeParse(body).success).toBe(false);
  });

  it("помечает пустой и слишком длинный текст разными видами ошибок", () => {
    const kindOf = (transcript: string) => {
      const result = summarizeRequestSchema.safeParse({ transcript });
      if (result.success) return null;
      const issue = result.error.issues[0];
      return issue?.code === "custom" ? issue.params?.kind : undefined;
    };
    expect(kindOf("   ")).toBe("empty");
    expect(kindOf("а".repeat(MAX_TRANSCRIPT_CHARS + 1))).toBe("too_long");
  });
});

describe("meetingResultSchema (прикладной контракт)", () => {
  it("принимает результат с задачами, у которых нет ответственного или срока", () => {
    const parsed = meetingResultSchema.parse({
      summary: "Обсудили запуск.",
      tasks: [
        { description: "Подготовить рассылку", assignee: null, deadline: null },
        { description: "Выложить страницу", assignee: "Денис", deadline: "до пятницы" },
      ],
    });
    expect(parsed.tasks[0]).toEqual({ description: "Подготовить рассылку", assignee: null, deadline: null });
    expect(parsed.tasks[1]?.assignee).toBe("Денис");
  });

  it("принимает пустой массив задач", () => {
    expect(meetingResultSchema.parse({ summary: "Обсуждение без договорённостей.", tasks: [] }).tasks).toEqual([]);
  });

  it("пустые и пробельные ответственный/срок превращает в null, остальное обрезает", () => {
    const parsed = meetingResultSchema.parse({
      summary: "  Итог  ",
      tasks: [{ description: "  Сделать  ", assignee: "   ", deadline: "" }],
    });
    expect(parsed.summary).toBe("Итог");
    expect(parsed.tasks[0]).toEqual({ description: "Сделать", assignee: null, deadline: null });
  });

  it.each([
    ["нет summary", { tasks: [] }],
    ["пустое summary", { summary: "  ", tasks: [] }],
    ["tasks не массив", { summary: "x", tasks: "нет" }],
    ["пустое описание задачи", { summary: "x", tasks: [{ description: " ", assignee: null, deadline: null }] }],
    ["assignee не строка", { summary: "x", tasks: [{ description: "a", assignee: 5, deadline: null }] }],
    ["нет поля deadline", { summary: "x", tasks: [{ description: "a", assignee: null }] }],
  ])("отклоняет: %s", (_name, value) => {
    expect(meetingResultSchema.safeParse(value).success).toBe(false);
  });
});

describe("согласованность контракта и JSON Schema для Structured Outputs", () => {
  const format = zodTextFormat(modelOutputSchema, "meeting_summary");
  type JsonSchema = {
    properties: Record<string, { type?: unknown; items?: JsonSchema }>;
    required: string[];
    additionalProperties: boolean;
  };
  const schema = format.schema as unknown as JsonSchema;
  const taskSchema = schema.properties.tasks?.items as JsonSchema;

  it("включает strict-режим и закрытые объекты со всеми обязательными полями", () => {
    expect(format.type).toBe("json_schema");
    expect(format.strict).toBe(true);
    expect(schema.required).toEqual(["summary", "tasks"]);
    expect(schema.additionalProperties).toBe(false);
    expect(taskSchema.required).toEqual(["description", "assignee", "deadline"]);
    expect(taskSchema.additionalProperties).toBe(false);
  });

  it("описывает assignee и deadline как строку или null", () => {
    expect(taskSchema.properties.assignee?.type).toEqual(["string", "null"]);
    expect(taskSchema.properties.deadline?.type).toEqual(["string", "null"]);
    expect(taskSchema.properties.description?.type).toBe("string");
  });

  it("всё, что подходит под схему модели, проходит и прикладную проверку", () => {
    const modelOutput = modelOutputSchema.parse({
      summary: "Итог встречи.",
      tasks: [{ description: "Сделать X", assignee: null, deadline: "в четверг" }],
    });
    expect(meetingResultSchema.safeParse(modelOutput).success).toBe(true);
  });
});
