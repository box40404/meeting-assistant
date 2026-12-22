import "server-only";
import { z } from "zod";
import { modelOutputSchema } from "@/lib/validation/meeting";

export type JsonSchemaObject = Record<string, unknown>;

/**
 * JSON Schema для Gemini (OpenAI-совместимый режим, response_format: json_schema) из той же Zod-схемы
 * `modelOutputSchema`, что и у остальных провайдеров.
 *
 * Gemini понимает лишь подмножество JSON Schema (ai.google.dev/gemini-api/docs/structured-output):
 * null задаётся массивом типов `["string", "null"]`, а не через anyOf/$ref. Zod 4 в режиме draft-7 выдаёт
 * именно такую форму; `$schema` убираем. Форму закрепляет tests/ai/json-schema.test.ts: если схема начнёт
 * порождать anyOf/$ref/$defs, тест упадёт, а не Gemini молча проигнорирует поля.
 */
export function buildGeminiResponseSchema(): JsonSchemaObject {
  const schema: JsonSchemaObject = { ...z.toJSONSchema(modelOutputSchema, { target: "draft-7" }) };
  delete schema.$schema;
  return schema;
}
