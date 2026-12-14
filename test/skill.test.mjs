// Tests for ltms skill (0.2.0) and the SKILL.md it prints (skills/ltms/SKILL.md), against the built dist/cli.js (build
// first). The skill is checked against the commands it teaches: every command in its sh blocks is run on the fixtures
// as an agent would run it, every field it names is a field of that command's help, and the version it pins is the
// package's. The install line is run with a stub npx, in sh, so that its quoting, its directories and its temporary
// file are what is tested, not the network.
//
// LTMS_CLI=<path to a cli.js> runs the same tests against another build, LTMS_SKILL=<path to a SKILL.md> on its skill.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { forPowerShell, homeEnv, NO_POWERSHELL, NO_SH, POWERSHELLS, powershell, quotedWord, sh, WIN } from './platform.mjs';
// ltms runs below with the cache off (LTMS_CACHE unset), and any sieve in a directory of this file's own, removed at exit
{ const { mkdtempSync: m, rmSync: r } = await import('node:fs'); const { tmpdir: d } = await import('node:os'); const c = m((await import('node:path')).join(d(), 'ltms-test-cache-')); process.env.XDG_CACHE_HOME = c; delete process.env.LTMS_CACHE; process.on('exit', () => r(c, { recursive: true, force: true })); }

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const CLI = process.env.LTMS_CLI || join(root, 'dist', 'cli.js');
const FIX = join(here, 'fixtures');
const SKILL = process.env.LTMS_SKILL || join(root, 'skills', 'ltms', 'SKILL.md');   // LTMS_SKILL: another build's SKILL.md
const VERSION = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const MINOR = VERSION.split('.').slice(0, 2).join('.');

function ltms(args, opts = {}) {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', timeout: 30000, ...opts });
  if (r.error) throw r.error;
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const tmp = () => mkdtempSync(join(tmpdir(), 'ltms-skill-'));
const rm = (d) => rmSync(d, { recursive: true, force: true });
const text = () => readFileSync(SKILL, 'utf8');
/** The frontmatter's key: value lines, and the body. */
function frontmatter(t) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(t);
  assert.ok(m, 'SKILL.md opens with a frontmatter between --- lines');
  const keys = {};
  for (const l of m[1].split('\n')) { const k = /^([a-z-]+): (.*)$/.exec(l); assert.ok(k, `a frontmatter line that is not key: value: ${l}`); keys[k[1]] = k[2]; }
  return { keys, body: t.slice(m[0].length) };
}
/** The skill's sh blocks, each a list of lines. */
const shBlocks = (t) => [...t.matchAll(/```sh\n([\s\S]*?)```/g)].map((m) => m[1].split('\n').filter((l) => l.trim()));
/** The part of the body under a ## heading that starts with `head`. */
const sectionOf = (t, head) => { const s = t.indexOf(`\n## ${head}`); assert.ok(s >= 0, head); const e = t.indexOf('\n## ', s + 1); return t.slice(s, e < 0 ? undefined : e); };

/** The line that installs the skill in `dir` from PowerShell, which ltms skill gives beside sh's on Windows. */
const psLine = (dir) => `$s = $null; $s = npx.cmd -y long-term-memory-structure@${MINOR} skill; if ($s -and $LASTEXITCODE -eq 0) { New-Item -ItemType Directory -Force ${forPowerShell(dir)} > $null; [IO.File]::WriteAllText(${forPowerShell(join(dir, 'SKILL.md'))}, ($s -join "\`n") + "\`n") }`;

