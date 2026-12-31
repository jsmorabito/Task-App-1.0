# Spec Delta

## Purpose

Lets people put images in an issue's description and comments — like Linear's paste-a-screenshot — stored by
the server, shown inline, kept in sync with Obsidian notes, and visible to Claude over MCP.

## ADDED Requirements

### Requirement: Upload an image

The system SHALL accept an image upload from the web UI and return an id and a Markdown reference
(`![name](/files/<id>)`). It SHALL accept PNG, JPEG, WebP and GIF, and SHALL reject anything else (including
SVG) and any file over 10 MB, adding nothing. The type SHALL be decided from the file's bytes, not from its name or
the declared type. An upload requires a session (or the API token) with access to the workspace it is for, and the image
belongs to that workspace.

#### Scenario: Paste a screenshot

- **WHEN** an image is pasted into a description or comment editor
- **THEN** it is uploaded and a reference to it is inserted at the cursor

#### Scenario: Drop or pick files

- **WHEN** one or more image files are dropped on the editor, or chosen with the toolbar's image button
  (on a phone: from the photo library or the camera)
- **THEN** each is uploaded and a reference to each is inserted in order

#### Scenario: Large photo

- **WHEN** a photo wider or taller than about 2000px is added in the web UI
- **THEN** it is shrunk and re-encoded before upload, so the stored copy is no larger than that

#### Scenario: Long screenshot

- **WHEN** a long, narrow image (such as a screenshot of a whole page) is added
- **THEN** it is shrunk only as far as its shorter side stays readable, and it scrolls when opened larger

#### Scenario: Animated image

- **WHEN** an animated GIF, WebP or PNG is added
- **THEN** it is stored as it is, still animated, or refused if it is over 10 MB

#### Scenario: Paste over selected text

- **WHEN** an image is pasted while text is selected
- **THEN** the image takes the text's place once it is uploaded, and the text stays if the upload fails

#### Scenario: Dropped beside the editor

- **WHEN** a file is dropped on a part of the page that takes no files
- **THEN** nothing happens, and the app stays open with what was being typed

#### Scenario: Not an image

- **WHEN** a file that is not PNG, JPEG, WebP or GIF (e.g. an SVG, a PDF, or an HTML file renamed `.png`) is uploaded
- **THEN** the system rejects it and the editor shows an error toast; the text is unchanged

#### Scenario: Too big

- **WHEN** an upload is over 10 MB after the client's shrinking
- **THEN** the system rejects it with an error and nothing is stored

#### Scenario: Not signed in

- **WHEN** an upload arrives with no session and no API token
- **THEN** it is rejected as unauthorized

#### Scenario: Another workspace

- **WHEN** an upload names a workspace the person is not in
- **THEN** it is rejected as not found and nothing is stored

#### Scenario: Still uploading

- **WHEN** an image is still uploading
- **THEN** the text shows where it will go but does not contain it yet, and a comment or new issue can't be sent until it is done

### Requirement: Serve an image

The system SHALL serve a stored image at `/files/<id>` to people with access to the image's workspace (session cookie) and to
a machine with the bearer `API_TOKEN`, which acts for the server owner, and to no one else. The response SHALL carry the image's own type, forbid content sniffing, and be
cacheable as immutable, since an id's bytes never change. An unknown id SHALL return not found.

#### Scenario: Signed in

- **WHEN** someone in the image's workspace loads `/files/<id>`
- **THEN** it receives the image, so `![](/files/<id>)` renders in the page

#### Scenario: Signed out

- **WHEN** a request with no session and no token asks for `/files/<id>`
- **THEN** it gets 401 and no image bytes

#### Scenario: Someone else's image

- **WHEN** a signed-in person who is not in the image's workspace (whatever they run or administer) asks for it
- **THEN** they get the same 404 as for an image that does not exist

#### Scenario: Unknown id

- **WHEN** `/files/<id>` names an image that does not exist (or an id that is not a uuid)
- **THEN** it returns 404

### Requirement: Images in descriptions and comments

An image reference in an issue description or comment SHALL show the image inline where it is written, in the editor and
in posted comments. The inbox's one-line preview names it instead. Clicking an image SHALL open it larger, and Esc SHALL close it. The stored
text SHALL stay plain Markdown, so history, search and sync treat a reference like any other text. A reference whose
image no longer exists SHALL show a placeholder with its alt text, not a broken icon.

#### Scenario: Image in a description

- **WHEN** an issue's description contains `![Login error](/files/<id>)`
- **THEN** the image shows inline under its surrounding text, and the saved description is unchanged text

#### Scenario: Open an image

- **WHEN** an image in a description or comment is clicked
- **THEN** it opens in a lightbox over the page; Esc or a click outside closes it

#### Scenario: Missing image

- **WHEN** a reference points at an image that was deleted
- **THEN** a placeholder with the alt text is shown

#### Scenario: Activity

