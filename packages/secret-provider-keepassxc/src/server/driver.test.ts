import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { driver } from "./driver.ts";

const config = { databasePath: "/vault/agents.kdbx", keyFilePath: "/keys/agents.keyx" };

describe("KeePassXC", () => {
  it.effect(
    "rejects CLI flags and arbitrary attributes before spawning, and isolates failed reads",
    () => {
      const invocations: string[] = [];
      const spawner = ChildProcessSpawner.make((command) =>
        Effect.sync(() => {
          if (!ChildProcess.isStandardCommand(command))
            throw new Error("Expected one CLI invocation");
          const { args } = command;
          assert.strictEqual(command.options.shell, false);
          assert.strictEqual(command.options.stdin, "ignore");
          const entry = args.at(-1)!;
          if (typeof entry !== "string") throw new Error("Expected an entry name");
          invocations.push(entry);
          const code = ChildProcessSpawner.ExitCode(entry === "Locked" ? 1 : 0);
          const output = args.includes("--totp")
            ? entry === "Invalid"
              ? "otp=seed"
              : "012345"
            : args.includes("Password")
              ? "  secret "
              : "test-user";
          return ChildProcessSpawner.makeHandle({
            pid: ChildProcessSpawner.ProcessId(1),
            exitCode: Effect.succeed(code),
            exitStatus: Effect.succeed({ _tag: "Exited", code }),
            isRunning: Effect.succeed(false),
            kill: () => Effect.void,
            unref: Effect.succeed(Effect.void),
            stdin: Sink.drain,
            stdout: Stream.make(new TextEncoder().encode(output + "\r\n")),
            stderr: Stream.empty,
            all: Stream.empty,
            getInputFd: () => Sink.drain,
            getOutputFd: () => Stream.empty,
          });
        }),
      );
      return Effect.gen(function* () {
        const refs = [
          "keepassxc://--all#password",
          "keepassxc://Group/Agent Test#password",
          "keepassxc://Locked#password",
          "keepassxc://Agent#otp",
          "keepassxc://Agent#totp",
          "keepassxc://Invalid#totp",
          "keepassxc://Agent#username",
        ];
        assert.deepStrictEqual(
          yield* driver.read({ ...config, databasePath: "relative" }, refs),
          refs.map(() => undefined),
        );
        assert.deepStrictEqual(yield* driver.read(config, refs), [
          undefined,
          "  secret ",
          undefined,
          undefined,
          "012345",
          undefined,
          "test-user",
        ]);
        assert.deepStrictEqual(invocations.sort(), [
          "Agent",
          "Agent",
          "Group/Agent Test",
          "Invalid",
          "Locked",
        ]);
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, spawner),
            NodeFileSystem.layer,
            NodeCrypto.layer,
          ),
        ),
      );
    },
  );
});
