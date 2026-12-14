#!/usr/bin/env node
// Long-Term Memory Structure: an index of Claude Code transcripts, without their content.
//
// When Claude Code compacts a session, the model's context is replaced by a summary, but the transcript on disk keeps
// every record (Claude Code appends to it; it can rewrite one only in rare cases, and pin keeps both versions). The
// index lets what compaction took out of the context be found again.
//
// Every turn and every tool call on a session's live path becomes one JSON line in which the
// payload is replaced by an ADDRESS (where it lives: <first 8 chars of the file name>:L<line>)
// and a HASH (which bytes were there: sha256, first 12 hex characters). The output can be read
// whole; a shape found in it is opened by its address, in the transcript itself, only where it
// matters.
//
// skeleton and stats read only the files named on the command line; search reads the files named and the .jsonl files
// under the directories named; index the same, but those in a session's own directory, set-aside copies and pin
// directories, which it counts; shapes the same as search, and its vocabulary file; pin reads the files under the paths
// it is given, and its pin directory, and, for the example in a message, the first line of ~/claude-pins/PINS.log
// (pinsName); records reads only the one file named; skill reads its own SKILL.md. Writes only to stdout and stderr,
// except pin, which writes only into its --to directory, and search --cache, which keeps its sieves in the cache directory
// (sieve-cache.ts). No network, no telemetry.
import { accessSync, closeSync, constants as fsConstants, fstatSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync, writeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { getHeapStatistics } from 'node:v8';
import { constants as bufferConstants } from 'node:buffer';
import { fileURLToPath } from 'node:url';
import { addressPrefix, parseTranscript, repairedLivePath, turnsOf, inputChannel } from './parser.js';
import { checkSearchSupport, parseSearchQuery, searchTranscript, sieveMayHold, sieveResult, sieveTranscript, SEARCH_DEFAULT_KINDS, SEARCH_GAP_SCRIPTS, SEARCH_KINDS } from './search.js';
import { openSieveCache, sieveKey } from './sieve-cache.js';
import { indexTranscript } from './session.js';
import { checkPin, claudeConfigDir, isSweepShaped, pinPaths, projectPinReaches } from './pin.js';
import { dashFor as dashAmong, forPowerShell, givenPath, givenPaths, literalPath, literalTilde, pathIn, quoted as quotedWord, readAlike, shellWord as wordOf, windowsPath } from './shell.js';
import { applyAllow, inapplicableSubKinds, buildReport, checkReport, collectFiles, listBytes, loadVocabulary, readShapes, reviewLines, reviewTotals, shapesLanguage, writeReport, ShapesUsageError, SHAPES_FLOOR, SHAPES_MAX_LINE, SHAPES_MIN_FLOOR, SHAPES_NAMES_PER_PATH } from './shapes.js';
import { writeRecords, RecordsLineTooLong, RECORD_KINDS } from './records.js';
/** The issues of ltms's repository, package.json's bugs.url (the tests hold the two equal), written here once: where a
 *  bug in ltms is reported, and where a shapes report is sent. An issue there is public (S374's closure read, U2). */
const ISSUES = 'https://github.com/long-term-memory-structure/long-term-memory-structure/issues';
/** The words of every message that calls an error a bug in ltms, with where to report it: each such message takes them
 *  from here, so none can leave the place out (S375's known issue k17). */
const A_BUG = `a bug in ltms (report it at ${ISSUES}; an issue there is public)`;
/** Whether ltms runs on Windows: the commands its messages give are then for Git Bash and PowerShell (shell.ts). */
const WIN = process.platform === 'win32';
/** Whether it runs on macOS, whose disks ignore case in a name unless they were made to tell it. */
const MAC = process.platform === 'darwin';
/** What every help ends with on Windows: what ltms reads itself there (shell.ts's givenPaths), whose the other commands it
 *  names are, and what each shell there does to a command before ltms sees it, or to what ltms prints. */
const ON_WINDOWS = `
On Windows: a ~ that starts a path is your home directory, and a * or ? in a
path's last part stands for the names it matches: ltms reads both itself, since
most shells there leave them to the program. The commands above that are not
ltms's, node's or npx's (sed, cut, head, wc, mkdir, mv) are Git Bash's. The
commands ltms prints are for Git Bash and PowerShell: cmd.exe reads no single
quotes (write " for ' there).

Git Bash can turn a word that holds a / into a Windows path, in quotes too:
start such a query with a space, as in ltms search ' /compact' <path>.
PowerShell keeps a bare -- for itself: write '--' there. Windows PowerShell 5.1
drops the double quotes inside an argument; 7.3 and later keep them. What
PowerShell saves with > from ltms, a script there, has CR LF line ends (in 5.1
it is UTF-16 too), which ltms shapes --check refuses: save with Git Bash.
`;
/** What to do with a word that starts with '-' and is no option, in the messages on an unknown one. On Windows a -- typed
 *  as it is does not reach ltms from PowerShell, and a name after it that holds a dot arrives as two words: a path is
 *  written from the current directory, which every shell hands on whole. */
const dashed = (what) => (WIN ? `write ${what} that starts with '-' as ./-<name>` : `put -- before ${what} that starts with '-'`);
/** A command's help, with that paragraph on Windows. */
const help = (text) => (WIN ? text + ON_WINDOWS : text);
const USAGE = `Usage:
  ltms index <path>...            one JSON line per session, newest first
  ltms skeleton <file.jsonl>...   one JSON line per turn and per tool call
  ltms stats <file.jsonl>...      one JSON line of counts per file
  ltms search <query> <path>...   the turns that hold every word of the query
  ltms pin <path>... --to <dir>   copies the cleanup does not delete, and a log
  ltms skill                      the skill that teaches an agent to use ltms
  ltms shapes <path>...           the shape of transcripts, not their content
  ltms records <file.jsonl>       a transcript as records, one per line, no text
  ltms --help                     show the help, with every output field
  ltms --version                  show the version
`;
const HELP = help(`Long-Term Memory Structure: an index of Claude Code transcripts,
without their content.

${USAGE}
When Claude Code compacts a session, the conversation in the model's context
is replaced by a summary, but the transcript on disk keeps every record:
Claude Code appends to it (it can rewrite one only in rare cases, and pin
keeps both versions). ltms index lists the sessions, one line each, and
ltms skeleton prints one line per turn and per tool call of a session, each
with the line of the file where it is written, so what compaction took out of
the context can be found and read again (for line 22: sed -n 22p <file>).

Claude Code keeps transcripts in ~/.claude/projects/<project>/<session>.jsonl.
ltms reads only the files it is given (search, index and shapes: also the
.jsonl files under the directories they are given, index not those in a
session's own directory, set-aside copies or pin directories; shapes: also
its vocabulary file; pin: the files under the paths it is given, and, for the
example in a message, the first line of the PINS.log in ~/claude-pins (or
~/claude-pins-2, and so on); skill: its own SKILL.md and package.json), writes
only to stdout and stderr, except pin, which writes only into its --to
directory${WIN ? ', and uses no network.' : `, and search with --cache (or with LTMS_CACHE=1), which keeps its
sieves under ~/.cache/ltms (under $XDG_CACHE_HOME/ltms when that is set), and
uses no network.`}

It follows each session's live path: the branch the session ended on, as the
transcript's own last-prompt record names it (without one, the branch of the
last record written), joined across compactions and late-written error
records. No line holds a prompt, a reply, a tool input or a tool output (the
labels are short words read from them, by the label rule below). A turn line
gives the address of its prompt; a call line gives the addresses of the call
and its result, and hashes of what went in and what came out. An address is
<prefix>:L<line number>: the prefix is the file name's first 8 characters,
or, for a subagent's agent-<id>.jsonl, agent- and the id's first 8. Files
that get the same prefix cannot be told apart in one run of skeleton or stats
(a warning names them): give them to separate runs.

skeleton, one line per turn:
  k             "turn"
  a             address of the prompt
  ta            turn id: <prefix>:T001, T002, ...
  ch            channel the prompt came through: typed (typed at the CLI),
                sdk (sent through the SDK or another entry point), input (the
                record names no channel), task, loop, parent, or the record's
                own word for another agent (for example peer); none when that
                word is empty
  n             length of the prompt text (JavaScript string length: UTF-16
                code units)

skeleton, one line per tool call, after the turn it belongs to:
  k             "call"
  a             address of the tool call
  ta            the turn it belongs to
  tool          tool name
  verb          a short label for what the call did. Bash: the program the
                command runs, by a whitelist (the README's "The Bash verb"
                has every rule): printed only when it is a plain word and
                every word before it can be passed over with certainty:
                blank and comment lines; cd DIR (with redirections) followed
                by && ; or a newline; NAME=value with a plain, '...', simple
                "..." or $NAME value; an opening ( { or !; the wrappers nohup,
                command, exec, time (-p; where a command starts, or right
                after time), env
                (-i, NAME=value; an unquoted $NAME withholds the verb),
                timeout (a duration) and nice (-n N or -N). After nohup, env,
                nice, timeout or exec, which look the next word up as a file,
                command and exec are programs of their own; after command or
                time they are still the shell's builtins. A path is cut to its
                last part. (empty) when nothing runs after the words passed
                over, or the call has no command; a command that only assigns
                values is labelled by the program inside its first $(...) when
                that is made of such words. A wrapper with nothing after it
                but its own options is the program; [ [[ and shell keywords
                print as themselves. Anything else before the program (a
                redirection after a wrapper too), more than 63 assignments,
                cd commands and wrappers before it, more than 15 commands
                passed over, a program that is not a plain word, or a
                function definition gives (withheld).
                Read, Edit, Write, NotebookEdit: the file's extension (its
                name when it has none; (none) when there is no path, or it
                ends in /). Agent, Task: the subagent type (agent when the call
                names none). Skill: the skill name (skill when it names none).
                Other tools: the name
  in            sha256 of the input as JSON.stringify writes it (keys that are
                whole numbers up to 4294967294 first, ascending; a missing
                input counts as {}), first 12 hex characters; (too large)
                when the input, written as JSON,
                would pass JavaScript's limit on a string's length
  ok            true when the call succeeded; false when it failed (its
                result is marked is_error, or Claude Code wrote the error as
                a string in toolUseResult); null when no result was recorded
                (the session ended, or the file was cut, before the call
                returned, or the call was still running when the file was
                read)
  ek            error class, only when the call failed, from the result's
                first line: exit-<code> (a leading "Exit code N", read
                first), hook-block:<hook script name> or hook-block (Claude
                Code's own format only: PreToolUse:<tool> hook error:
                [<command>]; the name is the last part of the path of the one
                word in the brackets with a script extension (.sh .bash .py
                .js .mjs .cjs .ts .rb .pl; quotes and punctuation around it
                are not part of it), cut at the extension, when that word is
                the command or comes right after an interpreter (node or
                nodejs, deno, bun, python, python3 or another python
                version, bash, sh, zsh, dash, ksh, ruby, perl, tsx or
                ts-node), after any leading env (-i) and NAME=value words;
                and when it is made of ASCII letters, digits, _ . and - and is
                at most 48 characters; a plain hook-block when two or more
                words do, when the word stands anywhere else, when the name
                does not qualify, or when the bracket is longer than 300
                characters), no-anchor, not-read, bad-input, denied, other
  r             address of the result, or null when none was recorded
  out           sha256 of the result text (UTF-8), first 12 hex characters;
                of the whole result as JSON when it holds anything but text
                ((too large) as for in); null when no result was recorded
  n             length of the result text, JavaScript string length (null
                when no result was recorded)

A label (tool, verb, ch, the hook name in ek) is printed only when it looks
like one: at most 64 ASCII letters, digits and . _ : + - (a file name or
extension: without ':'; the shell's [ and [[ as they are). Anything else
prints as (withheld), except that a hook name that does not qualify gives a
plain hook-block.

stats, one line per file:
  session       the file's address prefix
  turns         turns on the live path
  prompts       turns opened by a prompt (channel typed, sdk or input)
  calls         tool calls
  failures      tool calls that failed
  unanswered    tool calls with no recorded result
  errorClasses  failures by error class
  retries       calls right after a failed call in the same turn, with the
                same tool (any input), issued after its result
  detours       the same, with a different tool
  maxHops       the longest chain of failures with one verb, each issued
                after the previous one's result, that a later success with
                that verb closed in the same turn, counting the success. A
                failure with another verb ends a chain and starts a new one,
                even when it was sent in the same response
  hopsOver2     chains of more than 2 hops

search finds the turns that hold every word of a query, in the transcripts
named and in every .jsonl under the directories named, and prints where
they are: addresses, key paths and offsets, never the text. The query comes
first, as one quoted argument: ltms search 'compaction summary' <path>...
ltms search --help gives its whole part: the query, the paths, the coverage
line, how to read a hit, the options, and every field.

index lists the sessions in the transcripts named and under the directories
named, one line each, newest first: when each ran, its turns, calls and
failures, and the addresses of its prompts, its compaction summaries and its
last reply. ltms index --help gives its whole part.

pin keeps copies of the transcripts that Claude Code's cleanup deletes (after
30 days by default), in a directory of your own, with a log to check them
against: ltms pin <path>... --to <dir>. ltms pin --help has its forms and
output.

skill prints SKILL.md, which teaches an agent the loop: index, skeleton,
search, then read one address. ltms skill --help says how to install it.

shapes prints a report of the shape of transcripts, made to be sent, since
it holds none of their content: record kinds, key paths, JSON types, classes
of values, counts in powers of two, and the versions of the program that
wrote them, every name and value in it from a vocabulary that ships with
ltms, or from the vocabulary you give with --vocabulary, or from your own
--allow, but those versions. ltms shapes --help gives its whole part.

records prints a transcript as ltms-records/0, the record protocol's format:
a header, then one JSON line per line of the file, with the address of its
bytes, its kind and its parent link, and no text; lines read and records
written always balance. ltms records --help gives its whole part.

Warnings go to stderr: lines that are not JSON objects (or are nested more
than 1,000 levels deep), files with nothing to show (empty, a workflow journal,
no conversation records, no turns), records whose parent links loop, values
too large to hash, files in one run that share a prefix, and records whose
response was read from their parent links (no requestId and no string
message.id), so a zero never reads as a clean result. An internal error is
reported by its kind and where in ltms it happened, never its message.

Every rule in full is in the README:
https://github.com/long-term-memory-structure/long-term-memory-structure

Exit status: 0 when every file was processed, 1 when a file could not be read
or processed, 2 on a usage error.
`);
const TRANSCRIPTS_HINT = 'Claude Code keeps transcripts in ~/.claude/projects/<project>/<session>.jsonl.';
const h12 = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);
const pad3 = (n) => String(n).padStart(3, '0');
/** Every label printed from a transcript must LOOK like a label: letters, digits and . _ : + -, at most 64
 *  characters; a file's name or extension, the same without ':'. Anything else is a value that may carry payload,
 *  and prints as (withheld). */
const LABEL = /^[\w.:+-]{1,64}$/;
const FILE_LABEL = /^[\w.+-]{1,64}$/;
const WITHHELD = '(withheld)';
const label = (v, fallback, re = LABEL) => (!v ? fallback : typeof v === 'string' && re.test(v) ? v : WITHHELD);
const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// ---- the shell command's verb ---------------------------------------------------------------
// A WHITELIST, not a model of bash. The PROGRAM is printed only when it is a plain word: letters, digits and
// . _ / : , + % @ = ~ ^ - and nothing else. The words before it are passed over only when each is PASSABLE: made of
// plain parts (and the glob characters * and ?), '...' (literal in bash), "..." holding no \, `, " or $ other than $NAME, ${NAME} or $0-$9, and those
// expansions bare. Where such a word ends is certain, so bash's reading and this one cannot differ about which word
// is the program, and nothing the shell would treat as data can be taken for it. Two reviews of an earlier lexer
// that modelled quotes, substitutions, here-documents and comments in full found payload printed through each part
// it modelled wrong; a whitelist has no such parts. Passed over before the program: blank and comment lines;
// `cd DIR` (with redirections) followed by `&&`, `;` or a new line; NAME=value assignments; an opening `(`, `{` or
// `!`; and the wrappers below. Anything else met before the program withholds the verb. What follows the program
// is never read, but for the command's end: a command that ends in a dangling &&, || or | is withheld
// (endsInDanglingOperator).
/** A word bash reads as exactly its own text. */
const PLAIN = /[A-Za-z0-9_.\/:,+%@=~^-]+/y;
/** One part of a passable word. */
const PART = /[A-Za-z0-9_.\/:,+%@=~^*?-]+|'[^']*'|"(?:[^"\\$`]|\$(?:[A-Za-z_]\w*|\{[A-Za-z_]\w*\}|\d))*"|\$(?:[A-Za-z_]\w*|\{[A-Za-z_]\w*\}|\d)/y;
const NAME_EQ = /[A-Za-z_]\w*\+?=/y;
/** A redirection cd may carry before its separator: N>file, N>>file, <file, &>file, N>&M, N>&-. */
const REDIR = /\d*[<>]&(?:\d+|-)(?=[ \t\n;&|]|$)|(?:\d*(?:>>|>|<)|&>>?)(?!\()[ \t]*/y;
/** What may be inside a $(...) that is read: plain parts, blanks, ; & | < > and new lines, '...', safe "...", $NAME. */
const INNER = /(?:[A-Za-z0-9_.\/:,+%@=~^*? \t\n;&|<>-]|'[^']*'|"(?:[^"\\$`]|\$(?:[A-Za-z_]\w*|\{[A-Za-z_]\w*\}|\d))*"|\$(?:[A-Za-z_]\w*|\{[A-Za-z_]\w*\}|\d))*\)/y;
/** Wrappers that run the program after them. The words each takes before it: nothing (nohup, command, exec), -p
 *  (time), -i and NAME=value (env), a duration (timeout), -n N or -N (nice). Any other option withholds the verb, and so
 *  does a NAME=value after any wrapper but env: there it is the program's name, not an assignment. time is the
 *  keyword only where a command starts; elsewhere it is a program of its own. (builtin is not a wrapper here: what
 *  follows it names a builtin, or an error.) */
const WRAPPERS = new Set(['time', 'nohup', 'env', 'command', 'exec', 'timeout', 'nice']);
/** The wrappers that look the next word up as a file on PATH. After one of them, command and exec are programs of their
 *  own; after command (a builtin) or time (a keyword), they are still the shell's builtins. */
const LOOK_UP_ON_PATH = new Set(['nohup', 'env', 'nice', 'timeout', 'exec']);
/** A command that ends in &&, || or | (or |&) with nothing after it but blanks, new lines, line continuations and
 *  comment lines: bash rejects it as a syntax error, so no program in it is certain to run. Read from the end, as text,
 *  in one backward pass. A comment on the operator's own line is not read (the command keeps the verb its program
 *  gets), and an operator escaped or inside a comment at the very end counts (the verb is withheld). A backslash right
 *  before a new line continues the line onto the next one, so it is passed over too; when it is the last of several,
 *  what is left still ends in a backslash (an escaped one: a word, as bash reads it), never in an operator. Measured on
 *  119,786 Bash commands of our own sessions: this rule withholds none of them; a version that also read a comment
 *  after the operator withheld 238, every one a command bash accepts (a | in a quoted pattern, then a #). */
function endsInDanglingOperator(s) {
    let e = s.length;
    for (;;) {
        while (e > 0 && (s[e - 1] === ' ' || s[e - 1] === '\t' || s[e - 1] === '\n'))
            e--;
        const start = s.lastIndexOf('\n', e - 1) + 1;
        let k = start;
        while (k < e && (s[k] === ' ' || s[k] === '\t'))
            k++;
        if (k < e && s[k] === '#') {
            e = start;
            continue;
        } // a comment line: the line before it is the last one
        if (s[e] === '\n' && s[e - 1] === '\\') {
            e--;
            continue;
        } // a line continuation: the line goes on to the next
        return e > start && (s[e - 1] === '|' || (e - start >= 2 && s[e - 1] === '&' && (s[e - 2] === '&' || s[e - 2] === '|')));
    }
}
/** Bash: the program in command position, by the whitelist above. A path prints its last segment; [ and [[ print
 *  as themselves, and so does a shell keyword (if, for, while, ...): neither carries payload. A command whose only
 *  words are assignments prints (empty), or, when the first assignment's value is a substitution $(...) or
 *  "$(...)" made only of what INNER allows, the program inside it. A function definition is withheld, and so is a
 *  command that ends in a dangling &&, || or |. */
function bashVerb(s, depth = 0) {
    if (endsInDanglingOperator(s))
        return WITHHELD;
    let i = 0, words = 0, sub;
    const blank = (nl = false) => { while (s[i] === ' ' || s[i] === '\t' || (nl && s[i] === '\n'))
        i++; };
    /** Where any command starts: blank and comment lines, and an opening ( { or ! */
    const head = () => {
        for (;;) {
            blank(true);
            if (s[i] === '#') {
                while (i < s.length && s[i] !== '\n')
                    i++;
                continue;
            }
            if (s[i] === '(' && s[i + 1] !== '(') {
                i++;
                continue;
            }
            if ((s[i] === '{' || s[i] === '!') && (s[i + 1] === ' ' || s[i + 1] === '\t' || s[i + 1] === '\n')) {
                i++;
                continue;
            }
            break;
        }
    };
    const ends = (j) => j >= s.length || ' \t\n;&|<>)'.includes(s[j]);
    const at = (re, k) => { re.lastIndex = k; const m = re.exec(s); return m ? m[0] : null; };
    /** The end of a passable word starting at k (possibly empty), or -1. bare = false refuses an unquoted $NAME: in
     *  an ARGUMENT (env's NAME=value) bash word-splits it, and its second word could become the program. */
    const passable = (k, bare = true) => {
        let j = k;
        for (let p = at(PART, j); p !== null && p.length; p = at(PART, j)) {
            if (!bare && p[0] === '$')
                return -1;
            j += p.length;
        }
        return ends(j) ? j : -1;
    };
    const separator = () => (s.startsWith('&&', i) ? 2 : s[i] === ';' || s[i] === '\n' ? 1 : 0);
    for (let cmd = 0; cmd < 16; cmd++) { // simple commands passed over: cd DIR, assignments only
        head();
        let first = true, next = false, wrapped = false, lookedUp = false, afterTime = false;
        while (!next) {
            if (i >= s.length)
                return sub ?? '(empty)';
            if (++words > 64)
                return WITHHELD;
            const name = at(NAME_EQ, i);
            if (name !== null) { // NAME=value
                if (wrapped)
                    return WITHHELD; // after a wrapper it is the program's name
                let j = i + name.length;
                if (s.startsWith('$(', j) || s.startsWith('"$(', j)) { // NAME=$(...) or NAME="$(...)"
                    const q = s[j] === '"' ? 1 : 0, open = j + q + 2;
                    const inner = depth < 3 && s[open] !== '(' ? at(INNER, open) : null;
                    // a here-document's body or a case pattern can hold a ')' that closes nothing: refused, not modelled
                    if (inner === null || (q && s[open + inner.length] !== '"') || /<<|(?:^|[\s;&|])case\s/.test(inner))
                        return WITHHELD;
                    sub ??= bashVerb(s.slice(open, open + inner.length - 1), depth + 1);
                    j = open + inner.length + q;
                    if (!ends(j))
                        return WITHHELD;
                }
                else {
                    j = passable(j);
                    if (j < 0)
                        return WITHHELD;
                }
                i = j;
                blank();
                first = false;
                const sep = separator();
                if (sep) {
                    i += sep;
                    next = true;
                }
                else if (i >= s.length)
                    return sub ?? '(empty)';
                continue;
            }
            const x = at(PLAIN, i);
            if (x === null) {
                if (s.startsWith('[[', i) && ends(i + 2))
                    return '[[';
                if (s[i] === '[' && ends(i + 1))
                    return '[';
                return WITHHELD;
            }
            const j = i + x.length;
            if (!ends(j))
                return WITHHELD; // the word goes on in a way this does not read
            i = j;
            blank();
            if (x === 'cd' && first) { // cd DIR && ...: the program is the next one's
                const d = passable(i);
                if (d > i) {
                    i = d;
                    blank();
                }
                for (let r = at(REDIR, i); r !== null; r = at(REDIR, i)) {
                    i += r.length;
                    if (!/&(?:\d+|-)$/.test(r)) {
                        const t = passable(i);
                        if (t <= i)
                            return 'cd';
                        i = t;
                    }
                    blank();
                }
                const sep = separator();
                if (!sep)
                    return 'cd';
                i += sep;
                next = true;
                continue;
            }
            // time is the keyword where a command starts, and right after the time keyword (bash's grammar accepts it there
            // too); after a wrapper that looks its next word up on PATH, command and exec are files there, not the builtins
            if (WRAPPERS.has(x) && (x !== 'time' || first || afterTime) && !(lookedUp && (x === 'command' || x === 'exec'))) {
                first = false;
                wrapped = true;
                lookedUp = LOOK_UP_ON_PATH.has(x);
                afterTime = x === 'time';
                if (x === 'time' && s.startsWith('-p', i) && ends(i + 2)) {
                    i += 2;
                    blank();
                }
                if (x === 'timeout') {
                    const d = at(/\d+(?:\.\d+)?[smhd]?/y, i);
                    if (d === null || !ends(i + d.length))
                        return i >= s.length || separator() ? x : WITHHELD;
                    i += d.length;
                    blank();
                }
                if (x === 'nice') {
                    const d = at(/-n[ \t]+-?\d+|-\d+/y, i);
                    if (d !== null && ends(i + d.length)) {
                        i += d.length;
                        blank();
                    }
                }
                if (x === 'env') {
                    if (s.startsWith('-i', i) && ends(i + 2)) {
                        i += 2;
                        blank();
                    }
                    for (let a = at(NAME_EQ, i); a !== null; a = at(NAME_EQ, i)) {
                        if (++words > 64)
                            return WITHHELD; // env's assignments count toward the limit
                        const e = passable(i + a.length, false);
                        if (e < 0)
                            return WITHHELD;
                        i = e;
                        blank();
                    }
                }
                // a redirection after a wrapper (or its options): the program comes after it, and this reader does not pass one
                if (s[i] === '<' || s[i] === '>' || s.startsWith('&>', i))
                    return WITHHELD;
                if (i >= s.length || separator() || '|&)'.includes(s[i]))
                    return x; // the wrapper alone: `env | grep x`
                if (s[i] === '-')
                    return WITHHELD; // an option it does not read
                continue;
            }
            if (x === 'function' || (/^\d+$/.test(x) && (s[j] === '<' || s[j] === '>')))
                return WITHHELD; // a definition; an fd
            if (/^\(\s*\)/.test(s.slice(i, i + 64)))
                return WITHHELD; // NAME () { ...: a definition
            return label(x.slice(x.lastIndexOf('/') + 1), WITHHELD);
        }
    }
    // after the 16th command, the head once more: when it reaches the end, the verb is what the end gives a shorter
    // command; anything else (a program, a 17th command) is past the limit
    head();
    return i >= s.length ? (sub ?? '(empty)') : WITHHELD;
}
const FILE_TOOLS = ['Read', 'Edit', 'Write', 'NotebookEdit'];
/** A short label for what a call did, read from its input; the input itself is never printed.
 *  Bash: see bashVerb. Read, Edit, Write, NotebookEdit: the file's extension, or its name when it has none (a path
 *  is cut at / and at \). Agent, Task: the subagent type. Skill: the skill. Else the tool's name. A value that is
 *  not a string, or not label-shaped, prints as (withheld). */
/** bashVerb, with a stack overflow in a regex on a huge input (millions of characters in one quoted word) read as
 *  "not understood": the verb is withheld and the rest of the file is still read. */
function safeBashVerb(command) {
    try {
        return bashVerb(command);
    }
    catch (e) {
        if (e instanceof RangeError)
            return WITHHELD;
        throw e;
    }
}
function verbOf(tool, input) {
    const inp = isRecord(input) ? input : {};
    if (tool === 'Bash') {
        const c = inp.command;
        return typeof c === 'string' ? safeBashVerb(c) : c === undefined || c === null ? '(empty)' : WITHHELD;
    }
    if (FILE_TOOLS.includes(tool)) {
        const p = inp.file_path ?? inp.notebook_path;
        if (p === undefined || p === null || p === '')
            return '(none)';
        if (typeof p !== 'string')
            return WITHHELD;
        const name = p.split(/[\\/]/).pop() || '';
        return label(extname(name) || name, '(none)', FILE_LABEL);
    }
    if (tool === 'Agent' || tool === 'Task')
        return label(inp.subagent_type, 'agent');
    if (tool === 'Skill')
        return label(inp.skill, 'skill');
    return label(tool, WITHHELD);
}
/** A failed call's error CLASS, by fixed rules over the result's FIRST line: a label, never the text. A hook block
 *  is recognised only in the harness's own format (PreToolUse:<tool> hook error: [<command>]: ...). The hook's name is
 *  the one word inside those brackets that ends in a script extension (.sh .bash .py .js .mjs .cjs .ts .rb .pl), cut at
 *  the extension, when that word stands where a command's script does: first, or right after an interpreter. None when
 *  two or more words end in an extension (one of them is an argument, and which is not certain), none when the one
 *  such word stands anywhere else (an argument, an option's value, an assignment), and none when the name is longer
 *  than 48 characters or fails the label rule. A bracket longer than 300 characters is a plain hook-block. An exit code
 *  is read only from a leading "Exit code N", before anything else, so a command's own output cannot change its class. */
const SCRIPT_EXTENSION = /\.(?:sh|bash|mjs|cjs|js|ts|py|rb|pl)$/;
/** The programs a hook's script may follow, as the bracket's first word (a path is cut to its last part). */
const INTERPRETER = /^(?:node(?:js)?|deno|bun|python[\d.]*|bash|sh|zsh|dash|ksh|ruby|perl|tsx|ts-node)$/;
/** Quotes, backquotes and punctuation that stand around a word in a command without being part of it. */
const AROUND = /^["'`(]+|["'`;)|&]+$/g;
function errorClass(text) {
    const first = (text.split('\n').find((l) => l.trim()) || '').slice(0, 400);
    const opening = /^PreToolUse:[\w.:-]* hook error: \[/.exec(first);
    if (opening) {
        const hook = /^([^\]]{0,300})\]/.exec(first.slice(opening[0].length));
        if (!hook)
            return 'hook-block';
        // every word that ends in a script extension counts, once the quotes and punctuation around it are taken off: one
        // is the hook's; with two or more, one of them is an argument, and which is not certain. The one such word names
        // the hook only where a command's script stands, after any leading env (with -i) and NAME=value words: as the
        // command itself, or right after an interpreter. Measured over every hook block in the transcripts at hand: 897
        // `bash <script>`, 2 `env NAME=value ... python3 <script>`, 67 with no script word. Anywhere else the word may
        // be an argument, an option's value or an assignment. The name must then be label-shaped and at most 48 characters.
        const words = hook[1].trim().split(/\s+/).map((w) => w.replace(AROUND, ''));
        const scripts = words.flatMap((w, i) => (SCRIPT_EXTENSION.test(w) ? [i] : []));
        const at = scripts.length === 1 ? scripts[0] : -1;
        const lastPart = (w) => w?.split(/[\\/]/).pop() ?? '';
        let k = 0;
        if (lastPart(words[k]) === 'env') {
            k++;
            if (words[k] === '-i')
                k++;
        }
        while (k < words.length && /^[A-Za-z_]\w*=/.test(words[k]))
            k++;
        const word = at === k || (at === k + 1 && INTERPRETER.test(lastPart(words[k]))) ? words[at] : undefined;
        const name = word ? /(?:^|[\\/])([\w.-]+)\.[a-z]+$/.exec(word)?.[1] : undefined;
        return name && FILE_LABEL.test(name) && name.length <= 48 ? `hook-block:${name}` : 'hook-block';
    }
    const ex = /^\s*Exit code (\d{1,3})\b/.exec(first);
    if (ex)
        return `exit-${ex[1]}`;
    if (/String to replace not found/.test(first))
        return 'no-anchor';
    if (/has not been read yet|must (?:first )?read/i.test(first))
        return 'not-read';
    if (/InputValidationError|invalid input/i.test(first))
        return 'bad-input';
    if (/denied|not permitted|permission/i.test(first))
        return 'denied';
    return 'other';
}
/** Content as one string: a string as it is; an array as its text blocks (and bare strings) joined by newlines. */
const flat = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (typeof x === 'string' ? x : typeof x?.text === 'string' ? x.text : '')).join('\n') : '');
/** Printed in place of a hash when the value, written as JSON, would pass JavaScript's limit on a string's length. */
const TOO_LARGE = '(too large)';
/** The parser skips a line nested deeper than 1,000 levels, so the stack is safe here. The length is not: JSON.stringify
 *  can write a value longer than its text in the file (1e20 is written as 21 digits), so a line under the size limit
 *  can still serialize past the string limit. That value prints as (too large), with a warning, and the rest of the
 *  file is read as usual. */
