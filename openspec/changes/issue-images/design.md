# Design

## Context

Descriptions and comments are Markdown strings edited in CodeMirror (`ui/markdown-editor.tsx`, extensions in
`lib/markdown/`). They have no image support today. The server is one Hono process that also serves the SPA; tRPC is
session-guarded, machines use `API_TOKEN`, and `main.ts` mounts plain routes next to `/trpc` (`routes/*.ts`).
Hosted, the disk is ephemeral and the database is Supabase (~500 MB free). Obsidian sync (`packages/connectors`)
three-way-merges the note body against `issues.description`, and writes must be idempotent or the watcher loops.
See proposal.md for motivation and phases.

## Goals / Non-Goals

**Goals:**

- Pasting an image works the same locally, hosted and on a phone, with no new service.
- The image reference is plain Markdown, so history, merge and every front door keep working unchanged.
- No way to turn an upload into stored XSS or an open file server.

**Non-Goals:**

- A general attachment system, deduplication across issues, thumbnails/variants (original only, already downscaled).
- Streaming or range requests; images are small enough to send whole.

## Decisions

### 1. Bytes in Postgres (`bytea`), behind `services/images.ts`

`issue_images(id uuid pk, workspace_id → workspaces, mime text, bytes bytea, source text, user_id → users, unused_since, created_at)`.
Only `services/images.ts` touches the table, so another backend replaces that one file.

- _Why:_ it is the only option that works unchanged local-first, hosted (ephemeral disk), self-hosted (its backup is a
  database dump) and through `scripts/push-db-to-cloud.sh`, with no credential or service to add. Size is bounded by the
  downscale + 10 MB cap.
- _Alternatives:_ files on disk (lost on Render redeploys, not in the backup); S3/Supabase Storage (best scale, but a second
  system to configure).
- Nothing but the serving route reads `bytes`.

### 2. Reference by id in Markdown, nothing else

Text holds `![alt](/files/<uuid>)`. The row does not say which issue it is for: the text is the source of truth (Obsidian, MCP
and copying a description between issues all keep working), and a second record of it would have to be kept in step by every
writer. Whether an image is still used is decided by scanning text (decision 6).

The address names no workspace, because the text may be read anywhere: the row's `workspace_id` decides who may open it. Text
copied into another workspace shows the image only to people who are in both; to the rest it is a missing image.

### 3. Upload is `POST /files`, not tRPC

`routes/files.ts`: `POST /files` (the body is the file, `Content-Type: image/*`; the workspace from `X-Workspace` like every
request) and `GET /files/:id`. The type comes from **magic bytes** (PNG/JPEG/WebP/GIF); the declared one is ignored.

- `GET` can't rely on `X-Workspace` (an `<img>` sends no headers), so it looks the image up by id and asks `personIn()` for the
  account in that image's workspace. Not in it, suspended, or no such image: the same 404. No session and no token: 401.
- A raw `image/*` body, unlike a form, makes the browser ask first (CORS preflight), so another site can't post one.
- `GET` headers: `Content-Type` = the sniffed type, `X-Content-Type-Options: nosniff`,
  `Cache-Control: private, max-age=31536000, immutable`, and `Content-Security-Policy: default-src 'none'; sandbox`, so a file
  opened in a tab of its own can't run anything.
- SVG is rejected outright (scripts); GIFs are stored as they are.
- Body size limit on the route (Hono `bodyLimit`), so a huge body is refused before it is buffered.

### 4. Client downscale, then upload

`lib/imageUpload.ts`: decode with `createImageBitmap` (honors EXIF orientation), cap the longer side at 2000px (a long, narrow screenshot keeps up to 1200px of its shorter side, within what a canvas holds), one file at a time, animated files untouched, encode
WebP (where unsupported: PNG for a PNG that stays small, else JPEG). GIFs and small PNG/WebP files go as they are; a JPEG is
always re-encoded, which drops what a camera writes into it (where the photo was taken). Shared by paste, drop and the picker.

