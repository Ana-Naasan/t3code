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
import { AsyncResult } from "effect/reactivity";
import { useGT, useMessages } from "gt-react";
import { ListTodoIcon, ArrowUpRightIcon } from "lucide-react";
import { useState } from "react";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { toastManager } from "../ui/toast";

export function TodoBoard({
  environmentId,
  projectId,
}: {
  environmentId: EnvironmentId;
  projectId: ProjectId;
}) {
  const gt = useGT();
  const m = useMessages();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const permitted = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const result = useAtomValue(serverEnvironment.todosLive({ environmentId, input: { projectId } }));
  const items = AsyncResult.getOrElse(result, () => null)?.items;
  const count = items?.filter((item) => item.status === "open").length ?? 0;
  const visible = items?.filter((item) => (item.status !== "open") === history);
  const send = useAtomCommand(threadEnvironment.startTodo, { reportFailure: false });
  const update = useAtomCommand(serverEnvironment.updateTodo, { label: "update to-do" });
  function visit(threadId: ThreadId) {
    setOpen(false);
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
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        type="button"
        aria-label={gt`To-do board`}
        title={gt`To-do board`}
        render={
          <Button type="button" size="xs" variant="ghost" className="absolute end-0 top-0 z-10" />
        }
      >
        <ListTodoIcon className="size-4" />
        {count > 0 ? (
          <span className="tabular-nums text-primary">{count}</span>
        ) : (
          <span>{gt`To-do`}</span>
        )}
      </PopoverTrigger>
      <PopoverPopup
        side="top"
        align="end"
        width="lg"
        padding="compact"
        className="max-w-[calc(100vw-2rem)]"
      >
        <div className="flex items-center justify-between gap-2 py-1">
          <PopoverTitle>
            {history ? gt`Started and done` : gt`To-do`} {!history && count > 0 && count}
          </PopoverTitle>
          <Button type="button" variant="ghost" size="xs" onClick={() => setHistory(!history)}>
            {history ? gt`Back to open` : gt`History`}
          </Button>
        </div>
        <div className="max-h-[min(55vh,30rem)] divide-y divide-border overflow-y-auto overscroll-contain">
          {!visible?.length && (
            <p className="py-4 text-sm text-muted-foreground">
              {result._tag === "Failure"
                ? gt`Could not load this project's to-dos.`
                : !items
                  ? gt`Loading…`
                  : history
                    ? gt`No past items yet.`
                    : gt`When you tell the agent to save work for later, it appears here.`}
            </p>
          )}
          {visible?.map((item) => (
            <article key={item.id} className="space-y-2 py-3 wrap-anywhere">
              <h4 className="text-sm font-medium">{item.title}</h4>
              <p className="whitespace-pre-wrap text-sm text-muted-foreground">{item.context}</p>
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
                        input: { projectId, id: item.id, status: history ? "open" : "done" },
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
      </PopoverPopup>
    </Popover>
  );
}
