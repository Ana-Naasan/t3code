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

// oxlint-disable t3code/no-untranslated-copy -- The fork settings page and its registry are English-only.
/** Register fork customizations here (see fork/README.md for the 3-step guide). */
export const FORK_TWEAKS: readonly ForkTweakDefinition[] = [
  {
    id: "phone-pairing",
    name: "Phone pairing",
    description:
      "Show Network access before creating a local-only link. Keep device-only addresses out of pairing codes.",
    author: "MohammadESteitieh",
    category: "workflow",
    defaultEnabled: true,
    specPath: "fork/tweaks/phone-pairing.md",
    touchpoints: [
      "apps/web/src/i18n/translations/",
      "apps/web/src/components/settings/ConnectionsSettings.tsx",
      "apps/web/src/components/settings/ConnectionsSettings.logic.ts",
      "apps/web/src/components/settings/AuthorizedClientsSettings.tsx",
      "apps/web/src/components/settings/AuthorizedClientsSettings.browser.test.tsx",
    ],
  },
  {
    id: "browser-completion",
    name: "Browser activity titles",
    description: "Show the result of a browser action as a short status line in chat.",
    author: "MohammadESteitieh",
    category: "ui",
    defaultEnabled: true,
    specPath: "fork/tweaks/browser-completion.md",
    touchpoints: [
      "apps/web/src/components/chat/TimelineAssistantRows.tsx",
      "apps/web/src/markdown/markdownText.ts",
      "apps/web/src/components/chat/timelineMinimapItems.test.ts",
    ],
  },
  {
    id: "chat-math",
    name: "Chat equations",
    description:
      "With Render math on, typeset equations in sent messages and standalone LaTeX displays in chat.",
    author: "MohammadESteitieh",
    category: "ui",
    defaultEnabled: true,
    specPath: "fork/tweaks/chat-math.md",
    touchpoints: [
      "apps/web/src/components/ChatMarkdown.tsx",
      "apps/web/src/markdown/wordsHast.ts",
      "apps/web/src/markdown/wordsHast.test.ts",
    ],
  },
  {
    id: "side-browser",
    name: "Dock browser previews",
    description:
      "Open agent previews in the right panel. Keep floating controls visible and leave the panel closed when dismissed.",
    author: "MohammadESteitieh",
    category: "browser",
    defaultEnabled: true,
    specPath: "fork/tweaks/side-browser.md",
    touchpoints: [
      "apps/web/src/components/preview/agentOpenedPreviews.ts",
      "apps/web/src/components/preview/ThreadPreviewMiniPlayer.tsx",
      "apps/web/src/components/preview/agentOpenedPreviews.test.ts",
    ],
  },
];

// oxlint-enable t3code/no-untranslated-copy
export type ForkTweakId = (typeof FORK_TWEAKS)[number]["id"];

export function findForkTweak(
  id: string,
  tweaks: readonly ForkTweakDefinition[] = FORK_TWEAKS,
): ForkTweakDefinition | undefined {
  return tweaks.find((tweak) => tweak.id === id);
}
