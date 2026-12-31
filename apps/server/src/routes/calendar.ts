import { Hono } from 'hono';
import { publicOrigin } from '../lib/public-origin';
import { CALENDAR_PATH, openCalendar, renderCalendarFeed } from '../services/calendar';

export const calendarRoutes = new Hono();

/**
 * Due dates as a subscribable iCalendar feed (`webcal://…/calendar.ics?workspace=…&token=…`), one per
 * person and workspace; without `workspace`, the first one's.
 */
calendarRoutes.get(CALENDAR_PATH, async (c) => {
  const workspace = await openCalendar(c.req.query('workspace'), c.req.query('token'));
  // 404 rather than 401: don't advertise the feed to someone without the token.
  if (!workspace) return c.text('Not found', 404);

  // Issue links point back at the app.
  return c.body(await renderCalendarFeed(publicOrigin(c), workspace), 200, {
    'Content-Type': 'text/calendar; charset=utf-8',
    'Content-Disposition': 'inline; filename="task-app.ics"',
    'Cache-Control': 'no-store',
  });
});
