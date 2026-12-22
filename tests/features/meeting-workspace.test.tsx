import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MeetingWorkspace } from "@/features/meeting/meeting-workspace";
import { MAX_TRANSCRIPT_CHARS } from "@/lib/constants";
import type { MeetingResult } from "@/types/meeting";

const fetchMock = vi.fn();

const RESULT: MeetingResult = {
  summary: "Обсудили запуск тарифа.\n\nРешения: цену фиксируем после среды.",
  tasks: [
    { description: "Прислать сравнение по конкурентам", assignee: "Марина", deadline: "до среды" },
    { description: "Согласовать рассылку с юристами", assignee: null, deadline: null },
  ],
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

/** Ответ, который завершается только по команде теста — для проверки состояния загрузки. */
function deferred() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((r) => (resolve = r));
  return { promise, resolve };
}

/** Объявление для скринридеров на уровне всей страницы (первое в DOM; у кнопки копирования есть своё). */
const announcement = () => screen.getAllByRole("status")[0]!;
const textbox = () => screen.getByRole("textbox", { name: "Расшифровка встречи" }) as HTMLTextAreaElement;
const submitButton = () => screen.getByRole("button", { name: "Составить резюме и задачи" });

async function fillAndSubmit(user: ReturnType<typeof userEvent.setup>, text = "Анна: начинаем встречу.") {
  await user.type(textbox(), text);
  await user.click(submitButton());
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

describe("MeetingWorkspace: начальное состояние", () => {
  it("показывает поле, кнопку, счётчик и компактную заглушку результата", () => {
    render(<MeetingWorkspace />);

    expect(textbox()).toHaveValue("");
    expect(submitButton()).toBeEnabled();
    expect(document.getElementById("transcript-count")).toHaveTextContent(/0 \/ 120\s000 символов/);
    expect(screen.getByText("Результат появится здесь")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("содержит живую область для объявлений, пока пустую", () => {
    render(<MeetingWorkspace />);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});

describe("MeetingWorkspace: валидация", () => {
  it("пустой ввод: показывает сообщение, не делает запрос, возвращает фокус в поле", async () => {
    const user = userEvent.setup();
    render(<MeetingWorkspace />);

    await user.click(submitButton());

    expect(screen.getByRole("alert")).toHaveTextContent("Вставьте текст расшифровки встречи");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(textbox()).toHaveFocus();
    expect(textbox()).toHaveAttribute("aria-invalid", "true");
    expect(textbox().getAttribute("aria-describedby")).toContain("transcript-error");
  });

  it("только пробелы: запрос не отправляется, введённое сохраняется", async () => {
    const user = userEvent.setup();
    render(<MeetingWorkspace />);

    await user.type(textbox(), "   ");
    await user.click(submitButton());

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(textbox()).toHaveValue("   ");
  });

  it("сообщение исчезает, когда пользователь начинает вводить текст", async () => {
    const user = userEvent.setup();
    render(<MeetingWorkspace />);

    await user.click(submitButton());
    expect(screen.getByRole("alert")).toBeInTheDocument();

    await user.type(textbox(), "Привет");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(textbox()).not.toHaveAttribute("aria-invalid");
  });

  it("слишком длинный текст: объясняет лимит, не отправляет и не обрезает", async () => {
    const user = userEvent.setup();
    render(<MeetingWorkspace />);
    const tooLong = "а".repeat(MAX_TRANSCRIPT_CHARS + 5);

    fireEvent.change(textbox(), { target: { value: tooLong } });
    expect(screen.getByText(/Превышен лимит на 5/)).toBeInTheDocument();

    await user.click(submitButton());

    expect(screen.getByRole("alert")).toHaveTextContent(/слишком длинная/);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(textbox().value).toBe(tooLong);
  });
});

describe("MeetingWorkspace: отправка и загрузка", () => {
  it("отправляет заполненное поле ровно одним POST-запросом на наш API", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(json(RESULT));
    render(<MeetingWorkspace />);

    await fillAndSubmit(user, "Анна: начинаем встречу.");
    await screen.findByRole("heading", { name: "Резюме встречи" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/meetings/summarize");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ transcript: "Анна: начинаем встречу." });
  });

  it("во время обработки: индикатор, заблокированная кнопка, текст сохранён", async () => {
    const user = userEvent.setup();
    const pending = deferred();
    fetchMock.mockReturnValue(pending.promise);
    render(<MeetingWorkspace />);

    await fillAndSubmit(user, "Текст встречи");

    const busy = screen.getByRole("button", { name: /Анализируем расшифровку/ });
    expect(busy).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Идёт обработка расшифровки.");
    expect(textbox()).toHaveValue("Текст встречи");

    pending.resolve(json(RESULT));
    await screen.findByRole("heading", { name: "Резюме встречи" });
    expect(submitButton()).not.toHaveAttribute("aria-disabled");
  });

  it("фокус остаётся на кнопке во время загрузки и после результата (клавиатурный пользователь не теряет место)", async () => {
    const user = userEvent.setup();
    const pending = deferred();
    fetchMock.mockReturnValue(pending.promise);
    render(<MeetingWorkspace />);

    await fillAndSubmit(user, "Текст встречи");
    const busy = screen.getByRole("button", { name: /Анализируем расшифровку/ });
    expect(busy).toHaveFocus();

    pending.resolve(json(RESULT));
    await screen.findByRole("heading", { name: "Резюме встречи" });
    expect(submitButton()).toHaveFocus();
  });

  it("Enter на занятой кнопке не создаёт второй запрос", async () => {
    const user = userEvent.setup();
    const pending = deferred();
    fetchMock.mockReturnValue(pending.promise);
    render(<MeetingWorkspace />);

    await fillAndSubmit(user, "Текст встречи");
    await user.keyboard("{Enter}");
    await user.keyboard("{Enter}");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    pending.resolve(json(RESULT));
    await screen.findByRole("heading", { name: "Резюме встречи" });
  });

  it("во время загрузки поле только для чтения, а ввод и очистка недоступны (текст не расходится с результатом)", async () => {
    const user = userEvent.setup();
    const pending = deferred();
    fetchMock.mockReturnValue(pending.promise);
    render(<MeetingWorkspace />);

    await fillAndSubmit(user, "Текст встречи");

    expect(textbox()).toHaveAttribute("readonly");
    expect(screen.getByRole("button", { name: "Очистить расшифровку" })).toBeDisabled();
    await user.type(textbox(), " лишнее");
    expect(textbox()).toHaveValue("Текст встречи");

    pending.resolve(json(RESULT));
    await screen.findByRole("heading", { name: "Резюме встречи" });
    expect(textbox()).not.toHaveAttribute("readonly");
    expect(screen.getByRole("button", { name: "Очистить расшифровку" })).toBeEnabled();
  });

  it("работает в браузерах без AbortSignal.any / AbortSignal.timeout (напр. Safari < 17.4)", async () => {
    const saved = { any: AbortSignal.any, timeout: AbortSignal.timeout };
    Reflect.deleteProperty(AbortSignal, "any");
    Reflect.deleteProperty(AbortSignal, "timeout");
    try {
      const user = userEvent.setup();
      fetchMock.mockResolvedValue(json(RESULT));
      render(<MeetingWorkspace />);

      await fillAndSubmit(user);

      expect(await screen.findByRole("heading", { name: "Резюме встречи" })).toBeInTheDocument();
      expect(screen.queryByText("Не удалось обработать расшифровку")).not.toBeInTheDocument();
    } finally {
      Object.assign(AbortSignal, saved);
    }
  });

  it("повторная отправка во время обработки не создаёт второй запрос", async () => {
    const user = userEvent.setup();
    const pending = deferred();
    fetchMock.mockReturnValue(pending.promise);
    render(<MeetingWorkspace />);
    await user.type(textbox(), "Текст встречи");
    const form = textbox().closest("form") as HTMLFormElement;

    // Два submit подряд, до перерисовки: проверяем именно синхронную защиту.
    fireEvent.submit(form);
    fireEvent.submit(form);
    await user.click(screen.getByRole("button", { name: /Анализируем расшифровку/ }));

    expect(fetchMock).toHaveBeenCalledTimes(1);

    pending.resolve(json(RESULT));
    await screen.findByRole("heading", { name: "Резюме встречи" });
  });
});

describe("MeetingWorkspace: результат", () => {
  it("показывает резюме и задачи в отдельных разделах", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(json(RESULT));
    render(<MeetingWorkspace />);

    await fillAndSubmit(user);

    const summary = await screen.findByRole("region", { name: "Резюме встречи" });
    expect(within(summary).getByText("Обсудили запуск тарифа.")).toBeInTheDocument();
    expect(within(summary).getByText("Решения и договорённости")).toBeInTheDocument();
    expect(within(summary).getByText("цену фиксируем после среды.")).toBeInTheDocument();

    const tasks = screen.getByRole("region", { name: /Задачи/ });
    const items = within(tasks).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[0]!).getByText("Прислать сравнение по конкурентам")).toBeInTheDocument();
    expect(within(items[0]!).getByText("Марина")).toBeInTheDocument();
    expect(within(items[0]!).getByText("до среды")).toBeInTheDocument();
    expect(announcement()).toHaveTextContent("Найдено задач: 2");
    expect(screen.getByRole("heading", { name: "Задачи · 2" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("задача без ответственного и срока: ничего не выдумывает и не рисует пустых полей", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(json(RESULT));
    render(<MeetingWorkspace />);
    await fillAndSubmit(user);

    const items = within(await screen.findByRole("region", { name: /Задачи/ })).getAllByRole("listitem");
    const second = items[1]!;
    expect(within(second).getByText("Согласовать рассылку с юристами")).toBeInTheDocument();
    expect(within(second).queryByText("Марина")).not.toBeInTheDocument();
    expect(within(second).queryByText("до среды")).not.toBeInTheDocument();
    expect(within(second).queryByText("Ответственный")).not.toBeInTheDocument();
    expect(within(second).queryByText("Срок")).not.toBeInTheDocument();
    expect(within(second).queryByText(/не назван/)).not.toBeInTheDocument();
  });

  it("известен только срок: показывается только он", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(
      json({ summary: "Итог.", tasks: [{ description: "Выложить страницу", assignee: null, deadline: "в пятницу" }] }),
    );
    render(<MeetingWorkspace />);
    await fillAndSubmit(user);

    const item = within(await screen.findByRole("region", { name: /Задачи/ })).getByRole("listitem");
    expect(within(item).getByText("в пятницу")).toBeInTheDocument();
    expect(within(item).getByText("Срок")).toBeInTheDocument();
    expect(within(item).queryByText("Ответственный")).not.toBeInTheDocument();
  });

  it("известен только ответственный: показывается только он", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(
      json({ summary: "Итог.", tasks: [{ description: "Настроить метрики", assignee: "Денис", deadline: null }] }),
    );
    render(<MeetingWorkspace />);
    await fillAndSubmit(user);

    const item = within(await screen.findByRole("region", { name: /Задачи/ })).getByRole("listitem");
    expect(within(item).getByText("Денис")).toBeInTheDocument();
    expect(within(item).getByText("Ответственный")).toBeInTheDocument();
    expect(within(item).queryByText("Срок")).not.toBeInTheDocument();
  });

  it("нет задач: показывает понятное сообщение вместо пустого списка, это не ошибка", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(json({ summary: "Обсуждение без договорённостей.", tasks: [] }));
    render(<MeetingWorkspace />);

    await fillAndSubmit(user);

    const tasks = await screen.findByRole("region", { name: /Задачи/ });
    expect(within(tasks).getByText("На встрече не зафиксировано конкретных задач")).toBeInTheDocument();
    expect(within(tasks).queryByRole("list")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(announcement()).toHaveTextContent("Конкретных задач не зафиксировано");
    expect(screen.getByRole("heading", { name: "Задачи" })).toBeInTheDocument();
  });

  it("не интерпретирует текст результата как HTML", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(
      json({ summary: "<img src=x onerror=alert(1)> итог", tasks: [{ description: "<b>жирный</b>", assignee: null, deadline: null }] }),
    );
    const { container } = render(<MeetingWorkspace />);
    await fillAndSubmit(user);

    await screen.findByText(/<img src=x onerror=alert\(1\)> итог/);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
  });
});

describe("MeetingWorkspace: ошибки и повтор", () => {
  it("ошибка сервера: понятное сообщение, текст сохранён, технических деталей нет", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(
      json({ error: { code: "upstream_unavailable", message: "Сервис языковой модели временно недоступен." } }, 503),
    );
    render(<MeetingWorkspace />);

    await fillAndSubmit(user, "Важная расшифровка");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Не удалось обработать расшифровку");
    expect(alert).toHaveTextContent("Сервис языковой модели временно недоступен.");
    expect(alert).toHaveTextContent("Ваш текст сохранён");
    expect(textbox()).toHaveValue("Важная расшифровка");
    expect(submitButton()).toBeEnabled();
  });

  it("повтор после ошибки работает без повторного ввода", async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(json({ error: { code: "timeout", message: "Обработка заняла слишком много времени." } }, 504))
      .mockResolvedValueOnce(json(RESULT));
    render(<MeetingWorkspace />);

    await fillAndSubmit(user, "Важная расшифровка");
    await user.click(await screen.findByRole("button", { name: "Повторить" }));

    await screen.findByRole("heading", { name: "Резюме встречи" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string));
    expect(bodies).toEqual([{ transcript: "Важная расшифровка" }, { transcript: "Важная расшифровка" }]);
    expect(textbox()).toHaveValue("Важная расшифровка");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("повторить можно и основной кнопкой формы", async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(json({ error: { code: "rate_limited", message: "Слишком много запросов." } }, 429))
      .mockResolvedValueOnce(json(RESULT));
    render(<MeetingWorkspace />);

    await fillAndSubmit(user);
    await screen.findByRole("alert");
    await user.click(submitButton());

    await screen.findByRole("heading", { name: "Резюме встречи" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("сеть недоступна: показывает безопасное сообщение без текста исключения", async () => {
    const user = userEvent.setup();
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<MeetingWorkspace />);

    await fillAndSubmit(user, "Текст");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Не удалось связаться с сервером");
    expect(alert).not.toHaveTextContent("Failed to fetch");
    expect(textbox()).toHaveValue("Текст");
  });

  it("ответ не по контракту не показывается как успешный результат", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(json({ summary: "Только резюме" }));
    render(<MeetingWorkspace />);

    await fillAndSubmit(user);

    expect(await screen.findByRole("alert")).toHaveTextContent("Получен некорректный ответ сервера");
    expect(screen.queryByRole("heading", { name: "Резюме встречи" })).not.toBeInTheDocument();
  });

  it("ответ сервера без JSON (например, HTML от прокси) даёт общее сообщение", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(new Response("<html>Bad gateway</html>", { status: 502 }));
    render(<MeetingWorkspace />);

    await fillAndSubmit(user);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Не удалось обработать расшифровку. Повторите попытку.");
    expect(alert).not.toHaveTextContent("Bad gateway");
  });
});

describe("MeetingWorkspace: удобство и доступность", () => {
  it("кнопка «Вставить пример» заполняет поле и исчезает", async () => {
    const user = userEvent.setup();
    render(<MeetingWorkspace />);

    await user.click(screen.getByRole("button", { name: "Вставить пример" }));

    expect(textbox().value).toContain("Анна (продукт-менеджер)");
    expect(screen.queryByRole("button", { name: "Вставить пример" })).not.toBeInTheDocument();
    expect(textbox()).toHaveFocus();
  });

  it("вставка текста из буфера обмена попадает в поле и счётчик", async () => {
    const user = userEvent.setup();
    render(<MeetingWorkspace />);

    await user.click(textbox());
    await user.paste("Скопированный текст встречи");

    expect(textbox()).toHaveValue("Скопированный текст встречи");
    expect(document.getElementById("transcript-count")).toHaveTextContent(/27 \/ 120\s000 символов/);
  });

  it("всё управляется с клавиатуры в логичном порядке; поле связано со счётчиком", async () => {
    const user = userEvent.setup();
    render(<MeetingWorkspace />);

    await user.tab();
    expect(screen.getByRole("button", { name: "Вставить пример" })).toHaveFocus();
    await user.tab();
    expect(textbox()).toHaveFocus();
    expect(textbox().getAttribute("aria-describedby")).toContain("transcript-count");
    await user.tab();
    expect(submitButton()).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("Вставьте текст расшифровки");
  });
});
