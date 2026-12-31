import type { PreviewTabId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import type { CDPSession } from "playwright-core";

import type { McpThreadInvocationScope } from "../mcp/McpInvocationContext.ts";
import { PreviewAutomationBroker } from "../mcp/PreviewAutomationBroker.ts";
import { rawAsset } from "../rawAsset.ts";
import { isValidPasskeyRpId } from "../secrets/AgentAuthPolicy.ts";

interface ApprovedField {
  readonly origin: string;
  readonly expiresAt: number;
  readonly field: "username" | "password" | "totp" | "email_otp";
  readonly selector: string;
  readonly value: Redacted.Redacted<string>;
}

interface ApprovedPasskeyInput {
  readonly origin: string;
  readonly expiresAt: number;
  readonly selector: string;
  readonly credentialId: string;
  readonly privateKey: Redacted.Redacted<string>;
  readonly rpId: string;
  readonly userHandle?: string | undefined;
  readonly userName?: string | undefined;
  readonly backupEligibility?: boolean | undefined;
  readonly backupState?: boolean | undefined;
  readonly timeoutMs?: number | undefined;
}

const fill = rawAsset("preview/approvedLogin.raw.js");
const triggerPasskey = rawAsset("preview/approvedPasskey.raw.js");

// Only the in-process browser can receive this capability. No wire input can
// construct one, and neither logging nor serializing it exposes its contents.
export class ApprovedLogin {
  readonly #input: ApprovedField;

  constructor(input: ApprovedField) {
    this.#input = input;
  }

  async apply(cdp: CDPSession): Promise<boolean> {
    const { origin, selector, field, value, expiresAt } = this.#input;
    try {
      const { frameTree } = await cdp.send("Page.getFrameTree");
      const { executionContextId } = await cdp.send("Page.createIsolatedWorld", {
        frameId: frameTree.frame.id,
      });
      const { result, exceptionDetails } = await cdp.send("Runtime.callFunctionOn", {
        executionContextId,
        functionDeclaration: fill,
        arguments: [origin, selector, field, Redacted.value(value), expiresAt].map((arg) => ({
          value: arg,
        })),
        returnByValue: true,
      });
      return !exceptionDetails && result.value === true;
    } catch {
      // Navigation destroys the world. Never propagate protocol diagnostics or retry on a new page.
      return false;
    }
  }
}

// Loads a single approved software passkey into an ephemeral CDP virtual authenticator,
// triggers the configured top-level login control, waits for one assertion, and always
// removes the authenticator before returning so private key material never lingers.
export class ApprovedPasskey {
  readonly #input: ApprovedPasskeyInput;

  constructor(input: ApprovedPasskeyInput) {
    this.#input = input;
  }

  async apply(cdp: CDPSession, deadlineBudgetMs?: number): Promise<boolean> {
    const {
      origin,
      selector,
      expiresAt,
      credentialId,
      privateKey,
      rpId,
      userHandle,
      userName,
      backupEligibility,
      backupState,
      timeoutMs = 10_000,
    } = this.#input;
    if (!isValidPasskeyRpId(origin, rpId) || !Number.isSafeInteger(expiresAt) || expiresAt <= 0) {
      return false;
    }
    let authenticatorId: string | undefined;
    let enabled = false;
    let onAsserted: ((event: { readonly authenticatorId: string }) => void) | undefined;
    let abortSignal: AbortSignal | undefined;
    let onAbort: (() => void) | undefined;
    try {
      const { frameTree } = await cdp.send("Page.getFrameTree");
      const frameUrl = URL.parse(frameTree.frame.url);
      if (!frameUrl || frameUrl.protocol !== "https:" || frameUrl.origin !== origin) {
        return false;
      }
      await cdp.send("WebAuthn.enable", { enableUI: false });
      enabled = true;
      const added = await cdp.send("WebAuthn.addVirtualAuthenticator", {
        options: {
          protocol: "ctap2",
          transport: "internal",
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      });
      authenticatorId = added.authenticatorId;
      await cdp.send("WebAuthn.addCredential", {
        authenticatorId,
        credential: {
          credentialId,
          isResidentCredential: true,
          rpId,
          privateKey: Redacted.value(privateKey),
          ...(userHandle ? { userHandle } : {}),
          ...(userName ? { userName } : {}),
          ...(backupEligibility !== undefined ? { backupEligibility } : {}),
          ...(backupState !== undefined ? { backupState } : {}),
          signCount: -1,
        },
      });

      const budget = Math.max(1, Math.min(timeoutMs, deadlineBudgetMs ?? timeoutMs));
      const signal = AbortSignal.timeout(budget);
      abortSignal = signal;
      const asserted = new Promise<boolean>((resolve) => {
        onAsserted = (event) => {
          if (event.authenticatorId === authenticatorId) resolve(true);
        };
        onAbort = () => resolve(false);
        cdp.on("WebAuthn.credentialAsserted", onAsserted);
        signal.addEventListener("abort", onAbort, { once: true });
      });

      const { executionContextId } = await cdp.send("Page.createIsolatedWorld", {
        frameId: frameTree.frame.id,
      });
      const { result, exceptionDetails } = await cdp.send("Runtime.callFunctionOn", {
        executionContextId,
        functionDeclaration: triggerPasskey,
        arguments: [origin, selector, expiresAt].map((arg) => ({ value: arg })),
        returnByValue: true,
      });
      if (exceptionDetails || result.value !== true) return false;
      return await asserted;
    } catch {
      return false;
    } finally {
      if (abortSignal && onAbort) abortSignal.removeEventListener("abort", onAbort);
      if (onAsserted) cdp.off("WebAuthn.credentialAsserted", onAsserted);
      if (authenticatorId) {
        await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId }).catch(() => {});
      }
      if (enabled) {
        await cdp.send("WebAuthn.disable").catch(() => {});
      }
    }
  }
}

export const fillApprovedLogin = Effect.fn("ApprovedLogin.fill")(function* ({
  scope,
  tabId,
  ...field
}: ApprovedField & {
  readonly scope: McpThreadInvocationScope;
  readonly tabId: PreviewTabId;
}) {
  const broker = yield* PreviewAutomationBroker;
  const result = yield* broker.invoke<unknown>({
    scope,
    tabId,
    operation: "type",
    serverOnly: true,
    input: new ApprovedLogin(field),
  });
  return result === true;
});

export const useApprovedPasskey = Effect.fn("ApprovedLogin.passkey")(function* ({
  scope,
  tabId,
  ...passkey
}: ApprovedPasskeyInput & {
  readonly scope: McpThreadInvocationScope;
  readonly tabId: PreviewTabId;
}) {
  const broker = yield* PreviewAutomationBroker;
  const result = yield* broker.invoke<unknown>({
    scope,
    tabId,
    operation: "type",
    serverOnly: true,
    input: new ApprovedPasskey(passkey),
  });
  return result === true;
});
