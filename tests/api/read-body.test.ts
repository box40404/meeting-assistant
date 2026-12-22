// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readTextWithLimit } from "@/lib/api/read-body";

const enc = new TextEncoder();

function requestWith(body: ReadableStream<Uint8Array> | string | null) {
  return new Request("http://localhost/x", { method: "POST", body, duplex: "half" } as RequestInit);
}

/** Поток из `count` кусков по `size` байт; считает, сколько кусков реально запросили. */
function countingStream(count: number, size: number) {
  const state = { pulls: 0 };
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (state.pulls >= count) return controller.close();
      state.pulls += 1;
      controller.enqueue(new Uint8Array(size).fill(97));
    },
  });
  return { stream, state };
}

describe("readTextWithLimit", () => {
  it("читает тело в пределах лимита", async () => {
    expect(await readTextWithLimit(requestWith('{"a":1}'), 100)).toEqual({ ok: true, text: '{"a":1}' });
  });

  it("пустое тело — пустая строка", async () => {
    expect(await readTextWithLimit(requestWith(null), 100)).toEqual({ ok: true, text: "" });
  });

  it("корректно собирает многобайтовые символы, разрезанные границей кусков", async () => {
    const bytes = enc.encode("Привет, мир");
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 3)); // граница посреди символа
        controller.enqueue(bytes.slice(3));
        controller.close();
      },
    });
    expect(await readTextWithLimit(requestWith(stream), 100)).toEqual({ ok: true, text: "Привет, мир" });
  });

  it("принимает ровно лимит и отклоняет на байт больше", async () => {
    expect((await readTextWithLimit(requestWith("a".repeat(10)), 10)).ok).toBe(true);
    expect(await readTextWithLimit(requestWith("a".repeat(11)), 10)).toEqual({ ok: false, reason: "too_large" });
  });

  it("прекращает чтение, как только лимит превышен, и не загружает остальное в память", async () => {
    const { stream, state } = countingStream(500, 64 * 1024); // 32 МБ «отправлено»
    const result = await readTextWithLimit(requestWith(stream), 1024 * 1024); // лимит 1 МБ

    expect(result).toEqual({ ok: false, reason: "too_large" });
    // 1 МБ = 16 кусков; допускаем небольшой запас на буферизацию потока, но не 500.
    expect(state.pulls).toBeLessThan(40);
  });

  it("ошибка потока — unreadable, без исключения", async () => {
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error("соединение разорвано"));
      },
    });
    expect(await readTextWithLimit(requestWith(stream), 100)).toEqual({ ok: false, reason: "unreadable" });
  });
});
