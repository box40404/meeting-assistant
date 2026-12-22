import { render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MeetingWorkspace } from "@/features/meeting/meeting-workspace";
import { useBeforeUnloadWarning } from "@/features/meeting/use-before-unload-warning";

/** Имитирует закрытие/перезагрузку вкладки: true, если страница запросила подтверждение. */
function tryToLeave(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("useBeforeUnloadWarning", () => {
  it("пока не активен, закрытию вкладки не мешает", () => {
    renderHook(() => useBeforeUnloadWarning(false));
    expect(tryToLeave()).toBe(false);
  });

  it("когда активен, запрашивает подтверждение", () => {
    renderHook(() => useBeforeUnloadWarning(true));
    expect(tryToLeave()).toBe(true);
  });

  it("включается и выключается вместе с флагом", () => {
    const { rerender } = renderHook(({ active }) => useBeforeUnloadWarning(active), { initialProps: { active: false } });
    rerender({ active: true });
    expect(tryToLeave()).toBe(true);
    rerender({ active: false });
    expect(tryToLeave()).toBe(false);
  });

  it("снимает обработчик при размонтировании (иначе подтверждение осталось бы навсегда)", () => {
    const { unmount } = renderHook(() => useBeforeUnloadWarning(true));
    unmount();
    expect(tryToLeave()).toBe(false);
  });

  it("не накапливает обработчики при повторных рендерах", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const { rerender, unmount } = renderHook(({ n }) => useBeforeUnloadWarning(true) ?? n, { initialProps: { n: 1 } });
    rerender({ n: 2 });
    rerender({ n: 3 });
    unmount();
    const count = (spy: typeof add) => spy.mock.calls.filter(([type]) => type === "beforeunload").length;
    expect(count(add)).toBe(1);
    expect(count(remove)).toBe(1);
    vi.restoreAllMocks();
  });
});

describe("MeetingWorkspace: предупреждение о несохранённом результате", () => {
  const fetchMock = vi.fn();
  const RESULT = { summary: "Итог встречи.", tasks: [{ description: "Сделать отчёт", assignee: null, deadline: null }] };

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  const submit = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.type(screen.getByRole("textbox", { name: "Расшифровка встречи" }), "Анна: сделаю отчёт.");
    await user.click(screen.getByRole("button", { name: "Составить резюме и задачи" }));
  };

  it("до генерации и во время неё закрытию вкладки не мешает; после готового резюме — предупреждает", async () => {
    let finish!: (r: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    render(<MeetingWorkspace />);
    expect(tryToLeave()).toBe(false);

    await submit(user);
    expect(screen.getAllByText("Анализируем расшифровку…").length).toBeGreaterThan(0);
    expect(tryToLeave()).toBe(false);

    finish(new Response(JSON.stringify(RESULT), { status: 200, headers: { "Content-Type": "application/json" } }));
    expect(await screen.findByText("Итог встречи.")).toBeInTheDocument();
    expect(tryToLeave()).toBe(true);
  });

  it("после ошибки терять нечего: введённый текст сохранён, предупреждения нет", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { code: "upstream_error", message: "Сбой." } }), { status: 502, headers: { "Content-Type": "application/json" } }));
    const user = userEvent.setup();
    render(<MeetingWorkspace />);
    await submit(user);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(tryToLeave()).toBe(false);
  });

  it("очистка поля ввода не снимает предупреждение: результат на экране остаётся", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(RESULT), { status: 200, headers: { "Content-Type": "application/json" } }));
    const user = userEvent.setup();
    render(<MeetingWorkspace />);
    await submit(user);
    await screen.findByText("Итог встречи.");
    await user.click(screen.getByRole("button", { name: /Очистить/ }));
    expect(screen.getByText("Итог встречи.")).toBeInTheDocument();
    expect(tryToLeave()).toBe(true);
  });
});
