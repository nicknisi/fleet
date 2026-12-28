// Real-tmux end-to-end harness (test:e2e). Boots a PRIVATE tmux server on its
// own socket (never touching the developer's session), points the compiled
// `dist/fleet` binary at it via $TMUX, and drives representative flows end to
// end: hook/event/scrape fusion, pane presence reconciliation
// (Present|Absent|Unknown), acknowledgement, wait, send, prompt submission,
// observability JSON, capture, watch, and git metadata.
//
// In-process control-mode transport, interaction-time validation, raw
// passthrough, permit-key resolution, and hook-correction tests run natively
// against real tmux in `src/tmux_e2e_tests.blood` (`blood test`).
//
// Run: `bun run build && bun test ./e2e/harness.e2e.ts`

import { test, expect, describe, beforeAll, afterAll, afterEach } from 'bun:test';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  existsSync,
  rmSync,
  realpathSync,
  copyFileSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type JsonObject = Record<string, unknown>;

const BIN = process.env.FLEET_TEST_BIN ?? join(import.meta.dir, '..', 'dist', 'fleet');
const hasTmux = Bun.spawnSync({ cmd: ['tmux', '-V'], stdout: 'ignore', stderr: 'ignore' }).exitCode === 0;
const hasBin = existsSync(BIN);
// The whole suite depends on real tmux + the compiled binary. Skipping loudly
// (rather than silently passing) keeps a missing prerequisite honest in CI.
const hasGit = Bun.spawnSync({ cmd: ['git', '--version'], stdout: 'ignore', stderr: 'ignore' }).exitCode === 0;
const suite = hasTmux && hasBin ? describe : describe.skip;
const gitSuite = hasTmux && hasBin && hasGit ? describe : describe.skip;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nowSec = () => Math.floor(Date.now() / 1000);

let root = '';
let sock = '';
let statusDir = '';
let configDir = '';
let tmuxEnv = '';
const savedEnv: Record<string, string | undefined> = {};

interface ProcResult {
  code: number;
  stdout: string;
  stderr: string;
}

interface SessionInfo {
  name: string;
  pane: string;
}

function tm(args: string[]): ProcResult {
  const p = Bun.spawnSync({ cmd: ['tmux', '-S', sock, ...args], stdout: 'pipe', stderr: 'pipe' });
  return { code: p.exitCode ?? -1, stdout: p.stdout.toString(), stderr: p.stderr.toString() };
}
const tmOut = (args: string[]) => tm(args).stdout.trim();

// Spawn the compiled binary against the private server, with the temp XDG home
// so it reads our agents.json. TMUX carries the socket in its first comma-field,
// which is exactly how tmux resolves the server when no -L/-S is passed.
function fleet(args: string[], env: Record<string, string> = {}): ProcResult {
  const p = Bun.spawnSync({
    cmd: [BIN, ...args],
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, TMUX: tmuxEnv, TMUX_TMPDIR: root, XDG_CONFIG_HOME: configDir, ...env },
  });
  return { code: p.exitCode ?? -1, stdout: p.stdout.toString(), stderr: p.stderr.toString() };
}

let sessionSeq = 0;
// Create an isolated session and return [sessionName, paneId]. Fixed geometry
// keeps scraped screens deterministic across machines.
function newSession(): SessionInfo {
  const name = `e2e${++sessionSeq}`;
  tm(['new-session', '-d', '-s', name, '-x', '120', '-y', '40']);
  const pane = tmOut(['list-panes', '-t', name, '-F', '#{pane_id}']).split('\n')[0]!;
  return { name, pane };
}

// Same, but with the pane's start directory set to `dir` so pane_current_path
// (and thus git metadata) resolves against a known worktree.
async function newSessionIn(dir: string): Promise<SessionInfo> {
  const name = `e2e${++sessionSeq}`;
  tm(['new-session', '-d', '-s', name, '-x', '120', '-y', '40', '-c', dir]);
  const pane = tmOut(['list-panes', '-t', name, '-F', '#{pane_id}']).split('\n')[0]!;
  // A newly forked pane can briefly report its parent's cwd before chdir.
  // Wait for the state the metadata assertions actually intend to inspect.
  const expected = realpathSync(dir);
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const actual = tmOut(['display-message', '-p', '-t', pane, '#{pane_current_path}']);
    try {
      if (realpathSync(actual) === expected) return { name, pane };
    } catch {
      /* the pane may still be starting */
    }
    await sleep(15);
  }
  throw new Error(`Pane ${pane} did not enter fixture directory ${expected}`);
}

