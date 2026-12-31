// FORK:BEGIN pip
import { RelativeTime } from "../RelativeTime";
import { useSnoozeWakeClock } from "../Sidebar.logic";
import { useEnvironmentQuery } from "~/state/query";
import { orchestrationEnvironment } from "~/state/orchestration";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { isPipThread } from "@t3tools/shared/pip";
import { useVisibleThreadShells } from "~/state/entities";
import { useConnectedEnvironmentIds, usePrimaryEnvironmentId } from "~/state/environments";
import { buildThreadRouteParams } from "~/threadRoutes";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { pipThreads } from "./pipThreads";
import { useGT } from "gt-react";
import { MessageCirclePlusIcon } from "lucide-react";
import pipAvatar from "~/assets/pip.svg";
import { useForkTweak } from "~/fork-tweaks/store";
import { useOpenPip } from "~/hooks/useOpenPip";
import { SidebarMenuButton, useSidebar } from "../ui/sidebar";
import { Button } from "../ui/button";

export function PipShortcut() {
  const pip = useOpenPip();
  const enabled = useForkTweak("pip");
  const connected = useConnectedEnvironmentIds();
  if (!enabled || connected.length === 0) return null;
  return <PipLauncher pip={pip} />;
}

export function PipLauncher({ pip }: { pip: ReturnType<typeof useOpenPip> }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const { isMobile, setOpenMobile } = useSidebar();
  const launch = (withSource = false) => {
    if (isMobile) setOpenMobile(false);
    void pip?.launch(withSource);
  };
  return (
    <div className="flex items-center gap-1">
      <SidebarMenuButton
        size="lg"
        className="h-14 min-w-0 flex-1"
        isActive={pip?.active === true}
        onClick={() => setOpen(true)}
      >
        <img src={pipAvatar} alt="" className="size-10 shrink-0" />
        <span className="flex min-w-0 flex-col items-start">
          <span className="font-semibold text-sidebar-foreground">{gt`Pip`}</span>
          <span className="w-full truncate text-xs font-normal text-sidebar-muted-foreground">{gt`All projects`}</span>
        </span>
      </SidebarMenuButton>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup className="w-full max-w-xl">
          <DialogHeader>
            <div className="flex flex-wrap items-center gap-3 pr-8">
              <img src={pipAvatar} alt="" className="size-10" />
              <DialogTitle>{gt`Pip · All projects`}</DialogTitle>
              {pip && (
                <Button
                  className="ml-auto"
                  variant="outline"
                  onClick={() => {
                    setOpen(false);
                    launch();
                  }}
                >{gt`Ask Pip`}</Button>
              )}
            </div>
          </DialogHeader>
          <DialogPanel>
            {open && (
              <PipDashboard
                close={() => {
                  setOpen(false);
                  if (isMobile) setOpenMobile(false);
                }}
              />
            )}
          </DialogPanel>
        </DialogPopup>
      </Dialog>
      {pip?.active === false && (
        <Button
          size="icon"
          variant="ghost"
          aria-label={gt`Ask Pip about this thread`}
          title={gt`Ask Pip about this thread`}
          onClick={() => launch(true)}
        >
          <MessageCirclePlusIcon />
        </Button>
      )}
    </div>
  );
}

