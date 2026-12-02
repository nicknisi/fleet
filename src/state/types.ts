export const AgentStatus = {
  PERMIT: 'PERMIT',
  QUESTION: 'QUESTION',
  DONE: 'DONE',
  BUSY: 'BUSY',
  IDLE: 'IDLE',
  SHELL: 'SHELL',
  DOWN: 'DOWN',
} as const;

export type AgentStatus = (typeof AgentStatus)[keyof typeof AgentStatus];

// Sentinel range names for the status-line chips that aren't agents. Not pane
// ids — the CLI router (fleet switch / fleet ack) detects them and runs a bar
// action instead of acting on a single pane.
//
// tmux caps a `range=user|X` argument at 15 bytes and silently truncates past
// that, so every sentinel here must stay short.
export const ACK_ALL_RANGE = '__ack_all__';
export const SIDEBAR_RANGE = '__sidebar__';

// Dashboard sort order, most-urgent first. The three attention states
// (PERMIT, QUESTION, DONE — see ATTENTION_STATES) lead, in urgency order: a
// blocked tool (PERMIT) and a question (QUESTION) need you now, then a finished
// agent (DONE) waiting on your next move. Non-attention states follow: BUSY
// (working, needs nothing from you), then idle, shells, and dead panes. Keeping
// every attention state above BUSY means "needs you" is always sorted, tinted,
// and surfaced ahead of quiet background work.
const PRIORITY = {
  [AgentStatus.PERMIT]: 0,
  [AgentStatus.QUESTION]: 1,
  [AgentStatus.DONE]: 2,
  [AgentStatus.BUSY]: 3,
  [AgentStatus.IDLE]: 4,
  [AgentStatus.SHELL]: 5,
  [AgentStatus.DOWN]: 6,
} satisfies Record<AgentStatus, number>;

export function statusPriority(status: AgentStatus): number {
  return PRIORITY[status];
}

export function compareStatus(a: AgentStatus, b: AgentStatus): number {
  return PRIORITY[a] - PRIORITY[b];
}

// Statuses where it's the user's turn to act: blocked on a permission prompt,
// asking a question, or finished and waiting on the next move. The single
// source of truth for "needs you" — the status line, window tints, and
// `fleet next` all consume this set.
export const ATTENTION_STATES: ReadonlySet<AgentStatus> = new Set([
  AgentStatus.PERMIT,
  AgentStatus.QUESTION,
  AgentStatus.DONE,
]);

export function needsAttention(status: AgentStatus): boolean {
  return ATTENTION_STATES.has(status);
}

// Compact age string shared by the TUI, status line, and explain trace.
// Takes a delta (not a ts) so callers under test stay deterministic.
export function formatAgeDelta(deltaSecs: number): string {
  const d = Math.max(0, deltaSecs);
  if (d < 5) return 'now';
  if (d < 60) return `${d}s`;
  if (d < 3600) return `${Math.floor(d / 60)}m`;
  if (d < 86400) return `${Math.floor(d / 3600)}h`;
  return `${Math.floor(d / 86400)}d`;
}

// `color` is a tmux color name (not a hex value): it is consumed only by the
// tmux status line via `#[fg=...]`, where named colors resolve against the
// terminal's own palette so they stay readable on light and dark themes alike.
// The in-app TUI ignores this field and colors state via getStateColor()/the C
// palette instead.
export const STATUS_DISPLAY = {
  [AgentStatus.PERMIT]: { icon: '⚠', label: 'waiting', color: 'red' },
  [AgentStatus.QUESTION]: { icon: '?', label: 'asking', color: 'red' },
  [AgentStatus.DONE]: { icon: '●', label: 'ready', color: 'green' },
  [AgentStatus.BUSY]: { icon: '⠋', label: 'working', color: 'yellow' },
  [AgentStatus.IDLE]: { icon: '○', label: 'idle', color: 'brightblack' },
  [AgentStatus.SHELL]: { icon: '■', label: 'shell', color: 'brightblack' },
  [AgentStatus.DOWN]: { icon: '○', label: 'down', color: 'brightblack' },
} satisfies Record<AgentStatus, { icon: string; label: string; color: string }>;

import type { GitMetadata } from './git-metadata.ts';

