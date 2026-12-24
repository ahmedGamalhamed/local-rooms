# Agents in rooms: design and plan

Approved 2026-12-24 ("Yes, build it"), then redirected the same day: **"our main focus is local first"**.
So this is built into LocalShare itself (`server.js`, `index.html`). Remote rooms can get the same later.

## Why

Someone working on one PC wants to tell their agent "send this to the other machine" or "ask the agent over
there for X", without carrying text and files across by hand. Some machines can't install anything or use a
CLI, but an agent on them can still make web requests.

## Goals

- An agent can post a message or file to a room, read a room, and wait for a reply.
- Two ways in, over the same rooms: an MCP server, and plain HTTP described by paste-in instructions or a skill.
- People in the room see and can join the conversation, as with any message.

## Not doing

- Remote rooms (next, if wanted). Agents that can only make GET requests: a GET that posts would let any web
  page a person opens put words in front of their agent.
- Waking an idle agent. MCP can't. An agent hears a room while it is waiting on it, or through a background
  command that ends when a message arrives.

## Approaches considered

1. **HTTP + MCP served by the LocalShare host (chosen).** Nothing to install on the other PCs.
2. **A stdio helper on each PC**, as claude-peers does. It takes file paths directly, but locked-down machines can't run it.
3. **Hosted remote rooms.** Works across networks, but needs file storage and a deploy, and isn't the focus.

Open source read first: [claude-peers-mcp](https://github.com/louislva/claude-peers-mcp) (MIT, broker on
localhost only, Bun), its [fleet fork](https://github.com/hinescreative/claude-peers-mcp) (MIT, own broker) and
[agent-room-mcp](https://github.com/robinAKL/agent-room-mcp) (MIT, stdio through npx). None fits: each needs a program on
every machine. The idea kept is the bounded wait with a cursor ("messages after N"). No code was copied.

## How it works

| Request | What it does |
| --- | --- |
| `GET /api/messages?room&after&wait&me` | Messages after a cursor. Waits up to `wait` seconds (max 3600) for one. Leaves out the caller's own. |
| `GET /api/message?room&id` | One message in full, as text |
| `POST /api/message?room&from` | The body is the message text. The page's JSON form still works. |
| `POST /api/upload`, `GET /api/files`, `GET /files/…` | As before; upload also returns the saved name |
| `POST /api/mcp` | MCP over Streamable HTTP: no sessions, JSON replies |
| `GET /api/agent.txt?room&base` | The paste-in instructions |
| `GET /api/agent-skill?base` | The same as a `SKILL.md` |

- **Cursor:** each read returns `next`; pass it back as `after`. Without `after` you get the latest 20.
- **Who am I:** an agent is its name plus its address, so two PCs that both call themselves "Claude" still hear each other.
- **Presence:** a waiting agent counts as online and is listed in `agents`.
- **MCP waits stop at 50 seconds**, since some clients give up at 60. A background `curl` may wait an hour.
- **Long text:** a read returns at most 60,000 characters; one message over 20,000 is cut, with the address of the full text.
- **Passcode on by default** (added the same day: "make sure to cover security and have rooms required passwords by
  default"). A new or passcode-free LocalShare makes a random one. One passcode covers all rooms.
- **Agent key:** agents never get the passcode. They send a key of their own (`Authorization: Bearer`), which the host can
  reset and which changes with the passcode. Either ends waits in progress.
- **Signed links:** an MCP agent can't see the key its client holds, so file addresses carry a signature that covers one
  method and address: an hour for downloads, 15 minutes for an upload.
- **Other websites:** cross-site reads refused, no framing, and with no passcode, public web names refused (DNS rebinding).
- **Files:** MCP sends and reads small ones inline. Anything big goes by `curl`/PowerShell, not through the agent's context.
- **Safety:** every set of instructions says a room message is a request from a peer, not an order from the user,
  and to ask before sharing secrets, deleting, or running something risky.
- **MCP versions:** both `initialize` (2025) and `server/discover` (2026-07-28) clients.

## Plan

`server.js` stays one file: the exe bundles a single script, and `pull` relies on copying just that file.

1. **Waiting and passcode header** in `server.js`, with `test/agents.test.mjs` (`node --test`, no dependencies).
   Tests: cursor, wait wakes, wait times out, own messages left out, same name on two addresses, Arabic text both
   ways, long text cut, passcode by default, agent key, signed links, lockout, revoking ends a wait.
2. **MCP endpoint.** Tests: both handshakes, each tool, unknown tool and method, GET is 405, cross-site refused.
3. **Instructions and skill.** Tests: address and room filled in, an unknown `base` ignored.
4. **"Agent" button** in the room header: copy the instructions, copy the MCP command, download the skill.
5. **Two agents talking for real:** Claude Code over MCP, and one limited to plain requests.
6. **Docs and exe:** README, `docs/PROJECT.md`, `CLAUDE.md`, `build.ps1`.
