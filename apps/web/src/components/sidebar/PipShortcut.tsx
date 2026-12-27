// FORK:BEGIN pip
import { useGT } from "gt-react";
import { BirdIcon, MessageCirclePlusIcon } from "lucide-react";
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
        className="min-w-0 flex-1"
        isActive={pip.active === true}
        onClick={() => launch()}
      >
        <BirdIcon className="size-4 text-warning" />
        <span className="font-medium">{gt`Pip`}</span>
        <span className="ml-auto truncate text-xs text-sidebar-muted-foreground">{gt`All projects`}</span>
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
