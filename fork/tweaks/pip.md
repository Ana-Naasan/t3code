# Pip

- ID `pip`
- Author @MohammadESteitieh
- Default on
- Category workflow

## Why

A question can span several projects. The user needs one place to ask it and a way to send a follow-up to the thread that owns the work.

## Enabled

Choose **Pip** above the web or desktop inbox to see requests, running work, waiting threads and the five most recently updated ready threads across connected environments. Select a row to open it. **Waiting on others** shows possible outstanding requests with a name, a message excerpt and a link to the conversation. **Waiting on a task** uses the server's runtime state. A conversation can be running while someone owes a reply.

On open, Pip searches connected hosts for waiting, awaiting and asked. It checks recent messages in up to eight matching visible conversations per host. A later explicit reply from the same person in the same conversation clears the match. This English text check can miss requests or replies, especially across conversations or outside T3. It sends no messages and starts no model turn.

In All projects, the dashboard and sidebar prefer a connected original over an idle imported copy with the same thread ID, project ID and creation time. Newer or longer local copies stay visible. Search still lists both histories. Disconnecting the original restores the imported row.

Choose **Ask Pip** in the dashboard or command palette to chat. Each T3 environment has one persistent conversation in its scratch project. Opening it starts no model turn. Renaming it keeps its identity. Opening an archived Pip restores it. After deletion, the next open creates a fresh conversation.

**Ask Pip about this thread** adds a removable reference to the draft. The web and desktop clients open a dialog over the current thread. The arrow opens the same conversation in the main view. Both mobile clients use their normal thread screen. The user chooses when to send.

Pip uses the existing thread tools and caller permissions. It searches across projects on the selected machine by default. The model checks the project, recent messages and parent thread to identify the owner. It should ask when more than one owner fits. The server requires a current read before a local thread send. It accepts one instruction per Pip run and destination and reuses the receipt on a retry. A new user turn can ask for more work.

A status request should distinguish work in progress from an outstanding reply. Opening Pip does not link a project to Parley, change its reply settings or start a background watcher.

## Disabled

The per-device web and desktop switch hides the shortcut and both palette entries. It leaves the saved conversation and other clients alone. A user who opens that existing thread can still use it. A regular thread called Pip behaves like any other T3 conversation.

## Upstream consolidation

Keep the existing inbox, command palette, embedded chat, composer references and server permission checks. Preserve the distinction between a thread ID and its display name. If upstream offers a cross-project assistant with the same routing and retry protections, migrate the shortcut to that surface.

The touchpoints are listed under `pip` in [the registry](../../apps/web/src/fork-tweaks/registry.ts). The client command lives in `packages/client-runtime/src/operations/pip.ts`. Check concurrent opens and deletion in `ThreadLaunchService.test.ts` and cross-project delivery in `OrchestratorMcpService.test.ts`.
