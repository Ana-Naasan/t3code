// FORK:BEGIN pip
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";

// A snapshot and its paired original retain their IDs and creation time.
// Prefer the live host on ties. Never fold away new local work or a pending request.
export function pipThreads(
  threads: readonly EnvironmentThreadShell[],
  primary: EnvironmentId | null,
  connected: readonly EnvironmentId[],
) {
  if (!primary || connected.length < 2) return threads;
  const originals = new Map(
    threads
      .filter(
        (t) =>
          t.environmentId !== primary &&
          connected.includes(t.environmentId) &&
          !t.deletedAt &&
          !t.archivedAt,
      )
      .map((t) => [t.id, t]),
  );
  return threads.filter((t) => {
    if (t.environmentId !== primary) return true;
    const other = originals.get(t.id);
    return (
      !other ||
      other.projectId !== t.projectId ||
      other.createdAt !== t.createdAt ||
      t.updatedAt > other.updatedAt ||
      t.itemCount > other.itemCount ||
      resolveThreadListStatus(t) !== "ready" ||
      t.hasActionableProposedPlan
    );
  });
}
// FORK:END pip
