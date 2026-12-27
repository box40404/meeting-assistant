import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeToggle } from "@/components/theme-toggle";
import { THEME_INIT_SCRIPT, THEME_STORAGE_KEY } from "@/lib/theme";

const root = document.documentElement;
const isDark = () => root.classList.contains("dark");

/** Минимальный matchMedia, которым можно «менять системную тему» в тесте. */
function mockSystemTheme(initialDark: boolean) {
  let matches = initialDark;
  const listeners = new Set<() => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    media: query,
    get matches() {
      return matches;
    },
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }));
  return (next: boolean) => {
    matches = next;
    listeners.forEach((fn) => fn());
  };
}

const runInitScript = () => new Function(THEME_INIT_SCRIPT)();

beforeEach(() => {
  localStorage.clear();
  root.classList.remove("dark");
  root.style.colorScheme = "";
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("скрипт начальной темы (выполняется до отрисовки)", () => {
  it("сохранённая тёмная тема применяется сразу", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    runInitScript();
    expect(isDark()).toBe(true);
    expect(root.style.colorScheme).toBe("dark");
  });

  it("выбор пользователя сильнее системной настройки (светлая при тёмной системе)", () => {
    mockSystemTheme(true);
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    runInitScript();
    expect(isDark()).toBe(false);
  });

  it("без сохранённого выбора используется системная настройка", () => {
    mockSystemTheme(true);
    runInitScript();
    expect(isDark()).toBe(true);

    root.classList.remove("dark");
    mockSystemTheme(false);
    runInitScript();
    expect(isDark()).toBe(false);
  });

  it("мусор в хранилище игнорируется, берётся системная тема", () => {
    mockSystemTheme(true);
    localStorage.setItem(THEME_STORAGE_KEY, "blue");
    runInitScript();
    expect(isDark()).toBe(true);
  });

  it("не падает, если хранилище недоступно, и всё равно учитывает системную тему", () => {
    mockSystemTheme(true);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    expect(runInitScript).not.toThrow();
    expect(isDark()).toBe(true);
  });

  it("не падает без matchMedia: остаётся светлая тема", () => {
    expect(runInitScript).not.toThrow();
    expect(isDark()).toBe(false);
  });
});

describe("ThemeToggle", () => {
  it("светлая тема: понятное имя кнопки, подсказка и переключение с сохранением выбора", async () => {
    const user = userEvent.setup();
    render(<ThemeToggle />);

    const button = screen.getByRole("button", { name: "Включить тёмную тему" });
    expect(screen.getByText("Включить тёмную тему", { selector: "span[aria-hidden]" })).toBeInTheDocument();

    await user.click(button);
    expect(isDark()).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(screen.getByRole("button", { name: "Включить светлую тему" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Включить светлую тему" }));
    expect(isDark()).toBe(false);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });

  it("если страница уже тёмная (скрипт сработал до гидратации), имя кнопки отражает это", async () => {
    root.classList.add("dark");
    render(<ThemeToggle />);
    expect(await screen.findByRole("button", { name: "Включить светлую тему" })).toBeInTheDocument();
  });

  it("управляется с клавиатуры", async () => {
    const user = userEvent.setup();
    render(<ThemeToggle />);
    await user.tab();
    expect(screen.getByRole("button", { name: "Включить тёмную тему" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(isDark()).toBe(true);
  });

  it("работает, даже если сохранить выбор нельзя (приватный режим)", async () => {
    const user = userEvent.setup();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("quota", "QuotaExceededError");
    });
    render(<ThemeToggle />);
    await user.click(screen.getByRole("button", { name: "Включить тёмную тему" }));
    expect(isDark()).toBe(true);
  });

  it("пока пользователь не выбирал тему, следует за системной настройкой", () => {
    const setSystemDark = mockSystemTheme(false);
    render(<ThemeToggle />);

    act(() => setSystemDark(true));
    expect(isDark()).toBe(true);
    act(() => setSystemDark(false));
    expect(isDark()).toBe(false);
  });

  it("после явного выбора системные изменения тему не перебивают", async () => {
    const user = userEvent.setup();
    const setSystemDark = mockSystemTheme(false);
    render(<ThemeToggle />);
    await user.click(screen.getByRole("button", { name: "Включить тёмную тему" }));
    await user.click(screen.getByRole("button", { name: "Включить светлую тему" }));

    act(() => setSystemDark(true));
    expect(isDark()).toBe(false);
  });
});
