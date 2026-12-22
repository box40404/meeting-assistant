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
// выразить не может (пустые строки, объём).

/** Пустая или пробельная строка трактуется как «значение не названо». */
const optionalText = (max: number) =>
  z
    .string()
    .nullable()
    .transform((value) => {
      const trimmed = value?.trim();
      return trimmed ? trimmed : null;
    })
    .pipe(z.string().max(max).nullable());

export const meetingTaskSchema = z.object({
  description: z.string().trim().min(1).max(1_000),
  assignee: optionalText(200),
  deadline: optionalText(200),
});

export const meetingResultSchema = z.object({
  summary: z.string().trim().min(1).max(8_000),
  tasks: z.array(meetingTaskSchema).max(100),
});
