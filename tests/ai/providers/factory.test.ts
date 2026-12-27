// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { MeetingAiError } from "@/lib/ai/errors";
import { createProvider } from "@/lib/ai/providers/factory";
import { AnthropicProvider } from "@/lib/ai/providers/anthropic";
import { DeepSeekProvider } from "@/lib/ai/providers/deepseek";
import { GoogleProvider } from "@/lib/ai/providers/google";
import { OpenAIProvider } from "@/lib/ai/providers/openai";
import { HOSTS, PROVIDERS, config, fakeFetch, json, successBody, withTasks } from "../helpers";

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

  it("переданный fetch используется адаптером, и каждый адаптер обращается только к своему API", async () => {
    for (const name of PROVIDERS) {
      const { fetch, calls } = fakeFetch(() => json(successBody(name, withTasks)));
      await createProvider(config(name), { fetch }).generate(request);
      expect(calls.map((call) => call.host)).toEqual([HOSTS[name]]);
    }
  });

  it("неизвестный провайдер → not_configured", () => {
    expect(() => createProvider({ ...config("openai"), provider: "other" as never })).toThrow(MeetingAiError);
  });
});
