import * as React from "react";
import { cn } from "@/lib/utils";

type TipProps = {
  /** Текст подсказки. Дублирует aria-label кнопки, поэтому для скринридеров скрыт. */
  label: string;
  open?: boolean;
  align?: "start" | "end";
  children: React.ReactNode;
  className?: string;
};

function Tip({ label, open = false, align = "start", children, className }: TipProps) {
  return (
    <span className={cn("group relative inline-flex", className)}>
      {children}
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute top-full z-20 mt-1.5 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-xs font-medium text-background shadow-md",
          "opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100",
          align === "end" ? "right-0" : "left-0",
          open && "opacity-100",
        )}
      >
        {label}
      </span>
    </span>
  );
}

export { Tip };
