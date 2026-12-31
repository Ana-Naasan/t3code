import * as Schema from "effect/Schema";

export const AgentAuthField = Schema.Literals([
  "username",
  "password",
  "totp",
  "email_otp",
  "passkey",
]);
export type AgentAuthField = typeof AgentAuthField.Type;

const Identifier = Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9._:-]{1,128}$/u));
const Origin = Schema.String.check(
  Schema.makeFilter((value) => {
    const url = URL.parse(value);
    return url?.protocol === "https:" && url.origin === value && !url.hostname.includes("*");
  }),
);

const scope = { projectId: Identifier, account: Identifier, origin: Origin };
const AgentAuthRequest = Schema.Struct({ ...scope, field: AgentAuthField });
export type AgentAuthRequest = typeof AgentAuthRequest.Type;

export const AgentAuthGrant = Schema.Struct({
  ...scope,
  fields: Schema.Array(AgentAuthField),
  expiresAt: Schema.Int.check(Schema.isGreaterThan(0)),
});
export type AgentAuthGrant = typeof AgentAuthGrant.Type;

const validGrants = Schema.is(Schema.Array(AgentAuthGrant));
const validRequest = Schema.is(AgentAuthRequest);

// One grant must cover the entire request. Combining permissions across entries changes the scope.
export function authorizeAgentAuth(
  grants: unknown,
  request: AgentAuthRequest,
  now: number,
): boolean {
  return (
    Number.isSafeInteger(now) &&
    now >= 0 &&
    validRequest(request) &&
    validGrants(grants) &&
    grants.some(
      (grant) =>
        grant.projectId === request.projectId &&
        grant.account === request.account &&
        grant.origin === request.origin &&
        grant.fields.includes(request.field) &&
        now < grant.expiresAt,
    )
  );
}

export function isValidPasskeyRpId(origin: string, rpId: string): boolean {
  const url = URL.parse(origin);
  if (!url || url.protocol !== "https:" || url.origin !== origin) return false;
  const hostname = url.hostname.toLowerCase();
  if (!hostname || hostname.startsWith("[")) return false;
  if (
    !rpId ||
    rpId.length > 253 ||
    rpId !== rpId.toLowerCase() ||
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/.test(rpId)
  )
    return false;
  // Reject IPv4 literals as RP IDs.
  if (/^\d+(?:\.\d+)*$/.test(rpId)) return false;
  return hostname === rpId || (rpId.includes(".") && hostname.endsWith(`.${rpId}`));
}

export function agentAuthAudit(request: AgentAuthRequest, outcome: "denied" | "failed" | "filled") {
  // Denied input may be arbitrary agent text. Never log request bodies, URLs, or references.
  if (!validRequest(request) || outcome === "denied") return { outcome };
  const { projectId, account, origin, field } = request;
  return { outcome, projectId, account, origin, field };
}
