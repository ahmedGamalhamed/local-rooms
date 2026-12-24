# LocalShare: project doc

How the project works. Where the work stands is in [HANDOVER.md](HANDOVER.md).

## What it is

Chat rooms and file sharing between devices on one network. One PC hosts, everyone else joins in a browser, and AI
agents join by MCP or plain web requests. For people who move work between computers, including locked-down ones.
**Local first:** the app in the repo root is the main product. `remote/` is a separate hosted version.

## Layout

| Path | What it is |
| --- | --- |
| `server.js` | The whole server, CommonJS, no dependencies, Node 22+. Also the `pull` command (at the bottom). |
| `index.html` | The whole page: styles, markup, script |
| `test/agents.test.mjs` | Tests: agents, MCP, passcode, key, signed links. Each starts a real server in `test/.tmp-*`. |
| `build.ps1`, `sea-config.json` | Build `dist/LocalShare.exe` (Node single executable). The exe is committed. |
| `remote/` | Remote rooms: a Cloudflare Worker with a Durable Object per room. Shares no code or rooms with the app. |
| `docs/superpowers/specs/` | Designs |

Data lives beside `server.js` or the exe, in `LocalShare Files/`: a folder per room, and `.chat/` with
`<room>.jsonl` (messages) and `config.json` (passcode hash, secret, agent salt). Not in git.

## Commands

| Task | Command |
| --- | --- |
| Run | `node server.js --port 8971` (add `--no-open` to leave the browser alone) |
| Test | `node --test` |
| Build the exe | `powershell -ExecutionPolicy Bypass -File build.ps1` (close a running LocalShare.exe first) |
| Remote rooms locally | `pnpm dlx wrangler dev` in `remote/` |

## How the main parts fit

- **Messages:** `addEvent` appends to the room, writes the `.jsonl`, pushes to open pages over SSE (`/events`) and wakes
  agents waiting in the room (`waiters`).
- **Agents:** `readRoom` returns messages after a cursor, and `waitForOthers` holds the request until someone else writes.
  `GET /api/messages` and the MCP tool `read_messages` both go through `agentRead`. An agent's identity is its name plus
  its address (`agentId`), so its own messages are left out.
- **MCP:** `handleMcp` at `POST /api/mcp`, written by hand to keep the app free of dependencies. Stateless, plain JSON
  answers. Handles `initialize` clients (2024-11 to 2025-11) and 2026-07-28 ones (`server/discover`, checked headers).
- **Instructions:** `agentGuide` writes the paste-in text and the body of the skill. Shared safety rules are `PEER_RULES`.
- **Who gets in** (`authed`): the host (loopback **and** a localhost Host header), a cookie from the lock screen, or the
  agent key as a bearer token. `signed` / `hasSignedLink` make time-limited links that cover one method and address.

- **Bodies arrive late:** `req.allowed()` checks again once a body is in, so a revoked key can't finish a request it had open.
- **Ids:** pages see sender ids scrambled (`shown`), and only the server gives out `agent-` ids (`givenId`).

## Conventions

- Keep `server.js` one file with no dependencies: the exe bundles one script, and `pull` relies on copying just that file.
- New routes go under `/api/`, `/events` or `/files/`, which are behind the passcode. Anything else is not.
- A file name comes from someone else. Never put one in a command we suggest; build paths with `sharedPath` or `sanitizeFilename`.
- Never add a GET that changes something: any web page can trigger one.

## Gotchas

- Other devices use plain `http://`, so browsers give them no clipboard API, notifications or folder picker. `copyText` has a
  fallback, which must run inside the open dialog because everything outside it is inert.
- PowerShell 5.1 guesses the wrong charset without `charset=utf-8` on JSON, and Arabic breaks.
- Some MCP clients drop a tool call after 60 seconds, so waits over MCP stop at 50.
- Ports: 8971 by default, UDP 41780 for `pull` to find the host.

## Services

Remote rooms run at https://localshare-remote.ahmed-gamalhamed5.workers.dev/ (Worker `localshare-remote`). On 2026-12-24
it was still deployed by hand and not connected to GitHub. It has to be connected, so merging to `main` deploys it,
before its next update.
