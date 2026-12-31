import {
  DEFAULT_PROVIDER_INTERACTION_MODE,
  DEFAULT_RUNTIME_MODE,
  type EnvironmentId,
  type ModelSelection,
  type ProjectId,
  type ProviderInteractionMode,
  type RuntimeMode,
  type ThreadId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

import { isTransportConnectionErrorMessage } from "../errors/transport.ts";
import { presentThreadShell, type EnvironmentThreadShell } from "./models.ts";
import type { EnvironmentShellStatus } from "./shell.ts";
import type { ThreadFamilyRead } from "./threadFamilies.ts";

const THREAD_OUTBOX_MAX_RETRY_DELAY_MS = 16_000;

export function threadOutboxRetryDelayMs(attempt: number): number {
  return Math.min(1_000 * 2 ** Math.max(0, attempt - 1), THREAD_OUTBOX_MAX_RETRY_DELAY_MS);
}

export type ThreadOutboxDeliveryAction = "wait" | "remove" | "send";

export function resolveThreadOutboxDeliveryAction(input: {
  readonly isCreation: boolean;
  readonly threadExists: boolean;
  readonly shellStatus: EnvironmentShellStatus;
  readonly environmentConnected: boolean;
  /**
   * Set when the shell can leave idle subagent children out: absence alone is not deletion there,
   * only a settled family read without the row is.
   */
  readonly familyRead?: ThreadFamilyRead;
}): ThreadOutboxDeliveryAction {
  if (input.isCreation) {
    if (input.threadExists) {
      return "remove";
    }
    // Wait for live shells; an unsynchronized list can hide delivered creations and cause duplicate re-issuance.
    return input.environmentConnected && input.shellStatus === "live" ? "send" : "wait";
  }
  if (!input.threadExists) {
    return input.shellStatus === "live" &&
      (input.familyRead === undefined || input.familyRead === "settled")
      ? "remove"
      : "wait";
  }
  return input.environmentConnected ? "send" : "wait";
}

function errorMessage(error: unknown): string | null {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "object" && error !== null && "message" in error) {
    return typeof error.message === "string" ? error.message : null;
  }
  return typeof error === "string" ? error : null;
}

/** Dispatch/auth rejections invalidate payloads; other typed failures may be disconnected transports and must retry. */
export function shouldRetryThreadOutboxDelivery(error: unknown): boolean {
  if (typeof error === "object" && error !== null && "_tag" in error) {
    switch (error._tag) {
      case "OrchestrationDispatchCommandError":
      case "EnvironmentAuthorizationError":
        return false;
      case "ConnectionTransientError":
      case "RpcClientError":
      case "EnvironmentRpcUnavailableError":
      case "EnvironmentNotRegisteredError":
        return true;
      // A shared upload's failure decides by what made the upload fail.
      case "AttachmentUploadError":
        return "cause" in error && shouldRetryThreadOutboxDelivery(error.cause);
      default:
        break;
    }
  }
  return isTransportConnectionErrorMessage(errorMessage(error));
}

/** A queued thread creation, as much of it as the list needs to show it before the server has it. */
export interface PendingThreadCreationInput {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly createdAt: string;
  readonly modelSelection: ModelSelection;
  readonly runtimeMode?: RuntimeMode;
  readonly interactionMode?: ProviderInteractionMode;
  readonly creation: {
    readonly projectId: ProjectId;
    readonly branch: string | null;
    readonly workspaceMode: "local" | "worktree";
    readonly worktreePath: string | null;
  };
}

