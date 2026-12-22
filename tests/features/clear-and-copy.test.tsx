import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MeetingWorkspace } from "@/features/meeting/meeting-workspace";
import type { MeetingResult } from "@/types/meeting";

const fetchMock = vi.fn();

const RESULT: MeetingResult = {
  summary: "Обсудили запуск тарифа.\n\nРешения: цену фиксируем после среды.",
  tasks: [{ description: "Прислать сравнение по конкурентам", assignee: "Марина", deadline: "до среды" }],
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const textbox = () => screen.getByRole("textbox", { name: "Расшифровка встречи" }) as HTMLTextAreaElement;
const clearButton = () => screen.getByRole("button", { name: "Очистить расшифровку" });
const submitButton = () => screen.getByRole("button", { name: "Составить резюме и задачи" });
const copyButton = () => screen.getByRole("button", { name: "Копировать резюме" });

type User = ReturnType<typeof userEvent.setup>;
async function renderWithResult(user: User, text = "Анна: начинаем встречу.") {
  fetchMock.mockResolvedValue(json(RESULT));
  render(<MeetingWorkspace />);
  await user.type(textbox(), text);
  await user.click(submitButton());
  await screen.findByRole("heading", { name: "Резюме встречи" });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

describe("Кнопка «Очистить»", () => {
  it("неактивна при пустом поле и становится активной, когда есть текст", async () => {
    const user = userEvent.setup();
    render(<MeetingWorkspace />);

    expect(clearButton()).toBeDisabled();
    await user.type(textbox(), "Привет");
    expect(clearButton()).toBeEnabled();
  });

  it("полностью очищает поле, возвращает в него фокус и не отправляет запрос", async () => {
    const user = userEvent.setup();
    render(<MeetingWorkspace />);
    await user.type(textbox(), "Анна: начинаем.\nИгорь: хорошо.");

    await user.click(clearButton());

    expect(textbox()).toHaveValue("");
    expect(textbox()).toHaveFocus();
    expect(clearButton()).toBeDisabled();
    expect(document.getElementById("transcript-count")).toHaveTextContent(/^0 \/ 120\s000/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("сбрасывает ошибку валидации предыдущего ввода", async () => {
    const user = userEvent.setup();
    render(<MeetingWorkspace />);
    await user.type(textbox(), "   ");
    await user.click(submitButton());
    expect(document.getElementById("transcript-error")).toBeInTheDocument();

    await user.click(clearButton());

    expect(document.getElementById("transcript-error")).not.toBeInTheDocument();
    expect(textbox()).not.toHaveAttribute("aria-invalid");
  });

  it("сбрасывает и сообщение о превышении лимита", async () => {
    const user = userEvent.setup();
    render(<MeetingWorkspace />);
    fireEvent.change(textbox(), { target: { value: "а".repeat(120_050) } });
    await user.click(submitButton());
    expect(screen.getByText(/слишком длинная/)).toBeInTheDocument();

    await user.click(clearButton());

    expect(screen.queryByText(/слишком длинная/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Превышен лимит/)).not.toBeInTheDocument();
  });

  it("не удаляет уже полученный результат вместе с текстом расшифровки", async () => {
    const user = userEvent.setup();
    await renderWithResult(user);

    await user.click(clearButton());

    expect(textbox()).toHaveValue("");
    expect(screen.getByRole("heading", { name: "Резюме встречи" })).toBeInTheDocument();
    expect(screen.getByText("Прислать сравнение по конкурентам")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("не очищает ошибку обработки сервером и не мешает повторить запрос с новым текстом", async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(json({ error: { code: "timeout", message: "Обработка заняла слишком много времени." } }, 504))
      .mockResolvedValueOnce(json(RESULT));
    render(<MeetingWorkspace />);
    await user.type(textbox(), "Первый текст");
    await user.click(submitButton());
    await screen.findByText("Не удалось обработать расшифровку");

    await user.click(clearButton());
    await user.type(textbox(), "Новый текст");
    await user.click(screen.getByRole("button", { name: "Повторить" }));

    await screen.findByRole("heading", { name: "Резюме встречи" });
    expect(JSON.parse((fetchMock.mock.calls[1]?.[1] as RequestInit).body as string)).toEqual({ transcript: "Новый текст" });
  });
});

describe("Копирование резюме", () => {
  /** user-event подменяет navigator.clipboard при setup(), поэтому свой мок ставим после него. */
  function mockClipboard(writeText: (text: string) => Promise<void>) {
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  }

  afterEach(() => {
    Reflect.deleteProperty(document, "execCommand");
  });

  it("кнопка стоит рядом с заголовком резюме и имеет доступное имя", async () => {
    const user = userEvent.setup();
    await renderWithResult(user);

    const summary = screen.getByRole("region", { name: "Резюме встречи" });
    expect(within(summary).getByRole("button", { name: "Копировать резюме" })).toBeInTheDocument();
    // Заголовок не «загрязнён» кнопкой.
    expect(screen.getByRole("heading", { name: "Резюме встречи", level: 2 })).toBeInTheDocument();
  });

  it("копирует именно текст резюме, без заголовков интерфейса и задач", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    await renderWithResult(user);
    mockClipboard(writeText);

    await user.click(copyButton());

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(RESULT.summary);
    const copied = writeText.mock.calls[0]![0] as string;
    expect(copied).not.toContain("Резюме встречи");
    expect(copied).not.toContain("Прислать сравнение");
  });

  it("после успеха показывает «Скопировано», объявляет это скринридеру и затем возвращается", async () => {
    const user = userEvent.setup();
    await renderWithResult(user);
    mockClipboard(vi.fn().mockResolvedValue(undefined));

    expect(screen.getByText("Копировать резюме", { selector: "span" })).toBeInTheDocument();
    await user.click(copyButton());

    expect(await screen.findByText("Скопировано")).toBeInTheDocument();
    expect(screen.getByText("Резюме скопировано")).toBeInTheDocument();
    expect(copyButton()).toBeInTheDocument();

    await waitFor(() => expect(screen.queryByText("Скопировано")).not.toBeInTheDocument(), { timeout: 3500 });
    expect(screen.getByText("Копировать резюме", { selector: "span" })).toBeInTheDocument();
  });

  it("управляется с клавиатуры (Enter)", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    await renderWithResult(user);
    mockClipboard(writeText);

    copyButton().focus();
    await user.keyboard("{Enter}");

    expect(writeText).toHaveBeenCalledWith(RESULT.summary);
  });

  it("если копирование невозможно, честно сообщает об ошибке и не показывает «Скопировано»", async () => {
    const user = userEvent.setup();
    await renderWithResult(user);
    mockClipboard(vi.fn().mockRejectedValue(new DOMException("denied", "NotAllowedError")));

    await user.click(copyButton());

    expect(await screen.findByText("Не удалось скопировать")).toBeInTheDocument();
    expect(screen.getByText("Не удалось скопировать резюме")).toBeInTheDocument();
    expect(screen.queryByText("Скопировано")).not.toBeInTheDocument();
  });

  it("без Clipboard API (http-контекст) использует запасной путь и возвращает фокус на кнопку", async () => {
    const user = userEvent.setup();
    await renderWithResult(user);
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });

    await user.click(copyButton());

    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(await screen.findByText("Скопировано")).toBeInTheDocument();
    expect(copyButton()).toHaveFocus();
    expect(document.querySelector("textarea[aria-hidden='true']")).toBeNull(); // временное поле убрано
  });
});
