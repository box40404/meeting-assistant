// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MeetingAiError } from "@/lib/ai/errors";
import { MAX_TIMEOUT_MS, readAiConfig } from "@/lib/ai/config";

const env = (extra: Record<string, string> = {}) =>
  ({ OPENAI_API_KEY: "k", OPENAI_MODEL: "m", ...extra }) as unknown as NodeJS.ProcessEnv;

describe("readAiConfig: таймаут", () => {
  it("по умолчанию 90 секунд", () => {
    expect(readAiConfig(env()).timeoutMs).toBe(90_000);
  });

  it("принимает разумное значение", () => {
    expect(readAiConfig(env({ OPENAI_TIMEOUT_MS: "30000" })).timeoutMs).toBe(30_000);
  });

  it("ограничивает сверху, чтобы не превысить maxDuration маршрута и клиентский таймаут", () => {
    expect(readAiConfig(env({ OPENAI_TIMEOUT_MS: "999999999" })).timeoutMs).toBe(MAX_TIMEOUT_MS);
    expect(MAX_TIMEOUT_MS).toBeLessThan(120_000);
  });

  it.each(["abc", "", "-5", "500", "NaN"])("значение %j заменяется на значение по умолчанию", (value) => {
    expect(readAiConfig(env({ OPENAI_TIMEOUT_MS: value })).timeoutMs).toBe(90_000);
  });
});

describe("readAiConfig: приоритет AI_TIMEOUT_MS", () => {
  it("AI_TIMEOUT_MS — основной параметр", () => {
    expect(readAiConfig(env({ AI_TIMEOUT_MS: "45000" })).timeoutMs).toBe(45_000);
  });

  it("AI_TIMEOUT_MS важнее прежнего OPENAI_TIMEOUT_MS", () => {
    expect(readAiConfig(env({ AI_TIMEOUT_MS: "20000", OPENAI_TIMEOUT_MS: "60000" })).timeoutMs).toBe(20_000);
  });

  it("если AI_TIMEOUT_MS не задан, действует прежний OPENAI_TIMEOUT_MS", () => {
    expect(readAiConfig(env({ OPENAI_TIMEOUT_MS: "60000" })).timeoutMs).toBe(60_000);
  });

  it("AI_TIMEOUT_MS ограничивается сверху так же, как раньше", () => {
    expect(readAiConfig(env({ AI_TIMEOUT_MS: "999999999" })).timeoutMs).toBe(MAX_TIMEOUT_MS);
  });

  it.each(["abc", "-5", "500", "NaN"])("некорректный AI_TIMEOUT_MS %j → значение по умолчанию", (value) => {
    expect(readAiConfig(env({ AI_TIMEOUT_MS: value })).timeoutMs).toBe(90_000);
  });
});

const full = (extra: Record<string, string> = {}) =>
  ({
    OPENAI_API_KEY: "k-openai",
    OPENAI_MODEL: "m-openai",
    GOOGLE_API_KEY: "k-google",
    GOOGLE_MODEL: "m-google",
    DEEPSEEK_API_KEY: "k-deepseek",
    DEEPSEEK_MODEL: "m-deepseek",
    ANTHROPIC_API_KEY: "k-anthropic",
    ANTHROPIC_MODEL: "m-anthropic",
    ...extra,
  }) as unknown as NodeJS.ProcessEnv;

const onlyActive = (provider: string, key: string, model: string, extra: Record<string, string> = {}) =>
  ({
    AI_PROVIDER: provider,
    [`${provider.toUpperCase()}_API_KEY`]: key,
    [`${provider.toUpperCase()}_MODEL`]: model,
    ...extra,
  }) as unknown as NodeJS.ProcessEnv;

