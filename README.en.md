# Christmas Message Board

[中文](README.md) | English

A no-login Christmas tree message board: messages become ornaments on the tree, with names, likes, automatic masking of sensitive words, and admin deletion. Single-container deployment, data stored in SQLite.

## Tech stack

| Part | Choice | Notes |
|---|---|---|
| Backend | Node 24 + Fastify | One dependency only, routes live in `server.js` |
| Database | SQLite (Node's built-in `node:sqlite`) | A single `messages.db` file is all the data there is |
| Frontend | Vanilla HTML/CSS/JS | In `public/`, no build step, no CDN |
| Deployment | One Docker container | Frontend, backend, and database in a single container, data on a volume |

## Deployment

**Step 1: change the admin token.** Open `docker-compose.yml` and replace the `change-me` value of `ADMIN_TOKEN` with your own password. Deleting messages requires it; leave it unchanged and anyone can delete.

**Step 2: start it.** Run `docker compose up -d --build` in the project directory, then open `http://<server-ip>:3000`.

**Step 3 (optional): put it behind a domain.** Add Caddy or Nginx in front of the container and reverse-proxy to port 3000. The container itself needs no changes.

## Configuration

All configuration is via environment variables, edited under `environment` in `docker-compose.yml`. Run `docker compose up -d` to apply; no image rebuild needed.

| Variable | Default | Purpose |
|---|---|---|
| `ADMIN_TOKEN` | empty (deletion disabled) | Admin token, checked when deleting messages |
| `SITE_TITLE` | 圣诞留言板 | Page title |
| `CLUB_NAME` | | Small header text (may be left empty) |
| `SUBTITLE` | 把想说的话，挂到圣诞树上 | Subtitle |
| `MAX_NAME_LENGTH` | 20 | Maximum nickname length |
| `MAX_CONTENT_LENGTH` | 200 | Maximum message length |
| `POST_LIMIT_PER_MINUTE` | 5 | Max messages per IP per minute |
| `PORT` | 3000 | Port inside the container |

## Deleting messages

Open the page, click "管理员" (Admin) at the top right of the message wall, and enter the `ADMIN_TOKEN`. A delete button appears under each message. The token is kept only in the browser session and expires when the page closes; the backend verifies it on every deletion, it is not merely a hidden button on the frontend.

## Data and backups

Messages live in `/data/messages.db` on the `board-data` volume, so they survive container rebuilds. To back up, copy that file out; to migrate, drop it into the data volume on the new machine.

## Running locally (without Docker)

Requires Node 22.5 or later. In the project directory, run `npm install`, then `ADMIN_TOKEN=<your-password> npm start`, and open `http://localhost:3000`. Local data is stored in `data/messages.db`.

## API

| Method | Path | Description |
|---|---|---|
| GET | `/api/config` | Public configuration (title, length limits, etc.) |
| GET | `/api/messages?limit=100` | Message list, newest first |
| POST | `/api/messages` | Post a message, body is `{name, content, color}` |
| POST | `/api/messages/:id/like` | Like a message |
| POST | `/api/messages/:id/unlike` | Remove a like |
| DELETE | `/api/messages/:id` | Delete a message, requires the `x-admin-token` header |
| GET | `/healthz` | Health check |

## Run the prebuilt image

The image is published on GHCR (amd64 / arm64):

```bash
docker run -d --name christmas-message-board -p 3000:3000 \
  -e ADMIN_TOKEN=change-me \
  -v board-data:/data \
  ghcr.io/qiniooo/christmas-message-board:latest
```

Then open http://localhost:3000.

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/main/LICENSE)
