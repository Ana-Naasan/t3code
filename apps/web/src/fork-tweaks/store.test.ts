import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { FORK_TWEAKS, type ForkTweakDefinition } from "./registry";
import {
  FORK_TWEAKS_STORAGE_KEY,
  getForkTweakOverrides,
  isForkTweakEnabled,
  resetAllForkTweaks,
  resetForkTweak,
  resetForkTweaksStoreCacheForTests,
  setForkTweakEnabled,
} from "./store";

class MemoryStorage implements Storage {
  private readonly data = new Map<string, string>();
  get length(): number {
    return this.data.size;
  }
  clear(): void {
    this.data.clear();
  }
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.data.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

const SAMPLE_TWEAKS: readonly ForkTweakDefinition[] = [
  {
    id: "side-browser-ux",
    name: "Side browser UX",
    description: "Improves side browser layout.",
    author: "MohammadESteitieh",
    category: "browser",
    defaultEnabled: true,
    specPath: "fork/tweaks/side-browser-ux.md",
    touchpoints: ["apps/web/src/components/preview/"],
  },
  {
    id: "quiet-badge",
    name: "Quiet badge",
    description: "Shows quiet hours badge.",
    author: "HamzaAlsarakbi",
    category: "ui",
    defaultEnabled: false,
    specPath: "fork/tweaks/quiet-badge.md",
    touchpoints: ["apps/web/src/components/Sidebar.tsx"],
  },
];

describe("fork-tweaks store", () => {
  const originalWindow = globalThis.window;
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      writable: true,
      value: {
        localStorage: storage,
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });
    resetForkTweaksStoreCacheForTests();
  });

  afterEach(() => {
    resetForkTweaksStoreCacheForTests();
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      writable: true,
      value: originalWindow,
    });
  });

  it("falls back to each tweak's defaultEnabled when no override is stored", () => {
    expect(isForkTweakEnabled("side-browser-ux", SAMPLE_TWEAKS)).toBe(true);
    expect(isForkTweakEnabled("quiet-badge", SAMPLE_TWEAKS)).toBe(false);
    expect(isForkTweakEnabled("unknown-tweak", SAMPLE_TWEAKS)).toBe(false);
  });

  it("persists explicit overrides and removes them when toggled back to default", () => {
    setForkTweakEnabled("side-browser-ux", false, SAMPLE_TWEAKS);
    setForkTweakEnabled("quiet-badge", true, SAMPLE_TWEAKS);

    expect(isForkTweakEnabled("side-browser-ux", SAMPLE_TWEAKS)).toBe(false);
    expect(isForkTweakEnabled("quiet-badge", SAMPLE_TWEAKS)).toBe(true);
    expect(getForkTweakOverrides()).toEqual({
      "side-browser-ux": false,
      "quiet-badge": true,
    });

    // Simulate reload by clearing in-memory cache while preserving storage.
    resetForkTweaksStoreCacheForTests();
    expect(isForkTweakEnabled("side-browser-ux", SAMPLE_TWEAKS)).toBe(false);
    expect(isForkTweakEnabled("quiet-badge", SAMPLE_TWEAKS)).toBe(true);

    // Setting back to default clears the stored override.
    setForkTweakEnabled("side-browser-ux", true, SAMPLE_TWEAKS);
    expect(getForkTweakOverrides()).toEqual({ "quiet-badge": true });
  });

  it("resets single tweaks and all tweaks cleanly", () => {
    setForkTweakEnabled("side-browser-ux", false, SAMPLE_TWEAKS);
    setForkTweakEnabled("quiet-badge", true, SAMPLE_TWEAKS);

    resetForkTweak("quiet-badge");
    expect(getForkTweakOverrides()).toEqual({ "side-browser-ux": false });

    resetAllForkTweaks();
    expect(getForkTweakOverrides()).toEqual({});
    expect(storage.getItem(FORK_TWEAKS_STORAGE_KEY)).toBeNull();
  });

  it("keeps a rejected Pip toggle local and merges peer edits on recovery", () => {
    const save = storage.setItem.bind(storage);
    storage.setItem = () => {
      throw new Error("quota");
    };
    setForkTweakEnabled("pip", false);
    expect(isForkTweakEnabled("pip")).toBe(false);
    storage.setItem = save;
    save(FORK_TWEAKS_STORAGE_KEY, JSON.stringify({ peer: true }));
    setForkTweakEnabled("quiet-badge", true, SAMPLE_TWEAKS);
    resetForkTweaksStoreCacheForTests();
    expect(getForkTweakOverrides()).toEqual({ peer: true, pip: false, "quiet-badge": true });
  });

  it("keeps the default visible when removing the final override fails", () => {
    setForkTweakEnabled("pip", false);
    storage.removeItem = () => {
      throw new Error("blocked");
    };
    resetForkTweak("pip");
    expect(isForkTweakEnabled("pip")).toBe(true);
  });

  it("recovers gracefully from corrupt localStorage JSON", () => {
    storage.setItem(FORK_TWEAKS_STORAGE_KEY, "{not-valid-json");
    resetForkTweaksStoreCacheForTests();
    expect(getForkTweakOverrides()).toEqual({});
    expect(isForkTweakEnabled("side-browser-ux", SAMPLE_TWEAKS)).toBe(true);
  });

  it("keeps registered FORK_TWEAKS IDs unique and spec paths under fork/tweaks/", () => {
    const ids = new Set<string>();
    for (const tweak of FORK_TWEAKS) {
      expect(ids.has(tweak.id)).toBe(false);
      ids.add(tweak.id);
      expect(tweak.specPath.startsWith("fork/tweaks/")).toBe(true);
      expect(tweak.touchpoints.length).toBeGreaterThan(0);
    }
  });
});
