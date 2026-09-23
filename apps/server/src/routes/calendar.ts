import { Hono } from 'hono';
import {
  CALENDAR_PATH,
  calendarFeedEnabled,
  checkCalendarToken,
  renderCalendarFeed,
} from '../services/calendar';

export const calendarRoutes = new Hono();

/** Due dates as a subscribable iCalendar feed (`webcal://…/calendar.ics?token=…`). */
calendarRoutes.get(CALENDAR_PATH, async (c) => {
  // 404 rather than 401 either way: don't advertise the feed to someone without the token.
  if (!calendarFeedEnabled() || !checkCalendarToken(c.req.query('token'))) {
    return c.text('Not found', 404);
  }

  // Issue links point back at the app. Behind a proxy (Render, Tailscale serve) the request URL
  // is the internal one, so prefer what the proxy says the client asked for.
  const url = new URL(c.req.url);
  const proto =
    c.req.header('x-forwarded-proto')?.split(',')[0]?.trim() || url.protocol.slice(0, -1);
  const host = c.req.header('x-forwarded-host')?.split(',')[0]?.trim() || url.host;

  return c.body(await renderCalendarFeed(`${proto}://${host}`), 200, {
    'Content-Type': 'text/calendar; charset=utf-8',
    'Content-Disposition': 'inline; filename="task-app.ics"',
    'Cache-Control': 'no-store',
  });
});
