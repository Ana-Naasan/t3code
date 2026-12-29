// FORK:BEGIN todo-board
import {
  type TodoItem,
  CommandId,
  ORCHESTRATION_V2_WS_METHODS,
  WS_METHODS,
} from "@t3tools/contracts";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as SecureRandom from "effect/crypto/SecureRandom";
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
  const random = yield* SecureRandom.SecureRandom;
  const launch = request(ORCHESTRATION_V2_WS_METHODS.launchThread, {
    commandId: CommandId.make(yield* random.uuidV4()),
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
  const { threadId } = yield* resendAfterSocketLoss(launch);
  const saved = yield* Effect.result(
    requestGuarded(WS_METHODS.todosUpdate, { id: item.id, projectId, status: "started", threadId }),
  );
  return { threadId, recorded: saved._tag === "Success" };
});
// FORK:END todo-board
