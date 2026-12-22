export type BodyReadResult = { ok: true; text: string } | { ok: false; reason: "too_large" | "unreadable" };

/**
 * Читает тело запроса как текст, но не больше `maxBytes`. В отличие от `request.text()`
 * не загружает всё тело в память: при запросе без Content-Length (chunked) чтение
 * прерывается, как только лимит превышен.
 */
export async function readTextWithLimit(request: Request, maxBytes: number): Promise<BodyReadResult> {
  if (!request.body) return { ok: true, text: "" };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, reason: "too_large" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, reason: "unreadable" };
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(bytes) };
}