const jsonHash = (v) => {
    try {
        return h12(JSON.stringify(v) ?? '');
    }
    catch (e) {
        if (e instanceof RangeError)
            return TOO_LARGE;
        throw e;
    }
};
/** What a result's hash covers: its text, or, when it holds anything else (an image), the whole content as JSON. */
const outHash = (c) => (Array.isArray(c) && c.some((x) => isRecord(x) && x.type !== 'text') ? jsonHash(c) : h12(flat(c)));
const promptLen = (rec) => flat(rec?.message?.content).length;
/** The address prefix of a file, as every command gives it: the library's addressPrefix of its name (its first 8 code
 *  points; for a subagent's agent-<id>.jsonl, agent- and the 8 after it), the rule's one copy (S375's closure read,
 *  O9). */
const prefixOf = (file) => addressPrefix(basename(file));
/** One line per input turn and per tool call on the live path, in path order. A call whose result
 *  was never recorded has ok, r, out and n null. */
function skeletonOf(file, t) {
    const pre = prefixOf(file);
    const at = (n) => `${pre}:L${t.positions[n.index].line}`;
    const turns = turnsOf(t, repairedLivePath(t).path);
    const lines = [];
    for (let i = 0; i < turns.length; i++) {
        const turn = turns[i], ta = `${pre}:T${pad3(i + 1)}`;
        lines.push({ k: 'turn', a: at(turn.prompt), ta, ch: label(inputChannel(turn.prompt.record), 'none'), n: promptLen(turn.prompt.record) });
        for (const c of turn.toolCalls) {
            const answered = c.resultBlock !== undefined, rt = flat(c.resultBlock?.content);
            lines.push({ k: 'call', a: at(c.callNode), ta, tool: label(c.name, WITHHELD), verb: verbOf(c.name, c.input),
                in: jsonHash(c.input ?? {}), ok: answered ? !c.isError : null, ek: answered && c.isError ? errorClass(rt) : undefined,
                r: c.resultNode ? at(c.resultNode) : null, out: answered ? outHash(c.resultBlock?.content) : null, n: answered ? rt.length : null });
        }
    }
    return lines;
}
/** The skeleton's shapes, counted: what follows a failed call, and how many calls a chain of
 *  failures with one verb took to come good. Everything is counted within a turn. A call with no
 *  recorded result is neither a failure nor a success: it is counted as unanswered and leaves a
 *  chain as it was. */
function statsOf(file, lines) {
    const s = { session: prefixOf(file), turns: 0, prompts: 0, calls: 0, failures: 0, unanswered: 0, errorClasses: {}, retries: 0, detours: 0, maxHops: 0, hopsOver2: 0 };
    // A call issued in the same response as a failed call (its line is above the failure's result) was made before
    // the failure existed: it is neither a retry nor a detour of it, and it neither extends nor closes its chain.
    const lineOf = (addr) => (addr ? Number(addr.slice(addr.lastIndexOf(':L') + 2)) : NaN);
    let prev = null, run = 0, runVerb = null, lastFail = -1;
    for (const r of lines) {
        if (r.k === 'turn') {
            s.turns++;
            if (r.ch === 'typed' || r.ch === 'sdk' || r.ch === 'input')
                s.prompts++;
            prev = null;
            run = 0;
            runVerb = null;
            lastFail = -1;
            continue;
        }
        s.calls++;
        if (r.ok === null)
            s.unanswered++;
        if (r.ok === false) {
            const ek = r.ek ?? 'other';
            s.failures++;
            s.errorClasses[ek] = (s.errorClasses[ek] || 0) + 1;
        }
        const at = lineOf(r.a);
        if (prev && prev.ok === false && at > lineOf(prev.r)) {
            if (r.tool === prev.tool)
                s.retries++;
            else
                s.detours++;
        }
        if (r.ok === false) {
            if (!run || r.verb !== runVerb) {
                run = 1;
                runVerb = r.verb;
                lastFail = lineOf(r.r);
            }
            else if (at > lastFail) {
                run++;
                lastFail = lineOf(r.r);
            }
        }
        else if (r.ok === true && run && r.verb === runVerb && at > lastFail) {
            s.maxHops = Math.max(s.maxHops, run + 1);
            if (run + 1 > 2)
                s.hopsOver2++;
            run = 0;
            runVerb = null;
        }
        prev = r;
    }
    return s;
}
/** Records reachable from no root and no orphan: they sit on a parentUuid cycle, or below one. */
function cycleRecords(t) {
    const seen = new Set(), stack = [...t.roots, ...t.orphans];
    while (stack.length) {
        const n = stack.pop();
        if (seen.has(n))
            continue;
        seen.add(n);
        for (const c of n.children)
            stack.push(c);
    }
    return t.nodes.size - seen.size;
}
/** Why a file that parsed still has nothing to show, so a zero never reads as a clean result. */
function warningsFor(cmd, file, t, lines) {
    const large = lines.filter((l) => l.k === 'call' && (l.in === TOO_LARGE || l.out === TOO_LARGE)).length;
    return fileWarnings(cmd, file, t, lines.length === 0, large);
}
/** warningsFor's texts, for any command: `noTurn` when the live path holds no turn, `large` the calls with a value too
 *  large to hash (search hashes nothing: 0). */
function fileWarnings(cmd, file, t, noTurn, large) {
    const warnings = [];
    const consequence = cmd === 'stats' ? 'its counts are 0' : cmd === 'search' ? 'nothing in it is searched' : 'it adds no lines';
    const p = t.problems.length;
    if (p)
        warnings.push(`ltms ${cmd}: warning: '${file}': ${p} line${p === 1 ? '' : 's'} could not be read as a JSON object of at most 1,000 levels (first: line ${t.problems[0].line}) and ${p === 1 ? 'was' : 'were'} skipped.`);
    if (t.fileKind === 'empty')
        warnings.push(`ltms ${cmd}: warning: '${file}' holds no records, so ${consequence}.`);
    else if (t.fileKind === 'journal')
        warnings.push(`ltms ${cmd}: warning: '${file}' is a workflow journal (launched, started and result records only), not a conversation, so ${consequence}.`);
    else if (t.fileKind === 'unknown') {
        const types = [...new Set(t.records.map((r) => (r.type === undefined || r.type === null ? '(none)' : label(r.type, '(none)'))))].sort();
        const shown = types.slice(0, 6).join(', ') + (types.length > 6 ? `, and ${types.length - 6} more` : '');
        warnings.push(`ltms ${cmd}: warning: '${file}' has no conversation records (no record carries both uuid and parentUuid; record types found: ${shown}), so ${consequence}. Conversation transcripts are the <session>.jsonl files in ~/.claude/projects/<project>/ and the agent-<id>.jsonl files under <session>/subagents/.`);
    }
    else if (noTurn)
        warnings.push(`ltms ${cmd}: warning: '${file}' has conversation records but no turn on its live path, so ${consequence}.`);
    if (large)
        warnings.push(`ltms ${cmd}: warning: '${file}': ${large} call${large === 1 ? ' holds' : 's hold'} a value too large to write as JSON (it would pass JavaScript's limit on a string's length), ${cmd === 'stats' ? 'so it cannot be hashed (skeleton prints ' + TOO_LARGE + ' there)' : `so ${large === 1 ? 'its' : 'their'} in or out prints ${TOO_LARGE}`}.`);
    const g = t.stats.requestKeyGuessed;
    if (g)
        warnings.push(`ltms ${cmd}: warning: '${file}': ${g} assistant record${g === 1 ? ' carries' : 's carry'} neither a requestId nor a string message.id, so which records form one response was read from their parent links; a parallel call's turn may be misread.`);
    const c = t.fileKind === 'transcript' ? cycleRecords(t) : 0;
    if (c)
        warnings.push(`ltms ${cmd}: warning: '${file}': ${c} record${c === 1 ? '' : 's'} sit${c === 1 ? 's' : ''} on a parentUuid cycle or below one (following the parent links never reaches the start of the session), so the live path through ${c === 1 ? 'it' : 'them'} may be incomplete.`);
    return warnings;
}
function cannotRead(cmd, file, e) {
    const code = e?.code;
    if (code === 'ENOENT')
        return `ltms ${cmd}: cannot read '${file}': no such file or directory. Check the path. ${TRANSCRIPTS_HINT}`;
    if (code === 'EISDIR') {
        const all = WIN ? q(`${file.replace(/[\\/]+$/, '')}${sep}*.jsonl`) : `${q(file.replace(/\/+$/, ''))}/*.jsonl`; // on Windows ltms reads the * itself (givenPaths)
        return `ltms ${cmd}: '${file}' is a directory. Pass the .jsonl files inside it, e.g. ltms ${cmd}${dashFor([file])} ${all}`;
    }
    if (code === 'EACCES' || code === 'EPERM')
        return `ltms ${cmd}: cannot read '${file}': permission denied. Check its permissions with: ${WIN ? `icacls ${windowsPath(file)}` : `ls -l${dashFor([file])} ${q(file)}`}`;
    if (code === 'ERR_STRING_TOO_LONG')
        return `ltms ${cmd}: cannot read '${file}': the file is too large to load as one string (the limit is about 512 MB).`;
    // Node's own words hold the path as given, raw: its controls escaped as the path's are, so a newline cannot split the
    // line (S375's known issue O15, its part (b), S376)
    return `ltms ${cmd}: cannot read '${file}': ${escapeControls(e?.message ?? String(e))}`;
}
function readVersion() {
    return String(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
}
function printVersion() {
    try {
        out(readVersion() + '\n');
        return 0;
    }
    catch (e) {
        err(`ltms: cannot read the version from package.json next to this program: ${e?.message ?? String(e)}`);
        return 1;
    }
}
/** An internal error by its kind and by the place in ltms's own code where it was raised, never by its message: a
 *  message can quote the value that caused it, and so could a future bug's, with the transcript's text in it. The stack
 *  opens with "<name>: <message>", and a message can run over several lines shaped like frames: only what follows that
 *  header is read as the stack, and only ltms's own files are named. Anything else gives the kind alone. */
function internalError(e) {
    if (!(e instanceof Error))
        return 'Error';
    const kind = LABEL.test(e.name) ? e.name : 'Error';
    const head = e.message ? `${e.name}: ${e.message}` : e.name;
    const stack = typeof e.stack === 'string' && e.stack.startsWith(head) ? e.stack.slice(head.length) : '';
    const frame = stack.split('\n').map((l) => /^\s+at .*?([^()\s/\\]+\.js):(\d+):\d+\)?$/.exec(l)).find((m) => m !== null && /^(?:cli|parser|pin|records|search|session|shapes|shell|sieve-cache)\.js$/.test(m[1]));
    return frame ? `${kind} at ${frame[1]}:${frame[2]}` : kind;
}
/** Why the current directory has no path to go by, when process.cwd() throws: it no longer exists, or it does and the
 *  system does not give its path (a Mac's terminal may not read every folder; a path can be longer than the call takes). */
const noCwd = (e) => {
    const code = e?.code;
    return code === 'ENOENT' ? { why: 'the current directory no longer exists', goTo: 'a directory that exists' }
        : { why: `the system does not give the current directory's path (${code ?? 'no code'})`, goTo: 'another directory' };
};
/** What a command says of an error outside any one file, and the status it exits with. A current directory without a path,
 *  which Node says when a relative path is resolved (process.cwd(), its call uv_cwd), is the user's to mend; any other is a
 *  bug in ltms, named by its kind and its place, never by its message. `left`: what such a stop leaves. */
function stoppedBy(cmd, e, left = 'anything printed before it is incomplete') {
    if (e?.syscall === 'uv_cwd') {
        const { why, goTo } = noCwd(e);
        err(`ltms ${cmd}: ${why}, so a relative path cannot be read: go to ${goTo}, or give absolute paths.`);
        return 2;
    }
    err(`ltms ${cmd}: stopped with an internal error (${internalError(e)}). This is ${A_BUG}; ${left}.`);
    return 1;
}
/** Two paths that name one place: on Windows without case, as its disks read them; on macOS too when they lead to one file
 *  (its device and inode), since a disk there can tell case apart. */
function samePath(a, b) {
    const x = resolve(a), y = resolve(b);
    if (x === y)
        return true;
    if (!(WIN || MAC) || x.toLowerCase() !== y.toLowerCase())
        return false;
    if (WIN)
        return true;
    try {
        const s = lstatSync(x, { bigint: true }), t = lstatSync(y, { bigint: true });
        return s.dev === t.dev && s.ino === t.ino;
    }
    catch {
        return false;
    }
}
/** Files that get one address prefix cannot be told apart in one run's output: say so, naming them. */
function prefixCollisions(cmd, files) {
    const byPrefix = new Map();
    for (const f of files) {
        const p = prefixOf(f), l = byPrefix.get(p) ?? [];
        if (!l.some((x) => samePath(x, f)))
            l.push(f); // the same file twice is not a collision
        byPrefix.set(p, l);
    }
    const warnings = [];
    for (const [p, l] of byPrefix) {
        if (l.length < 2)
            continue;
        const names = l.slice(0, 4).map((f) => `'${f}'`), more = l.length - names.length;
        const list = more ? `${names.join(', ')} and ${more} more` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
        warnings.push(`ltms ${cmd}: warning: ${list} share the address prefix '${p}', so their lines cannot be told apart in this run's output; run them separately.`);
    }
    return warnings;
}
const out = (s) => { if (s)
    process.stdout.write(s); };
const err = (s) => { process.stderr.write(s.endsWith('\n') ? s : s + '\n'); };
/** The errors by which a write to stdout says that its reader has gone: EPIPE; on Windows EOF as well; and on macOS,
 *  when stdout is a socket (as Node gives a child it starts), at times ENOTCONN (measured at GitHub's macOS machines,
 *  S423: 44 of 9,600 runs whose reader left; none of 804 on Linux or Windows) and, by libuv's own note (src/unix/stream.c), a
 *  race of the kernel it hands on as ECONNRESET, and a write of our own as EPROTOTYPE. */
const READER_GONE = new Set(['EPIPE', 'EOF', 'ENOTCONN', 'ECONNRESET', 'EPROTOTYPE']);
/** Set once outParts has said what it could not write: the stdout error handler (at the end of this file) then exits
 *  with the status set, adding no message of its own. */
let outCutSaid = false;
/** stdout for output that must arrive whole (shapes' report and its --unlisted list): the parts are written in order,
 *  and `done` is called once, after the last part was written (null), or with the error that stopped the first part
 *  that failed (EPIPE: the reader stopped before the end; ENOSPC: a full disk) and the number of parts written before
 *  it. A failure sets the exit status to 1; `done` says what was cut (S374's closure read, U9). */
function outParts(parts, done) {
    let written = 0, over = false;
    for (const part of parts) {
        process.stdout.write(part, (e) => {
            if (over)
                return;
            if (e) {
                over = true;
                outCutSaid = true;
                process.exitCode = 1;
                done(e, written);
                return;
            }
            if (++written === parts.length) {
                over = true;
                done(null, written);
            }
        });
    }
    if (!parts.length)
        done(null, 0);
}
/** The skeleton is written in chunks, never joined whole: millions of call lines can pass JavaScript's limit on a
 *  string's length even when the file itself could be read. */
function writeSkeleton(lines) {
    for (let i = 0; i < lines.length; i += 10000)
        out(lines.slice(i, i + 10000).map((l) => JSON.stringify(l) + '\n').join(''));
}
// ---- search ---------------------------------------------------------------------------------
// The query first, then the paths. A file named is read whatever its name; under a directory, every *.jsonl at any
// depth, the paths found sorted by UTF-16 code units, each file once (by its real path). A symbolic link named is
// followed; links met under a directory are counted, not followed. The hits are held until the scan ends, then
// written: the coverage line first, then the files newest first, each with its matching turns, at most --max turns in
// all. No line holds a record's text: addresses, key names, offsets, and the query's own terms.
/** A backslash, built: a typed backslash-u escape in this file could be turned into the character it names. */
const BS = String.fromCharCode(92);
const cp = (...c) => String.fromCodePoint(...c);
/** A file larger than this fraction of the heap limit is not read: a file takes up to about 9 times its size in
 *  memory (README, What it reads), and running out of memory cannot be caught, so it would end the whole search. */
const SEARCH_HEAP_SHARE = 10;
/** The one-line command that prints a window of 600 characters around a hit's match: path, line, field, at. At a key
 *  of field printed (withheld), it prints instead the keys there whose value leads, along the rest of field, to a string
 *  longer than at (K: an object's keys; s: whether the steps of field from i lead to such a string), to put one in.
 *  Where field leads to no string, it prints `not a string here`, and to one too short, `at is past the end of this
 *  field`, never an empty line or a stack trace. No single quote inside: the shell's quotes hold it.
 *  (node -e has the REPL's modules, fs among them, without an import.) */
const SEARCH_WINDOW = `node -e 'const [p,l,f,a]=process.argv.slice(1),F=JSON.parse(f),K=v=>v!==null&&typeof v=="object"?Object.keys(v):[],s=(v,i)=>i<F.length?F[i]=="(withheld)"?K(v).some(x=>s(v[x],i+1)):s(v?.[F[i]],i+1):typeof v=="string"&&v.length>a;let v=JSON.parse(fs.readFileSync(p,"utf8").split("${BS}n")[l-1]),w;for(const [i,k] of F.entries()){if(k=="(withheld)"){w=K(v).filter(x=>s(v[x],i+1));break}v=v?.[k]}console.log(w?"keys here: "+JSON.stringify(w):typeof v!="string"?"not a string here":a>=v.length?"at is past the end of this field":v.slice(Math.max(0,a-300),+a+300))'`;
/** A file's latest timestamp is printed only when it looks like one (ISO 8601, as Claude Code writes it): the
 *  parser takes any string from a record's timestamp, and anything else could carry text. It prints (withheld). */
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
/** A timestamp as a time, or NaN: ISO 8601 in shape AND a real time (month 13 is not). One rule for printing and
 *  sorting, so that a line never shows a date and sorts with the undated. */
const timeOf = (v) => (v !== null && ISO_TIME.test(v) ? Date.parse(v) : NaN);
const isoOrWithheld = (v) => (v === null ? null : Number.isNaN(timeOf(v)) ? WITHHELD : v);
const KINDS_TEXT = `${SEARCH_KINDS.join(', ')}, or all`;
const SEARCH_OPTIONS = '--kind <list>, --substring, --max <n>, --skip <n>, --count, --oldest, --cache and --no-cache';
/** For the scripts whose words take attached letters: a word, and a longer word holding it that words mode does not
 *  find (Hebrew: house, and the house; Arabic: book, and the book; Korean: school, and at school). */
