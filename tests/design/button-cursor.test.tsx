import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Button } from "@/components/ui/button";

describe("курсор кнопок", () => {
  it.each(["default", "outline", "ghost", "destructive"] as const)("вариант %s получает курсор-«руку»", (variant) => {
    render(<Button variant={variant}>Нажать</Button>);
    expect(screen.getByRole("button")).toHaveClass("cursor-pointer");
  });

  it("занятое состояние (aria-disabled) сохраняет собственный курсор, он перекрывает «руку»", () => {
    render(<Button aria-disabled>Идёт обработка</Button>);
    expect(screen.getByRole("button")).toHaveClass("cursor-pointer", "aria-disabled:cursor-progress");
  });

  it("глобальное правило покрывает и обычные <button>, и role=button, исключая отключённые", () => {
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
    expect(css).toMatch(/button:not\(:disabled\):not\(\[aria-disabled="true"\]\)/);
    expect(css).toMatch(/\[role="button"\]:not\(\[aria-disabled="true"\]\)/);
    expect(css).toMatch(/cursor:\s*pointer/);
  });
});