- _Why client-side:_ it is what keeps hosted storage inside the free tier and uploads quick on a phone.

### 5. Editor integration, opt-in per editor

`MarkdownEditor` takes `images` (uploads on) and `onUploading(busy)`; its handle has `pickImages()`. Paste, drop and the picker
all go through `lib/markdown/imageUpload.ts`.

- **An upload in progress is a decoration, not text.** A state field keeps its position through edits and shows
  "Uploading…"; the reference is inserted there when it is done. A placeholder in the text would be saved by the editor's
  blur, sent with a comment or synced to Obsidian. Files added together are inserted together, in order.
- While one runs, Comment and Create wait for it (`onUploading`). If the editor is gone by the time it ends, a toast says so.
- An insertion into an editor without focus is saved like a checkbox tap (no blur will come).
- Rendering: `liveDecorations.ts` draws `![alt](/files/…)` as the image; with the cursor on its line the raw text shows too,
  above the image, so it can be edited or deleted. Every editor renders; only those with `images` upload.
  Only `/files/<uuid>` is an image; any other address stays text, so pasted Markdown can't make the page load remote images.
- Posted comments are plain text, so `CommentBody` splits the references out (`splitImages`, pure).
- One app-wide `Lightbox` (`openLightbox`, mounted in `Layout`). An image that can't be loaded shows its alt text instead.
- Buttons: the phone toolbar, the comment box, the create dialog, and "Add image…" in the issue's "…" menu.
- Enabled for issue descriptions, issue comments and the create dialog/sheet. Project and initiative editors don't upload.

### 6. Cleanup: a reference scan in `trash-runtime`

`deleteUnusedImagesEverywhere()` (hourly, with the existing purge) looks for ids in every text whose images are shown
(`IMAGE_TEXTS`: issue, recurring issue, project, milestone and initiative descriptions, issue and project comments, project
updates), whatever the workspace, trashed ones included. An image found in none gets `unused_since`; one found again loses it;
one unused for 24 hours is deleted.

- _Why count from when it became unused, not from the upload:_ an old image cut from one issue to be pasted into another is
  unused for a moment, and a cleanup in between would delete it.
- History isn't scanned: it says only that a description changed, not what it said.
- A purged issue's images need no bookkeeping in the purge itself.
- A unit test fails when a new `description` or `body` column is neither scanned nor named as plain text.

### 7. Obsidian: attachment files are a derived view

Per the connector's invariants (idempotent writes, never destroy user data, merge don't overwrite):

- `ConnectorContext` gains `images: { read(id): Promise<{ bytes, mime } | null>; create(bytes): Promise<string | null> }`
  (a thin wrapper of the service; connectors never touch the DB).