function runGit(cwd: string, args: string[]): string {
  const p = Bun.spawnSync({
    cmd: ['git', ...args],
    cwd,
    stdout: 'pipe',
    stderr: 'ignore',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'e2e',
      GIT_AUTHOR_EMAIL: 'e2e@x',
      GIT_COMMITTER_NAME: 'e2e',
      GIT_COMMITTER_EMAIL: 'e2e@x',
    },
  });
  return p.stdout.toString().trim();
}

function statusPath(pane: string): string {
  return join(statusDir, `${pane.replace('%', '')}.status`);
}
function eventsPath(pane: string): string {
  return join(statusDir, `${pane.replace('%', '')}.events.jsonl`);
}

// Write a hook .status file keyed to a real pane id (what hooks/lib.sh writes).
function writeStatus(pane: string, session: string, fields: JsonObject = {}): void {
  const data = { state: 'idle', pane, session, tool: '', ts: nowSec(), tmux_pid: 0, ...fields };
  writeFileSync(statusPath(pane), JSON.stringify(data) + '\n');
}

// Type literal text onto a pane's shell input line WITHOUT Enter — it renders on
// screen (so capture-pane / the scraper see it) but never executes.
function paintLiteral(pane: string, text: string): void {
  tm(['send-keys', '-t', pane, '-l', '--', text]);
}
async function waitForScreen(pane: string, needle: string, timeoutMs = 3000): Promise<boolean> {
  const start = Date.now();
  for (;;) {
    if (tmOut(['capture-pane', '-p', '-t', pane]).includes(needle)) return true;
    if (Date.now() - start > timeoutMs) return false;
    await sleep(40);
  }
}

async function inputReceiver(prefix = ''): Promise<SessionInfo & { output: string }> {
  const { name, pane } = newSession();
  const output = join(root, `input-${sessionSeq}.bin`);
  const receiver = join(root, `input-receiver-${sessionSeq}.cjs`);
  writeFileSync(output, '');
  writeFileSync(
    receiver,
    "const fs = require('node:fs');\n" +
      'process.stdin.setRawMode(true);\n' +
      "process.stdin.on('data', data => fs.appendFileSync(process.argv[2], data));\n" +
      `process.stdout.write(${JSON.stringify(prefix + 'INPUT_READY')});\n`,
  );
  expect(tm(['respawn-pane', '-k', '-t', pane, process.execPath, receiver, output]).code).toBe(0);
  expect(await waitForScreen(pane, 'INPUT_READY')).toBe(true);
  return { name, pane, output };
}

async function expectInput(output: string, expected: string): Promise<void> {
  const bytes = Buffer.from(expected);
  const deadline = Date.now() + 2000;
  while (readFileSync(output).length < bytes.length && Date.now() < deadline) await sleep(20);
  expect(readFileSync(output).equals(bytes)).toBe(true);
}

// `fleet status <session>` prints "<STATE> <needs-you-count>". Return the state.
function statusOf(session: string): string {
  return fleet(['status', session]).stdout.trim().split(' ')[0]!;
}

beforeAll(() => {
  if (!hasTmux || !hasBin) return;
  root = mkdtempSync(join(tmpdir(), 'fleet-e2e-'));
  sock = join(root, 'srv.sock');
  statusDir = join(root, 'status');
  configDir = join(root, 'config');
  mkdirSync(statusDir, { recursive: true });
  mkdirSync(join(configDir, 'fleet'), { recursive: true });
  // One registered agent ("claude") whose status dir is our temp dir.
  writeFileSync(
    join(configDir, 'fleet', 'agents.json'),
    JSON.stringify({ agents: [{ name: 'claude', statusDir }] }) + '\n',
  );

  // Start the private server (a throwaway holder session keeps it alive between
  // per-test sessions being created and killed), then use its real PID in the
  // synthetic $TMUX value. A zero PID works for most tmux commands but becomes
  // unreliable after a control client attaches and detaches.
  tm(['new-session', '-d', '-s', 'holder', '-x', '80', '-y', '24']);
  tmuxEnv = `${sock},${tmOut(['display-message', '-p', '#{pid}'])},0`;

  // Point in-process module reads at the same private server + temp config, so
  // the control-mode cases and the CLI cases observe one identical world.
  for (const k of ['TMUX', 'TMUX_TMPDIR', 'XDG_CONFIG_HOME']) savedEnv[k] = process.env[k];
  process.env.TMUX = tmuxEnv;
  process.env.TMUX_TMPDIR = root;
  process.env.XDG_CONFIG_HOME = configDir;
});

