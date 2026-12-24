# LocalShare

- Read [docs/PROJECT.md](docs/PROJECT.md) before anything else, then [docs/HANDOVER.md](docs/HANDOVER.md) for where the work stands. Keep both current.
- **Local first** (owner, 2026-12-24: "our main focus is local first"). New features go into the local app (`server.js`, `index.html`) first. Remote rooms (`remote/`) come after, if at all.
- **One PC hosts, the others only open the web app** (owner, 2026-12-24: "the main idea is that only one pc hosts, the other gets access as a web app"). Every feature must work for the other PC from the page alone, with nothing of ours to copy or install there. What a page can't do itself, like running git, it gives as one line to paste. Never tell the user to put the exe on the second PC.
- Never consult the advisor tool (owner, 2026-12-24).
- **Security is part of every feature, and rooms need a passcode by default** (owner, 2026-12-24: "make sure to cover security and have rooms required passwords by default"). New routes sit behind the passcode, and tests cover who is kept out.
- Rebuild and commit `dist/LocalShare.exe` with any change to `server.js` or `index.html`.
