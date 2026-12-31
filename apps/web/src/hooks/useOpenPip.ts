// FORK:BEGIN pip
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { threadContextRecord } from "@t3tools/shared/composerContextReferences";
import { isPipThread, pipEnvironmentId } from "@t3tools/shared/pip";
import { useRouter } from "@tanstack/react-router";
import { isThreadPoppedOut } from "~/threadPopoutStore";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useForkTweak } from "~/fork-tweaks/store";
import { readThreadShell, useQuietThreadShellSelector } from "~/state/entities";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentScope } from "~/state/session";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { buildThreadRouteParams } from "~/threadRoutes";
import { useThreadRouteTarget } from "./useThreadRouteTarget";

const loadPipDialog = () => import("~/components/chat/PipDialog");

// The palette and sidebar mount separate hooks but share one navigation destination.
const latestLaunch = new WeakMap<object, symbol>();

export function useOpenPip() {
  const enabled = useForkTweak("pip");
  const router = useRouter();
  const route = useThreadRouteTarget();
  const source = route?.kind === "server" ? route.threadRef : null;
  const draftEnvironment = useComposerDraftStore((store) =>
    route?.kind === "draft" ? store.getDraftSession(route.draftId)?.environmentId : undefined,
  );
  const active = useQuietThreadShellSelector(enabled ? source : null, (thread) =>
    thread ? isPipThread(thread) : null,
  );
  const primary = usePrimaryEnvironmentId();
  const { environments } = useEnvironments();
  const available = environments.filter(
    (entry) => entry.connection.phase === "connected" && entry.serverConfig?.scratchWorkspaceRoot,
  );
  const environmentId = pipEnvironmentId(
    source?.environmentId ?? draftEnvironment,
    available.map((entry) => entry.environmentId),
    primary,
  );
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const open = useAtomCommand(threadEnvironment.openPip);
  if (!enabled || !canOperate || !environmentId || (route?.kind === "draft" && !draftEnvironment))
    return null;
  const launch = async (withSource = false) => {
    const before = router.state.location;
    const token = Symbol();
    latestLaunch.set(router, token);
    const unsubscribe = router.history.subscribe(() => {
      if (latestLaunch.get(router) === token) latestLaunch.delete(router);
    });
    const perform = async () => {
      const isCurrent = () =>
        latestLaunch.get(router) === token &&
        router.state.location.href === before.href &&
        router.state.location.state.__TSR_key === before.state.__TSR_key;
      if (active && source && !isThreadPoppedOut(source)) {
        const { showPipQuestions } = await loadPipDialog();
        if (isCurrent()) showPipQuestions(source);
        return;
      }
      const result = await open({ environmentId, input: { source: "web" } });
      if (result._tag === "Failure" || !isCurrent()) return;
      const ref = scopeThreadRef(environmentId, result.value);
      if (withSource && source) {
        const thread = readThreadShell(source);
        if (thread && !isPipThread(thread)) {
          const { showPipDialog } = await loadPipDialog();
          if (!isCurrent()) return;
          useComposerDraftStore
            .getState()
            .addThreadContexts(ref, [threadContextRecord(source, thread.title)]);
          if (!isThreadPoppedOut(source)) {
            showPipDialog(source, ref);
            return;
          }
        }
      }
      await router.navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(ref),
      });
    };
    return perform().finally(unsubscribe);
  };
  return { active, launch };
}
// FORK:END pip