afterEach(() => {
  if (!sock) return;
  const sessions = tmOut(['list-sessions', '-F', '#{session_name}']);
  for (const name of sessions.split('\n').filter((candidate) => candidate.startsWith('e2e'))) {
    tm(['kill-session', '-t', name]);
  }
  if (existsSync(statusDir)) {
    for (const file of readdirSync(statusDir)) rmSync(join(statusDir, file), { force: true });
  }
});

afterAll(() => {
  if (sock) tm(['kill-server']);
  for (const k of ['TMUX', 'TMUX_TMPDIR', 'XDG_CONFIG_HOME']) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  if (root) rmSync(root, { recursive: true, force: true });
});

suite('fusion (compiled binary, fork transport)', () => {
  test('hook state drives status: permit / working / idle', () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'permit' });
    expect(statusOf(name)).toBe('PERMIT');
    writeStatus(pane, name, { state: 'working' });
    expect(statusOf(name)).toBe('BUSY');
    writeStatus(pane, name, { state: 'idle' });
    expect(statusOf(name)).toBe('IDLE');
    tm(['kill-session', '-t', name]);
  });

  test('a Stop event fuses to DONE over an idle hook', () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'idle' });
    // Stop with no tool_use / background => turn finished => DONE.
    writeFileSync(eventsPath(pane), JSON.stringify({ event: 'Stop', ts: nowSec() }) + '\n');
    expect(statusOf(name)).toBe('DONE');
    tm(['kill-session', '-t', name]);
  });

  test('a scraped on-screen [y/n] prompt is trusted over an idle hook', async () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'idle' });
    paintLiteral(pane, 'Do you want to proceed? [y/n]');
    expect(await waitForScreen(pane, '[y/n]')).toBe(true);
    expect(statusOf(name)).toBe('PERMIT');
    tm(['kill-session', '-t', name]);
  });
});

suite('pane presence reconciliation (Present | Absent | Unknown)', () => {
  test('an Absent pane is swept while a Present pane is retained', () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'idle' }); // Present — live pane
    writeStatus('%9999', name, { state: 'idle' }); // Absent — pane never existed

    const r = fleet(['reconcile']);
    expect(r.code).toBe(0);
    expect(existsSync(statusPath(pane))).toBe(true); // Present retained
    expect(existsSync(statusPath('%9999'))).toBe(false); // Absent removed
    tm(['kill-session', '-t', name]);
  });

  test('a transient tmux failure (Unknown) never deletes state', () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'idle' });
    writeStatus('%9999', name, { state: 'idle' }); // would be Absent if tmux answered

    // Point the binary at a socket that cannot answer: list-panes fails, so
    // every tracked pane is Unknown and the sweep must delete nothing.
    const r = fleet(['reconcile'], { TMUX: `${root}/does-not-exist.sock,0,0` });
    expect(r.code).toBe(0);
    expect(existsSync(statusPath(pane))).toBe(true);
    expect(existsSync(statusPath('%9999'))).toBe(true); // NOT deleted under uncertainty
    // Cleanup the orphan so it can't leak into later cases.
    rmSync(statusPath('%9999'), { force: true });
    tm(['kill-session', '-t', name]);
  });

  test('--dry-run reports but deletes nothing', () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'idle' });
    writeStatus('%9998', name, { state: 'idle' });
    const r = fleet(['reconcile', '--dry-run']);
    expect(r.code).toBe(0);
    expect(existsSync(statusPath('%9998'))).toBe(true); // dry-run kept the orphan
  });

  test('a stale working record is rewritten atomically to idle', () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'working', ts: nowSec() - 181 });
    const r = fleet(['reconcile']);
    expect(r.code).toBe(0);
    // SAFETY: reconcile rewrote this status file above; it carries the state key.
    const updated = JSON.parse(readFileSync(statusPath(pane), 'utf-8')) as { state: string };
    expect(updated.state).toBe('idle');
  });

  test('a corrupt or incomplete record is retained for a later pass', () => {
    const path = statusPath('%9997');
    writeFileSync(path, '{"state":"working"');
    const r = fleet(['reconcile', '--verbose']);
    expect(r.code).toBe(0);
    expect(existsSync(path)).toBe(true);
    expect(r.stdout).toContain('corrupt or incomplete');
  });
});

