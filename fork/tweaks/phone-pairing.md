# Phone pairing

- ID `phone-pairing`
- Author @MohammadESteitieh
- Default on
- Category workflow

## Why

The packaged desktop origin and loopback addresses cannot connect a phone to the Mac.

## Enabled

Offer the existing restart confirmation before minting a link on a local-only desktop. Preserve code-only pairing, available Tailscale routes and managed restrictions. Filter invalid QR and clipboard URLs.

## Disabled

Use upstream endpoint choices and the standard creation dialog.

## Upstream consolidation

Keep the existing access confirmation. Retire when upstream offers a connection path in the dialog and validates every fallback.

## Touchpoints

- `apps/web/src/components/settings/ConnectionsSettings.tsx`
- `apps/web/src/components/settings/ConnectionsSettings.logic.ts`
- `apps/web/src/components/settings/AuthorizedClientsSettings.tsx`
- `apps/web/src/components/settings/AuthorizedClientsSettings.browser.test.tsx`
- `apps/web/src/i18n/translations/`
