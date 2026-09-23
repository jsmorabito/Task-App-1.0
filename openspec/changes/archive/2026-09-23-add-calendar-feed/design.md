# Design

## Decisions

### A pulled feed, not a push

Every calendar app can subscribe to an `.ics` URL; none of them needs an account or OAuth on our side, and the
server stays stateless (no sync bookkeeping, nothing to reconcile). The price is latency: Apple refreshes as
often as every 5 minutes, Google every few hours. `REFRESH-INTERVAL`/`X-PUBLISHED-TTL` ask for 15 minutes.

### Its own token, in the URL

Calendar apps can't send an `Authorization` header or the session cookie, so the credential is `?token=`. It is
not `API_TOKEN`: the calendar URL gets stored in calendar apps and synced to their clouds, and leaking it should
expose due tasks read-only, not writes or `/mcp`. Compared in constant time (SHA-256 of both sides). Without a
token the feed follows the rest of a login-less local setup (open); once sign-in is enabled — always in
production — it is off until `CALENDAR_TOKEN` is set, so it's never a way around the login. Failures are 404,
not 401. Rotating the token revokes old subscriptions.

### Events

- All-day, floating dates (`DTSTART;VALUE=DATE`, exclusive `DTEND` the next day): due on that calendar day
  wherever the owner is, and no timezone table to emit.
- `UID` = issue uuid, so changing a due date moves the event instead of duplicating it.
- Only issues whose state type isn't completed/canceled: finishing a task removes it from the calendar.
- `SUMMARY` = `TSK-12 Title`; `DESCRIPTION` = the Markdown description + a link; `URL` = the link.
  `TRANSP:TRANSPARENT` so tasks don't mark the day busy.
- Links use `X-Forwarded-Proto`/`-Host` when present, since behind Render the request URL is the internal one.

### Settings builds the URL

The server knows the path and token; only the browser knows the origin the owner reached the app on (localhost,
a Tailscale name, the Render domain). Settings joins them and warns when the origin is localhost, which a phone
can't reach.
