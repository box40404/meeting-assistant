"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SummarizeRequestError, requestSummary } from "@/features/meeting/api-client";
import type { MeetingResult } from "@/types/meeting";

/** `previous` — последний полученный результат: новая попытка и её ошибка не должны его стирать. */
export type SummaryState =
  | { status: "idle" }
  | { status: "loading"; previous?: MeetingResult }
  | { status: "success"; result: MeetingResult }
  | { status: "error"; message: string; previous?: MeetingResult };

/** Результат, который сейчас должен оставаться на экране. */
export function visibleResult(state: SummaryState): MeetingResult | undefined {
  if (state.status === "success") return state.result;
  return state.status === "idle" ? undefined : state.previous;
}

const withPrevious = <T extends object>(next: T, previous: MeetingResult | undefined) =>
  previous ? { ...next, previous } : next;

const FALLBACK_MESSAGE = "Не удалось обработать расшифровку. Повторите попытку.";

export function useMeetingSummary() {
  const [state, setState] = useState<SummaryState>({ status: "idle" });
  // Синхронный флаг: setState асинхронен, а двойной клик/submit происходит раньше перерисовки.
  const controllerRef = useRef<AbortController | null>(null);

  const submit = useCallback(async (transcript: string) => {
    if (controllerRef.current) return;

    const controller = new AbortController();
    controllerRef.current = controller;
    setState((current) => withPrevious({ status: "loading" as const }, visibleResult(current)));

    try {
      const result = await requestSummary(transcript, controller.signal);
      setState({ status: "success", result });
    } catch (error) {
      if (controller.signal.aborted) return; // страница закрыта — ничего не показываем
      const message = error instanceof SummarizeRequestError ? error.message : FALLBACK_MESSAGE;
      setState((current) => withPrevious({ status: "error" as const, message }, visibleResult(current)));
    } finally {
      controllerRef.current = null;
    }
  }, []);

  useEffect(() => () => controllerRef.current?.abort(), []);

  return { state, submit };
}
