// Run from the repository root with Node 26, Lean 4.36 and Chromium installed.
import * as NodeChildProcess from "node:child_process";
import * as NodeUtil from "node:util";
import * as NodeAssert from "node:assert";
import { authorizeAgentAuth } from "../apps/server/src/secrets/AgentAuthPolicy.ts";

const run = NodeUtil.promisify(NodeChildProcess.execFile);
async function verifyPolicy() {
  const { stdout } = await run("lean", [
    "+leanprover/lean4:v4.36.0",
    "--run",
    "apps/server/src/secrets/AgentAuthPolicy.lean",
  ]);
  const decisions = stdout.trim().split(/\r?\n/);
  const request = { projectId: "p", account: "ci", origin: "https://e.test", field: "totp" };
  const grants = Array.from({ length: 32 }, (_, i) => ({
    projectId: i & 1 ? "p" : "p2",
    account: i & 2 ? "ci" : "other",
    origin: i & 4 ? request.origin : "https://e.test:444",
    fields: [i & 8 ? "totp" : "password"],
    expiresAt: i & 16 ? 100 : 99,
  }));
  let index = 0;
  for (const first of grants) {
    for (const second of grants) {
      for (const now of [98, 99, 100]) {
        const result = authorizeAgentAuth([first, second], request, now);
        NodeAssert.strictEqual(
          String(result),
          decisions[index],
          `Policy mismatch at case ${index}`,
        );
        index++;
      }
    }
  }
  NodeAssert.strictEqual(index, decisions.length);
  console.log(`Lean proof checked. All ${index} decisions match TypeScript.`);
}

const results = await Promise.allSettled([
  verifyPolicy(),
  run("node_modules/.bin/vp", [
    "test",
    "run",
    "--maxWorkers=2",
    "apps/server/src/secrets/AgentAuthPolicy.test.ts",
    "apps/server/src/mcp/toolkits/preview",
    "apps/server/src/mcp/McpHttpServer.test.ts",
    "apps/server/src/mcp/PreviewAutomationBroker.test.ts",
    "apps/server/src/preview/ServerBrowserPage.test.ts",
    "packages/secret-provider-core/src/server/SecretResolver.test.ts",
    "packages/secret-provider-keepassxc/src/server/driver.test.ts",
  ]).then(({ stdout }) => console.log(stdout)),
]);
const failures = results.filter((result) => result.status === "rejected");
if (failures.length)
  throw new AggregateError(
    failures.map((result) => result.reason),
    "Agent login verification failed",
  );
