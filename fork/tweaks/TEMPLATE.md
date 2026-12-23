# Tweak: <Human-Readable Name>

- **ID:** `<kebab-case-id>`
- **Author:** `@<github-handle>`
- **Default:** `true` | `false`
- **Category:** `ui` | `browser` | `editor` | `workflow` | `other`
- **Touchpoints:**
  - `apps/web/src/...`

## Why

Describe the upstream T3 Code kink or paper-cut this tweak addresses.

## Behavior When Enabled

Describe the exact UX / behavior we want when the toggle is ON.

## Behavior When Disabled

Must match upstream `pingdotgg/t3code` 1:1. Note any invariants to check.

## Upstream Consolidation Rules

Guidance for the consolidation agent when upstream changes any of the touchpoints above:

- **Preserve:** What core user intent must survive an upstream refactor?
- **Adapt:** If upstream redesigns this component, how should this tweak adapt?
- **Retire if:** Under what upstream change does this tweak become obsolete and safe to delete?
