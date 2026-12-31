import {
  canonicalJsonDigest,
  CommandId,
  MessageId,
  type OrchestrationMessageContext,
  type ScopedThreadRef,
  ThreadId,
} from "@t3tools/contracts";
import { remapComposerContextAttachments } from "@t3tools/shared/composerContextReferences";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { msg } from "gt-i18n";

export const FORGET_SIDE_CHAT_ATTEMPT = msg("Forget this send attempt?");
export const SIDE_CHAT_UNCONFIRMED = msg(
  "Delivery is unconfirmed. The original message may still arrive.",
);
export const FORGET_SIDE_CHAT_WARNING = msg(
  "Your draft will stay here. If you forget this attempt, sending again starts a separate side chat.",
);

const UnconfirmedSideChatFork = Schema.fromJsonString(
  Schema.Struct({
    targetThreadId: ThreadId,
    commandId: CommandId,
    messageId: Schema.optional(MessageId),
    createdAt: Schema.optional(Schema.Number),
  }),
);
export type UnconfirmedSideChatFork = typeof UnconfirmedSideChatFork.Type;
const decode = Schema.decodeOption(UnconfirmedSideChatFork);
const encode = Schema.encodeSync(UnconfirmedSideChatFork);

/** Key-value storage that outlives a reload or restart; any call may throw. */
export interface UnconfirmedSideChatForkStorage {
  readonly getItem: (key: string) => string | null;
  readonly setItem: (key: string, value: string) => void;
  readonly removeItem: (key: string) => void | Promise<void>;
}

export const sideChatHasStarted = (shell: {
  readonly latestRun: unknown;
  readonly latestUserMessageAt: unknown;
}) => shell.latestRun !== null || shell.latestUserMessageAt !== null;

// Draft ids survive upload retries and change when the user replaces a file, even with identical metadata.
export const sideChatTurnKey = (message: {
  readonly text: string;
  readonly attachments: ReadonlyArray<{ readonly id?: string | undefined }>;
  readonly draftAttachments: ReadonlyArray<{ readonly id: string }>;
  readonly context?: OrchestrationMessageContext | undefined;
}) =>
  canonicalJsonDigest([
    message.text,
    message.draftAttachments.map(({ id }) => id),
    remapComposerContextAttachments(message.context, message.attachments, message.draftAttachments),
  ]);

/**
 * Fork-only retries share the parent's original key. Each unanswered turn has its own key so
 * sending an edited draft cannot evict the ids needed to confirm the original.
 */
