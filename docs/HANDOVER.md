# Handover

Where the work stands. How the project works is in [PROJECT.md](PROJECT.md).

## 2026-12-25: Linux

Built in the local app. The workflow `.github/workflows/linux.yml` runs every test on Ubuntu, builds the Linux program and tests that
too. On a Mac it runs the tests of the lines to paste. Not yet tried by a person on a Linux desktop, on Fedora or Arch, or between two real computers.

- Hosting on Linux, with `build.sh` for a program that needs no Node, start at sign-in on a desktop, and a systemd unit in the README.
- The other computer can be Linux or a Mac: every line to paste comes in two kinds, **Copy for Windows** and **Copy for Linux or Mac**.
  The second needs git, Perl, and curl or wget. Tested in bash, zsh and sh. Hosting on a Mac is not tested.
- On a Linux computer with several users, only the one who started LocalShare is the host.
- An independent security review found 15 problems, and the tests found one more. All are fixed. Three were in the Windows version too:
  long Arabic names got their ending twice, a `take` that failed while changing commits was not undone, and `latest` could save a `.bashrc`.
  The fixes were not reviewed a second time.
- Chosen without asking: the Linux program is not in git (over GitHub's limit of 100 MB), and root does not count as the host.
- Seen once, with all suites running at the same time: a `take` on Windows said it could not reach LocalShare. It did not come back in
  reruns or in 360 connections under load. A Mac showed a likely cause: on a busy computer Node could move on from 127.0.0.1 to ::1, where
  LocalShare does not listen. The commands and the worker now go to 127.0.0.1 only. Whether it was the same thing on Windows is not proven.

## 2026-12-24: Claude on a computer without internet

Built in the local app. Design: [2026-12-24-claude-on-an-offline-computer-design.md](superpowers/specs/2026-12-24-claude-on-an-offline-computer-design.md).

- **Work in a folder** gives one line to paste. Claude Code on the host then works in that folder, and the page there is the chat.
- An independent security review took three rounds. It found 15 problems, then 7 in the fixes, then none of medium severity or more.
  All are fixed, and `test/computer.test.mjs` repeats most of the attacks.
- All suites pass on the source, and `computer` and `web` on the built exe too.
- Tried with real Claude Code 2.1.302 (Haiku) on 2026-12-25, on one PC over its network address: it found and fixed a bug, ran
  the tests, took a no, stopped at once, and went on after a restart of the host. It knew nothing of the host's own CLAUDE.md files.
  Prompt caching works: from 71% of the input cached on the first message to 95% on the second.
- Not yet tried between two real computers, or on a real Node 14 (the worker's code is only checked to parse there).
- Left out on purpose: letting `npm install` there fetch packages through the host. It would open a way out of a computer that
  was cut off. Files come in through a room instead.

## 2026-12-24: only one PC hosts

The other PC uses the web page only (rule in `CLAUDE.md`). Built in the local app:

- **Unfinished work** (paperclip menu) and **Take over** (on the file) give one line to paste into PowerShell. That PC needs git, nothing of ours.
- **Copy for PowerShell** in the Agent dialog now copies one line too.
- Tested on one PC, over its network address with the passcode on. Not yet tried between two real computers.

## 2026-12-24: moving between machines

Built in the local app. Design: [2026-12-24-moving-between-machines-design.md](superpowers/specs/2026-12-24-moving-between-machines-design.md).

- `handoff` and `take` move uncommitted work, with secrets left out. Agents without the program do it with git.
- Messages and files can be deleted, or sent so that they delete themselves.
- `send` and `latest` for the terminal, and PowerShell functions for computers without LocalShare.
- Agents see screenshots over MCP.
- Fixed on the way: names in shared folders lost their leading dot, and a shared folder could be changed by anyone signed in.
- An independent security review found 5 serious problems and about 20 smaller ones. All are fixed, and
  `test/machines.test.mjs` repeats most of the attacks. Checked by hand only: a full disk, sparse checkouts, submodules, Git LFS.
- Tried with two real Claude agents in two clones on one PC. Not yet tried between two real computers.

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
