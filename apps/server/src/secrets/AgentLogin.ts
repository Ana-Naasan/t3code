import {
  OrchestratorMcpFailure,
  type PreviewAutomationStatus,
  type PreviewTabId,
} from "@t3tools/contracts";
import { driver, readPasskey } from "@t3tools/secret-provider-keepassxc/server/driver";
import {
  KeePassXCSecretProviderConfig,
  definition,
  isValidEntryPath,
} from "@t3tools/secret-provider-keepassxc/shared/definition";
import * as Clock from "effect/Clock";
import * as Equal from "effect/Equal";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import { ServerConfig } from "../config.ts";
import { requireThreadMcpCapability } from "../mcp/McpInvocationContext.ts";
import { PreviewAutomationBroker } from "../mcp/PreviewAutomationBroker.ts";
import { assertFullAccess, assertLiveCaller, loadCaller } from "../mcp/threadAccess.ts";
import { fillApprovedLogin, useApprovedPasskey } from "../preview/ApprovedLogin.ts";
import {
  AgentAuthGrant,
  type AgentAuthField,
  type AgentAuthRequest,
  agentAuthAudit,
  authorizeAgentAuth,
  isValidPasskeyRpId,
} from "./AgentAuthPolicy.ts";
import { EmailImapConfig, EmailOtpPolicy, readEmailOtp } from "./EmailOtpReader.ts";

const selector = Schema.optional(
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
);
const LoginConfig = Schema.Struct({
  vault: KeePassXCSecretProviderConfig,
  email: Schema.optional(EmailImapConfig),
  grants: Schema.Array(
    Schema.Struct({
      ...AgentAuthGrant.fields,
      entry: Schema.optional(Schema.String),
      selectors: Schema.Struct({
        username: selector,
        password: selector,
        totp: selector,
        email_otp: selector,
        passkey: selector,
      }),
      emailOtp: Schema.optional(EmailOtpPolicy),
    }),
  ),
});
const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(LoginConfig), {
  onExcessProperty: "error",
});

// Deliberately separate from general secret references. A login grant never authorizes
// rendering the entry into a command, file, client, or agent-selected selector.
const loadConfig = Effect.fn("AgentLogin.loadConfig")(function* () {
  const config = yield* ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.readFileString(`${config.stateDir}/agent-auth.json`).pipe(
    Effect.flatMap(decode),
    Effect.orElseSucceed(() => undefined),
  );
});

type ResolvedTarget =
  | {
      readonly kind: "secret";
      readonly request: AgentAuthRequest & { readonly field: "username" | "password" | "totp" };
      readonly reference: string;
      readonly selector: string;
      readonly expiresAt: number;
    }
  | {
      readonly kind: "email_otp";
      readonly request: AgentAuthRequest & { readonly field: "email_otp" };
      readonly email: EmailImapConfig;
      readonly emailOtp: EmailOtpPolicy;
      readonly selector: string;
      readonly expiresAt: number;
    }
  | {
      readonly kind: "passkey";
      readonly request: AgentAuthRequest & { readonly field: "passkey" };
      readonly entry: string;
      readonly selector: string;
      readonly expiresAt: number;
    };

function loginTargets(
  config: typeof LoginConfig.Type,
  projectId: string,
  origin: string,
  now: number,
): ReadonlyArray<ResolvedTarget> {
  return config.grants.flatMap((grant) =>
    grant.fields.flatMap((field): ReadonlyArray<ResolvedTarget> => {
      const request = { projectId, origin, account: grant.account, field };
      const target = grant.selectors[field];
      if (!target || !authorizeAgentAuth([grant], request, now)) return [];
      if (field === "email_otp") {
        if (!config.email || !grant.emailOtp) return [];
        return [
          {
            kind: "email_otp",
            request: { ...request, field },
            email: config.email,
            emailOtp: grant.emailOtp,
            selector: target,
            expiresAt: grant.expiresAt,
          },
        ];
      }
      if (field === "passkey") {
        if (!grant.entry || !isValidEntryPath(grant.entry)) return [];
        return [
          {
            kind: "passkey",
            request: { ...request, field },
            entry: grant.entry,
            selector: target,
            expiresAt: grant.expiresAt,
          },
        ];
      }
      if (!grant.entry) return [];
      const reference = `keepassxc://${grant.entry}#${field}`;
      if (!definition.isReference(reference)) return [];
      return [
        {
          kind: "secret",
          request: { ...request, field },
          reference,
          selector: target,
          expiresAt: grant.expiresAt,
        },
      ];
    }),
  );
}