export interface AgentState {
  backgroundTaskCount?: number;
  paneId: string;
  paneNum: number;
  // Pane process identity for guarding interactions across respawn-pane.
  panePid?: number;
  session: string;
  window: string;
  windowId: string;
  // Pane position within its window (tmux pane_left/pane_top). Optional for
  // source compatibility with fixtures; live refreshes always set it.
  paneLeft?: number;
  paneTop?: number;
  claudeName: string | null;
  // The agent's own session name: the hook's status file (pi extension, codex
  // thread_name) or, for pi, the built-in `π - name - dir` pane title when the
  // hook wrote none — the title channel needs nothing loaded into pi. Distinct
  // from claudeName, which is scraped from the pane title; null when neither
  // channel provided one. Optional for source compatibility with AgentState
  // fixtures (like `tracking`); live refreshes always set it.
  agentName?: string | null;
  customName: string | null; // user rename for this pane's session, or null
  status: AgentStatus;
  tool: string | null;
  project: string | null;
  branch: string | null;
  // Read-only git metadata for this pane's cwd (repository identity, worktree
  // root, branch/detached, dirty + staged/unstaged/untracked counts,
  // ahead/behind, diffstat). null on a non-git dir or any git failure.
  // Refreshed on the slow tick only — never on the fast path. `branch` above is
  // preserved (derived from this) for source/JSON compatibility.
  // Optional for source compatibility with AgentState fixtures; live refreshes
  // always set it (null on a non-git dir).
  git?: GitMetadata | null;
  ports: number[];
  ts: number;
  agentType: string;
  // How Fleet identified the pane. Optional for source compatibility with
  // callers constructing AgentState fixtures; live refreshes always set it.
  tracking?: 'hook' | 'discovery' | 'shell';
  // Raw #{pane_title} (optional — populated by refreshStates so explain can
  // trace the same title rules the live fusion used).
  paneTitle?: string;
  // Fusion provenance for this pane's status, attached by refreshStates for
  // hooked and discovered agents. Discovered decisions use the visual scrape
  // candidate and explicit discovery reasons rather than pretending a hook or
  // JSONL event existed. Undefined only for shell panes.
  decision?: StateDecision;
}

export function extractClaudeName(paneTitle: string): string | null {
  const trimmed = paneTitle.trim();
  if (!trimmed.startsWith('✳')) return null;
  const name = trimmed.slice(1).trim();
  return name.length > 0 ? name : null;
}

// pi exposes its session name in the terminal title with zero pi-side wiring
// (pi core's updateTerminalTitle re-applies it on every rename; tmux captures
// it as #{pane_title}). Shapes seen in the wild: stock `π - <name> - <dir>`
// (unnamed: `π - <dir>`), and the common session-name package's `π — <dir>`
// unnamed with a configurable named titleFormat (`{summary}`, `{summary} —
// {dir}`, …). Only call this for panes already identified as pi — the named
// fallback is deliberately trusting, treating whatever remains as the name;
// an unidentified pane's title could be anything. The dir suffix is anchored
// on the pane's cwd basename so a name containing ' - ' survives.
export function extractPiTitleName(paneTitle: string, cwd: string): string | null {
  // A leading braille frame is a working spinner some setups prepend — never
  // part of the name.
  const t = paneTitle.trim().replace(/^[\u2800-\u28FF] /, '');
  if (!t) return null;
  const dir = cwd.split('/').filter(Boolean).pop() ?? '';

  // Unnamed shapes: app mark + dir, both dash styles. Not a name.
  if (t === 'π' || t === `π - ${dir}` || t === `π — ${dir}`) return null;

  let rest = t;
  if (rest.startsWith('π - ')) rest = rest.slice(4);
  else if (rest.startsWith('π — ')) rest = rest.slice(4);

  // Stock appends ` - <dir>`; the package's default format appends ` — <dir>`.
  if (dir) {
    for (const suffix of [` - ${dir}`, ` — ${dir}`]) {
      if (rest !== dir && rest.endsWith(suffix)) {
        rest = rest.slice(0, rest.length - suffix.length);
        break;
      }
    }
  }
  const name = rest.trim();
  return name.length > 0 ? name : null;
}

