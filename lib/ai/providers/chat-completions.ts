import "server-only";
import type OpenAI from "openai";
import type { ChatCompletion } from "openai/resources/chat/completions";
import { MeetingAiError } from "@/lib/ai/errors";
import {
  MAX_OUTPUT_TOKENS,
  type AiProviderName,
  type ProviderRequest,
} from "@/lib/ai/providers/types";

export type ChatClient = Pick<OpenAI, "chat">;
type ResponseFormat = NonNullable<
  Parameters<ChatClient["chat"]["completions"]["create"]>[0]["response_format"]
>;

/** Общая часть адаптеров Chat Completions (Gemini, DeepSeek): запрос и проверка ответа; адрес и `response_format` задаёт адаптер. */
export async function createChatCompletionText(
  client: ChatClient,
  provider: AiProviderName,
  params: { model: string; responseFormat: ResponseFormat },
  { system, user, signal, timeoutMs }: ProviderRequest,
): Promise<string> {
  const completion = await client.chat.completions.create(
    {
      model: params.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      response_format: params.responseFormat,
      max_tokens: MAX_OUTPUT_TOKENS,
    },
    { signal, timeout: timeoutMs, maxRetries: 0 },
  );
  return extractChatCompletionText(completion, provider);
}

/**
 * Достаёт текст из ответа Chat Completions и проверяет причину остановки.
 * Известные «плохие» причины — ошибки; неизвестные не блокируют ответ,
 * потому что итоговую проверку всё равно выполняет Zod-схема.
 */
export function extractChatCompletionText(completion: ChatCompletion, provider: AiProviderName): string {
  const choice = completion.choices?.[0];
  if (!choice) {
    throw new MeetingAiError("invalid_output", { provider, detail: "в ответе нет choices" });
  }

  const message = choice.message;
  if (typeof message?.refusal === "string" && message.refusal.trim() !== "") {
    throw new MeetingAiError("refused", { provider });
  }

  switch (choice.finish_reason) {
    case "length":
      // Упёрлись в лимит токенов: JSON обрезан, разбирать его нельзя.
      throw new MeetingAiError("incomplete", { provider });
    case "content_filter":
      throw new MeetingAiError("refused", { provider });
    case "tool_calls":
    case "function_call":
      // Инструменты модели не передаются, поэтому такой ответ — сбой, а не результат.
      throw new MeetingAiError("invalid_output", { provider, detail: `finish_reason=${choice.finish_reason}` });
    default:
      break;
  }

  const content = message?.content;
  // DeepSeek в JSON-режиме может вернуть одни пробелы при finish_reason=stop.
  if (typeof content !== "string" || content.trim().length === 0) {
    throw new MeetingAiError("invalid_output", { provider, detail: "пустой ответ модели" });
  }
  return content;
}
