# Tasks

## 1. Phase 1 — Schema, service and route

- [x] 1.1 Add `issueImages` to `apps/server/src/db/schema.ts` (id, workspace_id, mime, bytes, source, user_id, created_at) and run `pnpm db:generate`; verify the migration applies on a scratch DB
- [x] 1.2 Write `services/images.ts`: `sniffImage` (pure: PNG/JPEG/WebP/GIF by magic bytes), `createImage` and `openImage` (only for someone in the image's workspace); verify `images.test.ts` covers each type, SVG, HTML and truncated data
- [x] 1.3 Add `routes/files.ts` (`POST /files` with `bodyLimit`, `GET /files/:id`), mount it in `main.ts` and add `/files` to the Vite proxy; verify with `files.db.test.ts`: 401 signed out, 201 and the headers on GET, 400 for SVG, 413 over 10 MB, 404 for a bad id, another workspace's image and an upload to another's workspace

## 2. Phase 1 — Web: upload, render, view

- [x] 2.1 Add `lib/imageUpload.ts` (shrink, re-encode, POST) and verify the size math with unit tests
- [x] 2.2 Add `lib/markdown/images.ts` (pure: the reference's grammar, `imageMarkdown`, `splitImages`) with unit tests; no other address counts as an image
- [x] 2.3 Add the upload extension (paste, drop, pick; an "Uploading…" decoration that moves with edits; insertion on lines of its own) with tests against a bare `EditorState`, and `images` / `onUploading` / `pickImages` on `MarkdownEditor`
- [x] 2.4 Draw references in `liveDecorations.ts`; add `components/Lightbox.tsx`; show images in posted comments; name them in the inbox preview
- [x] 2.5 Turn it on for the issue description, comments (desktop and phone) and the create dialog/sheet, with buttons; Comment and Create wait for uploads
- [x] 2.6 Verify in the browser: paste, drop two, reject an SVG, create an issue with one, lightbox by mouse and Esc, phone viewport
- [x] 2.7 Add an Images section to `CLAUDE.md`

## 3. Phase 2 — Orphan cleanup

- [ ] 3.1 Implement `sweepOrphanImagesEverywhere()` (24h grace; keeps ids found in any issue or recurring description, comment or history row, trashed issues included) and run it from `trash-runtime.ts`; verify with a DB test: unreferenced old image deleted, referenced kept, fresh kept, trashed issue's kept, purged issue's gone

## 4. Phase 3 — Obsidian

- [ ] 4.1 Add `ctx.images` (`read(id)`, `create(bytes, name, source)`) to `ConnectorContext` in `packages/connectors/src/types.ts` and implement it in `apps/server/src/services/connector-context.ts` via `services/images.ts`; verify typecheck and a connector-context test for round trip
- [ ] 4.2 Add pure rewrite functions in `obsidian/note.ts` (issue-form `/files/<id>` ⇄ note-form `![[name]]` given a resolver; unknown/unsupported embeds left as text) and verify `obsidian.test.ts` covers both directions, the fixed point (render→parse→render is byte-identical) and non-image embeds
- [ ] 4.3 In `obsidian/index.ts`, write referenced images to `<folder>/attachments/` atomically and only when absent, keep the name↔id map in `connector_state`, upload vault images once, and keep the `base` snapshot in issue-form; verify on a scratch vault: issue with image → note + file; add `![[x.png]]` in Obsidian → issue shows it; second sync writes nothing
- [ ] 4.3b Verify the never-destroy rules on the scratch vault: deleting a note or an attachment does not delete the issue or image (file reappears on next issue change); an oversized or missing embed stays text; the watcher does not loop
- [ ] 4.4 Update the Obsidian section of `CLAUDE.md` with the attachments invariants and verify it matches the code

## 5. Phase 4 — MCP

- [ ] 5.1 Return `image` content blocks from `get_issue` and the comment-reading tool in `tools.ts` (max N, each re-encoded to ≤ ~1 MB, text first); verify over stdio with a test client that an issue with two images yields two blocks and that over-limit images are skipped with a note
- [ ] 5.2 Add `add_image` (`data` base64 or `url`, `issue`, `alt`, `append`) using `createImage`; fetch URLs through the link-preview SSRF guard (public addresses only, redirects by hand, 4s, 10 MB, sniffed type) and append through `updateIssue` with `source: 'mcp'`; verify with tests: base64 ok, private URL refused, redirect-to-private refused, non-image refused, history row written; confirm there is no delete tool
- [ ] 5.3 Document the tools in `CLAUDE.md` and the MCP tool descriptions, and verify `tools/list` shows `add_image` with its description

## 6. Verification

- [ ] 6.1 Run `pnpm typecheck` and `pnpm test` (and the opt-in `*.db.test.ts` files against a scratch `TEST_DATABASE_URL`); verify everything passes
- [ ] 6.2 Run `openspec validate issue-images --strict` and walk each spec scenario against the running app (web, phone viewport, scratch vault, MCP client); verify none is unmet, then archive with `/opsx:archive`
