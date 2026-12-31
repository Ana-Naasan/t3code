import {
  TodoError,
  type TodoItem,
  type TodoUpdate,
  type ProjectId,
  ThreadId,
  type OrchestrationV2ThreadLaunchInput,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as SqlClient from "effect/sql/SqlClient";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

const failure = () => new TodoError({ message: "Could not access the to-do board." });
const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const random = yield* SecureRandom.SecureRandom;
  const writes = yield* Semaphore.make(1);
  const changes = yield* PubSub.sliding<ProjectId>(32);
  const ready = yield* Effect.cached(
    Effect.gen(function* () {
      yield* sql`CREATE TABLE IF NOT EXISTS fork_todos (
 id TEXT PRIMARY KEY, projectId TEXT NOT NULL, source TEXT NOT NULL,
 title TEXT NOT NULL COLLATE NOCASE, context TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'open', threadId TEXT, generation INTEGER NOT NULL DEFAULT 0)`;
      const columns = yield* sql<{ name: string }>`PRAGMA table_info(fork_todos)`;
      if (!columns.some((column) => column.name === "generation")) {
        yield* sql`ALTER TABLE fork_todos ADD COLUMN generation INTEGER NOT NULL DEFAULT 0`;
      }
    }).pipe(sql.withTransaction, Effect.mapError(failure)),
  );
  const list = Effect.fn("Todos.list")(function* (projectId: ProjectId) {
    yield* ready;
    const items =
      yield* sql<TodoItem>`SELECT * FROM fork_todos WHERE projectId=${projectId} ORDER BY rowid DESC`.pipe(
        Effect.mapError(failure),
      );
    return { items };
  });
  const subscribe = (projectId: ProjectId) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const subscription = yield* PubSub.subscribe(changes);
        return Stream.concat(
          Stream.fromEffect(list(projectId)),
          Stream.fromSubscription(subscription).pipe(
            Stream.filter((id) => id === projectId),
            Stream.mapEffect(() => list(projectId)),
          ),
        );
      }),
    );
  const add = Effect.fn("Todos.add")(function* (
    input: Pick<TodoItem, "projectId" | "source" | "title" | "context">,
  ) {
    yield* ready;
    const id = yield* random.uuidV4();
    const { projectId, source, title, context } = input;
    const rows = yield* sql<{
      id: string;
    }>`INSERT INTO fork_todos(id,projectId,source,title,context)
 SELECT ${id},${projectId},${source},${title},${context}
 WHERE NOT EXISTS (SELECT 1 FROM fork_todos WHERE projectId=${projectId} AND source=${source} AND title=${title} AND status='open') RETURNING id`.pipe(
      Effect.mapError(failure),
    );
    if (rows.length) yield* PubSub.publish(changes, projectId);
    return { added: rows.length > 0 };
  });
  const update = Effect.fn("Todos.update")(function* ({
    id,
    projectId,
    status,
    generation = 0,
    threadId,
  }: typeof TodoUpdate.Type) {
    yield* ready;
    if ((status === "started") !== (threadId !== undefined)) return yield* failure();
    const rows = yield* sql`UPDATE fork_todos SET status=${status},threadId=${threadId ?? null},
      generation=generation+${status === "open" ? 1 : 0}
      WHERE id=${id} AND projectId=${projectId} AND generation=${generation}
      AND ((${status}='open' AND status IN ('done','started'))
        OR (${status}<>'open' AND status='open')
        OR (${status}='started' AND status='started' AND threadId=${threadId ?? null}))
      RETURNING id`.pipe(Effect.mapError(failure));
    if (!rows.length) return yield* failure();
    yield* PubSub.publish(changes, projectId);
    return { id };
  });
  // Projection delivery can fail after a run is durable. An empty thread alone is not evidence.
  const reconcile = Effect.fn("Todos.reconcile")(function* (
    id: string,
    generation: number,
    projectId: ProjectId,
    hasRun: (id: ThreadId, project: ProjectId) => Effect.Effect<boolean, unknown>,
  ) {
    const threadId = ThreadId.make(`todo-${id}-${generation}`);
    if (!(yield* hasRun(threadId, projectId).pipe(Effect.mapError(failure)))) return false;
    yield* update({ id, projectId, generation, status: "started", threadId });
    return true;
  });
  // Hold the permit only for a server-side launch. A disconnected client cannot strand a card.
  const launch = <A extends { readonly threadId: ThreadId }, E, R>(
    input: Pick<OrchestrationV2ThreadLaunchInput, "todo" | "projectId" | "commandId" | "threadId">,
    dispatch: Effect.Effect<A, E, R>,
    hasRun: (id: ThreadId, project: ProjectId) => Effect.Effect<boolean, unknown>,
  ) => {
    const { todo, projectId } = input;
    if (!todo) return dispatch;
    return writes.withPermits(1)(
      Effect.gen(function* () {
        yield* ready;
        const { id, generation } = todo;
        const key = `todo-${id}-${generation}`;
        if (input.commandId !== `start-${key}` || input.threadId !== key) return yield* failure();
        const rows = yield* sql`SELECT id FROM fork_todos WHERE id=${id} AND projectId=${projectId}
        AND generation=${generation} AND (status='open' OR (status='started' AND threadId=${key}))`.pipe(
          Effect.mapError(failure),
        );
        if (!rows.length) return yield* failure();
        return yield* Effect.uninterruptibleMask((restore) =>
          Effect.gen(function* () {
            const result = yield* Effect.exit(restore(dispatch));
            if (Exit.isFailure(result)) {
              yield* reconcile(id, generation, projectId, hasRun);
              return yield* result;
            }
            yield* update({
              id,
              projectId,
              generation,
              status: "started",
              threadId: result.value.threadId,
            });
            return result.value;
          }),
        );
      }),
    );
  };
  return {
    subscribe,
    add,
    launch,
    update: (
      input: typeof TodoUpdate.Type,
      hasRun: (id: ThreadId, project: ProjectId) => Effect.Effect<boolean, unknown>,
    ) =>
      writes.withPermits(1)(
        Effect.gen(function* () {
          if (
            input.status === "done" &&
            (yield* reconcile(input.id, input.generation ?? 0, input.projectId, hasRun))
          )
            return { id: input.id };
          return yield* update(input);
        }),
      ),
    list,
  };
});
export class Todos extends Context.Service<Todos, Effect.Success<typeof make>>()("t3/todos") {}
export const layer = Layer.effect(Todos, make);
