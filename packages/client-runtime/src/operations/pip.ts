// FORK:BEGIN pip
import {
  ORCHESTRATION_V2_WS_METHODS,
  WS_METHODS,
  type OrchestrationV2ShellSnapshot,
} from "@t3tools/contracts";
import { isPipThread, openPipCommandId, pipThreadId } from "@t3tools/shared/pip";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { msg } from "gt-i18n";
import { markedTextEnglish, type MarkedText } from "../errors/translatable.ts";
import { getInitialServerConfig, request } from "../rpc/client.ts";
import { scheduledTaskDefaultModel } from "../scheduledTaskModel.ts";
import { unarchiveThread } from "./commands.ts";

class PipModelUnavailable extends Schema.TaggedError<PipModelUnavailable>()(
  "PipModelUnavailable",
  {},
) {
  get i18nMessage(): MarkedText {
    return [msg("Connect a provider to start Pip.")];
  }
  override get message(): string {
    return markedTextEnglish(this.i18nMessage);
  }
}

export const openPip = Effect.fn("EnvironmentCommands.openPip")(function* (
  creationSource: "web" | "mobile",
  snapshot: OrchestrationV2ShellSnapshot | null,
) {
  const { projectId } = yield* request(WS_METHODS.projectsEnsureScratch, {});
  const current = snapshot?.threads.find(
    (thread) => thread.projectId === projectId && isPipThread(thread),
  );
  if (current) return current.id;
  const archived = snapshot?.archivedThreads.find(
    (thread) => thread.projectId === projectId && isPipThread(thread),
  );
  if (archived) {
    yield* unarchiveThread({ threadId: archived.id });
    return archived.id;
  }
  const threadId = pipThreadId(projectId);
  const config = yield* getInitialServerConfig();
  const modelSelection = scheduledTaskDefaultModel(config, { id: projectId });
  if (!modelSelection) return yield* new PipModelUnavailable();
  // A shared launch receipt makes simultaneous first opens and reconnects converge without a model turn.
  const result = yield* request(ORCHESTRATION_V2_WS_METHODS.launchThread, {
    commandId: openPipCommandId(threadId),
    creationSource,
    threadId,
    projectId,
    // oxlint-disable-next-line t3code/no-untranslated-copy -- Pip is the name of the shared thread on the server.
    title: "Pip",
    generateTitle: false,
    modelSelection,
    runtimeMode: resolveProjectSettings(config.settings, projectId).settings.defaultRuntimeMode,
    interactionMode: "default",
    workspaceStrategy: { type: "root" },
  });
  if (result.projection.thread.archivedAt !== null)
    yield* unarchiveThread({ threadId: result.threadId });
  return result.threadId;
});
// FORK:END pip
