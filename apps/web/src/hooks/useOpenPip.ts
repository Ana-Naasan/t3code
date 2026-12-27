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
import { useThreadRouteRef } from "./useThreadRouteTarget";

const loadPipDialog = () => import("~/components/chat/PipDialog");

export function useOpenPip() {
  const enabled = useForkTweak("pip");
  const router = useRouter();
  const source = useThreadRouteRef();
  const active = useQuietThreadShellSelector(enabled ? source : null, (thread) =>
    thread ? isPipThread(thread) : null,
  );
  const primary = usePrimaryEnvironmentId();
  const { environments } = useEnvironments();
  const available = environments.filter(
    (entry) => entry.connection.phase === "connected" && entry.serverConfig?.scratchWorkspaceRoot,
  );
  const environmentId = pipEnvironmentId(
    source?.environmentId,
    available.map((entry) => entry.environmentId),
    primary,
  );
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const open = useAtomCommand(threadEnvironment.openPip);
  if (!enabled || !canOperate || !environmentId) return null;
  const launch = async (withSource = false) => {
    const before = router.state.location.href;
    if (active && source && !isThreadPoppedOut(source)) {
      const { showPipQuestions } = await loadPipDialog();
      if (router.state.location.href === before) showPipQuestions(source);
      return;
    }
    const result = await open({ environmentId, input: { source: "web" } });
    if (result._tag === "Failure" || router.state.location.href !== before) return;
    const ref = scopeThreadRef(environmentId, result.value);
    if (withSource && source) {
      const thread = readThreadShell(source);
      if (thread && !isPipThread(thread)) {
        const { showPipDialog } = await loadPipDialog();
        if (router.state.location.href !== before) return;
        useComposerDraftStore
          .getState()
          .addThreadContexts(ref, [threadContextRecord(source, thread.title)]);
        if (!isThreadPoppedOut(source)) {
          showPipDialog(source, ref);
          return;
        }
      }
    }
    await router.navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
  };
  return { active, launch };
}
// FORK:END pip