suite('acknowledgement', () => {
  test('ack clears a DONE agent out of the attention tier', () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'done' });
    expect(statusOf(name)).toBe('DONE');
    const r = fleet(['ack', pane]);
    expect(r.code).toBe(0);
    expect(statusOf(name)).toBe('IDLE'); // acknowledged -> no longer needs you
    tm(['kill-session', '-t', name]);
  });
});

suite('wait', () => {
  test('returns 0 once the target state is reached', () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'done' });
    const r = fleet(['wait', name, '--state', 'ready', '--timeout', '5']);
    expect(r.code).toBe(0);
    tm(['kill-session', '-t', name]);
  });

  test('returns 124 on timeout when the state is never reached', () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'working' });
    const r = fleet(['wait', name, '--state', 'ready', '--timeout', '1']);
    expect(r.code).toBe(124); // timeout(1) convention
    tm(['kill-session', '-t', name]);
  });

  test('returns 2 for an unknown session selector', () => {
    const r = fleet(['wait', 'no-such-session', '--state', 'ready', '--timeout', '1']);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('No agents found');
  });
});

suite('send', () => {
  test('delivers and executes a prompt for an idle agent (exit 0)', async () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'idle' });
    const r = fleet(['send', name, "printf 'fleet-%s\\n' executed"]);
    expect(r.code).toBe(0);
    // `fleet-executed` is absent from the typed command and only appears after
    // Enter executes it, so this proves both text delivery and submission.
    expect(await waitForScreen(pane, 'fleet-executed')).toBe(true);
  });

  test('refuses a busy agent unless forced (exit 1)', () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'working' });
    const r = fleet(['send', name, 'hello']);
    expect(r.code).toBe(1);
    expect(r.stderr.toLowerCase()).toContain('busy');
    tm(['kill-session', '-t', name]);
  });

  test('a busy agent can be explicitly overridden with --force', async () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'working' });
    const r = fleet(['send', name, "printf 'forced-%s\\n' delivery", '--force']);
    expect(r.code).toBe(0);
    expect(await waitForScreen(pane, 'forced-delivery')).toBe(true);
  });

  test('returns 1 for an unknown session', () => {
    const r = fleet(['send', 'no-such-session', 'hello']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('No agents found');
  });

  test('Antigravity CLI discovery refuses --force on modal screen, accepts idle composer, and supports long-card shortcuts + narrow LIVE preview', async () => {
    const { name, pane } = newSession();
    const monitor = `${name}-monitor`;
    const agyDir = join(root, `${name}-agy`);
    const agy = join(agyDir, 'agy');
    const agent = join(root, `${name}-approval.py`);
    const output = join(root, `${name}-approval-keys`);
    const python = Bun.spawnSync([
      'python3',
      '-c',
      'import os, sys; print(os.path.realpath(sys.executable)); print(sys.prefix)',
    ]);
    expect(python.exitCode).toBe(0);
    const [pythonExe, pythonHome] = python.stdout.toString().trim().split('\n');
    mkdirSync(agyDir);
    if (process.platform === 'darwin') copyFileSync(pythonExe!, agy);
    else symlinkSync(pythonExe!, agy);
    writeFileSync(output, '');
    writeFileSync(
      agent,
      `import os, signal, sys, tty
tty.setraw(sys.stdin.fileno())
for label in ['first-approval', 'second-approval']:
    rows = ['Requesting permission for:'] + ['    ' + label + ' line ' + str(i) for i in range(16)]
    rows += ['Run this command?', '  1. Yes, run command'] + [''] * 8
    rows += ['  4. No, cancel'] + [''] * 8
    rows += ['  ↑/↓ Navigate · tab Amend · ctrl+g edit/expand command', 'esc to cancel']
    os.write(1, ('\\x1b[2J\\x1b[H' + '\\r\\n'.join(rows)).encode())
    with open(sys.argv[1], 'ab') as result: result.write(os.read(0, 1))
os.write(1, ('\\x1b[2J\\x1b[H─────\\r\\n>\\r\\n─────\\r\\n● [14:49:57] fixture task running\\r\\n─────\\r\\n? for shortcuts   accept-edits · Gemini · low · 1 task(s) · /tasks').encode())
signal.pause()
`,
    );
    try {
      const respawnArgs =
        process.platform === 'darwin'
          ? ['respawn-pane', '-k', '-t', pane, '-e', `PYTHONHOME=${pythonHome!}`, agy, agent, output]
          : ['respawn-pane', '-k', '-t', pane, agy, agent, output];
      expect(tm(respawnArgs).code).toBe(0);
      expect(await waitForScreen(pane, 'first-approval')).toBe(true);
      // Refuses --force on a non-idle Antigravity modal screen.
      const refused = fleet(['send', name, 'unsafe-modal-input', '--force']);
      expect(refused.code).toBe(1);
      expect(
        tm([
          'new-session',
          '-d',
          '-s',
          monitor,
          '-x',
          '120',
          '-y',
          '60',
          '/usr/bin/env',
          `TMUX=${tmuxEnv}`,
          `XDG_CONFIG_HOME=${configDir}`,
          'FLEET_THEME=dark',
          BIN,
        ]).code,
      ).toBe(0);
      expect(await waitForScreen(monitor, 'first-approval')).toBe(true);
      expect(tm(['send-keys', '-t', monitor, 'y']).code).toBe(0);
      await expectInput(output, '1');
      expect(await waitForScreen(monitor, 'second-approval')).toBe(true);
      expect(tm(['send-keys', '-t', monitor, 'n']).code).toBe(0);
      await expectInput(output, '14');
      expect(await waitForScreen(monitor, '? for shortcuts')).toBe(true);
      expect(tm(['send-keys', '-t', monitor, 'i']).code).toBe(0);
      expect(await waitForScreen(monitor, '● LIVE')).toBe(true);
      expect(tm(['resize-window', '-t', monitor, '-x', '46', '-y', '60']).code).toBe(0);
      const deadline = Date.now() + 3000;
      const titleRow = () => tmOut(['capture-pane', '-p', '-t', monitor]).split('\n')[2] ?? '';
      while (!titleRow().includes('● LIVE') && Date.now() < deadline) await sleep(40);
      expect(titleRow()).toContain('● LIVE');
      expect(readFileSync(output, 'utf8')).toBe('14');
    } finally {
      tm(['kill-session', '-t', monitor]);
      tm(['kill-session', '-t', name]);
    }
  }, 15000);
});