test('ltms skill prints skills/ltms/SKILL.md byte for byte (exit 0), and on stderr the line that installs it, with npx -y and the minor version', () => {
  const r = ltms(['skill']);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, text());
  const inReadme = `mkdir -p ~/.claude/skills/ltms && npx -y long-term-memory-structure@${MINOR} skill > ~/.claude/skills/ltms/SKILL.md.tmp && mv ~/.claude/skills/ltms/SKILL.md.tmp ~/.claude/skills/ltms/SKILL.md`;
  const env = { ...process.env }; delete env.CLAUDE_CONFIG_DIR;
  // on Windows sh is Git Bash's, whose ~ can be another directory than Node's home, so each path is written out; and
  // PowerShell has a line of its own
  const dir = join(homedir(), '.claude', 'skills', 'ltms'), file = (name) => quotedWord(join(dir, name));
  const want = WIN ? `mkdir -p ${quotedWord(dir)} && npx -y long-term-memory-structure@${MINOR} skill > ${file('SKILL.md.tmp')} && mv ${file('SKILL.md.tmp')} ${file('SKILL.md')}` : inReadme;
  const inPowerShell = psLine(dir);
  assert.equal(ltms(['skill'], { env }).err, WIN ? `ltms skill: to install it for Claude Code, in Git Bash: ${want}\nltms skill: or in PowerShell: ${inPowerShell}\n` : `ltms skill: to install it for Claude Code: ${want}\n`);
  // the README gives the same line (one rule, two copies that must not disagree)
  assert.ok(readFileSync(join(root, 'README.md'), 'utf8').includes(`\n${inReadme}\n`), 'the README\'s install line is not the one ltms skill prints');
  for (const h of ['--help', '-h']) { const x = ltms(['skill', h], { env }); assert.equal(x.code, 0); assert.ok(x.out.includes(want) && (!WIN || x.out.includes(inPowerShell)), h); }
  assert.equal(ltms(['skill', '-v']).out, `${VERSION}\n`);
  for (const a of ['--frob', 'extra']) { const x = ltms(['skill', a]); assert.deepEqual([x.code, x.out], [2, ''], a); assert.match(x.err, /^ltms skill: .*skill takes no arguments/); }
});

test('the install line runs as printed in sh, under the default directory and under a CLAUDE_CONFIG_DIR with a space, a quote or a leading dash: SKILL.md written whole, no temporary file left; a failed npx leaves the old copy', { skip: NO_SH }, () => {
  const dir = tmp();
  try {
    const bin = join(dir, 'bin'); mkdirSync(bin);
    // a stub npx: prints the skill as the package would, or fails when STUB_FAIL is set
    writeFileSync(join(bin, 'npx'), `#!/bin/sh\n[ -n "$STUB_FAIL" ] && { echo partial; exit 1; }\n[ "$1" = -y ] && [ "$2" = "long-term-memory-structure@${MINOR}" ] && [ "$3" = skill ] || { echo "stub npx: unexpected $*" >&2; exit 3; }\nexec "${process.execPath}" "${CLI}" skill 2>/dev/null\n`);
    chmodSync(join(bin, 'npx'), 0o755);
    const home = join(dir, 'home'); mkdirSync(home);
    for (const config of [null, join(dir, 'it\'s a dir'), '-cfg']) {
      const env = { ...process.env, ...homeEnv(home), PATH: `${bin}${delimiter}${process.env.PATH}` };
      if (config === null) delete env.CLAUDE_CONFIG_DIR; else env.CLAUDE_CONFIG_DIR = config;
      const line = /: (mkdir .*)$/m.exec(ltms(['skill'], { env, cwd: dir }).err)[1];
      const r = sh(line, { env, cwd: dir });
      assert.equal(r.status, 0, `${config}: ${line}: ${r.stderr}`);
      const target = config === null ? join(home, '.claude', 'skills', 'ltms') : join(isAbsolute(config) ? config : join(dir, config), 'skills', 'ltms');
      assert.equal(readFileSync(join(target, 'SKILL.md'), 'utf8'), text(), String(config));
      assert.deepEqual(readdirSync(target), ['SKILL.md'], String(config));
      // npx fails: the && stops before mv, and the copy installed before is whole
      const f = sh(line, { env: { ...env, STUB_FAIL: '1' }, cwd: dir });
      assert.notEqual(f.status, 0);
      assert.equal(readFileSync(join(target, 'SKILL.md'), 'utf8'), text(), `${config}: the old copy after a failed npx`);
    }
  } finally { rm(dir); }
});

