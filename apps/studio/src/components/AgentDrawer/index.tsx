import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useStudio } from "../../store";
import { AgentChatPanel } from "../AgentChatPanel";

export function AgentDrawer() {
  const open = useStudio((s) => s.agentOpen);
  const setAgentOpen = useStudio((s) => s.setAgentOpen);

  return (
    <Sheet open={open} onOpenChange={setAgentOpen}>
      <SheetContent
        side="right"
        className="flex w-[460px] max-w-[94vw] flex-col gap-0 border-border bg-[#15181e] p-0 sm:max-w-[460px]"
      >
        <SheetTitle className="sr-only">制片助理 Agent</SheetTitle>
        <AgentChatPanel
          variant="drawer"
          active={open}
          onProjectOpened={() => setAgentOpen(false)}
        />
      </SheetContent>
    </Sheet>
  );
}
