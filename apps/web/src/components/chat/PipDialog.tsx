// FORK:BEGIN pip
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  ArrowUpRightIcon,
  ArrowUpLeftIcon,
  CircleDashedIcon,
  Clock3Icon,
  InboxIcon,
} from "lucide-react";
import pipAvatar from "~/assets/pip.svg";
import { lazy, Suspense } from "react";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { buildThreadRouteParams } from "~/threadRoutes";
import { Button } from "../ui/button";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { Spinner } from "../ui/spinner";
import { closeThreadOverlay, makeThreadOverlayAtom, useThreadOverlay } from "./ChatOverlayHosts";

// The embedded thread already owns a composer, drafts and live updates.
const ThreadPane = lazy(() => import("../workflows/WorkflowThreadPane"));
const pipDialog = makeThreadOverlayAtom<ScopedThreadRef | "questions">("pip");

export function showPipDialog(source: ScopedThreadRef, pip: ScopedThreadRef) {
  appAtomRegistry.set(pipDialog, { threadKey: scopedThreadKey(source), value: pip });
}

export function showPipQuestions(source: ScopedThreadRef) {
  appAtomRegistry.set(pipDialog, { threadKey: scopedThreadKey(source), value: "questions" });
}

interface PipQuestionsProps {
  readonly onPick: (question: string) => void;
}

function PipQuestions({ onPick }: PipQuestionsProps) {
  const gt = useGT();
  const questions = [
    { Icon: InboxIcon, text: gt`Which threads need my attention?` },
    { Icon: CircleDashedIcon, text: gt`What’s in progress across my projects?` },
    { Icon: Clock3Icon, text: gt`What’s waiting on someone else?` },
  ];
  return (
    <div className="flex w-full flex-col gap-1.5">
      {questions.map(({ Icon, text }) => (
        <Button
          key={text}
          variant="outline"
          size="multiline"
          className="group min-h-11 w-full justify-start text-left"
          onClick={() => onPick(text)}
        >
          <Icon className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1">{text}</span>
          <ArrowUpLeftIcon className="size-4 shrink-0 text-muted-foreground/55 group-hover:text-foreground" />
        </Button>
      ))}
    </div>
  );
}

export function PipWelcome({ onPick }: PipQuestionsProps) {
  const gt = useGT();
  return (
    <div className="flex max-h-full w-full max-w-sm flex-col items-center overflow-y-auto scrollbar-gutter-both px-4 py-3 text-center">
      <img src={pipAvatar} alt="" className="size-20 shrink-0" />
      <h2 className="mt-2 text-xl font-semibold tracking-tight">{gt`Ask Pip`}</h2>
      <p className="mt-1 mb-5 text-sm text-muted-foreground">{gt`Find a thread or follow up across projects.`}</p>
      <PipQuestions onPick={onPick} />
    </div>
  );
}

export function PipDialog({ threadKey, onPick }: PipQuestionsProps & { threadKey: string | null }) {
  const pip = useThreadOverlay(pipDialog, threadKey);
  const gt = useGT();
  const navigate = useNavigate();
  if (!pip) return null;
  if (pip === "questions") {
    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) closeThreadOverlay(pipDialog);
        }}
      >
        <DialogPopup className="w-full max-w-sm">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <img src={pipAvatar} alt="" className="size-9" />
              <DialogTitle>{gt`Ask Pip`}</DialogTitle>
            </div>
          </DialogHeader>
          <DialogPanel>
            <PipQuestions
              onPick={(text) => {
                closeThreadOverlay(pipDialog);
                onPick(text);
              }}
            />
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    );
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeThreadOverlay(pipDialog);
      }}
    >
      <DialogPopup className="h-[min(80dvh,48rem)] max-w-3xl overflow-hidden">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border pr-12 pl-4">
          <img src={pipAvatar} alt="" className="size-8" />
          <DialogTitle>{gt`Pip`}</DialogTitle>
          <span className="text-xs text-muted-foreground">{gt`All projects`}</span>
          <Button
            className="ml-auto"
            size="icon"
            variant="ghost"
            aria-label={gt`Open in main view`}
            title={gt`Open in main view`}
            onClick={() => {
              closeThreadOverlay(pipDialog);
              void navigate({
                to: "/$environmentId/$threadId",
                params: buildThreadRouteParams(pip),
              });
            }}
          >
            <ArrowUpRightIcon />
          </Button>
        </header>
        <Suspense fallback={<Spinner className="m-auto" />}>
          <ThreadPane viaEnvironmentId={pip.environmentId} threadRef={pip} />
        </Suspense>
      </DialogPopup>
    </Dialog>
  );
}
// FORK:END pip
