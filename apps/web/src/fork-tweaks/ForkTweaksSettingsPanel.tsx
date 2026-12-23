// oxlint-disable t3code/no-untranslated-copy -- Fork-only settings page stays English-only to avoid upstream i18n catalog conflicts.
import { PuzzleIcon, RotateCcwIcon } from "lucide-react";

import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "../components/settings/settingsLayout";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Switch } from "../components/ui/switch";
import type { ForkTweakDefinition } from "./registry";
import { useForkTweaks } from "./store";

function ForkTweakRow({
  tweak,
  enabled,
  isOverridden,
  onToggle,
  onReset,
}: {
  readonly tweak: ForkTweakDefinition;
  readonly enabled: boolean;
  readonly isOverridden: boolean;
  readonly onToggle: (enabled: boolean) => void;
  readonly onReset: () => void;
}) {
  return (
    <SettingsRow
      id={`fork-tweak-${tweak.id}`}
      title={
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <span>{tweak.name}</span>
          <Badge variant="outline">@{tweak.author}</Badge>
          <Badge variant="secondary">{tweak.category}</Badge>
          {isOverridden ? <Badge variant="info">Custom</Badge> : null}
        </span>
      }
      description={
        <span className="block space-y-1">
          <span className="block">{tweak.description}</span>
          <span className="block font-mono text-2xs text-muted-foreground/80">
            {tweak.specPath} · default {tweak.defaultEnabled ? "on" : "off"} ·{" "}
            {tweak.touchpoints.length}{" "}
            {tweak.touchpoints.length === 1 ? "touchpoint" : "touchpoints"}
          </span>
        </span>
      }
      resetAction={
        isOverridden ? (
          <SettingResetButton ariaLabel={`Reset ${tweak.name} to default`} onClick={onReset} />
        ) : null
      }
      control={
        <Switch
          checked={enabled}
          onCheckedChange={(checked) => onToggle(Boolean(checked))}
          aria-label={tweak.name}
        />
      }
    />
  );
}

export function ForkTweaksSettingsPanel() {
  const { tweaks, overrides, isEnabled, setEnabled, resetTweak, resetAll } = useForkTweaks();
  const overrideCount = Object.keys(overrides).length;

  return (
    <SettingsPageContainer>
      <SettingsSection
        id="fork-tweaks"
        icon={<PuzzleIcon className="size-4 text-muted-foreground" />}
        title="Fork Tweaks"
        description="Per-device runtime toggles for Ana-Naasan/t3code customizations. Turning a tweak off restores upstream T3 Code behavior."
        headerAction={
          overrideCount > 0 ? (
            <Button size="xs" variant="ghost" onClick={resetAll}>
              <RotateCcwIcon className="size-3.5" />
              <span>Reset all ({overrideCount})</span>
            </Button>
          ) : null
        }
      >
        {tweaks.length === 0 ? (
          <SettingsRow
            title="No tweaks registered yet"
            description={
              <span className="block space-y-1">
                <span className="block">
                  Add tweaks in{" "}
                  <code className="font-mono text-xs">apps/web/src/fork-tweaks/registry.ts</code>{" "}
                  and document their intent in{" "}
                  <code className="font-mono text-xs">fork/tweaks/&lt;id&gt;.md</code>.
                </span>
                <span className="block">
                  See <code className="font-mono text-xs">fork/README.md</code> for the 3-step
                  guide.
                </span>
              </span>
            }
          />
        ) : (
          tweaks.map((tweak) => (
            <ForkTweakRow
              key={tweak.id}
              tweak={tweak}
              enabled={isEnabled(tweak.id)}
              isOverridden={tweak.id in overrides}
              onToggle={(checked) => setEnabled(tweak.id, checked)}
              onReset={() => resetTweak(tweak.id)}
            />
          ))
        )}
      </SettingsSection>
    </SettingsPageContainer>
  );
}
