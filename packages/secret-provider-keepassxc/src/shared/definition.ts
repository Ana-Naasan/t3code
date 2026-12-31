import { SecretProviderKind } from "@t3tools/contracts";
import { defineSecretProvider } from "@t3tools/secret-provider-core/shared/definition";
import * as Schema from "effect/Schema";

const ServerFile = Schema.String.check(
  Schema.isMaxLength(4096),
  Schema.makeFilter((path: string) =>
    /^(?:\/(?!\/)|[A-Za-z]:[\\/])[^\p{Cc}]+$/u.test(path)
      ? true
      : "Enter an absolute file path on the server.",
  ),
);

export const KeePassXCSecretProviderConfig = Schema.Struct({
  databasePath: ServerFile,
  keyFilePath: ServerFile,
});
export type KeePassXCSecretProviderConfig = typeof KeePassXCSecretProviderConfig.Type;

export function parseReference(reference: string) {
  if (reference.length > 1024) return undefined;
  const match = /^keepassxc:\/\/([^#\p{Cc}]+)#(username|password|totp)$/u.exec(reference);
  if (!match) return undefined;
  const [, entry, field] = match;
  if (
    !entry ||
    entry.startsWith("-") ||
    entry.split("/").some((part) => !part || part === "." || part === ".." || part !== part.trim())
  )
    return undefined;
  return { entry, field };
}

export const definition = defineSecretProvider({
  kind: SecretProviderKind.make("keepassxc"),
  label: "KeePassXC",
  configSchema: KeePassXCSecretProviderConfig,
  isReference: (reference) => parseReference(reference) !== undefined,
  shouldCache: (reference) => !reference.endsWith("#totp"),
  referencePlaceholder: "keepassxc://Group/Entry#password",
  invalidReferenceMessage: "Use a KeePassXC entry path ending in #username, #password or #totp.",
});
