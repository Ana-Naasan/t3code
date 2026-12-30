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
  // FORK:BEGIN todo-board
  {
    id: "todo-board",
    name: "To-do board",
    description: "Show deferred work by project under project scripts in Thread details.",
    author: "MohammadESteitieh",
    category: "workflow",
    defaultEnabled: true,
    specPath: "fork/tweaks/todo-board.md",
    touchpoints: [
      "apps/web/src/components/chat/ThreadDetailsPanel.tsx",
      "apps/web/src/components/chat/ThreadDetailsCard.tsx",
      "apps/web/src/components/chat/TodoBoard.tsx",
      "apps/server/src/todos.ts",
      "packages/provider-core/src/server/orchestrationInstructions.ts",
    ],
  },
  // FORK:END todo-board
  // FORK:BEGIN resource-warnings
  {
    id: "resource-warnings",
    name: "Send warnings to a thread",
    description: "Start a repair thread on the machine showing a resource warning.",
    author: "MohammadESteitieh",
    category: "workflow",
    defaultEnabled: true,
    specPath: "fork/tweaks/resource-warnings.md",
    touchpoints: [
      "apps/web/src/components/sidebar/SidebarHostPressureWarning.tsx",
      "apps/mobile/src/features/home/HostPressurePill.tsx",
      "apps/mobile-nitro/src/features/home/HostPressurePill.tsx",
      "packages/client-runtime/src/operations/hostPressureThread.ts",
      "packages/client-runtime/src/state/threadCommands.ts",
      "apps/web/src/i18n/translations/",
      "apps/mobile/src/i18n/translations/",
    ],
  },
  // FORK:END resource-warnings
  {
    id: "air-drop",
    name: "AirDrop into a draft",
    description: "Receive AirDrop files for two minutes from the attachment menu on macOS.",
    author: "MohammadESteitieh",
    category: "workflow",
    defaultEnabled: true,
    specPath: "fork/tweaks/air-drop.md",
    touchpoints: [
      "apps/desktop/src/airDrop/",
      "apps/desktop/src/ipc/",
      "apps/desktop/src/preload.ts",
      "packages/contracts/src/ipc.ts",
      "apps/web/src/components/chat/useAirDrop.ts",
      "apps/web/src/components/chat/ChatComposer.tsx",
      "apps/web/src/components/chat/ComposerAttachmentStrip.tsx",
    ],
  },
  // FORK:BEGIN smart-stash
  {
    id: "smart-stash",
    name: "Smart stash",
    description: "Show reusable saved prompts above the composer.",
    author: "MohammadESteitieh",
    category: "workflow",
    defaultEnabled: true,
    specPath: "fork/tweaks/smart-stash.md",
    touchpoints: [
      "apps/web/src/components/chat/ChatComposer.tsx",
      "apps/web/src/promptStashStore.ts",
      "apps/mobile/src/persistence/mobile-preferences.ts",
      "apps/mobile/src/features/settings/SettingsKeyboardRouteScreen.tsx",
      "apps/mobile/src/features/threads/ThreadComposer.tsx",
      "apps/mobile-nitro/src/state/preferences.logic.ts",
      "apps/mobile-nitro/src/features/settings/PreferencePages.tsx",
      "apps/mobile-nitro/src/features/thread/Composer.tsx",
      "packages/client-runtime/src/smartStash.ts",
    ],
  },
  // FORK:END smart-stash
  {
    id: "pip",
    name: "Pip",
    description:
      "Show a shortcut to a persistent assistant that finds and follows up on work across T3 projects on this machine.",
    author: "MohammadESteitieh",
    category: "workflow",
    defaultEnabled: true,
    specPath: "fork/tweaks/pip.md",
    touchpoints: [
      "apps/web/src/components/Sidebar.tsx",
      "apps/web/src/components/sidebar/PipShortcut.tsx",
      "apps/web/src/components/sidebar/pipThreads.ts",
      "apps/web/src/components/ChatView.tsx",
      "apps/web/src/components/chat/PipDialog.tsx",
      "apps/web/src/components/chat/MessagesTimeline.tsx",
      "apps/web/src/assets/pip.svg",
      "apps/web/src/i18n/translations/",
      "apps/mobile/src/i18n/translations/",
      "apps/web/src/hooks/useOpenPip.ts",
      "apps/web/src/components/CommandPalette.tsx",
      "apps/mobile/src/features/keyboard/CommandPalette.tsx",
      "apps/mobile-nitro/src/features/keyboard/CommandPalette.tsx",
      "apps/server/src/orchestration-v2/ProviderTurnStartService.ts",
      "apps/server/src/orchestration-v2/pip.ts",
      "apps/server/src/orchestration-v2/ThreadLaunchService.ts",
      "apps/server/src/orchestration-v2/ThreadLaunchService.test.ts",
      "apps/server/src/mcp/OrchestratorMcpService.ts",
      "apps/server/src/mcp/OrchestratorMcpService.test.ts",
      "apps/server/src/mcp/toolkits/thread/handlers.ts",
      "packages/client-runtime/src/operations/pip.ts",
      "packages/client-runtime/src/state/orchestration.ts",
      "packages/client-runtime/src/state/pipReplies.ts",
      "packages/client-runtime/src/state/pipReplies.test.ts",
      "packages/client-runtime/src/state/threadCommands.ts",
      "packages/shared/package.json",
      "packages/shared/src/pip.ts",
    ],
  },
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
