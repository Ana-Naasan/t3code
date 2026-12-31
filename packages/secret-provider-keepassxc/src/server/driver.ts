import { spawnAndCollect } from "@t3tools/provider-core/server/snapshotProbe";
import { defineSecretProviderDriver } from "@t3tools/secret-provider-core/server/driver";
import * as Effect from "effect/Effect";
import { ChildProcess } from "effect/process";

import {
  definition,
  parseReference,
  type KeePassXCSecretProviderConfig,
} from "../shared/definition.ts";

const binary = "keepassxc-cli";

const readOne = Effect.fn("KeePassXCDriver.readOne")(function* (
  { databasePath, keyFilePath }: KeePassXCSecretProviderConfig,
  reference: string,
) {
  const parsed = parseReference(reference);
  if (!parsed) return undefined;
  const { entry, field } = parsed;
  const selector =
    field === "totp"
      ? ["--totp"]
      : ["--attributes", field === "password" ? "Password" : "UserName"];
  const result = yield* spawnAndCollect(
    binary,
    ChildProcess.make(
      binary,
      [
        "show",
        "--quiet",
        "--no-password",
        "--key-file",
        keyFilePath,
        ...selector,
        databasePath,
        entry,
      ],
      { shell: false, stdin: "ignore" },
    ),
    { maxStdoutBytes: 64 * 1024 },
  );
  if (result.code !== 0) return undefined;
  // Remove only the delimiter appended by show. Whitespace can be part of a password.
  const value = result.stdout.replace(/\r?\n$/, "");
  if (!value || (field === "totp" && !/^\d{6,8}$/.test(value))) return undefined;
  return value;
});

export const driver = defineSecretProviderDriver({
  kind: definition.kind,
  definition,
  read: Effect.fn("KeePassXCDriver.read")(function* (config, references) {
    // Each process unlocks the database with a memory-hard KDF. Bound parallel unlocks.
    return yield* Effect.forEach(
      references,
      (reference) => readOne(config, reference).pipe(Effect.orElseSucceed(() => undefined)),
      { concurrency: 2 },
    ).pipe(
      Effect.timeout("30 seconds"),
      Effect.orElseSucceed(() => references.map(() => undefined)),
    );
  }),
});
