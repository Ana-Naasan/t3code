import * as Schema from "effect/Schema";
import { ProjectId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const TodoDraft = Schema.Struct({
  title: TrimmedNonEmptyString.check(Schema.isMaxLength(120)),
  context: TrimmedNonEmptyString.check(Schema.isMaxLength(2000)),
});
export const TodoItem = Schema.Struct({
  ...TodoDraft.fields,
  id: Schema.String,
  generation: Schema.optional(Schema.Number),
  projectId: ProjectId,
  claimed: Schema.optional(Schema.Number),
  source: ThreadId,
  status: Schema.Literals(["open", "done", "started"]),
  threadId: Schema.NullOr(ThreadId),
});
export type TodoItem = typeof TodoItem.Type;
export const TodoUpdate = Schema.Struct({
  id: Schema.String,
  generation: Schema.optional(Schema.Number),
  projectId: ProjectId,
  status: Schema.Literals(["open", "done", "started", "claim"]),
  threadId: Schema.optional(ThreadId),
});
export class TodoError extends Schema.TaggedError<TodoError>()("TodoError", {
  message: Schema.String,
}) {}
