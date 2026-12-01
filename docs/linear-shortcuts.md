# Linear's keyboard shortcuts — reference

Linear's full shortcut sheet (captured 2026-10-04), for binding new features to the same keys as they
land. **Bound** = live in the app (`apps/web/src/lib/shortcuts.ts` is the source of truth for those).
**Later** = no feature yet; use this key when it's built. **Skip** = doesn't apply (multi-user,
or the browser owns the key).

`⌘` = Cmd on Mac / Ctrl elsewhere. "G then I" = press G, release, press I.

## General

| Action                  | Keys     | Status                                      |
| ----------------------- | -------- | ------------------------------------------- |
| Open command menu       | ⌘K       | Bound                                       |
| Save or submit          | ⌘Enter   | Bound                                       |
| Send comment            | ⌘Enter   | Bound                                       |
| Back                    | Esc      | Bound (issue / project / initiative pages)  |
| Open search             | /        | Bound (opens the palette)                   |
| Open help menu          | ?        | Bound to the shortcuts sheet (no help menu) |
| View keyboard shortcuts | ⌘/       | Bound                                       |
| Switch workspace        | O then W | Skip (one workspace)                        |
| Log out                 | ⌥⇧Q      | Bound (only when sign-in is on)             |

## Navigation

| Action                    | Keys     | Status                               |
| ------------------------- | -------- | ------------------------------------ |
| Toggle left sidebar       | [        | Bound (⌘\ kept too)                  |
| Toggle right sidebar      | ]        | Later (collapsible properties panel) |
| Open issue                | O then I | Bound                                |
| Open parent issue         | ⌘⇧↑      | Bound                                |
| Open sub-issue            | ⌘⇧↓      | Bound (opens the first one)          |
| Go to team                | Ctrl⇧1–9 | Bound                                |
| Go to inbox               | G then I | Bound                                |
| Go to Agent               | G then J | Later                                |
| Go to my issues           | G then M | Bound (= all issues; single user)    |
| Go to triage              | G then T | Bound (the workspace Triage page)    |
| Go to drafts              | G then D | Later (drafts)                       |
| Go to active issues       | G then A | Later (team views)                   |
| Go to backlog             | G then B | Later (team views)                   |
| Open team archive         | G then X | Bound (opens Trash)                  |
| Go to all issues          | G then E | Bound                                |
| Go to cycles              | G then C | Later (cycles UI)                    |
| Go to Loops               | G then L | Later                                |
| Go to current cycle       | G then V | Later (cycles UI)                    |
| Go to upcoming cycle      | G then W | Later (cycles UI)                    |
| Go to projects            | G then P | Bound                                |
| Go to reviews             | G then R | Later                                |
| Go to settings            | G then S | Bound                                |
| Open a favorite           | O then F | Bound                                |
| Open a project            | O then P | Bound                                |
| Open a cycle              | O then C | Later (cycles UI)                    |
| Open a user               | O then U | Skip (single user)                   |
| Open a team               | O then T | Bound                                |
| Open view                 | O then V | Later (saved views)                  |
| Open a document           | O then D | Later (documents)                    |
| Go to initiatives         | G then N | Bound                                |
| Go to dashboards          | G then - | Later                                |
| Open initiative           | O then N | Bound                                |
| Go to customers           | G then Q | Skip                                 |
| Open a customer           | O then Q | Skip                                 |
| Open link from last toast | ⌘⌥O      | Bound                                |
| Dismiss all toasts        | ⌘⌥X      | Bound                                |
| Show display options      | ⇧V       | Later (list display options)         |

Ours, not Linear's: **G then U** → Upcoming.

## Issues

