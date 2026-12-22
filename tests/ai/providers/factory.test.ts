// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { MeetingAiError } from "@/lib/ai/errors";
import { createProvider } from "@/lib/ai/providers/factory";
import { AnthropicProvider } from "@/lib/ai/providers/anthropic";
import { DeepSeekProvider } from "@/lib/ai/providers/deepseek";
import { GoogleProvider } from "@/lib/ai/providers/google";
import { OpenAIProvider } from "@/lib/ai/providers/openai";
import { PROVIDERS, config, chatCompletionBody, anthropicMessageBody, responsesApiBody, withTasks } from "../helpers";

const request = { system: "s", user: "u", signal: new AbortController().signal, timeoutMs: 1_000 };

describe("createProvider", () => {
  it.each([
    ["openai", OpenAIProvider],
    ["google", GoogleProvider],
    ["deepseek", DeepSeekProvider],
    ["anthropic", AnthropicProvider],
  ] as const)("%s → соответствующий адаптер", (name, Ctor) => {
    const provider = createProvider(config(name));
    expect(provider).toBeInstanceOf(Ctor);
    expect(provider.name).toBe(name);
  });

  it.each(PROVIDERS)("для %s не требуются ключи других провайдеров (создание не читает окружение)", (name) => {
    for (const variable of ["OPENAI_API_KEY", "GOOGLE_API_KEY", "DEEPSEEK_API_KEY", "ANTHROPIC_API_KEY"]) {
      vi.stubEnv(variable, "");
    }
    expect(() => createProvider(config(name))).not.toThrow();
  });

  it("подменённые клиенты используются именно тем адаптером, для которого предназначены", async () => {
    const responses = { create: vi.fn(async () => responsesApiBody(withTasks)) };
    const chat = { completions: { create: vi.fn(async () => chatCompletionBody(withTasks)) } };
    const messages = { create: vi.fn(async () => anthropicMessageBody(withTasks)) };
    const deps = {
      client: { responses, chat } as never,
      anthropicClient: { messages } as never,
    };
    for (const name of PROVIDERS) await createProvider(config(name), deps).generate(request);
    expect(responses.create).toHaveBeenCalledTimes(1);
    expect(chat.completions.create).toHaveBeenCalledTimes(2); // google и deepseek
    expect(messages.create).toHaveBeenCalledTimes(1);
  });

  it("неизвестный провайдер → not_configured", () => {
    expect(() => createProvider({ ...config("openai"), provider: "other" as never })).toThrow(MeetingAiError);
  });
});
