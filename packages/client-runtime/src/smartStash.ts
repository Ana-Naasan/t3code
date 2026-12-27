import { collectComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import * as Schema from "effect/Schema";
import { detectPastedSecrets } from "./secretRequest.ts";

export const MAX_SAVED_REUSABLE_PROMPTS = 12;
export const MAX_VISIBLE_REUSABLE_PROMPTS = 4;

export interface ReusablePrompt {
  readonly prompt: string;
  readonly useCount?: number | undefined;
  readonly secretEnvironmentId?: unknown;
  readonly attachments?: ReadonlyArray<unknown> | undefined;
  readonly files?: ReadonlyArray<unknown> | undefined;
  readonly records?: ReadonlyArray<unknown> | undefined;
  readonly pendingImageCount?: number | undefined;
  readonly droppedImageNames?: ReadonlyArray<unknown> | undefined;
  readonly unreadableImageNames?: ReadonlyArray<unknown> | undefined;
}

export const SavedReusablePrompt = Schema.Struct({
  id: Schema.NonEmptyString,
  prompt: Schema.NonEmptyString,
  useCount: Schema.Number,
});
export type SavedReusablePrompt = typeof SavedReusablePrompt.Type;

const isSavedReusablePrompt = Schema.is(SavedReusablePrompt);

export function isEligibleReusablePrompt(entry: ReusablePrompt): boolean {
  return (
    entry.prompt.trim().length > 0 &&
    !entry.secretEnvironmentId &&
    !entry.attachments?.length &&
    !entry.files?.length &&
    !entry.records?.length &&
    !entry.pendingImageCount &&
    !entry.droppedImageNames?.length &&
    !entry.unreadableImageNames?.length &&
    collectComposerContextReferences(entry.prompt).length === 0 &&
    detectPastedSecrets(entry.prompt) === null
  );
}

export function rankReusablePrompts<T extends ReusablePrompt>(entries: ReadonlyArray<T>): T[] {
  return entries
    .filter(isEligibleReusablePrompt)
    .sort((a, b) => (b.useCount ?? 0) - (a.useCount ?? 0));
}

export function decodeSavedReusablePrompts(raw: unknown): ReadonlyArray<SavedReusablePrompt> {
  if (!Array.isArray(raw)) return [];
  const seenPrompts = new Set<string>();
  const result: SavedReusablePrompt[] = [];
  for (const item of raw) {
    if (!isSavedReusablePrompt(item)) continue;
    const prompt = item.prompt.trim();
    if (!isEligibleReusablePrompt({ prompt })) continue;
    if (seenPrompts.has(prompt)) continue;
    seenPrompts.add(prompt);
    const useCount =
      Number.isFinite(item.useCount) && item.useCount > 0 ? Math.floor(item.useCount) : 0;
    result.push({ id: item.id, prompt, useCount });
    if (result.length >= MAX_SAVED_REUSABLE_PROMPTS) break;
  }
  return result;
}

export function canSaveReusablePrompt(
  entries: ReadonlyArray<SavedReusablePrompt>,
  draftText: string,
  hasAttachmentsOrContext = false,
): boolean {
  if (hasAttachmentsOrContext) return false;
  const trimmed = draftText.trim();
  if (!isEligibleReusablePrompt({ prompt: trimmed })) return false;
  return !entries.some((entry) => entry.prompt.trim() === trimmed);
}

export function saveReusablePrompt(
  entries: ReadonlyArray<SavedReusablePrompt>,
  draftText: string,
  id: string,
): ReadonlyArray<SavedReusablePrompt> {
  if (id.length === 0) return entries;
  const prompt = draftText.trim();
  if (!canSaveReusablePrompt(entries, prompt, false)) return entries;
  const next: SavedReusablePrompt[] = [{ id, prompt, useCount: 0 }, ...entries];
  if (next.length <= MAX_SAVED_REUSABLE_PROMPTS) return next;
  // Drop the lowest-use oldest entry beyond the cap so frequently reused prompts stay pinned.
  let dropIndex = next.length - 1;
  for (let index = next.length - 2; index >= 1; index -= 1) {
    if (next[index]!.useCount < next[dropIndex]!.useCount) {
      dropIndex = index;
    }
  }
  next.splice(dropIndex, 1);
  return next;
}

export function recordReusablePromptUse(
  entries: ReadonlyArray<SavedReusablePrompt>,
  id: string,
): ReadonlyArray<SavedReusablePrompt> {
  let changed = false;
  const next = entries.map((entry) => {
    if (entry.id !== id) return entry;
    changed = true;
    return { ...entry, useCount: entry.useCount + 1 };
  });
  return changed ? next : entries;
}

export function removeReusablePrompt(
  entries: ReadonlyArray<SavedReusablePrompt>,
  id: string,
): ReadonlyArray<SavedReusablePrompt> {
  const next = entries.filter((entry) => entry.id !== id);
  return next.length === entries.length ? entries : next;
}
