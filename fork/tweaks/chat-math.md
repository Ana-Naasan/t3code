# Chat equations

- ID `chat-math`
- Author @MohammadESteitieh
- Default on
- Category ui

## Why

Sent prompts and unwrapped equation environments show raw LaTeX even with Render math on.

## Enabled

Use the existing math renderer for both sides of chat. Recognize complete equation, align and gather paragraphs. Preserve code, source locations and composer text.

## Disabled

Keep sent prompts as source and use the upstream delimiters for replies.

## Upstream consolidation

Honor Render math and keep sanitization. Retire when both sides of chat render these cases upstream.

## Touchpoints

- `apps/web/src/components/ChatMarkdown.tsx`
- `apps/web/src/markdown/wordsHast.ts`
- `apps/web/src/markdown/wordsHast.test.ts`
