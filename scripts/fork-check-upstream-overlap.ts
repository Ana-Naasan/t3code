#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- Lightweight fork sync utility run directly by Node in CI and locally.
import * as NodeChildProcess from "node:child_process";
import * as NodePath from "node:path";
import {
  FORK_CORE_TOUCHPOINTS,
  FORK_TWEAKS,
  type ForkTweakDefinition,
} from "../apps/web/src/fork-tweaks/registry.ts";

interface TweakOverlap {
  readonly tweak: ForkTweakDefinition;
  readonly matchedFiles: readonly string[];
}

interface OverlapReport {
  readonly baseRef: string;
  readonly headRef: string;
  readonly upstreamCommitCount: number;
  readonly changedFileCount: number;
  readonly coreOverlaps: readonly string[];
  readonly tweakOverlaps: readonly TweakOverlap[];
  readonly needsConsolidation: boolean;
}

const REPO_ROOT = NodePath.resolve(import.meta.dirname, "..");

function runGit(args: readonly string[]): string {
  const result = NodeChildProcess.spawnSync("git", args, {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr || result.stdout}`);
  }
  return result.stdout.trim();
}

function matchesTouchpoint(changedFile: string, touchpoint: string): boolean {
  const normalized = touchpoint.replace(/^\.\//, "");
  if (normalized.endsWith("/")) {
    return changedFile.startsWith(normalized);
  }
  return changedFile === normalized || changedFile.startsWith(`${normalized}/`);
}

function buildReport(baseRef: string, headRef: string): OverlapReport {
  const commitCountRaw = runGit(["rev-list", "--count", `${baseRef}..${headRef}`]);
  const upstreamCommitCount = Number.parseInt(commitCountRaw, 10) || 0;

  const changedRaw = runGit(["diff", "--name-only", `${baseRef}...${headRef}`]);
  const changedFiles = changedRaw ? changedRaw.split("\n").filter(Boolean) : [];

  const coreOverlaps = changedFiles.filter((file) =>
    FORK_CORE_TOUCHPOINTS.some((tp) => matchesTouchpoint(file, tp)),
  );

  const tweakOverlaps: TweakOverlap[] = [];
  for (const tweak of FORK_TWEAKS) {
    const matchedFiles = changedFiles.filter((file) =>
      tweak.touchpoints.some((tp) => matchesTouchpoint(file, tp)),
    );
    if (matchedFiles.length > 0) {
      tweakOverlaps.push({ tweak, matchedFiles });
    }
  }

  return {
    baseRef,
    headRef,
    upstreamCommitCount,
    changedFileCount: changedFiles.length,
    coreOverlaps,
    tweakOverlaps,
    needsConsolidation: coreOverlaps.length > 0 || tweakOverlaps.length > 0,
  };
}

function formatMarkdown(report: OverlapReport): string {
  const lines: string[] = [
    `### Upstream Overlap Summary (\`${report.baseRef}\` → \`${report.headRef}\`)`,
    "",
    `- **Upstream commits:** ${report.upstreamCommitCount}`,
    `- **Files changed upstream:** ${report.changedFileCount}`,
    `- **Registered fork tweaks:** ${FORK_TWEAKS.length}`,
    `- **Needs semantic consolidation review:** ${report.needsConsolidation ? "**Yes**" : "No overlap detected"}`,
    "",
  ];

  if (report.coreOverlaps.length > 0) {
    lines.push("#### Fork Core Touchpoint Overlaps");
    for (const file of report.coreOverlaps) {
      lines.push(`- \`${file}\``);
    }
    lines.push("");
  }

  if (report.tweakOverlaps.length > 0) {
    lines.push("#### Fork Tweak Touchpoint Overlaps");
    for (const { tweak, matchedFiles } of report.tweakOverlaps) {
      lines.push(
        `- **${tweak.name}** (\`${tweak.id}\`, @${tweak.author}) — spec: \`${tweak.specPath}\``,
      );
      for (const file of matchedFiles.slice(0, 10)) {
        lines.push(`  - \`${file}\``);
      }
      if (matchedFiles.length > 10) {
        lines.push(`  - *(and ${matchedFiles.length - 10} more files)*`);
      }
    }
    lines.push("");
  }

  return lines.join("\n");
}

const args = process.argv.slice(2);
const flags = new Set(args.filter((arg) => arg.startsWith("--")));
const positional = args.filter((arg) => !arg.startsWith("--"));

const baseRef = positional[0] ?? "origin/main";
const headRef = positional[1] ?? "upstream-main";

const report = buildReport(baseRef, headRef);

if (flags.has("--json")) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(formatMarkdown(report));
}
