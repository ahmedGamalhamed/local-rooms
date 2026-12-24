# Claude on a computer with no internet

Owner, 2026-12-24: "make this the best solution for work between 2 machines when one of them have no access to public
internet but need to work with claude in it. only accessing local host or running node scripts. go wild". The design
calls below are the builder's.

## What it is

You sit at the computer without internet, open LocalShare in its browser, and work with Claude on a folder there. That
computer runs one pasted line of Node. Claude itself runs on the host, which has internet, signed in as its owner.

```
offline computer                          host computer                       internet
browser page  <-- chat, yes/no -->  LocalShare  <-- stream-json -->  Claude Code  -->  Anthropic
node worker   <-- jobs, results ->  LocalShare  <-- MCP ----------/
```

## Approaches

| Way | Verdict |
| --- | --- |
| **Claude on the host, hands on the offline computer** | Chosen. Nothing to install there but the Node it already has, and it only ever talks to the host. |
| Proxy the internet to Claude Code installed there | Dropped. It opens a tunnel out of a computer that was cut off, and needs our files there. |
| Agents in both places talking through a room | Exists already, but needs an agent on the offline computer. |

Open source looked at: MCP servers for remote shells (ssh-mcp, MIT, and others) need SSH or an open port on the target;
claudecodeui is AGPL; twicc is MIT but Python and shows sessions on its own computer. Nothing to port whole. The path
checks for Windows (streams, device names, trailing dots) follow the ideas in the MCP project's filesystem server.

## Parts

- **Worker** (`workerMain` in `server.js`, sent as text): Node 14+, no dependencies, ASCII only. Connects out to the
  host and stays connected. Does the file work and runs the commands. **It decides what needs a yes**, so a mistake in
  the host's routes can't skip the question.
- **Relay**: `/api/worker/*` for the worker, `/api/computer/*` for the page, `/api/computer/mcp` for Claude.
- **Claude runner**: one `claude -p` process per computer, with every built-in tool off and only our MCP server on.
- **Page**: a Claude view beside the rooms, with the chat, the questions and undo.

## Who may do what

- Three keys per computer, made from the host's secret, the computer's id and the passcode: one for the worker, one for
  the page that made the line, one for MCP. A new passcode ends all of them. The agent key opens none of it.
- The line holds a random ticket that works for an hour.
- **The page that made the line, and the terminal it was pasted into, answer the questions.** Nobody else, not even the
  host page, because an agent on the host could answer from there.
- **The host must allow each computer once** before it can use the host's Claude account. It is the owner's
  subscription, so it is for their own computers only.

## What Claude may do there

Picked on the page before copying the line, printed in the terminal, fixed until it is pasted again:

| Level | Reading | Changing files | Commands |
| --- | --- | --- | --- |
| Look only | yes | no | no |
| Ask me (default) | yes | asks | asks |
| Edit freely | yes | yes | asks |
| Do everything | yes | yes | yes |

Always: only files inside the folder (links that lead out are refused), files that look like secrets ask even to be read,
nothing inside `.git` is written, and files that can run by themselves ask unless the level is "Do everything". A command
can reach anything its user can, which is why commands ask.

A question shows all of what will happen. Characters that can't be seen are spelled out, and a command with control
characters, or too long to read, is refused. The terminal shows one question at a time, so an answer can't land on another.

Stop ends the current work and refuses anything Claude still tries. Commands left running on purpose keep going, each with
its own stop button. A new chat ends them, and forgets every "always", even if the computer is away at that moment.

An independent security review found 15 problems, two of them ways to run code without a question. A second round, on the
fixes, found 7 more, the worst a way to push part of a command out of sight. Attacks and fixes are in
`test/computer.test.mjs`, from "what the security review found" on.

## Limits

- What Claude reads goes to Anthropic through the host. The page says so before the line is copied.
- Traffic between the two computers is plain HTTP, like the rest of LocalShare.
- The host's Claude can search the web only if that is switched on, because a file with planted text could use it to
  leak something.
