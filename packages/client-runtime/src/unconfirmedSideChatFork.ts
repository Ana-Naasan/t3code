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

  const moveTurn = (parent: ScopedThreadRef, fromTurnKey: string, toTurnKey: string): boolean => {
    if (fromTurnKey === toTurnKey) return false;
    const fromKey = keyOf(parent, fromTurnKey);
    const toKey = keyOf(parent, toTurnKey);
    if (removing.has(fromKey) || removing.has(toKey)) return false;

    const fork = read(parent, fromTurnKey);
    if (fork === null) return false;

    // Check the durable destination as well as this manager's cache. A failed read cannot
    // establish that the destination is empty, so leave the source untouched in that case.
    if (written.has(toKey)) {
      if (written.get(toKey) !== null) return false;
    } else {
      try {
        const stored = storage().getItem(toKey);
        const existing = stored ? Option.getOrNull(decode(stored)) : null;
        if (existing !== null) {
          const createdAt = existing.createdAt ?? Date.now();
          if (Date.now() - createdAt < expirationMs) return false;
        }
      } catch {
        return false;
      }
    }

    try {
      storage().setItem(toKey, encode(fork));
    } catch {
      return false;
    }
    written.set(toKey, fork);

    try {
      const removal = storage().removeItem(fromKey);
      if (removal === undefined) {
        written.delete(fromKey);
        return true;
      }
      written.set(fromKey, null);
      removing.add(fromKey);
      removal.then(
        () => {
          removing.delete(fromKey);
          written.delete(fromKey);
        },
        () => {
          removing.delete(fromKey);
          // Keep the old value masked for this session; the new key is already durable.
        },
      );
      return true;
    } catch {
      // Best effort rollback so a failed move does not leave a second durable pending send.
      written.set(toKey, null);
      try {
        const rollback = storage().removeItem(toKey);
        if (rollback === undefined) written.delete(toKey);
        else rollback.then(() => written.delete(toKey), () => undefined);
      } catch {}
      return false;
    }
  };

  return { write, clear, readReusable, moveTurn };
}
