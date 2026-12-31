import { workspaceHeaders } from './workspace';

let sent = 0;

/** Tells the server, which logs it for whoever runs it. A few per page load: a crash can repeat. */
export function reportCrash(error: unknown, component?: string | null) {
  if (sent++ >= 5) return;
  const { message, stack } = error instanceof Error ? error : { message: String(error), stack: '' };
  void fetch('/client-errors', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...workspaceHeaders() },
    credentials: 'same-origin',
    body: JSON.stringify({
      message: message.slice(0, 500),
      stack: stack?.slice(0, 4000),
      component: component?.slice(0, 2000),
      page: window.location.pathname.slice(0, 300),
    }),
  }).catch(() => {});
}
