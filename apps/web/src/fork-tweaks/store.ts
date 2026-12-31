import { useSyncExternalStore } from "react";

import { findForkTweak, FORK_TWEAKS, type ForkTweakDefinition, type ForkTweakId } from "./registry";

export const FORK_TWEAKS_STORAGE_KEY = "t3code.fork.tweaks.v1";

export type ForkTweakOverrides = Readonly<Record<string, boolean>>;

const EMPTY_OVERRIDES: ForkTweakOverrides = Object.freeze({});

const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedOverrides: ForkTweakOverrides = EMPTY_OVERRIDES;
// Only overlay edits that could not be persisted. Other tabs still own unrelated keys.
const pending = new Map<string, boolean | undefined>();
let readable = false;
let storageListenerAttached = false;

function getStorage(): Storage | null {
  try {
    if (typeof window === "undefined" || !("localStorage" in window)) {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

function parseOverrides(raw: string | null): ForkTweakOverrides {
  if (!raw) return EMPTY_OVERRIDES;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return EMPTY_OVERRIDES;
    }
    const result: Record<string, boolean> = {};
    let hasEntries = false;
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "boolean") {
        result[key] = value;
        hasEntries = true;
      }
    }
    return hasEntries ? Object.freeze(result) : EMPTY_OVERRIDES;
  } catch {
    return EMPTY_OVERRIDES;
  }
}

function readOverridesSnapshot(): ForkTweakOverrides {
  readable = false;
  const storage = getStorage();
  if (!storage) return cachedOverrides;
  let raw: string | null = null;
  try {
    raw = storage.getItem(FORK_TWEAKS_STORAGE_KEY);
  } catch {
    return cachedOverrides;
  }
  readable = true;
  if (raw === cachedRaw) {
    return cachedOverrides;
  }
  cachedRaw = raw;
  const merged = { ...parseOverrides(raw) };
  for (const [key, value] of pending) {
    if (value === undefined) delete merged[key];
    else merged[key] = value;
  }
  cachedOverrides = Object.freeze(merged);
  return cachedOverrides;
}

function writeOverrides(next: ForkTweakOverrides, id?: ForkTweakId): void {
  if (id === undefined) {
    for (const key of Object.keys(cachedOverrides)) pending.set(key, undefined);
  } else {
    pending.set(id, next[id]);
  }
  const keys = Object.keys(next);
  const frozen = keys.length === 0 ? EMPTY_OVERRIDES : Object.freeze({ ...next });
  const serialized = keys.length === 0 ? null : JSON.stringify(frozen);

  cachedRaw = undefined;
  cachedOverrides = frozen;

  const storage = getStorage();
  if (storage && readable) {
    try {
      if (serialized === null) {
        storage.removeItem(FORK_TWEAKS_STORAGE_KEY);
      } else {
        storage.setItem(FORK_TWEAKS_STORAGE_KEY, serialized);
      }
      cachedRaw = serialized;
      pending.clear();
    } catch {
      // Ignore storage quota / privacy mode failures; in-memory state stays updated.
    }
  }

  for (const listener of listeners) {
    listener();
  }
}

function handleWindowStorage(event: StorageEvent): void {
  if (event.key !== null && event.key !== FORK_TWEAKS_STORAGE_KEY) {
    return;
  }
  cachedRaw = undefined;
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!storageListenerAttached && typeof window !== "undefined") {
    window.addEventListener("storage", handleWindowStorage);
    storageListenerAttached = true;
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && storageListenerAttached && typeof window !== "undefined") {
      window.removeEventListener("storage", handleWindowStorage);
      storageListenerAttached = false;
    }
  };
}

export function getForkTweakOverrides(): ForkTweakOverrides {
  return readOverridesSnapshot();
}

export function isForkTweakEnabled(
  id: ForkTweakId,
  tweaks: readonly ForkTweakDefinition[] = FORK_TWEAKS,
): boolean {
  const overrides = readOverridesSnapshot();
  const override = overrides[id];
  if (typeof override === "boolean") {
    return override;
  }
  return findForkTweak(id, tweaks)?.defaultEnabled ?? false;
}

export function setForkTweakEnabled(
  id: ForkTweakId,
  enabled: boolean,
  tweaks: readonly ForkTweakDefinition[] = FORK_TWEAKS,
): void {
  const current = readOverridesSnapshot();
  const definition = findForkTweak(id, tweaks);
  const next: Record<string, boolean> = { ...current };

  // Keep storage minimal: remove the override if it matches the tweak's default.
  if (definition && definition.defaultEnabled === enabled) {
    delete next[id];
  } else {
    next[id] = enabled;
  }
  writeOverrides(next, id);
}

export function resetForkTweak(id: ForkTweakId): void {
  const current = readOverridesSnapshot();
  if (!(id in current)) return;
  const next: Record<string, boolean> = { ...current };
  delete next[id];
  writeOverrides(next, id);
}

export function resetAllForkTweaks(): void {
  if (Object.keys(readOverridesSnapshot()).length === 0) return;
  writeOverrides(EMPTY_OVERRIDES);
}

/** @internal Exposed for deterministic unit test cleanup. */
export function resetForkTweaksStoreCacheForTests(): void {
  cachedRaw = undefined;
  cachedOverrides = EMPTY_OVERRIDES;
  pending.clear();
  readable = false;
}

export function useForkTweak(
  id: ForkTweakId,
  tweaks: readonly ForkTweakDefinition[] = FORK_TWEAKS,
): boolean {
  const overrides = useSyncExternalStore(subscribe, readOverridesSnapshot, () => EMPTY_OVERRIDES);
  const override = overrides[id];
  if (typeof override === "boolean") {
    return override;
  }
  return findForkTweak(id, tweaks)?.defaultEnabled ?? false;
}

export function useForkTweaks(): {
  readonly tweaks: readonly ForkTweakDefinition[];
  readonly overrides: ForkTweakOverrides;
  readonly isEnabled: (id: ForkTweakId) => boolean;
  readonly setEnabled: (id: ForkTweakId, enabled: boolean) => void;
  readonly resetTweak: (id: ForkTweakId) => void;
  readonly resetAll: () => void;
} {
  const overrides = useSyncExternalStore(subscribe, readOverridesSnapshot, () => EMPTY_OVERRIDES);
  return {
    tweaks: FORK_TWEAKS,
    overrides,
    isEnabled: (id) => {
      const override = overrides[id];
      if (typeof override === "boolean") return override;
      return findForkTweak(id)?.defaultEnabled ?? false;
    },
    setEnabled: (id, enabled) => setForkTweakEnabled(id, enabled),
    resetTweak: (id) => resetForkTweak(id),
    resetAll: resetAllForkTweaks,
  };
}