- **WHEN** a description changes only by adding an image reference
- **THEN** the issue's activity shows an ordinary "changed the description" entry

### Requirement: Clean up unused images

The system SHALL delete an image once no text has referred to it for 24 hours. Every text that shows images counts, in any
workspace: descriptions of issues, recurring issues, projects, milestones and initiatives, comments and project updates. The time
SHALL count from when the image was found unused, not from its upload, and start over when a text refers to it again. The images
of an issue deleted for good go the same way. Images of an issue in the trash SHALL be kept, and come back with a restore. An
image that another text still refers to SHALL NOT be deleted with the issue that first uploaded it.

#### Scenario: Pasted then removed

- **WHEN** an image was pasted, its reference was then deleted from the text, and a day has passed
- **THEN** the next cleanup deletes the image

#### Scenario: Moved to another issue

- **WHEN** an old image is cut from one issue, a cleanup runs, and it is then pasted into another within the day
- **THEN** the image is kept

#### Scenario: Draft in progress

- **WHEN** an image was uploaded in the create dialog a few minutes ago and the issue is not saved yet
- **THEN** the image is kept

#### Scenario: Issue deleted for good

- **WHEN** an issue is permanently deleted (or purged after its time in the trash)
- **THEN** the images that only it used are deleted about a day later

#### Scenario: Issue in the trash

- **WHEN** an issue is in the trash
- **THEN** its images are kept and show again after a restore

### Requirement: Images in Obsidian notes

When the Obsidian connector is enabled, an image referenced by a synced issue SHALL be written to the vault as a file
in the sync folder's `attachments/` directory and shown in the note as an `![[file]]` embed in place of the
`/files/<id>` reference. A vault image embedded in a note SHALL be uploaded and shown in the issue as a `/files/<id>`
reference. Syncing with no image change SHALL write nothing. Deleting a note or an attachment file SHALL NOT delete
the image or the issue.

#### Scenario: Issue with an image

- **WHEN** an issue whose description contains an image reference is synced to the vault
- **THEN** the note shows `![[TSK-12 <name>.png]]` and the file exists in `attachments/`

#### Scenario: Image added in Obsidian

- **WHEN** a note gains an `![[file.png]]` embed of an image in the vault
- **THEN** the image is uploaded once and the issue's description shows it inline

#### Scenario: Nothing changed

- **WHEN** a sync runs and no image or text changed
- **THEN** no note or attachment file is written (no feedback loop)

#### Scenario: Attachment deleted in the vault

- **WHEN** an attachment file is removed from the vault
- **THEN** the issue keeps its image; the file is written again on the issue's next change

#### Scenario: Unreadable or oversized image

- **WHEN** an embed names a file that is missing, not a supported image, or over the size limit
- **THEN** the embed is left as text in the issue and nothing else is affected

#### Scenario: Embed that came from outside the vault

- **WHEN** an issue's text, written in the app or by a webhook, contains `![[private.png]]` naming a file in the vault
- **THEN** the note shows it as written and the file is not uploaded

### Requirement: Images over MCP

Claude SHALL be able to see images: reading an issue over MCP returns the images of its description and comments, as far as they
fit in one answer, and names the ones left out; `get_image` shows a single image from any text. Only images of the connection's
workspace SHALL be shown. Claude SHALL be able to add an image from base64 data or a URL (`add_image`); a URL SHALL be fetched only
if it is public, with the same address checks as links, a size cap, and the same type rules as an upload. MCP SHALL NOT delete images.

#### Scenario: Read an issue with images

- **WHEN** Claude reads an issue whose description has an image reference
- **THEN** the image is included after the text

#### Scenario: Image too large for the answer

- **WHEN** the images of an issue don't fit in one answer
- **THEN** those left out are named, and `get_image` shows them

#### Scenario: Image Claude can't take

- **WHEN** an image is too large for Claude (in bytes or pixels) or damaged
- **THEN** it is not sent, and the answer says that only the app can open it

#### Scenario: Cut-off image

- **WHEN** `add_image` is given an incomplete or damaged file
- **THEN** it is refused and nothing is stored

#### Scenario: Photo with a location

- **WHEN** `add_image` is given a JPEG that says where it was taken
- **THEN** the stored image doesn't, and still shows the right way up

#### Scenario: Image of another workspace

- **WHEN** a text refers to an image of a workspace other than the connection's
- **THEN** it is not shown, and `get_image` answers as for an image that does not exist

#### Scenario: Attach from base64

- **WHEN** Claude calls `add_image` with a PNG as base64
- **THEN** the image is stored and its Markdown reference is returned (and, if an issue is given, added to its description)

#### Scenario: Attach from a private URL

- **WHEN** `add_image` is given a URL on a loopback, private or link-local address (or one that redirects to one)
- **THEN** nothing is fetched and the call fails with an error

#### Scenario: Not an image

- **WHEN** `add_image` data or a fetched URL is not a supported image type
- **THEN** it is rejected and nothing is stored
