# Browser activity titles

- ID `browser-completion`
- Author @MohammadESteitieh
- Default on
- Category ui

## Why

Browser tools leave a raw completion directive in assistant messages.

## Enabled

Show only the plain title of a standalone browser completion with a monitor icon. Keep it readable when copied. Leave examples in prose and code alone.

## Disabled

Keep upstream Markdown presentation and copying.

## Upstream consolidation

Use a native activity item if upstream adds one. Retire when titles render and copy correctly.

## Touchpoints

- `apps/web/src/components/chat/TimelineAssistantRows.tsx`
- `apps/web/src/markdown/markdownText.ts`
- `apps/web/src/components/chat/timelineMinimapItems.test.ts`