const CLITIC_EXAMPLE = {
    Hebrew: [cp(0x5d1, 0x5d9, 0x5ea), cp(0x5d5, 0x5d4, 0x5d1, 0x5d9, 0x5ea)],
    Arabic: [cp(0x643, 0x62a, 0x627, 0x628), cp(0x648, 0x627, 0x644, 0x643, 0x62a, 0x627, 0x628)],
    Hangul: [cp(0xd559, 0xad50), cp(0xd559, 0xad50, 0xc5d0, 0xc11c)],
};
const SEARCH_HELP = help(`ltms search <query> <path>...

Finds the turns of Claude Code transcripts that hold every word of the
query, and prints where they are: addresses, key paths and offsets, never
the text.

The query comes first, as ONE quoted argument; the paths follow:
  ltms search 'compaction summary' ~/.claude/projects/-home-me-my-app
Its words are ANDed over a turn: each must be somewhere in it. A phrase in
"..." (or curly quotes) must stand in one field, its words adjacent and in
order, and so must a word that reads as several (node:sqlite, 2.1.314). A
path is a transcript, or a directory: every .jsonl under it, at any depth.

A project's transcripts are in ~/.claude/projects/, in a folder named after
the project's directory: its path with every character other than A-Z, a-z
and 0-9 written as - (/home/me/my.app: ~/.claude/projects/-home-me-my-app).
A name longer than 200 characters is cut and given a hash: ls
~/.claude/projects lists the folders.

The first line printed is the coverage: what was searched, what was not,
and how many turns matched. Then, newest session first, a line for each
file with a hit, followed by its matching turns, one line per turn: at most
--max turns in all (20 unless set), after the first --skip. left counts the
matching turns after the ones printed, and next is the command that prints
the next ones. stderr holds the notices about the query, the warnings, and
one closing line with the totals.

A hit names each record of the turn that holds a word of the query, with
the kind of its text, the key path of the first field of that kind that
holds a word (field) and the UTF-16 offset of the first match in it (at).
A record can be hundreds of KB: print a window of 600 characters around the
match instead (the file's path, the line number after :L in the record's
address, field, at):
  ${SEARCH_WINDOW} <path> 22 '["message","content",0,"text"]' 1234
Where field holds (withheld), it prints instead the keys at that place whose
value leads to a string longer than at: put one in its place, and run it
again. It prints not a string here where field leads to no string, and at is
past the end of this field where that string is no longer than at.

--kind <list>   the kinds of text searched, separated by commas (or
                --kind=<list>): input (a prompt, on any channel, and a
                prompt queued while the model worked), summary (a
                compaction summary), reply, thinking, call (a tool's input),
                result (a tool's output), system (hook and API-error text),
                meta (other user text: command output, caveats, the
                harness's notes), attachment (the harness's attachments),
                or all. Without it: all but meta and attachment, which hold
                the harness's own text (system prompt, skill listings,
                reminders) and would match most sessions.
--substring     find each term inside longer words too, after the same
                folding (cat also finds concatenate)
--max <n>       the turns printed (default 20; 0 prints every one; a whole
                number from 0 to ${Number.MAX_SAFE_INTEGER})
--skip <n>      the matching turns passed over before printing (default 0;
                a whole number from 0 to ${Number.MAX_SAFE_INTEGER}): next gives it,
                to print the ones after those printed
--count         print the coverage line only
--oldest        oldest sessions first
--cache         keep a sieve of each file read, and answer from the sieves
                kept where they can (below); LTMS_CACHE=1 in the
                environment does the same for every search
--no-cache      no sieve, whatever LTMS_CACHE says: every file is read

What is folded, in the query and in the text: case, accents and other
marks (Hebrew and Arabic points too), compatibility forms (full-width
letters, ligatures), final sigma; JSON escapes in a string (${BS}n, ${BS}u0041) are
read decoded too. A word is a run of letters and digits, and a change of
script inside one cuts it (a Hebrew prefix letter glued to a Latin word is
a word of its own). Chinese, Japanese, Thai, Lao, Khmer and Myanmar are cut
into the dictionary words of Node's Intl.Segmenter. Nothing else: no stems
and no prefixes. A Hebrew, Arabic or Korean word with letters attached is
another word, and a notice gives the --substring command.

Time, measured on one machine: 0.40 to 0.46 s for 18.9 MB of transcripts
(35 files), 2.8 to 3.2 s for 189 MB (350 files): 40 to 65 MB a second. At
that rate 6 GB would take 1.5 to 2.5 minutes, around the Bash tool's
default timeout of 2 minutes: search the project's own folder, or give the
command a longer timeout.

The sieves (--cache, or LTMS_CACHE=1; experimental): each file read under a
directory given gets a sieve, kept in $XDG_CACHE_HOME/ltms/sieves (else
~/.cache/ltms/sieves): the counts the coverage line takes from it, and
which words and which runs of up to 3 characters (UTF-16 code units) its
text holds, each by kind, as bits. It keeps no text as written, but it
tells whether a word or a short run is in its file, and short ASCII text
can be pieced back from it: keep it as private as the transcripts (it is
made 0700, its files 0600). A later search answers a file from its sieve,
without opening it, when the sieve shows that some term is in no kind
searched; any other file is read as without one. So the output is the same,
the time and the closing line's sentence on the sieves aside. A sieve is
used only while its file is unchanged (the same size, times and inode), and
only by the node that kept it: its versions, its ICU files and its reading
of a fixed text must be the same, since another runtime can read the same
text into other words; after an upgrade every file is read again, once, and
its sieve kept anew. A file that changed while it was read gets none, and
so does a file modified in the last five minutes (a session still running):
it is read at every search. The first search with --cache reads every file
and is slower (it builds the sieves). A sieve is removed 30 days after it
was kept, also when its file is gone (a file still searched gets a new
one), and rm -r of the directory the closing line names removes them all.
On Windows no sieve is kept. Files named on the command line are always
read.

The coverage line:
  k             "coverage"
  query         the terms searched for, as typed (a hit's w indexes it)
  mode          "words", or "substring" (each term is also found inside
                longer words: cat finds concatenate)
  kinds         the kinds of text searched
  kindsOff      the kinds left out
  files         given: path arguments. found: the files named, and the
                .jsonl files under the directories named, each file once;
                each path that does not exist; and each directory that
                could not be read. read: found minus failed
                (notConversation included). failed: what could not be read,
                as reported on stderr. notConversation: files read that hold
                no turn (empty, a workflow journal, no conversation records,
                or no turn on the live path). symlinks: links met under the
                directories, not followed
  turns         the turns in the files read (skeleton's turns)
  records       the records of those turns that were searched
  notSearched   in records, unless named: offPath (rewound branches),
                toolUseResult (the harness's copy of a result), wireInputs
                (a call's input as the model wrote it), redactedThinking (in
                blocks), sidecars (records outside the conversation), images
                (in blocks), spilled (results written to a file: their
                preview is searched), replays (records written again),
                beforeFirstTurn (records of a file with no turn),
                unreadableLines (in lines), kindsOff (records whose only
                text is of kinds left out). records + offPath + replays +
                beforeFirstTurn + sidecars + kindsOff = the records in the
                files read; toolUseResult, wireInputs, redactedThinking,
                images and spilled are counted over the turns' records,
                searched or not
  hits          files, turns and records with a hit; byKind: for each kind
                searched, the matching turns with that kind of text in a hit
  shown         skipped: the matching turns passed over (--skip); turns: the
                turns printed; order: "newest" or "oldest"
  left          the matching turns after the ones printed
  next          the command that prints the next ones: this search with
                --skip past those printed, and the same --max; null when
                none is left
  segmenter     "icu", or "no-dictionary" when this Node's Intl.Segmenter
                does not cut Chinese and Thai into words (such a run is then
                one word, and a notice says so)
  gapScripts    only for a query holding Hebrew, Arabic, Hangul, Han,
                Hiragana, Katakana, Thai, Lao, Khmer or Myanmar letters: that
                script's letters in the text searched
  ms            the time the search took, in milliseconds

A file line, before its hits:
  k             "file"
  f             the file's number: 1, 2, ... in the order printed
  p             its address prefix, as skeleton's
  path          its path
  last          the latest timestamp of its records (null when none;
                (withheld) when it is not an ISO 8601 time)

A hit line, one per matching turn, in the order of its file's turns:
  k             "hit"
  f             the number of its file's line
  ta            the turn, as skeleton numbers it: <prefix>:T001, T002, ...
  ch            the channel of the turn's prompt, as skeleton's ch
  at            one entry per record and kind of text holding a term, in
                line order: a (the record's address), kind, field (the key
                path of the first field of that kind holding a term: key
                names, down to a tool's parameter and a system or
                attachment record's own keys, each one passing the label
                rule or printed (withheld); a key below them is (withheld);
                and array indices), at (the UTF-16 offset of the
                first match in that field's string, as JSON reads it), w
                (the terms found in that record's text of that kind, in any
                of its fields, as indices into query)

Exit status: 0 when every file was read (no hit is still 0), 1 when a file
or a directory could not be read or was too large, 2 on a usage error.
`);
/** shell.ts's rules for the words of a printed command, for this platform: a word quoted; a word as it is when the shell
 *  reads it as itself, else quoted; and the -- that goes before words that start with '-'. */
const quoted = (s) => quotedWord(s);
const shellWord = (s) => wordOf(s);
const dashFor = (words) => dashAmong(words);
/** The query as a word of a printed command. Git Bash hands a program a word in which it reads a POSIX path as a Windows
 *  one, in quotes too ('/compact' as <Git's folder>/compact), and the search would find nothing: on Windows a query that
 *  holds a / gets a space first, which changes none of its terms and which Git Bash leaves alone. */
const queryWord = (query) => quoted(WIN && query.includes('/') && !query.startsWith(' ') ? ` ${query}` : query);
/** The search command for these settings, with `extra` options, the query quoted, and the paths given (or `paths`). */
function searchCommand(s, extra, paths = s.given) {
    const searched = SEARCH_KINDS.filter((k) => s.kinds.has(k));
    // on Windows --kind once for each kind: PowerShell reads a comma as a list, and hands it to ltms as one word with blanks
    const kinds = !s.kindsGiven ? '' : searched.length === SEARCH_KINDS.length ? ' --kind all' : WIN ? searched.map((k) => ` --kind ${k}`).join('') : ` --kind ${searched.join(',')}`;
    const dash = dashFor([s.query, ...paths]);
    return `ltms search${s.substring ? ' --substring' : ''}${kinds}${s.oldest ? ' --oldest' : ''}${extra}${dash} ${queryWord(s.query)} ${paths.map(shellWord).join(' ')}`.trimEnd();
}
/** "a", "a and b", "a, b and c". */
const listed = (xs, and = 'and') => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${and} ${xs[xs.length - 1]}`);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/** <config>/projects, where <config> is $CLAUDE_CONFIG_DIR or ~/.claude: as a command line writes it, and as a path; and
 *  a folder in it as a command line writes it. On Windows the path is written out, in one quoted word: Git Bash's ~ can be
 *  another directory than Node's home (a home on a network drive), and PowerShell ends a word at its closing quote. */
function projectsDir() {
    const config = claudeConfigDir(); // the rule's one copy, in pin.ts
    const raw = pathIn(config.path, 'projects'), base = config.fromEnv || WIN ? shellWord(raw) : '~/.claude/projects';
    return { base, raw, folderIn: (name) => (WIN ? quoted(`${raw}${sep}${name}`) : `${base}/${name}`) };
}
/** The current directory's project folder, by Claude Code's rule: under <config>/projects, the directory's path with
 *  every UTF-16 unit outside A-Z, a-z and 0-9 written as '-'. A name longer than 200 characters is cut and given a
 *  hash, which is not computed here. `why` alone when the current directory has no path to go by (noCwd). */
function projectFolder() {
    let cwd;
    try {
        cwd = process.cwd();
    }
    catch (e) {
        return { why: noCwd(e).why };
    }
    const name = cwd.replace(/[^A-Za-z0-9]/g, '-'), { raw, folderIn } = projectsDir();
    return { folder: folderIn(name), real: join(raw, name), long: name.length > 200 };
}
const isDirectory = (path) => { try {
    return statSync(path).isDirectory();
}
catch {
    return false;
} };
/** ' --' when the projects directory, as a command line writes it, would be read as an option: a relative
 *  $CLAUDE_CONFIG_DIR that starts with '-'. */
const projectsDash = () => dashFor([projectsDir().raw]);
/** The message for a command given no path (search, after its query; index): the next command, with this directory's
 *  project folder when it exists. */
function noPathMessage(cmd, query) {
    const p = projectFolder(), { base, raw, folderIn } = projectsDir(), lead = projectsDash();
    const words = query === undefined ? [] : [query];
    const run = `ltms ${cmd}${dashFor(words) || lead}${words.map((w) => ` ${queryWord(w)}`).join('')}`, ls = WIN ? `ls -l ${windowsPath(raw)}` : `ls${lead} ${base}`; // on Windows -l: PowerShell's -LiteralPath
    const head = `ltms ${cmd}: no path given. Give the transcripts' folder or files${query === undefined ? '' : ' after the query'}`;
    if ('why' in p)
        return `${head}. ${p.why[0].toUpperCase()}${p.why.slice(1)}, so its project folder cannot be named; ${ls} lists the project folders: ${run} ${folderIn('<folder>')}`;
    if (p.long)
        return `${head}. This directory's path is longer than 200 characters, so Claude Code cuts its folder's name and adds a hash: find the folder with ${ls}, then run ${run} ${folderIn('<folder>')}`;
    if (isDirectory(p.real))
        return `${head}; this directory's project folder is ${p.folder}: ${run} ${p.folder}`;
    return `${head}. This directory's project folder would be ${p.folder}, which does not exist; ${ls} lists the project folders: ${run} ${folderIn('<folder>')}`;
}
/** A path argument that names nothing (statSync: ENOENT or ENOTDIR). */
function missing(path) {
    try {
        statSync(path);
        return false;
    }
    catch (e) {
        const c = e?.code;
        return c === 'ENOENT' || c === 'ENOTDIR';
    }
}
/** An argument, as it was given, that names something as a path: on Windows also by the ~ or the * in it (givenPaths). */
const namesPath = (s) => givenPaths([s]).some((p) => !missing(p));
const looksLikePath = (s) => /[\\/]/.test(s) || s.endsWith('.jsonl') || s === '.' || s === '..';
/** A missing path argument shaped like a word: no / and not ending in .jsonl. */
const wordNotPath = (s) => !/[\\/]/.test(s) && !s.endsWith('.jsonl') && !namesPath(s);
/** The query names an existing path, and looks like one: it holds a / or ends in .jsonl, or is . or .. */
const queryNamesPath = (query) => looksLikePath(query) && namesPath(query);
/** The query and the paths (as they were given) in the wrong order: a path argument names nothing and looks like a word;
 *  or the query names an existing path (queryNamesPath) and no path argument names one, so the query was left out. Null
 *  when neither: a query that names a path, with a path argument that exists, is searched (with a notice). */
function misorder(query, paths) {
    const queryIsPath = queryNamesPath(query);
    const words = paths.filter(wordNotPath);
    if (!words.length && !(queryIsPath && !paths.some(namesPath)))
        return null;
    const given = `Read as the query: '${query}'${!queryIsPath ? '' : missing(query) ? ', which names an existing path' : ', which is an existing path'}; as paths: ${paths.length ? paths.map((p) => `'${p}'${words.includes(p) ? ' (no such file or directory)' : ''}`).join(', ') : 'none'}.`;
    const intended = [...(queryIsPath ? [] : [query]), ...words];
    const rest = [...(queryIsPath ? [query] : []), ...paths.filter((p) => !words.includes(p))];
    const example = `ltms search${dashFor([intended.join(' '), ...rest])} ${intended.length ? queryWord(intended.join(' ')) : "'<query>'"} ${rest.length ? rest.map(shellWord).join(' ') : '<path>...'}`;
    return `ltms search: the query comes first, as one quoted argument, then the paths. ${given} ${intended.length ? `If the query is '${intended.join(' ')}'` : 'For example'}: ${example}`;
}
/** The value of search's and index's --max and --skip: a whole number a double holds exactly, from 0 to 2^53 - 1, else
 *  null. Past it, Number() would round it, and the count applied and printed would not be the one given
 *  (9007199254740993 read as 9007199254740992): the rule shapes' --floor takes (S375's known issue k7). */
const wholeNumberOf = (v) => (/^\d+$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : null);
/** search's arguments, or the exit status of a usage error already reported (or of --help, --version). */
function readSearchArgs(args) {
    const usage = (m) => { err(`ltms search: ${m}`); return 2; };
    const positional = [];
    const kinds = new Set();
    const envCache = process.env.LTMS_CACHE;
    let kindsGiven = false, substring = false, count = false, oldest = false, cache = envCache === '1', max = 20, skip = 0, ended = false;
    let cacheFlag = null;
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (!ended && a === '--') {
            ended = true;
            continue;
        }
        if (ended || !a.startsWith('-')) {
            positional.push(a);
            continue;
        }
        if (a === '--help' || a === '-h') {
            out(SEARCH_HELP);
            return 0;
        }
        if (a === '--version' || a === '-v')
            return printVersion();
        if (a === '-')
            return usage(`reading from standard input ('-') is not supported. Give the transcripts' folder or files after the query, e.g. ltms search 'compaction summary' ~/.claude/projects/<project>`);
        const eq = a.indexOf('='), name = eq < 0 ? a : a.slice(0, eq);
        if (name === '--kind' || name === '--max' || name === '--skip') {
            let v;
            if (eq >= 0)
                v = a.slice(eq + 1);
            else if (i + 1 < args.length)
                v = args[++i];
            else
                return usage(name === '--kind' ? `--kind needs a list of kinds after it: ${KINDS_TEXT} (e.g. --kind input,reply).` : name === '--max' ? '--max needs a number after it: the turns to print (0 prints every one).' : '--skip needs a number after it: the matching turns to pass over before printing.');
            if (name === '--max') {
                const n = wholeNumberOf(v);
                if (n === null)
                    return usage(`--max takes a whole number of turns to print, from 0 to ${Number.MAX_SAFE_INTEGER} (0 prints every one); '${v}' is not one.`);
                max = n;
                continue;
            }
            if (name === '--skip') {
                const n = wholeNumberOf(v);
                if (n === null)
                    return usage(`--skip takes a whole number of matching turns to pass over before printing, from 0 to ${Number.MAX_SAFE_INTEGER}; '${v}' is not one.`);
                skip = n;
                continue;
            }
            const names = v.split(WIN ? /[,\s]+/ : ',').map((x) => x.trim()).filter((x) => x !== ''); // on Windows blanks too: what PowerShell makes of input,reply
            if (!names.length)
                return usage(`--kind '${v}' names no kind. The kinds are ${KINDS_TEXT}.`);
            for (const k of names) {
                if (k === 'all') {
                    for (const x of SEARCH_KINDS)
                        kinds.add(x);
                    continue;
                }
                if (!SEARCH_KINDS.includes(k))
                    return usage(`unknown kind '${k}'${names.length > 1 ? ` in --kind '${v}'` : ''}. The kinds are ${KINDS_TEXT}.`);
                kinds.add(k);
            }
            kindsGiven = true;
            continue;
        }
        if (a === '--substring') {
            substring = true;
            continue;
        }
        if (a === '--count') {
            count = true;
            continue;
        }
        if (a === '--oldest') {
            oldest = true;
            continue;
        }
        if (a === '--cache' || a === '--no-cache') {
            if (cacheFlag !== null && cacheFlag !== (a === '--cache'))
                return usage('--cache and --no-cache are both given: give one.');
            cacheFlag = a === '--cache';
            continue;
        }
        if (name === '--substring' || name === '--count' || name === '--oldest' || name === '--cache' || name === '--no-cache')
            return usage(`${name} takes no value; '${a}' gives it one.`);
        return usage(`unknown option '${a}'. The options are ${SEARCH_OPTIONS}; ${WIN ? `put '--', in quotes, before a query that starts with '-', itself in quotes, and ${dashed('a path')}` : dashed('a query or a path')}.`);
    }
    if (!positional.length) {
        const p = projectFolder(), folder = !('why' in p) && !p.long && isDirectory(p.real) ? p.folder : projectsDir().folderIn('<project>');
        return usage(`no query given. The query comes first, as one quoted argument, then the transcripts' folder or files: ltms search${projectsDash()} 'compaction summary' ${folder}`);
    }
    const [query, ...given] = positional;
    const wrong = misorder(query, given);
    if (wrong) {
        err(wrong);
        return 2;
    }
    if (!given.length) {
        err(noPathMessage('search', query));
        return 2;
    }
    if (cacheFlag !== null)
        cache = cacheFlag;
    // a value read as neither on nor off is said, not passed over (S366 review B8)
    else if (envCache !== undefined && envCache !== '' && envCache !== '0' && envCache !== '1') {
        err(`ltms search: notice: LTMS_CACHE is ${JSON.stringify(envCache.slice(0, 40))}, not 1 or 0: no sieve is kept or used (LTMS_CACHE=1 keeps and uses them).`);
    }
    return { query, paths: givenPaths(given), given, kinds: kindsGiven ? kinds : new Set(SEARCH_DEFAULT_KINDS), kindsGiven, substring, max, skip, count, oldest, cache, queryIsPath: queryNamesPath(query) };
}
/** The notices about the query, before the scan: terms dropped, an unclosed quote, the scripts whose words this search
 *  can miss (with the --substring command), and a Segmenter without dictionaries. */
function searchNotices(q, s) {
    const notes = [];
    if (s.queryIsPath)
        notes.push(`ltms search: notice: the query '${s.query}' ${missing(s.query) ? 'also names' : 'is also'} an existing path; it is searched for, in the paths after it. If it was meant as a path, the query comes first: ltms search${dashFor([s.query, ...s.given])} '<query>' ${[s.query, ...s.given].map(shellWord).join(' ')}`);
    for (const d of q.dropped)
        notes.push(`ltms search: notice: the query's term '${d}' has no letter or digit, so it is left out.`);
    if (q.unbalanced)
        notes.push(`ltms search: notice: a quote in the query '${s.query}' is not closed, so its phrase runs to the end of the query.`);
    const termsIn = (scripts) => q.terms.filter((t) => t.gapScripts.some((x) => scripts.includes(x)));
    const echo = (scripts) => {
        const ts = termsIn(scripts);
        return { words: listed(ts.map((t) => `'${t.text}'`)), is: ts.length === 1 ? 'is' : 'are', them: ts.length === 1 ? 'it' : 'them' };
    };
    const substring = searchCommand({ ...s, substring: true }, '');
    if (q.mode === 'substring') {
        // its cost, for every query: every term is found inside longer words too
        notes.push(`ltms search: notice: --substring finds ${listed(q.terms.map((t) => `'${t.text}'`))} inside longer words too, so it also finds words that only contain ${q.terms.length === 1 ? 'it' : 'them'} (as cat finds concatenate).`);
        return notes;
    }
    const clitics = q.gapScripts.filter((x) => SEARCH_GAP_SCRIPTS[x] === 'clitics');
    const spaceless = q.gapScripts.filter((x) => SEARCH_GAP_SCRIPTS[x] === 'spaceless');
    if (clitics.length) {
        const e = echo(clitics);
        const examples = clitics.map((x) => `${CLITIC_EXAMPLE[x][0]} does not find ${CLITIC_EXAMPLE[x][1]}`);
        notes.push(`ltms search: notice: ${e.words} ${e.is} in the ${listed(clitics)} script${clitics.length > 1 ? 's' : ''}, whose words take letters attached before or after them, and words mode finds whole words only: for example, ${listed(examples)}. To find ${e.them} inside longer words too: ${substring}`);
    }
    if (spaceless.length) {
        const e = echo(spaceless);
        const how = q.segmenter === 'icu'
            ? "a word in the dictionary of this Node's Intl.Segmenter is found, an inflected or compound form of it may not be"
            : "this Node's Intl.Segmenter has no dictionary for them, so a run of such text is read as one word, and only a whole run is found";
        notes.push(`ltms search: notice: ${e.words} ${e.is} in the ${listed(spaceless)} script${spaceless.length > 1 ? 's' : ''}, written without spaces between words: ${how}. To find ${e.them} inside any run of text: ${substring}`);
    }
    else if (q.segmenter === 'no-dictionary') {
        notes.push("ltms search: notice: this Node's Intl.Segmenter does not cut Chinese and Thai into words (it has no dictionary for them), so a run of Chinese, Japanese, Thai, Lao, Khmer or Myanmar text is read as one word: only a whole run is found, and --substring finds a word inside one.");
    }
    return notes;
}
/** A name's bytes as text: printable ASCII as it is, every other byte (and the backslash) as backslash, x and two hex
 *  digits. */
const escapedName = (b) => [...b].map((x) => (x >= 0x20 && x < 0x7f && x !== 0x5c ? String.fromCharCode(x) : `${BS}x${x.toString(16).padStart(2, '0')}`)).join('');
/** The end of the message on a name that is not UTF-8: the command that shows it. On Windows, where a name is UTF-16 and
 *  one that is not whole gives such bytes, Git Bash's ls -l and PowerShell's (-LiteralPath) both list it. */
const showsNames = (d) => (WIN ? `ls -l ${windowsPath(d)} lists it` : `ls -b${dashFor([d])} ${q(d)} shows the name`);
/** A directory's entries by their bytes (shapes' listBytes: the three commands list a directory alike), in the
 *  listing's order (on Unix, libuv sorts the names by their bytes). */
const namedEntries = (d) => listBytes(d).map((e) => { const name = e.name.toString('utf8'); return { e, name, valid: Buffer.from(name, 'utf8').equals(e.name) }; });
/** A session's own directory, by pin's rule (pin.ts, the sweep's shape): its name is a UUID, or its name plus .jsonl
 *  names a regular file beside it. Claude Code keeps a session's subagents/, tool-results/, mcp-tasks/ and workflows
 *  there. */
const UUID_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A set-aside copy of a session: Claude Code's <session>.orphaned-<timestamp>-<suffix>.jsonl, and the copy pin keeps
 *  of a rewritten version, <stem>.superseded-<12 hex digits>.jsonl (pin.ts, keptRel). */
const SET_ASIDE_NAME = /\.(?:orphaned-[^/]*|superseded-[0-9a-f]{12})\.jsonl$/;
/** An agent transcript's name, as Claude Code writes it under subagents/. */
const AGENT_NAME = /^agent-.*\.jsonl$/;
/** The files to read: each path given, and the *.jsonl files under each directory given (sorted by UTF-16 code
 *  units), each file once by its real path. Each directory is entered once per path given, by its device and inode;
 *  the counts are of distinct entries across the paths given. Paths that cannot be read, directories that cannot be listed, and names that are not UTF-8 are reported
 *  here and counted as failed. With `classify` (index), below a directory given: a .jsonl file in a session's own
 *  directory, and a set-aside copy, is counted and not read; a directory holding PINS.log is not entered. */
