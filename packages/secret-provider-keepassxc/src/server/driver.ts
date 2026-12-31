// oxlint-disable-next-line effecttsgo/node-builtin-import -- Validating PKCS#8 PEM P-256 passkey private keys.
import * as NodeCrypto from "node:crypto";

import { spawnAndCollect } from "@t3tools/provider-core/server/snapshotProbe";
import { defineSecretProviderDriver } from "@t3tools/secret-provider-core/server/driver";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { ChildProcess } from "effect/process";

import {
  definition,
  isValidEntryPath,
  KeePassXCSecretProviderConfig,
  parseReference,
} from "../shared/definition.ts";

const binary = "keepassxc-cli";
const isValidConfig = Schema.is(KeePassXCSecretProviderConfig);

const runShow = Effect.fn("KeePassXCDriver.runShow")(function* (
  { databasePath, keyFilePath }: KeePassXCSecretProviderConfig,
  selector: ReadonlyArray<string>,
  entry: string,
) {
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
  return value || undefined;
});

const readOne = Effect.fn("KeePassXCDriver.readOne")(function* (
  config: KeePassXCSecretProviderConfig,
  reference: string,
) {
  const parsed = parseReference(reference);
  if (!parsed) return undefined;
  const { entry, field } = parsed;
  const selector =
    field === "totp"
      ? ["--totp"]
      : ["--attributes", field === "password" ? "Password" : "UserName"];
  const value = yield* runShow(config, selector, entry);
  if (!value || (field === "totp" && !/^\d{6,8}$/.test(value))) return undefined;
  return value;
});

function decodeBase64Flexible(raw: string, maxBytes: number): string | undefined {
  const compact = raw.trim();
  if (!compact || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(compact)) return undefined;
  const standard = compact.replace(/-/g, "+").replace(/_/g, "/");
  const padded = standard + "=".repeat((4 - (standard.length % 4)) % 4);
  const bytes = Buffer.from(padded, "base64");
  if (bytes.length === 0 || bytes.length > maxBytes) return undefined;
  return bytes.toString("base64");
}

function normalizePasskeyPrivateKey(pem: string): Redacted.Redacted<string> | undefined {
  try {
    const key = NodeCrypto.createPrivateKey({ key: pem.trim(), format: "pem" });
    if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") {
      return undefined;
    }
    const der = key.export({ type: "pkcs8", format: "der" });
    return Redacted.make(Buffer.from(der).toString("base64"));
  } catch {
    return undefined;
  }
}

export interface KeePassXCPasskey {
  readonly credentialId: string;
  readonly privateKey: Redacted.Redacted<string>;
  readonly rpId: string;
  readonly userHandle?: string | undefined;
  readonly userName?: string | undefined;
  readonly backupEligibility?: boolean | undefined;
  readonly backupState?: boolean | undefined;
}

const PASSKEY_ATTRIBUTES = [
  "KPEX_PASSKEY_CREDENTIAL_ID",
  "KPEX_PASSKEY_PRIVATE_KEY_PEM",
  "KPEX_PASSKEY_RELYING_PARTY",
  "KPEX_PASSKEY_USER_HANDLE",
  "KPEX_PASSKEY_USERNAME",
  "KPEX_PASSKEY_FLAG_BE",
  "KPEX_PASSKEY_FLAG_BS",
] as const;

export const readPasskey = Effect.fn("KeePassXCDriver.readPasskey")(function* (
  config: KeePassXCSecretProviderConfig,
  entry: string,
) {
  if (!isValidConfig(config) || !isValidEntryPath(entry)) return undefined;
  const values = yield* Effect.forEach(
    PASSKEY_ATTRIBUTES,
    (attribute) =>
      runShow(config, ["--show-protected", "--attributes", attribute], entry).pipe(
        Effect.orElseSucceed(() => undefined),
      ),
    { concurrency: 2 },
  ).pipe(
    Effect.timeout("30 seconds"),
    Effect.orElseSucceed(() => undefined),
  );
  if (!values) return undefined;
  const [rawCredentialId, rawPrivateKeyPem, rawRpId, rawUserHandle, rawUserName, rawBe, rawBs] =
    values;
  if (!rawCredentialId || !rawPrivateKeyPem || !rawRpId) return undefined;
  const credentialId = decodeBase64Flexible(rawCredentialId, 1024);
  const privateKey = normalizePasskeyPrivateKey(rawPrivateKeyPem);
  const rpId = rawRpId.trim().toLowerCase();
  if (!credentialId || !privateKey || !rpId) return undefined;
  const userHandle = rawUserHandle ? decodeBase64Flexible(rawUserHandle, 64) : undefined;
  if (rawUserHandle && !userHandle) return undefined;
  const parseFlag = (flag: string | undefined): boolean | undefined =>
    flag === "1" ? true : flag === "0" ? false : undefined;
  return {
    credentialId,
    privateKey,
    rpId,
    ...(userHandle ? { userHandle } : {}),
    ...(rawUserName ? { userName: rawUserName } : {}),
    ...(parseFlag(rawBe) !== undefined ? { backupEligibility: parseFlag(rawBe) } : {}),
    ...(parseFlag(rawBs) !== undefined ? { backupState: parseFlag(rawBs) } : {}),
  };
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
