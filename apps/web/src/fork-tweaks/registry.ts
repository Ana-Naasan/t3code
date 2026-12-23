export type ForkTweakCategory = "ui" | "browser" | "editor" | "workflow" | "other";

export type ForkTweakAuthor = "MohammadESteitieh" | "B2707" | "HamzaAlsarakbi" | (string & {});

export interface ForkTweakDefinition {
  /** Stable kebab-case identifier persisted in localStorage. */
  readonly id: string;
  /** Short display title shown in Settings -> Fork Tweaks. */
  readonly name: string;
  /** Concise explanation of what changes when enabled. */
  readonly description: string;
  /** GitHub handle of the collaborator who owns this tweak. */
  readonly author: ForkTweakAuthor;
  readonly category: ForkTweakCategory;
  /** Default state for users who have not explicitly toggled this tweak. */
  readonly defaultEnabled: boolean;
  /** Relative path to the intent spec read by the upstream consolidation agent. */
  readonly specPath: string;
  /** Repo-relative paths used to flag upstream semantic overlaps during weekly syncs. */
  readonly touchpoints: readonly string[];
}

/** Core upstream files minimally patched to mount the Fork Tweaks UI itself. */
export const FORK_CORE_TOUCHPOINTS: readonly string[] = [
  "apps/web/src/components/settings/settingsSearch.ts",
  "apps/web/src/components/settings/SettingsSidebarNav.tsx",
  "apps/web/src/components/settings/SettingsScopeSentence.tsx",
  "apps/web/src/routeTree.gen.ts",
];

/** Register fork customizations here (see fork/README.md for the 3-step guide). */
export const FORK_TWEAKS: readonly ForkTweakDefinition[] = [];

export type ForkTweakId = (typeof FORK_TWEAKS)[number]["id"];

export function findForkTweak(
  id: string,
  tweaks: readonly ForkTweakDefinition[] = FORK_TWEAKS,
): ForkTweakDefinition | undefined {
  return tweaks.find((tweak) => tweak.id === id);
}