function walkPaths(wk, paths, classify = false) {
    const all = [];
    let failed = 0;
    // what is counted once however many paths given reach it (S375's known issue k14), each by the directory it was met
    // in (its device and inode) and its name (a name that is not UTF-8 by its bytes): the symbolic links met (`links`);
    // the entries named .jsonl that are not regular files, under a path given that holds a file (`special`) and named in
    // a no-.jsonl warning (`warnedPipes`: not counted again); the directories met again; and the names that are not
    // UTF-8, reported once
    const special = new Set(), warnedPipes = new Set(), again = new Set(), notUtf8 = new Set();
    // index's session parts and set-aside copies are keyed by what each IS (lstat's device and inode), not by its name:
    // two spellings of one file (an argument that is a link) count once, and two names that differ only in bytes that are
    // not UTF-8 count twice; a file read is matched to a part or a copy by the same key
    const idOf = (path, follow = false) => {
        try {
            const st = (follow ? statSync : lstatSync)(path, { bigint: true });
            return `${st.dev}:${st.ino}`;
        }
        catch {
            return `path:${typeof path === 'string' ? resolve(path) : path.toString('hex')}`;
        }
    };
    const links = new Set(), parts = new Set(), setAside = new Set(), pinStores = new Map(), failedDirs = new Set();
    const agentFiles = new Map(), listed = new Set();
    const isSessionDir = (name, siblings) => UUID_NAME.test(name) || siblings.some((x) => x.valid && x.name === `${name}.jsonl` && x.e.isFile());
    const part = (session, path, name) => {
        const id = idOf(path);
        parts.add(id);
        const a = agentFiles.get(session);
        if (a && AGENT_NAME.test(name))
            a.add(id);
    };
    for (const p of paths) {
        let dir;
        try {
            dir = statSync(p).isDirectory();
        }
        catch (e) {
            err(cannotRead(wk.cmd, p, e));
            failed++;
            continue;
        }
        if (!dir) {
            all.push({ path: p, named: true });
            continue;
        }
        // each directory with the session directory it is in (resolved), if any, and, for one met under the path given, the
        // directory it was met in (its device and inode) and its name; a directory is entered once per argument, by its
        // device and inode, as 0.1.2 did; the counts are of distinct entries across the arguments
        const found = [], stack = [{ d: p, session: null, at: null }], entered = new Set();
        const pipes = new Set();
        let met = 0, reported = 0, counted = 0;
        while (stack.length) {
            const { d, session, at } = stack.pop();
            const top = d === p && session === null && entered.size === 0;
            let id = null;
            try {
                const st = statSync(d, { bigint: true });
                id = `${st.dev}:${st.ino}`;
            }
            catch { /* the listing below reports it */ }
            if (id !== null) {
                if (entered.has(id)) {
                    if (at !== null)
                        again.add(at);
                    continue;
                }
                entered.add(id);
            }
            const here = id ?? `path:${resolve(d)}`;
            let entries;
            try {
                entries = namedEntries(d);
            }
            catch (e) {
                if (session !== null)
                    agentFiles.set(session, null);
                reported++;
                if (failedDirs.has(here))
                    continue; // reached again through another argument: reported and counted once
                failedDirs.add(here);
                const code = e?.code;
                err(code === 'EACCES' || code === 'EPERM'
                    ? `ltms ${wk.cmd}: cannot read the directory '${d}': permission denied, so the files under it are not ${wk.done}. Check its permissions with: ${WIN ? `icacls ${windowsPath(d)}` : `ls -ld${dashFor([d])} ${q(d)}`}`
                    : `ltms ${wk.cmd}: cannot read the directory '${d}': ${e?.message ?? String(e)}; the files under it are not ${wk.done}.`);
                failed++;
                continue;
            }
            if (classify && !top && entries.some((x) => x.valid && x.name === 'PINS.log' && x.e.isFile())) {
                if (!pinStores.has(here))
                    pinStores.set(here, d);
                counted++; // it holds files, not entered: never "holds no .jsonl file"
                continue;
            }
            if (classify)
                listed.add(resolve(d));
            for (const { e, name, valid } of entries) {
                if (!valid) {
                    // a name that is not valid UTF-8, by its bytes, in the listing's order: a symbolic link counted, as any link;
                    // a directory, and a name that ends in .jsonl, reported and counted as failed (index: counted where nothing
                    // is read); never opened by its decoded name, which can name its twin (S375's known issue k13)
                    const bytes = Buffer.concat([Buffer.from(d + '/'), e.name]), isDir = e.isDirectory();
                    if (e.isSymbolicLink()) {
                        met++;
                        links.add(`${here}/${e.name.toString('hex')}`);
                        if (classify && session !== null)
                            agentFiles.set(session, null);
                        continue;
                    }
                    if (!isDir && !name.endsWith('.jsonl'))
                        continue;
                    if (classify && session !== null) {
                        // in a session's own directory nothing is read, so a name that is not UTF-8 is counted there, not failed
                        if (isDir)
                            agentFiles.set(session, null);
                        else {
                            part(session, bytes, name);
                            counted++;
                        }
                        continue;
                    }
                    if (classify && !isDir && SET_ASIDE_NAME.test(name)) {
                        setAside.add(idOf(bytes));
                        counted++;
                        continue;
                    } // never read: counted, not failed
                    reported++;
                    const key = `${here}/${e.name.toString('hex')}`;
                    if (notUtf8.has(key))
                        continue; // reached again through another argument: reported and counted once
                    notUtf8.add(key);
                    const what = isDir ? `the directory '${pathIn(d, escapedName(e.name))}'` : `'${pathIn(d, escapedName(e.name))}'`;
                    err(`ltms ${wk.cmd}: cannot read ${what} (the bytes of its name that are not printable ASCII written as ${BS}xHH): its name is not valid UTF-8, and ltms reads paths as text, so ${isDir ? 'the files under it are' : 'it is'} not ${wk.done}. Give it a UTF-8 name to ${wk.cmd} it; ${showsNames(d)}.`);
                    failed++;
                    continue;
                }
                const full = pathIn(d, name);
                if (e.isSymbolicLink()) {
                    met++;
                    links.add(`${here}/${name}`);
                    // a link is not followed: in a session's own directory, or as a session's directory, its agents are not known
                    if (classify && session !== null)
                        agentFiles.set(session, null);
                    else if (classify && isSessionDir(name, entries))
                        agentFiles.set(resolve(full), null);
                }
                else if (e.isDirectory()) {
                    let inside = session;
                    if (classify && inside === null && isSessionDir(name, entries)) {
                        inside = resolve(full);
                        if (!agentFiles.has(inside))
                            agentFiles.set(inside, new Set());
                    }
                    stack.push({ d: full, session: inside, at: `${here}/${name}` });
                }
                else if (name.endsWith('.jsonl')) {
                    if (!e.isFile())
                        pipes.add(`${here}/${name}`);
                    else if (classify && session !== null) {
                        part(session, full, name);
                        counted++;
                    }
                    else if (classify && SET_ASIDE_NAME.test(name)) {
                        setAside.add(idOf(full));
                        counted++;
                    }
                    else
                        found.push(full);
                }
            }
        }
        const warned = !found.length && !reported && !counted;
        if (warned) {
            const n = pipes.size;
            const notes = [
                met ? `${plural(met, 'symbolic link', 'symbolic links')} met there ${met === 1 ? 'was' : 'were'} not followed` : '',
                n ? `${plural(n, 'entry', 'entries')} named .jsonl there ${n === 1 ? 'is not a regular file, such as a pipe or a socket, and was' : 'are not regular files, such as pipes or sockets, and were'} not read` : '',
            ].filter((x) => x);
            err(`ltms ${wk.cmd}: warning: '${p}' holds no .jsonl file at any depth${notes.length ? ` (${notes.join('; ')})` : ''}, so nothing in it is ${wk.done}. ${TRANSCRIPTS_HINT}`);
        }
        for (const x of pipes)
            (warned ? warnedPipes : special).add(x);
        for (const f of found.sort())
            all.push({ path: f, named: false, under: p });
    }
    const seen = new Set(), files = [];
    for (const f of all) {
        let real;
        // on Windows and macOS the native one, which gives the name as the disk has it: two spellings that differ in case are
        // one file there
        try {
            real = (WIN || MAC ? realpathSync.native : realpathSync)(f.path);
        }
        catch {
            real = resolve(f.path);
        }
        if (seen.has(real))
            continue;
        seen.add(real);
        files.push(f);
    }
    // a file that is read (a directory under a session's own one given too, or a set-aside copy named) is not also
    // counted as not read: found = the files read + failed + parts + set aside, with no file in two of them
    for (const f of files) {
        const r = idOf(f.path, true);
        parts.delete(r);
        setAside.delete(r);
    }
    const agents = new Map();
    for (const [k, v] of agentFiles)
        agents.set(k, v === null ? null : v.size);
    // an entry a no-.jsonl warning named is not counted again in the warning line, whichever path given reached it first
    const specials = [...special].filter((x) => !warnedPipes.has(x)).length;
    return { files, failed, symlinks: links.size, special: specials, again: again.size, parts: parts.size, setAside: setAside.size, pinStores: [...pinStores.values()], agents, listed };
}
/** A file too large to read within this Node's memory: skipped, with the command that gives Node enough (on Windows this
 *  program run by node: NAME=value before a command is a POSIX shell's, not PowerShell's). */
function tooLarge(wk, file, size, limit) {
    const bytes = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const need = Math.ceil((size * SEARCH_HEAP_SHARE) / 2 ** 30) * 1024;
    return `ltms ${wk.cmd}: '${file}' is ${bytes(size)} bytes, over the ${bytes(limit)} this Node can ${wk.cmd} in one file (a tenth of its memory limit: reading it could run out of memory, which would stop ${wk.whole} and lose ${wk.lost}), so it is skipped. To ${wk.cmd} it, give Node more memory: ${WIN ? wk.again([file]).replace(/^ltms/, () => `node --max-old-space-size=${need} ${quoted(fileURLToPath(import.meta.url))}`) : `NODE_OPTIONS=--max-old-space-size=${need} ${wk.again([file])}`}`;
}
/** The directories met again under the directories given (the same device and inode as one already read), in the words
 *  search's warning line and shapes' warning both give: one function, so the two commands cannot word the same case
 *  apart (S375's known issue k15). */
function metAgain(n) {
    return `${plural(n, 'directory', 'directories')} met under the directories given ${n === 1 ? 'has' : 'have'} the same device and inode as one already read (a bind mount can do that), so ${n === 1 ? 'it was' : 'they were'} not read again`;
}
/** What the files read under the directories add up to, in the walk's one summary line; null when nothing is worth it.
 *  The files with warnings of their own come last: up to four are named, with the command that shows their warnings. */
function walkSummary(wk, w, walk) {
    const parts = [];
    const kinds = [
        w.journal ? `${w.journal} ${w.journal === 1 ? 'is a workflow journal' : 'are workflow journals'}` : '',
        w.empty ? `${w.empty} ${w.empty === 1 ? 'is' : 'are'} empty` : '',
        w.unknown ? `${w.unknown} ${w.unknown === 1 ? 'has' : 'have'} no conversation records` : '',
        w.noTurn ? `${w.noTurn} ${w.noTurn === 1 ? 'has' : 'have'} no turn on ${w.noTurn === 1 ? 'its' : 'their'} live path` : '',
    ].filter((x) => x);
    const none = w.journal + w.empty + w.unknown + w.noTurn;
    if (none)
        parts.push(`of the ${plural(w.read, 'file', 'files')} read under the directories given, ${listed(kinds)}, so nothing in ${none === 1 ? 'it' : 'them'} is ${wk.done} (files.notConversation)`);
    if (walk.symlinks)
        parts.push(`${plural(walk.symlinks, 'symbolic link was', 'symbolic links were')} met under the directories given and not followed (files.symlinks)`);
    if (walk.special)
        parts.push(`${plural(walk.special, 'entry', 'entries')} named .jsonl under the directories given ${walk.special === 1 ? 'is not a regular file, such as a pipe or a socket, and was' : 'are not regular files, such as pipes or sockets, and were'} not read`);
    if (walk.again)
        parts.push(metAgain(walk.again));
    const n = w.warned.length;
    if (n) {
        const named = w.warned.slice(0, 4).map((x) => `'${x.path}' (${listed(x.kinds)})`), more = n - named.length;
        parts.push(`${plural(n, 'file', 'files')} read under the directories given ${n === 1 ? 'has' : 'have'} warnings of ${n === 1 ? 'its' : 'their'} own: ${more ? `${named.join(', ')} and ${more} more` : listed(named)}: name ${n === 1 ? 'it' : 'one'} on the command line to see its warnings: ${wk.again([w.warned[0].path])}`);
    }
    // a line that ends in a command ends without a period, which would be read as part of the last path
    return parts.length ? `ltms ${wk.cmd}: warning: ${parts.join('; ')}${n ? '' : '.'}` : null;
}
/** search, with an internal error outside any one file reported by its kind and its place, never its message. */
function searchMain(args) {
    try {
        return searchRun(args);
    }
    catch (e) {
        return stoppedBy('search', e);
    }
}
function searchRun(args) {
    const started = Date.now();
    const s = readSearchArgs(args);
    if (typeof s === 'number')
        return s;
    const support = checkSearchSupport();
    if (!support.ok) {
        err(`ltms search: this Node cannot run the search: it has no ${support.missing}. index, skeleton, stats, pin and skill do not need it. Node 20 or newer, built with Intl (as the builds from nodejs.org are), has it.`);
        return 2;
    }
    const q = parseSearchQuery(s.query, { mode: s.substring ? 'substring' : 'words', segmenter: support.segmenter ?? 'no-dictionary' });
    if (!q.terms.length) {
        const why = q.dropped.length === 0 ? 'it is empty' : q.dropped.length === 1 ? 'it has no letter or digit' : 'none of its terms has a letter or digit';
        err(`ltms search: the query '${s.query}' has no word to search: ${why}. Give words, e.g. ltms search${dashFor(s.given)} 'compaction summary' ${s.given.map(shellWord).join(' ')}`);
        return 2;
    }
    for (const n of searchNotices(q, s))
        err(n);
    const wk = { cmd: 'search', done: 'searched', whole: 'the whole search', lost: 'every hit', again: (paths) => searchCommand(s, '', paths) };
    const walk = walkPaths(wk, s.paths);
    let failed = walk.failed;
    const limit = Math.floor(getHeapStatistics().heap_size_limit / SEARCH_HEAP_SHARE);
    const sum = { turns: 0, records: 0, notConversation: 0, hitFiles: 0, hitTurns: 0, hitRecords: 0 };
    const notSearched = { offPath: 0, toolUseResult: 0, wireInputs: 0, redactedThinking: 0, sidecars: 0,
        images: 0, spilled: 0, replays: 0, beforeFirstTurn: 0, unreadableLines: 0, kindsOff: 0 };
    const byKind = {};
    for (const k of SEARCH_KINDS)
        if (s.kinds.has(k))
            byKind[k] = 0;
    const gap = {};
    for (const x of q.gapScripts)
        gap[x] = 0;
    const walked = { read: 0, journal: 0, empty: 0, unknown: 0, noTurn: 0, warned: [] };
    const held = [];
    const add = (c) => {
        sum.turns += c.turns;
        sum.records += c.searched;
        sum.hitTurns += c.hits.turns;
        sum.hitRecords += c.hits.records;
        for (const k of Object.keys(notSearched))
            notSearched[k] += c.notSearched[k];
        for (const [k, v] of Object.entries(c.hits.byKind))
            byKind[k] = (byKind[k] ?? 0) + (v ?? 0);
        for (const [k, v] of Object.entries(c.gapScripts))
            gap[k] = (gap[k] ?? 0) + v;
    };
    // the sieves (search.ts, section 10): for a file found under a directory, unchanged since its sieve was kept
    const SIEVE_SETTLED_MS = 5 * 60 * 1000;
    const kindList = [...s.kinds];
    let cache = null;
    const sieves = { answered: 0, kept: 0 };
    if (s.cache) {
        let version = '';
        try {
            version = readVersion();
        }
        catch { /* no version: no cache */ }
        const c = version ? openSieveCache(version) : { why: 'the ltms version could not be read' };
        if ('why' in c)
            err(`ltms search: notice: no sieve is kept or used: ${c.why}. Every file is read, as with --no-cache.`);
        else
            cache = c;
    }
    /** One file's result, counted: from its search, or from its sieve. */
    const account = (f, r, flags, t) => {
        const noTurn = r.counts.turns === 0;
        if (r.fileKind !== 'transcript' || noTurn)
            sum.notConversation++;
        if (f.named) {
            if (t)
                for (const w of fileWarnings('search', f.path, t, noTurn, 0))
                    err(w);
        }
        else {
            walked.read++;
            if (r.fileKind === 'journal')
                walked.journal++;
            else if (r.fileKind === 'empty')
                walked.empty++;
            else if (r.fileKind === 'unknown')
                walked.unknown++;
            else if (noTurn)
                walked.noTurn++;
            const kinds = [flags.problems ? 'lines that could not be read' : '', flags.cycle ? 'records on a parentUuid cycle' : '',
                flags.guessed ? 'responses read from parent links' : ''].filter((x) => x);
            if (kinds.length)
                walked.warned.push({ path: f.path, kinds });
        }
        add(r.counts);
        if (r.turns.length) {
            sum.hitFiles++;
            held.push({ path: f.path, prefix: prefixOf(f.path), last: r.last, order: held.length, turns: r.turns });
        }
    };
    for (const f of walk.files) {
        let st;
        try {
            st = statSync(f.path, { bigint: true });
        }
        catch (e) {
            err(cannotRead('search', f.path, e));
            failed++;
            continue;
        }
        const size = Number(st.size);
        if (size > limit) {
            err(tooLarge(wk, f.path, size, limit));
            failed++;
            continue;
        }
        const kept = cache && !f.named ? cache.read(st) : null;
        if (kept && !sieveMayHold(kept.sieve, q, kindList)) {
            account(f, sieveResult(kept.sieve, q, kindList), kept.flags, null);
            sieves.answered++;
            continue;
        }
        // with no cache, read as 0.2.0 reads: readFileSync's utf8 path makes the string with no Buffer, so the peak memory
        // is 0.2.0's (a Buffer and its string together cost a file's size more; measured, S367); the cache needs the Buffer's
        // length, to see that the whole file was read (S366 review B10)
        let n = -1, text;
        try {
            if (cache) {
                const bytes = readFileSync(f.path);
                n = bytes.length;
                text = bytes.toString('utf8');
            }
            else
                text = readFileSync(f.path, 'utf8');
        }
        catch (e) {
            err(cannotRead('search', f.path, e));
            failed++;
            continue;
        }
        try {
            const t = parseTranscript(text);
            const r = searchTranscript(t, q, { kinds: kindList, prefix: prefixOf(f.path) });
            const flags = { problems: t.problems.length > 0, cycle: t.fileKind === 'transcript' && cycleRecords(t) > 0, guessed: !!t.stats.requestKeyGuessed };
            account(f, r, flags, t);
            // keep its sieve when there was none for the file as it stands, the file did not change while it was read, and it
            // was last modified SIEVE_SETTLED_MS ago or more: a file modified a moment ago (the live session) will change again,
            // and its sieve would be rebuilt at every search; and a change inside one tick of a coarse clock, the same size
            // and the same times, cannot then be missed: any later change gives the file a newer time (S366 review B4)
            if (cache && !f.named && !kept && n === size && Date.now() - Number(st.mtimeMs) >= SIEVE_SETTLED_MS) {
                let after = null;
                try {
                    after = statSync(f.path, { bigint: true });
                }
                catch { /* gone: keep nothing */ }
                if (after && sieveKey(after) === sieveKey(st) && cache.write(st, sieveTranscript(t, q.segmenter), flags))
                    sieves.kept++;
            }
        }
        catch (e) {
            err(`ltms search: '${f.path}': stopped with an internal error (${internalError(e)}), so nothing in it was searched. This is ${A_BUG}; the other files are processed as usual.`);
            failed++;
        }
    }
    const summary = walkSummary(wk, walked, walk);
    if (summary)
        err(summary);
    // newest first (or oldest), by the latest timestamp; files without one last; ties in the order they were read
    const time = timeOf;
    held.sort((a, b) => {
        const x = time(a.last), y = time(b.last);
        if (Number.isNaN(x) || Number.isNaN(y))
            return Number.isNaN(x) && Number.isNaN(y) ? a.order - b.order : Number.isNaN(x) ? 1 : -1;
        return x === y ? a.order - b.order : s.oldest ? x - y : y - x;
    });
    // the matching turns in the order printed: the first `skipped` passed over, then at most --max printed
    const cap = s.count ? 0 : s.max === 0 ? Infinity : s.max, skipped = Math.min(s.skip, sum.hitTurns);
    const lines = [];
    let shown = 0, passed = 0, fileNo = 0;
    for (const h of held) {
        if (shown >= cap)
            break;
        let fileLine = false;
        for (const turn of h.turns) {
            if (shown >= cap)
                break;
            if (passed < skipped) {
                passed++;
                continue;
            }
            if (!fileLine) {
                fileNo++;
                fileLine = true;
                lines.push(JSON.stringify({ k: 'file', f: fileNo, p: h.prefix, path: h.path, last: isoOrWithheld(h.last) }));
            }
            lines.push(JSON.stringify({ k: 'hit', f: fileNo, ta: turn.ta, ch: turn.ch, at: turn.entries }));
            shown++;
        }
    }
    const found = walk.files.length + walk.failed, read = found - failed, left = sum.hitTurns - skipped - shown;
    const coverage = {
        k: 'coverage', query: q.terms.map((t) => t.text), mode: q.mode,
        kinds: SEARCH_KINDS.filter((k) => s.kinds.has(k)), kindsOff: SEARCH_KINDS.filter((k) => !s.kinds.has(k)),
        files: { given: s.paths.length, found, read, failed, notConversation: sum.notConversation, symlinks: walk.symlinks },
        turns: sum.turns, records: sum.records, notSearched,
        hits: { files: sum.hitFiles, turns: sum.hitTurns, records: sum.hitRecords, byKind },
        shown: { skipped, turns: shown, order: s.oldest ? 'oldest' : 'newest' }, left,
        next: left > 0 ? searchCommand({ ...s, count: false }, ` --skip ${skipped + shown} --max ${s.max}`) : null,
        segmenter: q.segmenter,
        ...(q.gapScripts.length ? { gapScripts: gap } : {}),
        ms: Date.now() - started,
    };
    out(JSON.stringify(coverage) + '\n');
    for (let i = 0; i < lines.length; i += 10000)
        out(lines.slice(i, i + 10000).join('\n') + '\n');
    const n = sum.hitTurns;
    let close = `ltms search: ${plural(n, 'matching turn', 'matching turns')} in ${n ? `${sum.hitFiles} of ` : ''}${plural(found, 'file', 'files')} (${read} read, ${failed} failed${failed ? ', as reported above' : ''}); ${shown} shown`;
    if (s.count && n)
        close += ' (--count prints the coverage line only)';
    else if (n && !shown)
        close += `: --skip ${s.skip} passes over all ${n}`;
    else {
        if (skipped)
            close += ` after the first ${skipped}`;
        if (left > 0)
            close += `, ${left} left: --skip ${skipped + shown} shows the next ${s.max === 0 ? left : Math.min(left, s.max)}`;
    }
    close += '.';
    if (cache)
        close += ` The sieves in ${cache.dir} answered ${sieves.answered} of the ${plural(read, 'file', 'files')} read without opening ${sieves.answered === 1 ? 'it' : 'them'}, and ${sieves.kept} ${sieves.kept === 1 ? 'was' : 'were'} kept${cache.removed ? `, and ${plural(cache.removed, 'file', 'files')} past their time removed` : ''} (--no-cache opens every file).`;
    if (cache?.writeError)
        close += ` A sieve could not be written (${cache.writeError}); the search is complete without it.`;
    if (sum.hitTurns === 0 && sum.turns > 0) {
        const ways = [];
        if (q.terms.length > 1)
            ways.push('fewer words');
        if (coverage.kindsOff.length)
            ways.push(`--kind all (${listed(coverage.kindsOff)} ${coverage.kindsOff.length === 1 ? 'was' : 'were'} not searched)`);
        if (q.mode === 'words')
            ways.push('--substring (each term inside longer words too)');
        const wider = q.mode === 'words' ? searchCommand({ ...s, substring: true, count: false }, '') : coverage.kindsOff.length ? searchCommand({ ...s, kinds: new Set(SEARCH_KINDS), kindsGiven: true, count: false }, '') : '';
        if (ways.length)
            close += ` To find more, try ${listed(ways, 'or')}${wider ? `: ${wider}` : '.'}`;
    }
    err(close);
    return failed ? 1 : 0;
}
// ---- index ------------------------------------------------------------------------------------
// The paths, as search reads them; below a directory given, a session's own directory, set-aside copies and pin
// directories are counted and not read (walkPaths, classify). Each file read is reduced to its line by the library's
// indexTranscript and dropped; the lines are held until the walk ends, then sorted, newest first by the time the
// session started, and paged as search pages its turns. No line holds a record's text.
const INDEX_HELP = help(`ltms index <path>...

Lists the sessions of Claude Code transcripts, one line each, newest first:
when each ran, its turns, calls and failures, and the addresses of its
prompts, its compaction summaries and its last reply, never their text.
  ltms index ~/.claude/projects/-home-me-my-app
A path is a transcript, or a directory: every .jsonl under it, at any depth.
A project's transcripts are in ~/.claude/projects/, in a folder named after
the project's directory: its path with every character other than A-Z, a-z
and 0-9 written as - (/home/me/my.app: ~/.claude/projects/-home-me-my-app).
A name longer than 200 characters is cut and given a hash: ls
~/.claude/projects lists the folders. With no path, the message names this
directory's project folder.

Under a directory given, these are counted and not read:
  - the .jsonl files in a session's own directory: one named by a UUID, or
    named as a .jsonl file beside it. Claude Code keeps a session's
    subagents/, tool-results/, mcp-tasks/ and workflows/ there. To list a
    session's agent transcripts, give its subagents directory.
  - set-aside copies of a session: Claude Code's
    <session>.orphaned-<time>-<suffix>.jsonl, and the copies pin keeps of a
    rewritten version, <session>.superseded-<12 hex digits>.jsonl.
  - a directory holding PINS.log, a pin directory, is not entered: give it to
    list the sessions pinned there.
A file named is read whatever its name. Every other file read that holds a
turn gets a line: sessions run with claude -p, the Agent SDK or /loop too,
which Claude Code's session picker leaves out.

The first line printed is the coverage. Then one line per session, newest
first by the time it started: at most --max lines (20 unless set), after the
first --skip. next is the command that prints the next ones. A session
started between two runs moves the later pages down by one, so a line can
print twice; one deleted between them moves them up by one, so one can be
passed over. --max 0 prints every one at once. stderr holds the warnings and
one closing line with the totals.

--max <n>       the sessions printed (default 20; 0 prints every one; a
                whole number from 0 to ${Number.MAX_SAFE_INTEGER})
--skip <n>      the sessions passed over before printing (default 0; a
                whole number from 0 to ${Number.MAX_SAFE_INTEGER}): next gives it, to
                print the ones after those printed
--oldest        oldest sessions first

Time: every file read is parsed whole, as search reads it, at about the same
rate (search --help gives the times measured): index one project's folder,
or give the command a longer timeout.

The coverage line:
  k             "coverage"
  files         given: path arguments. found: the files named, the .jsonl
                files under the directories named (each file once), each
                path that does not exist, and each directory that could not
                be read. read: found minus failed, sessionParts and
                setAside. failed: what could not be read, as reported on
                stderr. notConversation: files read that hold no turn
                (empty, a workflow journal, no conversation records, or no
                turn on the live path). sessionParts: .jsonl files in a
                session's own directory, not read. setAside: set-aside
                copies, not read. symlinks: links met under the
                directories, not followed
  pinStores     directories holding PINS.log below a directory given, not
                entered
  sessions      the files read that hold a turn: one line each
  shown         skipped: the sessions passed over (--skip); sessions: the
                lines printed; order: "newest" or "oldest"
  left          the sessions after the ones printed
  next          the command that prints the next ones: this one with --skip
                past those printed, and the same --max; null when none is
                left
  ms            the time the run took, in milliseconds

A session line:
  k             "session"
  p             the file's address prefix, as skeleton's
  first, last   its earliest and its latest record timestamp, compared as
                strings (Claude Code writes them in one format and one time
                zone); null when it has none; (withheld) when not an ISO 8601
                time. Undated sessions come last, in both orders
  turns         its turns, as skeleton counts them
  calls         its tool calls, as skeleton's call lines
  failures      the calls that failed (ok false)
  compactions   one entry per compaction on its live path: boundary, the
                address of the compact_boundary record; summary, the address
                of the summary the model carried on from, or null when none
                follows the boundary before the next turn
  agents        the agent transcripts (agent-*.jsonl) in its own directory;
                null when that directory was not under a directory given (a
                file named), or could not be listed whole
  firstPrompt   the address of its first turn's prompt
  lastPrompt    the address of its last turn's prompt
  lastReply     the address of its last reply: the last assistant record on
                its live path holding text (search's kind reply); null when
                none
  path          its path

An address is <prefix>:L<line>, line 186 of the file is
  sed -n 186p <path> | cut -c1-2000
A line can be hundreds of KB: read a window of it.

Exit status: 0 when every file was read, 1 when a file or a directory could
not be read or was too large, 2 on a usage error.
`);
/** The index command for these settings, with `extra` options and the paths given (or `paths`). */
function indexCommand(s, extra, paths = s.given) {
    return `ltms index${s.oldest ? ' --oldest' : ''}${extra}${dashFor(paths)} ${paths.map(shellWord).join(' ')}`.trimEnd();
}
/** index's arguments, or the exit status of a usage error already reported (or of --help, --version). */
function readIndexArgs(args) {
    const usage = (m) => { err(`ltms index: ${m}`); return 2; };
    const paths = [];
    let max = 20, skip = 0, oldest = false, ended = false;
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (!ended && a === '--') {
            ended = true;
            continue;
        }
        if (ended || !a.startsWith('-')) {
            paths.push(a);
            continue;
        }
        if (a === '--help' || a === '-h') {
            out(INDEX_HELP);
            return 0;
        }
        if (a === '--version' || a === '-v')
            return printVersion();
        if (a === '-')
            return usage(`reading from standard input ('-') is not supported. Give the transcripts' folder or files, e.g. ltms index ~/.claude/projects/<project>`);
        const eq = a.indexOf('='), name = eq < 0 ? a : a.slice(0, eq);
        if (name === '--max' || name === '--skip') {
            let v;
            if (eq >= 0)
                v = a.slice(eq + 1);
            else if (i + 1 < args.length)
                v = args[++i];
            else
                return usage(name === '--max' ? '--max needs a number after it: the sessions to print (0 prints every one).' : '--skip needs a number after it: the sessions to pass over before printing.');
            const n = wholeNumberOf(v);
            if (n === null)
                return usage(name === '--max' ? `--max takes a whole number of sessions to print, from 0 to ${Number.MAX_SAFE_INTEGER} (0 prints every one); '${v}' is not one.` : `--skip takes a whole number of sessions to pass over before printing, from 0 to ${Number.MAX_SAFE_INTEGER}; '${v}' is not one.`);
            if (name === '--max')
                max = n;
            else
                skip = n;
            continue;
        }
        if (a === '--oldest') {
            oldest = true;
            continue;
        }
        if (name === '--oldest')
            return usage(`--oldest takes no value; '${a}' gives it one.`);
        return usage(`unknown option '${a}'. The options are --max <n>, --skip <n> and --oldest; ${dashed('a path')}.`);
    }
    if (!paths.length) {
        err(noPathMessage('index'));
        return 2;
    }
    return { paths: givenPaths(paths), given: paths, max, skip, oldest };
}
/** index, with an internal error outside any one file reported by its kind and its place, never its message. */
function indexMain(args) {
    try {
        return indexRun(args);
    }
    catch (e) {
        return stoppedBy('index', e);
    }
}
function indexRun(args) {
    const started = Date.now();
    const s = readIndexArgs(args);
    if (typeof s === 'number')
        return s;
    const wk = { cmd: 'index', done: 'indexed', whole: 'the whole run', lost: 'every line', again: (paths) => indexCommand(s, '', paths) };
    const walk = walkPaths(wk, s.paths, true);
    let failed = walk.failed, notConversation = 0;
    const limit = Math.floor(getHeapStatistics().heap_size_limit / SEARCH_HEAP_SHARE);
    const walked = { read: 0, journal: 0, empty: 0, unknown: 0, noTurn: 0, warned: [] };
    const held = [];
    const iso = isoOrWithheld;
    for (const f of walk.files) {
        let size;
        try {
            size = statSync(f.path).size;
        }
        catch (e) {
            err(cannotRead('index', f.path, e));
            failed++;
            continue;
        }
        if (size > limit) {
            err(tooLarge(wk, f.path, size, limit));
            failed++;
            continue;
        }
        let text;
        try {
            text = readFileSync(f.path, 'utf8');
        }
        catch (e) {
            err(cannotRead('index', f.path, e));
            failed++;
            continue;
        }
        try {
            const t = parseTranscript(text), prefix = prefixOf(f.path);
            const x = indexTranscript(t, { prefix });
            const noTurn = x.turns === 0;
            if (t.fileKind !== 'transcript' || noTurn)
                notConversation++;
            if (f.named)
                for (const w of fileWarnings('index', f.path, t, noTurn, 0))
                    err(w);
            else {
                walked.read++;
                if (t.fileKind === 'journal')
                    walked.journal++;
                else if (t.fileKind === 'empty')
                    walked.empty++;
                else if (t.fileKind === 'unknown')
                    walked.unknown++;
                else if (noTurn)
                    walked.noTurn++;
                const kinds = [t.problems.length ? 'lines that could not be read' : '', t.fileKind === 'transcript' && cycleRecords(t) ? 'records on a parentUuid cycle' : '',
                    t.stats.requestKeyGuessed ? 'responses read from parent links' : ''].filter((k) => k);
                if (kinds.length)
                    walked.warned.push({ path: f.path, kinds });
            }
            if (t.fileKind !== 'transcript' || noTurn)
                continue;
            // its own directory: <name without .jsonl>/ beside it; listed by the walk, or known to be absent from a directory
            // the walk listed; else (a file named) not known
            const home = dirname(f.path), own = resolve(join(home, basename(f.path).replace(/\.jsonl$/, '')));
            const agents = walk.agents.has(own) ? walk.agents.get(own) : walk.listed.has(resolve(home)) ? 0 : null;
            held.push({ first: x.first, order: held.length, line: {
                    k: 'session', p: prefix, first: iso(x.first), last: iso(x.last), turns: x.turns, calls: x.calls, failures: x.failures,
                    compactions: x.compactions, agents, firstPrompt: x.firstPrompt, lastPrompt: x.lastPrompt, lastReply: x.lastReply, path: f.path,
                } });
        }
        catch (e) {
            err(`ltms index: '${f.path}': stopped with an internal error (${internalError(e)}), so it has no line. This is ${A_BUG}; the other files are processed as usual.`);
            failed++;
        }
    }
    const summary = walkSummary(wk, walked, walk);
    if (summary)
        err(summary);
    for (const d of walk.pinStores)
        err(`ltms index: notice: '${d}' holds PINS.log, a pin directory, so it was not entered: the copies there would list sessions again. To list the sessions pinned there, give it: ${indexCommand(s, '', [d])}`);
    // newest first (or oldest) by the time a session started; undated last in both orders; ties in the order read
    const time = timeOf;
    held.sort((a, b) => {
        const x = time(a.first), y = time(b.first);
        if (Number.isNaN(x) || Number.isNaN(y))
            return Number.isNaN(x) && Number.isNaN(y) ? a.order - b.order : Number.isNaN(x) ? 1 : -1;
        return x === y ? a.order - b.order : s.oldest ? x - y : y - x;
    });
    const skipped = Math.min(s.skip, held.length), shown = held.slice(skipped, s.max === 0 ? held.length : skipped + s.max);
    const left = held.length - skipped - shown.length;
    const found = walk.files.length + walk.failed + walk.parts + walk.setAside, read = found - failed - walk.parts - walk.setAside;
    const coverage = {
        k: 'coverage',
        files: { given: s.paths.length, found, read, failed, notConversation, sessionParts: walk.parts, setAside: walk.setAside, symlinks: walk.symlinks },
        pinStores: walk.pinStores.length, sessions: held.length,
        shown: { skipped, sessions: shown.length, order: s.oldest ? 'oldest' : 'newest' }, left,
        next: left > 0 ? indexCommand(s, ` --skip ${skipped + shown.length} --max ${s.max}`) : null,
        ms: Date.now() - started,
    };
    out(JSON.stringify(coverage) + '\n');
    for (let i = 0; i < shown.length; i += 10000)
        out(shown.slice(i, i + 10000).map((h) => JSON.stringify(h.line) + '\n').join(''));
    const n = held.length, notRead = walk.parts + walk.setAside;
    let close = `ltms index: ${plural(n, 'session', 'sessions')} in ${plural(found, 'file', 'files')} (${read} read, ${failed} failed${failed ? ', as reported above' : ''}${notRead ? `; ${walk.parts} in sessions' own directories and ${walk.setAside} set aside, not read` : ''}); ${shown.length} shown`;
    if (n && !shown.length)
        close += `: --skip ${s.skip} passes over all ${n}`;
    else {
        if (skipped)
            close += ` after the first ${skipped}`;
        if (left > 0)
            close += `, ${left} left: --skip ${skipped + shown.length} shows the next ${Math.min(left, s.max)}`;
    }
    err(close + '.');
    return failed ? 1 : 0;
}
// ---- skill --------------------------------------------------------------------------------------
// Prints the package's own SKILL.md (skills/ltms/SKILL.md, the Claude Code plugin's layout and the Agent Skills format),
// and on stderr the command that installs it where Claude Code looks for personal skills. Reads only that file.
/** The command that installs the skill: under $CLAUDE_CONFIG_DIR when it is set, else ~/.claude; npx -y, since without
 *  it npx writes its install prompt into the file; a temporary file, so a run that fails leaves the old copy whole. On
 *  Windows it is for Git Bash, with each path written out in one quoted word, as in every command (projectsDir). */
