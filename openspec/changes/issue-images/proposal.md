# Proposal

## Why

Issues are text-only. Screenshots of a bug, a photo of a whiteboard or a design mock-up have nowhere to
live, so they end up in another app with a link pasted in. Linear lets you paste an image straight into a
description or comment; Task App should too, and it should work hosted, from a phone, and through
Obsidian and Claude.

## What Changes

- Images are uploaded to the server and stored in a new Postgres table (`issue_images`) behind a small storage
  interface, so a different backend (S3, Supabase Storage) can replace it later.
- An image is referenced from Markdown as `![alt](/files/<id>)`. Descriptions and comments are already
  Markdown, so nothing about how they are saved, diffed (history) or merged changes.
- An image belongs to a workspace. `GET /files/:id` serves it to people in that workspace (session cookie) and to a
  machine (bearer `API_TOKEN`, which acts for the server owner), and to nobody else. Content is immutable per id, so it is
  cached hard. SVG is not accepted.
- Upload is a plain route (`POST /files`, the file as the body), capped at 10 MB; the web app downscales photos to ~2000px and
  re-encodes to WebP/JPEG first.
- The Markdown editor takes paste, drop and a toolbar/photo button (phone: photo library or camera). Images render
  inline in the editor and open in a lightbox.
- Unreferenced images are swept by a runtime like `trash-runtime`, which covers a purged issue's too.
- Obsidian: the connector copies referenced images into `<vault>/<OBSIDIAN_FOLDER>/attachments/` and writes
  `![[file]]` in the note, and maps those back to uploaded images when it reads a note.
- MCP: `get_issue` and comment reads let Claude see images; a later `add_image` tool lets Claude attach one.

Delivery is phased: (1) upload + render + serve, (2) orphan cleanup, (3) Obsidian, (4) MCP.

## Capabilities

### New Capabilities

- `issue-images`: uploading, storing, serving, embedding, viewing and cleaning up images in issue
  descriptions and comments, and how they sync to Obsidian and appear over MCP.

### Modified Capabilities

<!-- None: no existing spec's requirements change. `mcp-connector` covers the OAuth/HTTP transport only. -->

## Impact

- **Schema changes: yes.** New table `issue_images` + Drizzle migration (`pnpm db:generate`). It is covered by the
  Supabase RLS lockdown in `db/migrate.ts` automatically.
- **Server:** new `services/images.ts`, `routes/files.ts` (mounted in `main.ts`), sweep added to
  `services/trash-runtime.ts`, tools in `tools.ts`.
- **Web:** `ui/markdown-editor.tsx` + `lib/markdown/` (paste/drop handlers, image widget decoration, toolbar
  button), a lightbox component, client-side image resizing, the create sheet's inline toolbar.
- **Connectors:** `packages/connectors/src/connectors/obsidian/` (`note.ts`, `index.ts`, merge) and the
  `ConnectorContext` (a way to read image bytes by id and create one from bytes).
- **Front doors:** web UI (all phases), connectors (phase 3), MCP (phase 4). tRPC gets no new procedures;
  upload is a plain HTTP route because tRPC does not carry files well.
- **Storage growth:** Supabase's free tier is ~500 MB; the downscale and size cap are what keep this inside it.

## Non-goals

- Images in project or initiative descriptions, project updates, or the Inbox (the editor takes an opt-in prop, so
  they can be added later).
- A generic file/attachment feature (PDFs, zips) or the Linear "Attachments" list; this is images only.
- SVG, animated formats or video.
- Image editing (crop, annotate), alt-text generation, OCR or semantic search over images.
- Per-image revocation or sharing links; access is being in the workspace.
- Migrating to external object storage now (only the interface seam).
- Obsidian sync for images created in Obsidian that are not already known (see design: new vault images are
  uploaded on the next note change, within the size cap).