test('on Windows: the line for PowerShell runs as printed in each PowerShell there is, under the default directory and under a CLAUDE_CONFIG_DIR with a space, a quote or a leading dash: SKILL.md written whole, its bytes the package\'s; a failed npx leaves the old copy', { skip: !WIN ? 'the line is given on Windows alone' : NO_POWERSHELL }, () => {
  const dir = tmp();
  try {
    const bin = join(dir, 'bin'); mkdirSync(bin);
    writeFileSync(join(bin, 'npx.cmd'), `@if defined STUB_FAIL (echo partial& exit /b 1)\r\n@if not "%*"=="-y long-term-memory-structure@${MINOR} skill" (echo stub npx: unexpected %*>&2& exit /b 3)\r\n@"${process.execPath}" "${CLI}" skill 2>nul\r\n`);
    const home = join(dir, 'home'); mkdirSync(home);
    for (const shell of POWERSHELLS) for (const config of [null, join(dir, 'it\'s a dir'), '-cfg']) {
      const env = { ...process.env, ...homeEnv(home), PATH: `${bin}${delimiter}${process.env.PATH}` };
      if (config === null) delete env.CLAUDE_CONFIG_DIR; else env.CLAUDE_CONFIG_DIR = config;
      const target = config === null ? join(home, '.claude', 'skills', 'ltms') : join(isAbsolute(config) ? config : join(dir, config), 'skills', 'ltms');
      rm(target);
      const line = /or in PowerShell: (.*)$/m.exec(ltms(['skill'], { env, cwd: dir }).err)[1];
      assert.equal(line, psLine(target));
      const r = powershell(line, { shell, env, cwd: dir });
      assert.equal(r.status, 0, `${shell}, ${config}: ${line}: ${r.stderr}`);
      assert.equal(readFileSync(join(target, 'SKILL.md'), 'utf8'), text(), `${shell}, ${config}`);
      powershell(line, { shell, env: { ...env, STUB_FAIL: '1' }, cwd: dir });
      assert.equal(readFileSync(join(target, 'SKILL.md'), 'utf8'), text(), `${shell}, ${config}: the old copy after a failed npx`);
    }
  } finally { rm(dir); }
});

