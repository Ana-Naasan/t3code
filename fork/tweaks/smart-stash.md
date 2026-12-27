# Tweak: Smart stash

- **ID:** `smart-stash`
- **Author:** `@MohammadESteitieh`
- **Default:** `true`
- **Category:** `workflow`
- **Touchpoints:** `apps/web/src/components/chat/ChatComposer.tsx`, `apps/web/src/promptStashStore.ts`, `apps/mobile/src/persistence/mobile-preferences.ts`, `apps/mobile/src/features/settings/SettingsKeyboardRouteScreen.tsx`, `apps/mobile/src/features/threads/ThreadComposer.tsx`, `apps/mobile-nitro/src/state/preferences.logic.ts`, `apps/mobile-nitro/src/features/settings/PreferencePages.tsx`, `apps/mobile-nitro/src/features/thread/Composer.tsx`, `packages/client-runtime/src/smartStash.ts`

## Why

Frequently reused prompts need a quicker path than restoring and restashing them across desktop, web, and mobile clients.

## Behavior When Enabled

- **Desktop / Web:** The composer offers up to four plain-text stash entries, ranked by reuse count. Selecting one copies its text into an empty draft without removing the stash entry. Entries with attachments, context, or secrets stay in the normal stash. Existing thread suggestions remain available through the existing suggestion feature.
- **Mobile (`apps/mobile` and `apps/mobile-nitro`):** A compact horizontal shelf above the composer shows up to four locally saved plain-text prompts ranked by reuse count (up to 12 stored locally in device preferences). Tapping a chip inserts it into an empty draft and increments its reuse count without deleting it; long-pressing removes it. When the draft contains eligible plain text (no secrets, attachments, or special modes), a compact **Save prompt** chip saves it to the local shelf.

## Behavior When Disabled

- **Desktop / Web:** Toggling **Smart stash** off in **Settings → Fork Tweaks** hides the shortcut row; existing stash and prompt suggestions retain their upstream behavior.
- **Mobile (`apps/mobile` and `apps/mobile-nitro`):** Toggling **Smart stash → Saved prompts** off in **Settings → Keyboard** hides the shelf without deleting saved prompts.

## Upstream Consolidation Rules

- **Preserve:** Reuse saved prompts without consuming them, overwriting a non-empty draft, or storing secrets.
- **Adapt:** Place shortcuts beside or above the composer if its layout changes on web or mobile.
- **Retire if:** Upstream provides equivalent reusable saved prompts across web and mobile.
