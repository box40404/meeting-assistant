"use client";

import { useEffect, useRef, useState } from "react";
import { Check, CircleAlert, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tip";
import { copyToClipboard } from "@/lib/clipboard";

type Status = "idle" | "copied" | "error";

const FEEDBACK_MS = 2000;

const TIP: Record<Status, string> = {
  idle: "Копировать резюме",
  copied: "Скопировано",
  error: "Не удалось скопировать",
};

const ANNOUNCEMENT: Record<Status, string> = {
  idle: "",
  copied: "Резюме скопировано",
  error: "Не удалось скопировать резюме",
};

export function CopyButton({ text }: { text: string }) {
  const [status, setStatus] = useState<Status>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  async function handleCopy() {
    const ok = await copyToClipboard(text);
    setStatus(ok ? "copied" : "error");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setStatus("idle"), FEEDBACK_MS);
  }

  return (
    <Tip label={TIP[status]} open={status !== "idle"} align="center">
      <Button
        variant="ghost"
        size="sm"
        onClick={handleCopy}
        aria-label="Копировать резюме"
        className="size-8 px-0 text-muted-foreground hover:text-foreground"
      >
        {status === "copied" ? (
          <Check aria-hidden="true" className="text-primary" />
        ) : status === "error" ? (
          <CircleAlert aria-hidden="true" className="text-destructive" />
        ) : (
          <Copy aria-hidden="true" />
        )}
      </Button>
      <span role="status" className="sr-only">
        {ANNOUNCEMENT[status]}
      </span>
    </Tip>
  );
}
