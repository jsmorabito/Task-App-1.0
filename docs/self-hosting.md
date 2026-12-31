# Self-hosting for a team

Runs the app, its database and HTTPS on one Linux server with Docker. No other service or account is needed.

**You need:** a server with [Docker](https://docs.docker.com/engine/install/) (with Compose v2), `git` and `openssl`; about
2 GB of memory, because the app is built there; and a domain name pointing at it. Sign-in only works over HTTPS (or on
`localhost`).

## Set it up

1. Point the domain (say `tasks.example.com`) at the server, and let ports 80 and 443 through its firewall.
2. On the server:
   ```bash
   git clone https://github.com/jsmorabito/Task-App-1.0.git task-app
   cd task-app
   git checkout "$(git describe --tags --abbrev=0)"   # the newest release
   cd selfhost
   ./taskapp setup
   ```
   It asks for the address and a password for you, the owner. It then builds the app, writes the settings to
   `selfhost/.env` and starts everything. The certificate is fetched on the first visit, which can take a moment.
3. Open `https://tasks.example.com` and sign in with that password.

**Copy `selfhost/.env` somewhere safe.** It holds the secrets, and the backups don't include it.

**You already run a reverse proxy?** Answer `n` to the HTTPS question and send the address to `http://127.0.0.1:10000`. The
proxy must pass on the original host (`Host` or `X-Forwarded-Host`), `X-Forwarded-Proto` and `X-Forwarded-For`, and must not
buffer responses, or the agent chat's replies arrive all at once. If port 10000 is taken, set `APP_PORT` in `.env`.

## Invite your team

1. **Settings → Account:** set your email. **Settings → Profile:** set your name.
2. **Settings → People:** create an invite link for each person and send it to them yourself; the app sends no email. A link
   works once, for 7 days.

Everyone in a workspace sees and edits all its teams and issues. Admins also manage people and delete things for good. Each
person has their own inbox, reminders, favorites, checklist and agent chats. Anyone with an account can create more workspaces.

## Back up

```bash
./taskapp backup
```

saves the database to `selfhost/backups/` and keeps the newest 14 (`KEEP_BACKUPS=30 ./taskapp backup` keeps 30). Every night at
3, from `crontab -e`:

```
0 3 * * * /home/you/task-app/selfhost/taskapp backup
```

They are on the same server, so copy that folder somewhere else too. To go back to one:

```bash
./taskapp restore backups/taskapp-2026-12-30-030000.dump
```

It checks the file before replacing anything, and keeps what was there in the database `taskapp_before_restore` until the next
restore. To move to another server: clone the repository there and check out the newest release, as above; copy `.env` and a backup into `selfhost/`, run
`./taskapp up -d --build`, then restore.

## Update

```bash
./taskapp update
```

backs up, fetches the newest [release](https://github.com/jsmorabito/Task-App-1.0/releases), rebuilds and restarts. The app is
away for a few seconds. Only releases are installed, never work in progress, and nothing updates by itself.

**Knowing when there is one:** Settings → Server shows your version and what is new since. To find out, your server asks
GitHub for the list of releases when you open that page, about once a day at most; `UPDATE_CHECK=off` in `selfhost/.env` stops that. For an
email instead, choose **Watch → Custom → Releases** on GitHub. Every release is also in the [changelog](../CHANGELOG.md).

**Going back:** the database is upgraded when the app starts and can't be downgraded. Check the older release out
(`git checkout v0.2.0`), run `./taskapp up -d --build` and restore the backup made before the update.

## Everything else

- **Logs:** `./taskapp logs -f app`. Any other word goes to Docker Compose: `ps`, `stop`, `up -d`.
- **A lost password:** an admin creates a reset link in Settings → People. For the owner's own: `./taskapp password`.
- **Settings:** any of [`.env.example`](../.env.example) can go in `selfhost/.env`, except those for the database, port and
  Obsidian. Then `./taskapp up -d`.
- **AI (optional):** the agent chat and triage suggestions need a model; without one everything else works. Set
  `AGENT_PROVIDER=anthropic` with `AGENT_MODEL` and `ANTHROPIC_API_KEY`, or `LLM_BASE_URL` and `LLM_MODEL` for any
  OpenAI-compatible server. Everyone in the app uses it, at your cost.
- **Claude, webhooks and calendars:** see the [README](../README.md#integrations), with your own address. Settings shows each
  person's Claude and calendar URLs; the token for webhooks is `API_TOKEN` in `.env`.
- **Not available this way:** Obsidian sync, which needs the machine that has the vault.
