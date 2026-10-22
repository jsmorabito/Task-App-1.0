# Tasks

## 1. Server

- [x] 1.1 `services/ical.ts`: escape, fold (75 octets, code-point safe), render all-day events.
- [x] 1.2 `services/calendar.ts`: open issues with a due date; token check; feed path for Settings.
- [x] 1.3 `routes/calendar.ts` (`GET /calendar.ics`), mounted in `main.ts`; `CALENDAR_TOKEN` in `env.ts`.
- [x] 1.4 tRPC `calendar.feed`.

## 2. Web and config

- [x] 2.1 Settings → Calendar: URL, Copy, `webcal://` Subscribe, localhost hint, "off" state.
- [x] 2.2 Vite proxies `/calendar.ics`; `CALENDAR_TOKEN` in `.env.example` and `render.yaml`.

## 3. Verification

- [x] 3.1 `pnpm typecheck`.
- [x] 3.2 `pnpm test` (`ical.test.ts`).
- [x] 3.3 Scratch DB: open dated issue listed, undated and completed ones not; missing/wrong token → 404;
      forwarded proto/host used in links; Settings at desktop and phone widths.
