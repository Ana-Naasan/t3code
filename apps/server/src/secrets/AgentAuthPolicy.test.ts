import { assert, it } from "@effect/vitest";

import {
  type AgentAuthGrant,
  agentAuthAudit,
  authorizeAgentAuth,
  isValidPasskeyRpId,
} from "./AgentAuthPolicy.ts";

const scope = { projectId: "p1", account: "ci", origin: "https://login.example.org" };
const request = { ...scope, field: "totp" } as const;
const grant: AgentAuthGrant = { ...scope, fields: ["totp"], expiresAt: 100 };

it("requires a single matching grant, including the field and the exclusive expiry", () => {
  const mismatches: ReadonlyArray<Partial<AgentAuthGrant>> = [
    { projectId: "p2" },
    { account: "admin" },
    { origin: "https://sub.login.example.org" },
    { origin: "https://login.example.org:444" },
    { fields: ["username", "password"] },
    { expiresAt: 99 },
  ];
  const others = mismatches.map((part) => ({ ...grant, ...part }));
  assert.isFalse(authorizeAgentAuth(others, request, 99));
  assert.isTrue(authorizeAgentAuth([...others, grant], request, 99));
  assert.isFalse(authorizeAgentAuth([...others, grant], request, 100));
});

it("fails closed on malformed policy or invalid clock, even alongside a matching grant", () => {
  for (const grants of [
    null,
    [],
    [grant, { ...grant, fields: "totp" }],
    [grant, { ...grant, expiresAt: "100" }],
    [grant, { ...grant, expiresAt: Infinity }],
  ]) {
    assert.isFalse(authorizeAgentAuth(grants, request, 99));
  }
  for (const now of [-1, NaN, 0.5]) assert.isFalse(authorizeAgentAuth([grant], request, now));
});

it("rejects matching strings that fail the exact HTTPS origin requirement", () => {
  for (const origin of [
    "http://login.example.org",
    "https://*.example.org",
    "https://login.example.org/path",
    "https://user:token@login.example.org",
    "blob:https://login.example.org/id",
  ]) {
    assert.isFalse(authorizeAgentAuth([{ ...grant, origin }], { ...request, origin }, 99));
  }
});

it("keeps denied input and additional properties out of the audit event", () => {
  const extra = { ...request, reference: "private", secret: "123456" };
  assert.deepEqual(agentAuthAudit(extra, "filled"), { ...request, outcome: "filled" });
  assert.deepEqual(agentAuthAudit(extra, "denied"), { outcome: "denied" });
});

it("authorizes email_otp and passkey fields with the same single-grant rules", () => {
  for (const field of ["email_otp", "passkey"] as const) {
    assert.isFalse(authorizeAgentAuth([grant], { ...scope, field }, 99));
    assert.isTrue(
      authorizeAgentAuth([{ ...scope, fields: [field], expiresAt: 100 }], { ...scope, field }, 99),
    );
    assert.isFalse(
      authorizeAgentAuth([{ ...scope, fields: [field], expiresAt: 100 }], { ...scope, field }, 100),
    );
  }
});

it("validates passkey RP IDs against exact HTTPS origins and parent domains only", () => {
  assert.isTrue(isValidPasskeyRpId("https://login.example.org", "login.example.org"));
  assert.isTrue(isValidPasskeyRpId("https://login.example.org", "example.org"));
  assert.isTrue(isValidPasskeyRpId("https://login.example.org:8443", "example.org"));
  assert.isFalse(isValidPasskeyRpId("http://login.example.org", "example.org"));
  assert.isFalse(isValidPasskeyRpId("https://login.example.org", "org"));
  assert.isFalse(isValidPasskeyRpId("https://login.example.org", "other.org"));
  assert.isFalse(isValidPasskeyRpId("https://notexample.org", "example.org"));
  assert.isFalse(isValidPasskeyRpId("https://login.example.org", "Example.org"));
  assert.isFalse(isValidPasskeyRpId("https://127.0.0.1", "127.0.0.1"));
});