test('SKILL.md: its frontmatter (name the folder\'s, a description within the Agent Skills limit, with no angle bracket, naming the package; allowed-tools the four commands that only read, in both spellings, never pin), and every version it pins is the package\'s minor', () => {
  const t = text(), { keys } = frontmatter(t);
  assert.deepEqual(Object.keys(keys), ['name', 'description', 'allowed-tools']);
  assert.equal(keys.name, 'ltms');
  assert.equal(keys.name, dirname(SKILL).split(/[\\/]/).pop());
  assert.ok(keys.description.length >= 1 && keys.description.length <= 1024, `${keys.description.length} characters`);
  assert.ok(!/[<>]/.test(keys.description), 'an angle bracket shows as &lt; or &gt; in Claude Code\'s skill listing');
  assert.ok(!/^["']/.test(keys.description) && !/: /.test(keys.description), 'a description YAML would read as other than one plain string');
  assert.match(keys.description, /long-term-memory-structure/);
  const tools = keys['allowed-tools'].split(/\s+(?=Bash\()/);
  const want = [];
  for (const run of [`npx -y long-term-memory-structure@${MINOR}`, 'ltms']) for (const c of ['index', 'skeleton', 'search', 'stats']) want.push(`Bash(${run} ${c} *)`);
  assert.deepEqual(tools.sort(), want.sort());
  const pins = [...t.matchAll(/long-term-memory-structure@([0-9.]+)/g)].map((m) => m[1]);
  assert.ok(pins.length >= 6, `${pins.length} pinned commands`);
  assert.deepEqual([...new Set(pins)], [MINOR], 'a version pinned that is not the package\'s minor');
  assert.ok(!/npx (?:-y )?ltms\b/.test(t.replace(/Never `npx ltms`/, '')), 'the skill tells an agent to run npx ltms');
});

/** A project folder for the skill's commands: two fixtures under session-like names, and the address the skill reads. */
function project() {
  const dir = tmp(), p = join(dir, 'projects', '-home-me-app');
  mkdirSync(p, { recursive: true });
  copyFileSync(join(FIX, 'compacted.jsonl'), join(p, '15b86237-de8b-48fc-ab76-d3bc7812047b.jsonl'));
  copyFileSync(join(FIX, 'demo.jsonl'), join(p, '22222222-2222-4222-8222-222222222222.jsonl'));
  return { dir, p, path: join(p, '15b86237-de8b-48fc-ab76-d3bc7812047b.jsonl') };
}

test('SKILL.md: every command in its sh blocks runs as written, on a project folder (exit 0, the output it describes)', () => {
  const { dir, p, path } = project();
  try {
    const blocks = shBlocks(text());
    assert.deepEqual(blocks.map((b) => b.length), [1, 1, 1, 1], 'one command in each of the four blocks');
    const run = (line) => {
      const cmd = line.replaceAll(`npx -y long-term-memory-structure@${MINOR}`, `"${process.execPath}" "${CLI}"`)
        .replaceAll('~/.claude/projects/<project>', `'${p}'`).replaceAll('<path> 186', `'${path}' 10`).replaceAll('<path>', `'${path}'`);
      assert.ok(!/[<>]/.test(cmd.replace(/=>/g, '')), `a placeholder left in: ${cmd.slice(0, 120)}`);
      const r = spawnSync('sh', ['-c', cmd], { encoding: 'utf8', cwd: dir });
      assert.equal(r.status, 0, `${line.slice(0, 100)}: ${r.stderr}`);
      return r.stdout;
    };
    const [index, skeleton, search, read] = blocks.map((b) => run(b[0]));
    assert.match(index.split('\n')[0], /^\{"k":"coverage","files":/);
    assert.equal(index.split('\n').filter((l) => l.startsWith('{"k":"session"')).length, 2);
    assert.match(skeleton, /^\{"k":"turn","a":"15b86237:L1"/);
    assert.match(search.split('\n')[0], /^\{"k":"coverage","query":\["migration","rollback"\]/);
    // the reader, on the compaction summary (line 10 of the copy): its type, the length of its text, and the text
    const summary = JSON.parse(readFileSync(path, 'utf8').split('\n')[9]).message.content;
    assert.equal(read, `[user, ${summary.length} characters, from 0]\n${summary.slice(0, 4000)}\n`);
  } finally { rm(dir); }
});

test('SKILL.md: pinned copies stand where it says, under the pin directory by the project\'s own name, and index, skeleton and search read them there as they read the originals (S423)', () => {
  const text = readFileSync(SKILL, 'utf8');
  assert.match(text, /`index <pin directory>\/<project>`/);
  const d = mkdtempSync(join(tmpdir(), 'ltms-skill-pin-'));
  try {
    const sid = '11111111-1111-4111-8111-111111111111', name = '-home-me-my-app';
    const project = join(d, 'config', 'projects', name), pins = join(d, 'pins');
    mkdirSync(project, { recursive: true });
    writeFileSync(join(project, `${sid}.jsonl`), readFileSync(join(here, 'fixtures', 'demo.jsonl')));
    const env = { ...process.env, CLAUDE_CONFIG_DIR: join(d, 'config') };
    const run = (...args) => { const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
    run('pin', join(d, 'config', 'projects'), '--to', pins);
    /** A command's lines, without where they were read and how long it took. */
    const read = (dir, ...args) => run(...args, dir).split('\n').filter(Boolean).map((l) => { const o = JSON.parse(l); delete o.path; delete o.ms; return o; });
    for (const args of [['index'], ['search', 'the']]) {
      const kept = read(join(pins, name), ...args);
      assert.deepEqual(kept, read(project, ...args), args[0]);
      assert.ok(kept.length > 1, `${args[0]}: nothing to compare`);
    }
    assert.equal(run('skeleton', join(pins, name, `${sid}.jsonl`)), run('skeleton', join(project, `${sid}.jsonl`)));
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('SKILL.md\'s reader: for each kind of record, the type, the length of its text and a window of it, the text read here without the reader\'s code; the next window from where the last ended', () => {
  const { dir, path } = project();
  try {
    const reader = shBlocks(text())[3][0].replace(/ <path> 186 0 4000$/, '');
    assert.match(reader, /^node -e '[^']+'$/);
    const records = readFileSync(path, 'utf8').split('\n').filter((l) => l).map((l) => JSON.parse(l));
    const textOf = (r) => {
      const c = r.message?.content;
      if (c === undefined) return JSON.stringify(r);
      if (typeof c === 'string') return c;
      return c.map((b) => (typeof b === 'string' ? b : b.type === 'text' ? b.text : b.type === 'thinking' ? b.thinking : b.type === 'tool_use' ? JSON.stringify(b.input)
        : b.type === 'tool_result' ? (typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.map((x) => x.text ?? '').join('\n') : JSON.stringify(b.content ?? '')) : '')).join('\n');
    };
    const kinds = new Set();
    records.forEach((r, i) => {
      const t = textOf(r);
      const out = spawnSync('sh', ['-c', `${reader} '${path}' ${i + 1} 0 50`], { encoding: 'utf8' }).stdout;
      assert.equal(out, `[${r.type}, ${t.length} characters, from 0]\n${t.slice(0, 50)}\n`, `line ${i + 1}`);
      kinds.add(r.type + (r.subtype ? `:${r.subtype}` : '') + (Array.isArray(r.message?.content) ? `:${r.message.content[0]?.type}` : ''));
    });
    assert.ok(['user', 'assistant:tool_use', 'user:tool_result', 'system:compact_boundary'].every((k) => kinds.has(k)), [...kinds].join(' '));
    // a tool result whose content is an object (not a string, not an array): its JSON, not a TypeError (V-A13)
    const odd = join(dir, 'odd.jsonl');
    writeFileSync(odd, JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: { a: 1 } }] } }) + '\n');
    assert.equal(spawnSync('sh', ['-c', `${reader} '${odd}' 1 0 50`], { encoding: 'utf8' }).stdout, '[user, 7 characters, from 0]\n{"a":1}\n');
    const long = records.findIndex((r) => textOf(r).length > 30);
    const t = textOf(records[long]);
    const two = spawnSync('sh', ['-c', `${reader} '${path}' ${long + 1} 20 10`], { encoding: 'utf8' }).stdout;
    assert.equal(two, `[${records[long].type}, ${t.length} characters, from 20]\n${t.slice(20, 30)}\n`);
  } finally { rm(dir); }
});

test('SKILL.md\'s reader holds no double quote, which Windows PowerShell 5.1 takes out of an argument: run there as it stands, it prints what sh prints', (t) => {
  const line = shBlocks(text())[3][0], program = /^node -e '([^']+)' <path> 186 0 4000$/.exec(line)?.[1];
  assert.ok(program && !program.includes('"'), line);
  if (!POWERSHELLS.length) { t.diagnostic('no PowerShell here'); return; }
  const { dir, path } = project();
  try {
    const want = spawnSync(process.execPath, ['-e', program, path, '10', '0', '4000'], { encoding: 'utf8' }).stdout;
    assert.match(want, /^\[user, \d+ characters, from 0\]\n[\x20-\x7e\n]+$/);   // ASCII: no code page of PowerShell's changes it
    // PowerShell 7 can be told to pass arguments as 5.1 does, and 5.1 knows no other way
    for (const shell of POWERSHELLS) for (const mode of ['Legacy', 'Standard']) {
      const r = powershell(`$PSNativeCommandArgumentPassing = '${mode}'\n${line.replace('<path> 186', `${forPowerShell(path)} 10`)}`, { shell });
      assert.deepEqual([r.status, r.stdout.replaceAll('\r\n', '\n')], [0, want], `${shell}, ${mode}: ${r.stderr}`);
    }
  } finally { rm(dir); }
});

// The companion, ltms-semantic, is a package of its own, which the package's tests do not have. What the skill says of it is
// held here as far as ltms can show it: what ltms search does that the skill sends the agent back to it for, and the
// library's addresses, which the companion prints. LTMS_SEMANTIC=<its bin/ltms-semantic.mjs> holds its own usage too.
test('SKILL.md on the companion that finds by meaning: at the end of the section on search, and not pre-approved; ltms search, as it says, finds an error message, a command, and a turn written since the last run; the two programs make an address by one library', async () => {
  const body = text(), section = sectionOf(body, '3. Search'), paragraph = section.trimEnd().split('\n\n').pop().replace(/\s+/g, ' ');
  assert.ok(paragraph.startsWith('When you do not know the words, and `ltms-semantic` is installed (`command -v ltms-semantic`): `ltms-semantic search \'<the question, in plain words>\' ~/.claude/projects/<project> --max 5` ranks the turns by meaning'), paragraph);
  for (const said of ['It always brings its nearest turns, near or not, so read the line before you rely on it.', 'It has read only prompts and replies, and only up to the last `ltms-semantic index`', "look for an error message, a command or today's work with `ltms search`."]) assert.ok(paragraph.includes(said), said);
  assert.ok(!frontmatter(body).keys['allowed-tools'].includes('semantic'), 'the companion is pre-approved');
  const { dir, p, path } = project();
  try {
    // an address of the companion's is made of these of the library's: the prefix, the turn's number, the line of its record
    const { addressPrefix, parseTranscript, repairedLivePath, turnsOf } = await import(pathToFileURL(join(dirname(CLI), 'index.js')).href);
    const t = parseTranscript(readFileSync(path, 'utf8')), pre = addressPrefix(basename(path));
    assert.deepEqual(turnsOf(t, repairedLivePath(t).path).map((turn, i) => [`${pre}:T${String(i + 1).padStart(3, '0')}`, `${pre}:L${t.positions[turn.prompt.index].line}`]),
      ltms(['skeleton', path]).out.split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.k === 'turn').map((l) => [l.ta, l.a]));
    const found = (query) => { const r = ltms(['search', query, p]); assert.equal(r.code, 0, r.err); return r.out.split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.k === 'hit').flatMap((l) => l.at); };
    // a word of an error message stands in a tool's result, one of a command in a call: neither is a prompt or a reply
    const demo = readFileSync(join(p, '22222222-2222-4222-8222-222222222222.jsonl'), 'utf8');
    assert.ok(demo.includes('expected 4, received 5') && demo.includes('npm test -- '), 'the fixture holds the error and the command');
    assert.deepEqual([...new Set(found('"expected 4, received 5"').map((e) => e.kind))], ['result']);
    assert.ok(found('npm').some((e) => e.kind === 'call'));
    // a turn written after a search has run is found by the next: nothing has to be indexed first
    assert.deepEqual(found('zqvgarden'), []);
    const uuid = 'c0000000-0000-4000-8000-000000000001', prompt = 'what did we say today of the zqvgarden';
    writeFileSync(path, readFileSync(path, 'utf8') + [{ type: 'user', uuid, parentUuid: null, sessionId: 's', timestamp: '2026-08-02T00:00:00.000Z', promptSource: 'typed', message: { role: 'user', content: prompt } }, { type: 'last-prompt', leafUuid: uuid, sessionId: 's' }].map((r) => JSON.stringify(r) + '\n').join(''));
    const line = readFileSync(path, 'utf8').split('\n').findIndex((l) => l.includes(uuid)) + 1;
    assert.deepEqual(found('zqvgarden').map((e) => [e.a, e.kind]), [[`15b86237:L${line}`, 'input']]);
  } finally { rm(dir); }
  if (!process.env.LTMS_SEMANTIC) return;
  const usage = spawnSync(process.execPath, [process.env.LTMS_SEMANTIC, '--help'], { encoding: 'utf8' });
  assert.equal(usage.status, 0, usage.stderr);
  assert.match(usage.stdout, /^ {2}ltms-semantic search <query> \[<path>\.\.\.\] .*\[--max N\]$/m);
  assert.match(usage.stdout.replace(/\s+/g, ' '), /a hit's ta, <prefix>:T<nnn>, is the turn ltms skeleton and ltms search give/);
});

test('SKILL.md: every field it names in its sections on index, skeleton and search is a field of that command\'s help', () => {
  const t = text();
  const spans = (s) => [...s.matchAll(/`([A-Za-z]+)`/g)].map((m) => m[1]);
  for (const [head, help] of [['1. List the sessions', ltms(['index', '--help']).out], ['2. One session', ltms(['--help']).out], ['3. Search', ltms(['search', '--help']).out]]) {
    const named = spans(sectionOf(t, head)).filter((w) => !['ltms', 'index', 'skeleton', 'search', 'next'].includes(w) || help.includes(`  ${w} `));
    assert.ok(named.length >= 4, head);
    for (const w of named) assert.match(help, new RegExp(`(^|[\\s,(])${w}([\\s,)]|$)`, 'm'), `${head}: '${w}' is not in the command's help`);
  }
});

test('(S375, S8 and U16 of the shapes closure read) every pin to this package in the README and in the skill names the minor version package.json holds, so a release cannot ship a line that runs an older one', () => {
  const pins = [];
  for (const f of ['README.md', join('skills', 'ltms', 'SKILL.md')]) {
    const text = readFileSync(join(root, f), 'utf8');
    for (const m of text.matchAll(/long-term-memory-structure@([0-9][0-9A-Za-z.\-]*)/g)) pins.push([f, text.slice(0, m.index).split('\n').length, m[1]]);
  }
  assert.ok(pins.length >= 10, `only ${pins.length} pins found`);
  const wrong = pins.filter(([, , v]) => v !== MINOR);
  assert.deepEqual(wrong, [], `pins that do not name ${MINOR}`);
  // the skill's own words for the version ltms --version prints
  assert.match(readFileSync(join(root, 'skills', 'ltms', 'SKILL.md'), 'utf8'), new RegExp(`prints ${MINOR.replace('.', '\\.')}\\.x`), 'the skill says which version ltms --version prints');
});
