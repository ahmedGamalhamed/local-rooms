# LocalShare

Send messages and files between devices on your local network (Wi‑Fi/LAN).
**One computer hosts. Everyone else joins in a browser** (phone, tablet, Mac or PC), with nothing to install.

## Use it

1. On the host computer, double-click **`dist\LocalShare.exe`** (on Linux, see [Host on Linux](#host-on-linux)). It asks which port to use (press Enter for 8971), then the console window shows the address, and your browser opens the chat.
2. On any other device on the same network, open that address, for example `http://192.168.0.210:8971`, and enter the passcode the console window shows.
3. Type messages, or drag and drop / paste / use the paperclip to send files and folders. Images, video and audio preview inline. Pasted files wait above the message box until you press Send.
4. Several images or files sent one after another show as one album or group with **Download all**, which saves them as one .zip. This works in remote rooms too.

### Host on Linux

With Node.js 22 or newer, run `node server.js` in this folder. Or [build one program](#build) that needs no Node, and run that: `./LocalShare-linux-x64`. Everything works as on Windows, and the other devices can be any mix of Windows, Linux, Mac and phones.

- **Let other devices in.** If a firewall is on, open the port. `sudo ufw allow 8971/tcp` on Ubuntu, `sudo firewall-cmd --add-port=8971/tcp` on Fedora (add `--permanent` to keep it). For finding the host by room name (`pull work …`), also allow `41780/udp`.
- **Where your files go:** a `LocalShare Files` folder beside the program. It is made so that only you can open it.
- **Several people on one Linux computer:** only the one who started LocalShare counts as the host. The others need the passcode, even at `http://localhost`.
- **A server without a screen:** settings, and allowing a computer to use Claude, are for the host at `http://localhost`. From your own computer, run `ssh -L 8971:localhost:8971 you@server` and open `http://localhost:8971`.
- **Keep it running on a server:** put this in `~/.config/systemd/user/localshare.service`, with your own paths, then run `systemctl --user enable --now localshare` and `loginctl enable-linger`. The passcode is in `journalctl --user -u localshare`.

```ini
[Service]
ExecStart=/usr/bin/node %h/local-rooms/server.js --port 8971 --no-open
Restart=on-failure
[Install]
WantedBy=default.target
```

## Passcode

Every room needs a passcode from the first start. LocalShare makes a random one, such as `k7f3-m9q2`, and shows it on the **host computer** (the one running LocalShare): in the console window, beside the room's address, and in the settings. One passcode covers all rooms.

Other devices enter it once and stay signed in. The host computer never needs it.

- **Choose your own:** on the host computer, click the **lock icon** next to your name at the bottom of the rooms list, type one (at least 6 characters) and click **Save**.
- **Changing it** signs out every device and agent at once.
- **Remove it:** click the lock icon and choose **Remove passcode**. Then anyone on your network can read every room. LocalShare remembers that choice.
- **Wrong guesses:** after 5 wrong tries, that device must wait 30 seconds, and the wait doubles with each further wrong try (up to 15 minutes).
- **Forgot it?** Just set a new one from the host computer.

A passcode you choose isn't stored, only a scrambled version of it, in `LocalShare Files\.chat\config.json`. The random one is kept there as it is, so the host can show it to you.

**Updating from an older LocalShare?** If it had no passcode, it gets a random one the first time the new version starts.

## Agents

AI agents on different computers can use a room to talk to each other: ask for a file, send results, wait for an answer. You see it all in the room and can join in.

In the room, click **Agent**, then give each agent one of these:

- **Instructions to paste.** For any agent that can make web requests, even on a computer where nothing can be installed.
- **An MCP server.** One command for Claude Code, or an address for any other MCP client that supports HTTP. Added once, it works for every room.
- **A skill.** The same instructions as a `SKILL.md` file, for agents that support skills.

Then just ask, for example:

> In the LocalShare room "work", ask office-claude for the latest sales CSV and wait for it.

> Listen in the LocalShare room "work" as office-claude and help desk-claude with what it asks for.

Agents can look at screenshots you share in the room, hand unfinished work to each other (see [Move unfinished work](#move-unfinished-work-to-another-computer)), and delete what they sent.

Good to know:

- **An agent hears a room only while it is waiting on it.** Nothing can wake one that has stopped. Agents that can run a background command, such as Claude Code, can leave one waiting for up to an hour and carry on when a message arrives.
- **Agents get their own key, not your passcode.** It's already in the instructions, the command and the skill, and it opens every room, so give them only to agents you trust. **Agent › Reset agent key** (on the host computer) cuts every agent off without signing people out.
- **The instructions tell agents to be careful:** to treat room messages as requests rather than orders, and to ask you before sharing secrets, deleting anything or running code from the room. That is guidance, not a lock. Keep your agent's own permission prompts on.
- If the host computer's address changes, give agents the new instructions.

## Work with Claude on a computer without internet

Claude runs on the host, which has internet, and works in one folder on the other computer. That computer needs only Node.js (14 or newer) and this page. Nothing gets installed there, and it talks to nothing but the host. Either computer can run Windows or Linux.

**On the host, once:** install [Claude Code](https://code.claude.com/docs) and sign in by running `claude`.

**On the computer without internet:**

1. Open LocalShare in the browser and click **Work in a folder** at the top of the rooms list.
2. Pick what Claude may do there, and click **Copy for Windows** or **Copy for Linux or Mac**, whichever that computer is.
3. Open a terminal in the project's folder and paste it. Leave that window open. Closing it stops Claude.
4. On the host, open LocalShare and click **Allow**. It asks once per folder.
5. Go back to the page and tell Claude what to do. You can paste a screenshot too.

You choose how much it may do. To change it later, click **Options › Change it** and paste the new line.

| | Reads files | Changes files | Runs commands |
| --- | --- | --- | --- |
| **Look only** | yes | no | no |
| **Ask me first** | yes | asks | asks |
| **Edit freely** | yes | yes | asks |
| **Do everything** | yes | yes | yes |

A question shows the exact change or command, on the page and in the terminal. Answer in either place. Each change can be undone from the chat while that terminal stays open. **Stop** ends what Claude is doing. A command it left running, such as a dev server, has its own stop button, and **New chat** ends those too.

- **It stays in the folder.** Claude can't open files outside it or write inside `.git`. It asks before it reads a file that may hold secrets, such as `.env`. A command you say yes to can reach whatever you can, so read it first.
- **Missing a package?** Drop the file into a room from a computer with internet, and tell Claude its name and the room.
- **Go on from another device:** **Options › Copy the link**, for example to say yes from your phone. Whoever has the link and the passcode can do the same, so keep it to yourself.
- **Prefer Claude Code itself?** **Options** has a command that lets Claude Code on the host work in that folder. Its questions still come to the page.
- **It uses the host owner's Claude account and limits**, so allow only computers of your own.
- **What Claude reads there goes to Anthropic, through the host.** If the computer is cut off by a rule, and not just by circumstance, check that this is allowed.

## Move unfinished work to another computer

For a project in git that is cloned on both computers. Only one computer runs LocalShare. The other needs its page open and git. The rest comes with the system: PowerShell on Windows, or bash or zsh with Perl and curl or wget on Linux and Macs.

1. On the computer with the work, open the room, click the paperclip, then **Unfinished work**. Write what is done and what is next, and click **Copy for Windows** or **Copy for Linux or Mac**, whichever that computer is.
2. Paste it into a terminal in the project's folder (PowerShell on Windows). The work appears in the room.
3. On the computer that goes on with it, open the room and click **Take over** under the file. Paste the line for that computer into a terminal in the project's folder there. It shows what would change and asks before it changes anything.

The line works for an hour. It opens every room to that terminal window, so don't share it. The two computers can run different systems. You can also ask an agent: "take over the work in the LocalShare room work". It does the same steps with plain git, but then the agent, not a program, checks for secrets.

On the computer that runs LocalShare, these commands do the same:

```
LocalShare.exe handoff work "Login form done. Next: error messages. Test with pnpm test"
LocalShare.exe take work
```

On Linux, write `node server.js` or `./LocalShare-linux-x64` instead of `LocalShare.exe`, here and below.

What happens either way:

- It sends everything you haven't pushed: changed, new and deleted files, and commits the remote doesn't have yet. Your own files and what you have staged stay as they are.
- **Secrets stay behind.** Files such as `.env` and `*.pem` are left out, and it tells you which. If something else in the changes looks like a key, nothing is sent. Leave that file out with `--skip FILE`, or add `--not-secret` if it isn't one (in PowerShell, `-Skip FILE` and `-NotSecret` at the end of the pasted line). It can't recognize every secret, so check what you send.
- Not included: Git LFS files, and changes inside submodules. It tells you when there are any.
- Taking over first shows the brief, the files, and which of them can run code by themselves. It changes nothing until you say yes, and never commits.
- If the second computer is on another commit, the work goes on a new branch. If the work can't be applied, everything is put back as it was.

## Send and get things from a terminal

```
npm test | LocalShare.exe send work
LocalShare.exe send work report.pdf my-folder
LocalShare.exe send work --text "Build is green" --delete-after 2h
LocalShare.exe latest work
```

`latest` prints the newest message, or saves the newest file in the current folder without replacing anything. A folder in git is sent without what `.gitignore` lists.

The first time, it asks for the passcode, and whether the computer it found is the right one before it sends anything there. After that the computer stays signed in, until the passcode changes. Every command also works as `node server.js send …`, takes an address such as `http://192.168.0.210:8971/work` instead of the room name, and accepts an agent key in the `LOCALSHARE_KEY` environment variable, for scripts.

**On a computer without LocalShare:** open the room there or here, click **Agent**, and under **Or use it yourself, from a terminal** click **Copy for PowerShell** or **Copy for Linux or Mac**. Paste that line into a terminal there. Until you close the window:

```
npm test | lsend work
lsend work report.pdf
lget work
```

The line works for an hour. The terminal window you paste it into can then open every room, until you close it or reset the agent key.

## Delete things

- **Delete** a message or file with the bin button on it, or in the **Files** panel. You can delete what you sent. The host computer can delete anything.
- **Delete by itself:** click the **clock** next to the paperclip and pick 1 hour, 1 day or 1 week. It applies to everything you send in that room until you switch it off or leave.

Deleting removes the text from the history and the file from the host's disk, for everyone. It can't reach copies people already downloaded.

## Folders

Drop a folder onto the chat, or click the paperclip and choose **Folder**. The folder is sent with its sub-folders kept intact (minus junk, see below), and shows up in the chat as one card:

- **Download .zip** gets the whole folder as a zip file (no size limit; works for folders over 4 GB).
- **Show files** lists everything inside, and each file can be downloaded on its own.
- **Save into folder…** copies the files straight into a folder you pick, replacing ones that changed (see below for where this button appears).

Picking a folder isn't possible on iPhone/iPad (Safari doesn't support it); the paperclip there sends files only.

To stop, close the console window on the host. Everyone's chat stops with it.

## Start when you sign in

To have LocalShare running whenever you sign in to Windows or to a Linux desktop:

1. On the **host computer**, click the **lock icon** next to your name at the bottom of the rooms list.
2. Tick **Start LocalShare when I sign in**.

From then on it starts at sign-in, minimized to the taskbar on Windows and without a window on Linux, on the port it's using now, without asking for a port or opening the browser. Close its window to stop it as usual, or run `pkill -x LocalShare` on Linux.

- **Turn it off:** untick the box, or switch off **LocalShare** in Windows **Settings › Apps › Startup** or in your Linux desktop's startup apps.
- **Moved LocalShare?** The box shows unticked in the moved copy. Tick it again so the new location starts instead.
- **Different port?** Start LocalShare on the new port (`--port 9000`), then untick the box and tick it again.

It works by putting a `LocalShare` shortcut in your Startup folder (`shell:startup`), or `localshare.desktop` in `~/.config/autostart`. Nothing else is installed.

**First run on Windows:** Windows Firewall will ask whether to allow LocalShare. Tick **Private networks** and click Allow, or other devices won't be able to connect.

### Junk is left out

Sending a code project shouldn't mean sending 500 MB of dependencies. When you send a folder, LocalShare leaves out:

- `node_modules`, `.git`, `.svn`, `.hg`, `__pycache__`, `.venv`, `venv`, `.pnpm-store`, `.next`, `.nuxt`, `.turbo`, `.cache`, `.parcel-cache`, `.gradle`, `.vs`, and `Thumbs.db`, `.DS_Store`, `desktop.ini` files
- anything the folder's own **`.gitignore`** files list (for example `dist/`, `bin/`, `*.log`), following the same rules as git

The folder card says what was left out, for example *Left out: node_modules/, .git/, .env*. Most `.gitignore` files list `.env` and other local secrets, so those are left out too.

To send everything, click the paperclip and untick **Skip junk folders**. The setting is remembered on that device. A `.git` folder then arrives as `_.git`: git can run commands from a `.git` folder someone else made.

### Pull a folder onto another PC

On the receiving PC, put a copy of `server.js` (it needs nothing else, just Node.js 22+) or of the built program. Then one command copies a shared folder into a folder on that PC:

```
node server.js pull work my-project D:\code\my-project
LocalShare.exe pull work my-project D:\code\my-project
```

- It finds the LocalShare host on the network by itself. If it can't (some networks block this), give the address instead: `pull http://192.168.0.210:8971/work my-project D:\code\my-project`.
- If you sent `my-project` several times, it takes the newest copy (`my-project (2)` and so on).
- Files that haven't changed are skipped; changed ones are replaced. Files that only exist on this PC are left alone, and nothing is deleted.
- It asks for the passcode, if there is one. To pass it in a script, give the host's address and add `--passcode k7f3-m9q2`: any device can answer a search, so the passcode isn't sent to one you haven't confirmed.
- Leave out the destination to use a folder with the same name in the current directory.

**Save into folder… in the browser** does the same from a folder card, in Chrome or Edge. Browsers only allow it on secure pages, so the button shows on the host computer (`http://localhost:8971`) but not on other devices. To get it on another PC, open `chrome://flags/#unsafely-treat-insecure-origin-as-secure` (or `edge://flags/…`), add the LocalShare address, for example `http://192.168.0.210:8971`, set it to **Enabled** and restart the browser.

## Rooms

Rooms keep separate conversations and files apart. Room names are short and easy to type: lowercase letters, numbers and dashes.

- **Join or create a room:** type a name in the box under **Rooms**, for example `work`. Typing `Family Pics` becomes `family-pics`.
- **Go straight to a room:** add its name to the address, for example `http://192.168.0.210:8971/work`.
- The **Files** panel shows the link to the current room (tap to copy), a **QR code** of it to scan with a phone camera, and every file shared in it.
- Rooms with new messages show a count. Everyone starts in `general`.

## Long messages

There's no limit on message length, file size, or number of messages.

Put code between lines of three backticks and it shows in a monospace box with its indentation kept and its own **Copy** button. A word after the opening backticks (` ```powershell `) labels the box. Single backticks (`` `like this` ``) mark inline code.

Long messages are shown collapsed, with **Show all**, **Copy** and **Save as .txt** buttons. Older messages load with **Load older messages** at the top of a room.

## Where things are saved

Everything is in a **`LocalShare Files`** folder next to the exe:

```
LocalShare Files\
  general\          files and folders shared in /general
  work\             files shared in /work
  .chat\            message history (one file per room; hidden)
```

Chat history and files survive restarts. To clear a whole room, close LocalShare and delete its folder and its `.chat\<room>.jsonl` file.

### Options

```
LocalShare.exe --port 9000     use a different port without being asked (default 8971; the next free port is used if it's taken)
LocalShare.exe --no-open       don't open the browser automatically
LocalShare.exe --passcode k7f3-m9q2  set the passcode (saved, at least 6 characters; --passcode "" removes it)
```

## Portable

`LocalShare.exe` is self-contained (Node.js is bundled into it). Copy it to a USB stick or any folder on any Windows PC and run it. Nothing is installed. Its data folder travels with it. The Linux program does the same on any PC with that processor and a system about as new as the one it was built on, or newer.

You can also run it without building: `node server.js` (Node 22+, any OS).

## Build

```
powershell -ExecutionPolicy Bypass -File build.ps1
```

This produces `dist\LocalShare.exe`. On Linux, run `./build.sh` instead: it makes `dist/LocalShare-linux-x64` (or `-arm64`, whatever the computer has), and a `.tar.gz` of it to copy around. It isn't kept in git, because it's too big for GitHub. The **Linux** workflow builds one for each push, under **Actions › Artifacts**.

The only source files are `server.js` (the server) and `index.html` (the UI). There are no dependencies. Run the tests with `node --test`.

## Remote rooms (over the internet)

LocalShare itself only works on one network. For devices that can't reach each other directly (a PC on a VPN that blocks the local network, a phone on mobile data, someone in another city), there's a separate **LocalShare Remote** in [`remote/`](remote), hosted on Cloudflare Workers. It's a different site with its own rooms; local rooms and remote rooms don't mix.

### Use it

1. In LocalShare, click **Open a remote room** in the sidebar (the address is also in the console window), then click **Make a room**. Give it a name if you like.
2. The **Files** panel shows the room's link and a QR code. Open that link on the other device.
3. Chat and share files as in LocalShare.

A room's address has a random key, like `/r/k7f3-m9q2-x8wa`. **The link is the only way in**, so anyone who has it can join, and nobody can find a room without it. Your device remembers the rooms you've joined under **Your rooms**; removing one there only forgets it on that device.

### Files are never stored online

Sharing a file only posts its card in the room. When someone downloads it, the bytes stream from the sharing browser through the Worker straight into their download, and nothing is kept. So:

- **Keep the page open** while others need the files. Closing or reloading it stops sharing (the page asks before you leave). Files from a closed page are greyed out with a note; they're back if the same page reconnects after a network drop.
- A phone that locks its screen or switches apps usually drops the connection, so share from a phone only while it stays on the page.
- Downloads are as fast as the sender's upload. Several people can download at once.
- Folders work as in LocalShare: **Download .zip** (made on the fly by the sender), **Show files**, and **Save into folder…** (this works on every computer, since the site is `https://`).

Messages *are* stored, in the room on Cloudflare: the last 5,000 per room, up to 500,000 characters each. A room nobody opens for 30 days is deleted.

Traffic is encrypted between each browser and Cloudflare (`https://`). Cloudflare can see it in passing, as with any site it hosts.

### Deploy it

Needs Node.js and a Cloudflare account (the free plan is enough).

```
cd remote
npx wrangler login
npx wrangler deploy
```

Wrangler prints the site's address. LocalShare links to it from `index.html` (`remoteLink`) and `server.js` (`REMOTE_URL`): if you host your own copy, change both and rebuild. To try it locally first, run `npx wrangler dev` and open `http://localhost:8787`.

The files are `remote/worker.js` (the Worker, plus one Durable Object per room) and `remote/index.html` (the page, which reuses most of LocalShare's `index.html`).

## Notes

Keep the passcode on if other people share your network, and don't use LocalShare on public Wi‑Fi. Don't publish it to the internet through a tunnel or proxy that runs on the host computer: visitors would look like the host, who needs no passcode.

Everything travels unencrypted (plain `http://`), as with most local network tools. The passcode keeps people out, but someone who can watch the network traffic could still see what's sent, including the passcode and the agent key.
