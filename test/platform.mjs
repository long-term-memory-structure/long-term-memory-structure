// What the tests ask of the system they run on, each thing once: how a path stands in a command ltms prints, which
// shell runs that command, how a file is made unreadable, how a process that was killed ends, and what a system cannot
// do at all, with the reason a test is skipped for. The answers for Linux and macOS are the ones the tests always had.
// The expectations are written here from the rules as the README and src/shell.ts state them, never by calling ltms.
//
// Not a test file: package.json's scripts.test does not name it.

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, sep } from 'node:path';

export const WIN = process.platform === 'win32';
// The tests compare paths with the real ones, and the temporary folder can have another name: a Mac's stands behind a link
// (/var, /private/var), and Windows can give its own cut short (RUNNER~1). It is named by its real path, here and in every
// process a test starts.
for (const k of WIN ? ['TEMP', 'TMP'] : ['TMPDIR']) process.env[k] = realpathSync.native(tmpdir());
const tmp = () => mkdtempSync(join(tmpdir(), 'ltms-platform-'));
const rm = (d) => rmSync(d, { recursive: true, force: true });

// ---- paths and words ------------------------------------------------------------------------------------------------

/** A relative path with '/' between its parts, whatever the system puts there. */
export const slashed = (p) => p.split(sep).join('/');

/** A word as a command ltms prints holds it when it quotes it: between single quotes. A single quote in it: closed,
 *  written as \', and opened again; on Windows, which has no one way to write that for Git Bash and PowerShell, the word
 *  between double quotes. */
export const quotedWord = (s) => (WIN && s.includes("'") ? `"${s}"` : `'${s.replace(/'/g, "'\\''")}'`);
/** The same, for a word that is left bare when every shell reads it as itself. */
export const shellWord = (s) => {
  const bare = WIN ? /^[A-Za-z_][A-Za-z0-9_.\/:+%=-]*$/.test(s) : /^[A-Za-z0-9_.\/:,+%@=-]+$/.test(s) && !s.startsWith('-');
  return bare ? s : quotedWord(s);
};
/** The -- before a word that starts with '-', as a command ltms prints writes it. */
export const DASH = WIN ? "'--'" : '--';
/** What a message on an unknown option advises for a word that starts with '-': the -- before it; on Windows, where a bare
 *  -- does not reach ltms from PowerShell, a path from the current directory. */
export const dashed = (what) => (WIN ? `write ${what} that starts with '-' as ./-<name>` : `put -- before ${what} that starts with '-'`);
/** A path as a command that is not ltms takes it on Windows: one that starts with '-' from the current directory. */
const outside = (p) => quotedWord(p.startsWith('-') ? `.\\${p}` : p);
/** The .jsonl files of a directory, as one word of a command ltms prints: the shell's own pattern, outside the quotes;
 *  on Windows, where ltms reads the * itself, all in one word. */
export const jsonlIn = (dir) => (WIN ? quotedWord(`${dir}\\*.jsonl`) : `${quotedWord(dir)}/*.jsonl`);
/** The command that shows who may read a file, or a directory. */
export const permissionsOf = (p, kind = 'file') => (WIN ? `icacls ${outside(p)}` : `ls -l${kind === 'directory' ? 'd' : ''}${p.startsWith('-') ? ' --' : ''} ${quotedWord(p)}`);
/** The sentence that gives it for a file of the pin. */
export const accessTo = (p) => (WIN ? `See who may read it: ${permissionsOf(p)}` : `See its mode and owner: ${permissionsOf(p)}`);
/** A word of a command for PowerShell alone: between single quotes, every single quote in it twice, the typographic ones
 *  (U+2018 to U+201B), which it reads as one, too. */
