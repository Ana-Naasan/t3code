# Approved browser logins with KeePassXC

Use a dedicated, low-privilege account when a trusted T3 agent needs to sign in to a website repeatedly. The agent can reuse a signed-in server browser profile. When the site asks for a password, rotating TOTP code, emailed one-time code, or software passkey, the agent can complete one approved step at a time through `preview_login`.

**Trust boundary.** Only enable this on a server where you trust the people, projects and full-access agents. Any process running as the server user may be able to read both the database and its key file. Agents with page scripting access can inspect filled values, and the website can read them too. Keeping passwords, TOTP seeds, passkeys and mailbox credentials in the same vault removes their independent protection against vault compromise. Keep personal accounts, personal mailboxes, recovery codes and high-impact credentials out of this vault.

## Set up the server

1. Install KeePassXC and make sure the T3 server can run `keepassxc-cli`. Create a separate key-file-only database. Restrict both files to the server account and store them outside project directories. Give each entry a unique path.
   - Configure TOTP in KeePassXC for accounts that use authenticator codes.
   - For software passkeys (`passkey`), enroll a dedicated P-256 passkey into the KeePassXC entry so KeePassXC stores its standard `KPEX_PASSKEY_*` attributes (`KPEX_PASSKEY_CREDENTIAL_ID`, `KPEX_PASSKEY_PRIVATE_KEY_PEM`, `KPEX_PASSKEY_RELYING_PARTY`, and optionally `KPEX_PASSKEY_USER_HANDLE`, `KPEX_PASSKEY_USERNAME`, `KPEX_PASSKEY_FLAG_BE`, `KPEX_PASSKEY_FLAG_BS`).
   - For email OTPs (`email_otp`), create a **dedicated agent mailbox** (never your personal inbox) with IMAPS access and store its IMAP username and password as a separate KeePassXC entry (for example `Email/AgentInbox`).
2. Find the project ID with `t3_project_list`. Identify the exact HTTPS origin and a unique CSS selector for each input (or passkey sign-in button) on the trusted login page. Check that password/OTP forms submit to the same origin.
3. Save `agent-auth.json` beside the server's `settings.json` (normally in `~/.t3/userdata`). Restrict who can edit it. Replace the sample paths, project ID, origin, selectors and expiry. Set a short expiration in Unix milliseconds. The example is expired by design.

```json
{
  "vault": {
    "databasePath": "/srv/t3/agents.kdbx",
    "keyFilePath": "/srv/keys/agents.keyx"
  },
  "email": {
    "host": "imap.example.org",
    "port": 993,
    "entry": "Email/AgentInbox",
    "mailbox": "INBOX"
  },
  "grants": [
    {
      "projectId": "project:example",
      "account": "staging",
      "origin": "https://login.example.org",
      "entry": "Staging/Deploy",
      "fields": ["username", "password", "totp", "email_otp", "passkey"],
      "selectors": {
        "username": "#email",
        "password": "#password",
        "totp": "#code",
        "email_otp": "#email-code",
        "passkey": "#passkey-signin"
      },
      "emailOtp": {
        "from": "no-reply@example.org",
        "to": "agent+staging@example.org",
        "subjectContains": "verification code",
        "codePrefix": "verification code",
        "codeLength": 6,
        "maxAgeSeconds": 300
      },
      "expiresAt": 1700000000000
    }
  ]
}
```

## How email OTP and software passkeys work

- **`email_otp`**: Connects over verified TLS (IMAPS) using credentials from `email.entry`, opens the mailbox read-only (`EXAMINE` + `BODY.PEEK`), filters recent messages by `INTERNALDATE` (`maxAgeSeconds`, max 600s), exact or `@domain` `from` matcher, optional `to` subaddress and `subjectContains`, extracts the numeric code (optionally anchored by `codePrefix` and `codeLength`), and fills the configured input masked from snapshots.
- **`passkey`**: Reads the entry's `KPEX_PASSKEY_*` attributes, verifies the key is P-256 and that `KPEX_PASSKEY_RELYING_PARTY` matches the grant's HTTPS origin or a valid parent domain, registers an ephemeral CDP virtual WebAuthn authenticator in the server browser tab, clicks the configured top-level `selectors.passkey` control, waits for one assertion, and immediately removes the virtual authenticator and disables WebAuthn in `finally` so private key material never lingers in Chromium. Sites requiring hardware-attested passkeys will still reject software passkeys.

## Use and revoke access

Ask the agent to use the T3 server browser and `preview_login`. A call with only `tabId` lists the account aliases and fields available on that site. Adding `account` and `field` fills one visible top-level input (`username`, `password`, `totp`, `email_otp`) or asserts an approved `passkey`. Password/OTP fills leave form submission to the normal browser flow. A successful call does not establish that the site accepted the login.

The tool requires a live local T3 thread in Full access and default interaction mode with preview access. Linked callers, external MCP clients, desktop-hosted tabs, embedded frames and ambiguous grants cannot use approved logins. Approve push notifications, hardware keys, CAPTCHAs and other interactive challenges yourself.

Remove the grant or delete the file to block future calls. T3 reads the file on each request and re-checks it after vault unlock or IMAPS fetch before filling or asserting. Sign out of the website or revoke its sessions to end existing access. Look for **Agent login** in server logs to check outcomes. Do not register this dedicated vault as a general secret provider if you want to limit how T3 uses it.
