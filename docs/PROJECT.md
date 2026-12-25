# LocalShare: project doc

How the project works. Where the work stands is in [HANDOVER.md](HANDOVER.md).

## What it is

Chat rooms and file sharing between devices on one network. One PC hosts, everyone else joins in a browser, and AI
agents join by MCP or plain web requests. Claude on the host can also work in a folder on a computer without internet. The other computers never need our program: what a page can't do itself, it
gives as one line to paste into PowerShell or a Linux or Mac terminal. The host runs on Windows or Linux. For people who move work between computers, including locked-down ones.
**Local first:** the app in the repo root is the main product. `remote/` is a separate hosted version.

## Layout

| Path | What it is |
| --- | --- |
| `server.js` | The whole server, CommonJS, no dependencies, Node 22+. Also the commands `pull`, `send`, `latest`, `handoff` and `take` (at the bottom). |
| `index.html` | The whole page: styles, markup, script |
| `test/agents.test.mjs` | Tests: agents, MCP, passcode, key, signed links |
| `test/machines.test.mjs` | Tests: deleting, expiry, pictures over MCP, the commands, handoffs between two git clones, the terminal functions, and what is special on Linux |
| `test/web.test.mjs` | Tests: handing work over from the page, with only git and a terminal on the other computer. Every kind of terminal the PC has runs the same tests (on Windows: PowerShell, and the bash of git) |
| `test/computer.test.mjs` | Tests: Claude working on another computer, with a real worker and a stand-in Claude |
| `test/fake-claude.mjs` | The stand-in: speaks Claude Code's stream-json and calls the tools a message lists |
| `test/start.mjs` | Starts a real server in `test/.tmp-*` for all of them |
| `build.ps1`, `sea-config.json` | Build `dist/LocalShare.exe` (Node single executable). The exe is committed. |
| `build.sh` | Builds `dist/LocalShare-linux-<arch>` and a `.tar.gz`, on Linux. Not committed: over GitHub's 100 MB limit. |
| `.github/workflows/linux.yml` | On every push: all tests on Ubuntu, the Linux build, and the tests of that build. The build is an artifact of the run. |
| `remote/` | Remote rooms: a Cloudflare Worker with a Durable Object per room. Shares no code or rooms with the app. |
| `docs/superpowers/specs/` | Designs |

Data lives beside `server.js` or the exe, in `LocalShare Files/`: a folder per room, and `.chat/` with
`<room>.jsonl` (messages), `config.json` (passcode hash, secret, agent salt) and `claude/<id>/` (one per connected folder:
`state.json`, `log.jsonl` with the chat, and `empty/`, where Claude Code starts). Not in git.

## Commands

| Task | Command |
| --- | --- |
| Run | `node server.js --port 8971` (add `--no-open` to leave the browser alone) |
| Test | `node --test` (minutes, and more on a busy PC: tests that wait for PowerShell can then time out, so run one file alone before believing a failure). `LOCALSHARE_EXE=1` makes `computer.test.mjs` and `web.test.mjs` test the built program in `dist/` instead of the source. To run one kind of terminal: `node --test --test-name-pattern="pasted into bash" test/web.test.mjs`. To run parts of one file side by side, give each its own `TEST_PORT_SHIFT` (a multiple of 20) |
| Build the exe | `powershell -ExecutionPolicy Bypass -File build.ps1` (close a running LocalShare.exe first) |
| Build for Linux | `./build.sh` on Linux |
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
- **Deleting:** `removeEvents` takes events out of the room, their files off the disk, rewrites the `.jsonl` and tells open
  pages (`{type: 'gone', ids}`). `removeExpired` does the same for events past their `exp`, every 5 seconds and at start.
  Ids are never reused: `r.last` is the highest one given out, kept as a `{"last": N}` line in the history file.
- **Commands:** `COMMANDS` near the top of `server.js` runs one instead of the server. `connectTo` finds the host and signs in
  for all of them. Sign-in tokens are kept in `~/.localshare.json`, per address.
- **Handoff from the page:** `/api/terminal-link` gives one-hour signed addresses of `/api/terminal.txt` (PowerShell) and `/api/terminal.sh`. For Windows the page copies
  `irm '…' | iex; lhandoff ROOM 'brief'` (or `ltake ROOM FILE`). `handoffPowerShell` holds those two functions, for Windows
  PowerShell 5.1. For Linux and Macs it copies `eval "$(…)" && lhandoff ROOM -- 'brief'`,
  and `terminalShell` holds the functions: a few lines of sh around one Perl program (`shellProgram`), since git brings Perl and
  only Perl has the same patterns. All three follow `runHandoff` and `runTake` step by step and share their patterns, so change them together.
- **Handoff:** `runHandoff` builds a patch in a git index of its own, from the newest commit the remote has. `secretFile` and
  `secretIn` decide what stays behind. `runTake` tries the patch in its own index, shows it, then applies the same bytes, with git hooks off. Agents without the
  program follow `HANDOFF_GUIDE`, which uses plain git commands: anything cleverer trips their permission prompts.
