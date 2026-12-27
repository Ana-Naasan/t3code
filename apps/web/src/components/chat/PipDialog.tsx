// FORK:BEGIN pip
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ArrowUpRightIcon, BirdIcon } from "lucide-react";
import { lazy, Suspense } from "react";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { buildThreadRouteParams } from "~/threadRoutes";
import { Button } from "../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { Spinner } from "../ui/spinner";
import { closeThreadOverlay, makeThreadOverlayAtom, useThreadOverlay } from "./ChatOverlayHosts";

// The embedded thread already owns a composer, drafts and live updates.
const ThreadPane = lazy(() => import("../workflows/WorkflowThreadPane"));
const pipDialog = makeThreadOverlayAtom<ScopedThreadRef>("pip");

export function showPipDialog(source: ScopedThreadRef, pip: ScopedThreadRef) {
  appAtomRegistry.set(pipDialog, { threadKey: scopedThreadKey(source), value: pip });
}

export function PipDialog({ threadKey }: { threadKey: string | null }) {
  const pip = useThreadOverlay(pipDialog, threadKey);
  const gt = useGT();
  const navigate = useNavigate();
  if (!pip) return null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeThreadOverlay(pipDialog);
      }}
    >
      <DialogPopup className="h-[min(80dvh,48rem)] max-w-3xl overflow-hidden">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border pr-12 pl-4">
          <BirdIcon className="size-4 text-warning" />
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
