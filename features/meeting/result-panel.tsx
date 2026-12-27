import type { Ref } from "react";
import { CircleAlert, LoaderCircle, RotateCw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SummarySection } from "@/features/meeting/summary-section";
import { TasksSection } from "@/features/meeting/tasks-section";
import { visibleResult, type SummaryState } from "@/features/meeting/use-meeting-summary";
import type { MeetingResult } from "@/types/meeting";

type ResultPanelProps = {
  state: SummaryState;
  onRetry: () => void;
  panelRef?: Ref<HTMLDivElement>;
};

function ResultIdle() {
  return (
    <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
      Результат появится здесь
    </p>
  );
}

function ResultLoading({ compact }: { compact: boolean }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
      <div className="flex items-center gap-2.5">
        <LoaderCircle aria-hidden="true" className="size-5 shrink-0 animate-spin text-primary" />
        <p className="font-medium">Анализируем расшифровку…</p>
      </div>
      {!compact && (
        <div className="mt-5 grid gap-6 lg:grid-cols-2 lg:gap-8">
          <div className="flex flex-col gap-2.5">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
          </div>
          <div className="flex flex-col gap-2.5">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        </div>
      )}
    </div>
  );
}

function ResultContent({ result }: { result: MeetingResult }) {
  return (
    <div className="grid gap-6 rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5 lg:grid-cols-2 lg:gap-0">
      <div className="min-w-0 lg:pr-8">
        <SummarySection summary={result.summary} />
      </div>
      <div className="min-w-0 border-t border-border pt-6 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
        <TasksSection tasks={result.tasks} />
      </div>
    </div>
  );
}

function ResultError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Alert variant="destructive" role="alert">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-destructive" />
      <div className="min-w-0 flex-1">
        <AlertTitle>Не удалось обработать расшифровку</AlertTitle>
        <AlertDescription>
          {message}
        </AlertDescription>
        <Button variant="outline" size="sm" onClick={onRetry} className="mt-3">
          <RotateCw aria-hidden="true" />
          Повторить
        </Button>
      </div>
    </Alert>
  );
}

export function ResultPanel({ state, onRetry, panelRef }: ResultPanelProps) {
  const result = visibleResult(state);

  return (
    <div ref={panelRef} aria-busy={state.status === "loading"} className="flex flex-col gap-4">
      {state.status === "idle" && <ResultIdle />}
      {state.status === "loading" && <ResultLoading compact={result !== undefined} />}
      {state.status === "error" && <ResultError message={state.message} onRetry={onRetry} />}
      {result && (
        <>
          {state.status !== "success" && (
            <p className="text-sm font-medium text-muted-foreground">Предыдущий результат</p>
          )}
          <ResultContent result={result} />
        </>
      )}
    </div>
  );
}