- **Claude on another computer:** three parts in `server.js`, plus the "Claude on another computer" part of the page.
  Design: [2026-12-24-claude-on-an-offline-computer-design.md](superpowers/specs/2026-12-24-claude-on-an-offline-computer-design.md).
  - `workerMain` runs on the other computer. `/api/computer/run.js` sends it as text and the pasted line runs it. It holds a
    stream to the host (`/api/worker/stream`), does the jobs, and **decides itself what needs a yes**.
  - `handleComputer` serves the page: a stream of the chat (`/api/computer/events`) and what the person says or answers.
  - `startClaude` runs Claude Code here with no tools of its own, in an empty folder. Its only tools are `COMPUTER_TOOLS`, over
    `/api/computer/mcp`. `claudeSays` stops it if it reports any other tool. Prompt caching is Claude Code's own.
  - Keys: `computerKey(kind, id)`, a different one for the worker, the page and MCP. A new passcode ends them all.
- **Bodies arrive late:** `req.allowed()` checks again once a body is in, so a revoked key can't finish a request it had open.
- **Ids:** pages see sender ids scrambled (`shown`), and only the server gives out `agent-` ids (`givenId`).

- **Who is the host on Linux:** several people can be signed in, and all reach localhost. `sameUser` looks the connection up in
  `/proc/net/tcp` and lets only the user who started LocalShare be the host. Root is not: a program of root's that passes on connections from the
  network would make anyone the host. WSL is left out of this, since Windows makes the connections there.
- **Start at sign-in:** a shortcut in the Startup folder on Windows, `~/.config/autostart/localshare.desktop` on a Linux desktop.
  A Linux server has no such setting (`startupFile` gives null); the README has a systemd unit.

## Conventions

- Keep `server.js` one file with no dependencies: the exe bundles one script, and `pull` relies on copying just that file.
- New routes go under `/api/`, `/events` or `/files/`, which are behind the passcode. Anything else is not.
- A file name comes from someone else. Never put one in a command we suggest (only `handoff-….patch` names, which must match a strict pattern); build paths with `sharedPath` or `sanitizeFilename`.
- Never add a GET that changes something: any web page can trigger one.
- A command runs before the rest of `server.js`, so it can only use functions and the constants above `COMMANDS`.
- Nothing may add to or replace files in a folder once it is shared. Get the folder with `openFolder`, never by its name alone:
  Windows also answers to short names such as `IMPORT~1`. `hold` marks what is being written, so sharing waits for it.
- A name can be used again after its file is gone, so `removeEvents` deletes a file only for the newest message with that name.
- No `.git` from someone else, sent or pulled (`sanitizeFilename`): its config can run commands.
- Nothing is sent to a computer found by searching before the user has confirmed it (`connectTo`).
- `workerMain` is sent as text: ASCII only, nothing from the rest of the file, no dependencies, and nothing newer than Node 14.
- The worker must work in a folder it can't trust. It never runs git, because a folder's settings can name a program for git to run.
  It starts Windows programs by full path (`system`), because a bare name is looked for in the folder first. It follows no links when
  it searches. Searches run in a thread that can be ended (`scan`), because a pattern can take forever.
- What a question shows must be what happens: put text from Claude or a file through `shown`, and mark every cut.
- `/api/computer/*` and `/api/worker/*` are dispatched before the passcode check and check their own keys. People's routes there
  also need `isPerson` (the host or a passcode cookie, never the agent key).
- Only the page that made the line, and the terminal it was pasted in, answer Claude's questions. The host page must not be able
  to: an agent on the host could answer from there.
- MCP pictures get their type from the file's bytes (`imageType`), never its name: a wrong type can break an agent's whole chat.

## Gotchas

- Linux shows every program's command line to every user. So keys and signed links never go in one: the pasted line feeds curl through
  `echo`, Perl gets its program in the environment, and the host and the worker set `process.title`, which overwrites theirs.
- A copy of git's index must keep the time of the original (`utime` in `shellProgram`). With a newer time, git misses an edit of
  the same length made in the same second as a commit, and it would silently stay out of a handoff.
- Names from a room that start with a dot are saved with a `_` in front by `lget` and `latest`: a `.bashrc` would run by itself.
- zsh runs `#` comments of an `eval` as commands. Keep `terminalShell` free of them outside the quotes.
- `shellProgram` is a `String.raw`: no backticks and no `${` in the Perl.
- Compare file names with `fold`, not `toLowerCase`: Linux keeps `A.txt` and `a.txt` apart. Its names are limited in bytes, not letters.
- Other devices use plain `http://`, so browsers give them no clipboard API, notifications or folder picker. `copyText` has a
  fallback, which must run inside the open dialog because everything outside it is inert.
- PowerShell 5.1 guesses the wrong charset without `charset=utf-8` on JSON, and Arabic breaks.
- Some MCP clients drop a tool call after 60 seconds, so waits over MCP stop at 50.
- Claude Code reads a message that starts with `/` as a command and `@file` as a file of the host. So `briefing` always sends a
  text block first, and Claude starts in an empty folder.
- A text block for Claude Code that starts with "/" is read as one of its own commands, even after another block. So what the
  person wrote always follows "The person writes:" in the same block.
- Claude Code's own shell sets `NoDefaultCurrentDirectoryInExePath`, which hides programs planted in a folder. The tests remove it.
- `LOCALSHARE_CLAUDE` names the Claude Code to run, for tests. A `.mjs` file is run with Node.
- Ports: 8971 by default, UDP 41780 for `pull` to find the host.

## Services

Remote rooms run at https://localshare-remote.ahmed-gamalhamed5.workers.dev/ (Worker `localshare-remote`). On 2026-12-24
it was still deployed by hand and not connected to GitHub. It has to be connected, so merging to `main` deploys it,
before its next update.
