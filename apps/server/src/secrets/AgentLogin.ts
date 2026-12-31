import {
  OrchestratorMcpFailure,
  type PreviewAutomationStatus,
  type PreviewTabId,
} from "@t3tools/contracts";
import { driver } from "@t3tools/secret-provider-keepassxc/server/driver";
import {
  KeePassXCSecretProviderConfig,
  definition,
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
import { fillApprovedLogin } from "../preview/ApprovedLogin.ts";
import {
  AgentAuthGrant,
  type AgentAuthField,
  agentAuthAudit,
  authorizeAgentAuth,
} from "./AgentAuthPolicy.ts";

const selector = Schema.optional(
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
);
const LoginConfig = Schema.Struct({
  vault: KeePassXCSecretProviderConfig,
  grants: Schema.Array(
    Schema.Struct({
      ...AgentAuthGrant.fields,
      entry: Schema.String,
      selectors: Schema.Struct({ username: selector, password: selector, totp: selector }),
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

function loginTargets(
  config: typeof LoginConfig.Type,
  projectId: string,
  origin: string,
  now: number,
) {
  return config.grants.flatMap((grant) =>
    grant.fields.flatMap((field) => {
      const request = { projectId, origin, account: grant.account, field };
      const reference = `keepassxc://${grant.entry}#${field}`;
      const target = grant.selectors[field];
      return target &&
        definition.isReference(reference) &&
        authorizeAgentAuth([grant], request, now)
        ? [{ request, reference, selector: target, expiresAt: grant.expiresAt }]
        : [];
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
    const { request, reference, selector, expiresAt } = target;
    const [value] = yield* driver.read(config.vault, [reference]);
    // The vault may take seconds to unlock. A revocation or mode change during that wait wins.
    const updated = yield* loadConfig();
    if (
      !updated ||
      !Equal.equals(updated, config) ||
      (yield* currentProject()) !== projectId ||
      (yield* Clock.currentTimeMillis) >= expiresAt
    )
      return yield* denied();
    const filled =
      !!value &&
      (yield* fillApprovedLogin({
        scope,
        tabId: input.tabId,
        origin: request.origin,
        field: request.field,
        selector,
        expiresAt,
        value: Redacted.make(value),
      }).pipe(Effect.orElseSucceed(() => false)));
    yield* Effect.logInfo("Agent login", agentAuthAudit(request, filled ? "filled" : "failed"));
    return { available: [], filled };
  },
  Effect.tapError(() => Effect.logInfo("Agent login", { outcome: "denied" })),
);
