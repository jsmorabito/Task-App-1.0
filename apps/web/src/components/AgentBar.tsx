// The agent's bottom bar (Linear's): a tab per open chat, then the Agent button and the history.
// Desktop only; it sits at the bottom of the main panel, and the chat panel opens just above it.
import { History, Loader2, Sparkles, X } from 'lucide-react';
import { useEffect } from 'react';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { agentPanel, useAgentPanel } from '../lib/agentPanel';
import { SHORTCUTS } from '../lib/shortcuts';
import { useChatTitles } from './AgentPanel';
import { shortcutText } from './ShortcutKeys';

/** `keep`: stay even with no chat open; otherwise the bar is only there for the chats in it. */
export function AgentBar({ keep }: { keep: boolean }) {
  const panel = useAgentPanel();
  const { loaded, titles, title, isEmpty } = useChatTitles();

  // Tabs whose chat is gone (deleted, or saved in another database) close themselves.
  useEffect(() => {
    if (loaded) agentPanel.pruneTabs((id) => titles.has(id) || !!panel.status[id]?.busy);
  }, [loaded, titles, panel.status]);

  // An empty, never-sent chat only shows while it is the one in the panel.
  const tabs = panel.tabs.filter((id) => !isEmpty(id) || (id === panel.chatId && panel.open));

  // Until the chats have loaded, an unsent one can't be told from an open one: don't flash the bar.
  if (!keep && (!loaded || !tabs.length)) return null;

  return (
    <div
      data-agent-bar
      className="hidden h-10 shrink-0 items-center gap-1 border-t border-border px-2 desk:flex"
    >
      <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
        {tabs.map((id) => (
          <ChatTab
            key={id}
            title={title(id)}
            shown={panel.open && !panel.showHistory && id === panel.chatId}
            busy={!!panel.status[id]?.busy}
            unread={!!panel.status[id]?.unread}
            onOpen={() =>
              panel.open && !panel.showHistory && id === panel.chatId
                ? agentPanel.hide()
                : agentPanel.openChat(id)
            }
            onClose={() => agentPanel.closeChat(id)}
          />
        ))}
      </div>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant={panel.open ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={panel.open}
            onClick={agentPanel.toggle}
            className={cn('shrink-0', !panel.open && 'text-muted-foreground')}
          >
            <Sparkles /> Agent
          </Button>
        </TooltipTrigger>
        <TooltipContent>Agent ({shortcutText(SHORTCUTS.agent)})</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Chat history"
            onClick={() => agentPanel.setShowHistory(true)}
            className="shrink-0 text-muted-foreground hover:text-foreground"
          >
            <History />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Chat history</TooltipContent>
      </Tooltip>
    </div>
  );
}

function ChatTab({
  title,
  shown,
  busy,
  unread,
  onOpen,
  onClose,
}: {
  title: string;
  shown: boolean;
  busy: boolean;
  unread: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  return (
    <div
      className={cn(
        'group/tab relative flex h-7 max-w-40 shrink-0 items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground',
        shown && 'bg-accent text-foreground',
      )}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={shown}
            onClick={onOpen}
            className="h-7 min-w-0 flex-1 justify-start gap-1.5 bg-transparent px-2 font-normal text-inherit hover:bg-transparent group-hover/tab:pr-6"
          >
            {busy ? (
              <Loader2 className="size-3 shrink-0 animate-spin" aria-label="Working" />
            ) : (
              unread && (
                <span
                  className="size-1.5 shrink-0 rounded-full bg-primary"
                  aria-label="New reply"
                />
              )
            )}
            <span className="truncate">{title}</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent>{title}</TooltipContent>
      </Tooltip>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={`Close ${title}`}
        onClick={onClose}
        className="absolute right-1 hidden text-muted-foreground group-hover/tab:flex hover:text-foreground"
      >
        <X />
      </Button>
    </div>
  );
}