- **Render (issue → note):** `renderNote` receives a resolver; `![alt](/files/<id>)` becomes `![[<name>]]` where `name` is
  `<identifier> <short-id>.<ext>` (stable, so re-renders are byte-identical). The file is written to
  `<vault>/<folder>/attachments/` only if absent (an id's bytes never change), atomically, and never deleted by the sync.
- **Parse (note → issue):** an `![[x.ext]]` whose file is in the vault (by path, else by name; hidden folders excluded) and is a
  supported image ≤ 10 MB is uploaded **once** and mapped back to `/files/<id>`; the name↔id map is kept in
  `connector_state` so the same file is not re-uploaded and the round trip is a fixed point.
  Anything else (missing, wrong type, too big) stays text. A file whose contents changed is another image.
- **Only an embed written in the note is uploaded.** One that arrived in the issue's text (a webhook, a colleague, Claude) stays
  text, or it could name a private file in the vault and have it published to the workspace.
- `base` snapshots store the **issue-side** (`/files/<id>`) form, so the three-way merge compares like with like and
  the embed rewriting cannot register as a user edit. Pure functions in `images.ts` (rewrite both ways) are unit-tested.
- Deleting a note/attachment never deletes an image or issue (the existing rule).

### 8. MCP

- **Seeing:** a tool may name the images in its result (`ToolDef.images`); `mcp-tools.ts` adds them as `image` blocks after the
  JSON, each after a line with its address. `get_issue` shows the first few of the description and comments and names the
  rest; `get_image` shows one, from any text.
- **Limits:** a whole answer stays under 1 MB, its text included (Claude's apps reportedly refuse more); at most 5 images; none
  over 730 kB, with a side over 8000px (the API refuses the whole request) or damaged. Those are named as openable only in the app.
- _No re-encoding on the server:_ the web already shrinks what it uploads, and an image library is a native dependency.
- Only images of the connection's workspace, even for someone in several: another's is the same as a missing one.
- The in-app agent gets the text alone (its model may not take images, and a result is stored with the chat).
- **Adding:** `add_image({ data? | url?, alt?, ref? })` returns the Markdown to use in any text; with `ref` it goes at the end of
  that issue's description, through `updateIssueTx` with the row locked. A `url` goes through the **same SSRF guard as link
  previews** (`fetchPublicFile`: every redirect checked, 15s, 10 MB), then the same type check as an upload. No delete tool.
- **Checked and cleaned** (`image-file.ts`, pure): a cut-off or damaged file is refused, because a model's base64 often is, and a
  JPEG loses its metadata (where it was taken) but not which way up it is, as the web's re-encoding does.

### 9. Phasing and independence

Each phase ships on its own and leaves the app consistent: phase 1 alone is complete for the web; phase 2 only reclaims
space; phases 3 and 4 only add front doors. Specs hold the behavior; the phase order is in tasks.md.

## Risks / Trade-offs

- **DB growth / bloat** (bytea rows are TOASTed, and large rows slow `pg_dump`/the cloud copy) → client downscale, 10 MB cap,
  the sweep, and one file to replace for moving to object storage later. Revisit if the table passes a few hundred MB.
- **Stored XSS / content sniffing** → sniff magic bytes, no SVG, `nosniff`, `sandbox` CSP, `inline` only for image types.
- **Privacy: remote images in pasted Markdown** → only `/files/<uuid>` is rendered as an image.
- **Cookie-authed GET via `<img>`** (cross-site embedding) → the SameSite=Lax cookie is not sent on cross-site subresource
  loads; no state change on GET.
- **A cached image outlives access** (someone removed from a workspace, on the browser that already loaded it) → they had seen
  it; `private` keeps it out of shared caches.
- **A pasted image is uploaded before the text is saved** → orphans are possible by design; the 24h sweep covers it.
- **Obsidian loop or data loss** → fixed-point rendering, a persisted name↔id map, atomic writes, never delete vault files;
  this is the riskiest phase, so it carries its own unit tests (rewrite/round-trip) and a scratch-vault manual test.
- **Reference scan cost** (`position()` over all descriptions/comments hourly) → fine at personal scale; if it grows, add
  a derived `image_refs` table written in the issue/comment write paths.

## Migration Plan

1. `pnpm db:generate` for the new table; migrations run on boot. RLS is enabled on it automatically on Supabase.
2. Ship phase 1 with the route and the table; existing data is untouched (additive).
3. Rollback: stop referencing `/files/…` (nothing depends on it); the table can be dropped; text that already holds a
   reference just shows the placeholder.
4. `scripts/push-db-to-cloud.sh` already copies all tables, so existing local images reach the hosted DB; check its
   table allow-list refuses nothing new.

## Open Questions

- Whether to also re-encode PNG screenshots to WebP on the client (smaller, but text-heavy screenshots can blur at
  low quality). Start at high quality and tune with real use; no spec impact.
- Whether Obsidian's embed name should use the first words of the alt text for readability. Cosmetic; `<identifier> <short-id>`
  is the default.