function PipDashboard({ close }: { close: () => void }) {
  const gt = useGT();
  const navigate = useNavigate();
  const connected = useConnectedEnvironmentIds();
  const primary = usePrimaryEnvironmentId();
  const threads = useVisibleThreadShells();
  const now = new Date(useSnoozeWakeClock(threads)).toISOString();
  const rows = pipThreads(threads, primary, connected)
    .filter(
      (t) =>
        connected.includes(t.environmentId) &&
        !isPipThread(t) &&
        !t.archivedAt &&
        !t.deletedAt &&
        t.lineage.relationshipToParent !== "subagent" &&
        !t.lineage.sideChat &&
        !effectiveSnoozed(t, { now }),
    )
    .map((thread) => ({ thread, status: resolveThreadListStatus(thread) }))
    .sort((a, b) => b.thread.updatedAt.localeCompare(a.thread.updatedAt));
  const labels = {
    approval: gt`Approval`,
    input: gt`Reply needed`,
    action: gt`Action needed`,
    request: gt`Guest request`,
    failed: gt`Failed`,
    limited: gt`Usage limit`,
    working: gt`Running`,
    preparing: gt`Starting`,
    waiting: gt`Waiting`,
    ready: gt`Ready`,
    offline: gt`Offline`,
    connecting: gt`Connecting`,
    reconnecting: gt`Reconnecting`,
  };
  const groups = [
    {
      name: gt`Needs you`,
      color: "text-amber-500",
      items: rows.filter(
        ({ thread: t, status: s }) =>
          ["approval", "input", "action", "request"].includes(s) ||
          (t.settledOverride !== "settled" &&
            (["failed", "limited"].includes(s) || (s === "ready" && t.hasActionableProposedPlan))),
      ),
    },
    {
      name: gt`In progress`,
      color: "text-emerald-500",
      items: rows.filter((r) => ["working", "preparing"].includes(r.status)),
    },
    {
      name: gt`Waiting on a task`,
      color: "text-sky-500",
      items: rows.filter((r) => r.status === "waiting"),
    },
    {
      name: gt`Recent threads`,
      color: "text-muted-foreground",
      items: rows
        .filter((r) => r.status === "ready" && !r.thread.hasActionableProposedPlan)
        .slice(0, 5),
    },
  ];
  return (
    <div className="space-y-4">
      <section>
        <h3 className="mb-1 flex items-center gap-2 text-sm font-medium">
          <span className="size-2 rounded-full bg-primary" />
          {gt`Waiting on others`}
        </h3>
        <div className="flex flex-col gap-1">
          {connected.map((environmentId) => {
            const local = rows
              .filter((r) => r.thread.environmentId === environmentId)
              .map((r) => r.thread);
            return local.length ? (
              <ReplyChecks key={environmentId} threads={local} close={close} />
            ) : null;
          })}
          <p className="hidden px-2 text-xs text-muted-foreground only:block">{gt`No named requests found in recent messages.`}</p>
        </div>
      </section>
      {groups.map(({ name, color, items }) => (
        <section key={name}>
          <h3 className="mb-1 flex items-center gap-2 text-sm font-medium">
            <span className={`size-2 rounded-full bg-current ${color}`} />
            {name}
            <span className="text-xs tabular-nums text-muted-foreground">{items.length}</span>
          </h3>
          {items.map(({ thread: t, status }) => (
            <button
              key={t.environmentId + t.id}
              type="button"
              className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted"
              onClick={() => {
                close();
                void navigate({
                  to: "/$environmentId/$threadId",
                  params: buildThreadRouteParams({
                    environmentId: t.environmentId,
                    threadId: t.id,
                  }),
                });
              }}
            >
              <span className="min-w-0 flex-1 break-words">{t.title}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {status === "ready" ? (
                  t.hasActionableProposedPlan ? (
                    gt`Review plan`
                  ) : (
                    <RelativeTime timestamp={t.updatedAt} />
                  )
                ) : (
                  labels[status]
                )}
              </span>
            </button>
          ))}
        </section>
      ))}
      {rows.length === 0 && (
        <p className="text-sm text-muted-foreground">{gt`No threads to show in connected projects.`}</p>
      )}
    </div>
  );
}

function ReplyChecks({
  threads,
  close,
}: {
  threads: readonly EnvironmentThreadShell[];
  close: () => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const environmentId = threads[0]!.environmentId;
  const check = useEnvironmentQuery(
    orchestrationEnvironment.pipReplies({ environmentId, input: threads.map((t) => t.id) }),
  );
  return (
    <>
      {check.isPending && (
        <span className="px-2 text-xs text-muted-foreground">{gt`Checking recent messages…`}</span>
      )}
      {(check.error || check.data?.incomplete) && (
        <span className="px-2 text-xs text-muted-foreground">{gt`Some conversations could not be checked.`}</span>
      )}
      {check.data?.results.map(({ threadId, name, evidence }) => {
        const thread = threads.find((t) => t.id === threadId);
        if (!thread) return null;
        return (
          <button
            type="button"
            key={threadId + name}
            className="flex flex-col gap-1 rounded-md px-2 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted"
            onClick={() => {
              close();
              void navigate({
                to: "/$environmentId/$threadId",
                params: buildThreadRouteParams({ environmentId, threadId }),
              });
            }}
          >
            <span className="font-medium">
              {name} <span className="font-normal text-muted-foreground">· {thread.title}</span>
            </span>
            <span className="line-clamp-2 text-xs text-muted-foreground">{evidence}</span>
          </button>
        );
      })}
    </>
  );
}
// FORK:END pip
