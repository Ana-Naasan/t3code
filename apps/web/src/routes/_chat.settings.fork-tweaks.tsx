import { createFileRoute } from "@tanstack/react-router";

import { ForkTweaksSettingsPanel } from "../fork-tweaks/ForkTweaksSettingsPanel";

export const Route = createFileRoute("/_chat/settings/fork-tweaks")({
  component: ForkTweaksSettingsPanel,
});
