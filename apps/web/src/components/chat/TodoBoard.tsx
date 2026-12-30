import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { atomCommandFailureMessage } from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ProjectId,
  type ThreadId,
  type TodoItem,
} from "@t3tools/contracts";
import { useRouter } from "@tanstack/react-router";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import { useProjects } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { msg, useGT, useMessages } from "gt-react";
import { ListTodoIcon, ArrowUpRightIcon, ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { useState } from "react";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { Button } from "../ui/button";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import { toastManager } from "../ui/toast";

export function TodoBoard({
  environmentId,
  activeProjectId,
  scratchWorkspaceRoot,
}: {
  environmentId: EnvironmentId;
  activeProjectId: ProjectId;
  scratchWorkspaceRoot: string | null | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const [history, setHistory] = useState(false);
  const projects = useProjects().filter((project) => project.environmentId === environmentId);
  const scratch = projects.find((project) => isScratchProject(project, scratchWorkspaceRoot));
  return (
    <section aria-label={gt`To-do board`} className="mt-2 min-w-0 border-t border-border/65 pt-2">
      <div className="flex items-center justify-between gap-1 ps-2.5 pe-1">
        <h3 className="flex min-w-0 items-center gap-2 text-sm font-medium">
          <ListTodoIcon aria-hidden className="size-4 text-muted-foreground" />
          {history ? gt`Started and done` : gt`To-do`}
        </h3>
        <ThreadDetailsControl part="meta" onClick={() => setHistory(!history)}>
          {history ? gt`Back to open` : gt`History`}
        </ThreadDetailsControl>
      </div>
      <div
        data-todo-groups
        className="mt-1 max-h-[min(45vh,28rem)] overflow-y-auto overscroll-contain"
      >
        <TodoGroup
          key={environmentId}
          environmentId={environmentId}
          projectId={scratch?.id}
          title={m(msg("General"))}
          history={history}
          defaultOpen
        />
        {projects
          .filter((project) => project !== scratch)
          .map((project) => (
            <TodoGroup
              key={project.id}
              environmentId={environmentId}
              projectId={project.id}
              title={project.title}
              history={history}
              defaultOpen={project.id === activeProjectId}
            />
          ))}
      </div>
    </section>
  );
}

function TodoGroup({
  environmentId,
  projectId,
  title,
  history,
  defaultOpen,
}: {
  environmentId: EnvironmentId;
  projectId: ProjectId | undefined;
  title: string;
  history: boolean;
  defaultOpen: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const router = useRouter();
  const [open, setOpen] = useState(defaultOpen);
  const [busy, setBusy] = useState<string | null>(null);
  const permitted = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const result = useEnvironmentQuery(
    projectId ? serverEnvironment.todosLive({ environmentId, input: { projectId } }) : null,
  );
  const items = projectId ? result.data?.items : [];
  const visible = items?.filter((item) => (item.status !== "open") === history);
  const send = useAtomCommand(threadEnvironment.startTodo, { reportFailure: false });
  const update = useAtomCommand(serverEnvironment.updateTodo, { label: "update to-do" });
  function visit(threadId: ThreadId) {
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(environmentId, threadId)),
    });
  }
  async function start(item: TodoItem) {
    if (!config || busy) return;
    const before = router.state.location.href;
    setBusy(item.id);
    const launched = await send({ environmentId, input: { source: "web", item, config } });
    setBusy(null);
    if (launched._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: gt`Could not start thread`,
        description: atomCommandFailureMessage(launched, m),
      });
      return;
    }
    if (!launched.value.recorded)
      toastManager.add({ type: "error", title: gt`Thread started, but the to-do is still open.` });
    if (router.state.location.href === before) visit(launched.value.threadId);
  }
  return (
    <div>
      <ThreadDetailsControl aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? (
          <ChevronDownIcon aria-hidden className="size-3.5 text-muted-foreground" />
        ) : (
          <ChevronRightIcon aria-hidden className="size-3.5 text-muted-foreground" />
        )}
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <span className="text-xs tabular-nums text-muted-foreground">{visible?.length ?? "…"}</span>
      </ThreadDetailsControl>
      {open && (
        <div className="space-y-1.5 px-1 pb-1.5">
          {!visible?.length && (
            <p className="ps-6 pe-2 pb-1 text-xs leading-relaxed text-muted-foreground">
              {result.error
                ? gt`Could not load this project's to-dos.`
                : !items
                  ? gt`Loading…`
                  : history
                    ? gt`No past items yet.`
                    : gt`When you tell the agent to save work for later, it appears here.`}
            </p>
          )}
          {visible?.map((item) => (
            <article
              key={item.id}
              className="space-y-2 rounded-lg border border-border/60 bg-muted/30 p-2.5 wrap-anywhere"
            >
              <h4 className="text-sm font-medium leading-snug">{item.title}</h4>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                {item.context}
              </p>
              <div className="flex flex-wrap items-center gap-1">
                {!history && permitted && (
                  <Button
                    type="button"
                    size="xs"
                    disabled={!config || busy !== null}
                    onClick={() => void start(item)}
                  >
                    {busy === item.id ? gt`Starting…` : gt`Start thread`}
                    <ArrowUpRightIcon />
                  </Button>
                )}
                {item.threadId && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => visit(item.threadId!)}
                  >{gt`Open thread`}</Button>
                )}
                {permitted && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={busy !== null}
                    onClick={() =>
                      void update({
                        environmentId,
                        input: {
                          projectId: item.projectId,
                          id: item.id,
                          status: history ? "open" : "done",
                        },
                      })
                    }
                  >
                    {history ? gt`Reopen` : gt`Done`}
                  </Button>
                )}
                <Button
                  type="button"
                  className="ms-auto"
                  size="xs"
                  variant="ghost"
                  onClick={() => visit(item.source)}
                >{gt`Source`}</Button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
