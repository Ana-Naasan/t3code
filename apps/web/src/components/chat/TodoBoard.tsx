import { useAtomValue } from "@effect/atom-react";
import {
  scopedProjectKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { atomCommandFailureMessage } from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ProjectId,
  type ThreadId,
  type TodoItem,
} from "@t3tools/contracts";
import { useRouter } from "@tanstack/react-router";
import { Atom } from "effect/reactivity";
import { environmentProjects } from "../../state/projects";
import { environmentSummaries } from "../../state/presentation";
import { useSidebarProjectGroups } from "../../hooks/useSidebarProjectGroups";
import type { SidebarProjectGroupMember } from "../../sidebarProjectGrouping";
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

// Keep each subscription on its owning server, even if both servers use the same project ID.
const boardAtom = Atom.make((get) => {
  const connected = new Set(get(environmentSummaries.connectedEnvironmentIdsAtom));
  return new Map(
    get(environmentProjects.projectsAtom).map(
      ({ environmentId, id }) =>
        [
          scopedProjectKey(scopeProjectRef(environmentId, id)),
          connected.has(environmentId)
            ? get(serverEnvironment.todosLive({ environmentId, input: { projectId: id } }))
            : null,
        ] as const,
    ),
  );
});

export function TodoBoard({
  environmentId,
  activeProjectId,
}: {
  environmentId: EnvironmentId;
  activeProjectId: ProjectId;
}) {
  const gt = useGT();
  const m = useMessages();
  const [history, setHistory] = useState(false);
  const groups = useSidebarProjectGroups();
  const board = useAtomValue(boardAtom);
  const general = groups.find((group) => group.isScratch)?.memberProjects ?? [];
  const projects = groups
    .filter((group) => !group.isScratch)
    .map((group) => ({
      key: group.projectKey,
      title: group.displayName,
      members: group.memberProjects,
    }));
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
        {[{ key: "general", title: m(msg("General")), members: general }, ...projects].map(
          ({ key, title, members }) => (
            <TodoGroup
              key={key}
              title={title}
              history={history}
              defaultOpen={
                key === "general" ||
                members.some(
                  (member) =>
                    member.environmentId === environmentId && member.id === activeProjectId,
                )
              }
              sources={members.map((member) => {
                const result = board.get(
                  scopedProjectKey(scopeProjectRef(member.environmentId, member.id)),
                );
                return {
                  member,
                  failed: !result || result._tag === "Failure",
                  items:
                    result?._tag === "Success"
                      ? result.value.items.filter((item) => (item.status !== "open") === history)
                      : undefined,
                };
              })}
            />
          ),
        )}
      </div>
    </section>
  );
}

interface TodoSource {
  member: SidebarProjectGroupMember;
  failed: boolean;
  items: readonly TodoItem[] | undefined;
}

function TodoGroup({
  title,
  history,
  defaultOpen,
  sources,
}: {
  title: string;
  history: boolean;
  defaultOpen: boolean;
  sources: readonly TodoSource[];
}) {
  const gt = useGT();
  const [open, setOpen] = useState(defaultOpen);
  const count = sources.reduce((sum, source) => sum + (source.items?.length ?? 0), 0);
  const loading = sources.some((source) => !source.failed && !source.items);
  const failed = sources.some((source) => source.failed);
  return (
    <div>
      <ThreadDetailsControl aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? (
          <ChevronDownIcon aria-hidden className="size-3.5 text-muted-foreground" />
        ) : (
          <ChevronRightIcon aria-hidden className="size-3.5 text-muted-foreground" />
        )}
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <span className="text-xs tabular-nums text-muted-foreground">
          {loading ? "…" : failed ? (count ? count + "+" : "?") : count}
        </span>
      </ThreadDetailsControl>
      {open && (
        <div className="space-y-1.5 px-1 pb-1.5">
          {sources.map(({ member, items, failed }) => {
            const label = member.environmentLabel || member.environmentId;
            return failed ? (
              <p key={member.physicalProjectKey} className="ps-6 text-xs text-muted-foreground">
                {label} · {gt`Could not load this project's to-dos.`}
              </p>
            ) : (
              items?.map((item) => (
                <TodoCard
                  key={JSON.stringify([member.environmentId, member.id, item.id])}
                  environmentId={member.environmentId}
                  label={label}
                  item={item}
                  history={history}
                />
              ))
            );
          })}
          {!count && !failed && (
            <p className="ps-6 pe-2 pb-1 text-xs leading-relaxed text-muted-foreground">
              {loading
                ? gt`Loading…`
                : history
                  ? gt`No past items yet.`
                  : gt`When you tell the agent to save work for later, it appears here.`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function TodoCard({
  environmentId,
  label,
  item,
  history,
}: {
  environmentId: EnvironmentId;
  label: string;
  item: TodoItem;
  history: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const router = useRouter();

  const [busy, setBusy] = useState(false);
  const permitted = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const send = useAtomCommand(threadEnvironment.startTodo, { reportFailure: false });
  const update = useAtomCommand(serverEnvironment.updateTodo, { label: "update to-do" });
  function visit(threadId: ThreadId) {
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(environmentId, threadId)),
    });
  }
  async function start() {
    if (!config || busy) return;
    const before = router.state.location.href;
    setBusy(true);
    const launched = await send({ environmentId, input: { source: "web", item, config } });
    setBusy(false);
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
    <article className="space-y-2 rounded-lg border border-border/60 bg-muted/30 p-2.5 wrap-anywhere">
      <p className="truncate text-xs text-muted-foreground">{label}</p>
      <h4 className="text-sm font-medium leading-snug">{item.title}</h4>
      <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
        {item.context}
      </p>
      <div className="flex flex-wrap items-center gap-1">
        {!history && permitted && (
          <Button type="button" size="xs" disabled={!config || busy} onClick={() => void start()}>
            {busy ? gt`Starting…` : gt`Start thread`}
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
            disabled={busy || Boolean(item.claimed)}
            onClick={() =>
              void update({
                environmentId,
                input: {
                  projectId: item.projectId,
                  id: item.id,
                  generation: item.generation ?? 0,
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
  );
}
