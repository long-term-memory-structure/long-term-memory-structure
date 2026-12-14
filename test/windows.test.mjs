// What ltms does on Windows, held on every system: the functions of src/shell.ts called with the platform they take, the pin
// library with options.platform, and the commands under a preload that says process.platform is win32 (as sieve.test.mjs's
// [B9] does; the paths stay this system's). On Windows the same tests run without the pretence, and what only its disk and
// its shells can show is in the other test files, run there. The expectations are written from the README, the CHANGELOG
// and src/shell.ts's own sentences, never by calling ltms; a quoted word is also read back by the shells there are here,
// which is what it is for.
//
// LTMS_CLI=<path to a cli.js> runs the same tests against another build (with its shell.js and pin.js beside it).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { closeToReading, homeEnv, NO_CLOSING, NO_RAW_NAMES, NO_SH, notUtf8, POWERSHELLS, powershell, reopen, sh, WIN } from './platform.mjs';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..');
const CLI = process.env.LTMS_CLI || join(root, 'dist', 'cli.js');
const lib = (f) => import(pathToFileURL(join(dirname(CLI), f)).href);
const { dashFor, forPowerShell, givenPath, givenPaths, literalPath, pathIn, quoted, readAlike, shellWord, windowsPath } = await lib('shell.js');
const { checkPin, pinPaths } = await lib('pin.js');
process.env.CLAUDE_CONFIG_DIR = join(tmpdir(), `ltms-windows-test-no-config-${process.pid}`);   // never the real one
delete process.env.LTMS_CACHE;

const cp = (...c) => String.fromCodePoint(...c);
const BS = cp(0x5c), TICK = cp(0x60), CURLY = cp(0x2019);   // a typographic apostrophe, which PowerShell reads as a single quote
const tmp = () => mkdtempSync(join(tmpdir(), 'ltms-windows-'));
const rm = (d) => rmSync(d, { recursive: true, force: true });
/** One whole line of a transcript: an invented prompt. */
const LINE = (text) => JSON.stringify({ type: 'user', uuid: `u-${text}`, parentUuid: null, sessionId: 's', timestamp: '2026-03-01T00:00:00.000Z', message: { role: 'user', content: text } }) + '\n';

/** The preload by which a node says that it runs on Windows (or another system), written into `dir`: its address. `patch`:
 *  more code for it, with fs in scope. */
