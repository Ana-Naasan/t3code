import { OrchestratorMcpFailure, TodoDraft } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";
import { Todos } from "../../todos.ts";
import { ThreadManagementService } from "../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../McpInvocationContext.ts";
import * as McpToolAccess from "../McpToolAccess.ts";
import { readCaller } from "../threadAccess.ts";

export const toolkit = Toolkit.make(
  Tool.make("t3_todo_add", {
    description:
      "Save work the user defers to this project's To-do board. Give it a short action title and plain context with the reason, relevant files or decisions and first step for a fresh thread. Omit secrets. Does not schedule or start work.",
    parameters: TodoDraft,
    success: Schema.Struct({ added: Schema.Boolean }),
    failure: OrchestratorMcpFailure,
    failureMode: "return",
    dependencies: [McpInvocationContext.McpInvocationContext, ThreadManagementService, Todos],
  })
    .annotate(Tool.Title, "Save a to-do")
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients),
);
export const layer = McpToolAccess.toLayer(toolkit, {
  t3_todo_add: McpToolAccess.writes(
    (input) =>
      Effect.gen(function* () {
        const { caller, scope } = yield* readCaller();
        if (!caller || !scope.thread)
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message: "Save a to-do from a project thread.",
          });
        return yield* (yield* Todos)
          .add({ ...input, projectId: caller.projectId, source: scope.thread.threadId })
          .pipe(
            Effect.mapError(
              (error) =>
                new OrchestratorMcpFailure({ code: "orchestration_error", message: error.message }),
            ),
          );
      }),
    { linkedCallers: { refused: "save to-dos" } },
  ),
});
