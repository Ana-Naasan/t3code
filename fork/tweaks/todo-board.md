# To-do board

When the user puts work off, the agent saves a title and enough context to resume in a fresh thread. The agent uses the current project's board. A scheduled request still goes to the scheduler.

On desktop and web, To-do sits below project scripts in Thread details. General holds work from No project chats. Each project on the current machine has a collapsible row with its own count. General and the current project start expanded. Native mobile keeps its composer control. Start thread sends the saved text to a new thread at the project root using project defaults. The item moves to History after launch. Done files it without starting work. Reopen returns it to the list.

The server stores cards in SQLite and streams updates to connected clients. A repeat save with the same title from the same thread skips an open card. The desktop and web toggle hides the board on that device. Capture remains available to agents and other devices.
