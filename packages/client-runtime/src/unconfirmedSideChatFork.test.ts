import { CommandId, EnvironmentId, MessageId, ThreadId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { makeUnconfirmedSideChatForks } from "./unconfirmedSideChatFork.ts";

it("keeps a new fork across a restart when the old fork's removal lands late", async () => {
  const stored = new Map<string, string>();
  const removal = Promise.withResolvers<void>();
  const removals: Array<Promise<void>> = [];
  const storage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => {
      const removed = removal.promise.then(() => void stored.delete(key));
      removals.push(removed);
      return removed;
    },
  };
  const parent = {
    environmentId: EnvironmentId.make("environment"),
    threadId: ThreadId.make("parent"),
  };
  const started = { targetThreadId: ThreadId.make("old"), commandId: CommandId.make("old-fork") };
  const fork = { targetThreadId: ThreadId.make("new"), commandId: CommandId.make("new-fork") };

  const forks = makeUnconfirmedSideChatForks(() => storage);
  forks.write(parent, started);
  forks.readReusable(parent, () => ({ latestRun: {}, latestUserMessageAt: null }));
  forks.write(parent, fork);
  removal.resolve();
  await Promise.all(removals);

  const afterRestart = makeUnconfirmedSideChatForks(() => storage);
  expect(afterRestart.readReusable(parent, () => null)).toEqual(fork);
});

it("preserves a peer's newer attempt when clearing a cached command", () => {
  const stored = new Map<string, string>();
  const storage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  };
  const parent = {
    environmentId: EnvironmentId.make("environment"),
    threadId: ThreadId.make("parent"),
  };
  const first = makeUnconfirmedSideChatForks(() => storage);
  const peer = makeUnconfirmedSideChatForks(() => storage);
  const old = { targetThreadId: ThreadId.make("old"), commandId: CommandId.make("first") };
  const next = { targetThreadId: ThreadId.make("new"), commandId: CommandId.make("second") };
  first.write(parent, old);
  peer.write(parent, next);
  first.clear(parent, old.commandId);
  expect(first.readReusable(parent, () => null)).toEqual(next);
  expect(makeUnconfirmedSideChatForks(() => storage).readReusable(parent, () => null)).toEqual(
    next,
  );
});

it("forgets a completed identical turn even when session storage is unavailable", () => {
  const parent = { environmentId: EnvironmentId.make("e"), threadId: ThreadId.make("p") };
  const forks = makeUnconfirmedSideChatForks(() => {
    throw new Error("storage unavailable");
  });
  const commandId = CommandId.make("first");
  forks.write(
    parent,
    { commandId, targetThreadId: ThreadId.make("first"), messageId: MessageId.make("m") },
    "same",
  );
  forks.clear(parent, commandId, "same");
  expect(forks.readReusable(parent, () => null, "same")).toBeNull();
});
