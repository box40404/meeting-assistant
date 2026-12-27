import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMeetingSummary } from "@/features/meeting/use-meeting-summary";

// Кнопка формы тоже блокируется, но хук обязан защищать себя сам: он вызывается и из «Повторить».

const fetchMock = vi.fn<typeof fetch>();
const ok = () =>
  new Response(JSON.stringify({ summary: "Итог.", tasks: [] }), { status: 200, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

describe("useMeetingSummary: двойная отправка", () => {
  it("два вызова подряд до перерисовки дают один запрос к API", async () => {
    let resolve!: (response: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((done) => (resolve = done)));
    const { result } = renderHook(() => useMeetingSummary());

    act(() => {
      void result.current.submit("Анна: раз.");
      void result.current.submit("Анна: раз.");
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => resolve(ok()));
    expect(result.current.state.status).toBe("success");
  });

  it("после завершения запроса (успех или ошибка) следующий снова разрешён", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("network")).mockResolvedValueOnce(ok()).mockResolvedValueOnce(ok());
    const { result } = renderHook(() => useMeetingSummary());
    for (let i = 0; i < 3; i += 1) await act(() => result.current.submit("Анна: раз."));
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe("useMeetingSummary: размонтирование", () => {
  it("незавершённый запрос отменяется, чтобы сервер не продолжал платный вызов модели", () => {
    fetchMock.mockReturnValue(new Promise<Response>(() => {}));
    const { result, unmount } = renderHook(() => useMeetingSummary());
    act(() => void result.current.submit("Анна: раз."));
    const signal = fetchMock.mock.calls[0]?.[1]?.signal;
    expect(signal?.aborted).toBe(false);

    unmount();
    expect(signal?.aborted).toBe(true);
  });
});
