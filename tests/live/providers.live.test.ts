// @vitest-environment node
/**
 * ПЛАТНЫЕ проверки на реальных API провайдеров. По умолчанию ПРОПУСКАЮТСЯ: обычный
 * `npm test` не обращается к внешним сервисам. Каждый провайдер запускается отдельно и
 * только если заданы RUN_LIVE_AI_TESTS=1, его ключ и модель:
 *
 *   RUN_LIVE_AI_TESTS=1 GOOGLE_API_KEY=... GOOGLE_MODEL=... npm run test:run -- tests/live
 *
 * Тест проверяет только контракт (форма результата), а не качество формулировок.
 */
import { describe, expect, it, vi } from "vitest";
import { summarizeMeeting } from "@/lib/ai/summarize-meeting";
import { meetingResultSchema } from "@/lib/validation/meeting";

const TRANSCRIPT =
  "Анна: Давайте запустим рассылку в понедельник.\nБорис: Хорошо, я подготовлю текст письма до пятницы.\nАнна: Отлично, договорились.";

const PROVIDERS = [
  { name: "openai", key: "OPENAI_API_KEY", model: "OPENAI_MODEL" },
  { name: "google", key: "GOOGLE_API_KEY", model: "GOOGLE_MODEL" },
  { name: "deepseek", key: "DEEPSEEK_API_KEY", model: "DEEPSEEK_MODEL" },
  { name: "anthropic", key: "ANTHROPIC_API_KEY", model: "ANTHROPIC_MODEL" },
] as const;

describe.each(PROVIDERS)("реальный API: $name", ({ name, key, model }) => {
  const enabled = Boolean(process.env.RUN_LIVE_AI_TESTS && process.env[key] && process.env[model]);

  it.skipIf(!enabled)(
    "возвращает результат в формате приложения",
    async () => {
      vi.stubEnv("AI_PROVIDER", name);
      const result = await summarizeMeeting(TRANSCRIPT);
      expect(meetingResultSchema.safeParse(result).success).toBe(true);
      expect(result.summary.length).toBeGreaterThan(0);
    },
    180_000,
  );
});
