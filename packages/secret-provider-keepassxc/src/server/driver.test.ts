// oxlint-disable-next-line effecttsgo/node-builtin-import -- Generating test P-256/RSA PEM keys.
import * as NodeCrypto from "node:crypto";

import * as EffectNodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { driver, readPasskey } from "./driver.ts";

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
            EffectNodeCrypto.layer,
          ),
        ),
      );
    },
  );

  it.effect("reads and normalizes P-256 passkey attributes while rejecting invalid keys", () => {
    const { privateKey: p256Key } = NodeCrypto.generateKeyPairSync("ec", {
      namedCurve: "prime256v1",
    });
    const p256Pem = p256Key.export({ type: "pkcs8", format: "pem" }).toString();
    const p256DerBase64 = Buffer.from(p256Key.export({ type: "pkcs8", format: "der" })).toString(
      "base64",
    );
    const { privateKey: rsaKey } = NodeCrypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
    });
    const rsaPem = rsaKey.export({ type: "pkcs8", format: "pem" }).toString();

    const attrs: Record<string, Record<string, string>> = {
      "Staging/Passkey": {
        KPEX_PASSKEY_CREDENTIAL_ID: Buffer.from("cred-123").toString("base64url"),
        KPEX_PASSKEY_PRIVATE_KEY_PEM: p256Pem,
        KPEX_PASSKEY_RELYING_PARTY: "Example.ORG",
        KPEX_PASSKEY_USER_HANDLE: Buffer.from("user-42").toString("base64url"),
        KPEX_PASSKEY_USERNAME: "ci@example.org",
        KPEX_PASSKEY_FLAG_BE: "1",
        KPEX_PASSKEY_FLAG_BS: "0",
      },
      "Staging/RsaKey": {
        KPEX_PASSKEY_CREDENTIAL_ID: Buffer.from("cred-rsa").toString("base64url"),
        KPEX_PASSKEY_PRIVATE_KEY_PEM: rsaPem,
        KPEX_PASSKEY_RELYING_PARTY: "example.org",
      },
    };

    const spawner = ChildProcessSpawner.make((command) =>
      Effect.sync(() => {
        if (!ChildProcess.isStandardCommand(command)) throw new Error("Expected CLI invocation");
        assert.isTrue(command.args.includes("--show-protected"));
        const attrIndex = command.args.indexOf("--attributes");
        const attr = attrIndex >= 0 ? command.args[attrIndex + 1] : undefined;
        const entry = command.args.at(-1);
        if (typeof entry !== "string" || typeof attr !== "string")
          throw new Error("Expected string attribute and entry");
        const value = attrs[entry]?.[attr];
        const code = ChildProcessSpawner.ExitCode(value === undefined ? 1 : 0);
        return ChildProcessSpawner.makeHandle({
          pid: ChildProcessSpawner.ProcessId(1),
          exitCode: Effect.succeed(code),
          exitStatus: Effect.succeed({ _tag: "Exited", code }),
          isRunning: Effect.succeed(false),
          kill: () => Effect.void,
          unref: Effect.succeed(Effect.void),
          stdin: Sink.drain,
          stdout: value ? Stream.make(new TextEncoder().encode(value + "\n")) : Stream.empty,
          stderr: Stream.empty,
          all: Stream.empty,
          getInputFd: () => Sink.drain,
          getOutputFd: () => Stream.empty,
        });
      }),
    );

    return Effect.gen(function* () {
      assert.isUndefined(yield* readPasskey(config, "--flag"));
      assert.isUndefined(yield* readPasskey(config, "Staging/RsaKey"));
      const passkey = yield* readPasskey(config, "Staging/Passkey");
      assert.isDefined(passkey);
      assert.strictEqual(passkey.credentialId, Buffer.from("cred-123").toString("base64"));
      assert.strictEqual(Redacted.value(passkey.privateKey), p256DerBase64);
      assert.strictEqual(passkey.rpId, "example.org");
      assert.strictEqual(passkey.userHandle, Buffer.from("user-42").toString("base64"));
      assert.strictEqual(passkey.userName, "ci@example.org");
      assert.strictEqual(passkey.backupEligibility, true);
      assert.strictEqual(passkey.backupState, false);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, spawner),
          NodeFileSystem.layer,
          EffectNodeCrypto.layer,
        ),
      ),
    );
  });
});
