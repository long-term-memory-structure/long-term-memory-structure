// shell.ts: ltms and the shells. The words of the commands ltms prints, written so that each command runs as printed in
// a shell of the system it is printed on (cli.ts writes its messages by it, pin.ts its notices); and, on Windows, what
// most shells there leave to the program: a ~ that starts a path, and the * and ? of its last part.
//
//   Linux, macOS  sh, bash, zsh and fish read each word back.
//   Windows       Git Bash and PowerShell do. cmd.exe knows no single quotes: a command that holds them is not for it.
//
// Every function takes the platform whose rules apply (this one by default), but those whose words are for Windows alone, so
// that test/windows.test.mjs holds Windows' rules on every system.

import { readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';

const cp = (...c: number[]): string => String.fromCodePoint(...c);
/** A backslash, built, as in cli.ts. */
const BS = cp(0x5c);
/** What ends a word between single quotes in PowerShell: the single quote, and the four typographic ones (U+2018 to
 *  U+201B), which it reads as one. */
const SINGLE = new RegExp(`['${cp(0x2018)}-${cp(0x201b)}]`);
/** What Git Bash or PowerShell does not read as itself between double quotes: the double quote and the three typographic
 *  ones PowerShell reads as one (U+201C to U+201E); $ and the backtick; ! (bash's history); and a backslash before
 *  another, before a new line, or at the end. */
const NOT_IN_DOUBLE = new RegExp(`["${cp(0x201c)}-${cp(0x201e)}$!${cp(0x60)}]|${BS}${BS}(?:${BS}${BS}|${BS}n|$)`);

/** A word of a printed command, quoted.
 *
 *  Linux and macOS: between single quotes, with every ' and every backslash written outside them, as backslash-quote and
 *  backslash-backslash. (0.1.2 left a backslash inside the quotes, where fish reads backslash-backslash and
 *  backslash-quote as escapes.)
 *
 *  Windows: the whole word between single quotes, its backslashes as they are ('C:\Users\me'): Git Bash and PowerShell
 *  read it alike. It is one quoted word, never a quoted part and a bare one beside it, which PowerShell reads as two. A
 *  word that holds a single quote stands between double quotes ("C:\Users\O'Brien"), unless it also holds what one of the
 *  two does not read as itself there: no form is then read alike by both, and it is written as bash reads it. */
export function quoted(s: string, platform: string = process.platform): string {
  if (platform !== 'win32') return `'${s.replace(/['\\]/g, (c) => `'${BS}${c}'`)}'`;
  if (!SINGLE.test(s)) return `'${s}'`;
  if (!NOT_IN_DOUBLE.test(s)) return `"${s}"`;
  return `'${s.replace(/'/g, `'${BS}''`)}'`;
}

/** Whether both shells of Windows read what quoted writes there of a word: when not, its form is Git Bash's alone. */
export const readAlike = (s: string): boolean => !SINGLE.test(s) || !NOT_IN_DOUBLE.test(s);

/** A word the shell reads as itself, else the word quoted. It never starts with '-' (an option), '=' (zsh looks the rest
 *  up as a command) or '%' (fish reads %self as its process id). On Windows it starts with a letter, _ or a path's /, ./
 *  or ../ (PowerShell hands a script 7 for 007, and nothing for @me), and holds no ',' (which makes a list there). */
export function shellWord(s: string, platform: string = process.platform): string {
  const bare = platform === 'win32' ? /^(?:\.{0,2}\/)*[A-Za-z_][A-Za-z0-9_.\/:+%=-]*$/
    : /^[A-Za-z0-9_.\/:,+@][A-Za-z0-9_.\/:,+%@=-]*$/;
  return bare.test(s) ? s : quoted(s, platform);
}

/** ' --' when one of the words an ltms command ends with (the query, the paths) starts with '-': after --, it is not
 *  read as an option. On Windows it is quoted: PowerShell keeps a bare -- for itself when the command is a script, as
 *  the ltms.ps1 that npm makes is. */
export const dashFor = (words: readonly string[], platform: string = process.platform): string =>
  (words.some((w) => w.startsWith('-')) ? (platform === 'win32' ? " '--'" : ' --') : '');

/** A word of a command for PowerShell alone: between single quotes, every one in it written twice (and so the four
 *  typographic ones, each of which it reads as one): no other character means anything there. */
export const forPowerShell = (s: string): string => `'${s.replace(new RegExp(SINGLE, 'g'), '$&$&')}'`;

/** A path as a word for a program of Windows that is not ltms (icacls, fsutil, ls), and for a command of PowerShell's own
 *  (Get-Content, Remove-Item), after -LiteralPath: without that, they read [ and ] as a pattern. None of them knows --: a
 *  path that starts with '-' is written from the current directory. */
const fromHere = (p: string): string => (p.startsWith('-') ? `.${BS}${p}` : p);
export const windowsPath = (p: string): string => quoted(fromHere(p), 'win32');
export const literalPath = (p: string): string => `-LiteralPath ${forPowerShell(fromHere(p))}`;

/** A ~ that starts a path: alone, or before a separator. */
const TILDE = /^~(?:[\\/]|$)/;

/** A path as it was meant, where the shell left a part of it to the program. On Windows, a ~ that starts it is the home
 *  directory: Git Bash writes that itself, but cmd.exe, Windows PowerShell, and PowerShell before 7.5 hand the ~ on, and a
 *  pin --to ~/claude-pins would go into a new directory named ~. And a drive given alone (C:), its current directory there,
 *  is written C:., since a name joined to C: is one in the drive's root. */
export function givenPath(p: string, platform: string = process.platform): string {
  if (platform !== 'win32') return p;
  if (/^[A-Za-z]:$/.test(p)) return `${p}.`;
  return TILDE.test(p) ? join(homedir(), p.slice(2)) : p;
}

/** A path that ltms has joined itself, to be printed or given in a command. join takes off a ./ that starts a path: on
 *  Windows a ~ that starts it then, a directory's own name, gets its ./ again, without which givenPath would read it back as
 *  the home directory. */
export const literalTilde = (p: string, platform: string = process.platform): string => (platform === 'win32' && TILDE.test(p) ? `.${sep}${p}` : p);
/** The path of a name in a directory, so written. */
export const pathIn = (dir: string, name: string, platform: string = process.platform): string => literalTilde(join(dir, name), platform);

/** The paths given, each by givenPath. On Windows, where only Git Bash does so itself, a path whose last part holds * or
 *  ? (no name there can) stands for the names in its directory which that part matches, sorted: * is any characters, ?
 *  one, case does not count, and a name that starts with '.' is matched only by a part that does. A path that matches no
 *  name stays as it was given, as sh leaves it, and is then reported as missing. */
export function givenPaths(paths: readonly string[], platform: string = process.platform): string[] {
  if (platform !== 'win32') return [...paths];
  return paths.flatMap((given) => {
    const p = givenPath(given, platform);
    const at = Math.max(p.lastIndexOf('/'), p.lastIndexOf(BS), /^[A-Za-z]:/.test(p) ? 1 : -1) + 1, dir = p.slice(0, at), last = p.slice(at);
    if (!/[*?]/.test(last)) return [p];
    const literal = (c: string): string => c.replace(/[\\^$.+()|[\]{}]/, `${BS}$&`);
    const part = new RegExp(`^${[...last].map((c) => (c === '*' ? '.*' : c === '?' ? '.' : literal(c))).join('')}$`, 'isu');
    let names: string[] = [];
    try { names = readdirSync(dir || '.'); } catch { return [p]; }
    const met = names.filter((n) => part.test(n) && (last.startsWith('.') || !n.startsWith('.'))).sort();
    return met.length ? met.map((n) => dir + n) : [p];
  });
}
