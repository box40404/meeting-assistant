import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeToggle } from "@/components/theme-toggle";
import { THEME_INIT_SCRIPT, THEME_STORAGE_KEY, waveRadius } from "@/lib/theme";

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

type FakeTransition = { run: () => void; finish: () => void };

/** Управляемая подмена View Transitions: обновление DOM происходит только по команде теста. */
function fakeViewTransitions(options: { readyRejects?: boolean } = {}) {
  const pending: FakeTransition[] = [];
  const start = vi.fn((update: () => void) => {
    let resolveReady!: () => void;
    let resolveFinished!: () => void;
    const ready = new Promise<void>((resolve, reject) => {
      resolveReady = options.readyRejects ? () => reject(new DOMException("Skipped", "AbortError")) : resolve;
    });
    const finished = new Promise<void>((resolve) => (resolveFinished = resolve));
    pending.push({
      run: () => {
        update();
        resolveReady();
      },
      finish: () => resolveFinished(),
    });
    return { ready, finished };
  });
  Object.defineProperty(document, "startViewTransition", { value: start, configurable: true, writable: true });
  const animate = vi.fn();
  Object.defineProperty(root, "animate", { value: animate, configurable: true, writable: true });
  return { start, animate, pending };
}

function stubMedia({ dark = false, reduced = false } = {}) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    media: query,
    matches: query.includes("reduced-motion") ? reduced : dark,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

const settle = () => act(async () => void (await Promise.resolve()));

describe("волна при переключении темы", () => {
  let fake: ReturnType<typeof fakeViewTransitions>;

  beforeEach(() => {
    stubMedia();
    fake = fakeViewTransitions();
    vi.stubGlobal("innerWidth", 1000);
    vi.stubGlobal("innerHeight", 800);
  });

  afterEach(async () => {
    // Завершаем все переходы: модуль темы помнит «целевую» тему до завершения.
    fake.pending.forEach((t) => t.finish());
    await settle();
    Reflect.deleteProperty(document, "startViewTransition");
    Reflect.deleteProperty(root, "animate");
  });

  function renderToggleAt(rect: Partial<DOMRect>) {
    render(<ThemeToggle />);
    const button = screen.getByRole("button", { name: /Включить (тёмную|светлую) тему/ });
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 0, height: 0, ...rect } as DOMRect);
    return button;
  }

  it("тема применяется внутри перехода, а не до него; выбор сохраняется сразу", async () => {
    const user = userEvent.setup();
    renderToggleAt({ left: 900, top: 10, width: 36, height: 36 });
    await user.click(screen.getByRole("button", { name: "Включить тёмную тему" }));

    expect(fake.start).toHaveBeenCalledTimes(1);
    expect(isDark()).toBe(false); // снимок «до» ещё не сделан браузером — DOM не трогаем
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");

    act(() => fake.pending[0]!.run());
    expect(isDark()).toBe(true);
    expect(root.style.colorScheme).toBe("dark");
  });

  it("волна расходится кругом из центра кнопки до самого дальнего угла экрана", async () => {
    const user = userEvent.setup();
    renderToggleAt({ left: 900, top: 10, width: 36, height: 36 }); // центр (918, 28)
    await user.click(screen.getByRole("button", { name: "Включить тёмную тему" }));
    act(() => fake.pending[0]!.run());
    await settle();

    const radius = Math.hypot(918, 772); // до левого нижнего угла
    expect(fake.animate).toHaveBeenCalledTimes(1);
    const [keyframes, timing] = fake.animate.mock.calls[0] as [{ clipPath: string[] }, KeyframeAnimationOptions];
    expect(keyframes.clipPath).toEqual([`circle(0px at 918px 28px)`, `circle(${radius}px at 918px 28px)`]);
    expect(timing).toMatchObject({ duration: 650, pseudoElement: "::view-transition-new(root)" });
  });

  it("при prefers-reduced-motion анимации нет: тема меняется сразу", async () => {
    stubMedia({ reduced: true });
    const user = userEvent.setup();
    renderToggleAt({ left: 10, top: 10, width: 36, height: 36 });
    await user.click(screen.getByRole("button", { name: "Включить тёмную тему" }));
    expect(fake.start).not.toHaveBeenCalled();
    expect(isDark()).toBe(true);
    expect(fake.animate).not.toHaveBeenCalled();
  });

  it("быстрый повторный клик до завершения первого перехода возвращает тему назад, а не теряется", async () => {
    const user = userEvent.setup();
    renderToggleAt({ left: 900, top: 10, width: 36, height: 36 });
    await user.click(screen.getByRole("button", { name: "Включить тёмную тему" }));
    await user.click(screen.getByRole("button", { name: /Включить (тёмную|светлую) тему/ }));
    expect(fake.start).toHaveBeenCalledTimes(2);

    act(() => fake.pending.forEach((t) => t.run()));
    expect(isDark()).toBe(false);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });

  it("пропущенный новым переходом переход (ready отклонён) не вызывает необработанную ошибку", async () => {
    fake = fakeViewTransitions({ readyRejects: true });
    const user = userEvent.setup();
    renderToggleAt({ left: 900, top: 10, width: 36, height: 36 });
    await user.click(screen.getByRole("button", { name: "Включить тёмную тему" }));
    act(() => fake.pending[0]!.run());
    await settle();
    await settle();
    expect(isDark()).toBe(true); // тема применена, несмотря на отменённую анимацию
    expect(fake.animate).not.toHaveBeenCalled();
  });

  it("без поддержки View Transitions тема меняется мгновенно, без ошибок", async () => {
    Reflect.deleteProperty(document, "startViewTransition");
    const user = userEvent.setup();
    renderToggleAt({ left: 900, top: 10, width: 36, height: 36 });
    await user.click(screen.getByRole("button", { name: "Включить тёмную тему" }));
    expect(isDark()).toBe(true);
  });
});

describe("waveRadius", () => {
  it.each([
    [{ x: 0, y: 0 }, 300, 400, 500],
    [{ x: 300, y: 400 }, 300, 400, 500],
    [{ x: 150, y: 200 }, 300, 400, Math.hypot(150, 200)],
  ])("круг из %j накрывает экран %ix%i (радиус %d)", (origin, w, h, expected) => {
    expect(waveRadius(origin, w, h)).toBeCloseTo(expected);
  });
});