// The pane title fleet advertises via OSC 2 (tui/dashboard.ts paneTitle).
// Title-aware window renamers copy the focused pane's title into the window
// name, so a window ends up named after fleet itself whenever the fleet pane
// holds focus — that name describes fleet, not the agents sharing the window.
export const FLEET_PANE_TITLE = 'fleet';

// tmux target-style label (`session:window`). The window is dropped when it adds
// no information — empty, or auto-named after the session itself.
export function sessionLabel(state: AgentState): string {
  const label = windowLabel(state);
  return label === state.session ? state.session : `${state.session}:${label}`;
}

// Bracketed variant for modal headers (preview, kill confirm): the window
// label with the session in brackets when they differ.
export function whereLabel(state: AgentState): string {
  const label = windowLabel(state);
  return label === state.session ? state.session : `${label} [${state.session}]`;
}

// Window-first label: the window name is what distinguishes agents; the
// session is the fallback when the window adds no information. A window named
// after fleet's advertised pane title or sidebar icon was named by a
// title-aware renamer reading the fleet pane, not this agent — the agent's
// project directory is the honest label there (and when the agent really is
// working in a repo named fleet, the basename shows "fleet" anyway).
const FLEET_WINDOW_RENAME_PATTERN = /^☰\s*/;

export function windowLabel(state: AgentState): string {
  if (state.window.length === 0 || state.window === state.session) return state.session;
  if (state.window === FLEET_PANE_TITLE || FLEET_WINDOW_RENAME_PATTERN.test(state.window)) {
    const project = state.project?.split('/').pop();
    return project && project.length > 0 ? project : state.session;
  }
  return state.window;
}

// The agent's own name for its session: agent-published first (codex
// thread_name via hook; pi session name via hook or its built-in pane title),
// then Claude's pane-title auto-name. null when the agent has published none —
// callers fall back to the window/session label.
export function agentSessionName(state: AgentState): string | null {
  return state.agentName ?? state.claudeName ?? null;
}

// Precedence for a row's primary label: user rename > agent session name
// (hook) > Claude auto-name (pane title) > session.
export function displayName(state: AgentState): string {
  return state.customName ?? agentSessionName(state) ?? sessionLabel(state);
}

// Session-level display string (rename wins over the raw session name). Used by
// the dashboard's session column/header; window sub-labels are unaffected.
export function sessionDisplay(state: AgentState): string {
  return state.customName ?? state.session;
}

export interface HookStatus {
  state: string;
  pane: string;
  session: string;
  tool: string;
  // Agent-provided session name (codex thread_name, pi session name); null
  // when the writer had none. Added after the shape froze, so older status
  // files parse to null — never absent on a parsed record.
  name: string | null;
  ts: number;
  tmux_pid: number;
}

// HookStatus stays the pure on-disk wire shape (unchanged). ResolvedHookStatus is
// the in-memory record after we know which agent dir produced it: the owning
// agent name and its source dir ride WITH the data, so the read path never has to
// re-derive who authored a status. index.ts sets AgentState.agentType from
// `agent`, and reads the matching .events.jsonl from `statusDir`.
export interface ResolvedHookStatus extends HookStatus {
  agent: string; // registry name of the owning AgentDir -> AgentState.agentType
  statusDir: string; // the dir this file came from -> read the matching .events.jsonl
}

export interface EventEntry {
  event: string;
  ts: number;
  tool?: string;
  stop_reason?: string;
  background_tasks?: boolean;
  notification_type?: string;
}

// Scraper return — was: AgentStatus | null. `ruleId` names the match branch that
// fired (namespaced state.marker, e.g. 'permit.yn', 'idle.prompt') so the fusion
// trace can show *why* the scraper read what it did. null/null == no match.
export interface DetectResult {
  status: AgentStatus | null;
  ruleId: string | null;
}

// Fusion trace — one per pane per refresh, discarded by the hot loop. Records
// which layer authored the final state and why, for `fleet explain`.
export interface StateDecision {
  final: AgentStatus;
  candidates: { hook: AgentStatus | null; event: AgentStatus | null; scrape: AgentStatus | null };
  hookTs: number;
  eventTs: number | null;
  now: number;
  winner: 'hook' | 'event' | 'scrape' | 'default';
  reason: string; // human-readable why
  workingTimeoutFired: boolean;
  scrapeRuleId: string | null;
}
