import { z } from "zod";
import { checkTranscript } from "@/lib/validation/transcript";

export const summarizeRequestSchema = z.object({
  transcript: z
    .string({ error: "Поле transcript должно быть строкой." })
    .superRefine((value, ctx) => {
      const problem = checkTranscript(value);
      if (problem) {
        ctx.addIssue({ code: "custom", message: problem.message, params: { kind: problem.kind } });
      }
    }),
});

// Схема для Structured Outputs. Намеренно без min/max: ограничения длины поддерживаются не всеми
// провайдерами в strict-режиме. Описания (.describe) попадают в JSON Schema и подсказывают модели смысл полей.

export const modelOutputSchema = z.object({
  summary: z
    .string()
    .describe(
      "Краткое резюме встречи простым текстом на русском: темы, принятые решения, нерешённые вопросы. Без Markdown.",
    ),
  tasks: z
    .array(
      z.object({
        description: z
          .string()
          .describe("Конкретное действие, о выполнении которого участники договорились."),
        assignee: z
          .string()
          .nullable()
          .describe(
            "Имя ответственного, только если участник явно взял задачу или она явно назначена. Иначе null.",
          ),
        deadline: z
          .string()
          .nullable()
          .describe(
            "Срок в исходной формулировке участников, только если он назван. Иначе null.",
          ),
      }),
    )
    .describe("Только согласованные задачи. Если задач нет — пустой массив."),
});

// Прикладной контракт результата: проверяется после ответа модели и ловит то, что JSON Schema
// выразить не может.

const MAX_SUMMARY_CHARS = 8_000;
const MAX_DESCRIPTION_CHARS = 1_000;
const MAX_FIELD_CHARS = 200;
const MAX_TASKS = 100;

const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);

/** Что модели без строгой схемы пишут вместо JSON null (включая пример из системного промпта). */
const PLACEHOLDERS = new Set([
  "null", "none", "undefined", "n/a", "-", "–", "—", "нет", "неизвестно",
  "не указан", "не указана", "не указано", "не назначен", "не назначена", "не назван", "не названа",
  "не определен", "не определён", "имя ответственного или null", "исходная формулировка срока или null",
]);

/** Пустая строка и заглушка вроде «null» или «не указан» означают «значение не названо». */
const optionalText = z
  .string()
  .nullable()
  .transform((value) => {
    const trimmed = value?.trim();
    if (!trimmed || PLACEHOLDERS.has(trimmed.toLowerCase().replace(/\.$/, ""))) return null;
    return cut(trimmed, MAX_FIELD_CHARS);
  });

export const meetingTaskSchema = z.object({
  description: z
    .string()
    .trim()
    .min(1)
    .transform((value) => cut(value, MAX_DESCRIPTION_CHARS)),
  assignee: optionalText,
  deadline: optionalText,
});

const hasBlankDescription = (item: unknown) => {
  const description = (item as { description?: unknown } | null)?.description;
  return typeof description === "string" && description.trim() === "";
};

const taskList = z
  .array(z.unknown())
  .transform((items, ctx) => {
    const filled = items.filter((item) => !hasBlankDescription(item));
    // Если пустыми оказались ВСЕ задачи, это сбой модели, а не «задач не было».
    if (items.length > 0 && filled.length === 0) {
      ctx.addIssue({ code: "custom", message: "все задачи без описания" });
      return z.NEVER;
    }
    return filled;
  })
  .pipe(z.array(meetingTaskSchema));

export const meetingResultSchema = z
  .object({ summary: z.string().trim().min(1), tasks: taskList })
  .transform(({ summary, tasks }) => {
    const note = tasks.length > MAX_TASKS ? `\n\nПоказаны первые ${MAX_TASKS} задач из ${tasks.length}.` : "";
    return { summary: cut(summary, MAX_SUMMARY_CHARS - note.length) + note, tasks: tasks.slice(0, MAX_TASKS) };
  });
