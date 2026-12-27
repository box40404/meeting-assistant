import { MeetingAiError, type MeetingAiErrorKind } from "@/lib/ai/errors";
import { tooLongMessage } from "@/lib/validation/transcript";
import type { ApiErrorBody, ApiErrorCode } from "@/types/meeting";

type ErrorSpec = { status: number; message: string };

/**
 * Единственное место, где определяются тексты ошибок для пользователя.
 * Они не содержат ни деталей SDK, ни названий провайдера, ни технических данных.
 */
const ERRORS: Record<ApiErrorCode, ErrorSpec> = {
  invalid_request: {
    status: 400,
    message: "Не удалось прочитать запрос. Обновите страницу и попробуйте снова.",
  },
  empty_transcript: {
    status: 400,
    message: "Вставьте текст расшифровки встречи, чтобы начать.",
  },
  transcript_too_long: {
    status: 413,
    message: tooLongMessage(),
  },
  not_configured: {
    status: 503,
    message:
      "Сервис обработки сейчас не настроен. Сообщите администратору, что не задано подключение к языковой модели.",
  },
  rate_limited: {
    status: 429,
    message: "Слишком много запросов. Подождите минуту и повторите попытку.",
  },
  timeout: {
    status: 504,
    message: "Обработка заняла слишком много времени. Повторите попытку или сократите текст.",
  },
  upstream_unavailable: {
    status: 503,
    message: "Сервис языковой модели временно недоступен. Повторите попытку через несколько минут.",
  },
  upstream_error: {
    status: 502,
    message: "Не удалось обработать расшифровку. Повторите попытку.",
  },
  model_refused: {
    status: 422,
    message: "Модель не смогла обработать этот текст. Проверьте содержимое расшифровки.",
  },
  incomplete_output: {
    status: 502,
    message: "Результат получился слишком объёмным и был прерван. Повторите попытку.",
  },
  invalid_output: {
    status: 502,
    message: "Не удалось получить корректный результат. Повторите попытку.",
  },
  client_closed: {
    status: 499,
    message: "Запрос отменён.",
  },
  internal_error: {
    status: 500,
    message: "Произошла непредвиденная ошибка. Повторите попытку.",
  },
};

const KIND_TO_CODE: Record<MeetingAiErrorKind, ApiErrorCode> = {
  not_configured: "not_configured",
  rate_limited: "rate_limited",
  timeout: "timeout",
  upstream_unavailable: "upstream_unavailable",
  upstream_error: "upstream_error",
  refused: "model_refused",
  incomplete: "incomplete_output",
  invalid_output: "invalid_output",
  aborted: "client_closed",
};

export function errorResponse(
  code: ApiErrorCode,
  overrides: { status?: number; headers?: Record<string, string> } = {},
): Response {
  const spec = ERRORS[code];
  const body: ApiErrorBody = { error: { code, message: spec.message } };
  return Response.json(body, {
    status: overrides.status ?? spec.status,
    headers: { "Cache-Control": "no-store", ...overrides.headers },
  });
}

/**
 * Превращает любое исключение в безопасный ответ. В лог попадает только
 * категория ошибки, имя провайдера, HTTP-статус и короткое пояснение из кода
 * (например, имя незаданной переменной) — без текста расшифровки, ключей и стек-трейсов.
 */
export function aiErrorResponse(error: unknown): Response {
  if (error instanceof MeetingAiError) {
    if (error.kind !== "aborted") {
      console.error("[meetings/summarize] ошибка обработки", {
        kind: error.kind,
        provider: error.provider,
        upstreamStatus: error.upstreamStatus,
        detail: error.detail,
      });
    }
    // Retry-After отдаём только для своего лимита.
    const headers: Record<string, string> =
      error.local && error.retryAfterMs !== undefined
        ? { "Retry-After": String(Math.ceil(error.retryAfterMs / 1000)) }
        : {};
    return errorResponse(KIND_TO_CODE[error.kind], { headers });
  }
  console.error("[meetings/summarize] непредвиденная ошибка", {
    name: error instanceof Error ? error.name : typeof error,
  });
  return errorResponse("internal_error");
}
