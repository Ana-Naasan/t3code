// FORK:BEGIN pip
import { useGT } from "gt-react";
import { MessageCirclePlusIcon } from "lucide-react";
import pipAvatar from "~/assets/pip.svg";
import { useOpenPip } from "~/hooks/useOpenPip";
import { SidebarMenuButton, useSidebar } from "../ui/sidebar";
import { Button } from "../ui/button";

export function PipShortcut() {
  const gt = useGT();
  const pip = useOpenPip();
  const { isMobile, setOpenMobile } = useSidebar();
  if (!pip) return null;
  const launch = (withSource = false) => {
    if (isMobile) setOpenMobile(false);
    void pip.launch(withSource);
  };
  return (
    <div className="flex items-center gap-1">
      <SidebarMenuButton
        size="lg"
        className="h-14 min-w-0 flex-1"
        isActive={pip.active === true}
        onClick={() => launch()}
      >
        <img src={pipAvatar} alt="" className="size-10 shrink-0" />
        <span className="flex min-w-0 flex-col items-start">
          <span className="font-semibold text-sidebar-foreground">{gt`Pip`}</span>
          <span className="w-full truncate text-xs font-normal text-sidebar-muted-foreground">{gt`All projects`}</span>
        </span>
      </SidebarMenuButton>
      {pip.active === false && (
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
// FORK:END pip
