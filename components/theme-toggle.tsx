"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tip";
import { DARK_QUERY, applyTheme, currentTheme, effectiveTheme, readStoredTheme, storeTheme, switchTheme } from "@/lib/theme";

/** Источник правды — класс `dark` на <html>: его ставит скрипт из <head> до отрисовки. */
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

export function ThemeToggle() {
  // На сервере тема неизвестна: серверный снимок «светлая», после гидратации React
  // подставляет фактическую без ошибки гидратации. Иконки переключаются CSS, без скачка.
  const isDark = useSyncExternalStore(subscribe, () => currentTheme() === "dark", () => false);

  useEffect(() => {
    const query = window.matchMedia?.(DARK_QUERY);
    if (!query) return;
    const onChange = () => {
      if (readStoredTheme() === null) applyTheme(query.matches ? "dark" : "light");
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  const label = isDark ? "Включить светлую тему" : "Включить тёмную тему";

  function toggle(event: React.MouseEvent<HTMLButtonElement>) {
    const next = effectiveTheme() === "dark" ? "light" : "dark";
    // Центр кнопки, а не координаты клика: так волна одинакова при активации мышью и клавиатурой.
    const rect = event.currentTarget.getBoundingClientRect();
    storeTheme(next);
    switchTheme(next, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  }

  return (
    <Tip label={label} align="end">
      <Button variant="ghost" size="sm" onClick={toggle} aria-label={label} className="size-9 px-0">
        <Sun aria-hidden="true" className="hidden dark:block" />
        <Moon aria-hidden="true" className="dark:hidden" />
      </Button>
    </Tip>
  );
}
