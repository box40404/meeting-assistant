// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/meetings/summarize/route";
import { MeetingAiError } from "@/lib/ai/errors";
import { createProvider } from "@/lib/ai/providers/factory";
import type { ProviderRequest } from "@/lib/ai/providers/types";
import { resetModelCallLimit } from "@/lib/ai/rate-limit";
import { summarizeMeeting } from "@/lib/ai/summarize-meeting";
import { stubAllProviderEnv, withTasks } from "./helpers";

// Адаптер, который ничего не знает о лимите: так выглядел бы новый провайдер, автор которого о нём забыл.
vi.mock("@/lib/ai/providers/factory", () => ({ createProvider: vi.fn() }));

const generate = vi.fn<(request: ProviderRequest) => Promise<string>>();

beforeEach(() => {
  stubAllProviderEnv("openai");
  resetModelCallLimit();
  generate.mockReset();
  generate.mockResolvedValue(JSON.stringify(withTasks));
  vi.mocked(createProvider).mockReturnValue({ name: "openai", generate });
});

describe("лимит не зависит от адаптера", () => {
  it("отказ лимита отменяет попытку до вызова адаптера", async () => {
    const onModelCall = () => {
      throw new MeetingAiError("rate_limited", { local: true });
    };
    await expect(summarizeMeeting("…", { onModelCall })).rejects.toMatchObject({ kind: "rate_limited", local: true });
    expect(generate).not.toHaveBeenCalled();
  });

  it("каждая попытка учитывается, включая повтор", async () => {
    generate.mockRejectedValueOnce(new MeetingAiError("upstream_unavailable"));
    const onModelCall = vi.fn();
    await summarizeMeeting("…", { onModelCall, retry: { sleep: async () => {} } });
    expect(onModelCall).toHaveBeenCalledTimes(2);
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("через публичный API шестой запрос за минуту не доходит до такого адаптера", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const post = () =>
      POST(
        new Request("http://localhost/api/meetings/summarize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ transcript: "Анна: ок." }),
        }),
      );
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) statuses.push((await post()).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    expect(generate).toHaveBeenCalledTimes(5);
  });
});
