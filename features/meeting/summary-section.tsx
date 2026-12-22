import { CopyButton } from "@/features/meeting/copy-button";
import { splitSummary } from "@/features/meeting/format-summary";

export function SummarySection({ summary }: { summary: string }) {
  const blocks = splitSummary(summary);

  return (
    <section aria-labelledby="summary-heading" className="flex min-w-0 flex-col gap-3">
      <div className="flex min-h-8 items-center gap-1.5">
        <h2 id="summary-heading" className="font-serif text-xl font-semibold tracking-tight">
          Резюме встречи
        </h2>
        <CopyButton text={summary} />
      </div>
      <div className="flex flex-col gap-3">
        {blocks.map((block, index) =>
          block.kind === "decisions" ? (
            <div key={index} className="rounded-lg bg-primary-soft px-3.5 py-3">
              <p className="text-sm font-semibold text-primary">Решения и договорённости</p>
              <p className="mt-1 whitespace-pre-line break-words font-serif text-[1.0625rem] leading-7">
                {block.text}
              </p>
            </div>
          ) : (
            <p key={index} className="whitespace-pre-line break-words font-serif text-[1.0625rem] leading-7">
              {block.text}
            </p>
          ),
        )}
      </div>
    </section>
  );
}