suite('prompt submission', () => {
  const longLine = 'long café '.repeat(8192);
  const cases: Array<[string, string, string]> = [
    ['plain text', 'hello from Fleet', '\x1b[200~hello from Fleet\x1b[201~\r'],
    [
      'multiline Unicode and leading flags',
      '- first café\n\n--second 🐈\n',
      '\x1b[200~- first café\x1b[201~\x1b\r\x1b\r\x1b[200~--second 🐈\x1b[201~\x1b\r\r',
    ],
    [
      'a prompt larger than a tmux command',
      longLine + '\nfinal line 🐈',
      `\x1b[200~${longLine}\x1b[201~\x1b\r\x1b[200~final line 🐈\x1b[201~\r`,
    ],
  ];

  for (const [label, text, expected] of cases) {
    test(`queues pasted lines and newline keys before Enter for ${label}`, async () => {
      const { name, pane, output } = await inputReceiver('\x1b[?2004h');
      writeStatus(pane, name, { state: 'idle' });
      const pid = Number(tmOut(['display-message', '-p', '-t', pane, '#{pane_pid}']));
      expect(pid).toBeGreaterThan(0);
      // Force text and Enter to accumulate before the target can read either.
      process.kill(pid, 'SIGSTOP');
      try {
        expect(fleet(['send', name, text]).code).toBe(0);
      } finally {
        process.kill(pid, 'SIGCONT');
      }
      await expectInput(output, expected);
    });
  }

  test('preserves existing paste buffers across consecutive sends', async () => {
    const { name, pane, output } = await inputReceiver('\x1b[?2004h');
    writeStatus(pane, name, { state: 'idle' });
    expect(tm(['set-buffer', '-b', 'user-buffer', 'saved café']).code).toBe(0);
    expect(tm(['set-buffer', 'default text']).code).toBe(0);
    const before = tmOut(['list-buffers', '-F', '#{buffer_name}']);
    const defaultBuffer = before.split('\n')[0]!;
    try {
      expect(fleet(['send', name, 'first']).code).toBe(0);
      expect(fleet(['send', name, 'second']).code).toBe(0);
      await expectInput(output, '\x1b[200~first\x1b[201~\r\x1b[200~second\x1b[201~\r');
      expect(tmOut(['list-buffers', '-F', '#{buffer_name}'])).toBe(before);
      expect(tmOut(['show-buffer'])).toBe('default text');
      expect(tmOut(['show-buffer', '-b', 'user-buffer'])).toBe('saved café');
    } finally {
      tm(['delete-buffer', '-b', 'user-buffer']);
      tm(['delete-buffer', '-b', defaultBuffer]);
    }
  });

  test('preserves newline key semantics without bracketed paste', async () => {
    const { name, pane, output } = await inputReceiver('\x1b[?2004l');
    writeStatus(pane, name, { state: 'idle' });
    expect(fleet(['send', name, 'plain café\nsecond line']).code).toBe(0);
    await expectInput(output, 'plain café\x1b\rsecond line\r');
  });
});

