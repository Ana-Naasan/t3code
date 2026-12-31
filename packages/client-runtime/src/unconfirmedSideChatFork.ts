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

  const relocateTurns = async (
    from: ScopedThreadRef,
    to: ScopedThreadRef,
    items: readonly { turnKey: string; commandId: CommandId }[],
  ): Promise<boolean> => {
    if (from.environmentId !== to.environmentId || items.length === 0) return false;
    const keys = items.map(({ turnKey }) => turnKey);
    if (new Set(keys).size !== keys.length) return false;

    const sourceKeys = keys.map((turnKey) => keyOf(from, turnKey));
    const destinationKeys = keys.map((turnKey) => keyOf(to, turnKey));
    if (new Set(destinationKeys).size !== destinationKeys.length) return false;

    const now = Date.now();
    const sources: UnconfirmedSideChatFork[] = [];
    try {
      for (let i = 0; i < items.length; i++) {
        const key = sourceKeys[i]!;
        const raw = written.has(key)
          ? (written.get(key) === null ? null : encode(written.get(key)!))
          : storage().getItem(key);
        const fork = raw === null ? null : Option.getOrNull(decode(raw));
        if (fork === null || fork.commandId !== items[i]!.commandId) return false;
        const createdAt = fork.createdAt ?? now;
        if (now - createdAt >= expirationMs) return false;
        sources.push(fork.createdAt === undefined ? { ...fork, createdAt } : fork);
      }
      for (const key of destinationKeys) {
        const raw = written.has(key)
          ? (written.get(key) === null ? null : encode(written.get(key)!))
          : storage().getItem(key);
        if (raw !== null && Option.getOrNull(decode(raw)) !== null) return false;
      }
    } catch {
      return false;
    }

    const allKeys = [...sourceKeys, ...destinationKeys];
    const original = new Map<string, string | null>();
    try {
      for (const key of allKeys) original.set(key, storage().getItem(key));
    } catch {
      return false;
    }

    const writeRaw = (key: string, value: string | null) => {
      if (value === null) {
        const result = storage().removeItem(key);
        if (result !== undefined) throw new Error("asynchronous removal cannot be committed atomically");
      } else storage().setItem(key, value);
    };

    try {
      for (let i = 0; i < items.length; i++) writeRaw(sourceKeys[i]!, null);
      for (let i = 0; i < items.length; i++) writeRaw(destinationKeys[i]!, encode(sources[i]!));
      for (const key of sourceKeys) written.set(key, null);
      for (let i = 0; i < items.length; i++) written.set(destinationKeys[i]!, sources[i]!);
      return true;
    } catch {
      let restored = true;
      for (const key of allKeys) {
        try {
          writeRaw(key, original.get(key) ?? null);
        } catch {
          restored = false;
        }
      }
      if (restored) {
        for (const key of allKeys) written.delete(key);
      }
      return false;
    }
  };

  return { write, clear, readReusable, relocateTurns };
}
