export type SummaryBlock =
  | { kind: "paragraph"; text: string }
  | { kind: "decisions"; text: string };

const DECISIONS_PREFIX = /^решения\s*:\s*/i;

/**
 * Делит резюме на абзацы. Абзац, начинающийся с «Решения:», выделяется в
 * отдельный блок. Если модель формат не соблюла — всё остаётся обычными абзацами.
 */
export function splitSummary(summary: string): SummaryBlock[] {
  return summary
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part): SummaryBlock => {
      if (DECISIONS_PREFIX.test(part)) {
        const text = part.replace(DECISIONS_PREFIX, "").trim();
        if (text) return { kind: "decisions", text };
      }
      return { kind: "paragraph", text: part };
    });
}
