// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");

function block(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`Нет блока ${selector}`);
  return css.slice(start, css.indexOf("\n}", start));
}

function vars(selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of block(selector).matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]!] = m[2]!;
  return out;
}

const light = vars(":root");
const dark = vars(".dark");

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const f = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe("дизайн-токены: полнота тем", () => {
  it("каждый цветовой токен светлой темы переопределён в тёмной (и наоборот)", () => {
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
  });

  it("каждый --color-* из @theme указывает на существующий токен", () => {
    const names = [...css.matchAll(/--color-[\w-]+:\s*var\((--[\w-]+)\)/g)].map((m) => m[1]!);
    expect(names.length).toBeGreaterThan(10);
    for (const name of names) expect(light, name).toHaveProperty(name);
  });

  it("тёмный фон — не чистый чёрный, а тёмные поверхности различимы между собой", () => {
    expect(dark["--background"]).not.toBe("#000000");
    expect(dark["--surface"]).not.toBe("#000000");
    expect(dark["--surface"]).not.toBe(dark["--background"]);
    expect(dark["--surface-muted"]).not.toBe(dark["--surface"]);
  });

  it("палитры не совпадают (тёмная — отдельная тема, а не копия светлой)", () => {
    for (const key of ["--background", "--surface", "--foreground", "--primary"]) {
      expect(dark[key]).not.toBe(light[key]);
    }
  });
});

describe.each([
  ["светлая", light],
  ["тёмная", dark],
] as const)("контраст WCAG AA: %s тема", (_name, t) => {
  const text: [string, string, string][] = [
    ["основной текст на фоне", "--foreground", "--background"],
    ["основной текст на поверхности", "--foreground", "--surface"],
    ["второстепенный текст на фоне", "--muted-foreground", "--background"],
    ["второстепенный текст на поверхности", "--muted-foreground", "--surface"],
    ["второстепенный текст на приглушённой поверхности", "--muted-foreground", "--surface-muted"],
    ["плейсхолдер на поверхности", "--placeholder", "--surface"],
    ["текст кнопки", "--primary-foreground", "--primary"],
    ["текст кнопки при наведении", "--primary-foreground", "--primary-hover"],
    ["акцентный текст на поверхности", "--primary", "--surface"],
    ["акцентный текст на подложке", "--primary", "--primary-soft"],
    ["текст на подложке акцента", "--foreground", "--primary-soft"],
    ["ошибка на поверхности", "--destructive", "--surface"],
    ["ошибка на подложке ошибки", "--destructive", "--destructive-soft"],
    ["основной текст на подложке ошибки", "--foreground", "--destructive-soft"],
    ["текст деструктивной кнопки", "--destructive-foreground", "--destructive"],
  ];
  it.each(text)("%s ≥ 4.5:1", (_label, fg, bg) => {
    expect(contrast(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(4.5);
  });

  const ui: [string, string, string][] = [
    ["граница поля ввода", "--input", "--surface"],
    ["кольцо фокуса на поверхности", "--ring", "--surface"],
    ["кольцо фокуса на фоне", "--ring", "--background"],
    ["ползунок прокрутки", "--scrollbar-thumb", "--surface"],
  ];
  it.each(ui)("%s ≥ 3:1", (_label, fg, bg) => {
    expect(contrast(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(3);
  });
});