/** The thread shell a queued creation lists as until the server reports its own. */
export function pendingThreadCreationShell(
  input: PendingThreadCreationInput,
  title: string,
): EnvironmentThreadShell {
  const { creation } = input;
  const timestamp = DateTime.makeUnsafe(input.createdAt);
  return presentThreadShell(input.environmentId, {
    id: input.threadId,
    projectId: creation.projectId,
    title,
    providerInstanceId: input.modelSelection.instanceId,
    modelSelection: input.modelSelection,
    runtimeMode: input.runtimeMode ?? DEFAULT_RUNTIME_MODE,
    interactionMode: input.interactionMode ?? DEFAULT_PROVIDER_INTERACTION_MODE,
    branch: creation.branch,
    pullRequests: [],
    worktreePath: creation.workspaceMode === "worktree" ? null : creation.worktreePath,
    linkedPullRequest: null,
    branchPullRequest: null,
    lineage: { rootThreadId: input.threadId, parentThreadId: null, relationshipToParent: null },
    forkedFrom: null,
    createdBy: "user",
    creationSource: "mobile",
    activeProviderThreadId: null,
    latestRunId: null,
    activeRunId: null,
    status: "preparing",
    pendingRuntimeRequest: null,
    latestVisibleMessage: null,
    latestUserMessageAt: timestamp,
    hasActionableProposedPlan: false,
    itemCount: 0,
    visibleItemCount: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    unsettledAt: null,
    snoozedUntil: null,
    snoozedAt: null,
    pinnedAt: null,
    pinOrderKey: null,
    activeOrderKey: null,
    deletedAt: null,
  });
}

export type PreparedTurnDeliveryDependencies = {
  current(): { revision: number; authorized: boolean; connected: boolean };
  prepare(): Promise<string>;
  lookup(commandId: string): Promise<boolean>;
  send(commandId: string, blob: string): Promise<void>;
};

function isTransientPreparedTurnSendFailure(error: unknown): boolean {
  if (typeof error === "object" && error !== null && "_tag" in error) {
    const tag = error._tag;
    return tag === "ConnectionTransientError" ||
      tag === "RpcClientError" ||
      tag === "EnvironmentRpcUnavailableError" ||
      tag === "EnvironmentNotRegisteredError";
  }
  const message = error instanceof Error
    ? error.message
    : typeof error === "string"
      ? error
      : typeof error === "object" && error !== null && "message" in error && typeof error.message === "string"
        ? error.message
        : "";
  return /(?:network|connection|transport|timeout|temporar(?:y|ily)|unavailable|disconnected)/i.test(message);
}

/** Deliver one prepared queued turn, using command lookup to avoid duplicate accepted sends. */
export async function deliverPreparedTurn(
  commandId: string,
  revision: number,
  deps: PreparedTurnDeliveryDependencies,
): Promise<"sent" | "wait" | "cancelled"> {
  const isCurrentAndAuthorized = (): boolean => {
    const state = deps.current();
    return state.revision === revision && state.authorized;
  };

  let state = deps.current();
  if (state.revision !== revision || !state.authorized) return "cancelled";
  if (!state.connected) return "wait";

  // A queued retry may follow a send whose acknowledgement was lost.
  try {
    if (await deps.lookup(commandId)) return "sent";
  } catch {
    return "wait";
  }

  if (!isCurrentAndAuthorized()) return "cancelled";
  state = deps.current();
  if (!state.connected) return "wait";

  let blob: string;
  try {
    blob = await deps.prepare();
  } catch {
    return isCurrentAndAuthorized() ? "wait" : "cancelled";
  }

  if (!isCurrentAndAuthorized()) return "cancelled";
  state = deps.current();
  if (!state.connected) return "wait";

  try {
    await deps.send(commandId, blob);
    return "sent";
  } catch (firstError) {
    if (!isTransientPreparedTurnSendFailure(firstError)) {
      return isCurrentAndAuthorized() ? "wait" : "cancelled";
    }

    // Resolve the outcome before considering a retry; lookup failure leaves acceptance uncertain.
    let accepted: boolean;
    try {
      accepted = await deps.lookup(commandId);
    } catch {
      return "wait";
    }
    if (accepted) return "sent";
    if (!isCurrentAndAuthorized()) return "cancelled";
    state = deps.current();
    if (!state.connected) return "wait";

    try {
      await deps.send(commandId, blob);
      return "sent";
    } catch {
      // Do not retry again. A final lookup can still confirm an accepted send.
      try {
        return await deps.lookup(commandId) ? "sent" : "wait";
      } catch {
        return "wait";
      }
    }
  }
}
