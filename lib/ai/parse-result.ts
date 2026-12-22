import "server-only";
import { MeetingAiError } from "@/lib/ai/errors";
import type { AiProviderName } from "@/lib/ai/providers/types";
import { meetingResultSchema } from "@/lib/validation/meeting";
import type { MeetingResult } from "@/types/meeting";

/**
 * Некоторые модели оборачивают JSON в блок кода, даже когда их просят этого не делать.
 * Снимаем ровно одну внешнюю обёртку ```json … ``` и больше ничего не «чиним»:
 * поиск JSON в произвольном тексте скрыл бы реальные сбои модели.
 */
function unwrapCodeFence(text: string): string {
  const match = /^```(?:json)?[ \t]*\r?\n?([\s\S]*?)\r?\n?```$/i.exec(text);
  return match?.[1]?.trim() ?? text;
}

/**
 * Единая точка разбора ответа модели для всех провайдеров: текст → JSON → существующая Zod-схема.
 * Прикладные правила (пустые строки, объём, пустые ответственный и срок → null) проверяются и тогда,
 * когда провайдер уже гарантирует структуру через strict JSON Schema.
 */
export function parseMeetingResultText(text: string, provider?: AiProviderName): MeetingResult {
  // trim() убирает и BOM (\uFEFF), отдельная обработка не нужна.
  const candidate = unwrapCodeFence(text.trim());
  if (candidate.length === 0) {
    throw new MeetingAiError("invalid_output", { provider });
  }

  let json: unknown;
  try {
    json = JSON.parse(candidate);
  } catch (cause) {
    throw new MeetingAiError("invalid_output", { cause, provider });
  }

  const parsed = meetingResultSchema.safeParse(json);
  if (!parsed.success) {
    throw new MeetingAiError("invalid_output", { cause: parsed.error, provider });
  }
  return parsed.data;
}