| Action                        | Keys     | Status                              |
| ----------------------------- | -------- | ----------------------------------- |
| New issue                     | C        | Bound                               |
| New issue from template       | ⌥C       | Later (templates)                   |
| New issue in full screen view | V        | Later                               |
| Assign issue to user          | A        | Skip (single user)                  |
| Assign to me                  | I        | Skip (single user)                  |
| Apply template to issue       | Ctrl⌥⇧T  | Later (templates)                   |
| Change labels                 | L        | Bound (issue page)                  |
| Change issue status           | S        | Bound (issue page, lists, boards)   |
| Change priority               | P        | Bound (issue page, lists, boards)   |
| Change estimate               | ⇧E       | Later (estimates)                   |
| Set due date                  | ⇧D       | Bound (issue page)                  |
| Remove due date               | ⌘⇧D      | Bound (issue page, selected row)    |
| Rename                        | ⇧R       | Bound (issue page)                  |
| Focus issue description input | Ctrl⇧I   | Bound                               |
| Mark as favorite              | ⌥F       | Bound (issue page, selected row)    |
| Remind about issue            | ⇧H       | Bound                               |
| Move to another team          | ⌘⇧M      | Bound (issue page)                  |
| Delete issue                  | ⌘⌫       | Bound (issue page, selected row)    |
| Restore issue                 | #        | Bound (trashed issue page)          |
| Subscribe to issue            | ⇧S       | Skip (single user)                  |
| Manage issue subscribers      | ⌘⇧S      | Skip                                |
| Mark as blocked               | M then B | Bound (issue page, selected row)    |
| Mark as blocking              | M then X | Bound (issue page, selected row)    |
| Reference related issue       | M then R | Bound (issue page, selected row)    |
| Mark as duplicate             | M then M | Bound (issue page, selected row)    |
| Link any URL to issue…        | Ctrl L   | Bound                               |
| Copy issue id                 | ⌘.       | Bound                               |
| Copy git branch name          | ⌘⇧.      | Bound                               |
| Copy issue URL                | ⌘⇧,      | Bound                               |
| Copy issue title              | ⌘⇧'      | Bound                               |
| Copy everything as Markdown   | ⌘⌥C      | Bound                               |
| Copy as prompt                | ⌘⌥P      | Later (LLM prompt export)           |
| Create sub-issue              | ⌘⇧O      | Later (create dialog has no parent) |
| Add to cycle                  | ⇧C       | Later (cycles UI)                   |
| Add to project                | ⇧P       | Bound                               |
| Add to project milestone      | ⇧M       | Bound                               |
| Set parent issue              | ⌘⇧P      | Later (parent picker)               |
| Toggle links section          | Ctrl⇧L   | Later (collapsible Resources)       |

## Projects

| Action                          | Keys           | Status                    |
| ------------------------------- | -------------- | ------------------------- |
| New project                     | N then P       | Bound                     |
| Change project status           | P then S       | Bound                     |
| Change project initiatives      | P then N       | Bound                     |
| Change project lead             | P then A       | Skip (single user)        |
| Change project members          | P then M       | Skip (single user)        |
| Change project teams            | P then T       | Later (project teams)     |
| Change project labels           | P then L       | Later (project labels)    |
| Set start date                  | Ctrl⌥S         | Bound                     |
| Set target date                 | Ctrl⌥D         | Bound                     |
| Mark as favorite                | ⌥F             | Bound                     |
| Remind about project            | ⇧H             | Later (project reminders) |
| Open project updates & activity | ⌘U             | Bound                     |
| Write new project update        | ⌘⇧U            | Bound                     |
| Copy project ID / URL / title   | ⌘. / ⌘⇧, / ⌘⇧' | Bound                     |

## Initiatives

| Action                             | Keys           | Status                      |
| ---------------------------------- | -------------- | --------------------------- |
| Change initiative owner            | N then O       | Skip (single user)          |
| Set target date                    | Ctrl⌥D         | Bound (start date: Ctrl⌥S)  |
| Mark as favorite                   | ⌥F             | Bound                       |
| Remind about initiative            | ⇧H             | Later                       |
| Open initiative updates & activity | ⌘U             | Later (initiative activity) |
| Write new initiative update        | ⌘⇧U            | Later (initiative updates)  |
| Copy initiative ID / URL / title   | ⌘. / ⌘⇧, / ⌘⇧' | Bound                       |

## List / Board

| Action                        | Keys      | Status                               |
| ----------------------------- | --------- | ------------------------------------ |
| Peek into item                | Space     | Later (peek preview)                 |
| Open focused item             | Enter     | Bound (O too)                        |
| Select item                   | X         | Later (multi-select)                 |
| Select all items in a group   | ⌘⌥A       | Later (multi-select)                 |
| Select all items              | ⌘A        | Later (multi-select)                 |
| Clear selection               | Esc       | Bound                                |
| Toggle layout view            | ⌘B        | Later (list ↔ board toggle)          |
| Copy page URL                 | ⌘⇧C       | Bound                                |
| Move up / down                | ↑ K / ↓ J | Bound                                |
| Move right / left             | → / ←     | Bound (L / H too)                    |
| Select multiple items         | ⇧Click    | Later (multi-select)                 |
| Move to top of the group      | ⌥⇧↑       | Later (keyboard reorder)             |
| Move one position up / down   | ⌥↑ / ⌥↓   | Later (keyboard reorder)             |
| Move to bottom of the group   | ⌥⇧↓       | Later (keyboard reorder)             |
| Move to the left/right column | ⌥← / ⌥→   | Later (keyboard reorder, week board) |
| Collapse/expand row           | T         | Later (collapsible groups)           |
| Collapse/expand all rows      | ⌥T        | Later                                |

