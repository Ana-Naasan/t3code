import type { PreviewTabId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import type { CDPSession } from "playwright-core";

import type { McpThreadInvocationScope } from "../mcp/McpInvocationContext.ts";
import { PreviewAutomationBroker } from "../mcp/PreviewAutomationBroker.ts";
import { rawAsset } from "../rawAsset.ts";

interface ApprovedField {
  readonly origin: string;
  readonly expiresAt: number;
  readonly field: "username" | "password" | "totp";
  readonly selector: string;
  readonly value: Redacted.Redacted<string>;
}

const fill = rawAsset("preview/approvedLogin.raw.js");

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
