import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MeetingWorkspace } from "@/features/meeting/meeting-workspace";

const FIRST = { summary: "Первый итог.", tasks: [{ description: "Первая задача", assignee: null, deadline: null }] };
const SECOND = { summary: "Второй итог.", tasks: [] };

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const failure = () => reply({ error: { code: "rate_limited", message: "Слишком много запросов." } }, 429);

/** Ответ, который приходит только по команде теста: позволяет застать состояние загрузки. */
function pending() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => (resolve = done));
  return { promise, resolve };
}

function canLeaveSilently() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return !event.defaultPrevented;
}

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

async function renderWithResult() {
  const user = userEvent.setup();
  render(<MeetingWorkspace />);
  fetchMock.mockResolvedValueOnce(reply(FIRST));
  await user.type(screen.getByRole("textbox"), "Анна: раз.");
  await user.click(screen.getByRole("button", { name: "Составить резюме и задачи" }));
  await screen.findByText("Первый итог.");
  return user;
}

const submitAgain = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole("button", { name: "Составить резюме и задачи" }));

describe("прежний результат при повторной генерации", () => {
  it("пока готовится новый, прежний остаётся на экране с пометкой и защитой вкладки", async () => {
    const user = await renderWithResult();
    expect(screen.queryByText("Предыдущий результат")).not.toBeInTheDocument();

    fetchMock.mockReturnValueOnce(pending().promise);
    await submitAgain(user);

    expect(screen.getAllByText("Анализируем расшифровку…").length).toBeGreaterThan(0);
    expect(screen.getByText("Первый итог.")).toBeInTheDocument();
    expect(screen.getByText("Первая задача")).toBeInTheDocument();
    expect(screen.getByText("Предыдущий результат")).toBeInTheDocument();
    expect(canLeaveSilently()).toBe(false);
  });

  it("ошибка новой попытки не стирает прежний результат", async () => {
    const user = await renderWithResult();
    fetchMock.mockResolvedValueOnce(failure());
    await submitAgain(user);

    expect(await screen.findByRole("alert")).toHaveTextContent("Слишком много запросов.");
    expect(screen.getByText("Первый итог.")).toBeInTheDocument();
    expect(screen.getByText("Предыдущий результат")).toBeInTheDocument();
    await waitFor(() => expect(canLeaveSilently()).toBe(false));
  });

  it("переживает несколько ошибок подряд, а успех заменяет его новым", async () => {
    const user = await renderWithResult();
    fetchMock.mockResolvedValueOnce(failure()).mockResolvedValueOnce(failure()).mockResolvedValueOnce(reply(SECOND));

    await submitAgain(user);
    await screen.findByRole("alert");
    await user.click(screen.getByRole("button", { name: "Повторить" }));
    await screen.findByRole("alert");
    expect(screen.getByText("Первый итог.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("Второй итог.")).toBeInTheDocument();
    expect(screen.queryByText("Первый итог.")).not.toBeInTheDocument();
    expect(screen.queryByText("Предыдущий результат")).not.toBeInTheDocument();
  });

  it("если результата ещё не было, после ошибки показывать нечего", async () => {
    const user = userEvent.setup();
    render(<MeetingWorkspace />);
    fetchMock.mockResolvedValueOnce(failure());
    await user.type(screen.getByRole("textbox"), "Анна: раз.");
    await submitAgain(user);

    await screen.findByRole("alert");
    expect(screen.queryByText("Предыдущий результат")).not.toBeInTheDocument();
    expect(canLeaveSilently()).toBe(true);
  });
});
