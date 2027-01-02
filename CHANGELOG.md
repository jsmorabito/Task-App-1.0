# Changelog

What changed in each release, newest first. To get one on your own server: `./taskapp update` in `selfhost/`
([how](docs/self-hosting.md#update)).

## Unreleased

**New**

- **Contact support** in the help menu: write a message and it becomes an issue on Tasker's GitHub page.
- **Changelog** in the help menu shows what is new in each release.

**Changed**

- **Easier to read.** Stronger colors in every theme: dimmed text, status icons, Delete buttons, and the edges of fields,
  checkboxes and switches. Main buttons in the dark Default theme now have dark text.
- **Overdue dates** are red and marked as overdue, in lists and on the issue page.
- **The page you are on** stands out in the sidebar, and no longer looks the same as a row you point at.
- **Planned** projects have the same icon as planned initiatives.
- **Page titles** are larger, team letters are easier to read, and corners are a little rounder.
- **Lists on phones** have taller rows, easier to tap.
- **Delete buttons** in confirmations are solid red, so the button that really deletes stands out.
- **Less motion.** If your device is set to reduce motion, Tasker no longer animates menus, dialogs and buttons.

**Fixed**

- The due date on an issue no longer cuts off the year when there is also a time.
- The headings in Settings → Labels no longer overlap in a narrow window: descriptions are hidden until there is room.
- Long issue IDs no longer wrap onto two lines in lists.

## 0.3.0 (2026-12-31)

**New**

- **Workspace pictures.** Admins can give a workspace a logo or photo in Settings → General. It shows at the top of the
  sidebar and in the list of workspaces.
- **Help menu.** The Tasker logo at the bottom of the sidebar opens keyboard shortcuts, settings and log out.

**Changed**

- **Open tabs** float above the page as separate rounded tabs, and the one you are on stands out more. The Cartoon theme
  keeps its folder tabs.
- **The Tasker logo** at the bottom of the sidebar is now a quiet one-color icon that colors in when you point at it.

**Fixed**

- With the sidebar collapsed, pointing at the edge to open it dims the whole page. The bar at the top of the page used to stay
  bright.

## 0.2.0 (2026-12-31)

The first numbered release, and the first one made for teams.

**New**

- **Accounts.** Invite people with a link. Admins manage who is in; everyone has their own inbox, reminders, favorites and
  checklist.
- **Workspaces.** Keep separate groups apart, each with its own teams, issues and people. Anyone with an account can
  create one, and its owner can delete it.
- **Issues page.** What is assigned to you, what you created, what you follow and what you did lately.
- **Your own sidebar.** Choose which pages it shows and in what order. Pages you hide are under More.
- **Images** in descriptions and comments: paste, drop or pick them.
- **Mentions.** Type @ in a comment to bring someone in.
- **Settings** have their own sidebar, with a search.
- **Self-hosting** on your own server, with HTTPS, backup, restore and update.
- **Release notices.** Settings → Server tells whoever runs the server when there is a new release, and what is in it.

**Changed**

- The app is now called Tasker.
- `./taskapp update` installs the newest release, instead of whatever was pushed last.

**Fixed**

- An Obsidian note read while it was being saved could clear its issue's description.
- Updating a self-hosted server could leave the app unable to start.
