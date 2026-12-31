// FORK:BEGIN todo-board
import {
  type TodoItem,
  CommandId,
  ThreadId,
  ORCHESTRATION_V2_WS_METHODS,
  WS_METHODS,
} from "@t3tools/contracts";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";

import * as Effect from "effect/Effect";
import { msg } from "gt-i18n";
import { translatableError } from "../errors/translatable.ts";
import { request, requestGuarded } from "../rpc/client.ts";
import { scheduledTaskDefaultModel, type ScheduledTaskModelSource } from "../scheduledTaskModel.ts";
import { resendAfterSocketLoss } from "./commands.ts";

export const startTodo = Effect.fn("EnvironmentCommands.startTodo")(function* (input: {
  readonly source: "web" | "mobile";
  readonly item: TodoItem;
  readonly config: ScheduledTaskModelSource;
}) {
  const { item } = input;
  const { projectId } = item;
  const { config } = input;
  const modelSelection = scheduledTaskDefaultModel(config, { id: projectId });
  if (!modelSelection) {
    return yield* Effect.fail(translatableError(msg("No model is available on this environment.")));
  }
  const generation = item.generation ?? 0;
  const key = `todo-${item.id}-${generation}`;
  const launch = request(ORCHESTRATION_V2_WS_METHODS.launchThread, {
    todo: { id: item.id, generation },
    commandId: CommandId.make(`start-${key}`),
    threadId: ThreadId.make(key),
    creationSource: input.source,
    projectId,
    title: item.title,
    generateTitle: false,
    modelSelection,
    runtimeMode: resolveProjectSettings(config.settings, projectId).settings.defaultRuntimeMode,
    interactionMode: "default",
    workspaceStrategy: { type: "root" },
    initialMessage: {
      text: [item.title, item.context, "Source thread for background: " + item.source].join("\n\n"),
      attachments: [],
    },
  });
  const { threadId, todoRecorded } = yield* resendAfterSocketLoss(launch);
  if (todoRecorded) return { threadId, recorded: true };
  // Older servers only create the thread.
  const saved = yield* Effect.result(
    requestGuarded(WS_METHODS.todosUpdate, {
      id: item.id,
      projectId,
      generation,
      status: "started",
      threadId,
    }),
  );
  return { threadId, recorded: saved._tag === "Success" };
});
// FORK:END todo-board