suite('observability JSON (compiled binary)', () => {
  test('list --json emits the versioned envelope with the live agent', () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'permit' });
    const r = fleet(['list', '--json']);
    expect(r.code).toBe(0);
    const env = JSON.parse(r.stdout);
    expect(env.schema).toBe('fleet.observe/v1');
    expect(env.outcome).toBe('ok');
    const mine = env.agents.find((a: { pane: string }) => a.pane === pane);
    expect(mine?.status).toBe('PERMIT');
    expect(mine?.session).toBe(name);
    tm(['kill-session', '-t', name]);
  });

  test('status --json <pane-selector> narrows to exactly that pane', () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'done' });
    const r = fleet(['status', '--json', pane]);
    expect(r.code).toBe(0);
    const env = JSON.parse(r.stdout);
    expect(env.selector).toBe(pane);
    expect(env.count).toBe(1);
    expect(env.agents[0].pane).toBe(pane);
    expect(env.agents[0].status).toBe('DONE');
    tm(['kill-session', '-t', name]);
  });

  test('status --json with a no-match selector → no_match, exit 2', () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'idle' });
    const r = fleet(['status', '--json', '%999999']);
    expect(r.code).toBe(2);
    expect(JSON.parse(r.stdout).outcome).toBe('no_match');
    tm(['kill-session', '-t', name]);
  });

  test('status --json distinguishes a cached snapshot from tmux unavailable', () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'done' });
    const staleEnv = `${join(root, 'unreachable.sock')},0,0`;
    const uid = process.geteuid ? process.geteuid() : 0;
    const cacheDir = join(root, `fleet-${uid}`);
    mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
    const cachePath = join(cacheDir, 'agents-unreachable.sock.json');
    const paneNum = Number(pane.slice(1));
    writeFileSync(
      cachePath,
      JSON.stringify({
        version: 1,
        writtenAt: Date.now(),
        states: [
          {
            paneId: pane,
            paneNum,
            session: name,
            window: '0',
            windowId: '@0',
            claudeName: null,
            agentName: null,
            customName: null,
            status: 'DONE',
            tool: null,
            project: null,
            branch: null,
            git: null,
            ports: [],
            ts: nowSec(),
            agentType: 'claude',
            tracking: 'hook',
          },
        ],
      }),
    );

    const r = fleet(['status', '--json', pane], { TMUX: staleEnv, TMPDIR: root });
    expect(r.code).toBe(0);
    const env = JSON.parse(r.stdout);
    expect(env.outcome).toBe('stale_data');
    expect(env.agents[0].pane).toBe(pane);
    rmSync(cachePath, { force: true });
  });
});

