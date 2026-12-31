import { assert, it } from "@effect/vitest";
import { CommandId, ProjectId, ThreadId } from "@t3tools/contracts";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as Sqlite from "./persistence/Sqlite.ts";
import { Todos, layer } from "./todos.ts";

it.layer(layer.pipe(Layer.provide(Layer.merge(Sqlite.layerMemory, NodeCrypto.layerSecureRandom))))(
  "To-do board",
  (it) => {
    it.effect("keeps deferred work in its project and records the launched thread", () =>
      Effect.gen(function* () {
        const todos = yield* Todos;
        const noRun = () => Effect.succeed(false);
        const projectId = ProjectId.make("a");
        const input = {
          projectId,
          source: ThreadId.make("source"),
          title: "Fix clipping",
          context: "Check long titles on small screens.",
        };
        assert.isTrue((yield* todos.add(input)).added);
        assert.isFalse((yield* todos.add(input)).added);
        assert.isEmpty((yield* todos.list(ProjectId.make("b"))).items);
        const [snapshot] = yield* todos
          .subscribe(projectId)
          .pipe(Stream.take(1), Stream.runCollect);
        const item = snapshot!.items[0]!;
        assert.deepInclude(item, input);
        const threadId = ThreadId.make(`todo-${item.id}-0`);
        const inputLaunch = {
          projectId,
          todo: { id: item.id, generation: 0 },
          threadId,
          commandId: CommandId.make(`start-${threadId}`),
        };
        assert.isTrue(
          yield* Effect.isFailure(todos.launch(inputLaunch, Effect.fail("offline"), noRun)),
        );
        assert.isTrue(
          yield* Effect.isFailure(
            todos.launch(inputLaunch, Effect.fail("projection"), () => Effect.succeed(true)),
          ),
        );
        assert.strictEqual((yield* todos.list(projectId)).items[0]?.threadId, threadId);
        yield* todos.launch(inputLaunch, Effect.succeed({ threadId }), noRun);
        assert.isTrue(
          yield* Effect.isFailure(todos.update({ projectId, id: item.id, status: "done" }, noRun)),
        );
        assert.strictEqual((yield* todos.list(projectId)).items[0]?.threadId, threadId);
        yield* todos.update({ projectId, id: item.id, status: "open" }, noRun);
        assert.deepEqual((yield* todos.list(projectId)).items, [{ ...item, generation: 1 }]);
        const stale = { projectId, id: item.id, generation: 0 };
        assert.isTrue(
          yield* Effect.isFailure(todos.launch(inputLaunch, Effect.die("stale dispatch"), noRun)),
        );
        assert.isTrue(
          yield* Effect.isFailure(todos.update({ ...stale, status: "started", threadId }, noRun)),
        );
        yield* todos.update({ ...stale, generation: 1, status: "done" }, noRun);
      }),
    );
  },
);
