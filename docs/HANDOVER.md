# Handover

Where the work stands. How the project works is in [PROJECT.md](PROJECT.md).

## 2026-12-24: agents in rooms, passcode by default

Built in the local app. Design: [2026-12-24-agents-in-rooms-design.md](superpowers/specs/2026-12-24-agents-in-rooms-design.md).

- Agents can send, wait for messages and exchange files by MCP, by pasted instructions or with a skill (**Agent** button).
- A random passcode is on from the first start. Agents use a separate key, which the host can reset.

- An independent security review found nine problems. All are fixed, and `test/agents.test.mjs` covers them except the `pull` one
  (it confirms the address before sending a passcode to another computer it found by searching) and the connection limit.
- Checked on one PC only, over its network address. Not yet tried between two real computers.

**Decisions**

- One passcode covers every room. A passcode per room is not built; the owner has not asked for it in those words.
- Remote rooms (`remote/`) have none of this. Local comes first.

## Ideas not started

From research into what slows down a developer who moves between machines, best first:

1. **Work handoff:** a skill that sends a short brief, the uncommitted diff and the base commit; the other side checks the
   commit and shows the diff before applying it. Must leave out secrets.
2. **Delete and expiry for messages and files.** Needed before anything meant for secrets, such as sending a `.env`.
3. **Terminal in and out:** `send` and `latest` commands, plus PowerShell one-liners for PCs without LocalShare.
4. **Images over MCP:** `get_file` returns screenshots as images, not only as a link.
