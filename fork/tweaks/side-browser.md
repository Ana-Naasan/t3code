# Dock browser previews

- ID `side-browser`
- Author @MohammadESteitieh
- Default on
- Category browser

## Why

A tiny hover target hides browser controls. Closing the panel can bring the popup back.

## Enabled

Dock revealed browser tabs in the thread panel. Respect hidden tabs and the auto-show preference. Manual floats and side chats retain visible controls. Device previews are unchanged.

## Disabled

Restore the floating reveal, hover controls and float-on-close behavior.

## Upstream consolidation

Keep the existing panel and tab ownership rules. Retire if upstream provides equivalent docking and controls.

## Touchpoints

- `apps/web/src/components/preview/agentOpenedPreviews.ts`
- `apps/web/src/components/preview/ThreadPreviewMiniPlayer.tsx`
- `apps/web/src/components/preview/agentOpenedPreviews.test.ts`
