"use client";

import type { RefObject } from "react";
import { CircleAlert, ClipboardPaste, ListChecks, LoaderCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { MAX_TRANSCRIPT_CHARS } from "@/lib/constants";

const nf = new Intl.NumberFormat("ru-RU");

type TranscriptFormProps = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onUseSample: () => void;
  onClear: () => void;
  loading: boolean;
  /** Сообщение клиентской валидации; null — ошибок нет. */
  error: string | null;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
};

export function TranscriptForm({
  value,
  onChange,
  onSubmit,
  onUseSample,
  onClear,
  loading,
  error,
  textareaRef,
}: TranscriptFormProps) {
  const length = value.length;
  const overLimit = length > MAX_TRANSCRIPT_CHARS;
  const canOfferSample = length === 0 && !loading;
  const describedBy = [error ? "transcript-error" : null, "transcript-count"].filter(Boolean).join(" ");

  return (
    <form
      noValidate
      aria-busy={loading}
      onSubmit={(event) => {
        event.preventDefault();
        // Кнопка блокируется через aria-disabled (а не disabled), поэтому Enter и клик
        // всё ещё доходят до формы: повторную отправку гасим здесь.
        if (loading) return;
        onSubmit();
      }}
      className="flex flex-col gap-3"
    >
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <Label htmlFor="transcript">Расшифровка встречи</Label>
        <div className="-mr-2 ml-auto flex items-center gap-0.5">
          {canOfferSample && (
            <Button variant="ghost" size="sm" onClick={onUseSample} aria-label="Вставить пример" className="h-8">
              <ClipboardPaste aria-hidden="true" />
              Пример
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={onClear}
            // Во время обработки текст менять нельзя: результат должен соответствовать отправленному тексту.
            disabled={length === 0 || loading}
            aria-label="Очистить расшифровку"
            className="h-8"
          >
            <X aria-hidden="true" />
            Очистить
          </Button>
        </div>
      </div>

      <Textarea
        id="transcript"
        name="transcript"
        ref={textareaRef}
        rows={6}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        readOnly={loading}
        placeholder={"Анна: Давайте обсудим запуск нового тарифа.\nИгорь: Текст страницы подготовлю и отправлю в четверг.\n…"}
        autoComplete="off"
        spellCheck={false}
        aria-required="true"
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className="min-h-36 max-h-[50vh] resize-y read-only:bg-surface-muted"
      />

      {error && (
        <p
          id="transcript-error"
          role="alert"
          className="flex items-start gap-1.5 text-sm font-medium leading-5 text-destructive"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {/* aria-disabled вместо disabled: иначе браузер уводит фокус с кнопки на <body>,
            и пользователь клавиатуры теряет место на странице. */}
        <Button type="submit" size="lg" aria-disabled={loading || undefined} className="w-full sm:w-auto">
          {loading ? (
            <>
              <LoaderCircle aria-hidden="true" className="animate-spin" />
              Анализируем расшифровку…
            </>
          ) : (
            <>
              <ListChecks aria-hidden="true" />
              Составить резюме и задачи
            </>
          )}
        </Button>
        <p
          id="transcript-count"
          className={
            overLimit
              ? "text-sm font-medium tabular-nums text-destructive"
              : "text-sm tabular-nums text-muted-foreground"
          }
        >
          {overLimit ? (
            `Превышен лимит на ${nf.format(length - MAX_TRANSCRIPT_CHARS)} · ${nf.format(length)} / ${nf.format(MAX_TRANSCRIPT_CHARS)}`
          ) : (
            <>
              {nf.format(length)} / {nf.format(MAX_TRANSCRIPT_CHARS)}
              <span className="sr-only"> символов</span>
            </>
          )}
        </p>
      </div>
    </form>
  );
}
