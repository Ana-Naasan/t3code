import type { DesktopAirDropState } from "@t3tools/contracts";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useGT } from "gt-react";
import { useForkTweak } from "~/fork-tweaks/store";
import { randomUUID } from "~/lib/utils";
import { toastManager } from "../ui/toast";

export function useAirDrop(input: {
  targetKey: string;
  available: boolean;
  stage: (files: File[], options: { focus: boolean }) => Promise<{ staged: number }>;
}) {
  const enabled = useForkTweak("air-drop");
  const bridge = window.desktopBridge?.airDrop;
  const available = enabled && input.available && bridge !== undefined;
  const gt = useGT();
  const [receiving, setReceiving] = useState(false);
  const owned = useRef<string | null>(null);
  const inFlight = useRef(new Set<string>());

  const stop = () => {
    const sessionId = owned.current;
    owned.current = null;
    setReceiving(false);
    if (sessionId) void bridge?.command({ action: "stop", sessionId }).catch(() => {});
  };

  const failed = () => {
    stop();
    toastManager.add({
      type: "error",
      title: gt`AirDrop reception stopped`,
      description: gt`Attach the file from Downloads. Check that T3 can access Downloads, then try again.`,
    });
  };

  const deliver = useEffectEvent(async (state: DesktopAirDropState, targetKey: string) => {
    const sessionId = owned.current;
    if (!sessionId || !bridge) return;
    if (state.sessionId !== sessionId) {
      if (state.error) failed();
      else {
        owned.current = null;
        setReceiving(false);
      }
      return;
    }
    if (!available || targetKey !== input.targetKey) return stop();
    setReceiving(true);
    for (const item of state.files) {
      if (inFlight.current.has(item.id)) continue;
      inFlight.current.add(item.id);
      const bytes = await bridge.read({ sessionId, id: item.id }).catch(() => null);
      if (owned.current !== sessionId) return;
      if (!bytes) return failed();
      const result = await input
        .stage([new File([new Uint8Array(bytes)], item.name)], { focus: false })
        .catch(() => null);
      if (owned.current !== sessionId) return;
      if (!result?.staged) return failed();
      await bridge.command({ action: "acknowledge", sessionId, id: item.id }).catch(failed);
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to native reception and cancels its pinned session when the draft or permissions change
  useEffect(() => {
    if (!available || !bridge) return;
    const targetKey = input.targetKey;
    const unsubscribe = bridge.onChange((state) => void deliver(state, targetKey));
    return () => {
      unsubscribe();
      const sessionId = owned.current;
      owned.current = null;
      setReceiving(false);
      inFlight.current.clear();
      if (sessionId) void bridge.command({ action: "stop", sessionId }).catch(() => {});
    };
  }, [available, bridge, input.targetKey]);

  const start = async () => {
    if (!available || !bridge) return;
    const sessionId = randomUUID();
    owned.current = sessionId;
    inFlight.current.clear();
    setReceiving(true);
    const result = await bridge.command({ action: "start", sessionId }).catch(() => null);
    if (owned.current !== sessionId) {
      await bridge.command({ action: "stop", sessionId }).catch(() => {});
      return;
    }
    if (!result || result.sessionId !== sessionId) return failed();
    toastManager.add({
      type: "info",
      title: gt`Ready for AirDrop`,
      description: gt`Send files to this Mac and save them to Downloads. Reception stops after two minutes or when you leave this draft.`,
    });
  };

  return { available, receiving: available && receiving, start, stop };
}
