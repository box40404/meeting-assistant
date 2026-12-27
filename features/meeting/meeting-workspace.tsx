"use client";

import { useEffect, useRef, useState } from "react";
import { ResultPanel } from "@/features/meeting/result-panel";
import { SAMPLE_TRANSCRIPT } from "@/features/meeting/sample-transcript";
import { TranscriptForm } from "@/features/meeting/transcript-form";
import { useBeforeUnloadWarning } from "@/features/meeting/use-before-unload-warning";
import { useMeetingSummary, visibleResult, type SummaryState } from "@/features/meeting/use-meeting-summary";
import { checkTranscript } from "@/lib/validation/transcript";

/** Текст для скринридеров: озвучивается при смене состояния, не дублируя весь результат. */
function liveMessage(state: SummaryState): string {
  switch (state.status) {
    case "loading":
      return "Идёт обработка расшифровки.";
    case "success":
      return state.result.tasks.length === 0
        ? "Резюме готово. Конкретных задач не зафиксировано."
        : `Резюме готово. Найдено задач: ${state.result.tasks.length}.`;
    default:
      return "";
  }
}

export function MeetingWorkspace() {
  const [transcript, setTranscript] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const { state, submit } = useMeetingSummary();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  // Результат существует только на этой странице (расшифровки и итоги не сохраняются), поэтому
  // после генерации резюме предупреждаем о потере при закрытии или перезагрузке вкладки.
  useBeforeUnloadWarning(visibleResult(state) !== undefined);

  // На узких экранах результат под формой: подводим к нему при старте и по готовности.
  useEffect(() => {
    if (state.status === "loading" || state.status === "success") {
      resultRef.current?.scrollIntoView?.({ block: "nearest" });
    }
  }, [state.status]);

  function run() {
    const problem = checkTranscript(transcript);
    if (problem) {
      setValidationError(problem.message);
      textareaRef.current?.focus();
      return;
    }
    setValidationError(null);
    void submit(transcript);
  }

  function handleChange(value: string) {
    if (state.status === "loading") return;
    setTranscript(value);
    if (validationError && checkTranscript(value) === null) setValidationError(null);
  }

  function fillSample() {
    if (state.status === "loading") return;
    setTranscript(SAMPLE_TRANSCRIPT);
    setValidationError(null);
    textareaRef.current?.focus();
  }

  /** Очищает только поле и его ошибку валидации. Полученный результат и запросы не затрагиваются. */
  function clear() {
    if (state.status === "loading") return;
    setTranscript("");
    setValidationError(null);
    // Кнопка станет неактивной, поэтому возвращаем фокус в поле: пользователь клавиатуры не теряет место.
    textareaRef.current?.focus();
  }

  return (
    <div className="flex flex-col gap-5">
      <p role="status" aria-live="polite" className="sr-only">
        {liveMessage(state)}
      </p>

      <section aria-label="Ввод расшифровки" className="rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
        <TranscriptForm
          value={transcript}
          onChange={handleChange}
          onSubmit={run}
          onUseSample={fillSample}
          onClear={clear}
          loading={state.status === "loading"}
          error={validationError}
          textareaRef={textareaRef}
        />
      </section>

      <section aria-label="Результат обработки">
        <ResultPanel state={state} onRetry={run} panelRef={resultRef} />
      </section>
    </div>
  );
}
