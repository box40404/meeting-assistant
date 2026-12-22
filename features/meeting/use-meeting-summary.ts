"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SummarizeRequestError, requestSummary } from "@/features/meeting/api-client";
import type { MeetingResult } from "@/types/meeting";

export type SummaryState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success"; result: MeetingResult }
  | { status: "error"; message: string };

const FALLBACK_MESSAGE = "Не удалось обработать расшифровку. Повторите попытку.";

export function useMeetingSummary() {
  const [state, setState] = useState<SummaryState>({ status: "idle" });
  // Синхронный флаг: setState асинхронен, а двойной клик/submit происходит раньше перерисовки.
  const controllerRef = useRef<AbortController | null>(null);

  const submit = useCallback(async (transcript: string) => {
    if (controllerRef.current) return;

    const controller = new AbortController();
    controllerRef.current = controller;
    setState({ status: "loading" });

    try {
      const result = await requestSummary(transcript, controller.signal);
      setState({ status: "success", result });
    } catch (error) {
      if (controller.signal.aborted) return; // страница закрыта — ничего не показываем
      setState({
        status: "error",
        message: error instanceof SummarizeRequestError ? error.message : FALLBACK_MESSAGE,
      });
    } finally {
      controllerRef.current = null;
    }
  }, []);

  useEffect(() => () => controllerRef.current?.abort(), []);

  return { state, submit };
}
