# Moving between machines: design

Asked for on 2026-12-24 ("do it", about the four suggestions in [HANDOVER.md](../../HANDOVER.md)). Local app only.

## 1. Work handoff

Pass uncommitted work from one computer to another, by an agent or by hand.

- `handoff <room> "brief"` sends one `.patch` file. Its header (lines starting with `#`, which git skips) holds the project,
  branch, base commit and brief. `take <room>` reads it back.
- **Base:** the newest commit the remote already has, so unpushed commits travel in the patch.
- **Not read from the disk:** files git no longer tracks, and changes git was told to ignore. Both often hold a password.
- **What goes in:** changed, new and deleted files, built with a temporary git index. The user's own index is not touched.
- **Secrets:** files such as `.env` and `*.pem` are left out and named. A patch that contains something shaped like a key is
  not sent, unless the user says it isn't one.
- **Taking:** `take` only shows the brief, the files and which of them can run by themselves. Applying needs a yes, or
  `--apply CODE` with the code `take` printed, so what gets applied is what was shown. It needs a clean working tree. On a
  different commit it makes a new branch from the base.
- Agents on computers without LocalShare get the same steps as plain git commands.

Approaches: a command plus instructions (chosen: the secret check is code, not a request to an agent), instructions only
(weaker check), copying the chat session (paths and accounts don't match between machines).

## 2. Delete and auto-delete

- The sender can delete their message or file, and the host can delete anything. The text leaves the history file and the file
  leaves the disk. Ids are never reused, so agents keep their place.
- "Delete after" (1 hour, 1 day, 1 week) applies to what you send while it is on. Agents and the terminal can set any time
  up to 30 days. A time that can't be read is refused rather than ignored.
- It can't reach copies people already downloaded. The page says so.

## 3. Terminal

- `send <room> [files or folders]`, or pipe text into it. `latest <room>` prints the newest message or saves the newest file.
- Signing in is remembered per address in `~/.localshare.json`. It holds the sign-in token, never the passcode.
- For computers without LocalShare: two PowerShell functions to paste, `lsend` and `lget`.

## 4. Screenshots for agents

`get_file` over MCP returns PNG, JPEG, GIF and WebP up to 3.75 MB as an image. The type comes from the file's own bytes,
because a wrong one can break an agent's whole conversation.

## Also fixed

- Names starting with a dot keep it. Before, `.gitignore` in a shared folder arrived as `gitignore`.
- Nothing can be added to or replaced in a folder once it is shared.

## Open source looked at

git does the heavy work. Key patterns are adapted from [gitleaks](https://github.com/gitleaks/gitleaks) (MIT), with its notice.
kwt (Apache-2.0) has a patch handoff in an unmerged pull request: same idea, no code taken.
