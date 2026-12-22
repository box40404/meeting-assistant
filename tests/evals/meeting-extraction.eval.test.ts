// @vitest-environment node
/**
 * ОПЦИОНАЛЬНАЯ оценка качества на реальной модели. По умолчанию ПРОПУСКАЕТСЯ,
 * чтобы обычный `npm test` не делал платных запросов.
 *
 *   RUN_LLM_EVALS=1 AI_PROVIDER=<openai|google|deepseek|anthropic> <KEY и MODEL этого провайдера> \
 *     npm run test:run -- tests/evals
 */
import { describe, expect, it } from "vitest";
import { summarizeMeeting } from "@/lib/ai/summarize-meeting";
import { EVAL_CASES } from "./cases";

describe.skipIf(!process.env.RUN_LLM_EVALS)("оценка извлечения на реальной модели", () => {
  it.each(EVAL_CASES)("$name", async ({ transcript, check }) => {
    const result = await summarizeMeeting(transcript);
    expect(() => check(result)).not.toThrow();
  }, 180_000);
});
