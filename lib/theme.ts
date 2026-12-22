export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "theme";
export const DARK_QUERY = "(prefers-color-scheme: dark)";

/**
 * Выполняется в <head> ДО первой отрисовки (см. app/layout.tsx), поэтому сохранённая
 * тёмная тема не «мигает» светлой. Порядок: выбор пользователя → системная настройка.
 * Хранилище и matchMedia могут быть недоступны (приватный режим, старые браузеры),
 * поэтому каждое обращение изолировано.
 */
export const THEME_INIT_SCRIPT = `(function(){var d=false,s=null;try{s=localStorage.getItem("${THEME_STORAGE_KEY}")}catch(e){}if(s==="dark"||s==="light"){d=s==="dark"}else{try{d=window.matchMedia("${DARK_QUERY}").matches}catch(e){}}var r=document.documentElement;r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light"})();`;

export function readStoredTheme(): Theme | null {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return value === "dark" || value === "light" ? value : null;
  } catch {
    return null;
  }
}

export function storeTheme(theme: Theme): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Хранилище недоступно: тема сменится на текущий сеанс, но не сохранится.
  }
}

/** Применяет тему к <html>. Сохранение — отдельный шаг (`storeTheme`). */
export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
}

export function currentTheme(): Theme {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

export const WAVE_DURATION_MS = 650;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export type WaveOrigin = { x: number; y: number };

export function waveRadius(origin: WaveOrigin, width: number, height: number): number {
  return Math.hypot(Math.max(origin.x, width - origin.x), Math.max(origin.y, height - origin.y));
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia?.(REDUCED_MOTION_QUERY).matches ?? false;
  } catch {
    return false;
  }
}

// Тема применяется внутри анимации не сразу, а на следующем кадре. Чтобы быстрый повторный
// клик не вычислил «следующую» тему от ещё не изменившейся и не отменил переключение,
// помним, к какой теме идём. Токен защищает от сброса флага устаревшим переключением.
let latestSwitch = 0;
let intendedTheme: Theme | null = null;

/** Тема, к которой идёт переключение, а при отсутствии незавершённого переключения — текущая. */
export function effectiveTheme(): Theme {
  return intendedTheme ?? currentTheme();
}

/**
 * Применяет тему. С `origin` и поддержкой View Transitions новая тема «разливается» кругом из этой точки;
 * без них и при `prefers-reduced-motion: reduce` смена мгновенная. Анимация — украшение: тема применяется всегда.
 */
export function switchTheme(next: Theme, origin?: WaveOrigin): void {
  const token = ++latestSwitch;
  intendedTheme = next;
  const settle = () => {
    if (token === latestSwitch) intendedTheme = null;
  };

  const animate = origin && typeof document.startViewTransition === "function" && !prefersReducedMotion();
  if (!animate) {
    applyTheme(next);
    settle();
    return;
  }

  const transition = document.startViewTransition(() => applyTheme(next));
  transition.finished.then(settle, settle);
  transition.ready
    .then(() => {
      const radius = waveRadius(origin, window.innerWidth, window.innerHeight);
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${origin.x}px ${origin.y}px)`, `circle(${radius}px at ${origin.x}px ${origin.y}px)`] },
        { duration: WAVE_DURATION_MS, easing: "cubic-bezier(0.4, 0, 0.2, 1)", pseudoElement: "::view-transition-new(root)" },
      );
    })
    // Новое переключение пропускает предыдущее — это штатная ситуация, а не ошибка.
    .catch(() => {});
}
