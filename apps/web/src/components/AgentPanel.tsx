// The agent chat (Linear's ⌘J): a floating panel on desktop, a full-height sheet on phones.
// Messages stream from POST /agent/chat (services/agent.ts) through the AI SDK's useChat; the chat
// history is the tRPC `agent` router. Deliberately NOT a Radix Dialog: an open dialog suspends every
// bare-key shortcut app-wide (lib/shortcuts.ts), and this panel can stay open while you work.
import { useChat } from '@ai-sdk/react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { DefaultChatTransport, getToolName, isToolUIPart, type UIMessage } from 'ai';
import {
  AlertCircle,
  ArrowUp,
  Box,
  Check,
  Copy,
  History,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  Pencil,
  Sparkles,
  Square,
  SquarePen,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import Markdown from 'react-markdown';
import { Link } from 'react-router';
import remarkGfm from 'remark-gfm';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { showLogin, useRole } from '../lib/auth';
import { agentPanel, useAgentPanel } from '../lib/agentPanel';
import { describeStep } from '../lib/agentSteps';
import { useAgentContext, type AgentContext } from '../lib/useAgentContext';
import { useIsPhone, useVisualViewport } from '../lib/useViewport';
import { useTRPC } from '../lib/trpc';
import { ConfirmDialog } from './ConfirmDialog';
import { Loading } from './Loading';
import { shortcutText } from './ShortcutKeys';
import { SHORTCUTS } from '../lib/shortcuts';
import { isInternalPath } from '../lib/markdown/mentions';
import { workspaceHeaders } from '../lib/workspace';

type Metadata = { context?: AgentContext; model?: string; stopped?: boolean };
type AgentMessage = UIMessage<Metadata>;

export function AgentPanel() {
  const panel = useAgentPanel();
  const phone = useIsPhone();
  // Mounted from the first open on, then only hidden: a hidden panel's chats keep streaming
  // (unmounting useChat would end them).
  const [mounted, setMounted] = useState(false);
  // Chats are the owner's until they belong to a person.
  const { isServerOwner } = useRole();
  if (panel.open && !mounted) setMounted(true);
  if (!mounted || !isServerOwner) return null;
  return phone ? <PhoneSheet /> : <DesktopPanel />;
}

/** Puts focus in the shown chat's message field when the panel opens or switches chat (⌘J). */
function useFocusOnOpen(ref: RefObject<HTMLElement | null>) {
  const { open, chatId, showHistory } = useAgentPanel();
  useEffect(() => {
    if (open && !showHistory) {
      ref.current?.querySelector<HTMLTextAreaElement>('[data-active-chat] textarea')?.focus();
    }
  }, [ref, open, chatId, showHistory]);
}

function DesktopPanel() {
  const panel = useAgentPanel();
  const ref = useRef<HTMLElement>(null);
  useFocusOnOpen(ref);
  return (
    <section
      ref={ref}
      aria-label="Agent"
      hidden={!panel.open}
      onKeyDown={hideOnEscape}
      className={cn(
        // Sits just above the bottom agent bar (AgentBar), at the main panel's right edge.
        'fixed right-4 bottom-14 z-40 flex flex-col overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-xl',
        !panel.open && 'hidden',
        panel.expanded
          ? 'h-[calc(100vh-5rem)] w-[min(640px,calc(100vw-2rem))]'
          : 'h-[min(560px,calc(100vh-5rem))] w-[400px]',
      )}
    >
      <Header />
      <Body />
    </section>
  );
}

function PhoneSheet() {
  const panel = useAgentPanel();
  const viewport = useVisualViewport();
  return (
    <section
      aria-label="Agent"
      hidden={!panel.open}
      onKeyDown={hideOnEscape}
      className={cn(
        'fixed inset-x-0 z-50 flex flex-col overflow-hidden bg-background pt-[env(safe-area-inset-top)] text-foreground',
        !panel.open && 'hidden',
      )}
      style={{ top: viewport.top, height: viewport.height }}
    >
      <Header phone />
      <Body />
    </section>
  );
}

/** Esc hides the panel only when pressed inside it, and not when it is closing a popover in it. */
function hideOnEscape(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  e.preventDefault();
  agentPanel.hide();
}

function IconButton({
  label,
  onClick,
  children,
  active,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  active?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          aria-pressed={active}
          onClick={onClick}
          className={cn('text-muted-foreground hover:text-foreground', active && 'text-foreground')}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Stored chat titles by id, and whether an open tab is an empty, never-sent chat. */
export function useChatTitles() {
  const trpc = useTRPC();
  const panel = useAgentPanel();
  const chats = useQuery(trpc.agent.list.queryOptions());
  const titles = new Map(chats.data?.map((c) => [c.id, c.title]));
  return {
    loaded: !!chats.data,
    titles,
    title: (id: string) => titles.get(id) ?? 'New chat',
    isEmpty: (id: string) => !!chats.data && !titles.has(id) && !panel.status[id]?.busy,
  };
}

function Header({ phone }: { phone?: boolean }) {
  const panel = useAgentPanel();
  const { title, isEmpty } = useChatTitles();
  return (
    <header
      className={cn(
        'flex shrink-0 items-center gap-1 border-b border-border px-2',
        phone ? 'h-12' : 'h-10',
      )}
    >
      <Sparkles className="ml-1 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <h2 className="min-w-0 flex-1 truncate pl-1 text-sm font-medium">
        {panel.showHistory ? 'Chat history' : title(panel.chatId)}
      </h2>
      <IconButton
        label="Chat history"
        active={panel.showHistory}
        onClick={() => agentPanel.setShowHistory(!panel.showHistory)}
      >
        <History />
      </IconButton>
      <IconButton label="New chat" onClick={() => agentPanel.newChat(isEmpty)}>
        <SquarePen />
      </IconButton>
      {phone ? (
        <IconButton label="Close" onClick={agentPanel.hide}>
          <X />
        </IconButton>
      ) : (
        <>
          <IconButton
            label={`Minimize (${shortcutText(SHORTCUTS.agent)})`}
            onClick={agentPanel.hide}
          >
            <Minus />
          </IconButton>
          <IconButton
            label={panel.expanded ? 'Shrink' : 'Expand'}
            onClick={() => agentPanel.setExpanded(!panel.expanded)}
          >
            {panel.expanded ? <Minimize2 /> : <Maximize2 />}
          </IconButton>
          {/* Closes this chat's tab in the bottom bar; it stays in the history. */}
          <IconButton label="Close chat" onClick={() => agentPanel.closeChat(panel.chatId)}>
            <X />
          </IconButton>
        </>
      )}
    </header>
  );
}

function Body() {
  const panel = useAgentPanel();
  const trpc = useTRPC();
  const status = useQuery(trpc.agent.status.queryOptions());
  if (status.isPending) return <Loading className="m-auto" />;
  if (status.data && !status.data.configured) {
    return (
      <div className="m-auto max-w-72 space-y-2 p-4 text-center text-sm text-muted-foreground">
        <AlertCircle className="mx-auto size-5" aria-hidden />
        <p className="font-medium text-foreground">The agent is not set up</p>
        {'hint' in status.data && status.data.hint ? (
          <p>{status.data.hint}</p>
        ) : (
          <p>
            Set {status.data.missing.join(' and ')} in the server's <code>.env</code> (provider:{' '}
            {status.data.provider}) and restart it.
          </p>
        )}
      </div>
    );
  }
  // Every open chat stays mounted (only the shown one is visible), so the others keep working.
  return (
    <>
      {panel.showHistory && <ChatHistory />}
      {panel.tabs.map((id) => {
        const shown = id === panel.chatId && !panel.showHistory;
        return (
          <div
            key={id}
            data-active-chat={shown || undefined}
            className={cn('flex min-h-0 flex-1 flex-col', !shown && 'hidden')}
          >
            <ChatLoader chatId={id} active={shown && panel.open} />
          </div>
        );
      })}
    </>
  );
}

/** Loads a stored chat (none yet = a new chat), then mounts the conversation with it. */
function ChatLoader({ chatId, active }: { chatId: string; active: boolean }) {
  const trpc = useTRPC();
  const chats = useQuery(trpc.agent.list.queryOptions());
  // Decided once: a new chat joins the list after its first reply, and must not then reload
  // (and remount) the conversation it is already showing.
  const [known, setKnown] = useState<boolean | null>(null);
  if (known === null && chats.data) setKnown(chats.data.some((c) => c.id === chatId));
  const chat = useQuery({ ...trpc.agent.get.queryOptions({ id: chatId }), enabled: !!known });
  if (known === null || (known && chat.isPending)) return <Loading className="m-auto" />;
  const initial = (known ? (chat.data?.messages ?? []) : []) as AgentMessage[];
  return <Conversation chatId={chatId} initial={initial} active={active} />;
}

// Mirrors the server's tool table: list_* / get_* read, everything else writes.
const isWriteTool = (name: string) => !/^(list|get)_/.test(name);
/** The tool's own name: Claude Code reports Task App's tools as `mcp__taskapp__<name>`. */
const toolName = (part: Parameters<typeof getToolName>[0]) =>
  getToolName(part).replace(/^mcp__taskapp__/, '');

function Conversation({
  chatId,
  initial,
  active,
}: {
  chatId: string;
  initial: AgentMessage[];
  active: boolean;
}) {
  const trpc = useTRPC();
  const phone = useIsPhone();
  const queryClient = useQueryClient();
  const pageContext = useAgentContext();
  // Removing the chip suppresses the page until the page changes.
  const [hiddenFor, setHiddenFor] = useState<string | null>(null);
  const context =
    pageContext && hiddenFor !== `${pageContext.kind}:${pageContext.id}` ? pageContext : null;
  const [input, setInput] = useState('');

  const { messages, sendMessage, status, stop, error, regenerate, clearError } =
    useChat<AgentMessage>({
      id: chatId,
      messages: initial,
      transport: new DefaultChatTransport({
        api: '/agent/chat',
        headers: workspaceHeaders,
        credentials: 'include',
        // The server holds the history: send only the new message (and the page it was sent from).
        prepareSendMessagesRequest: ({ id, messages }) => {
          const message = messages.at(-1)!;
          return { body: { chatId: id, message, context: message.metadata?.context ?? null } };
        },
      }),
      onError: (err) => {
        if (/Sign-in required/.test(err.message)) {
          showLogin(queryClient);
        }
      },
      onFinish: () => {
        void queryClient.invalidateQueries({ queryKey: trpc.agent.list.queryKey() });
        // So reopening this chat from the history later shows this turn.
        void queryClient.invalidateQueries({ queryKey: trpc.agent.get.queryKey({ id: chatId }) });
      },
    });

  // When a write tool's result arrives, refetch everything: the page behind shows the change.
  // Steps already in a reopened chat are history, not news.
  const seen = useRef<Set<string> | null>(null);
  seen.current ??= new Set(
    initial.flatMap((m) => m.parts.filter(isToolUIPart).map((p) => p.toolCallId)),
  );
  useEffect(() => {
    let wrote = false;
    for (const m of messages) {
      for (const part of m.parts) {
        if (!isToolUIPart(part) || part.state !== 'output-available') continue;
        if (seen.current!.has(part.toolCallId)) continue;
        seen.current!.add(part.toolCallId);
        if (isWriteTool(toolName(part))) wrote = true;
      }
    }
    if (wrote) void queryClient.invalidateQueries();
  }, [messages, queryClient]);

  const busy = status === 'submitted' || status === 'streaming';
  // The bottom bar's tab shows a working spinner, then an unread dot if it finished out of sight.
  useEffect(() => agentPanel.setBusy(chatId, busy), [chatId, busy]);
  // Replies stopped in this session (the server marks them too, for when the chat is reopened).
  const [stopped, setStopped] = useState<ReadonlySet<string>>(new Set());
  const stopReply = () => {
    const last = messages.at(-1);
    if (last?.role === 'assistant') setStopped((s) => new Set(s).add(last.id));
    void stop();
  };
  const send = () => {
    const text = input.trim();
    if (!text || busy) return;
    setInput('');
    void sendMessage({ text, metadata: context ? { context } : {} });
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, status]);

  return (
    <>
      <div ref={scrollRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-3">
        {messages.length === 0 && <EmptyState context={context} />}
        {messages.map((m) => (
          <MessageView
            key={m.id}
            message={m}
            done={!busy || m !== messages.at(-1)}
            stopped={!!m.metadata?.stopped || stopped.has(m.id)}
          />
        ))}
        {status === 'submitted' && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" aria-hidden /> Thinking…
          </p>
        )}
        {error && (
          <div className="flex items-start gap-2 rounded-md border border-border p-2 text-sm">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-destructive" aria-hidden />
            <p className="min-w-0 flex-1 break-words">
              <span className="font-medium">Couldn't get a reply.</span> {errorText(error)}
            </p>
            <Button
              size="xs"
              variant="outline"
              onClick={() => {
                clearError();
                void regenerate();
              }}
            >
              Retry
            </Button>
          </div>
        )}
      </div>
      <form
        className="shrink-0 p-2"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        {/* Linear's composer: the page being sent on top, the field, then the actions. */}
        <div className="rounded-lg border border-input bg-background focus-within:border-ring">
          {context && (
            <div className="flex items-center gap-1.5 border-b border-border px-2.5 py-1.5 text-xs text-muted-foreground">
              <ContextIcon kind={context.kind} />
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="min-w-0 flex-1 truncate">{context.label}</span>
                </TooltipTrigger>
                <TooltipContent>Sent with your messages: {context.label}</TooltipContent>
              </Tooltip>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Don't send this page"
                className="text-muted-foreground hover:text-foreground"
                onClick={() => setHiddenFor(`${context.kind}:${context.id}`)}
              >
                <X />
              </Button>
            </div>
          )}
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
            rows={2}
            // A new or reopened chat starts with the cursor in the field (not on phones: the keyboard).
            autoFocus={!phone && active}
            placeholder="Ask the agent…"
            aria-label="Message the agent"
            className="max-h-40 min-h-12 resize-none border-0 bg-transparent px-2.5 py-2 shadow-none focus-visible:ring-0 dark:bg-transparent"
          />
          <div className="flex justify-end px-1.5 pb-1.5">
            {busy ? (
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                aria-label="Stop"
                onClick={stopReply}
                className="rounded-full"
              >
                <Square className="size-2.5 fill-current" />
              </Button>
            ) : (
              <Button
                type="submit"
                size="icon-sm"
                aria-label="Send"
                disabled={!input.trim()}
                className="rounded-full"
              >
                <ArrowUp />
              </Button>
            )}
          </div>
        </div>
      </form>
    </>
  );
}

function ContextIcon({ kind }: { kind: AgentContext['kind'] }) {
  const Icon = kind === 'issue' ? Copy : kind === 'project' ? Box : Target;
  return <Icon className="size-3.5 shrink-0" aria-hidden />;
}

function errorText(error: Error) {
  // The transport puts the response body in the message; ours is `{ "error": "..." }`.
  try {
    const parsed = JSON.parse(error.message) as { error?: string };
    if (parsed.error) return parsed.error;
  } catch {
    // not JSON
  }
  return error.message;
}

function EmptyState({ context }: { context: AgentContext | null }) {
  return (
    <div className="mt-6 space-y-1 text-center text-sm text-muted-foreground">
      <Sparkles className="mx-auto mb-2 size-5" aria-hidden />
      <p className="font-medium text-foreground">Ask about your work, or have it changed</p>
      <p>
        {context
          ? `“Summarize this”, “what's blocking this?”, “break this into sub-issues”.`
          : `“What's due this week?”, “move TSK-12 to In Progress”.`}
      </p>
    </div>
  );
}

function MessageView({
  message,
  done,
  stopped,
}: {
  message: AgentMessage;
  done: boolean;
  stopped: boolean;
}) {
  if (message.role === 'user') {
    const text = message.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
    return (
      <div className="flex flex-col items-end gap-1">
        {message.metadata?.context && (
          <span className="max-w-[85%] truncate text-xs text-muted-foreground">
            On {message.metadata.context.label}
          </span>
        )}
        <p className="max-w-[85%] rounded-lg bg-muted px-2.5 py-1.5 text-sm break-words whitespace-pre-wrap">
          {text}
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-2 text-sm">
      {message.parts.map((part, i) => {
        if (part.type === 'text') return <AgentMarkdown key={i} text={part.text} />;
        if (part.type === 'reasoning' && part.text.trim()) {
          return (
            <details key={i} className="group text-xs text-muted-foreground">
              <summary className="cursor-pointer select-none">
                {!done && part.state === 'streaming' ? 'Thinking…' : 'Thought'}
              </summary>
              <p className="mt-1 border-l border-border pl-2 whitespace-pre-wrap">{part.text}</p>
            </details>
          );
        }
        if (isToolUIPart(part)) return <ToolStep key={part.toolCallId} part={part} />;
        return null;
      })}
      {stopped ? (
        <p className="text-xs text-muted-foreground">Stopped.</p>
      ) : (
        done &&
        !message.parts.some((p) => p.type === 'text' && p.text.trim()) && (
          // Small local models sometimes end a turn after thinking, without acting or answering.
          <p className="text-xs text-muted-foreground">
            The agent ended without a reply. Ask it to continue.
          </p>
        )
      )}
    </div>
  );
}

function AgentMarkdown({ text }: { text: string }) {
  return (
    <div className="space-y-2 break-words [&_a]:text-primary [&_a]:underline [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:text-xs [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-2 [&_table]:text-xs [&_td]:border [&_td]:border-border [&_td]:px-1.5 [&_th]:border [&_th]:border-border [&_th]:px-1.5 [&_ul]:list-disc [&_ul]:pl-5">
      <Markdown remarkPlugins={[remarkGfm]} components={{ a: ReplyLink }}>
        {text}
      </Markdown>
    </div>
  );
}

/** `/issue/TSK-12` in a reply is a page of this workspace. */
function ReplyLink({ href = '', children }: ComponentProps<'a'>) {
  return isInternalPath(href) ? <Link to={href}>{children}</Link> : <a href={href}>{children}</a>;
}

type ToolPart = Extract<AgentMessage['parts'][number], { toolCallId: string }>;

function ToolStep({ part }: { part: ToolPart }) {
  const name = toolName(part);
  const step = describeStep(
    name,
    part.input,
    part.state === 'output-available' ? part.output : undefined,
  );
  const running = part.state === 'input-streaming' || part.state === 'input-available';
  const failed = part.state === 'output-error';
  return (
    <div className="flex items-start gap-2 rounded-md border border-border px-2 py-1 text-xs text-muted-foreground">
      {running ? (
        <Loader2 className="mt-0.5 size-3 shrink-0 animate-spin" aria-hidden />
      ) : failed ? (
        <AlertCircle className="mt-0.5 size-3 shrink-0 text-destructive" aria-hidden />
      ) : isWriteTool(name) ? (
        <Pencil className="mt-0.5 size-3 shrink-0" aria-hidden />
      ) : (
        <Check className="mt-0.5 size-3 shrink-0" aria-hidden />
      )}
      <span className="min-w-0 flex-1">
        {failed && <span className="sr-only">Failed: </span>}
        {step.verb}{' '}
        {step.target &&
          (step.href ? (
            <Link to={step.href} className="font-medium text-foreground hover:underline">
              {step.target}
            </Link>
          ) : (
            <span className="font-medium text-foreground">{step.target}</span>
          ))}
        {failed && <span className="block text-destructive">{part.errorText}</span>}
      </span>
    </div>
  );
}

function ChatHistory() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const panel = useAgentPanel();
  const chats = useQuery(trpc.agent.list.queryOptions());
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; title: string } | null>(null);
  const invalidate = () => queryClient.invalidateQueries({ queryKey: trpc.agent.list.queryKey() });
  const rename = useMutation(
    trpc.agent.rename.mutationOptions({
      meta: { errorToast: "Couldn't rename the chat" },
      onSettled: invalidate,
    }),
  );
  const remove = useMutation(
    trpc.agent.delete.mutationOptions({
      meta: { errorToast: "Couldn't delete the chat" },
      onSuccess: (_data, { id }) => {
        agentPanel.closeChat(id);
        setDeleting(null);
      },
      onSettled: invalidate,
    }),
  );
  if (chats.isPending) return <Loading className="m-auto" />;
  if (!chats.data?.length) {
    return <p className="m-auto text-sm text-muted-foreground">No chats yet.</p>;
  }
  return (
    <ul className="min-h-0 flex-1 overflow-y-auto p-1">
      {chats.data.map((chat) => (
        <li
          key={chat.id}
          className={cn(
            'group flex h-9 items-center gap-1 rounded-md px-2 text-sm hover:bg-accent',
            chat.id === panel.chatId && 'bg-accent',
          )}
        >
          {editing === chat.id ? (
            <Input
              autoFocus
              defaultValue={chat.title}
              aria-label="Chat title"
              className="h-7"
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setEditing(null);
                }
              }}
              onBlur={(e) => {
                const title = e.currentTarget.value.trim();
                if (title && title !== chat.title) rename.mutate({ id: chat.id, title });
                setEditing(null);
              }}
            />
          ) : (
            <>
              <Button
                variant="ghost"
                className="h-7 min-w-0 flex-1 justify-start truncate px-0 font-normal hover:bg-transparent"
                onClick={() => agentPanel.openChat(chat.id)}
              >
                <span className="truncate">{chat.title}</span>
              </Button>
              <span className="text-xs text-muted-foreground group-hover:hidden">
                {shortDate(chat.updatedAt)}
              </span>
              <span className="hidden gap-0.5 group-hover:flex group-focus-within:flex">
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Rename chat"
                  onClick={() => setEditing(chat.id)}
                >
                  <Pencil />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Delete chat"
                  onClick={() => setDeleting({ id: chat.id, title: chat.title })}
                >
                  <Trash2 />
                </Button>
              </span>
            </>
          )}
        </li>
      ))}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete chat?"
        description={`“${deleting?.title ?? ''}” and its messages will be deleted. Anything the agent changed stays changed.`}
        confirmLabel="Delete"
        pending={remove.isPending}
        onConfirm={() => deleting && remove.mutate({ id: deleting.id })}
      />
    </ul>
  );
}

function shortDate(at: Date | string) {
  const d = new Date(at);
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
