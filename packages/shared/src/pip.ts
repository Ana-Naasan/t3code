// FORK:BEGIN pip
import { CommandId, ThreadId, type EnvironmentId, type ProjectId } from "@t3tools/contracts";

// All clients on this machine share Scratch. A deleted thread keeps its ID, so a fresh
// conversation takes the next generation. Renaming a regular chat to Pip never opts it in.
export function pipThreadId(projectId: ProjectId, generation = 1): ThreadId {
  return ThreadId.make(`pip-v${generation}-${projectId}`);
}

export function openPipCommandId(threadId: ThreadId): CommandId {
  return CommandId.make(`open-${threadId}`);
}

export function isPipThread(thread: {
  readonly id: ThreadId;
  readonly projectId: ProjectId;
}): boolean {
  const generation = /^pip-v([1-9]\d*)-/.exec(thread.id)?.[1];
  return (
    generation !== undefined && thread.id === pipThreadId(thread.projectId, Number(generation))
  );
}
/** Keep a question on the selected machine. With several connected hosts, never guess. */
export function pipEnvironmentId(
  selected: EnvironmentId | null | undefined,
  connected: readonly EnvironmentId[],
  primary?: EnvironmentId | null,
): EnvironmentId | null {
  if (selected) return connected.includes(selected) ? selected : null;
  if (primary && connected.includes(primary)) return primary;
  return connected.length === 1 ? (connected[0] ?? null) : null;
}
// FORK:END pip
