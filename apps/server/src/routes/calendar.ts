import { Hono } from 'hono';
import { publicOrigin } from '../lib/public-origin';
import { FIRST_WORKSPACE } from '../services/scope';
import { CALENDAR_PATH, checkCalendarToken, renderCalendarFeed } from '../services/calendar';

export const calendarRoutes = new Hono();

/** Due dates as a subscribable iCalendar feed (`webcal://…/calendar.ics?token=…`). */
calendarRoutes.get(CALENDAR_PATH, async (c) => {
  // 404 rather than 401: don't advertise the feed to someone without the token.
  if (!checkCalendarToken(c.req.query('token'))) {
    return c.text('Not found', 404);
  }

  // Issue links point back at the app.
  return c.body(await renderCalendarFeed(publicOrigin(c), FIRST_WORKSPACE), 200, {
    'Content-Type': 'text/calendar; charset=utf-8',
    'Content-Disposition': 'inline; filename="task-app.ics"',
    'Cache-Control': 'no-store',
  });
});