function preload(dir, patch = '', platform = 'win32') {
  const f = join(dir, `as-${platform}.mjs`);
  writeFileSync(f, ["import fs from 'node:fs';", "import { syncBuiltinESMExports } from 'node:module';",
    "Object.defineProperty(process, 'platform', { value: '" + platform + "', configurable: true, enumerable: true });", patch, 'syncBuiltinESMExports();', ''].join('\n'));
  return pathToFileURL(f).href;
}
/** ltms run as on Windows (or another system) by that preload; its paths stay this system's. */
function asWindows(args, { patch = '', dir, platform = 'win32', ...opts } = {}) {
  const r = spawnSync(process.execPath, ['--import', preload(dir, patch, platform), CLI, ...args], { encoding: 'utf8', timeout: 60000, maxBuffer: 1 << 26, ...opts });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
/** A line typed in a PowerShell where ltms is a script, as npm installs it there (its ltms.ps1 hands node $args as they
 *  came): this build, run as on Windows. */
function typedInPowerShell(line, { shell, dir, env = process.env, ...opts }) {
  const r = powershell(`function ltms { & $env:LTMS_TEST_NODE --import $env:LTMS_TEST_PRELOAD $env:LTMS_TEST_CLI $args }\n${line}\nexit $LASTEXITCODE`,
    { shell, env: { ...env, LTMS_TEST_NODE: process.execPath, LTMS_TEST_PRELOAD: preload(dir), LTMS_TEST_CLI: CLI }, ...opts });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** What a PowerShell reads in each of these forms of a word: its UTF-16 code units, printed as numbers, so that no
 *  console's code page stands between the word and the test. */
const readByPowerShell = (forms, shell) => {
  const r = powershell(forms.map((form) => `[Console]::WriteLine(([int[]][char[]](${form})) -join ',')`).join('\n'), { shell });
  return r.stdout.split(/\r?\n/).slice(0, forms.length).map((l) => String.fromCharCode(...l.split(',').filter(Boolean).map(Number)));
};

// ---- src/shell.ts --------------------------------------------------------------------------------------------------

/** Words, each with the form a command for Windows gives it: single quotes; double quotes when it holds a single quote (or
 *  a typographic one); and as bash reads it when between double quotes one of the two shells would not read it as itself. */
const WORDS = [
  [`C:${BS}Users${BS}me`, `'C:${BS}Users${BS}me'`],
  [`${BS}${BS}server${BS}share${BS}`, `'${BS}${BS}server${BS}share${BS}'`],
  ['$HOME "x" `y` !z', "'$HOME \"x\" `y` !z'"],
  ['', "''"],
  [`C:${BS}Users${BS}O'Brien`, `"C:${BS}Users${BS}O'Brien"`],
  [`it${CURLY}s`, `"it${CURLY}s"`],
  ["O'Brien $HOME", `'O'${BS}''Brien $HOME'`],
  [`O'Brien ${TICK}x${TICK}`, `'O'${BS}''Brien ${TICK}x${TICK}'`],
  ["O'Brien !x", `'O'${BS}''Brien !x'`],
  ["O'Brien \"x\"", `'O'${BS}''Brien "x"'`],
  [`${BS}${BS}server${BS}O'Brien`, `'${BS}${BS}server${BS}O'${BS}''Brien'`],
  [`O'Brien${BS}`, `'O'${BS}''Brien${BS}'`],
];

test('shell.ts, a word quoted for Windows: one quoted word, its backslashes as they are; between double quotes when it holds a single quote; as bash reads it when those would change it too; each read back by sh as the word it was, and the first two forms by a PowerShell where there is one', (t) => {
  for (const [word, form] of WORDS) assert.equal(quoted(word, 'win32'), form, word);
  // the third form is bash's alone, and readAlike says which words have it
  assert.deepEqual(WORDS.filter(([word]) => !readAlike(word)).map(([, form]) => form), WORDS.map(([, form]) => form).filter((form) => form.includes(`'${BS}''`)));
  if (!NO_SH) for (const [word, form] of WORDS) assert.equal(sh(`printf '%s|' ${form}`).stdout, `${word}|`, `sh reads ${form}`);
  if (!POWERSHELLS.length) t.diagnostic('no PowerShell here: the words are not read back by one');
  const both = WORDS.filter(([, form]) => !form.includes(`'${BS}''`));
  for (const shell of POWERSHELLS) assert.deepEqual(readByPowerShell(both.map(([, form]) => form), shell), both.map(([word]) => word), shell);
});

test('shell.ts, a word for PowerShell alone: between single quotes, each one in it twice, the typographic ones too, whatever else it holds; a path after -LiteralPath, from the current directory when it starts with a -; read back by a PowerShell where there is one', (t) => {
  const forms = [...WORDS.map(([word]) => word), `C:${BS}pins [old]`, `${cp(0x2018)}a${cp(0x201b)}`, 'a"b'].map((word) => [word, forPowerShell(word)]);
  for (const [word, form] of forms) assert.equal(form, `'${word.replace(/['\u2018-\u201b]/g, (c) => c + c)}'`, word);
  assert.deepEqual(forms.find(([word]) => word === "O'Brien $HOME")[1], "'O''Brien $HOME'");
  assert.deepEqual([literalPath(`C:${BS}O'Brien${BS}x [1]`), literalPath('-x')], [`-LiteralPath 'C:${BS}O''Brien${BS}x [1]'`, `-LiteralPath '.${BS}-x'`]);
  if (!POWERSHELLS.length) t.diagnostic('no PowerShell here: the words are not read back by one');
  for (const shell of POWERSHELLS) assert.deepEqual(readByPowerShell(forms.map(([, form]) => form), shell), forms.map(([word]) => word), shell);
});

test('shell.ts, a word quoted for Linux and macOS: every single quote and every backslash outside the quotes; read back by sh as the word it was', () => {
  for (const platform of ['linux', 'darwin']) {
    assert.equal(quoted(`a'b${BS}c`, platform), `'a'${BS}''b'${BS}${BS}'c'`);
    if (!NO_SH && !WIN) for (const [word] of WORDS) assert.equal(sh(`printf '%s|' ${quoted(word, platform)}`).stdout, `${word}|`, word);
  }
});

test('shell.ts, a word left bare: on Windows one that starts with a letter, _ or a path\'s /, ./ or ../, and holds no comma; elsewhere one that does not start with -, = or %', () => {
  const bare = { win32: ['proj', './x', '../x', '/c/x', '_a', 'a-b.c', 'a=b', 'a%b'], linux: ['proj', './x', '/tmp/x', '007', '@me', 'a,b', 'a=b', 'a%b'] };
  const not = { win32: ['007', '@me', 'a,b', '-x', '=eq', '%self', '~', '', 'a b', '$x', `C:${BS}x`, '.x'], linux: ['-x', '=eq', '%self', '~', '', 'a b', '$x', `a${BS}b`] };
  for (const platform of ['win32', 'linux']) {
    for (const w of bare[platform]) assert.equal(shellWord(w, platform), w, platform);
    for (const w of not[platform]) assert.equal(shellWord(w, platform), quoted(w, platform), `${platform}: ${w}`);
  }
  assert.deepEqual(['win32', 'linux', 'darwin'].map((p) => dashFor(['a', '-b'], p)), [" '--'", ' --', ' --']);
  assert.deepEqual(['win32', 'linux'].map((p) => dashFor(['a', 'b-c'], p)), ['', '']);
  assert.deepEqual([windowsPath('-x'), windowsPath('x-y')], [`'.${BS}-x'`, "'x-y'"]);
});

test('shell.ts, a ~ that starts a path: the home directory on Windows, alone or before / or a backslash; elsewhere it is the shell\'s, and one that arrives is a name', () => {
  assert.equal(givenPath('~', 'win32'), join(homedir()));
  assert.equal(givenPath('~/a/b', 'win32'), join(homedir(), 'a', 'b'));
  assert.equal(givenPath(`~${BS}a`, 'win32'), join(homedir(), 'a'));
  for (const p of ['~me/a', 'a/~', './~', '', '-']) assert.equal(givenPath(p, 'win32'), p);
  for (const platform of ['linux', 'darwin']) for (const p of ['~', '~/a']) { assert.equal(givenPath(p, platform), p); assert.deepEqual(givenPaths([p], platform), [p]); }
});

test('shell.ts, a drive alone (C:) is its current directory, not its root, on Windows; and the path of a name in a directory really named ~ keeps the ./ that tells it from the home directory, so that it is read back as itself', () => {
  assert.deepEqual(['C:', 'd:', `C:${BS}`, 'C:/x', 'C:x', 'CC:'].map((p) => givenPath(p, 'win32')), ['C:.', 'd:.', `C:${BS}`, 'C:/x', 'C:x', 'CC:']);
  for (const platform of ['linux', 'darwin']) assert.equal(givenPath('C:', platform), 'C:');
  for (const [dir, name, want] of [['~', 'x', `.${sep}~${sep}x`], ['./~', 'x', `.${sep}~${sep}x`], ['.', '~', `.${sep}~`], ['./~/a', 'b', `.${sep}~${sep}a${sep}b`], ['~a', 'x', `~a${sep}x`], ['a/~', 'x', `a${sep}~${sep}x`], ['.', 'x', 'x']]) {
    const p = pathIn(dir, name, 'win32');
    assert.deepEqual([p, givenPath(p, 'win32')], [want, want], `${dir} and ${name}`);
  }
  for (const platform of ['linux', 'darwin']) assert.equal(pathIn('./~', 'x', platform), `~${sep}x`);
});

test('shell.ts, a * or ? in a path\'s last part: on Windows the names it matches, sorted, * any characters, ? one, without case, a name that starts with . only by a part that does; a pattern that matches nothing stays as given; elsewhere it is the shell\'s, and one that arrives is a name', () => {
  const d = tmp();
  try {
    for (const n of ['a1.jsonl', 'B2.JSONL', 'a12.jsonl', '.hidden.jsonl', 'b(1)+[x].jsonl', 'notes.txt', 'ajsonl']) writeFileSync(join(d, n), 'x');
    const at = (...names) => names.map((n) => `${d}/${n}`), win = (p) => givenPaths([`${d}/${p}`], 'win32');
    assert.deepEqual(win('*.jsonl'), at('B2.JSONL', 'a1.jsonl', 'a12.jsonl', 'b(1)+[x].jsonl'));
    assert.deepEqual(win('A?.jsonl'), at('a1.jsonl'));
    assert.deepEqual(win('.*.jsonl'), at('.hidden.jsonl'));
    assert.deepEqual(win('b(1)+[x]*'), at('b(1)+[x].jsonl'));
    for (const p of ['none*', 'a1.jsonl', 'gone/x.jsonl']) assert.deepEqual(win(p), at(p));
    assert.deepEqual(givenPaths([`${d}/gone/*.jsonl`, `${d}/*.txt`], 'win32'), [`${d}/gone/*.jsonl`, `${d}/notes.txt`]);
    for (const platform of ['linux', 'darwin']) assert.deepEqual(givenPaths([`${d}/*.jsonl`], platform), [`${d}/*.jsonl`]);
    // after a drive, with no separator: the names in that drive's current directory (elsewhere than on Windows a directory named C:)
    const cwd = process.cwd(), drive = WIN ? d.slice(0, 2) : 'C:';
    if (!WIN) { mkdirSync(join(d, drive)); writeFileSync(join(d, drive, 'a1.jsonl'), 'x'); }
    process.chdir(d);
    try { assert.deepEqual(givenPaths([`${drive}a1*`], 'win32'), WIN ? [`${drive}a1.jsonl`, `${drive}a12.jsonl`] : ['C:a1.jsonl']); } finally { process.chdir(cwd); }
  } finally { rm(d); }
});

// ---- the commands ----------------------------------------------------------------------------------------------------

/** The end of every help on Windows, as its readers were told it must be (the review of the Windows change): what ltms reads
 *  itself, whose the commands are, and what Git Bash, PowerShell and cmd.exe do to one. */
const PARAGRAPH = `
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

test('every --help on Windows ends with what differs there (a ~, a * or ?, whose the other commands are), in at most 80 columns; pin\'s says what holds there of modes and signals; elsewhere none names it', () => {
  const dir = tmp();
  try {
    for (const c of [[], ['search'], ['index'], ['skeleton'], ['stats'], ['pin'], ['shapes'], ['records'], ['skill']]) {
      const there = asWindows([...c, '--help'], { dir }), what = ['ltms', ...c].join(' ');
      assert.equal(there.code, 0, what);
      const last = there.out.slice(there.out.lastIndexOf('\nOn Windows: '));
      assert.equal(last, PARAGRAPH, what);
      assert.deepEqual(last.split('\n').filter((l) => l.length > 80), [], what);
      if (!WIN) assert.ok(!spawnSync(process.execPath, [CLI, ...c, '--help'], { encoding: 'utf8' }).stdout.includes('On Windows:'), what);
    }
    // what ltms writes: no sieve is kept on Windows, so ltms --help names none there
    const main = asWindows(['--help'], { dir }).out.replace(/\s+/g, ' ');
    assert.ok(main.includes('writes only to stdout and stderr, except pin, which writes only into its --to directory, and uses no network.'), 'what it writes');
    const pin = asWindows(['pin', '--help'], { dir }).out.replace(/\s+/g, ' ');
    assert.ok(pin.includes('A file has no mode on Windows: who may read the copies is what the access list of <dir> says') && !pin.includes('directories are 0700'), 'the modes');
    assert.ok(pin.includes('Ctrl+C, or closing the console window, stops a pin between two files') && !pin.includes('SIGINT, SIGTERM or SIGHUP stops a pin'), 'the signals');
  } finally { rm(dir); }
});

test('on Windows every command reads a * in the last part of a path itself, and elsewhere none does', () => {
  const dir = tmp();
  try {
    const p = join(dir, 'projects', 'p');
    mkdirSync(p, { recursive: true });
    for (const n of ['aaaaaaaa', 'bbbbbbbb']) writeFileSync(join(p, `${n}.jsonl`), LINE(`zqvword ${n}`));
    const all = `${p}/*.jsonl`, one = `${p}/a*.jsonl`;
    const read = {
      skeleton: [['skeleton', all], (r) => r.out.split('\n').filter((l) => l.includes('"k":"turn"')).length === 2],
      stats: [['stats', all], (r) => r.out.split('\n').filter(Boolean).length === 2],
      search: [['search', 'zqvword', all], (r) => JSON.parse(r.out.split('\n')[0]).files.read === 2],
      index: [['index', all], (r) => JSON.parse(r.out.split('\n')[0]).files.read === 2],
      shapes: [['shapes', all], (r) => /^ltms shapes: 2 files read \(0 failed\)/m.test(r.err)],
      records: [['records', one], (r) => /1 line read/.test(r.err)],
      pin: [['pin', all, '--to', join(dir, 'pins'), '--root', join(dir, 'projects')], (r) => JSON.parse(r.out.split('\n')[0]).files.new === 2],
    };
    for (const [c, [args, whole]] of Object.entries(read)) {
      const r = asWindows(args, { dir });
      assert.equal(r.code, 0, `${c}: ${r.err}`);
      assert.ok(whole(r), `${c}: ${r.out.slice(0, 300)} ${r.err.slice(0, 300)}`);
      if (WIN) continue;
      const here = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
      assert.notEqual(here.status, 0, `${c}: a name that holds a * is not there`);
    }
    // two files for records, which takes one: the message counts the files, not the pattern
    assert.match(asWindows(['records', all], { dir }).err, /give one transcript \(2 were given\)/);
  } finally { rm(dir); }
});

/** A project folder of n sessions, each a prompt that holds the word zqvword; its path, and the directory its root. */
function sessions(dir, n, name = 'C--t-app') {
  const p = join(dir, 'projects', name);
  mkdirSync(p, { recursive: true });
  for (let i = 0; i < n; i++) writeFileSync(join(p, `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111.jsonl`), LINE(`zqvword ${i}`));
  return p;
}

test('on Windows a printed command gives a path back as it was given, a ~ or a * in it, never the names the * matched: with a folder of 400 sessions those would be more than a command line takes there (32,767 characters)', () => {
  const dir = tmp();
  try {
    const p = sessions(dir, 400), all = `${p}/*.jsonl`, first = (r) => JSON.parse(r.out.split('\n')[0]);
    const search = asWindows(['search', 'zqvword', all, '--max', '1'], { dir }), index = asWindows(['index', all, '--max', '1'], { dir });
    assert.deepEqual([first(search).files.read, first(search).next], [400, `ltms search --skip 1 --max 1 'zqvword' ${quoted(all, 'win32')}`], search.err);
    assert.deepEqual([first(index).files.read, first(index).next], [400, `ltms index --skip 1 --max 1 ${quoted(all, 'win32')}`], index.err);
    const none = asWindows(['search', 'zqvnone', all], { dir });
    assert.ok(none.err.endsWith(`: ltms search --substring 'zqvnone' ${quoted(all, 'win32')}\n`), none.err.slice(-300));
    const empty = asWindows(['search', '...', all], { dir });
    assert.ok(empty.err.endsWith(`ltms search 'compaction summary' ${quoted(all, 'win32')}\n`), empty.err.slice(-300));
    // pin: no --to, a refusal, and nothing to pin
    const pin = asWindows(['pin', all], { dir });
    assert.ok(pin.err.endsWith(`e.g. ltms pin ${quoted(all, 'win32')} --to ~/claude-pins\n`), pin.err.slice(-300));
    const refused = asWindows(['pin', all, '--to', join(p, 'pins'), '--root', join(dir, 'projects')], { dir });
    assert.ok(refused.err.endsWith(`e.g. ltms pin ${quoted(all, 'win32')} --to ~/claude-pins --root ${quoted(join(dir, 'projects'), 'win32')}\n`), refused.err.slice(-300));
    // a ~, on its own and before a *
    const env = { ...process.env, ...homeEnv(dir) };
    for (const given of ['~/projects', '~/projects/C--t-app/*.jsonl']) {
      const r = asWindows(['index', given, '--max', '1'], { dir, env });
      assert.deepEqual([first(r).files.read, first(r).next], [400, `ltms index --skip 1 --max 1 '${given}'`], r.err);
    }
  } finally { rm(dir); }
});

test('on Windows a file met in a directory really named ~ is printed with a ./ before it, so that the command that names it reads that file, not one in the home directory', () => {
  const dir = tmp();
  try {
    // a pin that 0.3.1 made there with --to ~/claude-pins, seen from its current directory
    const cwd = join(dir, 'cwd'), home = join(dir, 'home'), broken = join(cwd, '~', 'broken.jsonl');
    mkdirSync(dirname(broken), { recursive: true }); mkdirSync(home);
    writeFileSync(broken, `not JSON\n${LINE('zqvword')}`);
    const opts = { dir, cwd, env: { ...process.env, ...homeEnv(home) } }, path = `.${sep}~${sep}broken.jsonl`;
    for (const c of [['index'], ['search', 'zqvword']]) {
      const r = asWindows([...c, '.'], opts);
      assert.equal(r.code, 0, r.err);
      assert.equal(JSON.parse(r.out.split('\n').filter(Boolean).find((l) => l.includes('"path"'))).path, path, c[0]);
      const command = /to see its warnings: ltms (.*)$/m.exec(r.err)?.[1];
      assert.equal(command, `${c[0]}${c.length > 1 ? " 'zqvword'" : ''} '${path}'`, r.err);
      const named = asWindows([...c, path], opts);
      assert.equal(named.code, 0, named.err);
      assert.match(named.err, /1 line could not be read as a JSON object/);
    }
    // shapes names such a file in its messages alike, and the pin there is reached by the same path
    writeFileSync(join(cwd, '~', 'report.jsonl'), asWindows(['shapes', path], opts).out);
    assert.ok(asWindows(['shapes', '.'], opts).err.includes(`not read: '.${sep}~${sep}report.jsonl'`));
    mkdirSync(join(cwd, '~', 'claude-pins'));
    const check = asWindows(['pin', '--check', './~/claude-pins'], opts);
    assert.ok(check.err.startsWith("ltms pin: './~/claude-pins' holds no PINS.log"), check.err);
  } finally { rm(dir); }
});

test('ltms index C: on Windows reads the current directory of the drive, and names each file so that it is found', { skip: !WIN && 'no drives here' }, () => {
  const dir = tmp();
  try {
    const p = sessions(dir, 2), r = asWindows(['index', p.slice(0, 2)], { dir, cwd: p });
    assert.deepEqual([r.code, JSON.parse(r.out.split('\n')[0]).files.read, JSON.parse(r.out.split('\n')[1]).path], [0, 2, `${p.slice(0, 2)}00000000-1111-4111-8111-111111111111.jsonl`], r.err);
  } finally { rm(dir); }
});

test('on Windows a path given before the query is known as one by its * or its ~ too, when it names something; a query that only holds a ? is a query, whatever names it would match', () => {
  const dir = tmp();
  try {
    const p = sessions(dir, 2), all = `${p}/*.jsonl`;
    const turned = asWindows(['search', all, 'zqvword'], { dir });
    assert.equal(turned.code, 2);
    assert.equal(turned.err, `ltms search: the query comes first, as one quoted argument, then the paths. Read as the query: '${all}', which names an existing path; as paths: 'zqvword' (no such file or directory). If the query is 'zqvword': ltms search 'zqvword' ${quoted(all, 'win32')}\n`);
    const tilde = asWindows(['search', '~/projects', 'zqvword'], { dir, env: { ...process.env, ...homeEnv(dir) } });
    assert.ok(tilde.err.endsWith("If the query is 'zqvword': ltms search 'zqvword' '~/projects'\n"), tilde.err);
    writeFileSync(join(dir, 'whys'), 'x');
    for (const query of ['why?', '*']) {
      const r = asWindows(['search', query, './gone/nowhere'], { dir, cwd: dir });
      assert.ok(query === '*' ? r.err.includes("the query '*' has no word to search") : r.err.startsWith("ltms search: cannot read './gone/nowhere': no such file or directory."), r.err);
    }
  } finally { rm(dir); }
});

test("with no path, on Windows: the project folder is written out in full, not under ~, which in Git Bash can be another directory than Node's home", () => {
  const dir = tmp();
  try {
    const name = dir.replace(/[^A-Za-z0-9]/g, '-'), folder = quoted(join(dir, 'home', '.claude', 'projects', name), 'win32');
    mkdirSync(join(dir, 'home', '.claude', 'projects', name), { recursive: true });
    const env = { ...process.env, ...homeEnv(join(dir, 'home')) };
    delete env.CLAUDE_CONFIG_DIR;
    const r = asWindows(['index'], { dir, cwd: dir, env });
    assert.equal(r.err, `ltms index: no path given. Give the transcripts' folder or files; this directory's project folder is ${folder}: ltms index ${folder}\n`);
    const line = asWindows(['skill'], { dir, env }).err.split('\n')[0], skill = join(dir, 'home', '.claude', 'skills', 'ltms');
    assert.ok(line.startsWith(`ltms skill: to install it for Claude Code, in Git Bash: mkdir -p ${shellWord(skill, 'win32')} && npx `) && !line.includes('~'), line);
  } finally { rm(dir); }
});

test('on Windows --kind takes a list as PowerShell hands it on (input,reply typed there reaches ltms as one word, "input reply"), and a printed command gives the option once for each kind, which every shell reads; elsewhere a kind is told from the next by a comma alone', (t) => {
  const dir = tmp();
  try {
    const demo = join(here, 'fixtures', 'demo.jsonl'), first = (r) => JSON.parse(r.out.split('\n')[0]), next = `ltms search --kind input --kind reply --skip 1 --max 1 'the' ${shellWord(demo, 'win32')}`;
    for (const list of [['--kind', 'input reply'], ['--kind=input reply'], ['--kind', 'reply, input'], ['--kind', 'input,reply'], ['--kind', 'input', '--kind', 'reply']]) {
      const r = asWindows(['search', ...list, '--max', '1', 'the', demo], { dir });
      assert.equal(r.code, 0, `${list}: ${r.err}`);
      assert.deepEqual([first(r).kinds, first(r).next], [['input', 'reply'], next], list.join(' '));
    }
    assert.equal(asWindows(['search', '--kind', 'input user', 'the', demo], { dir }).err.split('. ')[0], "ltms search: unknown kind 'user' in --kind 'input user'");
    if (!WIN) {
      const here = (...args) => spawnSync(process.execPath, [CLI, 'search', ...args, 'the', demo], { encoding: 'utf8' });
      assert.match(here('--kind', 'input reply').stderr, /^ltms search: unknown kind 'input reply'\./);
      assert.equal(JSON.parse(here('--kind', 'reply,input', '--max', '1').stdout.split('\n')[0]).next, `ltms search --kind input,reply --skip 1 --max 1 'the' ${shellWord(demo)}`);
    }
    if (!POWERSHELLS.length) t.diagnostic('no PowerShell here: the lines are not typed in one');
    for (const shell of POWERSHELLS) for (const line of [next, `ltms search --kind input,reply the '${demo}'`, `ltms search --kind=input,reply the '${demo}'`]) {
      const r = typedInPowerShell(line, { shell, dir });
      assert.equal(r.code, 0, `${shell}, ${line}: ${r.err}`);
      assert.deepEqual(first(r).kinds, ['input', 'reply'], `${shell}, ${line}`);
    }
  } finally { rm(dir); }
});

test("the advice on a word that starts with '-', on Windows: a path from the current directory (./-name), since a bare -- typed in PowerShell does not reach ltms, and a name after it that holds a dot arrives as two words; a query after '--', both in quotes; what it advises runs, in PowerShell too where there is one", (t) => {
  const dir = tmp();
  try {
    const path = "write a path that starts with '-' as ./-<name>.", file = "write a file name that starts with '-' as ./-<name>.", query = `put '--', in quotes, before a query that starts with '-', itself in quotes, and ${path}`;
    for (const [c, advice] of [['search', query], ['index', path], ['pin', path], ['shapes', path], ['records', path], ['skeleton', file], ['stats', file]]) {
      const r = asWindows([c, '-zq-dash.jsonl'], { dir });
      assert.equal(r.code, 2);
      assert.ok(r.err.startsWith(`ltms ${c}: unknown option '-zq-dash.jsonl'. `) && r.err.endsWith(` ${advice}\n`), r.err);
    }
    writeFileSync(join(dir, '-zq-dash.jsonl'), LINE('-zqvword'));
    const lines = ['ltms index ./-zq-dash.jsonl', 'ltms stats ./-zq-dash.jsonl', "ltms search '--' '-zqvword' ./-zq-dash.jsonl"];
    for (const args of [['index', './-zq-dash.jsonl'], ['stats', './-zq-dash.jsonl'], ['search', '--', '-zqvword', './-zq-dash.jsonl']]) assert.equal(asWindows(args, { dir, cwd: dir }).code, 0, args.join(' '));
    if (!POWERSHELLS.length) t.diagnostic('no PowerShell here: the advice is not typed in one');
    for (const shell of POWERSHELLS) for (const line of lines) { const r = typedInPowerShell(line, { shell, dir, cwd: dir }); assert.equal(r.code, 0, `${shell}, ${line}: ${r.err}`); }
  } finally { rm(dir); }
});

test("on Windows a query that holds a / stands in a printed command with a space first, once, since Git Bash hands '/compact' on as <its folder>/compact, in quotes too; elsewhere it stands as it was given", (t) => {
  const dir = tmp();
  try {
    const p = join(dir, 'p'), q = (w) => quoted(w, 'win32');
    mkdirSync(p);
    for (const i of [1, 2]) writeFileSync(join(p, `${i}aaaaaaa.jsonl`), LINE(`please run /compact now, ${i}`));
    const next = (r) => JSON.parse(r.out.split('\n')[0]).next;
    for (const query of ['/compact', ' /compact', '"/compact"', 'run /compact', '--out=/compact']) {
      const given = query.startsWith('-') ? ['--', query] : [query], r = asWindows(['search', '--count', ...given, p], { dir });
      assert.equal(next(r) ?? r.err, query.startsWith('-') ? r.err : `ltms search --skip 0 --max 20 ${q(query.startsWith(' ') ? query : ` ${query}`)} ${shellWord(p, 'win32')}`, query);
    }
    const none = asWindows(['search', '--', '--out=/zqv', p], { dir });
    assert.ok(none.err.endsWith(`: ltms search --substring '--' ${q(' --out=/zqv')} ${shellWord(p, 'win32')}\n`), none.err);
    assert.ok(asWindows(['search', '/compact', 'now', p], { dir }).err.endsWith(`: ltms search ${q(' /compact now')} ${shellWord(p, 'win32')}\n`));
    const noPath = asWindows(['search', '/compact'], { dir, cwd: dir });
    assert.ok(noPath.err.includes(` lists the project folders: ltms search ${q(' /compact')} `), noPath.err);
    if (!WIN) assert.equal(next({ out: spawnSync(process.execPath, [CLI, 'search', '--count', '/compact', p], { encoding: 'utf8' }).stdout }), `ltms search --skip 0 --max 20 '/compact' ${shellWord(p)}`);
    if (!WIN || NO_SH) { t.diagnostic('not Git Bash: the command is not run in it'); return; }
    // the command as printed, in Git Bash: the two turns that hold the word, which the query as it was typed does not find
    const run = (line) => sh(`ltms() { "$LTMS_TEST_NODE" "$LTMS_TEST_CLI" "$@"; }; ${line}`, { env: { ...process.env, LTMS_TEST_NODE: process.execPath, LTMS_TEST_CLI: CLI } });
    const printed = next(asWindows(['search', '--max', '1', '/compact', p], { dir })).replace('--skip 1', '--skip 0');
    assert.equal(JSON.parse(run(printed).stdout.split('\n')[0]).hits.turns, 2, printed);
    assert.equal(JSON.parse(run(`ltms search '/compact' ${shellWord(p, 'win32')}`).stdout.split('\n')[0]).hits.turns, 0, 'Git Bash hands a / on as it is: the space is not needed any more');
  } finally { rm(dir); }
});

test('on Windows a ~ that starts --to, --root, --check, --vocabulary or a path is the home directory: nothing is made in a directory named ~', () => {
  const dir = tmp();
  try {
    const home = join(dir, 'home'), p = join(home, 'projects', 'proj'), cwd = join(dir, 'cwd');
    mkdirSync(p, { recursive: true }); mkdirSync(cwd);
    writeFileSync(join(p, 'aaaaaaaa.jsonl'), LINE('zqvword'));
    writeFileSync(join(home, 'own.json'), readFileSync(join(root, 'vocab', 'claude-code.docs.json')));
    const opts = { dir, cwd, env: { ...process.env, ...homeEnv(home) } };
    const pin = asWindows(['pin', '~/projects/proj', '--to', '~/claude-pins', '--root', '~/projects'], opts);
    assert.equal(pin.code, 0, pin.err);
    assert.deepEqual([readdirSync(cwd), readdirSync(join(home, 'claude-pins')).sort()], [[], ['PINS.log', 'proj']]);
    const check = asWindows(['pin', '--check', '~/claude-pins', '--root', '~/projects'], opts);
    assert.equal(check.code, 0, check.err);
    const report = asWindows(['shapes', '~/projects/proj', '--vocabulary', '~/own.json'], opts);
    assert.equal(report.code, 0, report.err);
    writeFileSync(join(home, 'report.txt'), report.out);
    const read = asWindows(['shapes', '--check', '~/report.txt', '--vocabulary', '~/own.json'], opts);
    assert.equal(read.code, 0, read.err);
  } finally { rm(dir); }
});

test('on Windows a path in a printed command is one quoted word, never a quoted part and a bare one, and a separator at a folder\'s end is not doubled: the .jsonl files of a folder, records\' loop, and the files of the line that installs the skill', () => {
  const dir = tmp();
  try {
    const p = join(dir, 'a folder');
    mkdirSync(p);
    if (!WIN) mkdirSync(`${p}${BS}`);   // elsewhere a name can end in a backslash: the same argument names a folder on every system
    for (const end of ['', '/', '//', BS]) {
      assert.ok(asWindows(['stats', `${p}${end}`], { dir }).err.includes(`e.g. ltms stats '${p}${sep}*.jsonl'\n`), `stats, a folder that ends in '${end}'`);
      assert.ok(asWindows(['records', `${p}${end}`], { dir }).err.includes(`For a folder, in Git Bash: mkdir -p records;`) && asWindows(['records', `${p}${end}`], { dir }).err.includes(`for f in '${p}'/*.jsonl; do`), `records, a folder that ends in '${end}'`);
    }
    const skill = join(p, 'skills', 'ltms'), file = (n) => `'${join(skill, n)}'`;
    const line = asWindows(['skill'], { dir, env: { ...process.env, CLAUDE_CONFIG_DIR: p } }).err.split('\n')[0];
    assert.ok(line.includes(`: mkdir -p '${skill}' && npx `) && line.endsWith(` skill > ${file('SKILL.md.tmp')} && mv ${file('SKILL.md.tmp')} ${file('SKILL.md')}`), line);
  } finally { rm(dir); }
});

test('two spellings of one path that differ in case are one file on Windows, so they are no two files with one prefix; elsewhere they are two', () => {
  const dir = tmp();
  try {
    const a = join(dir, '12345678-one.jsonl'), b = join(dir, '12345678-ONE.jsonl');
    for (const f of [a, b]) writeFileSync(f, LINE('x'));   // two files where the disk tells case apart
    assert.doesNotMatch(asWindows(['stats', a, b], { dir }).err, /12345678/);
    if (process.platform === 'linux') assert.match(spawnSync(process.execPath, [CLI, 'stats', a, b], { encoding: 'utf8' }).stderr, /12345678/);
  } finally { rm(dir); }
});

test('on Windows a file given twice, in two spellings that differ by case, is read once: it is known by its name as the disk has it, which realpathSync.native gives there (elsewhere a stubbed one), and realpathSync does not', () => {
  const dir = tmp();
  try {
    const names = ['Session-One.jsonl', 'session-one.jsonl', 'SESSION-ONE.JSONL'].map((n) => join(dir, n));
    for (const f of names) writeFileSync(f, LINE('zqvword'));   // three files where the disk tells case apart
    const patch = WIN ? '' : 'const native = fs.realpathSync.native; fs.realpathSync.native = (p) => native(p).toLowerCase();';
    for (const c of [['search', 'zqvword'], ['index']]) {
      const r = asWindows([...c, ...names], { dir, patch });
      assert.deepEqual([r.code, JSON.parse(r.out.split('\n')[0]).files.read], [0, 1], `${c[0]}: ${r.err}`);
    }
  } finally { rm(dir); }
});

test('on macOS, whose disks ignore case unless they were made to tell it, a file given in two spellings that differ by case is read once by search and index, and skeleton and stats do not warn that it shares a prefix with itself; two files whose names differ by case alone are two (here by a stubbed realpathSync.native, and by a second name of one file)', () => {
  const dir = tmp();
  try {
    const at = (n) => join(dir, n), mac = (args, patch) => asWindows(args, { dir, platform: 'darwin', patch });
    for (const n of ['One.jsonl', 'two.jsonl']) writeFileSync(at(n), LINE('zqvword'));
    // search and index ask the disk for the name: the stub gives it without case, as a disk that ignores case would
    const ignoring = 'const native = fs.realpathSync.native; fs.realpathSync.native = (p) => native(p).toLowerCase();';
    for (const n of ['one.jsonl', 'TWO.jsonl']) if (!existsSync(at(n))) writeFileSync(at(n), LINE('zqvword'));   // where the disk tells case apart, files of their own
    for (const c of [['search', 'zqvword'], ['index']]) {
      assert.equal(JSON.parse(mac([...c, at('One.jsonl'), at('one.jsonl'), at('two.jsonl'), at('TWO.jsonl')], process.platform === 'linux' ? ignoring : '').out.split('\n')[0]).files.read, 2, c[0]);
    }
    // skeleton and stats compare the two paths: one file when it has one device and inode, whatever the names
    if (process.platform !== 'linux') return;
    for (const n of ['12345678-a.jsonl', '12345678-b.jsonl']) writeFileSync(at(n), LINE('x'));
    linkSync(at('12345678-a.jsonl'), at('12345678-A.jsonl'));
    writeFileSync(at('12345678-B.jsonl'), LINE('x'));
    for (const c of ['stats', 'skeleton']) {
      assert.equal(mac([c, at('12345678-a.jsonl'), at('12345678-A.jsonl')]).err, '', c);
      assert.match(mac([c, at('12345678-b.jsonl'), at('12345678-B.jsonl')]).err, /share the address prefix '12345678'/, c);
      assert.match(mac([c, at('12345678-a.jsonl'), at('12345678-b.jsonl')]).err, /share the address prefix '12345678'/, c);
    }
  } finally { rm(dir); }
});

/** Why a test of one file under two spellings is skipped: false where the disk ignores case. Tried, not assumed. */
const TELLS_CASE = (() => {
  const d = tmp();
  try { writeFileSync(join(d, 'Case'), 'x'); return !existsSync(join(d, 'cASE')) && 'the disk here tells case apart: the two spellings are two names'; } finally { rm(d); }
})();
test('where the disk ignores case, as on Windows and by default on macOS: one file given in two spellings is read once by search and index, which know it by the name the disk has, and skeleton and stats read it twice and do not warn', { skip: TELLS_CASE }, () => {
  const dir = tmp();
  try {
    const one = join(dir, 'Session-One.jsonl'), other = join(dir, 'SESSION-ONE.JSONL');
    writeFileSync(one, LINE('zqvword'));
    const run = (...args) => spawnSync(process.execPath, [CLI, ...args, one, other], { encoding: 'utf8' });
    for (const c of [['search', 'zqvword'], ['index']]) assert.equal(JSON.parse(run(...c).stdout.split('\n')[0]).files.read, 1, c[0]);
    const stats = run('stats');
    assert.deepEqual([stats.status, stats.stderr, stats.stdout.split('\n').filter(Boolean).length], [0, '', 2]);
    assert.deepEqual([run('skeleton').status, run('skeleton').stderr], [0, '']);
  } finally { rm(dir); }
});

test('on Windows a name that is not whole UTF-16 (half a surrogate pair, which the disk keeps) is reported by its bytes and counted as failed, with the ls that lists it', { skip: NO_RAW_NAMES }, () => {
  const dir = tmp();
  try {
    const p = join(dir, 'p');
    mkdirSync(p);
    const bytes = Buffer.from([0xed, 0xa0, 0x80]);   // half a surrogate pair, as Node gives it: a name on Windows, and bytes as any on Linux
    if (WIN) assert.deepEqual(notUtf8(), bytes);
    writeFileSync(Buffer.concat([Buffer.from(join(p, 'x')), bytes, Buffer.from('.jsonl')]), LINE('zqvword'));
    for (const c of [['search', 'zqvword'], ['index'], ['shapes']]) {
      const r = asWindows([...c, p], { dir });
      assert.equal(r.code, 1, r.err);
      assert.ok(r.err.includes(`x${BS}xed${BS}xa0${BS}x80.jsonl'`), r.err);
      assert.ok(r.err.includes(`; ls -l '${p}' lists it.`), r.err);
    }
  } finally { rm(dir); }
});

test('records: a reader that stopped is EPIPE, and EOF on Windows: both are put in words (a stubbed writeSync)', () => {
  const dir = tmp();
  try {
    const f = join(dir, 'aaaaaaaa.jsonl');
    writeFileSync(f, LINE('x'));
    for (const code of ['EPIPE', 'EOF']) {
      const r = asWindows(['records', f], { dir, patch: `const w = fs.writeSync; fs.writeSync = (fd, ...a) => { if (fd === 1) throw Object.assign(new Error('${code}'), { code: '${code}' }); return w(fd, ...a); };` });
      assert.equal(r.code, 1);
      assert.ok(r.err.includes(`writing them to stdout failed (${code}: the reader stopped before the end) after 0 of their lines were written`), r.err);
    }
  } finally { rm(dir); }
});

test("the line that installs the skill from PowerShell, run as printed: it writes the skill whole, and leaves the copy installed before as it was when npx.cmd is not there, fails, or fails after it has printed a part, whatever the program run before it ended with", { skip: !POWERSHELLS.length && 'no PowerShell here' }, () => {
  const dir = tmp();
  try {
    const config = join(dir, "it's [a] $config"), target = join(config, 'skills', 'ltms', 'SKILL.md'), skill = readFileSync(join(root, 'skills', 'ltms', 'SKILL.md'), 'utf8');
    const line = /^ltms skill: or in PowerShell: (.*)$/m.exec(asWindows(['skill'], { dir, env: { ...process.env, CLAUDE_CONFIG_DIR: config } }).err)[1];
    assert.ok(line.startsWith('$s = $null; $s = npx.cmd -y long-term-memory-structure@'), line);
    // an npx.cmd of each kind: a batch file on Windows, a script of sh elsewhere, where PowerShell runs a program by any name
    const node = process.execPath, kinds = { 'not there': null, fails: ['exit /b 1', 'exit 1'], 'fails after a part': ['echo partial& exit /b 1', 'echo partial; exit 1'], works: [`"${node}" "${CLI}" skill 2>nul`, `exec "${node}" "${CLI}" skill 2>/dev/null`] };
    const path = (process.env.PATH ?? '').split(delimiter).filter((d) => d && !existsSync(join(d, 'npx.cmd')));
    for (const shell of POWERSHELLS) for (const [kind, stub] of Object.entries(kinds)) {
      const bin = join(dir, `bin-${kind}`);
      mkdirSync(bin, { recursive: true });
      if (stub !== null) { writeFileSync(join(bin, 'npx.cmd'), WIN ? `@${stub[0]}\r\n` : `#!/bin/sh\n${stub[1]}\n`); if (!WIN) chmodSync(join(bin, 'npx.cmd'), 0o755); }
      for (const before of ['', `& '${node}' -e "process.exit(0)"`, `& '${node}' -e "process.exit(1)"`]) {
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, 'the copy installed before\n');
        const r = powershell(`${before}\n${line}`, { shell, env: { ...process.env, PATH: [bin, ...path].join(delimiter) } });
        assert.equal(readFileSync(target, 'utf8'), kind === 'works' ? skill : 'the copy installed before\n', `${shell}, npx.cmd ${kind}, after ${before || 'nothing'}: ${r.stderr}`);
      }
    }
  } finally { rm(dir); }
});

test("ltms skill on Windows gives a line for PowerShell too: npx.cmd by its whole name, nothing written unless the skill was printed and npx ended well, and each path in PowerShell's own quotes; elsewhere it gives none", () => {
  const dir = tmp();
  try {
    const config = join(dir, "it's [a] $config"), skill = join(config, 'skills', 'ltms'), env = { ...process.env, CLAUDE_CONFIG_DIR: config };
    const minor = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version.split('.').slice(0, 2).join('.');
    assert.equal(asWindows(['skill'], { dir, env }).err.split('\n')[1], `ltms skill: or in PowerShell: $s = $null; $s = npx.cmd -y long-term-memory-structure@${minor} skill; if ($s -and $LASTEXITCODE -eq 0) { New-Item -ItemType Directory -Force '${skill.replace("'", "''")}' > $null; [IO.File]::WriteAllText('${join(skill, 'SKILL.md').replace("'", "''")}', ($s -join "${TICK}n") + "${TICK}n") }`);
    if (!WIN) assert.ok(!spawnSync(process.execPath, [CLI, 'skill'], { encoding: 'utf8', env }).stderr.includes('PowerShell'));
  } finally { rm(dir); }
});

test('on Windows the commands for PowerShell in the messages of ltms pin take the path as it stands, [ and ] too, and read PINS.log as UTF-8; run as printed where there is a PowerShell', (t) => {
  const dir = tmp();
  try {
    const p = sessions(dir, 1), held = join(dir, "it's held [1]"), log = join(dir, "it's a log [1]", 'PINS.log'), own = (path) => `-LiteralPath '${path.replace("'", "''")}'`;
    mkdirSync(held); mkdirSync(dirname(log));
    writeFileSync(join(held, 'mine.txt'), 'x');
    writeFileSync(log, `${cp(0x5d0)} first line\nand another\n`);   // a letter that is not ASCII: 5.1 reads a file as the system's code page unless told
    const inPowerShell = (to) => /\(in PowerShell: (.*?)\)(?:;|$)/m.exec(asWindows(['pin', p, '--to', to, '--root', join(dir, 'projects')], { dir }).err)?.[1];
    const ls = inPowerShell(held), first = inPowerShell(dirname(log));
    assert.deepEqual([ls, first], [`ls -Force ${own(held)}`, `Get-Content -Encoding UTF8 ${own(log)} -TotalCount 1`]);
    if (!POWERSHELLS.length) t.diagnostic('no PowerShell here: the two are not run in one');
    for (const shell of POWERSHELLS) {
      assert.deepEqual(readByPowerShell([`(${first})`], shell), [`${cp(0x5d0)} first line`], shell);
      if (WIN) assert.match(powershell(ls, { shell }).stdout, /mine\.txt/, shell);   // elsewhere ls is the system's own program
    }
  } finally { rm(dir); }
});

test("pin --from-hook on Windows: the line to try it by hand says it is Git Bash's when a path in it holds a single quote, which beside the JSON's double quotes PowerShell cannot be given in one form with it", () => {
  const dir = tmp();
  try {
    for (const [name, where] of [['a home', ''], ["O'Brien", ', in Git Bash']]) {
      const r = asWindows(['pin', '--from-hook', '--to', join(dir, 'pins')], { dir, input: '', env: { ...process.env, CLAUDE_CONFIG_DIR: join(dir, name) } });
      assert.equal(r.code, 2);
      const json = JSON.stringify({ transcript_path: join(dir, name, 'projects', '<project>', '<session>.jsonl') });
      assert.ok(r.err.endsWith(`to try it by hand${where}: echo ${quoted(json, 'win32')} | ltms pin --from-hook --to ${quoted(join(dir, 'pins'), 'win32')}\n`), r.err);
    }
  } finally { rm(dir); }
});

// ---- files told apart by their whole number ------------------------------------------------------------------------------

/** Every inode moved past 2^53, where NTFS's are: numbers one apart as bigints, and one as JavaScript numbers. */
const FAR = `
const met = new Map(), far = (n) => { if (!met.has(n)) met.set(n, BigInt(met.size)); return (1n << 62n) + met.get(n); };
for (const name of ['statSync', 'lstatSync', 'fstatSync']) {
  const real = fs[name];
  fs[name] = function (p, o) {
    const s = real.apply(this, arguments), n = far(real.call(this, p, { bigint: true }).ino);
    s.ino = o && o.bigint ? n : Number(n);
    return s;
  };
}`;

test('files whose numbers are equal as JavaScript numbers are told apart: shapes, search and index read each, and records sees a file replaced while it was read (a stubbed stat: NTFS gives such numbers)', () => {
  const dir = tmp();
  try {
    const p = join(dir, 'p');
    mkdirSync(p);
    for (let i = 0; i < 5; i++) writeFileSync(join(p, `s${i}aaaaaa.jsonl`), LINE(`zqvword ${i}`));
    const shapes = asWindows(['shapes', p], { dir, patch: FAR });
    assert.match(shapes.err, /^ltms shapes: 5 files read \(0 failed\), 5 records; /m);
    for (const c of [['search', 'zqvword'], ['index']]) assert.equal(JSON.parse(asWindows([...c, p], { dir, patch: FAR }).out.split('\n')[0]).files.read, 5, c[0]);
    // records: another file put at the name between its two reads (the one read is renamed away first, as Windows allows)
    const f = join(p, 's0aaaaaa.jsonl'), other = join(p, 's1aaaaaa.jsonl');
    const swap = `${FAR}\nconst readSync = fs.readSync; let starts = 0;\nfs.readSync = (fd, b, off, len, pos) => { if (pos === 0 && ++starts === 2) { fs.renameSync(${JSON.stringify(f)}, ${JSON.stringify(`${f}.away`)}); fs.renameSync(${JSON.stringify(other)}, ${JSON.stringify(f)}); } return readSync(fd, b, off, len, pos); };`;
    const r = asWindows(['records', f], { dir, patch: swap });
    assert.equal(r.code, 0, r.err);
    assert.match(r.err, /warning: .* now names another file than the one read/);
  } finally { rm(dir); }
});

// ---- the pin library, with options.platform --------------------------------------------------------------------------------

function tree(name = 'pins') {
  const dir = tmp(), root = join(dir, 'projects'), src = join(root, 'proj', 'aaaaaaaa-1111-4111-8111-111111111111.jsonl');
  mkdirSync(dirname(src), { recursive: true });
  writeFileSync(src, LINE('one'));
  const to = join(dir, name);
  return { dir, root, src, to, copy: join(to, 'proj', basename(src)), opts: (o = {}) => ({ to, root, configDir: join(dir, 'config'), ...o }) };
}

test('pin under win32\'s rules: the copy of a read-only file is not read-only, so that the next pin can rename over it; under linux\'s it has its source\'s mode', async () => {
  for (const platform of WIN ? ['win32'] : ['win32', 'linux']) {
    const t = tree();
    try {
      chmodSync(t.src, 0o400);
      assert.deepEqual((await pinPaths([t.root], t.opts({ platform }))).failures, []);
      assert.equal(Boolean(statSync(t.copy).mode & 0o200), platform === 'win32', platform);
      chmodSync(t.src, 0o600); appendFileSync(t.src, LINE('two')); chmodSync(t.src, 0o400);
      const r = await pinPaths([t.root], t.opts({ platform }));
      assert.deepEqual([r.failures, r.coverage.files.grown], [[], 1], platform);
    } finally { chmodSync(t.src, 0o600); rm(t.dir); }
  }
});

test('pin under win32\'s rules: a copy that is read-only (one made before 0.3.2) is made writable and renamed over at once, with no retry (elsewhere than on Windows a stubbed rename, which refuses what Windows refuses)', () => {
  const t = tree();
  try {
    const stub = join(t.dir, 'stub.mjs');
    writeFileSync(stub, `
      import fs from 'node:fs';
      import { syncBuiltinESMExports } from 'node:module';
      const rename = fs.renameSync;
      if (${!WIN}) fs.renameSync = (a, b) => { let m = 0o200; try { m = fs.lstatSync(b).mode; } catch {} if (!(m & 0o200)) throw Object.assign(new Error('EPERM'), { code: 'EPERM', syscall: 'rename', errno: -1 }); return rename(a, b); };
      syncBuiltinESMExports();
      const { pinPaths } = await import(${JSON.stringify(pathToFileURL(join(dirname(CLI), 'pin.js')).href)});
      const o = ${JSON.stringify(t.opts({ platform: 'win32' }))}, first = await pinPaths([${JSON.stringify(t.root)}], o);
      fs.chmodSync(${JSON.stringify(t.copy)}, 0o400);
      fs.appendFileSync(${JSON.stringify(t.src)}, ${JSON.stringify(LINE('two'))});
      let retries = 0;
      const r = await pinPaths([${JSON.stringify(t.root)}], { ...o, onStep: (s) => { if (s === 'rename-retry') retries++; } });
      console.log(JSON.stringify([first.failures, r.failures, r.coverage.files.grown, retries]));`);
    const r = spawnSync(process.execPath, [stub], { encoding: 'utf8', timeout: 60000 });
    assert.deepEqual(JSON.parse(r.stdout || 'null'), [[], [], 1, 0], r.stderr);
    assert.equal(readFileSync(t.copy, 'utf8'), LINE('one') + LINE('two'));
  } finally { rm(t.dir); }
});

test('pin under win32\'s rules, stopped by SIGHUP (its console window closed): it ends by SIGTERM, since Windows cannot send SIGHUP; under linux\'s by SIGHUP', { skip: WIN && 'pin.test.mjs runs it there (the lock: removed on SIGINT, SIGTERM and SIGHUP)' }, () => {
  for (const [platform, ends] of [['win32', 'SIGTERM'], ['linux', 'SIGHUP']]) {
    const t = tree();
    try {
      writeFileSync(join(dirname(t.src), 'bbbbbbbb-1111-4111-8111-111111111111.jsonl'), LINE('b'));   // the signal is seen between two files
      const f = join(t.dir, 'child.mjs');
      writeFileSync(f, `const { pinPaths } = await import(${JSON.stringify(pathToFileURL(join(dirname(CLI), 'pin.js')).href)});
        let sent = false;
        await pinPaths([${JSON.stringify(t.root)}], { ...${JSON.stringify(t.opts({ platform }))}, onStep: () => { if (!sent) { sent = true; process.kill(process.pid, 'SIGHUP'); } } });
        setTimeout(() => {}, 5000);`);
      assert.equal(spawnSync(process.execPath, [f], { timeout: 20000 }).signal, ends, platform);
    } finally { rm(t.dir); }
  }
});

test('the commands in the pin library\'s notices are those of options.platform: a lock held (rm), a pin directory that cannot be listed (icacls; ls -ld), a log with another name (fsutil; find)', { skip: NO_CLOSING }, async () => {
  const t = tree("it's pins");
  const win = `"${t.to}`, posix = `'${t.to.replace("'", `'${BS}''`)}`;   // a quoted path's start
  try {
    mkdirSync(t.to, { mode: 0o700 });
    const lock = join(t.to, '.ltms-pin.lock');
    writeFileSync(lock, JSON.stringify({ pid: process.pid, host: 'another-host.invalid', started: '2026-03-01T00:00:00.000Z' }));
    for (const [platform, quotes] of WIN ? [['win32', win]] : [['win32', win], ['linux', posix]]) {
      const r = await pinPaths([t.root], t.opts({ platform, lockWaitMs: 0 }));
      assert.equal(r.k, 'busy');
      assert.ok(r.message.endsWith(`remove the lock: rm ${quotes}${lock.slice(t.to.length)}${quotes[0]}`), r.message);
    }
    rmSync(lock);
    // a lock whose path holds [ or ]: PowerShell's rm reads them as a pattern, so its own form is given beside
    const old = join(t.dir, "it's pins [old]"), oldLock = join(old, '.ltms-pin.lock');
    mkdirSync(old);
    writeFileSync(oldLock, JSON.stringify({ pid: process.pid, host: 'another-host.invalid', started: '2026-03-01T00:00:00.000Z' }));
    const held = await pinPaths([t.root], { ...t.opts({ platform: 'win32', lockWaitMs: 0 }), to: old });
    assert.ok(held.message.endsWith(`remove the lock: rm "${oldLock}" (in PowerShell: rm -LiteralPath '${oldLock.replaceAll("'", "''")}')`), held.message);
    for (const [platform, look] of WIN ? [['win32', `See who may read it: icacls ${win}"`]] : [['win32', `See who may read it: icacls ${win}"`], ['linux', `See its mode and owner: ls -ld ${posix}'`]]) {
      closeToReading(t.to, 0o300);
      let r;
      try { r = await pinPaths([t.root], t.opts({ platform })); } finally { reopen(t.to, 0o700); }
      assert.deepEqual(r.failures.map((f) => f.op), ['to'], platform);
      assert.ok(r.notices.some((n) => n.includes('could not be listed') && n.endsWith(look)), `${platform}: ${r.notices.join(' | ')}`);
    }
    await pinPaths([t.root], t.opts());
    const log = join(t.to, 'PINS.log');
    linkSync(log, join(t.dir, 'other-name.log'));
    const tail = `${log.slice(t.to.length)}`;
    for (const [platform, find] of WIN ? [['win32', `fsutil hardlink list ${win}${tail}"`]] : [['win32', `fsutil hardlink list ${win}${tail}"`], ['linux', `find / -samefile ${posix}${tail}' 2>/dev/null`]]) {
      const k = await checkPin(t.to, { platform, root: t.root });
      assert.ok(k.notices.some((n) => n.endsWith(`Find its other names: ${find}`)), `${platform}: ${k.notices.join(' | ')}`);
    }
  } finally { rm(t.dir); }
});

test('no test file names a test file that is not there', () => {
  const missing = [];
  for (const f of readdirSync(here).filter((n) => n.endsWith('.mjs'))) {
    for (const m of readFileSync(join(here, f), 'utf8').matchAll(/\btest\/([\w.-]+\.test\.mjs)\b/g)) if (!existsSync(join(here, m[1]))) missing.push(`${f}: ${m[1]}`);
  }
  assert.deepEqual(missing, []);
});