suite('wait multi-target (compiled binary)', () => {
  test('--any returns 0 when ONE of two selectors is already satisfied', () => {
    const a = newSession();
    const b = newSession();
    writeStatus(a.pane, a.name, { state: 'working' }); // not ready
    writeStatus(b.pane, b.name, { state: 'done' }); // ready
    const r = fleet(['wait', a.name, b.name, '--state', 'ready', '--any', '--timeout', '5']);
    expect(r.code).toBe(0);
    tm(['kill-session', '-t', a.name]);
    tm(['kill-session', '-t', b.name]);
  });

  test('default (ALL) times out when only one of two selectors is satisfied', () => {
    const a = newSession();
    const b = newSession();
    writeStatus(a.pane, a.name, { state: 'working' });
    writeStatus(b.pane, b.name, { state: 'done' });
    const r = fleet(['wait', a.name, b.name, '--state', 'ready', '--timeout', '1']);
    expect(r.code).toBe(124);
    tm(['kill-session', '-t', a.name]);
    tm(['kill-session', '-t', b.name]);
  });
});

suite('capture (compiled binary)', () => {
  test('captures a pane buffer as plain text (read-only)', async () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'idle' });
    paintLiteral(pane, 'CAPTURE-MARKER-123');
    expect(await waitForScreen(pane, 'CAPTURE-MARKER-123')).toBe(true);
    const r = fleet(['capture', '--pane', pane, '--lines', '50']);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('CAPTURE-MARKER-123');
    // Read-only: the status file is untouched.
    expect(JSON.parse(readFileSync(statusPath(pane), 'utf-8')).state).toBe('idle');
    tm(['kill-session', '-t', name]);
  });

  test('--json wraps the buffer, and a no-match selector exits 2', () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'idle' });
    paintLiteral(pane, 'JSONCAP');
    const ok = fleet(['capture', '--pane', pane, '--json']);
    expect(ok.code).toBe(0);
    expect(JSON.parse(ok.stdout).pane).toBe(pane);
    const miss = fleet(['capture', '--pane', '%999999']);
    expect(miss.code).toBe(2);
    expect(miss.stderr).toContain('No pane matched');
    tm(['kill-session', '-t', name]);
  });
});

suite('watch (compiled binary, bounded subprocess)', () => {
  test('emits a real change line after a hook-state transition', async () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'working' });

    const proc = Bun.spawn({
      cmd: [BIN, 'watch', pane],
      stdout: 'pipe',
      stderr: 'pipe',
      env: { ...process.env, TMUX: tmuxEnv, TMUX_TMPDIR: root, XDG_CONFIG_HOME: configDir },
    });
    const reader = proc.stdout.getReader();
    const decoder = new TextDecoder();
    let buffered = '';
    const nextLine = async (): Promise<string> => {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const remaining = Math.max(1, deadline - Date.now());
        const result = await Promise.race([
          reader.read().then(({ done, value }) => ({ done, value })),
          sleep(remaining).then(() => ({ done: true, value: undefined })),
        ]);
        if (result.done || result.value === undefined) break;
        buffered += decoder.decode(result.value, { stream: true });
        const newline = buffered.indexOf('\n');
        if (newline >= 0) {
          const line = buffered.slice(0, newline);
          buffered = buffered.slice(newline + 1);
          return line;
        }
      }
      throw new Error('timed out waiting for fleet watch output');
    };

    const snapshot = JSON.parse(await nextLine());
    expect(snapshot.type).toBe('snapshot');
    writeStatus(pane, name, { state: 'done', ts: nowSec() + 1 });
    const change = JSON.parse(await nextLine());
    expect(change.type).toBe('change');
    expect(change.pane).toBe(pane);
    expect(change.from).toBe('BUSY');
    expect(change.to).toBe('DONE');

    proc.kill('SIGTERM');
    await proc.exited;
    await reader.cancel().catch(() => {});
  });

  test('emits an initial snapshot then terminates cleanly on SIGTERM', async () => {
    const { name, pane } = newSession();
    writeStatus(pane, name, { state: 'permit' });

    const proc = Bun.spawn({
      cmd: [BIN, 'watch', name],
      stdout: 'pipe',
      stderr: 'pipe',
      env: { ...process.env, TMUX: tmuxEnv, TMUX_TMPDIR: root, XDG_CONFIG_HOME: configDir },
    });

    // Read the first (snapshot) line, then tear the process down.
    const reader = proc.stdout.getReader();
    const decoder = new TextDecoder();
    let buffered = '';
    let firstLine = '';
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) break;
      buffered += decoder.decode(value, { stream: true });
      const nl = buffered.indexOf('\n');
      if (nl >= 0) {
        firstLine = buffered.slice(0, nl);
        break;
      }
    }
    await reader.cancel().catch(() => {});

    proc.kill('SIGTERM');
    const code = await proc.exited;

    const snap = JSON.parse(firstLine);
    expect(snap.type).toBe('snapshot');
    expect(snap.schema).toBe('fleet.observe/v1');
    expect(snap.agents.some((a: { pane: string }) => a.pane === pane)).toBe(true);
    // Clean shutdown: exit 0 (the SIGTERM handler flips the stop flag and the
    // loop returns) or the signal's 143 — never a crash.
    expect(code === 0 || code === 143).toBe(true);

    tm(['kill-session', '-t', name]);
  });
});