## Timeline (all Later — no timeline view yet)

Toggle project list ⇧{ · Select project / milestone X · next / previous → / ← · Deselect Esc ·
Keep dependencies & milestones in place ⌘+drag · Shift dependencies ⇧+drag project · Shift subsequent
milestones ⇧+drag milestone · Zoom in/out ⌘+scroll, - / = · Zoom to year Y, quarter Q, month M, week W.

## Comments

| Action           | Keys   | Status                  |
| ---------------- | ------ | ----------------------- |
| Comment on issue | Ctrl M | Bound                   |
| Reply to comment | R      | Later (comment replies) |

## Reviews (Skip — no code review)

Split/unified ⌘B · display options ⇧V · line wrapping W then L · structural highlighting S then H ·
file filter T · search in files ⌘F · collapse hovered/all files ⌥⇧T · mark reviewed A / ⌥A · full
window . · reviewers ⇧R · quick approve R then A · submit R then S · approve ⌘Enter · comment ⌘⇧Enter ·
request changes ⌘⌥Enter.

## Inbox

| Action                        | Keys   | Status                |
| ----------------------------- | ------ | --------------------- |
| Delete notification           | E or ⌫ | Bound (archives)      |
| Delete all read notifications | ⇧⌫     | Bound (archives read) |
| Mark as read/unread           | U      | Bound                 |
| Mark all as read              | ⌥U     | Bound                 |
| Snooze notification           | H      | Later (inbox snooze)  |

## Filters (all Later — no filter bar yet)

Add filter F · Clear all filters ⌥⇧F · Clear last filter ⇧F.

## Triage (Bound)

Snooze H · Accept 1 · Decline 2 · Mark as duplicate 3. Ours: Route to team R (an unrouted issue).

## Editor

| Action                  | Keys     | Status                        |
| ----------------------- | -------- | ----------------------------- |
| Bold / Italic           | ⌘B / ⌘I  | Bound                         |
| Underline               | ⌘U       | Skip (no Markdown underline)  |
| Strikethrough           | ⌘⇧X      | Bound                         |
| Attach image/file       | ⌘⇧U      | Later (uploads)               |
| Inline code             | ⌘E       | Bound                         |
| Turn text into link     | ⌘K       | Bound (with text selected)    |
| Blockquote              | ⌥⇧.      | Bound                         |
| Regular text            | ⌘⌥0      | Later                         |
| Heading 1–4             | ⌘⌥1–4    | Later                         |
| Collapsible section     | ⌘⇧6      | Later                         |
| Checklist               | ⌘⇧7      | Bound                         |
| Toggle checklist        | ⌘Enter   | Later (conflicts with submit) |
| Toggle nested checklist | ⌘⇧Enter  | Later                         |
| Bulleted list           | ⌘⇧8      | Bound                         |
| Numbered list           | ⌘⇧9      | Bound                         |
| Code block              | ⌘⇧\      | Later                         |
| Move selection up/down  | ⌥↑ / ⌥↓  | Later                         |
| Undo / Redo             | ⌘Z / ⌘⇧Z | Bound (CodeMirror)            |

Markdown typing shortcuts (`#`, `-`, `1.`, `[]`, `>`, ` ``` `, `|--`, `***`, `>>>` then Space):
plain Markdown already; auto-formatting them is Later (would need a rich-text editor).

## Tabs (Later — browsers reserve most of these; revisit in the Tauri wrapper)

New ⌘T · Close ⌘W · Close others ⌘⌥W · Reopen ⌘⇧T · Next ⌘⇧] or → · Previous ⌘⇧[ or ← · Last ⌘9 ·
Open tab… ⌘⇧A · Pin Ctrl⇧P.

## Find in page (Skip in the browser; Later in Tauri)

Open ⌘F · Next ⌘G · Previous ⌘⇧G.
