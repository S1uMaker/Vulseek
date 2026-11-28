# Server Deployment Guide

Target setup: one server running PostgreSQL, Redis, and the Vulseek app
container (docker compose). Scanning agent containers are created by the app
on the host docker daemon. The team accesses the app at `http://<server>:3000`
— put the server behind a reverse proxy with TLS if you need HTTPS.

## First deployment

```bash
# 1. Clone and build the app image
git clone https://github.com/S1uMaker/Vulseek.git && cd Vulseek
docker build -t vulseek-app:latest .

# 2. Prepare the environment file
cp deploy/.env.example deploy/.env
# Edit deploy/.env: set POSTGRES_PASSWORD (both occurrences),
# VULSEEK_RUNTIME_API_SECRET (openssl rand -hex 32), and
# VULSEEK_RUNTIME_API_URL (http://<server-ip>:3000 — NOT localhost; agent
# containers run on the host docker daemon and must reach the app over the
# network).

# 3. Start (database migrations run automatically)
docker compose -f deploy/docker-compose.yml up -d
```

## First-run setup (browser, admin account)

1. Open `http://<server-ip>:3000/dashboard/register` — this initializes the
   admin account and is only available before the first admin exists.
2. In **Profile settings**, fill in the server IP — it feeds the auth
   `trustedOrigins` allow-list; sign-in requests from other origins are
   rejected without it.
3. **Settings → Web Server → Build tools image** — builds the agent CLI image
   (apt/npm/pip/rust mirrors are preconfigured; the CodeQL CLI downloads from
   GitHub releases, so the server needs outbound access to GitHub).
4. **Settings → Agents** — create an agent profile for your provider
   (any OpenAI-compatible endpoint; fill in the base URL, API key and model).
5. **Settings → Users** — invite teammates by email; copy the invitation link
   and send it to them (registration through the link auto-joins your
   organization).

## Day-to-day

```bash
# Update the app after pulling new code
git pull && docker compose -f deploy/docker-compose.yml up -d --build

# Scan a codebase: application page → Build checkout image → Run pipeline

# Backup the database
docker compose -f deploy/docker-compose.yml exec postgres \
  pg_dump -U vulseek vulseek > backup.sql
```

## Notes

- PostgreSQL and Redis are reachable only inside the compose network — no
  public ports.
- The app container receives `/var/run/docker.sock`: it controls the host
  docker daemon (that is how agent containers are created). Limit server
  access accordingly.
- The agent CLI tools image only needs a rebuild when
  `Dockerfile.scan-tools` changes; normal code updates do not touch it.
- If the admin password is lost, run `pnpm run reset-password` on the server
  and restart the app container.