const denied = () =>
  new OrchestratorMcpFailure({
    code: "capability_denied",
    message: "No unique approved login for this tab and caller. Ask the user to sign in.",
  });

const currentProject = Effect.fn("AgentLogin.currentProject")(function* () {
  const context = yield* loadCaller();
  yield* assertLiveCaller(context);
  yield* assertFullAccess(context, "Approved login requires full access in default mode.");
  const { caller, scope } = context;
  if (
    !caller ||
    caller.linkOrigin ||
    scope.client ||
    (scope.runtimeModeCeiling && scope.runtimeModeCeiling !== "full-access")
  )
    return yield* denied();
  return caller.projectId;
});

const assertStillAuthorized = Effect.fn("AgentLogin.assertStillAuthorized")(function* (
  config: typeof LoginConfig.Type,
  projectId: string,
  expiresAt: number,
) {
  // Vault unlocks and IMAPS fetches may take seconds. A revocation or mode change during that wait wins.
  const updated = yield* loadConfig();
  if (
    !updated ||
    !Equal.equals(updated, config) ||
    (yield* currentProject()) !== projectId ||
    (yield* Clock.currentTimeMillis) >= expiresAt
  ) {
    return yield* denied();
  }
});

export const agentLogin = Effect.fn("AgentLogin")(
  function* (input: {
    readonly tabId: PreviewTabId;
    readonly account?: string | undefined;
    readonly field?: AgentAuthField | undefined;
  }) {
    const scope = yield* requireThreadMcpCapability("preview");
    const projectId = yield* currentProject();
    const config = yield* loadConfig();
    const broker = yield* PreviewAutomationBroker;
    const status = yield* broker.invoke<PreviewAutomationStatus>({
      scope,
      tabId: input.tabId,
      operation: "status",
      input: {},
      serverOnly: true,
    });
    const url = status.url && URL.parse(status.url);
    if (
      !url ||
      url.protocol !== "https:" ||
      status.tabId !== input.tabId ||
      status.loading ||
      status.loadError
    )
      return yield* denied();
    const targets = config
      ? loginTargets(config, projectId, url.origin, yield* Clock.currentTimeMillis)
      : [];
    if (input.account === undefined && input.field === undefined) {
      return {
        available: targets.map(({ request: { account, field } }) => ({ account, field })),
        filled: false,
      };
    }
    const matches = targets.filter(
      ({ request }) => request.account === input.account && request.field === input.field,
    );
    const target = matches[0];
    if (!config || !target || matches.length !== 1) return yield* denied();

    let filled = false;
    if (target.kind === "secret") {
      const [value] = yield* driver.read(config.vault, [target.reference]);
      yield* assertStillAuthorized(config, projectId, target.expiresAt);
      filled =
        !!value &&
        (yield* fillApprovedLogin({
          scope,
          tabId: input.tabId,
          origin: target.request.origin,
          field: target.request.field,
          selector: target.selector,
          expiresAt: target.expiresAt,
          value: Redacted.make(value),
        }).pipe(Effect.orElseSucceed(() => false)));
    } else if (target.kind === "email_otp") {
      const [username, password] = yield* driver.read(config.vault, [
        `keepassxc://${target.email.entry}#username`,
        `keepassxc://${target.email.entry}#password`,
      ]);
      const otp =
        username && password
          ? yield* readEmailOtp({
              imap: target.email,
              policy: target.emailOtp,
              username,
              password: Redacted.make(password),
              nowMs: yield* Clock.currentTimeMillis,
            })
          : undefined;
      yield* assertStillAuthorized(config, projectId, target.expiresAt);
      filled =
        !!otp &&
        (yield* fillApprovedLogin({
          scope,
          tabId: input.tabId,
          origin: target.request.origin,
          field: "email_otp",
          selector: target.selector,
          expiresAt: target.expiresAt,
          value: otp,
        }).pipe(Effect.orElseSucceed(() => false)));
    } else {
      const passkey = yield* readPasskey(config.vault, target.entry);
      yield* assertStillAuthorized(config, projectId, target.expiresAt);
      filled =
        !!passkey &&
        isValidPasskeyRpId(target.request.origin, passkey.rpId) &&
        (yield* useApprovedPasskey({
          scope,
          tabId: input.tabId,
          origin: target.request.origin,
          selector: target.selector,
          expiresAt: target.expiresAt,
          ...passkey,
        }).pipe(Effect.orElseSucceed(() => false)));
    }
    yield* Effect.logInfo(
      "Agent login",
      agentAuthAudit(target.request, filled ? "filled" : "failed"),
    );
    return { available: [], filled };
  },
  Effect.tapError(() => Effect.logInfo("Agent login", { outcome: "denied" })),
);