function skillInstallLine() {
    const config = claudeConfigDir(), minor = readVersion().split('.').slice(0, 2).join('.');
    const raw = pathIn(config.path, join('skills', 'ltms')), dir = config.fromEnv || WIN ? shellWord(raw) : '~/.claude/skills/ltms';
    const dash = config.fromEnv && raw.startsWith('-') ? ' --' : '';
    const file = (name) => (WIN ? quoted(`${raw}${sep}${name}`) : `${dir}/${name}`);
    return `mkdir -p${dash} ${dir} && npx -y long-term-memory-structure@${minor} skill > ${file('SKILL.md.tmp')} && mv${dash} ${file('SKILL.md.tmp')} ${file('SKILL.md')}`;
}
/** The same for PowerShell, 5.1 too: it has no && there, its > writes UTF-16, and Set-Content would end the lines in CR LF.
 *  The skill is taken first, and then written as it is; a run that fails leaves the old copy whole, and so does an npx that
 *  cannot start, which prints nothing and leaves $LASTEXITCODE as the program before it set it: $s, emptied first, is asked
 *  too. npx.cmd by its whole name: npx alone is npx.ps1, a script, and Windows' own policy for a PC runs none. */
function skillInstallInPowerShell() {
    const dir = resolve(claudeConfigDir().path, 'skills', 'ltms'), minor = readVersion().split('.').slice(0, 2).join('.');
    return `$s = $null; $s = npx.cmd -y long-term-memory-structure@${minor} skill; if ($s -and $LASTEXITCODE -eq 0) { New-Item -ItemType Directory -Force ${forPowerShell(dir)} > $null; [IO.File]::WriteAllText(${forPowerShell(join(dir, 'SKILL.md'))}, ($s -join "\`n") + "\`n") }`;
}
const installOrWhy = (line) => { try {
    return line();
}
catch (e) {
    return `(the version could not be read from package.json: ${e?.code ?? 'an error'}; the line is in the README)`;
} };
const skillHelp = () => help(`ltms skill

Prints the skill that teaches an agent to use ltms: SKILL.md, in the Agent
Skills format. To install it for Claude Code (and again after upgrading
ltms, so that it names the fields this version prints)${WIN ? ', in Git Bash' : ''}:
  ${installOrWhy(skillInstallLine)}${WIN ? `\nor in PowerShell:\n  ${installOrWhy(skillInstallInPowerShell)}` : ''}
It reads only its own SKILL.md, and package.json for the version; it writes
only to stdout and stderr.

Exit status: 0 when it printed the skill, 1 when it could not read it, 2 on a
usage error.
`);
function skillMain(args) {
    for (const a of args) {
        if (a === '--help' || a === '-h') {
            out(skillHelp());
            return 0;
        }
        if (a === '--version' || a === '-v')
            return printVersion();
        err(`ltms skill: ${a.startsWith('-') ? `unknown option '${a}'` : `unexpected argument '${a}'`}. skill takes no arguments; ltms skill --help says how to install it.`);
        return 2;
    }
    let text;
    try {
        text = readFileSync(new URL('../skills/ltms/SKILL.md', import.meta.url), 'utf8');
    }
    catch (e) {
        err(`ltms skill: cannot read the skill file next to this program (skills/ltms/SKILL.md): ${e?.code ?? 'an error'}.`);
        return 1;
    }
    out(text);
    try {
        err(`ltms skill: to install it for Claude Code${WIN ? ', in Git Bash' : ''}: ${skillInstallLine()}`);
        if (WIN)
            err(`ltms skill: or in PowerShell: ${skillInstallInPowerShell()}`);
    }
    catch { /* the version could not be read: the skill is printed all the same */ }
    return 0;
}
// ---- ltms pin ---------------------------------------------------------------------------------------------------
// The command around the ./pin library (pin.ts): the arguments, the hook's JSON, the output lines, the messages and
// the exit status. What is pinned, how, and the refusals' own sentences are the library's.
const PIN_HELP = help(`ltms pin: copies of Claude Code's transcripts that its cleanup does not
delete, and a log to check them against.

Usage:
  ltms pin <path>... --to <dir> [--root <dir>] [--list] [--rehash]
  ltms pin --from-hook --to <dir> [--root <dir>] [--list] [--rehash]
  ltms pin --check <dir> [--root <dir>]

Claude Code deletes a session's transcript, and the session's directory with
it, once the transcript has not been modified for cleanupPeriodDays (30 by
default), and deletes each file under a session's tool-results/ by its own
age, even while the transcript lives. pin copies them into <dir>, which the
cleanup does not reach, and appends what changed to <dir>/PINS.log.

The root is <config>/projects, where <config> is $CLAUDE_CONFIG_DIR, or
~/.claude when that is unset or empty; --root names another. Paths resolve
against the current directory and must be under the root; a file's place in
the pin (its rel) is its path under the root. Under each project directory (a
directory directly under the root) pin copies <name>.jsonl,
<name>.jsonl.superseded-*, and every file under subagents/, tool-results/,
workflows/ and mcp-tasks/ of a session directory (one named by a UUID, or by
a <name> whose <name>.jsonl is beside it). A <sid>.jsonl given by itself
brings its <sid>/. Other files are counted, not copied; memory/, .git and
symbolic links met under a path are counted, not entered.

Each file is read once. A .jsonl is copied up to its last new line, so a line
still being written waits for a later pin; one with no new line yet is not
copied (notCopied). A file is new; grown (its copy is a prefix of it);
rewritten (anything else: the old copy is first kept by a hard link,
<stem>.superseded-<sha12>.jsonl, or <name>.superseded-<sha12> for another
file); or unchanged (the same size and sha256). A file whose size and mtime
are what its last line in PINS.log records is not read again, unless --rehash
is given; --rehash also reads each copy whose source still holds the version
its last line records, and writes it again from that source when it holds
other bytes, those bytes first kept beside it, a file of their own (unless
they are a .jsonl's that do not end in a new line: damage no pin wrote).
Before pin writes over a copy it reads it, and bytes it did not expect there
are recorded and kept. A source at a name a line gives a kept copy is not
pinned there (kept-name). pin never writes through a symbolic link inside
<dir>, never reads PINS.log, the lock or a kept copy through one, and never
waits on a FIFO there: one of those that is not a regular file is a failure
(not-a-regular-file), or, for PINS.log before a pin starts, a refusal.

The pin directory <dir>:
  <rel>           the newest bytes of each file, with its source's mtime
  PINS.log        JSON lines: a root line, then one line per change (new,
                  grown, rewritten, recovered, takeover), each holding the
                  sha256 of the line before it
  .ltms-pin.lock  while a pin runs: its pid, host and start time; on Linux
                  also the boot and the PID namespace
${WIN ? `A file has no mode on Windows: who may read the copies is what the access
list of <dir> says, which they inherit, so give one that only you can read.` : `Copies and PINS.log are 0600 (or the source's mode, when stricter);
directories are 0700.`}

Refused (exit 2, nothing written): no --to; --to inside Claude Code's config
directory, a path given or the root; a path inside --to or outside the root;
a --to that is not a directory, or that holds files and no PINS.log; a
PINS.log that is not a regular file, has another name (a hard link), or does
not open with its root line; a root other than the one PINS.log records. Each
message gives the next command.

stdout: one coverage line, then one line per failure.
  {"k":"coverage","root","to","files":{"seen","new","grown","rewritten",
  "unchanged","notCopied","failed"},"failures","partial","skipped":{
  "notSessionShaped","symlinks","memory","git"},"bytesCopied",
  "keptSourceGone","lastLog","ms"}
  seen            new + grown + rewritten + unchanged + notCopied + failed
  notCopied       .jsonl files with no new line yet (empty, or their first
                  line still being written): nothing whole to copy
  failed          the source files that could not be read, kept or written
  failures        every failure line that follows: failed of them are
                  source files, the rest the pin directory, its lock or log,
                  a path or a directory under it, or a copy recovery read
  partial         .jsonl files with bytes after their last new line, left
                  for a later pin; also counted among the six above
  skipped         found under the paths and not copied
  bytesCopied     the bytes written into copies
  keptSourceGone  pinned files under the paths whose source is gone: what
                  only the pin now keeps
  lastLog         when PINS.log's last line was written
  {"k":"failure","path","rel","op","code"}: a file or directory that could
  not be read or written; op is to, lock, log, walk, read, keep, write or
  recover, and code the error code (symlink-in-pin: a directory on the way to
  the copy is a symbolic link, which pin does not write through;
  not-a-regular-file: PINS.log, the lock or a kept copy's name is a link, a
  FIFO or another thing that is not a regular file; kept-name: the source's
  rel is a kept copy's name; name-not-allowed: on win32, a rel holding : or
  \\ could not be read back from its line; lock-lost: the lock was removed or
  taken by another pin, and this pin stopped; log-changed: another process
  wrote to PINS.log, and this pin stopped)
--list adds one line per line appended to PINS.log for a file:
  {"k":"pin","rel","how","bytes","prev","kept"}: prev is the length of the
  version before (null for a new file); kept, after a rewrite, the old one's
  rel
stderr: what recovery found and did, and one closing line when something
failed or nothing was found to pin.

--from-hook reads a Claude Code hook's JSON from standard input and pins the
directory its transcript_path is in: the session's project directory. It
refuses (exit 2), saying why, when standard input is a terminal or empty, is
not JSON, is not an object, or has no transcript_path string. In a SessionEnd
hook, set "timeout": 60 (Claude Code gives SessionEnd hooks 1.5 s by
default); the README has the settings.json lines.

${WIN ? `A lock held by a running pin is waited for up to 30 s; then pin exits 1 with
the holder's pid and start time, and the rm command. A lock whose pid no longer
runs on this host is taken over; a pid that runs counts as the holder, whatever
process has it now. Before each write, pin checks that the lock is still its own
and PINS.log the file it read: when not, it stops before that write (lock-lost,
log-changed), and leaves the other's lock. Ctrl+C, or closing the console
window, stops a pin between two files: it removes the lock, and every file it
pinned is whole and in PINS.log. Windows ends a program a few seconds after its
window closes: a copy that takes longer is cut, its lock stays, and the next pin
takes over. A pin that another program ends (taskkill, a SIGTERM) stops at once,
and leaves its lock in the same way.` : `A lock held by a running pin is waited for up to 30 s; then pin exits 1 with
the holder's pid and start time, and the rm command. A lock whose pid no longer
runs on this host is taken over, and on Linux one left before the host's last
boot; a pid that runs counts as the holder, whatever process has it now. A lock
held in another PID namespace on this host (a container) counts as running.
Before each write, pin checks that the lock is still its own and PINS.log the
file it read: when not, it stops before that write (lock-lost, log-changed),
and leaves the other's lock. SIGINT, SIGTERM or SIGHUP stops a pin between two
files: it removes the lock, and every file it pinned is whole and in PINS.log.`}

--check <dir> reads every version PINS.log records back from the copy that
holds it, checks that each line holds the sha256 of the line before it, and
counts the files under the root (the one PINS.log records, or --root) that
are missing from the pin or longer than their copy (a .jsonl with no new
line yet is not missing, and one whose copy is a prefix of it, longer only
by an unfinished line, which a pin does not copy, is counted apart:
unfinished). It writes nothing, and first waits for a pin that is running,
as pin does: up to 30 s. After a mismatch in a current copy whose source is
there (under the root PINS.log records, as a file pin copies), its closing
line gives the --rehash command for the projects of those copies (for a
file under .git, or under memory/ directly under a project directory,
where a pin of its project does not go, the file itself): it writes back
what the sources still hold, and --check, run again, says what remains.
The files missing from the pin or longer than their copies get the command
that pins them, from the root PINS.log records (with --root), when that is
the root walked. Beside the --rehash command it gives none, and says to run
the --rehash first: a pin run before it may record a damaged copy.
While PINS.log has another name (a hard link), which a pin refuses, it says
so, gives no pin command, and says nothing of what a next pin would do.
stdout: one line, then one line per finding.
  {"k":"check","dir","root","lines","versions","files","mismatches",
  "chainBreaks","unreadableLines","unlogged","temps","lock","lastLog",
  "staleness":{"root","fromLog","sources","missing","longer","unfinished",
  "projectsNotPinned","failed","tooLarge"},"ms"}
  {"k":"mismatch","rel","copy","line","want":{"bytes","sha256"},"got"}
  {"k":"chain","line","want","got"}
  {"k":"unreadable","line"}
  {"k":"unlogged","rel"}
In the first line, lines, versions and files count PINS.log's lines, the
versions they record and the copies read. line is a line's number in
PINS.log; copy is the rel of the copy read (rel's own, or a kept copy); got
is null when that copy is missing or cannot be read.

Exit status: 0 when every file was pinned; 1 when a file or directory failed,
or the lock stayed held; 2 on a usage error or a refusal. --check: 0 when the
pin holds what PINS.log records; 1 on a mismatch, a chain break, a line that
is not a log line, a directory under the root that could not be read, a lock
held for the whole wait, a PINS.log with another name, which every pin
refuses, or a source larger than a pin can address, 2^53 - 1 bytes
(unlogged files, temp files, a lock left by a pin that stopped, and missing
sources are reported, and fail nothing); 2 on a usage error or a directory
that is not a pin.
`);
const PIN_VALUE_OPTIONS = ['--to', '--root', '--check'];
const PIN_OPTION_KEY = { '--to': 'to', '--root': 'root', '--check': 'check' };
const PIN_OPTIONS = '--to, --root, --from-hook, --check, --list, --rehash, --help and --version';
/** A path in a next command: single-quoted, a quote in it written as the shell reads it back. */
const q = quoted;
/** The --root that pin was given, for the end of a command a message gives: without it the command would go by the default
 *  root, outside which the same paths are refused. */
const rootGiven = (a) => (a.root === undefined ? '' : ` --root ${q(a.root)}`);
function readPinArgs(argv) {
    const a = { k: 'args', paths: [], given: [], fromHook: false, list: false, rehash: false };
    const usage = (message) => ({ k: 'usage', message });
    let ended = false;
    for (let n = 0; n < argv.length; n++) {
        const x = argv[n];
        if (ended || !x.startsWith('-')) {
            a.given.push(x);
            continue;
        }
        if (x === '--') {
            ended = true;
            continue;
        }
        if (x === '--help' || x === '-h')
            return { k: 'help' };
        if (x === '--version' || x === '-v')
            return { k: 'version' };
        if (x === '-')
            return usage(`'-' is not a path: pin reads no file from standard input (a hook's JSON comes in with --from-hook).`);
        if (x === '--from-hook') {
            a.fromHook = true;
            continue;
        }
        if (x === '--list') {
            a.list = true;
            continue;
        }
        if (x === '--rehash') {
            a.rehash = true;
            continue;
        }
        const eq = x.indexOf('=');
        const name = (eq < 0 ? x : x.slice(0, eq));
        if (!PIN_VALUE_OPTIONS.includes(name))
            return usage(`unknown option '${x}'. The options are ${PIN_OPTIONS}; ${dashed('a path')}.`);
        let value;
        if (eq >= 0)
            value = x.slice(eq + 1);
        else {
            if (n + 1 >= argv.length)
                return usage(`${name} needs a directory after it: ${name} <dir>.`);
            value = argv[++n];
            if (value.startsWith('-'))
                return usage(`${name} needs a directory after it, and '${value}' starts with '-': for a directory whose name starts with '-', write ${name}=<dir> or ${name} ./<dir>.`);
        }
        if (value === '')
            return usage(`${name} is empty: name a directory, ${name} <dir>.`);
        const key = PIN_OPTION_KEY[name], before = a[key];
        if (before !== undefined)
            return usage(`${name} is given twice ('${before}' and '${value}'): give it once.`);
        a[key] = givenPath(value);
    }
    a.paths = givenPaths(a.given);
    return a;
}
async function readHook(a, to, root) {
    // on Windows echo, which both shells there have, and which neither reads a backslash in (a dash may: printf elsewhere)
    const example = JSON.stringify({ transcript_path: WIN ? join(root, '<project>', '<session>.jsonl') : `${root}/<project>/<session>.jsonl` });
    // the JSON's own double quotes leave a path with a single quote no form that PowerShell reads too
    const where = WIN && ![example, to].every(readAlike) ? ', in Git Bash' : '';
    const byHand = `In a hook, Claude Code writes that JSON; to try it by hand${where}: ${WIN ? 'echo' : "printf '%s\\n'"} ${q(example)} | ltms pin --from-hook --to ${q(to)}${rootGiven(a)}`;
    const usage = (what) => ({ k: 'usage', message: `--from-hook reads a Claude Code hook's JSON from standard input, and ${what}. ${byHand}` });
    if (process.stdin.isTTY)
        return usage('standard input is a terminal');
    let raw;
    try {
        raw = await new Promise((done, fail) => {
            const chunks = [];
            process.stdin.on('data', (c) => chunks.push(typeof c === 'string' ? Buffer.from(c) : c));
            process.stdin.on('end', () => done(Buffer.concat(chunks)));
            process.stdin.on('error', fail);
        });
    }
    catch (e) {
        return usage(`standard input could not be read (${e?.code ?? 'error'})`);
    }
    const text = raw.toString('utf8');
    if (text.trim() === '')
        return usage(raw.length ? `standard input holds only blanks (${raw.length} bytes)` : 'standard input is empty');
    let o;
    try {
        o = JSON.parse(text);
    }
    catch {
        return usage(`standard input (${raw.length} bytes) is not JSON`);
    }
    /** What a JSON value is, in words, never the value. */
    const kind = (v) => (v === null ? 'null' : Array.isArray(v) ? 'an array' : v === '' ? 'an empty string'
        : typeof v === 'object' ? 'an object' : `a ${typeof v}`);
    if (!isRecord(o))
        return usage(`standard input holds JSON that is not an object (${kind(o)})`);
    const tp = o.transcript_path;
    if (tp === undefined) {
        const keys = Object.keys(o).map((k) => label(k, '(empty)'));
        const shown = keys.length ? `its keys: ${keys.slice(0, 8).join(', ')}${keys.length > 8 ? `, and ${keys.length - 8} more` : ''}` : 'it has no keys';
        return usage(`its JSON object has no transcript_path (${shown})`);
    }
    if (typeof tp !== 'string' || tp === '')
        return usage(`its transcript_path is not a path (${kind(tp)})`);
    return { k: 'hook', transcript: tp, project: dirname(resolve(tp)) };
}
/** A path's real path, or the path made absolute when it has none (it does not exist). */
const realOr = (p) => { try {
    return realpathSync.native(p);
}
catch {
    return resolve(p);
} };
/** p is dir or under it, by their real paths, as the library measures them (without case on darwin and win32). */
function isUnder(p, dir) {
    const fold = (x) => (process.platform === 'darwin' || process.platform === 'win32' ? x.toLowerCase() : x);
    const r = relative(fold(realOr(dir)), fold(realOr(p)));
    return r === '' || (r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r));
}
const isLink = (p) => { try {
    return lstatSync(p).isSymbolicLink();
}
catch {
    return false;
} };
/** Whether this process may read the regular file at p: access, R_OK; on Windows, where Node's access looks at no access
 *  list and calls every file readable, by opening it. */
