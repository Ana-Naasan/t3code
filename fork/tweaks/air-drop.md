# Tweak: AirDrop into a draft

- **ID:** `air-drop`
- **Author:** `@MohammadESteitieh`
- **Default:** `true`
- **Category:** `workflow`

## Why

Occasional AirDrop intake should not add another permanent composer button or become part of stashing.

## Behavior When Enabled

On macOS desktop, the existing attachment menu offers Receive AirDrop. It arms a Downloads watcher for two minutes. The attachment icon changes while receiving, and the same menu offers Stop. New regular files bearing the sharingd quarantine marker pass through normal composer attachment intake. The prompt is never submitted automatically. Leaving the draft, losing composer eligibility, disabling the tweak, or stopping reception cancels intake. Original files stay in Downloads.

The native boundary caps file size and session count, ignores existing files and symlinks, checks stable metadata before delivery, and revalidates file identity and size while reading through an O_NOFOLLOW file handle. Rendering processes can request only pending IDs, not arbitrary paths. Files travel through the ordinary upload route for remote environments.

## Limits

The sharingd marker and stable-size checks are heuristics, not an Apple-supported completion API. AirDrop to Photos and shared URLs or contacts are not handled. Files without the marker are ignored. On errors the user can attach the original through the normal picker. Intake exists only while the macOS desktop app is open and armed; nothing watches Downloads in the background when disabled or idle.

## Behavior When Disabled

The AirDrop menu entry and receiving icon disappear, any current receiver stops, and ordinary attachment and stash behavior remain unchanged. The desktop bridge is optional so a newer web frontend can still run against an older desktop build.

## Surfaces

macOS desktop owns native Downloads intake. Web, iOS, Android, and mobile-nitro cannot use the Mac's local filesystem watcher. All destination providers and remote environments use existing attachment validation and uploading. This is a local composer action, not a server command or agent capability.

## Upstream Consolidation Rules

- **Preserve:** No idle watcher, no permanent button, no automatic send, no delivery into a different draft.
- **Adapt:** Reuse upstream native file intake or composer staging when available.
- **Retire if:** Upstream offers equivalent macOS AirDrop intake.
