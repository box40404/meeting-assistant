// @vitest-environment node
import { zodResponseFormat } from "openai/helpers/zod";
import { describe, expect, it } from "vitest";
import { buildGeminiResponseSchema } from "@/lib/ai/json-schema";
import { modelOutputSchema } from "@/lib/validation/meeting";

type Schema = {
  type?: unknown;
  properties?: Record<string, Schema>;
  items?: Schema;
  required?: string[];
  additionalProperties?: unknown;
};

function walk(node: unknown, visit: (key: string, value: unknown) => void) {
  if (Array.isArray(node)) return node.forEach((child) => walk(child, visit));
  if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      visit(key, value);
      walk(value, visit);
    }
  }
}

describe("buildGeminiResponseSchema (JSON Schema для Gemini из общей Zod-схемы)", () => {
  const schema = buildGeminiResponseSchema() as Schema;

  it("совпадает с тем, что даёт официальный помощник OpenAI SDK из документации Google, кроме $schema", () => {
    const official = {
      ...(zodResponseFormat(modelOutputSchema, "meeting_summary").json_schema.schema as Record<string, unknown>),
    };
    delete official.$schema;
    expect(schema).toEqual(official);
  });

  it("использует только то подмножество JSON Schema, которое Gemini документирует", () => {
    const keywords = new Set<string>();
    walk(schema, (key) => keywords.add(key));
    // anyOf / $ref / $defs / $schema в документации Gemini для structured output не заявлены.
    for (const forbidden of ["anyOf", "oneOf", "allOf", "$ref", "$defs", "$schema", "format", "pattern"]) {
      expect(keywords.has(forbidden), `в схеме не должно быть «${forbidden}»`).toBe(false);
    }
  });

  it("null задан массивом типов, как требует документация Gemini", () => {
    const task = schema.properties?.tasks?.items;
    expect(task?.properties?.assignee?.type).toEqual(["string", "null"]);
    expect(task?.properties?.deadline?.type).toEqual(["string", "null"]);
    expect(task?.properties?.description?.type).toBe("string");
  });

  it("все поля обязательны, лишних полей быть не может (на двух уровнях)", () => {
    expect(schema.type).toBe("object");
    expect(schema.required).toEqual(["summary", "tasks"]);
    expect(schema.additionalProperties).toBe(false);
    const task = schema.properties?.tasks?.items;
    expect(task?.required).toEqual(["description", "assignee", "deadline"]);
    expect(task?.additionalProperties).toBe(false);
  });

  it("строится заново при каждом вызове (изменение копии не портит схему)", () => {
    const first = buildGeminiResponseSchema() as Schema;
    first.required = [];
    expect((buildGeminiResponseSchema() as Schema).required).toEqual(["summary", "tasks"]);
  });
});
