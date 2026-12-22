import type { meetingResultSchema, meetingTaskSchema } from "@/lib/validation/meeting";

// Только типы: `import type` не добавляет Zod в клиентский бандл.
export type MeetingResult = ReturnType<typeof meetingResultSchema.parse>;
export type MeetingTask = ReturnType<typeof meetingTaskSchema.parse>;

export type ApiErrorCode =
  | "invalid_request"
  | "empty_transcript"
  | "transcript_too_long"
  | "not_configured"
  | "rate_limited"
  | "timeout"
  | "upstream_unavailable"
  | "upstream_error"
  | "model_refused"
  | "incomplete_output"
  | "invalid_output"
  | "client_closed"
  | "internal_error";

export type ApiErrorBody = {
  error: { code: ApiErrorCode; message: string };
};