export const forPowerShell = (s) => `'${[...s].map((c) => (c === "'" || (c >= String.fromCharCode(0x2018) && c <= String.fromCharCode(0x201b)) ? c + c : c)).join('')}'`;
/** The command that prints a file's line n, as --check gives it; and its first line, as a refusal does. */
const inPowerShell = (p, n) => (WIN ? ` (in PowerShell: Get-Content -Encoding UTF8 -LiteralPath ${forPowerShell(p.startsWith('-') ? `.\\${p}` : p)} -TotalCount ${n}${n === 1 ? '' : ' | Select-Object -Last 1'})` : '');
export const lineOf = (p, n) => `sed -n '${n}p' ${quotedWord(p)}${inPowerShell(p, n)}`;
export const firstLineOf = (p) => `head -n 1 ${quotedWord(p)}${inPowerShell(p, 1)}`;
/** The command that names a file's other names. */
export const otherNamesOf = (p) => (WIN ? `fsutil hardlink list ${outside(p)}` : `find / -samefile ${quotedWord(p)} 2>/dev/null`);

/** The variables that name the home directory: os.homedir() reads HOME, and on Windows USERPROFILE. */
export const homeEnv = (home) => ({ HOME: home, USERPROFILE: home });

// ---- shells ---------------------------------------------------------------------------------------------------------

/** sh: /bin/sh; on Windows the sh of Git for Windows, found on the PATH. */
export const SH = WIN ? 'sh' : '/bin/sh';
/** A line of commands run by a shell, as a person pastes it. On Windows the line is given in a file: a program that is
 *  not MSYS's own, as node is not, cannot hand sh -c two backslashes in a row (the MSYS runtime reads them as one). */
export function sh(line, { shell = SH, flags = [], ...opts } = {}) {
  if (!WIN) return spawnSync(shell, [...flags, '-c', line], { encoding: 'utf8', ...opts });
  const d = tmp(), f = join(d, 'line.sh');
  writeFileSync(f, `${line}\n`);
  try { return spawnSync(shell, [...flags, f], { encoding: 'utf8', ...opts }); } finally { rm(d); }
}
/** Why a test that runs a printed command in sh is skipped: false where there is one. */
export const NO_SH = sh('exit 0').status !== 0 && 'no sh here (on Windows it comes with Git for Windows)';

/** The PowerShells on the PATH: Windows PowerShell (powershell) and PowerShell (pwsh), which has a Linux and a macOS. */
export const POWERSHELLS = ['powershell', 'pwsh'].filter((s) => (process.env.PATH ?? '').split(delimiter).some((d) => d && existsSync(join(d, WIN ? `${s}.exe` : s))));
export const NO_POWERSHELL = !POWERSHELLS.length && 'no PowerShell here';
/** A line run by a PowerShell, as a person pastes it: from a file, which opens with a byte-order mark, without which
 *  Windows PowerShell does not read it as UTF-8. */