gitSuite('git metadata (compiled binary)', () => {
  // A real repo with one commit and a dirty working tree, exercised through the
  // compiled binary's `list --json` so the whole git-metadata cache + parsers +
  // JSON surface run end to end.
  function makeRepo(): string {
    const repo = mkdtempSync(join(root, 'gitrepo-'));
    runGit(repo, ['init', '-q', '-b', 'main']);
    writeFileSync(join(repo, 'a.txt'), 'hello\n');
    runGit(repo, ['add', 'a.txt']);
    runGit(repo, ['commit', '-q', '-m', 'init']);
    return repo;
  }

  test('list --json reports repository identity, worktree root, branch and diffstat', async () => {
    const repo = makeRepo();
    // Dirty the tree: one staged change and one untracked file.
    writeFileSync(join(repo, 'a.txt'), 'hello world\n');
    runGit(repo, ['add', 'a.txt']);
    writeFileSync(join(repo, 'b.txt'), 'new\n');

    const { name, pane } = await newSessionIn(repo);
    writeStatus(pane, name, { state: 'idle' });

    const res = fleet(['list', '--json']);
    expect(res.code).toBe(0);
    const env = JSON.parse(res.stdout);
    const agent = env.agents.find((a: { pane: string }) => a.pane === pane);
    expect(agent).toBeTruthy();
    expect(agent.git).toBeTruthy();
    expect(agent.git.commonDir).toMatch(/\.git$/);
    expect(agent.git.repoId).toBe(agent.git.commonDir);
    expect(agent.git.branch).toBe('main');
    expect(agent.git.detached).toBe(false);
    expect(agent.git.dirty).toBe(true);
    expect(agent.git.staged).toBeGreaterThanOrEqual(1);
    expect(agent.git.untracked).toBeGreaterThanOrEqual(1);
    expect(agent.git.diffstat.files).toBeGreaterThanOrEqual(1);
    expect(agent.branch).toBe('main'); // preserved legacy field
    expect(agent.repoSiblingCount).toBe(0);

    tm(['kill-session', '-t', name]);
  });

  test('linked worktrees share a repository id (sibling grouping)', async () => {
    const repo = makeRepo();
    const wt = join(root, `wt-${Date.now()}`);
    runGit(repo, ['worktree', 'add', '-q', '-b', 'feature', wt]);

    const a = await newSessionIn(repo);
    const b = await newSessionIn(wt);
    writeStatus(a.pane, a.name, { state: 'idle' });
    writeStatus(b.pane, b.name, { state: 'idle' });

    const env = JSON.parse(fleet(['list', '--json']).stdout);
    const av = env.agents.find((x: { pane: string }) => x.pane === a.pane);
    const bv = env.agents.find((x: { pane: string }) => x.pane === b.pane);
    expect(av.git.repoId).toBe(bv.git.repoId); // same common dir
    expect(av.git.worktreeRoot).not.toBe(bv.git.worktreeRoot); // distinct worktrees
    expect(av.repoSiblingCount).toBe(1);
    expect(bv.repoSiblingCount).toBe(1);

    tm(['kill-session', '-t', a.name]);
    tm(['kill-session', '-t', b.name]);
  });

  test('a non-git pane reports null git metadata', async () => {
    const plain = mkdtempSync(join(root, 'plain-'));
    const { name, pane } = await newSessionIn(plain);
    writeStatus(pane, name, { state: 'idle' });
    const env = JSON.parse(fleet(['list', '--json']).stdout);
    const agent = env.agents.find((a: { pane: string }) => a.pane === pane);
    expect(agent.git).toBeNull();
    expect(agent.repoSiblingCount).toBe(0);
    tm(['kill-session', '-t', name]);
  });
});