describe("readAiConfig: выбор провайдера", () => {
  it.each(["openai", "google", "deepseek", "anthropic"] as const)(
    "AI_PROVIDER=%s берёт ключ и модель ТОЛЬКО этого провайдера",
    (provider) => {
      expect(readAiConfig(full({ AI_PROVIDER: provider }))).toEqual({
        provider,
        apiKey: `k-${provider}`,
        model: `m-${provider}`,
        timeoutMs: 90_000,
      });
    },
  );

  it("без AI_PROVIDER работает как раньше — через OpenAI (обратная совместимость)", () => {
    expect(readAiConfig(env()).provider).toBe("openai");
    expect(readAiConfig(env({ AI_PROVIDER: "  " })).provider).toBe("openai");
  });

  it("значение нечувствительно к регистру и пробелам", () => {
    expect(readAiConfig(full({ AI_PROVIDER: "  Anthropic " })).provider).toBe("anthropic");
  });

  it("модель каждого провайдера настраивается независимо", () => {
    const a = readAiConfig(full({ AI_PROVIDER: "google", GOOGLE_MODEL: "gemini-x" }));
    const b = readAiConfig(full({ AI_PROVIDER: "anthropic", GOOGLE_MODEL: "gemini-x" }));
    expect(a.model).toBe("gemini-x");
    expect(b.model).toBe("m-anthropic");
  });

  it.each([
    ["openai", "sk-1", "gpt-1"],
    ["google", "g-1", "gemini-1"],
    ["deepseek", "d-1", "deepseek-1"],
    ["anthropic", "a-1", "claude-1"],
  ])("для %s не нужны ключи и модели остальных провайдеров", (provider, key, model) => {
    expect(readAiConfig(onlyActive(provider, key, model))).toMatchObject({ provider, apiKey: key, model });
  });
});

describe("readAiConfig: ошибки конфигурации", () => {
  const kindOf = (fn: () => unknown) => {
    try {
      fn();
    } catch (error) {
      return error as MeetingAiError;
    }
    throw new Error("Ожидалась ошибка конфигурации");
  };

  it.each([
    ["openai", "OPENAI_API_KEY"],
    ["google", "GOOGLE_API_KEY"],
    ["deepseek", "DEEPSEEK_API_KEY"],
    ["anthropic", "ANTHROPIC_API_KEY"],
  ])("нет ключа активного провайдера %s → not_configured с именем переменной %s в пояснении", (provider, variable) => {
    const error = kindOf(() => readAiConfig(full({ AI_PROVIDER: provider, [variable]: "" })));
    expect(error).toBeInstanceOf(MeetingAiError);
    expect(error.kind).toBe("not_configured");
    expect(error.provider).toBe(provider);
    expect(error.detail).toContain(variable);
  });

  it("ключ другого провайдера не подходит: у активного ключа нет — ошибка, даже если есть чужие", () => {
    const error = kindOf(() => readAiConfig(full({ AI_PROVIDER: "google", GOOGLE_API_KEY: "" })));
    expect(error.kind).toBe("not_configured");
  });

  it("нет модели активного провайдера → not_configured", () => {
    const error = kindOf(() => readAiConfig(full({ AI_PROVIDER: "deepseek", DEEPSEEK_MODEL: " " })));
    expect(error.kind).toBe("not_configured");
    expect(error.detail).toContain("DEEPSEEK_MODEL");
  });

  it("неизвестное значение AI_PROVIDER → not_configured со списком допустимых", () => {
    const error = kindOf(() => readAiConfig(full({ AI_PROVIDER: "gemini" })));
    expect(error.kind).toBe("not_configured");
    // Значение не печатается в лог вообще: по ошибке туда могли вставить секрет.
    expect(error.detail).not.toContain("gemini");
    expect(error.detail).toContain("openai, google, deepseek, anthropic");
  });

  it("значение, похожее на ключ, не попадает в пояснение (его увидят в логах)", () => {
    const secretLike = "sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";
    const error = kindOf(() => readAiConfig(full({ AI_PROVIDER: secretLike })));
    expect(error.kind).toBe("not_configured");
    expect(`${error.message} ${error.detail}`).not.toContain(secretLike);
  });
});