export function powershell(line, { shell = POWERSHELLS[0], ...opts } = {}) {
  const d = tmp(), f = join(d, 'line.ps1');
  writeFileSync(f, `${String.fromCharCode(0xfeff)}${line}\n`);
  try { return spawnSync(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', f], { encoding: 'utf8', timeout: 60000, ...opts }); } finally { rm(d); }
}

// ---- files that may not be read ----------------------------------------------------------------------------------------

/** A right taken from everyone on Windows, where chmod takes none but writing: the access list denies it (RD: read a
 *  file, list a directory; WD: write a file, make one in a directory). */
const deny = (p, right) => spawnSync('icacls', [p, '/deny', `*S-1-1-0:(${right})`], { encoding: 'utf8' });
const undeny = (p) => spawnSync('icacls', [p, '/remove:d', '*S-1-1-0'], { encoding: 'utf8' });
/** What is closed on Windows now: a folder that cannot be listed cannot be removed either. */
const closed = new Set();
/** Makes a file unreadable, or a directory one that cannot be listed (elsewhere than on Windows by `mode`, which can
 *  forbid its search too). */
export const closeToReading = (p, mode = 0o000) => { if (WIN) { closed.add(p); deny(p, 'RD'); } else chmodSync(p, mode); };
/** Makes a directory one that nothing can be made in. */
export const closeToWriting = (p) => { if (WIN) { closed.add(p); deny(p, 'WD'); } else chmodSync(p, 0o500); };
/** Gives back what the two took away. */
export const reopen = (p, mode) => { if (WIN) { closed.delete(p); undeny(p); } else chmodSync(p, mode); };
/** Opens again whatever a test closed under dir on Windows and did not open (it failed before that). */
export const reopenUnder = (dir) => { for (const p of [...closed]) if (p.startsWith(dir)) reopen(p); };
/** The code of an open, a listing or a write that is not allowed. */
export const NOT_ALLOWED = WIN ? 'EPERM' : 'EACCES';
/** Why a test that closes a file to this user is skipped: false where closing one holds (it does not for root, nor for a
 *  Windows user whose programs read past access lists). Tried, not assumed. */
export const NO_CLOSING = (() => {
  const d = tmp(), f = join(d, 'closed');
  try {
    writeFileSync(f, 'x');
    closeToReading(f);
    try { readFileSync(f); } catch (e) { return e.code === NOT_ALLOWED ? false : `reading a closed file gives ${e.code} here`; }
    return process.getuid?.() === 0 ? 'root is not stopped by file permissions' : 'a file cannot be closed to this user here';
  } finally { try { reopen(f, 0o600); } catch { /* not made */ } rm(d); }
})();

// ---- processes --------------------------------------------------------------------------------------------------------

/** How a process that ended itself by `signal` reads to its parent: ended by that signal; on Windows, where the same call
 *  ends it as suddenly, with exit status 1. */
export const endedBy = (signal) => (WIN ? { status: 1, signal: null } : { status: null, signal });
/** The code by which a child gives itself a signal as it comes from outside to a process that listens for it. On Windows
 *  process.kill ends a process whatever it listens for; Ctrl+C and the closing of the console window reach its
 *  listeners as events. */
export const giveItself = (signal) => (WIN ? `process.emit('${signal}', '${signal}')` : `process.kill(process.pid, '${signal}')`);
/** A process that runs for a while: its spawn arguments. */
export const IDLE = [process.execPath, ['-e', 'setTimeout(() => {}, 30000)']];

// ---- names that are not UTF-8 -------------------------------------------------------------------------------------------

/** The i-th of the bytes that a name can hold and that are not UTF-8: on Linux one byte; on Windows, whose names are any
 *  16-bit units, half a surrogate pair, which Node gives and takes as three bytes. */
export const notUtf8 = (i = 0) => (WIN ? Buffer.from([0xed, 0xa0, 0x80 + i]) : Buffer.from([0xff - i]));
/** Why a test that makes such a name is skipped: false where one can be made and is listed as it was made. Tried, not
 *  assumed: macOS refuses the bytes. */
export const NO_RAW_NAMES = (() => {
  const d = tmp(), name = Buffer.concat([Buffer.from('raw-'), notUtf8()]);
  try {
    writeFileSync(Buffer.concat([Buffer.from(join(d, '/')), name]), 'x');
    return !readdirSync(d, { encoding: 'buffer' }).some((n) => n.equals(name)) && 'a name that is not UTF-8 is not kept as it was made here';
  } catch (e) { return `a name that is not UTF-8 cannot be made here (${e.code})`; } finally { rm(d); }
})();
/** Why a test whose names hold single bytes that are not UTF-8 is skipped: false on Linux, where a name is any bytes. */
export const NO_BYTE_NAMES = process.platform !== 'linux' && 'the names here hold single bytes that are not UTF-8, which is a name on Linux alone (macOS refuses them, and a name on Windows is UTF-16)';

// ---- what a system cannot do --------------------------------------------------------------------------------------------

export const NO_LINKS = (() => {
  const d = tmp();
  try { symlinkSync(join(d, 'nowhere'), join(d, 'link')); return false; } catch (e) { return `this user may not make symbolic links here (${e.code}; on Windows they need a privilege)`; } finally { rm(d); }
})();
export const NO_FIFOS = WIN && 'no FIFOs on Windows (the mkfifo of Git for Windows makes a file that only its own programs read as one)';
export const NO_MODES = WIN && 'a file has no mode on Windows but read-only or not';
/** A rename over a file that a process holds open, as the pin or records holds the one it reads. */
export const NO_RENAME_OVER_OPEN = WIN && 'Windows refuses a rename over a file that is open (EPERM)';