const readable = (p) => { try {
    if (WIN)
        closeSync(openSync(p, 'r'));
    else
        accessSync(p, fsConstants.R_OK);
    return true;
}
catch {
    return false;
} };
/** What follows a command of Git Bash's that prints line n of a file (head, sed), on Windows: PowerShell's. */
const inPowerShell = (file, n) => (WIN ? ` (in PowerShell: Get-Content -Encoding UTF8 ${literalPath(file)} -TotalCount ${n}${n === 1 ? '' : ' | Select-Object -Last 1'})` : '');
/** Who may read a file: its mode and owner; on Windows, which has neither, its access list. */
const accessTo = (file) => (WIN ? `See who may read it: icacls ${windowsPath(file)}` : `See its mode and owner: ls -l ${q(file)}`);
/** Whether a pin of `root` into `dir` would be taken: nothing is there, an empty directory, or a pin that records this root
 *  (or a path that leads to it). */
function takesPins(dir, root) {
    try {
        lstatSync(dir);
    }
    catch {
        return true;
    }
    const log = join(dir, 'PINS.log');
    try {
        if (!readdirSync(dir).length)
            return true;
        const st = lstatSync(log);
        if (!st.isFile() || st.nlink > 1)
            return false;
        const fd = openSync(log, 'r'), head = Buffer.alloc(65536); // its first line names the root: the log can be long
        let first;
        try {
            first = head.toString('utf8', 0, readSync(fd, head, 0, head.length, 0)).split('\n')[0];
        }
        finally {
            closeSync(fd);
        }
        const line = JSON.parse(first);
        return isRecord(line) && line.how === 'root' && typeof line.root === 'string' && isUnder(line.root, root) && isUnder(root, line.root);
    }
    catch {
        return false;
    }
}
/** The name of a pin directory in `parent`, for an example, that a pin of `root` would be taken by: claude-pins, or, when
 *  what is there would be refused (the pins of another root, say), the first of claude-pins-2, claude-pins-3 and so on. */
function pinsName(parent, root) {
    for (let n = 1;; n++) {
        const name = n === 1 ? 'claude-pins' : `claude-pins-${n}`;
        if (takesPins(join(parent, name), root))
            return name;
    }
}
/** A pin directory for an example that this pin can be given, as a command line writes it: one in the home directory; <dir>
 *  when that is itself inside what a pin directory may not be in, and when it cannot be told (no home directory is known,
 *  or the current directory, which a relative path starts from, no longer exists). */
function pinsExample(root, paths) {
    try {
        const home = homedir(), name = pinsName(home, root);
        return [claudeConfigDir().path, root, ...paths].some((d) => isUnder(join(home, name), d)) ? '<dir>' : `~/${name}`;
    }
    catch {
        return '<dir>';
    }
}
/** The next command after a refusal, from its reason and the arguments: the paths read (the hook's, under --from-hook), and
 *  the same as they were given. */
