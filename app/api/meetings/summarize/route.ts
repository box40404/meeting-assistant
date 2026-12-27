import { takeModelCallSlot } from "@/lib/ai/rate-limit";
import { summarizeMeeting } from "@/lib/ai/summarize-meeting";
import { aiErrorResponse, errorResponse } from "@/lib/api/error-response";
import { readTextWithLimit } from "@/lib/api/read-body";
import { checkRequestSource } from "@/lib/api/request-guard";
import { MAX_REQUEST_BODY_BYTES } from "@/lib/constants";
import { summarizeRequestSchema } from "@/lib/validation/meeting";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Должен быть больше максимального таймаута модели (MAX_TIMEOUT_MS в lib/ai/config.ts).
export const maxDuration = 120;

export async function POST(request: Request): Promise<Response> {
  const source = checkRequestSource(request);
  if (source !== "ok") {
    return errorResponse("invalid_request", { status: source === "foreign_origin" ? 403 : 415 });
  }

  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BODY_BYTES) {
    return errorResponse("transcript_too_long");
  }

  // Content-Length может отсутствовать (chunked) или лгать, поэтому реальный размер
  // ограничиваем при чтении потока, а не после него.
  const body = await readTextWithLimit(request, MAX_REQUEST_BODY_BYTES);
  if (!body.ok) {
    return errorResponse(body.reason === "too_large" ? "transcript_too_long" : "invalid_request");
  }
  const raw = body.text;

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return errorResponse("invalid_request");
  }

  const parsed = summarizeRequestSchema.safeParse(json);
  if (!parsed.success) {
    const kinds = parsed.error.issues.map((issue) =>
      issue.code === "custom" ? issue.params?.kind : undefined,
    );
    if (kinds.includes("too_long")) return errorResponse("transcript_too_long");
    if (kinds.includes("empty")) return errorResponse("empty_transcript");
    return errorResponse("invalid_request");
  }

  try {
    const result = await summarizeMeeting(parsed.data.transcript, {
      signal: request.signal,
      onModelCall: takeModelCallSlot,
    });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return aiErrorResponse(error);
  }
}
