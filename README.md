# Long-Term Memory Structure
[![Socket](https://socket.dev/api/badge/npm/package/long-term-memory-structure)](https://socket.dev/npm/package/long-term-memory-structure)

**Preserve potential indefinitely.** Nothing ltms does destroys a record. A version of a transcript, once a pin has copied it, is never deleted or written over by ltms: a rewrite keeps the old copy beside the new one, and `ltms pin --check` reads back every version `PINS.log` records. What ltms cannot keep is what it never copied: a version is kept from the pin that copies it, so pin at the end of every session and from cron, and run `ltms pin --check` now and then: what it counts missing from the pin or longer than its copy shows when pins have stopped. It copies what Claude Code's cleanup deletes of a project: the transcripts, Claude Code's set-aside copies of them, and the files under each session's `subagents/`, `tool-results/`, `workflows/` and `mcp-tasks/`, a transcript up to its last whole line. One pin directory is one copy on one disk: keep another.

That is the design's first constraint, and the claim to test it by ([a check anyone can run in about ten minutes](https://github.com/long-term-memory-structure/long-term-memory-structure/blob/v0.3.2/docs/check.md): the package against its source, its tests, each repair against the code before it, no network, the report's figures). Below: the facts it comes from, the architecture that keeps it, and the [technical debt](#technical-debt): every way an adversarial reading of the code found it false, each with its state in this release and the test that reproduces it.

**What it is.** ltms gives a Claude Code agent a long-term memory, on your own disk. Claude Code writes every session to a transcript, and when the context window fills it goes on from a summary. ltms reads the transcripts and prints a small index of them, without their content: one line per turn and per tool call, each with the address of the line to read back. It searches them across sessions, and it keeps copies past Claude Code's 30-day cleanup. TypeScript, MIT; no runtime dependencies, no network.

```sh
npm install -g long-term-memory-structure
ltms index ~/.claude/projects/<project>                     # your sessions, newest first
ltms search 'npm test' ~/.claude/projects/<project>         # the turns that hold every word, as addresses
sed -n 22p ~/.claude/projects/<project>/<session>.jsonl     # the line that an address ending in :L22 names
```

[Install](#install) · [Commands](#commands) · [Privacy](#privacy) · [The architecture](#the-architecture) · [What each choice costs](#intent-and-tradeoffs) · [Technical debt](#technical-debt) · [The report](https://doi.org/10.5281/zenodo.24139257)

Built by [Ohav Ben Yanai](https://github.com/ohavben) with Claude Code agents that I direct: I set the design and the rules, review the work, and make every release decision.

Long-Term Memory Structure is an independent project. It is not affiliated with or endorsed by Anthropic.

Formerly published as `memobrain`.

## The constraints

Five facts about the setting decide the design. Each can be checked on a machine that runs Claude Code, and each part of ltms answers one of them.

1. **The record is on disk.** Claude Code appends each session to its transcript, a `.jsonl` file under `~/.claude/projects/`. A compaction (when the context window fills, or on `/compact`) adds a boundary and a summary to the file; every record before them stays where it was.
2. **The record is deleted.** Claude Code deletes a transcript, and its session's files, once it is older than `cleanupPeriodDays`, 30 days by default.
3. **The record is far larger than the window.** A project's history outgrows any context window, and every token read into the window is taken from the work: an agent can afford a small index and a few passages, each found by its address.
4. **A wrong recollection becomes a wrong action.** An agent acts on what it remembers. A summary, a model's or anyone's, is a guide to the record, never the record: before acting, the agent reads back the line it cites.
5. **One agent, one user, one machine.** The memory serves one long-lived agent of one user, on a local disk; nothing is sent anywhere.

What follows: keep every version of the record (1, 2), since a deletion cannot be undone and a copy can, and no one can say today which question a later session will ask: *preserve potential indefinitely*. Index it small, with an address back to the exact line (3). Read the line back before acting on it (4). No network, no shared store (5).

## The architecture

When a Claude Code session fills its context window, or on `/compact`, Claude Code compacts it: the conversation in the model's context is replaced by a summary, and the model carries on from the summary. The details, such as which commands ran, which of them failed and which files were read or changed, are no longer in front of the model. They are still on disk. Claude Code appends to a session's transcript, the `.jsonl` file under `~/.claude/projects/`; it can rewrite one only in rare cases, and `ltms pin` keeps both versions. A compaction adds a boundary record and the summary, and every record before them stays where it was. The summary itself gives the transcript's path, so the details can be read back from it. (Claude Code deletes old transcripts after 30 days by default; its `cleanupPeriodDays` setting changes that.)

What compaction writes, and what each model keeps through it, measured: [Claude Code's compaction doesn't delete your history. It re-roots it.](https://compaction.ltms.sh/)

Long-Term Memory Structure reads that transcript, across its compactions, and prints an index of it without its content: `ltms skeleton` gives one JSON line per turn and per tool call. A turn's line gives the address of its prompt, the line of the file where it is written. A tool call's line gives the addresses of the call and of its result, and hashes of what went in and what came out. On the 2,539 transcripts it was tested on (3.35 GB), that index came to 0.7 % of their size, so it fits in a context window where the transcript does not, and every address leads back to the line to read.

Seven more commands. `ltms index` lists a project's sessions, one line each, newest first: when each ran, its turns, calls and failures, and the addresses of its prompts, its compaction summaries and its last reply. `ltms search` finds the turns that hold every word of a query, and prints their addresses. `ltms stats` counts each transcript's turns, calls and failures. `ltms pin` keeps copies of the transcripts outside Claude Code's config directory, where its cleanup does not delete them, so the addresses still lead somewhere after it; its log is only appended to, and each line after the first holds the sha256 of the line before it. `ltms skill` prints a skill, a SKILL.md, that teaches an agent to use them. `ltms shapes` prints a report of what transcripts are made of (record kinds, key paths, types, versions), never what they say, made to be sent: every name and value in it comes from a vocabulary that ships with ltms, or from the vocabulary you give with `--vocabulary`, or from your own `--allow`, but the versions of the program that wrote them. `ltms records` prints one transcript as records of a protocol's format (version 0, a draft), one for each line of the file, each with the address of its bytes, its kind and the addresses of the records the file links it to, its parent first, and no text. ltms reads local files only, makes no network connections and has no runtime dependencies.

### Intent and tradeoffs

The objective of this tool is to provide support, a dependency sub-system of the operation of a SINGLE privately scoped persistent substrate longitudinally across time, with a small fixed budget cost and minimal variable costs per query. We don't assume the value of a memory fragment until we need to retrieve it, if at all in some distant future.

**What it leaves to you, and what it sits beside:**
- It does not include an identity (disposition) layer. Bring your own: ltms indexes the record, not the self.
- It is orthogonal to a shared brain in any configuration (a swarm, a company brain). Whatever a shared brain is, it reaches this record only as what the agent read from it, and nothing in this record reaches it except what the agent chose to send.

**The objectives of the design as a whole, and what each one costs** (this package is its first piece: the indexes of a transcript and of a project's sessions):

1. **Monotonically rising, append-only, heal by addition ⟹ data structure L0.**
   *Costs:* the store only grows. A mistake is corrected by a new record, never erased, so it stays visible beside its correction. Anything sensitive that was written stays written.
2. **Preserve structure and sequence ⟹ the compaction JSONL: walk the tree backwards.**
   *Costs:* the indexes depend on the harness's transcript format, which changes between versions. It carries one path through the tree, the one the session ended on, in its order, not a bag of facts.
3. **Cryptographically verifiable and recomputable ⟹ Merkle root hashes, etc.**
   *Costs:* the bytes are kept exactly as written, with no reformatting and no lossy compression. A correction is a new record, never an edit.
4. **Automatic write sequence, independent of the model.**
   *Costs:* everything is written, noise included. The write path is tied to the harness's hooks and files.
   *Declined:* a model that decides what is worth saving. It would price every fragment before anyone has asked for it.
5. **Expose the substrate to the active context window through a small CLI "lens".** Retrieval and attention compete for the same budget, in a zero-sum game. A monotonically rising, append-only scheme would invariably reach a critical failure point, where retrieval crowds reasoning out of the active window. Grep and ack don't scale well. The solution is a CLI tool that exposes a search surface, the "lens", at a small fixed cost (a few thousand tokens), and keeps the variable cost of each query low through LSP, AST, etc.
   *Costs:* a fixed cost in every session, even when memory is not needed. The agent must ask well: a search answers only the questions it already thought to ask.
6. **Restrict summarization to the active writer at write time ⟹ the window lifecycle, `<recap></recap>`.** Disposition and behavioral modification are limited in scope: the necessary proprioception, and a skill for using ltms.
   *Costs:* a summary exists only if the writer wrote it in the moment, and what is written hot is not therefore true. Nobody fills the gaps later.
   *Declined:* background summaries by another model, which put a second voice into the memory under one name.
7. **A shared surface and ground truth for the user and the agent ⟹ GUI.**
   *Costs:* a GUI to build and maintain, and no private view for the agent.
8. **Offline audit capabilities that don't depend on agentic workflows ⟹ raw DAG, GUI.**
   *Costs:* plain, documented formats; the audit is a person's work.
9. **Existence is never priced; residence is ruled ⟹ an address in the store for every fragment, hot context for a few.** Every fragment keeps its address in the store, whatever it may be worth; nothing is deleted to make room. Hot context is a small view of the store: a permanent part, loaded into every session, and a part that follows the work at hand. What sits in it is a ruling: at a point in the window's lifecycle, the active writer demotes a line from hot context, and its address still leads to it. Nobody re-reads the store to decide what comes back.
   *Costs:* the active writer must rule, at those points, on what stays hot. What was demoted is found only when someone asks for it.
   *Declined:* a background model that retires fragments on its own schedule, deciding in one step both what is kept and what is hot.

### Why this exists

A context window keeps nothing between sessions, and every call reads all of it again, so an agent pays again and again for everything it carries, and models do worse as it grows: context rot (Hong et al. 2025). This project is built around that budget: memory for one long-lived agent, with a small fixed cost in every session (an index of about 9,000 tokens, read from cache) and as little as possible per question: a surgical search, through a language server or a syntax tree, that reads one address (a line of a transcript, a symbol) rather than whole files.

One popular approach is a shared "company brain" for a swarm of agents. This is something else: persistence for a single agent. The design and its measurements are in the report *Durable Memory on a Fixed Context Budget* (Ben Yanai 2026). This package is the first piece released: the indexes of a transcript and of a project's sessions.

## Technical debt

The opening paragraph is a strong claim, so it was attacked before this release. Three independent readers of ltms 0.2.0, one reading the code, one running it as a user with no access to the code, one reading the words, each tried to show it false, and every finding but three nits went to a fourth reader who tried to refute it (34 agents in all). The same was then done against this release's code. What they found, and the state of each in this release:

**Where an act of ltms destroyed a record (0.2.0; repaired in 0.2.1):**

| the case | what 0.2.1 does |
|---|---|
| A source of the cleanup's shape named like pin's temp files (`.<name>.ltms-tmp-<n>`, which `tool-results/` and the other session directories allow) was removed by the next pin's sweep of temp files: the only copy, once its source was gone | the sweep runs once `PINS.log` is read: a file a line names is a copy, never a temp |
| A temp file left by a pin that was killed, holding the only copy of a version (its source rewritten since), was removed unread | a temp is removed only when a copy, a kept copy or its source holds its bytes, and is kept otherwise, with a `recovered` line |
| Two pins at once (a lock removed by hand while its pin ran; a dead lock taken over by two pins; a pin in another PID namespace, which saw a live lock as dead): one wrote a rewritten file over the version the other had just logged | the lock names the boot and the PID namespace, so a pin in another namespace counts as running; before each write a pin checks that the lock and `PINS.log` are still its own, and stops when they are not; and every copy is read before it is written over, and kept when it is not what the pin expected |
| A source named like a kept copy (`<stem>.superseded-<sha12>.jsonl`) was pinned onto the kept copy | not pinned there (`kept-name`) |
| A pin killed between a copy's rename and its log line, on a file that then came back to an already kept version: the `--rehash` that `--check` prescribed wrote over the only copy of the version the killed pin had renamed in | `--rehash` keeps what a copy holds beside it, a file of its own, before writing it again |
| A pin directory that could be written but not listed: a rewritten source was renamed over its copy, nothing kept | nothing is written into a directory the pin cannot list |
| The library's `platform: 'win32'` used on Linux: a path holding `:` made its log lines unreadable, and the next rewrite wrote over the copy | a path whose log line could not be read back is not pinned (`name-not-allowed`) |

**Where pins stopped and nothing told the user (0.2.0):**

| the case | in 0.2.1 |
|---|---|
| A `cp -al` snapshot of the pin directory (a natural second copy) gives `PINS.log` a second name: every pin refuses it, and `--check` exited 0 | `--check` exits 1, with the `find` command that names the other name |
| `~/.claude` moved to another disk, with a symbolic link left at its path: every pin was refused | pins go on: the root `PINS.log` records leads to the same directory |
| A file whose modification time lies past a JavaScript Date's range stopped every pin at that file | pinned like any other |
| A transcript of 2 GiB or more fails every pin | open, as in 0.2.0 (a first repair, read in parts, wrote a wrong copy, and was undone before release): `--check` counts such files (`tooLarge`), says every pin fails on them, and exits 1. **Repaired in 0.2.2:** no file is held whole, so it is pinned like any other. Measured on Linux (node 24.18), with a sparse transcript of 4.25 GiB (a few lines around a hole of zeros): pinned, then grown, by a pin under a memory limit of 256 MiB, each copy equal to its source by `sha256sum`; 0.2.1 refused it |
| A transcript larger than the memory a pin may use (in a container, or under cron with a limit) ends every pin at it, and the files after it in name order are not pinned | open: `--check` counts them missing or longer, and `PINS.log`'s `takeover` lines show the pins that were killed. **Repaired in 0.2.2** for the file's size: the memory a pin needs no longer grows with it. Measured the same way, a peak of 63 to 66 MiB for transcripts of 1.5 and 4.25 GiB alike, where 0.2.1's pin of the 1.5 GiB one was killed at that 256 MiB limit. It still grows with the number of files and of `PINS.log`'s lines (below) |
| A lock left by a pin killed in another PID namespace (a container that shares the pin directory) | **open**: it counts as running, so every pin waits for it and exits 1 until it is removed by hand (the `rm` the message gives); `--check` exits 1, naming it |

**What the opening's own limits mean in practice (open, by design):**
- A pin is a snapshot: what Claude Code writes and then rewrites or deletes between two pins is never copied. A month away, with no hook run and no cron, is enough.
- Whole lines only: a last line Claude Code never finished is not copied, and its cleanup then deletes it.
- What is copied is the cleanup's shape: a project's `memory/`, and the other files of a session's directory, are not.
- The `SessionEnd` hook pins its session's project only; the cron line pins every project.
- A file is read again only when its size or its modification time changed (or with `--rehash`): a rewrite that keeps both is not seen by a plain pin.
- A deletion by accident is as final as one on purpose; and the copies keep their sources' old modification times, so a tidy-up of the pin by age takes them first.

**The release's code, attacked again (three more readers, the same way; 19 agents, 16 verdicts: 15 confirmed, 1 refuted):** 12 of the 14 repaired findings above no longer reproduce, judged by the files. It found four more, repaired in this release: a pin in a time namespace (`unshare --time`) had its live lock taken over (a start-time rule, removed: a running pid counts as running, as in 0.2.0); a temp file a killed pin left, holding a whole version that only its source held, was removed by a pin of another project (a temp is now removed only when a file of the pin holds its bytes); one write was made without the lock check (now checked); and reading a copy whole before writing over it, beside the source, doubled the memory a pin needs for a large transcript (a grown copy is now compared with the source in parts: measured, a first pin and five grown pins of a 100 MB transcript peak at 258 MB, 0.2.0's code at 256 MB).

**What remains in the code (open):**
- A source at the name by which `--rehash` kept a copy's bytes aside is pinned there as a rewrite (those bytes kept again: nothing lost), though the section on `ltms pin` says no source is pinned at a kept copy's name; and a copy of a file whose modification time lies past a Date's range gets the time of the pin, not its source's.
- A pin checks its lock before each write, but the check and the write are two acts: a pin paused between them (a stop signal, a debugger), after its lock was removed by hand or a dead lock was taken over twice, while another pin writes the same copy, can still write over that version.
- A pin started after the lock was removed by hand, while another pin was reading a file into its temp, keeps that half-written temp as a kept copy; the first pin then writes on into it before it stops (lock-lost), so the kept copy holds more than its line records until the next pin records it (nothing lost).

**Where `--check` says less than one might read into it (open; confirmed by the second reading's refuters, which is why the opening asks you to read its counts):** it walks only the root `PINS.log` records, so pins that stop for other paths (a project moved behind a link, another `CLAUDE_CONFIG_DIR`) are not seen; it can exit 0 while pins have stopped, telling only through its counts (`missing`, `longer`); a pin stopped by a signal prints nothing to a cron log; and the usual ways of keeping a second copy can stop pins (`cp -al` gives `PINS.log` a second name, and `--check` exits 1; a copy taken while a pin ran, restored on another host, holds its lock).

**0.2.2's code, attacked a third time (three readers and their refuters, 8 agents; 21 findings, the 15 sent to refuters all confirmed):** the first streamed code read each source twice, to decide and then to write, and so lost what 0.2.1 kept: a source deleted, or replaced by a rename, between the two reads lost the version the first read held, and a file replaced more often than the time between the reads was never pinned. Repaired before release: one read again, the copy's temp written as the source is read. Also repaired: `--rehash`'s cut back checked only its version's bytes before writing, and cut away whole lines appended after them meanwhile; and `chunkBytes` up to 2^30 let a file that size be held whole (now at most 64 MiB). Open, and stated in the Limits of `ltms pin`: the memory a pin needs grows with `PINS.log`'s lines and the number of files (about 1 KiB per line, 3 to 4 KiB per file; under a 256 MiB limit, pins were killed once the log passed about 250,000 lines); a pin killed at its start can still write a `takeover` line, so the time of `PINS.log`'s last line can look recent while pins have stopped (read `--check`'s counts); and a temp a pin killed while it wrote a file that is not a `.jsonl` is kept as a version of that file though it holds only the file's first bytes, as in 0.2.1. **A closure check of those repairs** (one reader and two refuters; 8 findings, 7 confirmed) found none of them reproducing, and three more, repaired before release: a source written in place while a pin read it gave a copy torn between two versions, recorded as a version (0.2.1 did this too, less often: it read a file in one call); every file read was written into a temp, so a touched file and `--rehash` over an unchanged pin failed on a full disk where 0.2.1 found them unchanged; and an error closing or cutting a temp ended the whole run.

For an agent checking these: each case repaired has a test that fails on 0.2.0's code and passes on this release's, in `test/pin.test.mjs` (the tests named `S367 temps` and `S368`); the 0.2.2 repairs, the tests named `S369`, which fail on 0.2.1's code but for eight that guard behaviour it already had (the chunk sizes; a source changed after it was read; a temp that cannot be written, on the first read or the second; a killed rewrite's temp beside a longer copy; the directories of a decision that writes nothing; a lost lock before a read; no temp for a touched file); two more guard behaviour 0.2.1 had too (a file replaced at every read; one grown after the read), and fail on it only because 0.2.1 has no step `read` for them to act at; and two that run only with `LTMS_BIG_DIR` set to a directory on a disk with 10 GB free (sparse transcripts of 1.5 and 4.25 GiB, each pin under a memory limit, by `systemd-run`). The README's section on `ltms pin` and its Limits say how each rule works.

## Install

Needs Node.js 20 or newer. No dependencies. It runs on Linux, macOS and Windows, and its tests run on all three (Node 20 and 24), each system skipping the tests of what it does not have. The command lines on this page are for a POSIX shell: on Windows run them in Git Bash, which comes with Git for Windows. What else differs there is under [On Windows](#on-windows).

```sh
npx long-term-memory-structure stats ~/.claude/projects/<project>/<session>.jsonl
```

Or install it once: `npm install -g long-term-memory-structure`, which gives the command `ltms`. Without installing, write `npx long-term-memory-structure` where this page says `ltms`. npx asks the npm registry about the package on every run; an installed `ltms` runs without the network.

To give your agent the skill that teaches it these commands (Claude Code reads personal skills from `~/.claude/skills/`; after upgrading, run the line that `ltms skill --help` prints, which names the installed version, so that the skill names the fields that version prints):

```sh
mkdir -p ~/.claude/skills/ltms && npx -y long-term-memory-structure@0.3 skill > ~/.claude/skills/ltms/SKILL.md.tmp && mv ~/.claude/skills/ltms/SKILL.md.tmp ~/.claude/skills/ltms/SKILL.md
```

Keep the `-y`: without it, npx asks before installing the package, and its question would be written into the file. `ltms skill --help` gives the line for a `CLAUDE_CONFIG_DIR` of your own and, on Windows, a second one, for PowerShell.

`<project>` is your project's directory path with every character other than an ASCII letter or digit written as `-` (`/home/me/my.app` becomes `~/.claude/projects/-home-me-my-app/`, and `C:\Users\me\my.app` becomes `~/.claude/projects/C--Users-me-my-app/`); Claude Code cuts a name longer than 200 characters there and adds a hash, so for a very long path find the folder with `ls ~/.claude/projects/`. The newest `.jsonl` there is the latest session, and a subagent's transcript is in `<session>/subagents/`. A first look, then reading one line back:

```sh
npx long-term-memory-structure index ~/.claude/projects/-home-me-my-app    # the sessions, newest first
f=$(ls -t ~/.claude/projects/-home-me-my-app/*.jsonl | head -1)
npx long-term-memory-structure skeleton "$f" | grep '"ok":false'
sed -n 22p "$f"    # the line an address names, here <prefix>:L22
```

### On Windows

- **The shell.** Run the command lines on this page in Git Bash. PowerShell runs `ltms` too, and the commands that ltms prints are written for both (but one whose path holds a `'` and also a `$`, say, for Git Bash alone); cmd.exe reads no single quotes, so they are not for it. Each shell does something to a command before ltms sees it:
  - Git Bash can turn a query that holds a `/` into a Windows path, in quotes too: start it with a space, as in `ltms search ' /compact' <path>`.
  - PowerShell keeps a bare `--` for itself: write `'--'`, and a path that starts with `-` as `./-name`.
  - Windows PowerShell 5.1 drops the double quotes inside an argument (7.3 and later keep them), so the `node -e` line under [Reading a hit](#reading-a-hit) fails there.
  - Windows PowerShell runs no scripts on a PC until it is told to, and `ltms` and `npx` are scripts there: `ltms.cmd` and `npx.cmd` run, or `Set-ExecutionPolicy RemoteSigned -Scope CurrentUser` lets scripts run.
- **Saving what ltms prints.** What a PowerShell saves with `>` from `ltms` has CR LF line ends, and in 5.1 is UTF-16 as well, which `ltms shapes --check` refuses: save a report from Git Bash.
- **Paths.** A `~` that starts a path is your home directory, and a `*` or `?` in a path's last part stands for the names it matches: ltms reads both itself, since most shells there leave them to the program.
- **The skill.** `ltms skill` prints the line that installs it on this machine, for Git Bash and for PowerShell.
- **Pins.** A file has no mode on Windows: who may read the copies is what the access list of the pin directory says, which they inherit, so give a directory that only you can read. Its drive must have hard links, as NTFS has; FAT and exFAT, which USB drives often have, do not. There is no cron: a task in Task Scheduler can run the pin, each path written in full.
- **No sieves.** `ltms search --cache` keeps none there, and says so.

## Commands

### `ltms index <path>...`

One JSON line per session, newest first by the time it started: when it ran, its turns, calls and failures, and the addresses of its prompts, of its compaction summaries and of its last reply. It is where to start in a project's history: on a demo project of 31 sessions, a line came to about 340 bytes and the default page of 20 to 6,785 bytes. Two of the test transcripts, named on the command line:

```
{"k":"coverage","files":{"given":2,"found":2,"read":2,"failed":0,"notConversation":0,"sessionParts":0,"setAside":0,"symlinks":0},"pinStores":0,"sessions":2,"shown":{"skipped":0,"sessions":2,"order":"newest"},"left":0,"next":null,"ms":3}
{"k":"session","p":"compacte","first":"2026-08-01T10:00:02.000Z","last":"2026-08-01T12:00:01.000Z","turns":2,"calls":4,"failures":0,"compactions":[{"boundary":"compacte:L9","summary":"compacte:L10"}],"agents":null,"firstPrompt":"compacte:L1","lastPrompt":"compacte:L11","lastReply":"compacte:L14","path":"test/fixtures/compacted.jsonl"}
{"k":"session","p":"demo.jso","first":"2026-01-05T09:00:00.000Z","last":"2026-01-05T09:03:05.000Z","turns":4,"calls":12,"failures":5,"compactions":[],"agents":null,"firstPrompt":"demo.jso:L2","lastPrompt":"demo.jso:L33","lastReply":"demo.jso:L36","path":"test/fixtures/demo.jsonl"}
```

- `compactions`: for each compaction on the session's live path, the address of its `boundary` and of the `summary` the model carried on from (`null` when none follows). The summary says what the session had done until then; the lines before the boundary hold what it left out.
- `agents`: the agent transcripts in the session's own directory. Here it is `null`, because the files were named on the command line: their sessions' directories were not given.
- `p` is the address prefix, as skeleton's; `first` and `last` the session's earliest and latest timestamps, compared as strings, as Claude Code writes them; `turns`, `calls` and `failures` are `ltms stats`'s; `firstPrompt` and `lastPrompt` the addresses of its first and last turn's prompts; `lastReply` the address of the last assistant record with text, by search's rule for a reply; `path` the file.
- Each line's `k` says what it is: the coverage line, first, then one `session` line each. The coverage line: of the `files` given and found, those read, `failed`, `notConversation` (read, with no turn), and those counted and not read (`sessionParts`, `setAside`), with the `symlinks` met; the `pinStores` not entered; the `sessions` listed, those `shown` (`skipped`, `sessions`, `order`), those `left`, the `next` command, and the `ms` it took. Its `given`, `found` and `read` are counted as search counts them, outside the pin directories not entered: `read` is `found` less `failed`, `sessionParts` and `setAside`.

Under a directory given, these are counted and not read: the `.jsonl` files in a session's own directory (a directory named by a UUID, or named as a `.jsonl` file beside it, where Claude Code keeps a session's `subagents/`, `tool-results/`, `mcp-tasks/` and `workflows/`); set-aside copies of a session (Claude Code's `<session>.orphaned-<time>-<suffix>.jsonl`, and pin's `<session>.superseded-<12 hex digits>.jsonl`); and a pin directory, one that holds `PINS.log`, which is not entered, and whose files are neither read nor counted (give it to list the sessions pinned there). To list a session's agent transcripts, give its `subagents` directory. Every other file read that holds a turn gets a line, including sessions run with `claude -p`, the Agent SDK or `/loop`, which Claude Code's session picker leaves out.

`--max <n>` (20 by default; 0 prints every one), `--skip <n>` (0 by default), each a whole number from 0 to 9007199254740991, and `--oldest` page the sessions as search pages its turns, and the coverage line's `next` is the command that prints the next page. A session started between two runs moves the later pages down by one, so a line can print twice; one deleted between them (Claude Code's cleanup deletes the oldest first) moves them up by one, so a session can be passed over. index parses every file it reads, as search does: on this machine, 31 demo sessions (17.9 MB) took 0.37 s, and a project folder of 385 sessions, with 2,849 files of their own directories counted and not read, took 39 s. `ltms index --help` describes every field.

### `ltms skeleton <file.jsonl>...`

One JSON line per turn and per tool call. A turn starts at a prompt; its tool calls follow it in order. This is one turn of the synthetic test transcript [`test/fixtures/demo.jsonl`](https://github.com/long-term-memory-structure/long-term-memory-structure/blob/v0.3.2/test/fixtures/demo.jsonl): a hook blocks a command, the tests fail twice, a fix is made, the tests pass.

```
{"k":"turn","a":"demo.jso:L20","ta":"demo.jso:T003","ch":"typed","n":47}
{"k":"call","a":"demo.jso:L22","ta":"demo.jso:T003","tool":"Bash","verb":"rm","in":"8672006e23d8","ok":false,"ek":"hook-block:demo-gate","r":"demo.jso:L23","out":"f69cbd101377","n":111}
{"k":"call","a":"demo.jso:L24","ta":"demo.jso:T003","tool":"Bash","verb":"npm","in":"84c7c646123a","ok":false,"ek":"exit-1","r":"demo.jso:L25","out":"429ad9a9f725","n":58}
{"k":"call","a":"demo.jso:L26","ta":"demo.jso:T003","tool":"Bash","verb":"npm","in":"d990b201195a","ok":false,"ek":"exit-1","r":"demo.jso:L27","out":"3953f9b8b91c","n":69}
{"k":"call","a":"demo.jso:L28","ta":"demo.jso:T003","tool":"Edit","verb":".js","in":"42eb1ba06a92","ok":true,"r":"demo.jso:L29","out":"99a70feb06ce","n":56}
{"k":"call","a":"demo.jso:L30","ta":"demo.jso:T003","tool":"Bash","verb":"npm","in":"5d0af2eddc4d","ok":true,"r":"demo.jso:L31","out":"12112eacc5de","n":35}
```

An address such as `demo.jso:L22` means line 22 of the file whose name starts with `demo.jso`. Claude Code names each transcript after its session id, so for real files the prefix is the first 8 characters of the session id. A subagent's transcript is named `agent-<id>.jsonl`, and those names all start alike, so there the prefix is `agent-` and the id's first 8 characters (`agent-a0123456:L2`). To read what a line hides, open that line of the transcript, for example `sed -n 22p <file.jsonl>`. Two calls made in one record share that record's address. Files that get the same prefix (the same first 8 characters, or, for agent files, the same first 14) cannot be told apart in one run's output, and a warning on stderr names them: give them to separate runs.

| field | in | meaning |
|---|---|---|
| `k` | both | `"turn"` or `"call"` |
| `a` | both | address of the prompt, or of the tool call |
| `ta` | both | turn id: `<address prefix>:T001`, `T002`, ... |
| `ch` | turn | the channel the prompt came through: `typed` (typed at the CLI), `sdk` (sent through the SDK or another entry point), `input` (the record names no channel), `task` (a background task's notification), `loop` (a timer), `parent` (the agent that delegated to this one), or the record's own word for another agent (for example `peer`); `none` when that word is empty, and `(withheld)` when it does not pass the label rule |
| `n` | both | length of the prompt text, or of the result text, as JavaScript counts it (UTF-16 code units; a content array's blocks are joined with a new line, and a block that is not text counts as an empty one); `null` on a call whose result was never recorded |
| `tool` | call | tool name |
| `verb` | call | a short label. For Bash, the program the command runs, read by the rule in [The Bash verb](#the-bash-verb) below; `(withheld)` when that rule cannot be sure, and `(empty)` when nothing runs or the call has no command. For Read, Edit, Write and NotebookEdit, the file's extension (its name when it has none; `(none)` when there is no path, or it ends in `/`). For Agent and Task, the subagent type (`agent` when the call names none); for Skill, the skill name (`skill` when it names none); for other tools, the tool's name |
| `in` | call | sha256 of the input as JavaScript's `JSON.stringify` writes it (keys that are whole numbers up to 4294967294 first, in ascending order, then the others in the transcript's order; a missing input counts as `{}`), first 12 hex characters; `(too large)` when the input, written as JSON, would pass JavaScript's limit on a string's length (a warning says so) |
| `ok` | call | `true` when the call succeeded; `false` when it failed (its result is marked `is_error`, or Claude Code wrote the error as a string in `toolUseResult`); `null` when no result was recorded (the session ended, or the file was cut, before the call returned, or the call was still running when the file was read, as the call that runs ltms on its own session is). The status of the call as a whole: for a Bash command of several parts, the one the shell returned for the whole command (in `a; b`, that of `b`), so a part that failed before the last can read `true`, and what it printed, if anything, is in the result's text at the call's `r` address; for a command run in the background, the status of its launch, its exit coming later in another record |
| `ek` | call | only on a failed call, its error class, from the result's first line: `exit-<code>` (a leading `Exit code N`, up to 3 digits; read first, so a command's own output cannot change it), `hook-block:<hook script name>` and `hook-block` (only in Claude Code's own format, `PreToolUse:<tool> hook error: [<command>]`; the name is the last part of the path of the one word in the brackets that ends in a script extension (`.sh` `.bash` `.py` `.js` `.mjs` `.cjs` `.ts` `.rb` `.pl`, lower case; quotes and punctuation around a word are not part of it), cut at the extension, and it is printed only when that word is the command itself or comes right after an interpreter (`node` or `nodejs`, `deno`, `bun`, `python`, `python3` or another Python version such as `python3.12`, `bash`, `sh`, `zsh`, `dash`, `ksh`, `ruby`, `perl`, `tsx`, `ts-node`), after any leading `env` (with `-i`) and `NAME=value` words (`bash /x/gate.sh` is how a hook's command is usually written), and the name is made of ASCII letters, digits, `_`, `.` and `-` and is at most 48 characters long; when two or more words end in a script extension, or the one such word stands anywhere else (an argument, an option's value, an assignment), or the name does not qualify, or the bracket is longer than 300 characters, the class is a plain `hook-block`), `no-anchor` (Edit's text was not found), `not-read`, `bad-input`, `denied`, `other` |
| `r` | call | address of the result, or `null` when none was recorded |
| `out` | call | sha256 of the result text (its UTF-8 bytes; blocks joined as for `n`), first 12 hex characters; of the whole result as JSON when it holds anything but text (an image), with `(too large)` as for `in`; `null` when no result was recorded |

### The Bash verb

The verb is printed only when ltms can be certain it is the program bash runs. It is a whitelist, not a model of the shell: the program must be a **plain word** (ASCII letters, digits and `. _ / : , + % @ = ~ ^ -`, nothing else), and every word before it must be one ltms can pass over with certainty:

- blank lines and comment lines;
- `cd DIR`, with redirections such as `2>/dev/null`, followed by `&&`, `;` or a new line (the program is the next command's);
- `NAME=value` assignments whose value is made of plain words, `'...'`, `"..."` holding no `\`, `` ` ``, `"` or `$` other than `$NAME`, `${NAME}` and `$0`–`$9`, those expansions bare, and `*` and `?`;
- an opening `(`, `{` or `!`;
- the wrappers `nohup`, `command`, `exec`, `time` (with `-p`; where a command starts, or right after another `time`, since elsewhere `time` is a program of its own), `env` (with `-i` and `NAME=value`, where an unquoted `$NAME` withholds the verb: after `env` it is an argument, and bash splits it), `timeout` (with a duration) and `nice` (with `-n N` or `-N`). After `nohup`, `env`, `nice`, `timeout` or `exec`, which look the next word up as a file, `command` and `exec` are programs of their own; after `command` or `time` they are still the shell's builtins.

A path is cut to its last part. When nothing runs after the words passed over (a command of assignments only, or `cd DIR;` with nothing after it), the verb is `(empty)`; when an assignment's value is a command substitution made of such words, it is the program inside the first such substitution. A wrapper with nothing after it but its own options is the program. The shell's test brackets print as `[` and `[[`, and a shell keyword prints as itself. Anything else before the program (a here-document, another redirection, an option the wrapper list does not name, any other `$(...)` or `${...}`, a backslash, a redirection after a wrapper, more than 63 assignments, `cd` commands and wrappers before the program, more than 15 commands passed over), a program that is not a plain word, and a function definition make the verb `(withheld)`. The program then passes the label rule in [Privacy](#privacy), like every label, so a name holding `,` `%` `@` `=` `~` or `^` prints `(withheld)` too. What follows the program is never read, but for the command's end: a command that ends in `&&`, `||` or `|` (or `|&`), with nothing after it but blanks, new lines, line continuations and comment lines, is `(withheld)` however many commands come before it, since bash rejects it as a syntax error. That end is read as text: a comment on the operator's own line hides the operator (the program is printed), and an operator escaped or inside a comment at the very end counts (the verb is withheld). After the 15 commands that may be passed over, a 16th is passed over too when nothing but blank lines, comment lines and an opening `(`, `{` or `!` follows it, and the verb is then what a shorter command gets there: `(empty)`, or the first substitution's program.

| command | verb |
|---|---|
| `cd ~/proj && npm test` | `npm` |
| `CI=1 timeout 120 npm test` | `npm` |
| `REV="$(git rev-parse HEAD)"` | `git` |
| `X=$(git log -1 --format='%H') make demo` | `make` |
| `cd "$HOME/my project" 2>/dev/null && make demo` | `make` |
| `env \| grep x` | `env` |
| `for f in *.txt; do wc -l "$f"; done` | `for` |
| `sudo -u demo make install` | `sudo` |
| `X=1 time make demo` | `time` |
| `"$PY" scripts/run.py` | `(withheld)` |
| `$DIR/run.sh --fast` | `(withheld)` |
| `command -v node` | `(withheld)` |
| `nohup X=1 ./job.sh` | `(withheld)` (after a wrapper, `X=1` is the program's name) |
| `command exec make demo` | `make` |
| `nohup command make demo` | `command` |
| `time time make demo` | `make` |
| `nohup >/dev/null make demo` | `(withheld)` |
| `cd ~/proj && npm test &&` | `(withheld)` (bash rejects the dangling `&&`) |

On the transcripts it was tested on, about 1 Bash call in 100 prints `(withheld)`.

### `ltms stats <file.jsonl>...`

One JSON line of counts per file. For the same test transcript:

```
{"session":"demo.jso","turns":4,"prompts":3,"calls":12,"failures":5,"unanswered":0,"errorClasses":{"other":1,"no-anchor":1,"hook-block:demo-gate":1,"exit-1":2},"retries":2,"detours":2,"maxHops":3,"hopsOver2":1}
```

| field | meaning |
|---|---|
| `session` | the file's address prefix |
| `turns` | turns on the live path |
| `prompts` | turns opened by a prompt (channel `typed`, `sdk` or `input`); every other channel (task notifications, timers, delegations, another agent's word, `none`, `(withheld)`) is not counted |
| `calls` | tool calls |
| `failures` | tool calls that failed |
| `unanswered` | tool calls whose result was never recorded; they count neither as failures nor as successes |
| `errorClasses` | failures by error class |
| `retries` | calls made right after a failed call in the same turn, with the same tool (any input: in the example, the `npm test` after the blocked `rm` counts), and issued after its result (a call sent in the same response as the failed one is not its retry) |
| `detours` | the same, with a different tool |
| `maxHops` | the longest chain of failures with one verb, each issued after the previous one's result, that a later success with the same verb closed in the same turn, counting the success (above: two failed `npm` runs, then a passing one, is 3 hops). A failure with another verb ends a chain and starts a new one, even when it was sent in the same response; a placeholder such as `(withheld)` counts as one verb |
| `hopsOver2` | how many such chains were longer than 2 hops |

`ltms --help` lists every field; `ltms --version` prints the version.

### `ltms search <query> <path>...`

The turns that hold every word of a query, as addresses: no line holds the text that matched. The query comes first, as one quoted argument; the paths follow, transcripts or directories (every `.jsonl` file under a directory, at any depth, subagents' transcripts included). For the same test transcript:

```sh
ltms search 'npm test' test/fixtures/demo.jsonl
```

```
{"k":"coverage","query":["npm","test"],"mode":"words","kinds":["input","summary","reply","thinking","call","result","system"],"kindsOff":["meta","attachment"],"files":{"given":1,"found":1,"read":1,"failed":0,"notConversation":0,"symlinks":0},"turns":4,"records":34,"notSearched":{"offPath":0,"toolUseResult":11,"wireInputs":0,"redactedThinking":0,"sidecars":2,"images":0,"spilled":0,"replays":0,"beforeFirstTurn":0,"unreadableLines":0,"kindsOff":1},"hits":{"files":1,"turns":1,"records":6,"byKind":{"input":0,"summary":0,"reply":0,"thinking":0,"call":1,"result":1,"system":0}},"shown":{"skipped":0,"turns":1,"order":"newest"},"left":0,"next":null,"segmenter":"icu","ms":21}
{"k":"file","f":1,"p":"demo.jso","path":"test/fixtures/demo.jsonl","last":"2026-01-05T09:03:05.000Z"}
{"k":"hit","f":1,"ta":"demo.jso:T003","ch":"typed","at":[{"a":"demo.jso:L24","kind":"call","field":["message","content",0,"input","command"],"at":0,"w":[0,1]},{"a":"demo.jso:L25","kind":"result","field":["message","content",0,"content"],"at":17,"w":[1]},{"a":"demo.jso:L26","kind":"call","field":["message","content",0,"input","command"],"at":17,"w":[0,1]},{"a":"demo.jso:L27","kind":"result","field":["message","content",0,"content"],"at":17,"w":[1]},{"a":"demo.jso:L30","kind":"call","field":["message","content",0,"input","command"],"at":25,"w":[0,1]},{"a":"demo.jso:L31","kind":"result","field":["message","content",0,"content"],"at":5,"w":[1]}]}
```

and on stderr:

```
ltms search: 1 matching turn in 1 of 1 file (1 read, 0 failed); 1 shown.
```

Both words are in turn 3, the turn shown above: in the three `npm test` commands (`call`, both words: `w` is `[0,1]`) and in what they printed (`result`, which holds `test` only: `w` is `[1]`). The first line is always the coverage: what was searched, what was not, and how many turns matched. Then, newest session first (by the latest timestamp in each file), a line for each file with a hit, followed by its matching turns in their order, one line per turn: at most `--max` turns in all, after the first `--skip`. The coverage's `left` counts the matching turns after the ones printed, and `next` is the command that prints the next ones (the same search with `--skip` past those printed, and the same `--max`). stderr holds the notices about the query, the warnings, and one closing line with the totals; when no turn matched, it names the ways to find more (fewer words, `--kind all`, `--substring`) with the command.

To search one project's sessions, give its folder: `~/.claude/projects/` and the project's directory written as [Install](#install) says, as in `ltms search 'compaction summary' ~/.claude/projects/-home-me-my-app`. Given no path, `ltms search` prints that command for the current directory (or says that the current directory no longer exists). `ltms search --help` prints search's part of the help, with every field.

| option | meaning |
|---|---|
| `--kind <list>` | the kinds of text searched, separated by commas (or `--kind=<list>`), `all` for every kind; given twice, the kinds add up. Without it: every kind but `meta` and `attachment` |
| `--substring` | find each term inside longer words too, after the same folding: `cat` also finds `concatenate` |
| `--max <n>` | the matching turns printed: 20 unless set, every one with `0`; a whole number from 0 to 9007199254740991; given twice, the last counts |
| `--skip <n>` | the matching turns passed over before printing: 0 unless set; a whole number from 0 to 9007199254740991. The coverage's `next` gives it, so the next command prints the turns after those printed |
| `--count` | print the coverage line only |
| `--oldest` | oldest sessions first |
| `--cache` | experimental: keep a sieve of each file read under a directory given (in `$XDG_CACHE_HOME/ltms/sieves`, else `~/.cache/ltms/sieves`), and answer a later search from the sieves where they rule a file out, without opening it; the output is the same, the time and one closing sentence aside. `LTMS_CACHE=1` does the same for every search. On Windows no sieve is kept. A sieve keeps no text as written, but tells whether a word is in its file: keep the cache as private as the transcripts. See `ltms search --help` |
| `--no-cache` | no sieve, whatever `LTMS_CACHE` says |

Under a directory, the files with nothing to search (empty, a workflow journal, no conversation records, no turn), the symbolic links met, the entries named `.jsonl` that are not regular files (a pipe, a socket), the directories met again (see [Limits of search](#limits-of-search)) and the files with warnings of their own are counted in one warning line, not reported one by one, each once however many of the paths given reach it (a folder given twice, or with its parent); it names up to four of the files with warnings of their own, each with its kinds of warning, and ends with the command that shows them. A file named on the command line keeps skeleton's warnings, worded for search. Options may come before or after the query; `--` ends them, for a query or a path that starts with `-`, and every command a message gives puts it there when one does. A path that does not exist and looks like a word is refused with the reason: the query comes first, as one argument. So is a query that names an existing path (one with a `/`, or ending in `.jsonl`) when no path argument names one, as when the query was left out; when a path argument does, the query is searched, with a notice that it is also a path. Exit status: 0 when every file was read (with hits or none), 1 when a file or a directory could not be read or was too large, 2 on a usage error.

#### Reading a hit

A hit names each record of the turn that holds a word of the query: its address `a`, the kind of its text, the key path of the first field of that kind holding a word (`field`), and the offset of the first match in that field's string (`at`). Hit records can be large (in the sample measured for the design, half of them were over 8 KB and a tenth over 74 KB). Rather than the whole line, print a window of 600 characters around the match, from the file's path, the line number in `a`, `field` and `at`:

```sh
node -e 'const [p,l,f,a]=process.argv.slice(1),F=JSON.parse(f),K=v=>v!==null&&typeof v=="object"?Object.keys(v):[],s=(v,i)=>i<F.length?F[i]=="(withheld)"?K(v).some(x=>s(v[x],i+1)):s(v?.[F[i]],i+1):typeof v=="string"&&v.length>a;let v=JSON.parse(fs.readFileSync(p,"utf8").split("\n")[l-1]),w;for(const [i,k] of F.entries()){if(k=="(withheld)"){w=K(v).filter(x=>s(v[x],i+1));break}v=v?.[k]}console.log(w?"keys here: "+JSON.stringify(w):typeof v!="string"?"not a string here":a>=v.length?"at is past the end of this field":v.slice(Math.max(0,a-300),+a+300))' test/fixtures/demo.jsonl 25 '["message","content",0,"content"]' 17
```

```
Exit code 1
FAIL test/add.test.js
  expected 4, received 5
```

The match itself can be invisible to `grep` on the raw line: it can differ in case or in accents, or be written there as a JSON escape. Where `field` holds `(withheld)` (a key below a tool's parameter or a system or attachment record's own keys, or one that fails the label rule), the command prints instead the keys at that place whose value leads, along the rest of `field`, to a string longer than `at` (`keys here: [...]`): put one in its place, and run it again. Where `field` leads to no string, it prints `not a string here`, and where the string is no longer than `at`, `at is past the end of this field`.

#### The kinds of text

| kind | text | searched without `--kind` |
|---|---|---|
| `input` | the record that opens a turn, on any channel (typed, sdk, a task, a loop, the parent agent, a peer), and a prompt typed while the model worked (a queued prompt) | yes |
| `summary` | a compaction summary | yes |
| `reply` | the assistant's text (an API error's text is `system`) | yes |
| `thinking` | thinking text (most thinking blocks hold only a signature) | yes |
| `call` | the string values of a tool's input, at any depth (its keys are not searched) | yes |
| `result` | the text of a tool's result | yes |
| `system` | every string value of a system record but its envelope (session id, directory, branch, version, time), its `subtype` and its `level` (names from a fixed list): hook summaries, API errors | yes |
| `meta` | other user text: the notes the harness writes in the user's place, command output, caveats | no |
| `attachment` | the string values of an attachment record's `attachment` object | no |

`meta` and `attachment` hold the harness's own text: the system prompt, skill listings, reminders. On the demo corpus of the design, 570 words of five letters or more occur in that text in 28 or more of its 31 sessions, and in the prompts, replies, calls and results of at most 3 sessions: searched by default, they would make a query for any of them match nearly every session (`deferred`, for one, matches 135 turns with `--kind all`, and 1 without). Name them to search them (`--kind meta`, `--kind all`); the coverage's `kindsOff` lists what was left out.

#### What is searched, and what is not

- A turn's records are the ones `ltms skeleton` shows for it: its prompt, the live-path records up to the next prompt, and the call and result records of each of its tool calls, wherever they sit (a parallel call's result is often off the live path). Live-path records before the first prompt are the first turn's; in a file with no turn, they are counted (`beforeFirstTurn`).
- A string that holds JSON escapes (a backslash and `n`, `t`, `r`, `b`, `f`, `"`, `/`, a backslash, or `u` and four hex digits) is searched as written and decoded: a word is found in either form, a phrase within one.
- Not searched, and counted in `notSearched`: rewound branches, the harness's structured copy of a result (`toolUseResult`), the inputs as the model wrote them (`wireToolInputs`), redacted thinking, images, records outside the conversation, replayed copies of records, lines that are not JSON objects, and records whose only text is of the kinds left out. Of a result written to a file (`<persisted-output>`), only the preview the transcript holds is searched.

#### Words, and what is folded

The query and the text are read by one function. Text is split into runs of letters, marks, digits and format characters; a run holding Chinese, Japanese, Thai, Lao, Khmer or Myanmar letters is first cut into words by the dictionary of Node's `Intl.Segmenter`. Each piece is then folded: compatibility forms to plain letters (full-width letters, ligatures), lower case, final sigma to sigma, accents and other marks removed (Hebrew points and Arabic vowel marks too), format characters and the Arabic tatweel removed, a zero-width space read as a space. What is left is cut into runs of letters and digits, and between two adjacent letters of different scripts (a Hebrew prefix letter glued to a Latin word is a word of its own; `v2` is one word). A word of the query matches a word of a field; a phrase (`"..."`, also in curly quotes), or a word that reads as several (`node:sqlite`, `2.1.314`), matches when its words stand adjacent and in order within one field. `--substring` reads each field folded the same way, without the dictionary and the script cut, every run of anything but letters and digits as one space, and finds each term inside it. On 120 known queries over 18 strings (English, Greek, Hebrew, Arabic, Chinese, Japanese, Thai and Korean text, code, and emoji; the tests run them), words mode does not find 27 and `--substring` 9; 3 of each are emoji, which read as nothing.

Nothing else is folded: no stems, no prefixes. In Hebrew, Arabic and Korean a word with letters attached is another word, and in a spaceless script a word the dictionary cuts otherwise is not found, so a query holding such letters draws a notice on stderr, with the `--substring` command:

```
ltms search: notice: 'בית' is in the Hebrew script, whose words take letters attached before or after them, and words mode finds whole words only: for example, בית does not find והבית. To find it inside longer words too: ltms search --substring 'בית' test/fixtures/demo.jsonl
```

With `gapScripts`, the coverage counts that script's letters in the text searched: the size of what the notice is about. If this Node's `Intl.Segmenter` cannot cut Thai and Chinese into words (it is tested at the start), the coverage says `"segmenter":"no-dictionary"`, a run of such text is read as one word, and a notice says so. A Node without `Intl` cannot run the search at all, and says so (exit 2); index, skeleton, stats, pin and skill do not need it.

#### The output's fields

The coverage line:

| field | meaning |
|---|---|
| `k` | always `"coverage"` |
| `query` | the terms searched for, as typed; a hit's `w` holds indices into this list. A term that reads as nothing (no letter or digit) is left out, with a notice |
| `mode` | either `"words"`, or `"substring"` with `--substring`: each term is then also found inside longer words (`cat` finds `concatenate`), and a notice on stderr says so |
| `kinds` | the kinds of text searched |
| `kindsOff` | the kinds left out |
| `files` | the files, by the counts below |
| `turns` | the turns in the files read, as skeleton numbers them |
| `records` | the records of those turns that were searched |
| `notSearched` | what was not searched, by the counts below |
| `hits` | what matched, by the counts below |
| `shown` | the matching turns passed over (`skipped`) and printed (`turns`), and their order (`order`: `"newest"` or `"oldest"`) |
| `left` | the matching turns after the ones printed |
| `next` | the command that prints the next ones (the same search with `--skip` past those printed, and the same `--max`), or `null` when none is left |
| `segmenter` | either `"icu"` (the dictionary cuts spaceless scripts into words), or `"no-dictionary"` |
| `gapScripts` | only for a query holding Hebrew, Arabic, Hangul, Han, Hiragana, Katakana, Thai, Lao, Khmer or Myanmar letters: that script's letters in the text searched |
| `ms` | the time the search took, in milliseconds |

In `files`:

| field | meaning |
|---|---|
| `given` | path arguments |
| `found` | the files named (whatever their name), the `.jsonl` files under the directories named, each file once by its real path; each path that does not exist; and each directory that could not be read |
| `read` | found minus failed: the files read, `notConversation` included |
| `failed` | what could not be read, each one reported on stderr: a path that does not exist, a directory that cannot be listed, a file too large (below), a file or a directory whose name is not valid UTF-8, a file that cannot be read or that stopped with an internal error |
| `notConversation` | files read that hold no turn: empty, a workflow journal, no conversation records, or no turn on the live path |
| `symlinks` | symbolic links met under the directories named, not followed (a link named on the command line is followed) |

In `notSearched`, records unless named:

| field | meaning |
|---|---|
| `offPath` | records on no turn: rewound branches |
| `toolUseResult` | turn records that carry the harness's structured copy of a result; the result's own text is searched |
| `wireInputs` | turn records that carry `wireToolInputs`, the inputs as the model wrote them; the inputs as run are searched |
| `redactedThinking` | redacted thinking blocks (blocks) |
| `sidecars` | records outside the conversation: last-prompt, queue-operation and the like |
| `images` | images in turn records (blocks) |
| `spilled` | turn records with a result written to a file: only its preview is searched |
| `replays` | later copies of a record already written |
| `beforeFirstTurn` | the live-path records of a file with no turn |
| `unreadableLines` | lines that are not a JSON object (lines) |
| `kindsOff` | turn records whose only text is of the kinds left out |

records + offPath + replays + beforeFirstTurn + sidecars + kindsOff = the records in the files read (the lines that are JSON objects), in every file. toolUseResult, wireInputs, redactedThinking, images and spilled are counted over the turns' records, searched or not, so they overlap the others.

In `hits`:

| field | meaning |
|---|---|
| `files` | files with a matching turn |
| `turns` | matching turns: the turns that hold every term |
| `records` | records with an entry in those turns |
| `byKind` | for each kind searched, the matching turns with an entry of that kind |

In `shown`:

| field | meaning |
|---|---|
| `skipped` | the matching turns passed over before those printed: `--skip`, or every matching turn when `--skip` is larger |
| `turns` | the matching turns printed: at most `--max` |
| `order` | either `"newest"`, or `"oldest"` with `--oldest` |

A file line, before its turns:

| field | meaning |
|---|---|
| `k` | always `"file"` |
| `f` | the file's number: 1, 2, ... in the order printed |
| `p` | its address prefix, as skeleton's |
| `path` | its path, as named or as found under a directory named |
| `last` | the latest timestamp among its records, which orders the files; `null` when there is none, and `(withheld)` when it is not an ISO 8601 time |

A hit line, one per matching turn:

| field | meaning |
|---|---|
| `k` | always `"hit"` |
| `f` | the number of its file's line |
| `ta` | the turn, as skeleton numbers it |
| `ch` | the channel of the turn's prompt, as skeleton's `ch` |
| `at` | one entry for each record and kind of text holding a term, in line order, below |

An entry of a hit's `at`:

| field | meaning |
|---|---|
| `a` | the record's address |
| `kind` | the kind of text |
| `field` | the key path of the first field of that kind that holds a term: key names and array indices. Keys are named down to a tool's parameter (the first level of its `input`) and a system or attachment record's own keys, each passing the label rule or printed `(withheld)`; a key below them is data a tool or the model wrote, and is `(withheld)` |
| `at` | the UTF-16 offset of the first match in that field's string, as `JSON.parse` reads it (a match in a decoded escape is given at the escape) |
| `w` | the terms found in that record's text of that kind, in any of its fields, as indices into `query` |

#### Limits of search

- Speed, measured on one machine (8 cores, Node 26), Node's start included, in two runs an hour and a half apart: 0.40 to 0.46 s for the 35 transcripts of the demo corpus (18.9 MB), 2.8 to 3.2 s for ten copies of it (189 MB), 0.9 to 1.0 s for one session of 43 MB: 40 to 65 MB a second. At that rate 6 GB of transcripts would take 1.5 to 2.5 minutes (arithmetic, not measured), around the default timeout of Claude Code's Bash tool (2 minutes): search the project's own folder rather than all of `~/.claude/projects/`, or give the command a longer timeout.
- Memory: the files are read one at a time, each one whole, and only the hits (addresses) are kept to the end. Measured on one session of 43 MB: 270 MB at its peak, 5.2 times the file's size over Node's own 50 MB (skeleton: 4.9 times).
- A file larger than a tenth of Node's heap limit is not read, because running out of memory cannot be caught and would end the search with every hit lost. With Node's default heap of about 2 GB the limit is about 210 MB; Node sizes its heap by the machine's memory or a container's. The file is reported and counted as failed, and the warning gives the command with more memory (`NODE_OPTIONS=--max-old-space-size=<MB> ltms ...`; on Windows, `node --max-old-space-size=<MB>` and the path of ltms's `cli.js`), which raises the limit. Measured: a real session at the limit is read when Node's old space is 32 MB or more; at 16 MB it ran out of memory.
- A copy of the transcripts under the path searched doubles the hits: each session is found twice, once in each place.
- Symbolic links met under a directory are counted, not followed: a transcript reached only through a link is not searched unless the link is named on the command line.
- Under a directory given, each directory is read once, known by its device and inode: one met again (a bind mount of a directory inside itself shows the same device and inode, and would have its files read twice) is not read again, and the warning line counts it. Tested with a stubbed `stat` on Linux, macOS and Windows, and on Linux with a real bind mount in a user namespace (`unshare -rm`).
- A file or a directory whose name is not valid UTF-8 cannot be read by `ltms`, which takes paths as text: it is reported with the name's bytes written as `\xHH`, and counted as failed. Directories are listed with their names as bytes, so such a name is never opened by its decoded text: a valid name beside it that decodes the same (U+FFFD where it has a byte that is not UTF-8) is read as any other.

### `ltms shapes <path>...`

A report of what transcripts are made of, never what they say: their kinds of record, key paths, JSON types, classes of strings and numbers, how many of each, and the versions of the program that wrote them. It is made to be sent, to the maintainers of ltms or of anything else that reads the format, since it holds none of the transcripts' content: the report is checked against its closed language whole, every line and the place of each, before any of it is written, and none of a report that fails is written, so a defect in the reading can make a count wrong but cannot put a word of a transcript in the report.

```sh
ltms shapes ~/.claude/projects/-home-me-my-app > shapes.txt
ltms shapes --check shapes.txt
```

Save the report outside the folder you read, under a name that does not end in `.jsonl`. A path is a transcript, or a directory: every `.jsonl` file under it, at any depth, as `search` finds them (symbolic links met there counted, not followed; an entry named `.jsonl` that is not a regular file, such as a pipe or a socket, counted, not read; a file or a directory whose name is not valid UTF-8 reported with the name's bytes written as `\xHH`, and counted as failed, never opened by a decoded name; a directory met twice, by its device and inode, read once, and one met again under a path given, as a bind mount of a directory inside itself makes, counted in a warning, as `search` counts it; each file once). A file whose first line is a report's (`k` `shapes`) or an `--unlisted` list's (`k` `unlisted-review`) is ltms shapes' own output, not a transcript: it is not read, and a warning names it. Each line is read alone, and parsed as JSON. The report does not depend on the order of the files, or of the keys in a record: the same files give the same bytes.

**What a report holds.** Every string in it is one of these:

- the format's own field names, and its words `(unlisted)`, `(rare)`, `(none)`, `(withheld)`, `(not a string)` and `(all)`;
- a count, as a power-of-two bucket: `0`, `1`, `2-3`, `4-7`, `8-15` and so on; the number of distinct names merged at a path, and an array's length, stop at `64+`;
- a JSON type: `array`, `boolean`, `null`, `number`, `object`, `string`;
- a class of strings, the first of these a string fits: `empty`, `uuid`, `iso8601-utc`, `iso8601-offset`, `iso8601-local`, `date`, `version` (by the version rule, below), `digits`, `hex` (8 or more hex digits), `label` (by the label rule in [Privacy](#privacy)), `text`; a class of numbers: `int`, `float`, `epoch-s`, `epoch-ms` (whole seconds or milliseconds between 2000 and 2100); and `true` and `false`;
- a key path or a value from the vocabulary, named in the first line with the sha256 of its file: the one that ships with ltms, `vocab/claude-code.docs.json`, or the one you give with `--vocabulary`; or one you named with `--allow`, listed in the first line;
- a version, by the version rule: three parts joined by `.`, of 1 to 4, 1 to 4 and 1 to 6 digits, none of more than one digit starting with `0` (`2.1.300`; not `01.2.3`, `31337.1.1` or `2.1.300-beta`), read only where the vocabulary says a version is (`.version`), and printed as written.

A key the vocabulary does not hold prints as `*`, and nothing below it is read: the keys of an object used as a map (file paths, ids, a tool's parameters) merge into one `.*` line, which says only how many names merged there. Where the vocabulary lists values (`.type`, `.subtype`, a content block's `type`, and a few more), a value it does not list prints as `(unlisted)`; anywhere else a value prints only as its type and class. A path seen in fewer files than the floor (3, or `--floor`) is not printed, and its kind's `rare` line counts it; a count over fewer files than the floor is added into `(rare)`. So a report holds no file's name or path, no length of a string and no exact count, and no time and no number from a record but one: a value at a version path that follows the version rule prints as written, and it can be a date, when a program writes its version as one (`2026.11.15`). Versions, like kinds, are not floored. The vocabulary that ships was built from ltms's own public docs and parser (80 paths, 38 values); the code that reads knows nothing of Claude Code: everything that names its records is in that file.

| option | meaning |
|---|---|
| `--supplier <name>` | the vocabulary that ships with ltms for that program: `claude-code`, the default and the only one so far |
| `--vocabulary <file>` | a vocabulary file instead, in the format [The vocabulary file](#the-vocabulary-file) gives (`ltms-shapes-vocabulary/0`): its name and sha256 go in the first line |
| `--floor <n>` | the files a path must be seen in to be printed: 3 unless set; a whole number from 2 to 9007199254740991 |
| `--allow <path>` | print this key path, written like `.message.newField` or `.list[].name`, and every path above it; repeatable. Each step is a name by the rule in [The vocabulary file](#the-vocabulary-file): an optional `$` or `@`, then an ASCII letter or `_`, then ASCII letters, digits and `_ : + -`, at most 64 after the `$` or `@` |
| `--allow <path>=<value>` | print this value at this path (a value by the label rule); repeatable. At the kind path or a sub-kind's path (`.type`, `.subtype`, `.attachment.type`), the value may not hold `:`, which joins a kind and its sub-kind in a report (`system:turn_duration`): such a value is a usage error |
| `--max-line <bytes>` | the longest line read: 64 MiB unless set; from 1024 to the longest string this Node can hold (536,870,888 on Node 26). A longer line is counted (`tooLong`) as its bytes pass, never held or read |
| `--check <report>` | is this report in its language: every token of it, and every line in its place, written as ltms writes a report? stderr names each line that is not, by its number and its field or its place, in plain words; what ltms never writes and an editor or a shell can add (a byte-order mark, CR LF line ends, blank lines at the end, UTF-16) is named, with how to remove it; exit 0 or 1. Give it the vocabulary the report was made with |
| `--unlisted` | **not a report**: the names and values the vocabulary does not hold, as the transcripts write them, with exact counts and the `--allow` that would print each, for your own review. Every line says `"send":false`, and `--check` refuses it |

The lines come in this order, each one JSON object whose `k` says what it is:

| `k` | what it says |
|---|---|
| `shapes` | the first line: what the report was made with, and what it read. `format` is `"ltms-shapes/0"`; `vocabulary`, a list of one: the vocabulary's `name`, `sha256` (the first 12 hex digits of its file's), and how many `paths` and `values` it lists; `floor`; `allowed`, the `--allow` arguments, sorted; `files`: `read` and `failed`; `lines`: `records`, then the lines that are not records, `blank` (empty, or white space only), `notJson`, `notObject` (JSON, but not an object) and `tooLong` (longer than `--max-line`) |
| `version` | one line per version in force: `v`, a version by the version rule, or `(none)` for the records before their file's first version, or `(withheld)` for a value at a version path that does not follow the rule; `records`; `files`. Versions come in numeric order |
| `kind` | one line per kind of record: `kind`, the value at the vocabulary's kind path, `.type`, joined with its sub-kind where the vocabulary names one (`system` records take `.subtype`, `attachment` records `.attachment.type`), as in `system:turn_duration`; at the kind path and at a sub-kind's path alike, `(unlisted)` for a string the vocabulary lacks, `(none)` when the record has none there (the key is missing, or what would hold it is not an object), and `(not a string)` for another type, `null` among them: `(unlisted)`, `(none)` and `(not a string)` at the kind path, `system:(unlisted)`, `system:(none)` and `system:(not a string)` at the sub-kind's (a kind whose sub-kind the vocabulary names never prints alone); and `(all)` for every record when a vocabulary names no kind path. The vocabulary that ships lists one attachment type, `queued_command`: an attachment record of that type prints as `attachment:queued_command`, and one of any other type as `attachment:(unlisted)` (`--unlisted` names the types, below); `records`; `files`; `versions`, its records per version |
| `path` | one line per kind and path seen in floor files or more: `kind`; `path`, vocabulary steps, then a `.*` step (the keys the vocabulary lacks, merged) or a `[]` step (the elements of an array whose elements it does not name); `n`, the occurrences; `files`; `first` and `last`, the lowest and highest version in force where it occurs; `types`, `strings`, `numbers` and `booleans`, the occurrences of each type and class; `lengths`, of the arrays: `0`, `1`, `2-3`, ... `32-63`, `64+`; `values`, only at a value path; `names`, only on a `.*` line: the distinct names merged there, up to `64+` |
| `rare` | one line per kind with path lines under the floor: `kind`; `paths`, how many; `n`, their occurrences. Which paths they were is not said |
| `end` | the last line: `lines`, the lines of the report, this one included, so a cut report shows |

Each kind's lines come in ltms's order, none twice: the versions in numeric order, then `(none)` and `(withheld)`; the kind lines and the rare lines by kind; the path lines by kind, then path. Each line is written as ltms writes it: its fields in the order above; each map's keys in ltms's order: the keys that are array indices (a whole number from 0 to 4294967294 written without leading zeros) first, in numeric order, then the others by their text (an array's lengths by their buckets), `(rare)` last, so the values `10`, `9`, `007` and `abc` come as `9`, `10`, `007`, `abc`; each key once; no space.

An example, on the canary fixtures of the tests (synthetic transcripts in which a planted token stands in every channel a leak could use, written by [`test/make-shapes-fixtures.mjs`](https://github.com/long-term-memory-structure/long-term-memory-structure/blob/v0.3.2/test/make-shapes-fixtures.mjs): `node test/make-shapes-fixtures.mjs test/shapes-fixtures`), run from the repository's root (the package does not ship `test/`):

```sh
ltms shapes test/shapes-fixtures/cc-a.jsonl test/shapes-fixtures/cc-b.jsonl test/shapes-fixtures/cc-c.jsonl test/shapes-fixtures/cc-map.jsonl
```

It prints 113 lines; among them:

```
{"k":"shapes","format":"ltms-shapes/0","vocabulary":[{"name":"claude-code-docs","sha256":"636dd37ef637","paths":80,"values":38}],"floor":3,"allowed":[],"files":{"read":"4-7","failed":"0"},"lines":{"records":"32-63","blank":"2-3","notJson":"2-3","notObject":"1","tooLong":"0"}}
{"k":"version","v":"2.1.300","records":"16-31","files":"1"}
{"k":"version","v":"(none)","records":"4-7","files":"4-7"}
{"k":"version","v":"(withheld)","records":"4-7","files":"1"}
{"k":"kind","kind":"(unlisted)","records":"4-7","files":"2-3","versions":{"2.1.299":"1","2.1.300":"2-3","2.1.301":"1"}}
{"k":"kind","kind":"system:turn_duration","records":"2-3","files":"2-3","versions":{"2.1.299":"1","2.1.300":"1","2.1.301":"1"}}
{"k":"path","kind":"(unlisted)","path":".type","n":"4-7","files":"2-3","first":"2.1.299","last":"2.1.301","types":{"string":"4-7"},"strings":{"label":"4-7"},"values":{"(unlisted)":"4-7"}}
{"k":"path","kind":"assistant","path":".message.content[].input.*","n":"8-15","files":"2-3","first":"2.1.299","last":"2.1.301","types":{"string":"8-15"},"strings":{"label":"8-15"},"names":"2-3"}
{"k":"path","kind":"user","path":".toolUseResult.*","n":"8-15","files":"2-3","first":"2.1.299","last":"2.1.301","types":{"boolean":"2-3","number":"2-3","string":"4-7"},"strings":{"label":"4-7"},"numbers":{"int":"2-3"},"booleans":{"true":"2-3"},"names":"4-7"}
{"k":"path","kind":"file-history-snapshot","path":".*","n":"8-15","files":"4-7","types":{"boolean":"4-7","object":"4-7","string":"4-7"},"strings":{"uuid":"4-7"},"booleans":{"false":"2-3","(rare)":"1"},"names":"2-3"}
{"k":"rare","kind":"user","paths":"2-3","n":"8-15"}
{"k":"end","lines":113}
```

The record type `zqcanarytype3`, written in three files, prints as `(unlisted)`, as a kind and as a value. The tool parameters `command`, `zqPrivateParam` and `CANARY_KEY_ZQ` merge into `.message.content[].input.*`, which says that 2 or 3 names merged there; the keys of `toolUseResult` (a file's path, a uuid, `stdout` and `zqPrivateParam`) into `.toolUseResult.*`, 4 to 7 names. The versions `9.9.9-zqcanary`, `zq-not-a-version` and `31337.1.1` print as `(withheld)`: a suffix, a word, and a first part of five digits. Under the floor, the one `true` of `isSnapshotUpdate`, in one file, is added into `(rare)`. No token planted in the fixtures is in the report: [`test/shapes.test.mjs`](https://github.com/long-term-memory-structure/long-term-memory-structure/blob/v0.3.2/test/shapes.test.mjs) checks it, with an independent validator of the language and a second implementation that recomputes every field.

**What a report still says.** Which features of the program were used, and how much: kinds and versions are not floored, so a kind seen once shows (a `system:compact_boundary` in one session, say). When, roughly: the versions in force are dated by their releases. How much: files and records, in buckets. Coarse classes of values: a `cwd` is `text`, since a path holds `/`. How many distinct names the vocabulary lacks at a path, up to `64+`. And whatever you allowed, in the first line. It never holds a word, a value, a name, a path, a number or a length taken from what passed through a session; the one value it takes from a record is the version, by the version rule. A report holds no time: the same files give the same bytes on any day. As the transcripts grow, or a file is removed, a later report differs where a count crosses a power of two; where a kind, a version, a path, or a type, class, length or value at a path, appears, disappears or crosses the floor; where a path's `first` or `last` version moves; and in `end`, which counts the lines exactly. Two reports a day apart thus say roughly what was used between them.

**Before you send one.** Read its first line's `allowed` list: the only words in the report you chose, but those of a vocabulary you gave with `--vocabulary`, which you chose too: read that file as well. Then run `ltms shapes --check` on it (with the `--vocabulary` it was made with, if any): it says whether every other token is a bucket, a type or a class, a version, or a word of the vocabulary the first line names, which is public when it is the one that ships in the package; and whether the report is laid out as ltms lays one out: one first line, the lines in the format's order and each once, each written as ltms writes it, a path line in at least the floor's files, with a `first` version if and only if a `last`, the first not later than the last, and its `n` in no lower bucket than its `files` (each file a path occurs in holds it once at least), and the end line last, counting the lines. It proves the tokens and the structure, not that ltms wrote the file, nor that its counts are true: no check made without the transcripts can (of the counts it holds only what their buckets decide, `n` against `files`). Whoever receives it can run the same check, and [`test/shapes-validate.mjs`](https://github.com/long-term-memory-structure/long-term-memory-structure/blob/v0.3.2/test/shapes-validate.mjs), in the repository (the package does not ship it), is a second check of the same rules that shares no code with ltms (`node test/shapes-validate.mjs <report> <the vocabulary file>`, the vocabulary file being `vocab/claude-code.docs.json` for a report made with the one that ships: it compares the first line's vocabulary with that file).

**Where to send it.** Open an issue at <https://github.com/long-term-memory-structure/long-term-memory-structure/issues>, the issues of ltms's repository, attach the report file, and write which program and version wrote the transcripts (Claude Code 2.1.300, say). An issue there is public: anyone can read the report you attach, so send only a report you have read and checked as above. `ltms shapes` names the place at the end of each run, and in `--help`.

**To print a new name.** On your own machine, `ltms shapes --unlisted <path>...` lists the names and values the vocabulary lacks, as the transcripts write them, each with the `--allow` that would print it (`null` when none can: a name that is not a field name, a value that is not a label or holds `:` at the kind path or a sub-kind's path). Its lines are `unlisted-review` (the first, with a `note`), `unlisted` (a name: `at`, the `.*` path it merged into; `name`; `n`; `files`; `allow`), `unlisted-more` (the occurrences past the first 2048 names or values at a path, which are counted but not listed: `at`, that path; `n`) and `unlisted-value` (a value: `at`, the value path; `value`; `n`; `files`; `allow`). On every one, `send` is `false`, and `--check` refuses the list: it is for your review, not to be sent. The values listed are those met at a path that lists values, and at the kind path and each sub-kind's path, whether or not the vocabulary lists values there: so an attachment record's type is an `unlisted-value` line at `.attachment.type`, and `--allow .attachment.type=<its type>` prints it, as the kind `attachment:<its type>` and as a value at that path. Its closing line on stderr gives the names and the values it lists, apart, each with the number of paths they are at, and the occurrences past the first 2048 at a path, for names and for values, which it counts on the `unlisted-more` lines and does not list: it keeps no name or value past them, so it cannot say how many names or values those occurrences are. A name you judge to be the program's own, a field it added, can then be printed with `--allow`, and the report lists it in its first line.

Exit status: 0 when every file was read and every line was written to stdout; 1 when a file could not be read (the report of the others is printed, and its `files.failed` counts them), when the report failed its language at the write (a bug in ltms: none of it is written, and stderr says which line failed and why), or when the write to stdout failed: a reader that stopped before the end (`| head`, EPIPE) or a full disk (ENOSPC), for a report or an `--unlisted` list alike; stderr then says the output was cut and how many of its lines were written, and gives no closing line, and a cut report fails `--check`; `--check`: 0 when the report is in its language, every token and every line in its place, 1 when not, or when the report cannot be read; 2 on a usage error. stderr holds the paths that could not be read, as given, the counts of what was met there and not read (symbolic links, entries named `.jsonl` that are not regular files, directories met again, ltms shapes' own output), and, once every line is written, a closing line with the exact totals and the time. A reader can still drop what a write gave it: `head -1` on a report that a pipe holds whole takes its first line, and the write had worked, so ltms exits 0. Whether a saved report is whole is told by its end line and `--check`, not by the exit status.

**Limits.**
- One supplier per report: a file of another program read under Claude Code's vocabulary merges its kinds with Claude Code's where they share a name.
- The vocabulary goes stale: a record type or a field that Claude Code adds after it was built prints as `(unlisted)` or `*` until the vocabulary names it, or you `--allow` it. It was built from ltms 0.2.2's docs and parser, and names Claude Code's records as that release knew them.
- Under a directory, a pin directory and set-aside copies are read like any `.jsonl` file: they hold copies, so give the paths that hold each transcript once.
- A report saved inside the folder it reads, as a `.jsonl`, is skipped by the next run, with a warning; but the shell makes the file before ltms reads the folder, so `ltms shapes . > shapes.jsonl`, run inside the folder, reads the empty `shapes.jsonl` as a transcript (one file more in `files.read`, no record): save the report outside the folder, under another name.
- Memory: one read buffer of 1 MiB, at most `--max-line` bytes of one line and what it parses to, and the counts, which grow with the kinds and paths the vocabulary names, not with the files, and also with the distinct versions met, which are not capped: each path line keeps the versions it occurs under (to print the first and the last), so memory and time grow with the distinct versions times the path lines; and the report, held whole until it is written, grows with the distinct versions times the kinds (a version line each, and a key in each kind line's `versions`). Measured on one machine (Node 26): one project's 1,088 transcripts (2.6 GB, 552,545 records, its sessions' subagents and workflows among them) in 26.6 s, at a peak of 188 MiB resident; the report, 276 lines and 57,673 bytes. And 20,000 synthetic records of two kinds in 4 files, each record of a version of its own: with 4 path lines, a peak of 93 MiB and a report of 20,008 lines (1.46 MB), where one version for all gives 67 MiB and 9 lines; with 90 path lines, 191 MiB and 4.2 s, where one version gives 67 MiB and 1.0 s, and a report hardly larger than with 4 (20,094 lines, 1.48 MB).

#### The vocabulary file

A vocabulary is one JSON object, which `--vocabulary <file>` reads; `vocab/claude-code.docs.json` is the one that ships. Its fields, and no others:

| field | what it holds |
|---|---|
| `format` | the format's name, `"ltms-shapes-vocabulary/0"` |
| `name` | its name, a value (below); a report's first line gives it, with the first 12 hex digits of the file's sha256 and how many `paths` and `values` it lists |
| `source` | optional: where its names come from, in words; a report never prints it |
| `paths` | the key paths a report may print, a list of paths; a key at any other path prints as `*` |
| `values` | optional: the values a report may print, an object whose keys are paths and whose values are lists of values; at a path with no list, a value prints only as its type and class, and at a path with one, a value it lacks prints as `(unlisted)` |
| `kinds` | optional: `{"path": <a plain path>, "sub": {<a kind>: <a plain path>, ...}}`, the path of a record's kind and, for a kind that has one, the path of its sub-kind (`sub` is optional); with no `kinds`, every record is of the kind `(all)`, and with no list in `values` at its path, every kind that is a string prints as `(unlisted)` |
| `versions` | optional: a list of plain paths, in order: a record's version is the value at the first of them it has; with none, every version is `(none)` |

- A name, which is a step of a path: an optional `$` or `@`, then an ASCII letter or `_`, then ASCII letters, digits and `_ : + -`, at most 64 characters after the `$` or `@`.
- A path: steps, each `.` and a name, or `[]`, the elements of an array, as in `.message.content[].type`. A plain path has no `[]` step.
- A value, and a kind in `sub`: 1 to 64 ASCII letters, digits and `. _ : + -` (the label rule in [Privacy](#privacy)).
- Every path that `kinds`, `versions` and `values` name must also be in `paths`; a kind in `kinds.sub` applies when `values` lists it at `kinds.path`, or `--allow` does (`--allow .type=<kind>`, the route `--unlisted` suggests): a kind that neither lists prints as `(unlisted)` before its sub-kind is read, and a warning on stderr names such an entry.

ltms refuses (a usage error, exit 2) a vocabulary with another field, at its top or in `kinds`, with a path, a name or a value that breaks these rules, or with a path in `kinds`, `versions` or `values` that `paths` does not list; its message names the entry by its field and index: `paths[3]`, `values[".type"][2]`, `kinds.sub["system"]`, `versions[0]`.

### `ltms records <file.jsonl>`

One transcript as records of the format `ltms-records/0`, version 0 of a record protocol (a draft): a header line, then one JSON line for each line of the file, the lines it does not understand included, so the count always balances: lines read = records written. To check it: the output's lines after the first are the file's `wc -l`, plus one when the header's `last_line_unterminated` is `true` (`wc -l` counts newlines); for a file still being written, count only the bytes the header names: `head -c <bytes> <file> | wc -l`. A record holds no text: it gives the address of its line's bytes (where the line starts, its length and its sha256), and the text is read there. In a clone of the repository (`git clone https://github.com/long-term-memory-structure/long-term-memory-structure`), from its root, on the synthetic test transcript [`test/fixtures/demo.jsonl`](https://github.com/long-term-memory-structure/long-term-memory-structure/blob/v0.3.2/test/fixtures/demo.jsonl):

```sh
ltms records test/fixtures/demo.jsonl > demo.records.jsonl
```

It writes 38 lines, the header and 37 records. The header (its `path` and `read_at` are yours), the records of the turn whose command a hook blocked (its prompt, the call, the call's result), and the last:

```
{"format":"ltms-records/0","kind":"header","source":{"id":"demo.jso","path":"/home/me/long-term-memory-structure/test/fixtures/demo.jsonl","bytes":25299,"lines":37,"last_line_unterminated":false,"read_at":"2026-11-15T20:49:44.243Z"},"supplier":{"name":"claude-code","versions":["2.0.0"]},"converter":{"name":"ltms","version":"0.3.2"},"content":"by-address"}
{"id":"demo.jso:L20","kind":"input","order":20,"parent":"demo.jso:L19","parent_by":"supplied","supplier":{"type":"user","id":"a0000000-0000-4000-8000-000000000020","parent":"a0000000-0000-4000-8000-000000000019","version":"2.0.0","session":"11111111-2222-4333-8444-555555555555"},"time":{"as_written":"2026-01-05T09:02:00.000Z","kind":"stamped","utc":"2026-01-05T09:02:00.000Z"},"src":{"kind":"line","line":20,"offset":12893,"bytes":491,"sha256":"1d1f1e5b86f860817bbe00906a1d31ae1bd30161bbeb5c147ad1b24b4796b125"}}
{"id":"demo.jso:L22","kind":"tool call","order":22,"parent":"demo.jso:L21","parent_by":"supplied","group":"req_demo_0008","supplier":{"type":"assistant","id":"a0000000-0000-4000-8000-000000000022","parent":"a0000000-0000-4000-8000-000000000021","version":"2.0.0","session":"11111111-2222-4333-8444-555555555555"},"time":{"as_written":"2026-01-05T09:02:02.000Z","kind":"stamped","utc":"2026-01-05T09:02:02.000Z"},"src":{"kind":"line","line":22,"offset":13921,"bytes":739,"sha256":"e30c99b37b91fc07b06d217b1e5ae89999ac79d60d3955d85d82e45e847d7297"}}
{"id":"demo.jso:L23","kind":"tool result","order":23,"parent":"demo.jso:L22","parent_by":"supplied","calls":["demo.jso:L22"],"supplier":{"type":"user","id":"a0000000-0000-4000-8000-000000000023","parent":"a0000000-0000-4000-8000-000000000022","version":"2.0.0","calls":["toolu_demo_0007"],"session":"11111111-2222-4333-8444-555555555555"},"time":{"as_written":"2026-01-05T09:02:03.000Z","kind":"stamped","utc":"2026-01-05T09:02:03.000Z"},"src":{"kind":"line","line":23,"offset":14661,"bytes":676,"sha256":"7eeaae8bcf4d42a11d8ec5636ff9620752a27822ec25eebabe8e5271527ce995"}}
{"id":"demo.jso:L37","kind":"marker","order":37,"parent":null,"parent_by":"none","leaf":"demo.jso:L36","supplier":{"type":"last-prompt","leaf":"a0000000-0000-4000-8000-000000000036","session":"11111111-2222-4333-8444-555555555555"},"src":{"kind":"line","line":37,"offset":25112,"bytes":186,"sha256":"f84a65387b26b4da28b968350789881ba2cf8f2e44fc985b04ea63be7a6c3d6a"}}
```

and on stderr:

```
ltms records: 'test/fixtures/demo.jsonl': 37 lines read, 37 records written (4 input, 4 reply, 1 thinking, 12 tool call, 12 tool result, 2 system, 1 marker, 1 other); 0 repeating an earlier record's uuid; parents: 34 in the file, 1 root, 0 not in this file, 2 outside the tree; links: 13 in the file, 0 not in this file.
```

The second record's bytes, read at its address, are line 22 of the file: `tail -c +13922 test/fixtures/demo.jsonl | head -c 739 | sha256sum` prints its `sha256` (`offset` is counted from 0, `tail -c +` from 1; on macOS 14 and older, `shasum -a 256` in place of `sha256sum`).

| field | meaning |
|---|---|
| `format` | the header's: `"ltms-records/0"` |
| `kind` | `"header"` on the first line; on a record, its kind (below) |
| `source` | the header's: the file. `id`, the address prefix its records' ids carry, as skeleton's; `path`, as resolved; `bytes`, its length when it was opened; `lines`, its lines that end in a newline (what `wc -l` counts); `last_line_unterminated`, `true` when the last line has no newline (it is a record too); `read_at`, when it was read (UTC) |
| `supplier` | on the header, the mapping records applied: `name` (`"claude-code"`: records reads every file by Claude Code's record types, whatever program wrote it) and `versions`, the versions its records name, in version order (`N.N.N` by number, then any other value by its text). On a record, what it says of itself, each when the record has it: `type`; `subtype` (a system record's subtype, an attachment's type); `id` (its uuid); `parent` (its parentUuid, `null` for a root; a parent that is not in the file shows here and not in `parent`); `version`; `leaf`, `logical_parent` and `calls` (the leafUuid, the logicalParentUuid and the tool_use_ids as written, so one not in the file shows here); `session` (its sessionId) |
| `converter` | the header's: `name` (`"ltms"`) and `version` |
| `content` | the header's: `"by-address"`, no record holds text |
| `id` | a record's address, `<prefix>:L<line>`, as skeleton's |
| `kinds` | every block's kind, when an assistant record holds several (`kind` is the first's) |
| `order` | its line, from 1 |
| `parent` | the address of the record its parentUuid names: the first record with a uuid and a parentUuid that carries that uuid (so a parent written after its child is found), else the first record without a parentUuid (a sidecar) that carries it, or `null` when no record in the file does |
| `leaf` | the address of the record its leafUuid names (a `last-prompt` marker's: the session's head), found as `parent`'s is, or `null` when no record in the file carries it |
| `logical_parent` | the address of the record its logicalParentUuid names (a compaction's boundary: the record before it, across the new root), as `leaf`'s, or `null` |
| `calls` | a user record's that holds tool_result blocks, whatever its kind (most are `tool result`; one whose first block is text can be `input`): for each of them, in order, the address of the first assistant record that holds the tool_use it answers, or `null` when none in the file does |
| `parent_by` | `"supplied"` (the record has a parentUuid, with a uuid or without one), or `"none"` (it is outside the session's tree: `last-prompt`, `ai-title` and the like, and blank and malformed lines) |
| `group` | an assistant record's requestId (its message's id where it has none): the records of one response share it |
| `dup_of` | the first record with a uuid and a parentUuid that carries its uuid, when it repeats one |
| `time` | `as_written`, its timestamp; `utc`, the instant in UTC, when the stamp is an ISO 8601 date and time in the extended format (`2026-01-05T09:00:00`, a fraction allowed) with its zone (`Z` or `z`, or an offset of hours and minutes) that names a real one (no 30 February, no hour 24), even when `as_written` is withheld; `kind`, `"stamped"`. No `time` when the record has no timestamp |
| `src` | where its bytes are: `kind` (`"line"`), `line`, `offset` (bytes from the file's start), `bytes` (its length, without the newline; a carriage return before it counted) and `sha256` (of exactly those bytes) |

Every value under `supplier`, and `group`, `as_written` and the header's `versions`, prints as written only when it passes the label rule ([Privacy](#privacy)), else as `(withheld)`, and so does a value there that is not a string; a parentUuid that is not a string names a parent not in this file. The links are made from the values as written.

| a record of type | its kind |
|---|---|
| `assistant` | `reply` (a text block), `thinking` (thinking or redacted_thinking), `tool call` (tool_use), `other` (a block of another type, or no block); `system` when it was written for an API error |
| `user` | `tool result`; `summary` (a compaction's); `input` (a channel that opens a turn, as skeleton's prompts); `system` (what the harness wrote: meta, a command's output, an interrupt, a queued copy) |
| `attachment` | `input` (a prompt queued while the model worked); `context` (anything else the harness added to the model's context) |
| `system` | `compaction` (compact_boundary); `system` (any other subtype) |
| `last-prompt` | `marker` (the session's head pointer) |
| any other | `other` (its type is in `supplier.type`, by the label rule) |
| a line that is no record | `blank` (white space only); `malformed` (not a JSON object) |

**How it reads.** The file twice, a piece of 1 MiB at a time: once for the first record of each uuid and the versions (the header, written first, lists them), once for the records. Both reads stop at the size the file had when it was opened, so lines appended while it runs (a live session's) are not read, and stderr says so when the file holds more by the end. On a live session, when the header's `last_line_unterminated` is `true`, the last record can be a line still being written: it can read as `malformed`, and its bytes can change; run it again later. If the two reads differ (the file was rewritten or cut between them), stderr says so and the exit status is 1: the records written are then not a view of the file. The records are of the file as it was opened: if its path names another file by the end (it was replaced while it was read), stderr says so. A path that is not a regular file (a FIFO, a process substitution) is refused, with how to save it to a file first. One transcript at a time; for a folder, write the records outside `~/.claude`, keeping each only when its run succeeds (in sh, bash or zsh, a folder with no `.jsonl` file included). The loop names on stderr each run that fails (`failed: <path>`) and each entry named `.jsonl` that is not a regular file, which it skips (`skipped, not a regular file: <path>`); its status is 1 when a run failed, 0 when none did, and it never calls `exit`, which would close the shell it is pasted into:

```sh
mkdir -p records; ( [ -z "${ZSH_VERSION-}" ] || setopt nullglob; n=0; for f in <folder>/*.jsonl; do [ -e "$f" ] || [ -L "$f" ] || continue; [ -f "$f" ] || { printf 'skipped, not a regular file: %s\n' "$f" >&2; continue; }; o="records/$(basename "$f" .jsonl).records.jsonl"; if ltms records "$f" > "$o.tmp"; then mv "$o.tmp" "$o"; else rm -f "$o.tmp"; printf 'failed: %s\n' "$f" >&2; n=$((n+1)); fi; done; [ "$n" -eq 0 ] )
```

Exit status: 0 when the count balances; 1 when the file cannot be read, the two reads differ, a line is too long for this Node to read as a string, or the count does not balance (a bug in ltms); 2 on a usage error, a path that is not a regular file included. A write to stdout that fails (a reader that stopped before the end, as `head` does, or a full disk) is a failure too, exit 1: stderr says the records were cut and how many of their lines were written, and the second read stops there. stderr ends with the balance line; a warning comes before it (the file holds more than it had when it was opened; its path names another file by the end), and an error stands alone.

The balance line in full; what is in brackets is printed only sometimes:

```
ltms records: '<file>': <n> line[s] read[ (the last without a newline)], <n> record[s] written[ (<n> <kind>, ...)]; <n> repeating an earlier record's uuid; parents: <n> in the file, <n> root[s], <n> not in this file, <n> outside the tree; links: <n> in the file, <n> not in this file.[ THE COUNT DOES NOT BALANCE: a bug in ltms (report it at <url>; an issue there is public).]
```

An `s` follows `line`, `record` and `root` when the number before it is not 1. `(the last without a newline)` is printed when the file's last line has none. The kinds are printed when a record was written: each kind that has records, with its count, in this order: input, reply, thinking, tool call, tool result, system, context, summary, compaction, marker, other, blank, malformed. `THE COUNT DOES NOT BALANCE` is printed when lines read and records written differ (exit 1). `<file>` is the path as given, as on every line records prints on stderr, with its control characters escaped (`\n`, `\t` and `\r`, any other as `\xHH`: C0, DEL and C1), so a path never splits a line.

**Limits.**
- Claude Code's transcripts only, so far: the kinds are its record types, and a file of another program gets records of kind `other` where its types are not Claude Code's. The format is version 0, a draft; the header names it, so a reader can tell when it changes.
- The parent link is the file's own, and nothing is repaired: a parent that is not in the file stays in `supplier.parent`, a repeated record is named by `dup_of`, and a compaction's boundary is a new root. A view that repairs, such as the live path that skeleton, stats, search and index read, is not in them: it is built over them, from the links the file supplies (`parent`, `leaf`, `logical_parent`, `calls`), each as the file has it.
- Memory: a piece of 1 MiB, the line that crosses it, and the uuids. A long line costs several times its length while it is read, more when it holds a character outside Latin-1 (measured on one machine: a line of 100 MiB of ASCII peaked at 533 MiB, one of 300 MiB at 1.30 GiB). Measured on one machine (Node 24): a file of 1.07 GB, 1,289,006 records each with its own uuid, in 9 s at a peak of 393 MiB resident; a file of 1.06 GB with few uuids, 239 MiB. A line longer than this Node can hold as a string (536,870,888 on Node 26) stops it, with that line's number and length.

### `ltms pin <path>... --to <dir>`

Claude Code deletes old transcripts by itself. Its documentation, as read on 2026-11-08: "Claude Code deletes the files in the paths below once they're older than `cleanupPeriodDays`, as long as it can safely determine the retention period. The default is 30 days and the minimum is 1" ([Cleaned up automatically](https://code.claude.com/docs/en/claude-directory#cleaned-up-automatically)). Those paths include each session's transcript, its subagents' transcripts and its `tool-results/`. The clock is a file's modification time, and a file under `tool-results/` goes by its own age even while its transcript lives (read in Claude Code 2.1.314's code, and seen on disk).

To keep transcripts longer, raise `cleanupPeriodDays` in your settings ("pick a large value such as `3650` for long retention", [settings reference](https://code.claude.com/docs/en/settings-reference#cleanupperioddays)). `ltms pin` keeps copies that the cleanup never touches, whatever that setting says, and a log they can be checked against:

```sh
ltms pin ~/.claude/projects --to ~/claude-pins                  # every project
ltms pin ~/.claude/projects/-home-me-my-app --to ~/claude-pins  # one project
ltms pin --check ~/claude-pins
```

**What it copies: the cleanup's own shape.** The root is `~/.claude/projects` (`$CLAUDE_CONFIG_DIR/projects` when that is set; `--root <dir>` names another), and every path given must be under it; a relative path starts from the current directory. In each project directory (a directory directly under the root), pin copies `<name>.jsonl`, Claude Code's own set-aside copies `<name>.jsonl.superseded-*`, and every file under `subagents/`, `tool-results/`, `workflows/` and `mcp-tasks/` of a session directory: one named by a UUID, or by a `<name>` whose `<name>.jsonl` is beside it. A `<session>.jsonl` given by itself brings its `<session>/`. Other files are counted (`notSessionShaped`), not copied; `memory/`, `.git` and symbolic links met under a path are counted, not entered. On Linux and macOS a project directory's name starts with `-`, so a relative one needs `--` before it: `ltms pin --to ~/claude-pins -- -home-me-my-app` (on Windows, for a project on a drive, it starts with the drive's letter, as in `C--Users-me-my-app`).

**The pin directory.** pin refuses, with the reason and the next command, before it writes anything (exit 2): no `--to`; a `--to` inside Claude Code's config directory (its cleanup manages it), inside a path given or inside the root; a path inside `--to`; a path outside the root; a `--to` that is not a directory, or that holds files and no `PINS.log` (a pin starts in a new or empty directory, and pin never writes among files it did not make); a `PINS.log` that is a symbolic link or not a regular file (a FIFO), has another name (a hard link, under which every line appended later could be read), or does not open with its root line; and a root other than the one the pin's log records (a root whose recorded path now leads to this one, Claude Code's config directory moved to another disk with a symbolic link left at its path, is the same root). So a second configuration directory (`CLAUDE_CONFIG_DIR`) needs a pin directory of its own, and the refusal gives one: `~/claude-pins-2`, say.

- `<to>/<rel>`: the newest bytes of each file, where `<rel>` is its path under the root, with its source's modification time, so `ls -t` works in the pin. A `.jsonl` is copied up to its last new line: a line still being written waits for the next pin (`partial`), and a `.jsonl` with no new line yet is not copied at all (`notCopied`).
- A file whose copy is not a prefix of it was rewritten. Its old copy is kept first, by a hard link, as `<stem>.superseded-<sha12>.jsonl` (`<name>.superseded-<sha12>` for another file), named by the first 12 hex characters of its sha256. A kept copy is never overwritten: nothing is renamed onto its name, and a source at such a name is not pinned there (a failure, `kept-name`).
- `<to>/PINS.log`: JSON lines, only ever appended to. The first names the root; then one line per change, `new`, `grown`, `rewritten` (with `kept`), `recovered` or `takeover`, with the file's `rel`, its length and sha256, the version before it, the source's modification time, and `chain`, the sha256 of the line before it. It is not named `.jsonl`, so nothing reads it as a transcript.
- Files are `0600` (or the source's mode, when stricter); directories are `0700`. Windows has no modes: there the copies inherit the access list of the pin directory, and pin makes none of them read-only.

Each source is opened once and read in chunks of 1 MiB through that one descriptor, so a rename over it or its deletion meanwhile does not change what is copied. When a write is likely (a new file, or one whose size is not the size its last line records), each chunk is hashed and written to the copy's temp file as it is read, so the copy is made of the very bytes that were hashed; otherwise the file is only read, and when it must still be written (a rewrite at the same size, a copy missing or damaged) the temp is written by a second read through the same descriptor, whose bytes must hash as the first read's did. A source written in place while it is read (its ctime moves, or is less than 0.1 s old when the read begins, too young to tell: two writes inside one tick of the file system's clock bear one ctime) is read again and compared, so a copy torn between two versions is never kept. The temp is fsynced, then renamed over the copy. A file whose size and modification time are what its last line records is not read again. `--rehash` reads every file, and also reads each copy whose source still holds the version its last line records: a copy that holds other bytes (changed in place, at the same size or not) is written again from its source, with a `recovered` line, what it held first kept beside it as a file of its own, with its own `recovered` line (unless it is a `.jsonl` whose bytes do not end in a new line, which no pin writes). Before pin writes over a copy it reads it: bytes it did not expect there (a version a killed pin renamed in, another pin's) are recorded and kept. pin never writes through a symbolic link inside the pin directory: a file whose copy would go through one is a failure (`symlink-in-pin`), so every copy stays inside the pin, where its own scan finds it. `PINS.log`, the lock and a kept copy are read and appended to only as regular files: at one of those names, a symbolic link is never read or written through and a FIFO is never waited on (a failure, `not-a-regular-file`; `PINS.log`, before a pin starts, is a refusal). While a pin runs it holds `<to>/.ltms-pin.lock` (its pid, host and start time; on Linux also the boot and the PID namespace). Another pin waits for it up to 30 s, then exits 1, naming the holder and the `rm` command; a lock whose pid no longer runs on this host is taken over, and on Linux so is one left before the host's last boot; a pid that runs counts as the holder, whatever process has it now, and a lock held in another PID namespace on this host (a container) counts as running. Before each write, a pin checks that the lock is still its own and `PINS.log` the file it read: when not (the lock removed by hand, or another pin's), it stops before that write (a failure, `lock-lost` or `log-changed`) and leaves the other's lock. SIGINT, SIGTERM or SIGHUP stop a pin between two files, and it removes the lock. (On Windows, Ctrl+C and the closing of the console window do; Windows ends a program a few seconds after its window closes, so a copy that takes longer is cut and the lock stays, as when another program ends the pin, by `taskkill /F` or a SIGTERM; the next pin takes over.) A pin that was killed is repaired by the next one, once it has read `PINS.log`: a temp file it left is removed when its copy or a kept copy of that file holds what the temp file holds (or, for a `.jsonl` temp cut inside a line, which holds no version, its source), and is kept otherwise, as the kept copy of its own bytes with a `recovered` line (the source may have been rewritten since, and the temp file be the only copy of that version); a file named like a temp file that a line of `PINS.log` names is a copy, not a temp file; and each copy whose size is not the one its last line records (or beside which a kept copy waits that no line names) is read, and gets a `recovered` line when it holds other bytes. Under `--rehash`, a copy with no kept copy beside it, whose source is pinned in that run, gets none when that source cannot be read (the run fails on the file, and the copy is left as it is until a `--rehash` can read the source); when the copy no longer holds that version at its start, and its source still holds the version at its start (as whole lines, for a `.jsonl`); and when the copy is a `.jsonl` that holds the version at its start followed by bytes with no new line, which no pin wrote, since a pin copies a `.jsonl` up to a new line. In the last two, the run pins the source against that version: the copy is written again from it, or, when the source has been rewritten since, kept as the old copy of the rewrite; a copy holding its version and such bytes is first cut back to the version (also when its source holds no whole line, and nothing is copied), so those bytes are never recorded or kept. Under `--rehash`, a copy with no kept copy beside it also gets none when the run cannot read the way to its source: a directory on that way that it cannot list, or a path on it that it cannot look at (each a `walk` failure of the run). It is left as it is until a `--rehash` can read the source, as one whose source cannot be read is. A pin without `--rehash` records either one's bytes meanwhile, and a `--rehash` that can read the source then keeps them as the old copy of a rewrite (see Limits). A copy changed in place at the same size is not seen there: `--check` finds it, and `--rehash` writes it again.

**Output.** stdout is one line, then one line per failure. A first pin of the demo transcripts, copied under a stand-in `~/.claude` (paths shortened):

```
  {"k":"coverage","root":"/home/me/.claude/projects","to":"/home/me/claude-pins","files":{"seen":39,"new":39,"grown":0,"rewritten":0,"unchanged":0,"notCopied":0,"failed":0},"failures":0,"partial":0,"skipped":{"notSessionShaped":0,"symlinks":0,"memory":1,"git":0},"bytesCopied":18871673,"keptSourceGone":0,"lastLog":"2026-11-08T15:47:06.529Z","ms":234}
```

| field | meaning |
|---|---|
| `root`, `to` | the real paths of the root and of the pin directory |
| `files` | the counts, where `seen` = `new` + `grown` + `rewritten` + `unchanged` + `notCopied` + `failed`: the files of the cleanup's shape under the paths. `notCopied`: a `.jsonl` with no new line yet (empty, or its first line still being written), with nothing whole to copy. `failed`: a source file that could not be read, kept or written |
| `failures` | every failure line that follows: `failed` of them are source files, the rest the pin directory, its lock or its log, a path or a directory under it, or a copy that recovery could not read |
| `partial` | the `.jsonl` files with bytes after their last new line (or no new line yet), left for a later pin; they are counted in `files` too |
| `skipped` | found under the paths and not copied: `notSessionShaped`, `symlinks`, `memory`, `git` |
| `bytesCopied` | the bytes written into copies |
| `keptSourceGone` | pinned files under the paths whose source is gone: what only the pin now keeps |
| `lastLog` | when PINS.log's last line was written |
| `ms` | how long the run took, in milliseconds |

A failure line is `{"k":"failure","path","rel","op","code"}`: `op` is the step (`to`, `lock`, `log`, `walk`, `read`, `keep`, `write` or `recover`) and `code` the error code, or one of ltms's own (`symlink-in-pin`, `not-a-regular-file`, `kept-copy-differs`, `kept-name`, `name-not-allowed`, `lock-lost`, `log-changed`, `source-changed`, `copy-changed`: [docs/library.md](https://github.com/long-term-memory-structure/long-term-memory-structure/blob/v0.3.2/docs/library.md#pinfailure) says what each means). `--list` adds one line per line appended to PINS.log for a file: `{"k":"pin","rel","how","bytes","prev","kept"}`, where `prev` is the length of the version before (`null` for a new file) and `kept`, after a rewrite, the old copy's `rel`. stderr says what recovery found and did, and closes with one line when something failed or nothing was found to pin.

**Checking a pin.** `ltms pin --check <dir>` writes nothing. A pin that is running is waited for first, as a pin waits for one (up to 30 s; then exit 1, as pin does), since a file it is writing would read as damage. It reads every version PINS.log records back from the copy that holds it (the file, or the kept copy a later line names), checks every line's `chain`, and counts the files under the root (the one PINS.log records, or `--root`) that the pin is missing or holds shorter than they are now (a `.jsonl` with no new line yet is not missing: pin does not copy it; one whose copy is a byte prefix of it, longer only by an unfinished line, is counted apart, `unfinished`, since pin copies whole lines only; one rewritten under an unfinished line is longer). That count is how a pin that has stopped is seen. stdout is one line, then one line per finding:

```
  {"k":"check","dir":"/home/me/claude-pins","root":"/home/me/.claude/projects","lines":40,"versions":39,"files":39,"mismatches":0,"chainBreaks":0,"unreadableLines":0,"unlogged":0,"temps":0,"lock":null,"lastLog":"2026-11-08T15:47:06.529Z","staleness":{"root":"/home/me/.claude/projects","fromLog":true,"sources":39,"missing":0,"longer":0,"unfinished":0,"projectsNotPinned":0,"failed":0,"tooLarge":0},"ms":36}
```

`lines` counts PINS.log's lines, `versions` the versions they record, and `files` the copies read; `staleness` counts the `sources` under the root, those `missing` from the pin, those `longer` than their copy, those whose copy is a prefix of them, longer only by an unfinished line (`unfinished`), the project directories of which the pin holds nothing, the directories that could not be read (`failed`), and the sources larger than a pin can address (`tooLarge`: 2^53 - 1 bytes; every pin fails on each). The findings: `{"k":"mismatch","rel","copy","line","want","got"}` (a version the copy does not hold: `copy` is the copy read, `rel` itself or a kept copy, `line` its line in PINS.log, `got` what the copy holds, or `null` when it is missing, cannot be read, or is not a regular file), `{"k":"chain","line","want","got"}`, `{"k":"unreadable","line"}` (a line that is not a log line) and `{"k":"unlogged","rel"}` (a file in the pin that no line names; the next pin records it). After a mismatch in a current copy (not a kept one) whose source is there, under the root PINS.log records, as itself (a regular file of the cleanup's shape, reached through no symbolic link), the closing line gives the `--rehash` command for the projects of those copies, and for a file under `.git` or under `memory/` directly under a project directory, where a pin of its project does not go, the file itself (a file of the cleanup's shape given by its own path is pinned whatever directories it is under): it writes back into the current copies what their sources still hold, and `ltms pin --check`, run again, says what remains. The files missing from the pin or longer than their copies get the command that pins them, `ltms pin <root> --to <dir> --root <root>` from the root `PINS.log` records, when that is the root the check walked. Beside the `--rehash` command it gives none, and says to run the `--rehash` first, since a pin run before it may record a damaged copy as a version (see Limits). While `PINS.log` has another name (a hard link), which makes every pin into the directory a refusal, a notice says so, with the `find` command that names the others; no pin command is given, and nothing is said of what a next pin would do. On Windows the command is `fsutil hardlink list`.

**At the end of every session.** A `SessionEnd` hook, with ltms installed globally (`npm install -g long-term-memory-structure`; npx may download it at the end of a session). In `~/.claude/settings.json`:

```json
{
  "hooks": {
    "SessionEnd": [
      { "hooks": [{ "type": "command", "command": "ltms pin --from-hook --to ~/claude-pins", "timeout": 60 }] }
    ]
  }
}
```

`--from-hook` reads the JSON that Claude Code gives a hook on standard input, and pins the directory of its `transcript_path`: that session's project directory. When standard input is a terminal or empty, is not JSON or not an object, or has no `transcript_path` string, it is a usage error (exit 2) that says which, and on `SessionEnd` Claude Code shows that message to the user. Claude Code gives `SessionEnd` hooks 1.5 s by default; a per-hook `timeout` raises that, "up to 60 seconds" ([hooks](https://code.claude.com/docs/en/hooks)). The hook runs only when a session ends: a session whose process is killed (SIGKILL, a crash, a power loss) never runs it.

**A cron line** (on Windows, which has no cron, a task in Task Scheduler) catches what the hook misses. cron starts with a short `PATH` (`/usr/bin:/bin`) and none of your shell's variables, so name everything in full (`command -v ltms` gives ltms's path), and `CLAUDE_CONFIG_DIR` too if you set it. ltms starts with `#!/usr/bin/env node`, so the line's `PATH` must also hold node's directory (`dirname $(command -v node)` gives it; with nvm, Volta or a Node under `/usr/local`, cron's own `PATH` lacks it, and the line would fail with exit 127):

```
17 * * * * PATH=/usr/local/bin:/usr/bin:/bin CLAUDE_CONFIG_DIR=/home/me/.claude /usr/local/bin/ltms pin /home/me/.claude/projects --to /home/me/claude-pins >> /home/me/claude-pins.log 2>&1
```

**Exit status:** 0 when every file was pinned; 1 when a file or directory failed (each failure line names one), or another pin held the lock for the whole wait; 2 on a usage error or a refusal. `--check`: 0 when the pin holds what PINS.log records; 1 on a mismatch, a chain break, a line that is not a log line, a directory under the root that could not be read, a running pin that held the lock for the whole wait, a `PINS.log` with another name, which every pin refuses, or a source larger than a pin can address (2^53 - 1 bytes); 2 on a usage error or a directory that is not a pin. Unlogged files, temp files, a lock left by a pin that stopped, and missing sources are reported, and fail nothing.

**Limits.**
- No file is held whole: each is read once, in chunks of 1 MiB through one buffer (the library's `chunkBytes`, at most 64 MiB), each chunk hashed and written to the copy's temp file as it is read, so the memory a pin needs for a file's bytes does not grow with the file's size (measured on Linux, node 24.18: a peak of 63 to 66 MiB for sparse transcripts of 1.5 and 4.25 GiB, each pinned new and then grown under a memory limit of 256 MiB). It still grows with the number of files under the paths and with `PINS.log`, which every pin and check reads whole: about 1 KiB per line of the log and 3 to 4 KiB per file (see the technical debt). A pin killed after it read a file and before it renamed the copy's temp leaves the temp, and the next pin keeps it beside the copy when no file of the pin holds its bytes: a duplicate while the source still holds that version, and its only copy once the source has been rewritten or deleted. A file written in place while a pin reads it is read once more; written in place during both reads (or, read without a temp, between the read and the write), it is a failure, `source-changed`, nothing is written, and the next pin pins it: a file rewritten in place more often than a pin takes to read it is pinned by no run while that lasts. A source larger than a pin can address (2^53 - 1 bytes) is refused (`ERR_FS_FILE_TOO_LARGE`), and `--check` counts it (`tooLarge`) and exits 1. Until 0.2.1 each file was read whole: a source of 2 GiB or more could not be pinned, and one larger than the memory a pin could use ended every pin at it.
- A pin killed at its start (by a memory limit, say), after it took over a dead lock, has still written a `takeover` line: the time of `PINS.log`'s last line, which `--check` prints, can then be recent while no pin has pinned a file for days. `--check`'s counts (`missing`, `longer`) are what show it.
- A temp file left by a pin killed while it wrote a file that is not a `.jsonl` holds only the first bytes of that file; the next pin keeps it as a version of the file, with a `recovered` line, as 0.2.1 did (nothing is lost; a `.jsonl` temp cut inside a line is removed instead when its copy or its source still holds those bytes).
- The pin's file system must have hard links: the lock and the kept copies use them. FAT and exFAT have none: pin fails there at the lock (`EPERM`; on Windows Node names it `EISDIR`), and stderr says what is missing. Measured on Linux, on both; not on Windows.
- A file is known by its size and its modification time, so a version written at the same size and within the same tick of the file system's clock as the version a pin has just read (about 1 ms on Linux, up to 16 ms on Windows) is not seen by the next pins, nor counted by `--check`, until the file changes again; `--rehash` sees it. A transcript that grows never meets this. Measured on Linux: 28 of 14,000 files replaced at the moment a pin had read them.
- Nothing outside `projects/` is copied (`file-history/`, `todos/` and the rest), though the cleanup deletes some of it too.
- A project directory under the root that is a symbolic link (a project moved to another disk) is not pinned: a pin of the whole root counts it in `symlinks`, and a pin of it by name, or by the hook of a session in it, is refused, since its real path is outside the root. The refusal names where it leads, and the command that pins that directory into a pin of its own.
- A symbolic link inside the pin directory is never written through. A directory on the way to a copy that is one makes each file under it a failure, `symlink-in-pin`, at every pin, until the link is gone; that check is made before each write, so a link put in place during the write itself is not seen. `PINS.log`, the lock or a kept copy's name that is a link, a FIFO or anything else but a regular file is a failure, `not-a-regular-file` (`PINS.log`, before a pin starts, a refusal); the open itself also refuses a link and does not wait (`O_NOFOLLOW`, `O_NONBLOCK`) where Node defines them, which it does not on Windows. Tested on Linux and macOS, and on Windows for a link on the way to a copy and at `PINS.log`.
- Whoever can write into the pin directory can replace pin's files there with their own (pin refuses a `PINS.log` that has another name, a hard link, but not a regular file of theirs put in its place, which would then receive every line appended later), so keep the directory closed to others, as pin makes it (`0700`; on Windows its access list is yours to set).
- A copy that a pin found holding other bytes than its log line records gets a `recovered` line with the copy's modification time, so until its source changes, that file is read and hashed on every pin.
- Two pins that find the same dead lock at the same moment can both take it over (a window of microseconds); the one whose lock is not at the lock's name stops before its next write. That check is not one act with the write: a pin paused between them (a stop signal, a debugger) while another pin writes the same copy can still write over that version.
- A lock held in another PID namespace on this host (a container that shares the pin directory) counts as running, since its pid names nothing here: when its pin was killed, every pin waits for it and exits 1 until the lock is removed by hand (the `rm` its message gives); `--check` exits 1 meanwhile, naming it.
- On Windows a rename over a file that is open is refused to most programs, Node's among them: pin's own, over a copy that another program holds, is retried for about 2 s, and while pin reads a transcript, a program that would replace it by a rename is refused.
- A `.jsonl` with no new line yet is not copied; it counts as `notCopied`, and as `partial` when it holds any bytes.
- A copy missing from the pin while its source has been rewritten cannot be kept: the version its last line records is lost, and a notice says so. `--check` then reports that line at every check, and while the source is there its closing line still gives the `--rehash` command, which writes back only what the source holds.
- `--rehash` cannot clear damage in a kept copy, which is never written again, and `--check` reports the versions such a copy no longer holds at every check, with no command. A pin keeps a damaged copy that is no prefix of its source as it is, as the old copy of a rewrite, when the source has been rewritten since the version the copy's last line records; and also when recovery has recorded the copy's bytes first, which a pin without `--rehash` does for a copy whose size is not that version's, and so does a pin with `--rehash` that does not pin that copy's source (one given other paths). The current copy is then written from the source: nothing the source holds is lost.
- Under `--rehash` too, a copy that holds its version followed by bytes that a pin could have written (whole lines of a `.jsonl`, or any bytes of a file copied whole) is recorded as it is, since those bytes can be a version that only the pin holds: a pin killed between the rename of a grown copy and its line leaves one. When its source does not hold them, the pin keeps them as the old copy of a rewrite, and `PINS.log` says `rewritten` though the source may not have changed. Bytes after the version of a `.jsonl` copy that hold no new line, which no pin wrote, are never recorded by a `--rehash` that pins its source. Of a `.jsonl` copy, bytes after the version that hold a new line but do not end in one are recorded too, since what they hold up to their last new line can be such a version.

### `ltms skill`

Prints `skills/ltms/SKILL.md`, a skill in the Agent Skills format (other agents read the format too, each from its own folder) that teaches an agent the loop: list the sessions with `index`, read one session's turns with `skeleton`, `search`, then read one address, a window at a time. It names this session's own transcript, `<project folder>/$CLAUDE_CODE_SESSION_ID.jsonl`. Install it with the line under [Install](#install).

- It spells every command `npx -y long-term-memory-structure@0.3 <command>`, pinned to the minor version whose fields it names, or `ltms <command>` where `ltms --version` prints 0.3.x; never `npx ltms`, a name this package does not hold.
- Its frontmatter pre-approves, for the turn that uses it, the four commands that only read: `index`, `skeleton`, `search` and `stats`, never `pin`. They are rules for the Bash tool: on Windows they do not cover Claude Code's PowerShell tool.
- Where `ltms-semantic` is installed, a package of its own that finds turns by meaning, the skill says how to ask it when the words are not known, and what to look for with `ltms search` all the same.
- On stderr, `ltms skill` prints the line that installs it, under `CLAUDE_CONFIG_DIR` when that is set; on Windows two lines, one for Git Bash and one for PowerShell.

## What it reads

- `skeleton` and `stats`: only the files named on the command line. `search`: the files named and every `.jsonl` file under the directories named; symbolic links met there are not followed, and a directory met there twice (the same device and inode) is read once. `index`: the same, but below a directory named it does not read the files in a session's own directory or the set-aside copies of a session (it counts them, and lists the names in a session's directory to count its agent transcripts), and does not enter a directory that holds `PINS.log` (it names it). `skill`: its own `SKILL.md`. `pin`: the files of a transcript's shape under the paths it is given (with `--from-hook`, under the project directory of the transcript the hook names), and its own pin directory; where a message gives an example of a pin directory (no `--to`, or one that is refused), also the names in `~/claude-pins` (or `~/claude-pins-2`, and so on) and the first line of a `PINS.log` there, to give one that this pin can go into; `pin --check`: the pin directory, and the files under the root: their sizes, to count what the pin is missing; of a `.jsonl` longer than its copy, the bytes past its copy's length, to see whether a whole line was added, and, when none was, its first bytes, as many as its copy holds, to see whether its copy is a prefix of it; and whether the source of a damaged copy is there, as a regular file of the cleanup's shape reached through no symbolic link (not its bytes), to give the `--rehash` command. `shapes`: the same files as `search`, and its vocabulary file; it reads every line of each file, not only a session's live path (but of a file whose first line is a report's or an `--unlisted` list's, its own output, that line only), each line alone and one at a time, never a file whole, and counts the lines that are not JSON objects in its report's first line (the bullets below are the other commands'); `shapes --check`: the report it is given, and the vocabulary. `records`: only the file named, every line of it, twice, a piece at a time, never whole (its section says why), and its own package.json, for its version.
- Only the live path of each session: the branch it ended on, as the transcript's own `last-prompt` record names it (a file without one is read along the branch of the last record written). The path is joined across compactions, and across API-error records that Claude Code writes late, after the retry that followed the error, and a record whose parent is not in the file is joined to the record written just before it. Branches that were rewound are not shown. Calls made in parallel by one response all belong to their turn, even when their results came back out of order; a response is known by its `requestId`, or by its `message.id` in versions that wrote none, and a response whose records fall in two turns gives its calls to the first.
- Compaction, as measured on Claude Code 2.1.270, 2.1.272 and 2.1.300: the file before a `/compact` is a byte-for-byte prefix of the file after it. The compaction appends a boundary record, which starts a new root and points back to the last record before it, and then the summary. ltms follows that pointer, so the turns before and after a compaction appear in order.
- The transcript format is internal to Claude Code and changes between versions. Records of a shape ltms does not know are passed over, not treated as errors.
- A file is read into memory whole: it takes about five to eight times the file's size (up to about nine for a file packed with very small tool calls). For a file over about 200 MB, give Node more memory, for example `NODE_OPTIONS=--max-old-space-size=4096`; a file over about 500 MB cannot be read at all (JavaScript's limit on a string's length).
- A line that is not a JSON object, or that is nested more than 1,000 levels deep, is skipped and reported on stderr. A file with nothing to show (empty, a workflow journal, no conversation records, no turns) is reported too, so a zero never reads as a clean result, and so are records whose parent links loop instead of reaching the start of the session, files in one run that share an address prefix (search tells them apart by `f` and index by `path`, and neither says anything), and assistant records with neither a `requestId` nor a string `message.id` (which records form one response is then read from their parent links). An internal error is reported by its kind and the place in ltms where it happened, never by its message, which could quote the transcript; the line calls it a bug in ltms and says where to report it: an issue at <https://github.com/long-term-memory-structure/long-term-memory-structure/issues>, which is public.

Exit status: 0 when every file was processed, 1 when a file could not be read or processed, 2 on a usage error.

## Privacy

- ltms reads local files only, writes only to stdout and stderr, except `pin`, which writes only into its `--to` directory, and `search` with `--cache` or `LTMS_CACHE=1`, which keeps its sieves under `~/.cache/ltms` (or `$XDG_CACHE_HOME/ltms`), makes no network connections and collects no telemetry. It has no runtime dependencies.
- `pin`'s copies are the transcripts themselves, with everything in them: keep the pin directory as private as `~/.claude`. pin makes its files `0600` (or the source's mode, when stricter) and its directories `0700`; on Windows, which has no modes, they inherit the access list of the directory you give, so give one that only you can read. What it prints, like every command's output, holds paths, counts, lengths and hashes, not the content.
- The output contains no prompts, replies, tool inputs or tool outputs (`shapes --unlisted` aside: below). It does contain a few short labels derived from them: the program a shell command runs (or a shell keyword), a file's extension (or its name, when it has none), a subagent type, a skill name, a tool's name, the channel a prompt came through, the name of a hook script that blocked a call, an error class, and the lengths of prompts and results.
- A label is printed only when it looks like one: 1 to 64 ASCII letters, digits and `. _ : + -` (a file's name or extension: without `:`; the shell's `[` and `[[` as they are). Anything else (free text, a quoted or computed command, a value that is not a string) prints as `(withheld)`, except that a hook name that does not qualify gives a plain `hook-block`. The shell command's label is read by the whitelist in [The Bash verb](#the-bash-verb): it is printed only when it and every word before it are words bash reads exactly as written, so an argument, a quoted string or a here-document is never taken for the program. The record types named in a warning pass the same label rule.
- A hash cannot be reversed, but it can confirm a guess: whoever can guess the exact bytes of an input or a result (a short command and its description, a one-line output) can hash the guess and compare. Treat the output as derived from your transcripts.
- index's lines hold counts, addresses, paths, and each session's first and last timestamps (printed only when they are ISO 8601 times, else `(withheld)`).
- A search hit says which records hold the words asked for, so, like a hash, it can confirm a guess: whoever can guess a word learns which turn of which session holds it. search's output also holds the key names of the fields that matched, down to a tool's parameter and a system or attachment record's own keys (each by the label rule; a key below them prints `(withheld)`), the offsets of the matches, the latest timestamp of each file with a hit, the query's own words, and the paths of the files with hits.
- `shapes` prints no text of a transcript: its report is a closed language, and the report is checked against it whole, each line and the place of each, before any of it is written, so no name, path or length from a transcript is in it, and no number, time or other value but a version by the version rule (in its section), which prints as written and can be a date (`2026.11.15`): only the vocabulary's words, those you allowed (listed in its first line), the format's own, counts in buckets and those versions; what it still says is in its section above. Its `--unlisted` list is the exception, on purpose: for your own review, it prints the names and values the vocabulary lacks as the transcripts write them (a key can be a file's path), says `"send":false` on every line, and is not to be sent; `--check` refuses it.
- `records` prints no text of a transcript: of each line, its address (offset, length, sha256), its kind and its parent's address, and what the record says of itself (its type and subtype, its uuid and its parent's, the program's version, its response's request id or message id, its session id, the ids of the records it links to (`leaf`, `logical_parent`, `calls`), its timestamp, whose instant in UTC is computed even when the stamp is withheld), each by the label rule above, else `(withheld)`, as is any of them that is not a string; its header gives the file's path. On one machine's transcripts (1,739 files, 3,138,498 such values), none failed the rule.
- The library (below) returns the transcript's content: its parser returns the records themselves, with every prompt, reply, tool input and tool output in them. The rules above are the command's, applied to what it prints; none of them applies to what the parser returns. The library's search applies the label rule itself, so its results hold no transcript text but the query's own words, the key names of the fields that matched, the channel, and each file's latest timestamp, as the file holds it (unchecked); the session index's results hold no transcript text but `first` and `last`, a session's first and latest timestamps, as the file holds them (unchecked); `pin`'s functions return paths, sizes, hashes and times, while the copies they write are the transcripts themselves.

## Library

The parser `ltms` is built on is exported as a library: plain functions over a transcript's text, with no dependencies and no Node imports, so they run unchanged in Node and in a browser. The package is ESM: `require()` loads it on Node 20.19 or newer in Node 20, 22.12 or newer in Node 22, and any Node from 23 on. Its type declarations ship with it.

- `long-term-memory-structure`: the parser (`parseTranscript`, `repairedLivePath`, `turnsOf`, and the types of what they return), the search functions that `ltms search` uses, `indexTranscript`, the part of `ltms index`'s line that comes from a transcript, and `addressPrefix`, the address prefix every command gives a file, from its name.
- `long-term-memory-structure/pin`: the file I/O of `ltms pin`, for Node only.
- Every path that 0.0.5 resolved, such as `long-term-memory-structure/dist/parser.js`, still resolves. The other modules in `dist/` (`dist/shell.js`, `dist/shapes.js`) can be imported too, but are no interface: they can change in any version.

This is how `ltms` reads a transcript:

```js
import { readFileSync } from 'node:fs';
import { parseTranscript, repairedLivePath, turnsOf } from 'long-term-memory-structure';

const t = parseTranscript(readFileSync(file, 'utf8'));
const turns = turnsOf(t, repairedLivePath(t).path);   // each turn: its prompt, its records, its tool calls
```

`turnsOf(t)` without the repaired path stops at the last compaction: on a demo project's 35 transcripts it gives 201 turns, where `ltms` counts 218. Every exported function, type and field is described in [docs/library.md](https://github.com/long-term-memory-structure/long-term-memory-structure/blob/v0.3.2/docs/library.md), with its meaning, its unit, and when it is absent.

## Status

Version 0.3.2. Early: the output format may change between versions.

## Development

```sh
npm install      # TypeScript and Node type definitions, for building only
npm run build    # compiles src/ to dist/
npm test         # runs the tests in test/ against dist/
```

The package's own tests pack it with `npm pack` and install the tarball offline into a temporary project, to check every import path and the installed command; they are skipped when `npm` is not on PATH. The tests that read TypeScript (the declarations, and the member comments in `src/`) use the `typescript` package, and are skipped without it.

`LTMS_HEAVY=1 npm test` also runs four tests that write large files: two of about 125 MB a file, one file at a time (the second writes nine), which need about 3 GB of memory; one of a transcript of about 2.2 GB and its records; and one of a line of about 600 MB, which needs about 2 GB of memory.

The test transcripts in `test/fixtures/` are synthetic, with invented text: some hand-written, the rest written by `node test/make-fixtures.mjs test/fixtures` (the output is the same on every run). Those of `ltms shapes`, in `test/shapes-fixtures/`, are written by `node test/make-shapes-fixtures.mjs test/shapes-fixtures`, the same way.

## License

MIT