function pinNext(r, a, paths, asGiven, root) {
    const given = asGiven.map(q).join(' ');
    const another = () => pinsExample(root, paths);
    switch (r.reason) {
        case 'to-inside-config': return `Choose a directory outside it, e.g. ltms pin ${given} --to ${another()}${rootGiven(a)}`;
        case 'to-inside-path':
        case 'to-inside-root': return `Choose a pin directory outside the paths given and outside the root, e.g. ltms pin ${given} --to ${another()}${rootGiven(a)}`;
        case 'path-inside-to': return `A pin is not pinned again: give paths under the root ${q(root)}. To check this pin: ltms pin --check ${q(a.to)}`;
        case 'path-outside-root': {
            // a project directory under the root that is a symbolic link leads outside it: pin goes by where a path leads
            const link = paths.find((p) => isLink(p) && !isUnder(p, root));
            if (link !== undefined) {
                const real = realOr(link);
                return `${q(link)} is a symbolic link to ${q(real)}, and pin measures a path by where it leads, so it does not pin through a link. To pin where it leads, into a pin directory of its own: ltms pin ${q(real)} --to <dir> --root ${q(dirname(real))}`;
            }
            return `Give paths under ${q(root)}, or name the root they are under: ltms pin ${given} --to ${q(a.to)} --root <dir>`;
        }
        case 'to-not-a-directory': return `Give a directory, new or a pin, e.g. ltms pin ${given} --to ${another()}${rootGiven(a)}`;
        case 'root-differs': {
            const rec = r.recordedRoot; // as the library read it: the log is not read again here
            if (rec === undefined)
                return 'Give the root it records with --root, or pin into another directory (--to).';
            // paths outside the root it records would be refused with that root too: only another directory takes them
            if (!paths.every((p) => isUnder(p, rec)))
                return `The paths given are not under the root it records, so pin them into another directory, e.g. ltms pin ${given} --to ${another()}${rootGiven(a)}`;
            return `Pin with the root it records: ltms pin ${given} --to ${q(a.to)} --root ${q(rec)}; or pin into another directory (--to).`;
        }
        case 'log-unreadable': {
            // head would read through a link, and wait on a FIFO: what is not a regular file is looked at with ls. One that
            // cannot be read (pin opens it before it counts its names) too: ls shows its mode and owner, where head would
            // meet the same refusal. A log with another name (a hard link) is the same file under that name, wherever it
            // is: find names them
            const log = pathIn(a.to, 'PINS.log');
            let kind = 'other';
            try {
                const s = lstatSync(log);
                kind = !s.isFile() ? 'other' : !readable(log) ? 'unreadable' : s.nlink > 1 ? 'named' : 'file';
            }
            catch { /* gone since */ }
            const elsewhereToo = 'to start a pin elsewhere, give another --to.';
            return kind === 'named' ? `Find its other names: ${WIN ? `fsutil hardlink list ${windowsPath(log)}` : `find / -samefile ${q(log)} 2>/dev/null`}; ${elsewhereToo}`
                : kind === 'file' ? `Look at its first line: head -n 1 ${q(log)}${inPowerShell(log, 1)}; ${elsewhereToo}`
                    : kind === 'unreadable' ? `${accessTo(log)}; ${elsewhereToo}`
                        : `See what it is: ls -l ${q(log)}; ${elsewhereToo}`;
        }
        case 'to-holds-files': return `Pin into a directory of its own, e.g. ltms pin ${given} --to ${q(pathIn(a.to, pinsName(a.to, root)))}${rootGiven(a)}; what it holds now: ls -A ${q(a.to)}${WIN ? ` (in PowerShell: ls -Force ${literalPath(a.to)})` : ''}`;
        case 'not-a-pin': {
            // a PINS.log that is there is looked at with ls, which reads nothing through it: one that is not a regular file (a
            // link, a FIFO, a directory) for what it is, a regular file the check could not read for its mode and owner. The
            // directory given is the pin, so it is not sent elsewhere
            const log = pathIn(a.check, 'PINS.log');
            let there = null;
            try {
                there = lstatSync(log).isFile() ? 'file' : 'other';
            }
            catch { /* no PINS.log: the directory given is not a pin */ }
            return there === 'other' ? `See what it is: ls -l ${q(log)}`
                : there === 'file' ? accessTo(log)
                    : 'Give the directory a pin wrote into (the --to of ltms pin): ltms pin --check <dir>';
        }
        default: return 'ltms pin --help has the forms.';
    }
}
/** The coverage line, its fields in the documented order. */
function coverageLine(c) {
    const f = c.files, s = c.skipped;
    return { k: 'coverage', root: c.root, to: c.to,
        files: { seen: f.seen, new: f.new, grown: f.grown, rewritten: f.rewritten, unchanged: f.unchanged, notCopied: f.notCopied, failed: f.failed }, failures: c.failures,
        partial: c.partial, skipped: { notSessionShaped: s.notSessionShaped, symlinks: s.symlinks, memory: s.memory, git: s.git },
        bytesCopied: c.bytesCopied, keptSourceGone: c.keptSourceGone, lastLog: c.lastLog, ms: c.ms };
}
/** --list: one line per line appended to PINS.log for a file. */
function listLine(l) {
    return { k: 'pin', rel: l.rel, how: l.how, bytes: l.bytes, prev: l.prev ? l.prev.bytes : null, ...(l.kept === undefined ? {} : { kept: l.kept }) };
}
/** --check's first line: the counts, the staleness and the time of the last log line. */
function checkLine(r) {
    const s = r.staleness;
    return { k: 'check', dir: r.dir, root: r.root, lines: r.lines, versions: r.versions, files: r.files, mismatches: r.mismatches.length,
        chainBreaks: r.chainBreaks.length, unreadableLines: r.unreadableLines.length, unlogged: r.unlogged.length, temps: r.temps, lock: r.lock,
        lastLog: r.lastLog,
        staleness: s === null ? null : { root: s.root, fromLog: s.fromLog, sources: s.sources, missing: s.missing, longer: s.longer, unfinished: s.unfinished, projectsNotPinned: s.projectsNotPinned, failed: s.failed, tooLarge: s.tooLarge },
        ms: r.ms };
}
const jsonLine = (o) => JSON.stringify(o) + '\n';
/** How long ago an ISO time was, in the unit that reads best; '' when it cannot be read. */
function ago(iso) {
    const ms = iso === null ? NaN : Date.now() - Date.parse(iso);
    if (!(ms >= 0))
        return '';
    const min = Math.round(ms / 60000);
    return min < 120 ? `${min} min ago` : min < 2880 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} days ago`;
}
function printPinned(r, a, asGiven, root) {
    const c = r.coverage, f = c.files;
    out(jsonLine(coverageLine(c)) + r.failures.map((x) => jsonLine({ k: 'failure', path: x.path, rel: x.rel, op: x.op, code: x.code })).join('')
        + (a.list ? r.lines.filter((l) => l.rel !== undefined).map((l) => jsonLine(listLine(l))).join('') : ''));
    for (const n of r.notices)
        err(`ltms pin: ${n}`);
    if (r.failures.length) {
        const x = r.failures[0];
        // a lock that is not a regular file stops a pin before any file, at every pin until it is gone: what is at its name
        // is looked at with ls, which reads nothing through it
        const look = x.op === 'lock' && x.code === 'not-a-regular-file' ? ` See what is at the lock: ls -l ${q(x.path)}` : '';
        err(`ltms pin: ${plural(r.failures.length, 'failure', 'failures')}, each named on stdout ("k":"failure": the path, the step and the error code; the first: ${x.op} ${q(x.path)}, ${x.code}). Every file pinned is whole and in PINS.log; once the cause is fixed, the same command pins the rest.${look}`);
        return 1;
    }
    if (f.seen === 0) {
        const s = c.skipped;
        err(`ltms pin: nothing to pin under ${asGiven.map(q).join(', ')}: no file there is of a transcript's shape (<name>.jsonl and <name>.jsonl.superseded-* in a project directory, and the files under a session's subagents/, tool-results/, workflows/ and mcp-tasks/); passed over: ${plural(s.notSessionShaped, 'other file', 'other files')}, ${plural(s.symlinks, 'symbolic link', 'symbolic links')}, ${plural(s.memory, 'memory/ directory', 'memory/ directories')} and ${plural(s.git, '.git directory', '.git directories')}. Pin a project directory under the root, e.g. ltms pin ${q(root)} --to ${q(a.to)}${rootGiven(a)}`);
    }
    return r.interrupted !== null ? 1 : 0;
}
/** A pinned rel's source is there, under the root PINS.log records, as itself: a regular file at that path whose real path
 *  is the root's real path and rel (no symbolic link on the way to it under the root, or at its end), so that a pin of
 *  its project with that root is not refused for leading elsewhere. The root itself may be reached through a link: a
 *  pin takes a root whose recorded path leads to the same directory (S368, the adversarial reading's B4). Nothing of the
 *  file is read. */
function sourceThere(root, rel) {
    const p = join(root, ...rel.split('/'));
    try {
        return lstatSync(p).isFile() && realpathSync.native(p) === join(realpathSync.native(root), ...rel.split('/'));
    }
    catch {
        return false;
    }
}
function printChecked(r) {
    out(jsonLine(checkLine(r)) + r.mismatches.map((m) => jsonLine({ k: 'mismatch', rel: m.rel, copy: m.copy, line: m.line, want: m.want, got: m.got })).join('')
        + r.chainBreaks.map((b) => jsonLine({ k: 'chain', line: b.line, want: b.want, got: b.got })).join('')
        + r.unreadableLines.map((n) => jsonLine({ k: 'unreadable', line: n })).join('')
        + r.unlogged.map((rel) => jsonLine({ k: 'unlogged', rel })).join(''));
    for (const n of r.notices)
        err(`ltms pin: ${n}`);
    const log = q(join(r.dir, 'PINS.log'));
    // a PINS.log with another name makes every pin into this directory a refusal (the notice above says so): no pin
    // command is given until it has one name again
    const pinRuns = r.logNames <= 1;
    const damage = r.mismatches.length + r.chainBreaks.length + r.unreadableLines.length;
    // whether the closing line gives the --rehash command: a pin run before it could record a damaged copy as a version
    // and keep it as an old copy (README, Limits), so the line on the files behind the pin then gives no pin command
    let rehashGiven = false;
    if (damage) {
        const first = r.mismatches[0]?.line ?? r.chainBreaks[0]?.line ?? r.unreadableLines[0];
        const parts = [`ltms pin: ${q(r.dir)} does not hold what ${log} records: ${plural(r.mismatches.length, 'mismatch', 'mismatches')}, ${plural(r.chainBreaks.length, 'chain break', 'chain breaks')} and ${plural(r.unreadableLines.length, 'line that is not a log line', 'lines that are not log lines')}, each on stdout with its line in PINS.log`,
            `To read the first: sed -n '${first}p' ${log}${inPowerShell(join(r.dir, 'PINS.log'), first)}`];
        // The --rehash command, for the current copies with a mismatch whose source is there, of the sweep's shape (one a
        // pin copies): it writes back what the sources still hold, and a check run again says what remains. Nothing here
        // predicts which mismatches that clears (a kept copy is never written again; a source may no longer hold a
        // version). Only when PINS.log records its root, which the rels are measured from and a pin into this directory
        // needs. The command names projects, not the whole root; and a file the walk of its project directory does not
        // reach (under .git, or memory/ directly under a project directory) by its own path: a file given by itself is
        // pinned whatever directories it is under
        const root = r.root;
        if (root !== null && pinRuns) {
            const sources = r.mismatches.filter((m) => m.copy === m.rel && isSweepShaped(root, m.rel) && sourceThere(root, m.rel));
            const paths = [...new Set(sources.map((m) => join(root, ...(projectPinReaches(m.rel) ? [m.rel.split('/')[0]] : m.rel.split('/')))))];
            if (paths.length) {
                parts.push(`To write back into the current copies what their sources still hold (ltms pin --check, run again, then says what remains): ltms pin ${paths.map(q).join(' ')} --to ${q(r.dir)} --root ${q(root)} --rehash`);
                rehashGiven = true;
            }
        }
        // every part after the first ends in a command, so the line has no closing period
        err(parts.join('. '));
    }
    // while PINS.log has another name, the notice above says once that every pin is refused: no line says what a next pin
    // would do
    if (r.unlogged.length)
        err(`ltms pin: ${plural(r.unlogged.length, 'file', 'files')} in ${q(r.dir)} ${r.unlogged.length === 1 ? 'is' : 'are'} named by no line in PINS.log (on stdout, "k":"unlogged")${pinRuns ? '; the next pin records each with a recovered line' : ''}.`);
    if (r.temps)
        err(`ltms pin: ${plural(r.temps, 'temp file', 'temp files')} in ${q(r.dir)} ${r.temps === 1 ? 'was' : 'were'} left by a pin that stopped${pinRuns ? `; the next pin removes ${r.temps === 1 ? 'it if a copy holds what it holds (or its source, for a .jsonl write cut short), and otherwise keeps it as a kept copy' : 'each one whose bytes a copy holds (or its source, for a .jsonl write cut short), and keeps any other as a kept copy'}` : ''}.`);
    if (r.lock)
        err(`ltms pin: ${q(join(r.dir, '.ltms-pin.lock'))} names pid ${r.lock.pid} on ${r.lock.host}, since ${r.lock.started}: a pin is running, or one stopped without removing it${pinRuns ? ' (the next pin takes over a lock whose pid is no longer running on this host)' : ''}.`);
    const s = r.staleness;
    if (s !== null && s.failed) {
        const look = (dir) => (WIN ? `icacls ${windowsPath(dir)}` : `ls -ld ${q(dir)}`);
        let rootCode = null; // the root itself, read again here to name its code: it fails the whole count
        try {
            readdirSync(s.root);
        }
        catch (e) {
            rootCode = e?.code ?? 'Error';
        }
        err(rootCode !== null
            ? `ltms pin: the root ${q(s.root)} could not be read (${rootCode}), so no file under it was counted, and the counts of files missing from the pin are short of the truth. Check it: ${look(s.root)}`
            : `ltms pin: ${plural(s.failed, 'directory', 'directories')} under the root ${q(s.root)} could not be read, so the counts of files missing from the pin are short of the truth. Check it: ${look(s.root)}`);
    }
    if (s !== null && (s.missing || s.longer)) {
        const when = r.lastLog === null ? '' : ` (PINS.log's last line: ${r.lastLog}${ago(r.lastLog) ? `, ${ago(r.lastLog)}` : ''})`;
        // the pin command runs as printed: into this directory, with --root naming the root PINS.log records (a pin into it is
        // refused under any other, and the default root may be another), so only when that is the root walked here
        const command = !pinRuns ? ''
            : rehashGiven ? ' To pin them, first run the --rehash command above: a pin run before it may record a damaged copy as a version. ltms pin --check, run again, then says what remains.'
                : r.root !== null && s.root === r.root ? ` To pin them: ltms pin ${q(s.root)} --to ${q(r.dir)} --root ${q(r.root)}`
                    : '';
        err(`ltms pin: ${plural(s.missing, 'file', 'files')} under the root ${q(s.root)} ${s.missing === 1 ? 'is' : 'are'} missing from the pin, and ${s.longer} ${s.longer === 1 ? 'is' : 'are'} longer than ${s.longer === 1 ? 'its copy' : 'their copies'}${when}.${command}`);
    }
    // longer only by a line not yet finished: a pin would copy nothing of it, so no command is given
    if (s !== null && s.unfinished) {
        const one = s.unfinished === 1;
        err(`ltms pin: ${plural(s.unfinished, 'file', 'files')} under the root ${q(s.root)} ${one ? 'ends' : 'end'} in an unfinished line, which a pin does not copy: ${one ? 'it is longer than its copy' : 'they are longer than their copies'} only by that line, and ${one ? 'is' : 'are'} not counted as longer.`);
    }
    // while PINS.log has another name every pin into this directory is refused: the pins have stopped, and a check run
    // from cron says so by its status too (S368, the adversarial reading's B3)
    // a source larger than a pin can address: every pin fails on it, so the pin is behind it for good (S368, B5; until
    // 0.2.1 the limit was 2 GiB, since a pin read each file whole: S369)
    if (s !== null && s.tooLarge)
        err(`ltms pin: ${plural(s.tooLarge, 'file', 'files')} under the root ${q(s.root)} ${s.tooLarge === 1 ? 'is' : 'are'} larger than a pin can address (2^53 - 1 bytes): every pin fails on ${s.tooLarge === 1 ? 'it' : 'them'} (ERR_FS_FILE_TOO_LARGE), and no copy of ${s.tooLarge === 1 ? 'its' : 'their'} later lines is kept.`);
    return damage || (s !== null && (s.failed || s.tooLarge)) || !pinRuns ? 1 : 0;
}
async function pinMain(argv) {
    const a = readPinArgs(argv);
    if (a.k === 'help') {
        out(PIN_HELP);
        return 0;
    }
    if (a.k === 'version')
        return printVersion();
    if (a.k === 'usage') {
        err(`ltms pin: ${a.message}`);
        return 2;
    }
    const config = claudeConfigDir().path; // the rule's one copy, in pin.ts
    const root = a.root ?? pathIn(config, 'projects');
    if (a.check !== undefined) {
        const extra = [...a.given.map(q), ...(a.to === undefined ? [] : [`--to ${q(a.to)}`]), ...(a.fromHook ? ['--from-hook'] : []), ...(a.list ? ['--list'] : []), ...(a.rehash ? ['--rehash'] : [])];
        if (extra.length) {
            err(`ltms pin: --check reads a pin and takes only --root besides it, and ${extra.join(', ')} ${extra.length === 1 ? 'was' : 'were'} given too. To check: ltms pin --check ${q(a.check)}`);
            return 2;
        }
        const r = await checkPin(a.check, a.root === undefined ? {} : { root: a.root });
        if (r.k === 'refused') {
            err(`ltms pin: ${r.message} ${pinNext(r, a, [], [], root)}`);
            return 2;
        }
        if (r.k === 'busy') {
            err(`ltms pin: ${r.message}`);
            return 1;
        }
        return printChecked(r);
    }
    if (a.fromHook && a.paths.length) {
        err(`ltms pin: --from-hook takes the path from the hook's JSON, so it takes no paths, and ${a.given.map(q).join(', ')} ${a.given.length === 1 ? 'was' : 'were'} given. In a hook: ltms pin --from-hook --to ${a.to === undefined ? '<dir>' : q(a.to)}${rootGiven(a)}`);
        return 2;
    }
    if (a.to === undefined) {
        const what = a.fromHook ? '--from-hook' : a.given.length ? a.given.map(q).join(' ') : q(root);
        err(`ltms pin: ${a.paths.length || a.fromHook ? 'no --to' : 'no paths and no --to'}: name the directory to write the copies into, outside Claude Code's config directory ${q(config)}, e.g. ltms pin ${what} --to ${pinsExample(root, a.paths)}${rootGiven(a)}`);
        return 2;
    }
    let paths = a.paths, asGiven = a.given;
    if (a.fromHook) {
        const h = await readHook(a, a.to, root);
        if (h.k === 'usage') {
            err(`ltms pin: ${h.message}`);
            return 2;
        }
        err(`ltms pin: --from-hook: the hook names ${q(h.transcript)}, so the path to pin is its directory ${q(h.project)}.`);
        paths = asGiven = [h.project];
    }
    if (!paths.length) {
        err(`ltms pin: no paths: give the directories or files to pin, under the root ${q(root)}, e.g. ltms pin ${q(root)} --to ${q(a.to)}${rootGiven(a)}; in a hook, ltms pin --from-hook --to ${q(a.to)}${rootGiven(a)}`);
        return 2;
    }
    const r = await pinPaths(paths, { to: a.to, root, configDir: config, rehash: a.rehash });
    if (r.k === 'refused') {
        err(`ltms pin: ${r.message} ${pinNext(r, a, paths, asGiven, root)}`);
        return 2;
    }
    if (r.k === 'busy') {
        err(`ltms pin: ${r.message}`);
        return 1;
    }
    return printPinned(r, a, asGiven, root);
}
// ---- ltms shapes --------------------------------------------------------------------------------------------------
// The command around ./shapes.js (shapes.ts): the arguments, which vocabulary to read, the messages and the exit status.
// A report leaves only through writeReport, which checks each line against the report's closed language just before it
// writes it. The review list (--unlisted), which holds what the transcripts write and says on every line that it is
// not to be sent, is the command's only other output.
/** The vocabularies that ship with ltms, by the name --supplier takes: files of the package's vocab/, beside dist/. */
const SHAPES_SUPPLIERS = { 'claude-code': 'claude-code.docs.json' };
const SHAPES_SUPPLIER = 'claude-code';
const SHAPES_OPTIONS = '--supplier, --vocabulary, --floor, --allow, --max-line, --check, --unlisted, --help and --version';
/** What each option that takes a value takes, for the message when it is given none. */
const SHAPES_VALUES = {
    '--supplier': `the program whose vocabulary to read (${Object.keys(SHAPES_SUPPLIERS).join(', ')})`,
    '--vocabulary': 'a vocabulary file',
    '--floor': `a whole number of files from ${SHAPES_MIN_FLOOR} to ${Number.MAX_SAFE_INTEGER}, the files a path must be seen in to be printed`,
    '--allow': 'a key path to print, such as .message.newField, or a path and a value, .type=newType',
    '--max-line': 'the longest line to read, in bytes',
    '--check': 'the report to check',
};
const SHAPES_HELP = help(`ltms shapes <path>... [--supplier <name> | --vocabulary <file>] [--floor <n>]
            [--allow <path>[=<value>]]... [--max-line <bytes>]
ltms shapes --check <report> [--supplier <name> | --vocabulary <file>]
ltms shapes --unlisted <path>... [--supplier <name> | --vocabulary <file>]
            [--allow <path>[=<value>]]... [--max-line <bytes>]

Prints a report of the shape of transcripts: their record kinds, key paths,
JSON types, classes of strings and numbers, counts, and the versions of the
program that wrote them, never their content. It is made to be sent (to the
maintainers of ltms, say): the report is checked against its closed language
whole, every line and the place of each, before any of it is written, so a
defect in the reading can make a count wrong but cannot put a word of a
transcript in it.
  ltms shapes ~/.claude/projects/-home-me-my-app > shapes.txt
  ltms shapes --check shapes.txt
Save the report outside the folder you read, under a name that does not end
in .jsonl. A path is a transcript, or a directory: every .jsonl under it, at
any depth. Under a directory, symbolic links are counted, not followed; an
entry named .jsonl that is not a regular file (a pipe, a socket) is counted,
not read; a name that is not valid UTF-8 is reported by its bytes (\\xHH) and
counted as failed; a directory met twice (the same device and inode) is read
once, and one met again under a path given (a bind mount of a directory
inside itself) is counted in a warning, as search counts it. A file whose
first line is a report's or an --unlisted list's is not read: a warning
names it. Each line is read alone, as JSON.

Every string in a report is one of:
  - the report's own field names and words, such as (unlisted) and (rare);
  - a count, as a power-of-two bucket: 0, 1, 2-3, 4-7, 8-15, and so on (a
    number of distinct names, or an array's length, stops at 64+);
  - a JSON type, a class of strings or a class of numbers (below);
  - a key path or a value from the vocabulary (named in the first line, with
    the sha256 of its file), or one named with --allow (listed there too);
  - a version, by the version rule: three parts joined by '.', of 1 to 4,
    1 to 4 and 1 to 6 digits, none of more than one digit starting with 0
    (2.1.300; not 01.2.3, 31337.1.1 or 2.1.300-beta), read where the
    vocabulary says one is, and printed as written: it can be a date, when
    a program writes its version as one (2026.11.15).
A key the vocabulary does not hold prints as *, and nothing below it is
read; a value it does not hold prints as (unlisted). A path seen in fewer
files than the floor is not printed (its kind's rare line counts it), and a
count over fewer files than the floor is added into (rare). Before you send
a report, read its first line's allowed list (the only words in it you
chose, but those of a vocabulary you gave with --vocabulary: read that file
too), and run ltms shapes --check on it. To send it, open an issue at
${ISSUES}
(it is public: anyone can read it), attach the report file, and write which
program and version wrote the transcripts.

--supplier <name>     the vocabulary that ships with ltms for that program:
                      claude-code (the default), built from ltms's own
                      public docs and parser
--vocabulary <file>   a vocabulary file instead (its format,
                      ltms-shapes-vocabulary/0, is in the README's section
                      on ltms shapes: The vocabulary file). A field it does
                      not name, or a path in kinds, versions or values that
                      paths does not list, is a usage error
--floor <n>           the files a path must be seen in to be printed
                      (default ${SHAPES_FLOOR}; a whole number from ${SHAPES_MIN_FLOOR} to
                      ${Number.MAX_SAFE_INTEGER})
--allow <path>        print this key path, written like .message.newField or
                      .list[].name, and every path above it; repeatable.
                      Each name: an optional $ or @, then an ASCII letter or
                      _, then ASCII letters, digits and _ : + -, at most 64
                      after the $ or @
--allow <path>=<value>
                      print this value at this path; repeatable. At the kind
                      path or a sub-kind's path, a value with no ':' (':'
                      joins a kind and its sub-kind: system:turn_duration)
--max-line <bytes>    the longest line read (default 67108864, 64 MiB; from
                      1024 to the longest string this Node can hold): a
                      longer one is counted, as its bytes pass, and never
                      read
--check <report>      is this report in its language: every token of it,
                      and every line in its place? Give the vocabulary the
                      report was made with. It cannot tell whether ltms
                      wrote the report
--unlisted            NOT a report: the names and values the vocabulary does
                      not hold, as the transcripts write them, with exact
                      counts and the --allow that would print each, for
                      your own review. Every line says "send":false, and
                      --check refuses it: do not send it

The report's lines, in this order, each a JSON object, its fields in the
order given below; each kind's lines in ltms's order, none twice (versions
in numeric order, kinds and rare lines by kind, paths by kind and path):

The first line, k "shapes":
  format        "ltms-shapes/0"
  vocabulary    [{name, sha256 (the first 12 hex digits of its file's),
                paths, values (how many it lists)}]
  floor         the files a path must be seen in to be printed
  allowed       the --allow arguments, sorted
  files         read, failed
  lines         records; blank, notJson, notObject: lines that are not
                records; tooLong: lines longer than --max-line, not read

A version line, k "version", one per version in force:
  v             a version, by the version rule above; (none): the records
                before their file's first version; (withheld): a value at a
                version path that does not follow the rule
  records       the records under it
  files         the files they are in

A kind line, k "kind", one per record kind:
  kind          the value at the vocabulary's kind path, joined with its
                sub-kind where the vocabulary names one (system:api_error);
                at either path, (unlisted) for a string the vocabulary
                lacks, (none) when the record has none, (not a string) for
                another type: (none), system:(none), system:(unlisted);
                and (all) for every record when the vocabulary names no
                kind path. The vocabulary that ships lists one attachment
                type, queued_command: an attachment record of any other
                type is attachment:(unlisted) (--unlisted names its type)
  records       the records of that kind
  files         the files they are in
  versions      the records per version

A path line, k "path", one per kind and path seen in floor files or more:
  kind          the record kind
  path          vocabulary steps, then one .* step (the keys the vocabulary
                lacks, merged) or one [] step (the elements of an array
                whose elements it does not name)
  n             the occurrences
  files         the files it occurs in
  first, last   the lowest and highest version in force where it occurs
  types         array, boolean, null, number, object, string
  strings       empty, uuid, iso8601-utc, iso8601-offset, iso8601-local,
                date, version (by the version rule), digits, hex (8 or more
                hex digits), label (a label by the label rule), text
  numbers       int, float, epoch-s, epoch-ms (whole seconds or milliseconds
                between 2000 and 2100)
  booleans      true, false
  lengths       the arrays' lengths: 0, 1, 2-3, ... 32-63, 64+
  values        only at a value path: the vocabulary's values, (unlisted)
  names         only on a .* line: the distinct names merged there, up to
                64+
Every count on these lines is a bucket, and each one over fewer files than
the floor is added into (rare).

A rare line, k "rare", one per kind with path lines under the floor:
  kind          the record kind
  paths         how many of its path lines are under the floor
  n             their occurrences

The last line, k "end":
  lines         the lines of the report, this one included, so a cut
                report shows

The --unlisted list, never a report:
  k             unlisted-review (the first line, with a note), unlisted (a
                name), unlisted-more (the occurrences past the first 2048
                names or values at a path), unlisted-value (a value)
  send          false
  note          on the first line: what the list is, and not to send it
  at            the .* path the name was merged into, or the path of the
                value: a path that lists values, the kind path or a
                sub-kind's path (listed there or not)
  name, value   as the transcripts write it
  n, files      exact counts
  allow         the --allow argument that would print it; null when none
                can (a name that is not a field name, a value that is not a
                label or holds ':' at the kind path or a sub-kind's path)

stderr holds the files and directories that could not be read, by their
paths, and, once every line is written, one closing line with the totals
and the time; the report holds no path and no exact count, and no time but
a version written as a date (above). --unlisted's closing line gives the
names and the values it lists, apart, and the occurrences past the first
2048 names or values at a path, which it counts and does not list (it keeps
no name past them, so it cannot say how many names they are).

Exit status: 0 when every file was read and every line written to stdout;
1 when a file could not be read, when the report failed its language at
the write (a bug in ltms: none of it is then written, and stderr says why),
or when the write to stdout failed (a reader that stopped before the end,
as head can, or a full disk: stderr says the output was cut and how many
of its lines were written, and gives no closing line); --check: 0 when the
report is in its language, every token and every line in its place, 1 when
not or when it cannot be read; 2 on a usage error. A reader can still drop
lines a write gave it (head -1 on a report a pipe holds whole: exit 0), so
whether a saved report is whole is told by its end line and --check.
`);
/** shapes' arguments, or the exit status of a usage error already reported (or of --help, --version). */
function readShapesArgs(args) {
    const usage = (m) => { err(`ltms shapes: ${m}`); return 2; };
    const a = { paths: [], supplier: null, vocabulary: null, floor: null, allow: [], maxLine: null, check: null, unlisted: false };
    let ended = false;
    for (let i = 0; i < args.length; i++) {
        const x = args[i];
        if (!ended && x === '--') {
            ended = true;
            continue;
        }
        if (!ended && x === '-')
            return usage(`reading from standard input ('-') is not supported. Give the transcripts' folder or files, e.g. ltms shapes ~/.claude/projects/<project> > shapes.txt`);
        if (ended || !x.startsWith('-')) {
            a.paths.push(x);
            continue;
        }
        if (x === '--help' || x === '-h') {
            out(SHAPES_HELP);
            return 0;
        }
        if (x === '--version' || x === '-v')
            return printVersion();
        const eq = x.indexOf('='), name = eq < 0 ? x : x.slice(0, eq);
        if (name === '--unlisted') {
            if (eq >= 0)
                return usage(`--unlisted takes no value; '${x}' gives it one.`);
            a.unlisted = true;
            continue;
        }
        if (!Object.hasOwn(SHAPES_VALUES, name))
            return usage(`unknown option '${x}'. The options are ${SHAPES_OPTIONS}; ${dashed('a path')}.`);
        let v;
        if (eq >= 0)
            v = x.slice(eq + 1);
        else if (i + 1 < args.length)
            v = args[++i];
        else
            return usage(`${name} needs a value after it: ${SHAPES_VALUES[name]}.`);
        if (name === '--supplier' || name === '--vocabulary') {
            if (a.supplier !== null || a.vocabulary !== null)
                return usage('--supplier and --vocabulary each name the vocabulary: give one of them, once.');
            if (name === '--vocabulary') {
                a.vocabulary = givenPath(v);
                continue;
            }
            if (!Object.hasOwn(SHAPES_SUPPLIERS, v))
                return usage(`no vocabulary ships with ltms for '${v}': the suppliers are ${Object.keys(SHAPES_SUPPLIERS).join(', ')}. To read with a vocabulary of your own, give --vocabulary <file>.`);
            a.supplier = v;
        }
        else if (name === '--floor') {
            // a whole number a double holds exactly: past 2^53 - 1, Number() would round it, and the floor applied and printed
            // would not be the one given (S374's closure read, U7)
            if (!/^\d+$/.test(v) || !Number.isSafeInteger(Number(v)) || Number(v) < SHAPES_MIN_FLOOR)
                return usage(`--floor takes a whole number of files from ${SHAPES_MIN_FLOOR} to ${Number.MAX_SAFE_INTEGER} (the default is ${SHAPES_FLOOR}); '${v}' is not one.`);
            a.floor = Number(v);
        }
        else if (name === '--max-line') {
            if (!/^\d+$/.test(v) || Number(v) < 1024 || Number(v) > bufferConstants.MAX_STRING_LENGTH)
                return usage(`--max-line takes a number of bytes from 1024 to ${bufferConstants.MAX_STRING_LENGTH} (the longest string this Node can hold); '${v}' is not one.`);
            a.maxLine = Number(v);
        }
        else if (name === '--allow')
            a.allow.push(v);
        else {
            if (a.check !== null)
                return usage('--check reads one report: give it once.');
            a.check = givenPath(v);
        }
    }
    if (a.check !== null) {
        const extra = [...a.paths.map(q), ...(a.floor === null ? [] : ['--floor']), ...a.allow.map((s) => `--allow ${q(s)}`), ...(a.maxLine === null ? [] : ['--max-line']), ...(a.unlisted ? ['--unlisted'] : [])];
        if (extra.length)
            return usage(`--check reads a report, and takes only --supplier or --vocabulary besides it (the report's first line says what it allowed), and ${extra.join(', ')} ${extra.length === 1 ? 'was' : 'were'} given too. To check: ltms shapes --check ${q(a.check)}`);
        return a;
    }
    if (a.unlisted && a.floor !== null)
        return usage('--unlisted lists every name, in any number of files: it takes no --floor.');
    if (!a.paths.length)
        return usage(`no paths: give the transcripts or their folder (every .jsonl under a directory is read), e.g. ltms shapes ~/.claude/projects/<project> > shapes.txt`);
    a.paths = givenPaths(a.paths);
    return a;
}
/** An error of the file system (it names its system call), as against a bug in ltms. */
const isReadError = (e) => e instanceof Error && typeof e.code === 'string' && typeof e.syscall === 'string';
/** shapes, with an internal error outside any one file reported by its kind and its place, never its message. */
function shapesMain(args) {
    try {
        return shapesRun(args);
    }
    catch (e) {
        return stoppedBy('shapes', e);
    }
}
function shapesRun(args) {
    const started = Date.now();
    const a = readShapesArgs(args);
    if (typeof a === 'number')
        return a;
    const shipped = a.vocabulary === null;
    const file = a.vocabulary ?? fileURLToPath(new URL(`../vocab/${SHAPES_SUPPLIERS[a.supplier ?? SHAPES_SUPPLIER]}`, import.meta.url));
    // the --check command a closing line gives: the same vocabulary, named as it was named
    const vocabularyArg = shipped ? (a.supplier === null ? '' : ` --supplier ${a.supplier}`) : ` --vocabulary ${q(file)}`;
    // what to read before a report is sent: its allowed list, and a vocabulary given with --vocabulary, named as it was
    // given, whose words the person chose too, as the README's section and --help say (S375's known issue k2)
    const toRead = shipped ? "its first line's allowed list" : `its first line's allowed list and the words of the vocabulary you gave, '${file}' (you chose them too)`;
    let V;
    try {
        V = loadVocabulary(file);
    }
    catch (e) {
        if (e instanceof ShapesUsageError) {
            err(`ltms shapes: ${e.message}`);
            return 2;
        }
        if (!isReadError(e))
            throw e;
        if (shipped) {
            err(`ltms shapes: cannot read the vocabulary that ships with ltms, '${file}' (${e.code}): the package is incomplete. Install it again, or give a vocabulary with --vocabulary <file>.`);
            return 1;
        }
        err(`ltms shapes: cannot read the vocabulary '${file}' (${e.code}). Check the path.`);
        return 2;
    }
    if (a.check !== null)
        return shapesCheck(a.check, V);
    let allowed;
    try {
        allowed = applyAllow(V, a.allow);
    }
    catch (e) {
        if (e instanceof ShapesUsageError) {
            err(`ltms shapes: ${e.message}`);
            return 2;
        }
        throw e;
    }
    // a kinds.sub entry for a kind that neither the vocabulary nor --allow lists at the kind path does not apply in this
    // run (S375's known issue k5, as S376 decided it: a warning, not a refusal)
    for (const t of inapplicableSubKinds(V))
        err(`ltms shapes: warning: the vocabulary's kinds.sub[${JSON.stringify(t)}] does not apply in this run: neither values nor --allow lists ${JSON.stringify(t)} at the kind path, ${V.kindPath}, so such records print as (unlisted) before their sub-kind is read; --allow ${V.kindPath}=${t} applies it.`);
    const found = collectFiles(a.paths);
    for (const f of found.failed)
        err(isReadError(f.error) ? cannotRead('shapes', literalTilde(f.path), f.error) : `ltms shapes: cannot read '${literalTilde(f.path)}' (${internalError(f.error)}).`);
    // a name that is not valid UTF-8, as search reports one: by its bytes, counted as failed (S374's closure read, S7)
    for (const b of found.notUtf8) {
        const at = `'${pathIn(b.dir, escapedName(b.name))}'`;
        err(`ltms shapes: cannot read ${b.isDir ? `the directory ${at}` : at} (the bytes of its name that are not printable ASCII written as ${BS}xHH): its name is not valid UTF-8, and ltms reads paths as text, so ${b.isDir ? 'the files under it are' : 'it is'} not read. Give it a UTF-8 name to read it; ${showsNames(b.dir)}.`);
    }
    const S = readShapes(V, found.files, { maxLine: a.maxLine ?? SHAPES_MAX_LINE, unlisted: a.unlisted });
    for (const f of S.failures) {
        err(isReadError(f.error) ? cannotRead('shapes', literalTilde(f.file), f.error)
            : `ltms shapes: '${literalTilde(f.file)}': stopped with an internal error (${internalError(f.error)}), so it counts as failed, and the report counts what was read of it before. This is ${A_BUG}; the other files are read as usual.`);
    }
    S.filesFailed += found.failed.length + found.notUtf8.length;
    // the entries named .jsonl that are not regular files, counted as search counts them (S374's closure read, U13)
    const notRegular = (where) => (found.special === 1
        ? `1 entry named .jsonl ${where} is not a regular file, such as a pipe or a socket, and was not read`
        : `${found.special} entries named .jsonl ${where} are not regular files, such as pipes or sockets, and were not read`);
    if (!found.files.length && !found.failed.length && !found.notUtf8.length)
        err(`ltms shapes: warning: no .jsonl file was found under the paths given${found.special ? ` (${notRegular('there')})` : ''}, so the ${a.unlisted ? 'list' : 'report'} counts nothing. ${TRANSCRIPTS_HINT}`);
    else if (found.special)
        err(`ltms shapes: warning: ${notRegular('under the directories given')}.`);
    if (found.symlinks)
        err(`ltms shapes: ${plural(found.symlinks, 'symbolic link', 'symbolic links')} met under the directories given ${found.symlinks === 1 ? 'was' : 'were'} not followed.`);
    // a directory met again (a bind mount of a directory inside itself), in search's words (S375's known issue k15)
    if (found.again)
        err(`ltms shapes: warning: ${metAgain(found.again)}.`);
    if (S.skipped.length) {
        // ltms shapes' own output, not transcripts: not read, counted and named (S374's closure read, U5)
        const n = S.skipped.length, named = S.skipped.slice(0, 4).map((f) => `'${literalTilde(f)}'`), more = n - named.length;
        err(`ltms shapes: warning: ${n === 1 ? '1 file under the paths given is a report of ltms shapes or an --unlisted list, not a transcript, so it was' : `${n} files under the paths given are reports of ltms shapes or --unlisted lists, not transcripts, so they were`} not read: ${more ? `${named.join(', ')} and ${more} more` : listed(named)}. Save a report outside the folder you read, under a name that does not end in .jsonl.`);
    }
    const secs = () => ((Date.now() - started) / 1000).toFixed(1);
    if (a.unlisted) {
        // NOT a report: the names and values as the transcripts write them, for the person's own review
        const review = reviewLines(S, V);
        const reviewParts = [];
        for (let i = 0; i < review.length; i += 1000)
            reviewParts.push(review.slice(i, i + 1000).map((o) => JSON.stringify(o) + '\n').join(''));
        // what the list holds, names and values apart, and what it counted past the cap without listing it: the occurrences,
        // since no name or value past the cap is kept (S374's closure read, U8 and S5)
        const t = reviewTotals(review);
        const more = t.moreNamePaths + t.moreValuePaths
            ? `; past the first ${SHAPES_NAMES_PER_PATH} at a path, ${plural(t.moreNames, 'occurrence', 'occurrences')} of names (at ${plural(t.moreNamePaths, 'path', 'paths')}) and ${t.moreValues} of values (at ${plural(t.moreValuePaths, 'path', 'paths')}) are counted on unlisted-more lines, not listed`
            : ', every one met';
        const head = `ltms shapes --unlisted: ${plural(S.filesRead, 'file', 'files')} read (${S.filesFailed} failed), ${plural(S.records, 'record', 'records')}; `;
        // the closing line once every line is written; at a write that fails, what was cut instead (S374's closure read, U9)
        outParts(reviewParts, (e, parts) => {
            if (e) {
                err(`${head}${shapesCut('list', e, linesIn(reviewParts, parts), review.length)} The list is incomplete.`);
                return;
            }
            err(`${head}listed: ${plural(t.names, 'name', 'names')} (at ${plural(t.namePaths, '.* path', '.* paths')}) and ${plural(t.values, 'value', 'values')} (at ${plural(t.valuePaths, 'path', 'paths')}) the vocabulary does not hold, as the transcripts write them${more}; ${secs()} s. This list is for your own review, not a report: do not send it. To print a name in a report, rerun without --unlisted, with the --allow its line gives.`);
        });
        return S.filesFailed ? 1 : 0;
    }
    const floor = a.floor ?? SHAPES_FLOOR;
    const report = buildReport(V, S, floor, allowed);
    // the parts writeReport hands its writer, and nothing else, go out through outParts, which reports a write that fails
    const reportParts = [];
    const w = writeReport(report.lines, shapesLanguage(V, allowed, { floor, lines: report.lines.length }), (text) => { reportParts.push(text); });
    if (w.refused) {
        // the report is checked whole before any of it is written: none of a report that fails is
        const first = w.reasons[0];
        err(`ltms shapes: ${plural(w.refused, 'line', 'lines')} failed the report's own language at the write, so none of the report was written (the first, line ${first.line}: ${first.why}). This is ${A_BUG}.`);
        err(`ltms shapes: ${plural(S.filesRead, 'file', 'files')} read (${S.filesFailed} failed), ${plural(S.records, 'record', 'records')}; no report was written; ${secs()} s.`);
        return 1;
    }
    const head = `ltms shapes: ${plural(S.filesRead, 'file', 'files')} read (${S.filesFailed} failed), ${plural(S.records, 'record', 'records')}; `;
    // the closing line once every line is written, so it never claims a line that was not; at a write that fails, what
    // was cut instead, exit 1 (S374's closure read, U9)
    outParts(reportParts, (e, parts) => {
        if (e) {
            err(`${head}${shapesCut('report', e, linesIn(reportParts, parts), w.written)} A cut report fails ltms shapes --check: do not send it.`);
            return;
        }
        err(`${head}the report: ${w.written} lines, ${w.bytes} bytes; ${report.printed} of ${report.pathLines} path lines printed, ${report.belowFloor} under the floor of ${floor} files; ${secs()} s. To send it, open an issue at ${ISSUES} (it is public: anyone can read it), attach the report file, and write which program and version wrote the transcripts; before you send it, read ${toRead}, and check it: ltms shapes --check <the report>${vocabularyArg}`);
    });
    return S.filesFailed ? 1 : 0;
}
/** The lines in the first `n` parts of an output (each line ends with a new line, which JSON never holds inside one). */
function linesIn(parts, n) {
    let lines = 0;
    for (const p of parts.slice(0, n))
        for (let i = p.indexOf('\n'); i >= 0; i = p.indexOf('\n', i + 1))
            lines++;
    return lines;
}
/** What a write to stdout that failed cut: its error, and how many of the output's lines were written before it. */
function shapesCut(what, e, wrote, of) {
    return `the ${what} was cut: ${writeFailure(e, 'it', wrote, `its ${plural(of, 'line', 'lines')}`)}; the rest were not, or not whole.`;
}
/** A write to stdout that failed, in the words shapes and records both print: what was being written (`it`, `them`), why
 *  it failed, and how many of `ofLines` were written before it, the verb agreeing with that number ("after 1 of their
 *  lines was written", "after 0 ... were": S375's closure check, CS). */
function writeFailure(e, what, wrote, ofLines) {
    const why = READER_GONE.has(e.code) ? `${e.code}: the reader stopped before the end` : e.code === 'ENOSPC' ? 'ENOSPC: the disk is full' : (e.code ?? 'an error');
    return `writing ${what} to stdout failed (${why}) after ${wrote} of ${ofLines} ${wrote === 1 ? 'was' : 'were'} written`;
}
/** --check: every line of a report against its language (the vocabulary given, the report's own allowed list). Each
 *  message says what is wrong in plain words, by the line and the field that failed or the place it stands in, and
 *  never holds a part of the report (S374's closure read, U10). */
