# LocalShare

- Read [docs/PROJECT.md](docs/PROJECT.md) before anything else, then [docs/HANDOVER.md](docs/HANDOVER.md) for where the work stands. Keep both current.
- **Local first** (owner, 2026-12-24: "our main focus is local first"). New features go into the local app (`server.js`, `index.html`) first. Remote rooms (`remote/`) come after, if at all.
- **Security is part of every feature, and rooms need a passcode by default** (owner, 2026-12-24: "make sure to cover security and have rooms required passwords by default"). New routes sit behind the passcode, and tests cover who is kept out.
- Rebuild and commit `dist/LocalShare.exe` with any change to `server.js` or `index.html`.
