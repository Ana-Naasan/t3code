# Approved browser logins with KeePassXC

Use a dedicated, low-privilege account when a trusted T3 agent needs to sign in to a website repeatedly. The agent can reuse a signed-in server browser profile. When the site asks for a password or a rotating authenticator code, the agent can fill one approved input at a time.

**Trust boundary.** Only enable this on a server where you trust the people, projects and full-access agents. Any process running as the server user may be able to read both the database and its key file. Agents with page scripting access can inspect filled values, and the website can read them too. Keeping a password and TOTP seed in the same vault removes their independent protection against vault compromise. Keep personal accounts, recovery codes and high-impact credentials out of this vault.

## Set up the server

1. Install KeePassXC and make sure the T3 server can run `keepassxc-cli`. Create a separate key-file-only database. Restrict both files to the server account and store them outside project directories. Give each entry a unique path. Configure TOTP in KeePassXC for accounts that use it.
2. Find the project ID with `t3_project_list`. Identify the exact HTTPS origin and a unique CSS selector for each input on the trusted login page. Check the form submits to the same origin.
3. Save `agent-auth.json` beside the server's `settings.json` (normally in `~/.t3/userdata`). Restrict who can edit it. Replace the sample paths, project ID, origin, selectors and expiry. Set a short expiration in Unix milliseconds. The example is expired by design.

```json
{
  "vault": {
    "databasePath": "/srv/t3/agents.kdbx",
    "keyFilePath": "/srv/keys/agents.keyx"
  },
  "grants": [
    {
      "projectId": "project:example",
      "account": "staging",
      "origin": "https://login.example.org",
      "entry": "Staging/Deploy",
      "fields": ["username", "password", "totp"],
      "selectors": {
        "username": "#email",
        "password": "#password",
        "totp": "#code"
      },
      "expiresAt": 1700000000000
    }
  ]
}
```

## Use and revoke access

Ask the agent to use the T3 server browser and `preview_login`. A call with only `tabId` lists the account aliases and fields available on that site. Adding `account` and `field` fills one visible top-level input. The tool returns a fill result and leaves form submission to the normal browser flow. A successful fill does not establish that the site accepted the login.

The tool requires a live local T3 thread in Full access and default interaction mode with preview access. Linked callers, external MCP clients, desktop-hosted tabs, embedded frames and ambiguous grants cannot fill credentials. Approve push notifications, hardware keys and other interactive challenges yourself.

Remove the grant or delete the file to block future fills. T3 reads the file on each request. Sign out of the website or revoke its sessions to end existing access. Look for **Agent login** in server logs to check fill outcomes. Do not register this dedicated vault as a general secret provider if you want to limit how T3 uses it.