export function makeUnconfirmedSideChatForks(storage: () => UnconfirmedSideChatForkStorage) {
  const expirationMs = 24 * 60 * 60 * 1000;
  const written = new Map<string, UnconfirmedSideChatFork | null>();
  const removing = new Set<string>();
  const keyOf = (parent: ScopedThreadRef, turnKey?: string) => {
    const key = `t3code.side-chat-unconfirmed-fork.${parent.environmentId}.${parent.threadId}`;
    return turnKey === undefined ? key : `${key}.${turnKey}`;
  };

  const persist = (key: string): void => {
    const fork = written.get(key) ?? null;
    try {
      if (fork !== null) return storage().setItem(key, encode(fork));
      const removal = storage().removeItem(key);
      if (removal === undefined) {
        written.delete(key);
        return;
      }
      // Expo deletes asynchronously. Mask the old value until deletion succeeds, and hold back a
      // newer fork until it settles: the deletion can erase that fork or make storing it throw.
      removing.add(key);
      const settle = (removed: boolean) => {
        removing.delete(key);
        if (written.get(key) !== null) persist(key);
        else if (removed) written.delete(key);
      };
      removal.then(
        () => settle(true),
        () => settle(false),
      );
    } catch {}
  };

  const write = (
    parent: ScopedThreadRef,
    fork: UnconfirmedSideChatFork | null,
    turnKey?: string,
  ) => {
    const key = keyOf(parent, turnKey);
    written.set(key, fork === null ? null : { ...fork, createdAt: Date.now() });
    if (!removing.has(key)) persist(key);
  };

  const read = (parent: ScopedThreadRef, turnKey?: string): UnconfirmedSideChatFork | null => {
    const key = keyOf(parent, turnKey);
    if (written.has(key)) {
      const fork = written.get(key) ?? null;
      if (fork === null) return null;
      if (fork.createdAt !== undefined && Date.now() - fork.createdAt >= expirationMs) {
        write(parent, null, turnKey);
        return null;
      }
      return fork;
    }
    try {
      const stored = storage().getItem(key);
      const fork = stored ? Option.getOrNull(decode(stored)) : null;
      if (fork === null) return null;
      const createdAt = fork.createdAt ?? Date.now();
      if (Date.now() - createdAt >= expirationMs) {
        write(parent, null, turnKey);
        return null;
      }
      if (fork.createdAt === undefined) {
        const timestamped = { ...fork, createdAt };
        written.set(key, timestamped);
        persist(key);
        return timestamped;
      }
      return fork;
    } catch {
      return null;
    }
  };

  const clear = (parent: ScopedThreadRef, commandId: CommandId, turnKey?: string) => {
    if (read(parent, turnKey)?.commandId === commandId) write(parent, null, turnKey);
  };

  const readReusable = (
    parent: ScopedThreadRef,
    readShell: (targetThreadId: ThreadId) => Parameters<typeof sideChatHasStarted>[0] | null,
    turnKey?: string,
  ) => {
    if (turnKey !== undefined) {
      const turn = read(parent, turnKey);
      if (turn?.messageId !== undefined) return turn;
    }
    const stored = read(parent);
    if (stored === null) return null;
    const shell = readShell(stored.targetThreadId);
    if (shell === null || !sideChatHasStarted(shell)) return stored;
    write(parent, null);
    return null;
  };

  const rotateTurns = async (
    parent: ScopedThreadRef,
    items: readonly { turnKey: string; commandId: CommandId }[],
  ): Promise<boolean> => {
    if (items.length < 2) return false;
    const keys = items.map(({ turnKey }) => keyOf(parent, turnKey));
    if (new Set(keys).size !== keys.length || keys.some((key) => removing.has(key))) return false;

    try {
      const store = storage();
      const raw = keys.map((key) => store.getItem(key));
      const now = Date.now();
      const forks = raw.map((value) => (value === null ? null : Option.getOrNull(decode(value))));
      if (forks.some((fork, index) =>
        fork === null || fork.commandId !== items[index]?.commandId ||
        (fork.createdAt !== undefined && now - fork.createdAt >= expirationMs)
      )) return false;

      const snapshots = keys.map((key) => ({ present: written.has(key), value: written.get(key) }));
      const rotated = forks.map((_, index) => forks[(index - 1 + forks.length) % forks.length]!);
      try {
        for (let index = 0; index < keys.length; index += 1) {
          store.setItem(keys[index]!, encode(rotated[index]!));
        }
        for (let index = 0; index < keys.length; index += 1) {
          const actual = store.getItem(keys[index]!);
          const decoded = actual === null ? null : Option.getOrNull(decode(actual));
          if (decoded === null || decoded.commandId !== rotated[index]!.commandId ||
              decoded.targetThreadId !== rotated[index]!.targetThreadId ||
              decoded.messageId !== rotated[index]!.messageId || decoded.createdAt !== rotated[index]!.createdAt) {
            throw new Error("Rotation did not persist");
          }
        }
      } catch {
        for (let index = 0; index < keys.length; index += 1) {
          try {
            const previous = raw[index];
            if (previous === null) store.removeItem(keys[index]!);
            else store.setItem(keys[index]!, previous);
          } catch {}
          const snapshot = snapshots[index]!;
          if (snapshot.present) written.set(keys[index]!, snapshot.value ?? null);
          else written.delete(keys[index]!);
        }
        return false;
      }

      for (let index = 0; index < keys.length; index += 1) {
        written.set(keys[index]!, rotated[index]!);
      }
      return true;
    } catch {
      return false;
    }
  };

  return { write, clear, readReusable, rotateTurns };
}
