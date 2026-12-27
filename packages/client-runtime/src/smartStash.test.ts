import { describe, expect, it } from "vite-plus/test";
import {
  MAX_SAVED_REUSABLE_PROMPTS,
  canSaveReusablePrompt,
  decodeSavedReusablePrompts,
  rankReusablePrompts,
  recordReusablePromptUse,
  removeReusablePrompt,
  saveReusablePrompt,
} from "./smartStash.ts";

const FAKE_TOKEN = `ghp_${"aB3dEF5gH7jK9mN1pQ2rS4tU6vW8xY0zA".repeat(2).slice(0, 36)}`;

describe("rankReusablePrompts", () => {
  it("ranks reuse counts while excluding non-text entries and recognized keys", () => {
    const entries = [
      { prompt: "Recent", useCount: 0 },
      { prompt: "Frequent", useCount: 3 },
      { prompt: "Attachment", attachments: [{}], useCount: 9 },
      { prompt: FAKE_TOKEN, useCount: 9 },
      { prompt: "Context", records: [{}], useCount: 9 },
    ];
    expect(rankReusablePrompts(entries).map((entry) => entry.prompt)).toEqual([
      "Frequent",
      "Recent",
    ]);
  });
});

describe("saved reusable prompt shelf helpers", () => {
  it("saves, increments reuse count, and removes plain-text prompts without duplicates", () => {
    const first = saveReusablePrompt([], "  Review the diff  ", "p1");
    expect(first).toEqual([{ id: "p1", prompt: "Review the diff", useCount: 0 }]);
    expect(canSaveReusablePrompt(first, "Review the diff")).toBe(false);
    expect(canSaveReusablePrompt(first, "With attachment", true)).toBe(false);
    expect(canSaveReusablePrompt(first, FAKE_TOKEN)).toBe(false);

    const second = saveReusablePrompt(first, "Run focused tests", "p2");
    const reused = recordReusablePromptUse(recordReusablePromptUse(second, "p1"), "p1");
    expect(rankReusablePrompts(reused).map((entry) => entry.id)).toEqual(["p1", "p2"]);

    const remaining = removeReusablePrompt(reused, "p1");
    expect(remaining.map((entry) => entry.id)).toEqual(["p2"]);
  });

  it("decodes valid saved entries while filtering invalid items, duplicates, and secrets", () => {
    const decoded = decodeSavedReusablePrompts([
      { id: "a", prompt: "  Summarize changes  ", useCount: 2.8 },
      { id: "b", prompt: "Summarize changes", useCount: 9 },
      { id: "c", prompt: FAKE_TOKEN, useCount: 5 },
      { id: "", prompt: "Empty id", useCount: 1 },
      { id: "d", prompt: "Negative count", useCount: -3 },
    ]);
    expect(decoded).toEqual([
      { id: "a", prompt: "Summarize changes", useCount: 2 },
      { id: "d", prompt: "Negative count", useCount: 0 },
    ]);
  });

  it("caps saved prompts and preserves heavily reused prompts when evicting", () => {
    let entries = saveReusablePrompt([], "Pinned favorite", "fav");
    entries = recordReusablePromptUse(recordReusablePromptUse(entries, "fav"), "fav");
    for (let i = 0; i < MAX_SAVED_REUSABLE_PROMPTS + 2; i += 1) {
      entries = saveReusablePrompt(entries, `Prompt ${i}`, `id-${i}`);
    }
    expect(entries).toHaveLength(MAX_SAVED_REUSABLE_PROMPTS);
    expect(entries.some((entry) => entry.id === "fav")).toBe(true);
  });
});