function shapesCheck(file, V) {
    let bytes;
    try {
        bytes = readFileSync(file);
    }
    catch (e) {
        err(`ltms shapes --check: cannot read '${file}' (${isReadError(e) ? e.code : internalError(e)}).`);
        return 1;
    }
    const at = `ltms shapes --check: '${file}'`;
    // UTF-16 (a shell's > can write it): its byte-order mark, then two bytes a character; ltms writes UTF-8
    if (bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))) {
        const hex = (b) => b.toString(16).toUpperCase();
        err(`${at}: it starts with the bytes ${hex(bytes[0])} ${hex(bytes[1])}, the byte-order mark of UTF-16, and ltms writes a report in UTF-8: save it as UTF-8 without a byte-order mark.`);
        return 1;
    }
    const r = checkReport(bytes.toString('utf8'), V);
    if (r.k === 'not-a-report') {
        const what = {
            empty: 'the file is empty: it is not a report',
            blank: 'its first line is blank, so the file is not a report: a report\'s first line is its shapes line (k "shapes")',
            'not JSON': 'its first line is not JSON, so the file is not a report',
            'not an object': 'its first line is JSON, but not an object, so the file is not a report',
            unlisted: 'it is an --unlisted list, which is for your own review and never sent: it is not a report. Make the report without --unlisted',
            'not a first line': 'its first line is not a report\'s first line (k "shapes", with an allowed list), so the file is not a report',
        };
        err(`${at}: ${what[r.why]}.`);
        return 1;
    }
    if (r.k === 'bad-allowed') {
        // each entry by its index and the rule it breaks, never by its text (S375's known issue k1)
        for (const e of r.refused)
            err(`ltms shapes --check: line 1: allowed[${e.index}], an entry of its allowed list, is not an --allow argument: ${e.rule}.`);
        err(`${at}: its first line's allowed list holds ${plural(r.refused.length, 'entry', 'entries')} that --allow refuses, so the report's language cannot be made of it and nothing else in it was checked; do not send it as it is.`);
        return 1;
    }
    const named = V.list.map((v) => `${v.name}@${v.sha256}`).join(', ');
    // a line in the language alone, but not in its place, or not written as ltms writes it (S374's closure read, S3 and U6)
    const place = {
        'first line': 'is not a first line (k "shapes")',
        'second first line': 'is a second first line (k "shapes"): a report has one, its first',
        'end before the last line': 'is an end line before the last line: a report has one end line, its last',
        order: "is out of the format's order: a report's lines come shapes, version, kind, path, rare, end, and the lines of each kind in ltms's order (versions in numeric order, kinds by their text, paths by kind and then path)",
        repeat: 'repeats the line of its kind before it (the same version, kind, or kind and path): a report has one line for each',
        'under the floor': 'is a path line in fewer files than the floor the first line states: ltms prints no such line',
        form: "is not written as ltms writes a line: its fields in the format's order, each map's keys in ltms's order, each key once, no space",
    };
    const cut = (p) => p.why === 'cut' || p.why === 'count';
    const say = (p) => {
        const n = p.line, blanks = r.rows - r.lines;
        switch (p.why) {
            case 'byte-order mark': return `line 1 starts with a byte-order mark (U+FEFF), which ltms never writes: save the file as UTF-8 without one, or remove its first 3 bytes (${WIN ? 'in Git Bash: ' : ''}tail -c +4 ${q(file)} > <a new file>)`;
            case 'carriage return': return `the file's lines end with CR LF (the first, line ${n}), which ltms never writes: make them end with LF alone (${WIN ? 'in Git Bash: ' : ''}dos2unix ${q(file)}, or the line-ending setting of the editor that saved it)`;
            case 'blank at the end': return blanks === 1
                ? `line ${n} is blank: the file ends with a blank line after its end line, which ltms never writes; delete it`
                : `lines ${n} to ${n + blanks - 1} are blank: the file ends with blank lines after its end line, which ltms never writes; delete them`;
            case 'blank': return `line ${n} is blank`;
            case 'not JSON': return `line ${n} is not JSON`;
            case 'not an object': return `line ${n} is JSON, but not an object`;
            case 'k': return `line ${n}: its k is not one of the format's line kinds (shapes, version, kind, path, rare, end)`;
            case 'fields': return `line ${n}: its fields are not those of its line kind: one is missing, or is not one the format gives it`;
            case 'cut':
            case 'count': return `line ${n}: the last line is not an end line that counts the report's ${r.lines} lines: the report is cut, or was edited`;
            // what a path line says of itself, which ltms always writes so (S375's known issue k10)
            case 'first without last': return `line ${n}: it has a first version and no last: a path line has both, or neither`;
            case 'last without first': return `line ${n}: it has a last version and no first: a path line has both, or neither`;
            case 'first after last': return `line ${n}: its first version is later than its last, in the versions' numeric order`;
            case 'n under files': return `line ${n}: its n, the occurrences, is in a lower bucket than its files: each file it occurs in holds one at least`;
        }
        if (n === 1 && p.why === 'vocabulary')
            return `line 1 names another vocabulary than the one given, ${named}: give the one the report was made with (--vocabulary <file>)`;
        if (n === 1 && p.why === 'floor')
            return `line 1: its floor is not a whole number of files from ${SHAPES_MIN_FLOOR} to ${Number.MAX_SAFE_INTEGER}`;
        if (n === 1 && p.why === 'allowed')
            return 'line 1: its allowed list is not the one ltms makes of the --allow it names: each entry a string, sorted, none twice';
        if (Object.hasOwn(place, p.why))
            return `line ${n} ${place[p.why]}`;
        return `line ${n}: field "${p.why}" holds a value the report's language does not allow there`;
    };
    const shown = r.problems.filter((p, i) => i < 20 || cut(p));
    for (const p of shown)
        err(`ltms shapes --check: ${say(p)}.`);
    if (r.problems.length > shown.length)
        err(`ltms shapes --check: and ${r.problems.length - shown.length} more.`);
    if (r.problems.length) {
        err(`${at}: ${plural(r.problems.length, 'problem', 'problems')}; do not send it as it is.`);
        return 1;
    }
    err(`${at}: ${r.lines} lines, every token in the report's language and every line in its place (vocabulary ${named}; allowed: ${r.allowed.length ? r.allowed.join(' ') : 'none'}).`);
    return 0;
}
// ---- ltms records --------------------------------------------------------------------------------------------------
/** A path (or an argument) as records prints it on stderr: its control characters (C0, DEL and C1) escaped, \n, \t and \r
 *  by their names and the others as \xHH, so a path that holds a newline cannot split a line (S375's known issue O15).
 *  Every other character, a backslash included, prints as it is. */
function escapeControls(s) {
    return s.replace(/[\x00-\x1f\x7f-\x9f]/g, (c) => (c === '\n' ? `${BS}n` : c === '\t' ? `${BS}t` : c === '\r' ? `${BS}r` : `${BS}x${c.charCodeAt(0).toString(16).padStart(2, '0')}`));
}
/** records' output, written to stdout synchronously: a reader that stopped (EPIPE) or a full disk (ENOSPC) throws at the
 *  write, so the reading stops there. process.stdout tells either only after the whole file was read, and keeps every
 *  part written after the failure until then (measured, S375: 100,000 writes to a closed pipe, none refused). Node has
 *  made a pipe non-blocking, so a pipe that is full (EAGAIN) is waited on: 0.1 ms at first, the wait doubling while it
 *  stays full, up to 5 ms, and 0.1 ms again once a write goes through (S375's known issue W5; measured, S376, a file of
 *  120 MB: into | cat > file, 4.87 s where a fixed 5 ms took 8.01 s and a file 4.81 s; into | wc -l, 4.64 s where 5 ms
 *  took 5.52 s; records' own CPU no more than with 5 ms, 4,765 ms against 4,895). */
class RecordsOutputCut extends Error {
    failure;
    lines;
    constructor(failure, lines) {
        super('the output was cut');
        this.failure = failure;
        this.lines = lines;
        this.name = 'RecordsOutputCut';
    }
}
const WAIT = new Int32Array(new SharedArrayBuffer(4));
/** The first wait on a full pipe, and the longest, in milliseconds. */
const WAIT_FIRST = 0.1, WAIT_MOST = 5;
function recordsOutput() {
    let lines = 0, wait = WAIT_FIRST;
    const newlines = (b) => { let n = 0; for (let i = b.indexOf(10); i >= 0; i = b.indexOf(10, i + 1))
        n++; return n; };
    return (text) => {
        const b = Buffer.from(text, 'utf8');
        for (let off = 0; off < b.length;) {
            try {
                off += writeSync(1, b, off, b.length - off);
                wait = WAIT_FIRST;
            }
            catch (e) {
                const x = e;
                if (x.code === 'EAGAIN') {
                    Atomics.wait(WAIT, 0, 0, wait);
                    wait = Math.min(wait * 2, WAIT_MOST);
                    continue;
                }
                throw new RecordsOutputCut(x, lines + newlines(b.subarray(0, off)));
            }
        }
        lines += newlines(b);
    };
}
// The command around ./records.js: one transcript in, ltms-records/0 out (a header, then one record per line), and on
// stderr the balance: lines read against records written, which must be equal.
/** The folder loop that records' help, its folder messages and the README give, one line, run as written by sh, bash and
 *  zsh (S375's known issue O2): it keeps a records file only when its run succeeds; it names on stderr each run that
 *  fails and each entry named .jsonl that is not a regular file (a FIFO, a directory, a socket), which it skips; its
 *  status is 1 when a run failed, set by its last command, never by exit, which would close the interactive shell it is
 *  pasted into. In zsh, nullglob, set in the loop's own subshell, keeps a folder with no .jsonl file from stopping it
 *  ("no matches found"); in sh and bash, the pattern left unmatched is passed over. */
const RECORDS_FOLDER_LOOP = `mkdir -p records; ( [ -z "\${ZSH_VERSION-}" ] || setopt nullglob; n=0; for f in <folder>/*.jsonl; do [ -e "$f" ] || [ -L "$f" ] || continue; [ -f "$f" ] || { printf 'skipped, not a regular file: %s${BS}n' "$f" >&2; continue; }; o="records/$(basename "$f" .jsonl).records.jsonl"; if ltms records "$f" > "$o.tmp"; then mv "$o.tmp" "$o"; else rm -f "$o.tmp"; printf 'failed: %s${BS}n' "$f" >&2; n=$((n+1)); fi; done; [ "$n" -eq 0 ] )`;
/** What the loop is for, before it in a message: on Windows it is Git Bash's, since PowerShell has no sh. */
const FOR_A_FOLDER = WIN ? 'For a folder, in Git Bash' : 'For a folder';
const RECORDS_HELP = help(`ltms records <file.jsonl>

Prints the transcript as ltms-records/0, the record protocol's format
(version 0, a draft): a header line, then one JSON line per line of the file,
the lines it does not understand included, so the count always balances: lines
read = records written. Anyone can check it: the output's lines after the
first are the file's wc -l, plus one when the header's last_line_unterminated
is true (wc -l counts newlines); for a file still being written, count only
the bytes the header names: head -c <bytes> <file> | wc -l. A record holds no
text: it gives the address of its bytes, and the text is read there.
  ltms records ~/.claude/projects/-home-me-my-app/<session>.jsonl > session.records.jsonl
One transcript at a time; for a folder, write the records outside ~/.claude,
keeping each only when its run succeeds (in sh, bash or zsh, a folder with no
.jsonl file included). It names on stderr each run that fails and each entry
named .jsonl that is not a regular file, which it skips; its status is 1 when
a run failed, and it never calls exit, which would close the shell:
  ${RECORDS_FOLDER_LOOP}

The first line, the header:
  format        "ltms-records/0"
  kind          "header"
  source        id (the address prefix, as skeleton's), path (as resolved),
                bytes (the file's length), lines (those that end in a
                newline: what wc -l counts), last_line_unterminated (true when
                the last line has no newline; it is a record too), read_at
                (UTC)
  supplier      name ("claude-code": the mapping records applies to every
                file); versions (those its records name, in version order:
                N.N.N by number, then any other value by its text)
  converter     name ("ltms"), version
  content       "by-address": no record holds text

A record, one per line of the file:
  id            its address, <prefix>:L<line>, as skeleton's
  kind          input, reply, thinking, tool call, tool result, system,
                context, summary, compaction, marker, other, blank or
                malformed (below)
  kinds         every block's kind, when an assistant record holds several
                (kind is the first's)
  order         its line, 1-based
  parent        the address of the record its parentUuid names: the first
                record with a uuid and a parentUuid that carries it, else the
                first record without a parentUuid (a sidecar) that does; or
                null when no record in the file does
  leaf          the address of the record its leafUuid names (a last-prompt
                marker's: the session's head), found as parent's is; or null
  logical_parent
                the address of the record its logicalParentUuid names (a
                compaction's boundary: the record before it), as leaf's, or
                null
  calls         a user record's that holds tool_result blocks: for each, in
                order, the address of the first assistant record holding its
                tool_use, or null when not in the file
  parent_by     "supplied" (the record has a parentUuid, with a uuid or
                without one), or "none" (it is outside the session's tree:
                last-prompt, ai-title and the like, and blank and malformed
                lines)
  group         an assistant record's requestId (its message's id where it
                has none): the records of one response share it
  dup_of        the first record with a uuid and a parentUuid that carries
                its uuid, when it repeats one
  supplier      what the transcript says of it: type; subtype (a system
                record's subtype, an attachment's type); id (its uuid);
                parent (its parentUuid, null for a root; a parent that is not
                in this file shows here and not in parent); version; leaf,
                logical_parent and calls as written (one not in the file
                shows here); session (its sessionId). Each
                as written when it passes the label rule (1 to 64 ASCII
                letters, digits and . _ : + -), else (withheld), as is a
                value that is not a string; so are group, time's as_written
                and the header's versions. A parentUuid that is not a string
                names a parent not in this file
  time          as_written (its timestamp), utc (the instant in UTC, when the
                stamp is an ISO 8601 date and time in the extended format
                (2026-01-05T09:00:00, a fraction allowed) with its zone (Z or
                z, or an offset of hours and minutes) that names a real one,
                even when as_written is withheld), kind ("stamped"); no time
                when the record has no timestamp
  src           where its bytes are: kind ("line"), line, offset (bytes from
                the file's start), bytes (its length, without the newline),
                sha256 (of exactly those bytes)

The kinds:
  assistant     reply (a text block), thinking (thinking or redacted_thinking),
                tool call (tool_use), other (a block of another type, or no
                block); system when written for an API error
  user          tool result; summary (a compaction's); input (a channel that
                opens a turn, as skeleton's prompts); system (what the
                harness wrote: meta, command output, an interrupt, a queued
                copy)
  attachment    input (a prompt queued while the model worked); context
                (anything else the harness added to the model's context)
  system        compaction (compact_boundary); system (any other subtype)
  last-prompt   marker (the session's head pointer)
  other types   other (the type is in supplier.type)
  a line        blank (white space only); malformed (not a JSON object)

The file is read twice, a piece at a time: once for the first record of each
uuid and the versions (the header, written first, lists them), once for the
records. Memory holds a piece of 1 MiB, the line that crosses it, and the
uuids, never the whole file. Both reads stop at the size the file had when it
was opened, so lines appended later are not read, and stderr says so when the
file holds more by the end; if the two reads differ (the file was rewritten or
cut between them), stderr says so and the exit status is 1: the records
written are then not a view of the file. They are of the file as it was
opened: if its path names another file by the end, stderr says so.

stderr ends with the balance line: the lines read, the records written by
kind, the repeats, the parent links (in the file, roots, not in this file,
outside the tree), and the other links (in the file, not in this file). A
warning comes before it; an error stands alone. In full, what is in brackets
printed only sometimes:
  ltms records: '<file>': <n> line[s] read[ (the last without a newline)], <n> record[s] written[ (<n> <kind>, ...)]; <n> repeating an earlier record's uuid; parents: <n> in the file, <n> root[s], <n> not in this file, <n> outside the tree; links: <n> in the file, <n> not in this file.[ THE COUNT DOES NOT BALANCE: a bug in ltms (report it at <url>; an issue there is public).]
An s follows line, record and root when the number before it is not 1; the
kinds are printed when a record was written, each kind that has records with
its count, in the order the kind row above gives them; THE COUNT DOES NOT
BALANCE when lines read and records written differ (exit 1). On every line
records prints on stderr, <file> is the path as given, its control
characters escaped (${BS}n, ${BS}t and ${BS}r, any other as ${BS}xHH: C0, DEL and C1), so
a path never splits a line.

Exit status: 0 when the count balances; 1 when the file cannot be read, the
two reads differ, a line is too long for this Node to read as a string, the
count does not balance (a bug in ltms), or the write to stdout fails (a
reader that stopped before the end, as head does, or a full disk: stderr says
the records were cut and how many of their lines were written, and the
second read stops there); 2 on a usage error, a path that is not a regular
file (a FIFO, a directory) included.
`);
/** records, with an internal error reported by its kind and its place, never its message. */
function recordsMain(args) {
    try {
        return recordsRun(args);
    }
    catch (e) {
        return stoppedBy('records', e);
    }
}
function recordsRun(args) {
    const given = [];
    let ended = false;
    for (const a of args) {
        if (!ended && a === '--') {
            ended = true;
            continue;
        }
        if (!ended && (a === '--help' || a === '-h')) {
            out(RECORDS_HELP);
            return 0;
        }
        if (!ended && (a === '--version' || a === '-v'))
            return printVersion();
        if (!ended && a === '-') {
            err(`ltms records: reading from standard input ('-') is not supported. Give the transcript's path, e.g. ltms records ~/.claude/projects/<project>/<session>.jsonl > session.records.jsonl`);
            return 2;
        }
        if (!ended && a.startsWith('-')) {
            err(`ltms records: unknown option '${escapeControls(a)}'. The options are --help and --version; ${dashed('a path')}.`);
            return 2;
        }
        given.push(a);
    }
    const paths = givenPaths(given);
    if (paths.length !== 1) {
        err(`ltms records: give one transcript (${paths.length ? `${paths.length} were given` : 'none was given'}): a records file is one transcript's. ${FOR_A_FOLDER}: ${RECORDS_FOLDER_LOOP}`);
        return 2;
    }
    const file = paths[0];
    // the path as every line below prints it: its control characters escaped, so it cannot split a line (S375's known issue O15)
    const named = escapeControls(file);
    let isDir = false, notRegular = false;
    // a FIFO is refused here, before it is opened: opening it would join (and end) a writer already waiting on it
    try {
        const pre = statSync(file);
        isDir = pre.isDirectory();
        notRegular = !isDir && !pre.isFile();
    }
    catch { /* reading it below says why */ }
    const notRegularMessage = `ltms records: '${named}' is not a regular file: records reads a transcript twice (once for its links and versions, once for its records), so it needs a file. Save it to one first: a FIFO with a writer, cat ${q(named)} > transcript.jsonl; a process substitution, the command's own output (<command> > transcript.jsonl); then give that file.`;
    if (notRegular) {
        err(notRegularMessage);
        return 2;
    }
    if (isDir) {
        err(`ltms records: '${named}' is a directory; records reads one transcript. ${FOR_A_FOLDER}: ${RECORDS_FOLDER_LOOP.replace('<folder>', () => q(named.replace(WIN ? /[\\/]+$/ : /\/+$/, '')))}`);
        return 2;
    }
    // Read twice, a chunk at a time (src/records.ts says why). O_NONBLOCK: a FIFO opens at once, without waiting for a
    // writer, and is refused below; a regular file reads as usual.
    let fd;
    try {
        fd = openSync(file, fsConstants.O_RDONLY | (fsConstants.O_NONBLOCK ?? 0));
    }
    catch (e) {
        err(cannotRead('records', named, e));
        return 1;
    }
    let r;
    const warnings = [];
    try {
        const st = fstatSync(fd);
        if (!st.isFile()) {
            err(notRegularMessage);
            return 2;
        } // a file replaced by a FIFO since the stat above
        r = writeRecords((buf, pos) => readSync(fd, buf, 0, buf.length, pos), st.size, { prefix: prefixOf(file), path: resolve(file), readAt: new Date().toISOString(), converterVersion: readVersion() }, recordsOutput());
        // what the two reads could not see: bytes past the size it had when it was opened (it grew, or its size is not its
        // length, as a file under /proc), and the path naming another file by now (replaced while it was read)
        let more = false;
        try {
            more = readSync(fd, Buffer.alloc(1), 0, 1, st.size) > 0;
        }
        catch { /* a read past the size that fails tells nothing more */ }
        if (more)
            warnings.push(`ltms records: warning: '${named}' holds more than the ${st.size} bytes it had when it was opened (it grew while it was read, or it is a file whose size is not its length, as under /proc): the records are of its first ${st.size} bytes.`);
        let replaced = false;
        try {
            const was = fstatSync(fd, { bigint: true }), now = statSync(file, { bigint: true });
            replaced = now.dev !== was.dev || now.ino !== was.ino;
        }
        catch {
            replaced = true;
        }
        if (replaced)
            warnings.push(`ltms records: warning: '${named}' now names another file than the one read (it was replaced or removed while it was read): the records are of the file as it was when it was opened.`);
    }
    catch (e) {
        if (e instanceof RecordsOutputCut) {
            outCutSaid = true;
            err(`ltms records: '${named}': the records were cut: ${writeFailure(e.failure, 'them', e.lines, 'their lines')}; the second read stopped there, so they are not a view of it.`);
            return 1;
        }
        if (e instanceof RecordsLineTooLong) {
            err(`ltms records: '${named}': ${e.message}, so it cannot be converted; what was written before it is incomplete.`);
            return 1;
        }
        if (typeof e?.code === 'string') {
            err(`${cannotRead('records', named, e)} What was written before it is incomplete.`);
            return 1;
        }
        throw e;
    }
    finally {
        closeSync(fd);
    }
    if (r.changed) {
        err(`ltms records: '${named}': ${r.changed}, so the records written are not a view of it. Run it again.`);
        return 1;
    }
    for (const w of warnings)
        err(w);
    const B = r.balance;
    const kinds = RECORD_KINDS.filter((k) => B.byKind[k]).map((k) => `${B.byKind[k]} ${k}`).join(', ');
    const ok = B.linesRead === B.recordsWritten;
    err(`ltms records: '${named}': ${plural(B.linesRead, 'line', 'lines')} read${r.header.source.last_line_unterminated ? ' (the last without a newline)' : ''}, ${plural(B.recordsWritten, 'record', 'records')} written${kinds ? ` (${kinds})` : ''}; ${B.dupOf} repeating an earlier record's uuid; parents: ${B.parents.resolved} in the file, ${B.parents.root} ${B.parents.root === 1 ? 'root' : 'roots'}, ${B.parents.unresolved} not in this file, ${B.parents.none} outside the tree; links: ${B.links.found} in the file, ${B.links.missing} not in this file.${ok ? '' : ` THE COUNT DOES NOT BALANCE: ${A_BUG}.`}`);
    return ok ? 0 : 1;
}
function main(argv) {
    const cmd = argv[0];
    if (cmd === undefined) {
        err(`ltms: no command given.\n\n${USAGE}`);
        return 2;
    }
    if (cmd === '--help' || cmd === '-h' || cmd === 'help') {
        out(HELP);
        return 0;
    }
    if (cmd === '--version' || cmd === '-v')
        return printVersion();
    if (cmd === 'search')
        return searchMain(argv.slice(1));
    if (cmd === 'index')
        return indexMain(argv.slice(1));
    if (cmd === 'skill')
        return skillMain(argv.slice(1));
    if (cmd === 'pin')
        return pinMain(argv.slice(1));
    if (cmd === 'shapes')
        return shapesMain(argv.slice(1));
    if (cmd === 'records')
        return recordsMain(argv.slice(1));
    if (cmd !== 'skeleton' && cmd !== 'stats') {
        if (cmd.startsWith('-'))
            err(`ltms: unknown option '${cmd}'. The options are --help and --version.\n\n${USAGE}`);
        else
            err(`ltms: unknown command '${cmd}'. The commands are index, skeleton, stats, search, pin, skill, shapes and records.\n\n${USAGE}`);
        return 2;
    }
    return filesMain(cmd, argv.slice(1));
}
/** skeleton and stats, with an internal error outside any one file reported by its kind and its place, never its message. */
function filesMain(cmd, args) {
    try {
        return filesRun(cmd, args);
    }
    catch (e) {
        return stoppedBy(cmd, e);
    }
}
function filesRun(cmd, args) {
    const given = [];
    let optionsEnded = false;
    for (const a of args) {
        if (!optionsEnded && a === '--') {
            optionsEnded = true;
            continue;
        }
        if (!optionsEnded && (a === '--help' || a === '-h')) {
            out(HELP);
            return 0;
        }
        if (!optionsEnded && (a === '--version' || a === '-v'))
            return printVersion();
        if (!optionsEnded && a === '-') {
            err(`ltms ${cmd}: reading from standard input ('-') is not supported. Pass the transcript's path, e.g. ltms ${cmd} ~/.claude/projects/<project>/<session>.jsonl`);
            return 2;
        }
        if (!optionsEnded && a.startsWith('-')) {
            err(`ltms ${cmd}: unknown option '${a}'. ${cmd} takes file names only; ${dashed('a file name')}.`);
            return 2;
        }
        given.push(a);
    }
    if (!given.length) {
        err(`ltms ${cmd}: no input files. Pass one or more transcripts, e.g. ltms ${cmd} ~/.claude/projects/<project>/<session>.jsonl`);
        return 2;
    }
    const files = givenPaths(given);
    let failed = 0;
    const done = [];
    for (const file of files) {
        let text;
        try {
            text = readFileSync(file, 'utf8');
        }
        catch (e) {
            err(cannotRead(cmd, file, e));
            failed++;
            continue;
        }
        try {
            const t = parseTranscript(text);
            const lines = skeletonOf(file, t);
            for (const w of warningsFor(cmd, file, t, lines))
                err(w);
            if (cmd === 'skeleton')
                writeSkeleton(lines);
            else
                out(JSON.stringify(statsOf(file, lines)) + '\n');
            done.push(file);
        }
        catch (e) {
            err(`ltms ${cmd}: '${file}': stopped with an internal error (${internalError(e)}), so nothing was written for it. This is ${A_BUG}; the other files are processed as usual.`);
            failed++;
        }
    }
    for (const w of prefixCollisions(cmd, done))
        err(w);
    if (failed) {
        err(`ltms ${cmd}: ${files.length - failed} of ${files.length} files done; ${failed} failed, as reported above.`);
        return 1;
    }
    return 0;
}
// A reader that stops early (e.g. `| head`) closes the pipe: stop quietly, with the status the command set. Output that
// must arrive whole (outParts: shapes) has said what was cut, and set the status to 1, before this runs (a write's
// callback comes before the stream's error), so nothing more is said for it.
process.stdout.on('error', (e) => {
    if (READER_GONE.has(e.code) || outCutSaid)
        process.exit(process.exitCode ?? 0);
    process.stderr.write(`ltms: cannot write the output (${e.code ?? e.message}); what was written so far is incomplete.\n`);
    process.exit(1);
});
const status = main(process.argv.slice(2));
if (typeof status === 'number')
    process.exitCode = status;
else {
    // pin is the only command that runs asynchronously: the lock is removed on a signal only while the event loop turns
    status.then((s) => { process.exitCode = s; }, (e) => {
        process.exitCode = stoppedBy('pin', e, "a pin's lock is removed when it stops, and the next pin records what this one left");
    });
}
