// State-refresh orchestration: the three-layer state engine (hook signals,
// JSONL events, pane scraping) fused into AgentState[], plus the slow/fast
// cache lifecycle, the control-mode TUI seam, and the write-path helpers
// (scrape verification + acknowledgement). Extracted verbatim from index.ts —
// pure code movement, no behavior change: index.ts (TUI loop) and
// src/cli/router.ts (CLI dispatch) both drive these functions.

import { readFileSync, appendFileSync, existsSync } from 'node:fs';
import { fuseState, hookStateForStatus } from './engine.ts';
import {
  readAllStatusDirs,
  resolvePaneHooks,
  hookBelongsToPane,
  parseStatusFile,
  statusFilePath,
  eventsFilePath,
  writeFileAtomic,
} from './hooks.ts';
import { readLastEvents, deriveStatusFromEvents } from './events.ts';
import { acknowledgePlan } from './acknowledge.ts';
import { isJsonObject, type JsonObject, type JsonValue } from '../json.ts';
import {
  antigravityBackgroundTaskCount,
  detectFromPaneContent,
  detectFromTitle,
  refineTitleWithScreen,
  scrapePane,
  capturePaneLines,
  capturePaneLinesAsync,
  capturePaneLinesVia,
} from './scraper.ts';
import { loadDetectionManifest } from './detection.ts';
import { loadRenames } from './rename.ts';
import {
  AgentStatus,
  extractClaudeName,
  extractPiTitleName,
  type AgentState,
  type ResolvedHookStatus,
  type StateDecision,
} from './types.ts';
import type { AgentDir } from '../agents/config.ts';
import {
  parsePsTable,
  pruneDoneTracking,
  readPsTable,
  readPsTableAsync,
  resolveDiscoveredStatus,
  scanDiscovered,
  type DiscoveredAgent,
  type DoneTracking,
} from '../agents/discovery.ts';
import {
  listPanesResult,
  listPanesResultAsync,
  processCaptureOutput,
  type ListPanesResult,
  type PaneInfo,
} from '../tmux/sessions.ts';
import { readGitMetadata, readGitMetadataAsync, branchLabel, type GitMetadata } from './git-metadata.ts';
import type { TmuxControlClient } from '../tmux/control.ts';
import { listPanesResultVia } from '../tmux/control-adapter.ts';
import { flipControlDead, type ControlLatch } from '../tmux/control-router.ts';
import { tmuxOrThrow } from '../tmux/ipc.ts';
import { detectPorts, detectPortsAsync, type PanePort } from '../tmux/ports.ts';

export function shortenPath(path: string): string {
  const home = Bun.env.HOME ?? '';
  if (home && path.startsWith(home)) {
    return '~' + path.slice(home.length);
  }
  return path;
}

export function discoveredDecision(
  status: AgentStatus,
  workingGlyph: boolean,
  scrapeStatus: AgentStatus | null,
  scrapeRuleId: string | null,
  now: number,
): StateDecision {
  const scrapeWon = scrapeStatus !== null && scrapeStatus === status;
  const reason =
    status === AgentStatus.DONE
      ? 'discovered agent transitioned from working to idle while unfocused'
      : scrapeWon
        ? 'discovered from a live pane or title rule'
        : workingGlyph
          ? 'discovered process showed a live working glyph'
          : 'discovered process had no active prompt or working signal';
  return {
    final: status,
    // The process-scan glyph has no hook/event/scrape slot. Keep actual scrape
    // evidence honest and use winner=default + an explicit reason when the
    // glyph, rather than a rule, determined BUSY.
    candidates: { hook: null, event: null, scrape: scrapeStatus },
    hookTs: 0,
    eventTs: null,
    now,
    winner: scrapeWon ? 'scrape' : 'default',
    reason,
    workingTimeoutFired: false,
    scrapeRuleId,
  };
}

// Slow caches (git metadata, ports, scrape) — refreshed every SLOW_REFRESH_MS.
// Keyed by unique pane cwd: a read-only GitMetadata snapshot (repository
// identity, worktree root, branch/detached, dirty counts, ahead/behind,
// diffstat) or null on a non-git dir. Replaces the old branch-only cache.
const gitMetadataCache = new Map<string, GitMetadata | null>();
const GIT_METADATA_REFRESH_MS = 10_000;
let gitMetadataUpdatedAt = 0;
let portCache = new Map<string, number[]>();
const scrapeCache = new Map<string, AgentStatus | null>();
// Parallel to scrapeCache: the matched scraper rule id for each pane's cached
// scrape (null when nothing matched). Kept beside the status so the
// observability API can report why the cached scrape slot read what it did,
// without changing the fusion's status output.
const scrapeRuleCache = new Map<string, string | null>();
const backgroundTasksByPane = new Map<string, { panePid: number; count: number }>();
// When the scrape cache was last rebuilt (epoch seconds). A hook/event write
// newer than this means the screen has changed since the snapshot — the cached
// read is stale and must not mask the fresher signal.
let scrapeCacheTs = 0;
// Hook-less discovery (Phase 3): paneId -> synthetic agent, rebuilt on the slow
// tick and read on every fast tick — same lifecycle as scrapeCache/portCache.
// discoveryLastWorking carries the spinner-debounce timestamps across slow ticks
// (pruned inside discoverAgents to only currently-discovered panes).
let discoveryCache = new Map<string, DiscoveredAgent>();
let discoveryLastWorking = new Map<string, number>();
// Working→idle transition memory for discovered agents ("finished while you
// were elsewhere" DONE). Mutated by resolveDiscoveredStatus on every fast tick,
// pruned to live discovered panes on the slow tick. In-memory only, so one-shot
// CLI runs (fleet status) never synthesize DONE — the TUI and fleet wait do.
const discoveryDone: DoneTracking = { wasBusy: new Set(), done: new Set() };
let lastTmuxOk = true;

// The result of the most recent list-panes across any refresh path. index.ts's
// TUI loop reads it to drive the "tmux is down" banner. A getter (not the raw
// binding) so the mutable module state stays encapsulated here.
export function getLastTmuxOk(): boolean {
  return lastTmuxOk;
}

// User renames (session name → custom label), loaded once per entry point and
// re-read after each rename. A display overlay only — grouping/selection still
// key off the real session name.
let renameCache = new Map<string, string>();
export function reloadRenameCache(): void {
  renameCache = loadRenames();
}

// A scraped correction persisted back to the winning hook's status file: when a
// pane's live screen disagrees with its stored hook state (a prompt was
// answered, a turn finished), write the scraped truth so the next read agrees.
function winningPaneHook(paneId: string, dirs: AgentDir[]) {
  const live = listPanesResult();
  const pane = live.ok ? live.panes.find((candidate) => candidate.paneId === paneId) : undefined;
  if (!pane) return null;
  const hooks = dirs.flatMap((dir) => {
    try {
      const hook = parseStatusFile(readFileSync(statusFilePath(dir.statusDir, paneId), 'utf8'));
      return hook ? [{ ...hook, agent: dir.name, statusDir: dir.statusDir }] : [];
    } catch {
      return [];
    }
  });
  const hook = resolvePaneHooks([pane], hooks).get(paneId);
  return hook ? { hook, pane } : null;
}

export function verifyPaneState(state: AgentState, dirs: AgentDir[]): void {
  const selected = winningPaneHook(state.paneId, dirs);
  if (
    !selected ||
    selected.hook.agent !== state.agentType ||
    (state.panePid !== undefined && selected.pane.panePid !== state.panePid)
  )
    return;
  const scraped = scrapePane(state.paneId, state.agentType || 'claude');
  if (scraped === null) return;
  // Capturing the pane yields time for another hook or pane owner to replace
  // the selected record. Do not promote the old hook with a fresh timestamp.
  const latest = winningPaneHook(state.paneId, dirs);
  if (
    !latest ||
    latest.hook.statusDir !== selected.hook.statusDir ||
    latest.hook.ts !== selected.hook.ts ||
    latest.hook.state !== selected.hook.state ||
    latest.pane.panePid !== selected.pane.panePid ||
    latest.pane.tmuxPid !== selected.pane.tmuxPid
  )
    return;
  // A newer hook may have won since this row was drawn. Reconcile that
  // record, rather than comparing the screen with the old displayed status.
  const currentStatus = fuseState({
    hookState: selected.hook.state,
    hookTs: selected.hook.ts,
    eventStatus: null,
    scrapeStatus: null,
  }).status;
  if (scraped === currentStatus) return;

  const now = Math.floor(Date.now() / 1000);
  const tmuxPid = Number.isSafeInteger(selected.pane.tmuxPid) ? selected.pane.tmuxPid! : 0;
  const newHookState = hookStateForStatus(scraped);

  for (const dir of [selected.hook.statusDir]) {
    const file = statusFilePath(dir, state.paneId);
    try {
      const content = readFileSync(file, 'utf-8');
      const existing = JSON.parse(content);
      const parsed = parseStatusFile(content);
      if (parsed?.pane === state.paneId && hookBelongsToPane(parsed, selected.pane)) {
        // A scraped idle screen (bare prompt, no dialog/spinner) can't be told
        // apart from a just-finished turn — both show a prompt. So never let it
        // overwrite a done/working hook state; only use it to clear a stale
        // prompt (permit/question/waiting) that's actually gone from the screen.
        if (scraped === AgentStatus.IDLE && !['permit', 'question', 'waiting'].includes(existing.state)) {
          return;
        }
        const updated = JSON.stringify({
          ...existing, // preserve tool (enriched label) + any custom field
          state: newHookState,
          pane: state.paneId,
          session: state.session,
          ts: now,
          tmux_pid: tmuxPid,
        });
        writeFileAtomic(file, updated + '\n');
        scrapeCache.set(state.paneId, scraped);
        // scrapePane discards the rule id, so the correction path can't attribute
        // a rule — clear any stale one so the cache stays consistent.
        scrapeRuleCache.set(state.paneId, null);
        return;
      }
    } catch {}
  }
}

// Acknowledging a ready agent marks it seen — you've looked, so it drops out of
// the attention tier. A ready agent's DONE has two independent sources, so
// acknowledgePlan decides both actions: flip a ready status file to idle, and
// append an Acknowledged event when the event stream derives DONE (the common
// case — the bar shows DONE from a Stop event while the status file lags at
// idle). Either signal alone is enough to clear the agent. Self-gating: a
// working/waiting/asking agent derives neither, so it's left untouched.
export function acknowledgePane(paneId: string, statusDirs: string[]): void {
  const selected = winningPaneHook(
    paneId,
    statusDirs.map((statusDir) => ({ name: '', statusDir })),
  );
  if (selected) acknowledgeHook(selected.hook, selected.pane);
}

function acknowledgeHook(hook: { pane: string; statusDir: string }, pane: PaneInfo): void {
  const paneId = hook.pane;
  const now = Math.floor(Date.now() / 1000);
  for (const dir of [hook.statusDir]) {
    const statusFile = statusFilePath(dir, paneId);
    let current: JsonObject;
    try {
      const content = readFileSync(statusFile, 'utf-8');
      // SAFETY: JSON.parse returns any; JsonValue is the sound type of any JSON document.
      const parsed = JSON.parse(content) as JsonValue;
      if (!isJsonObject(parsed)) continue;
      const owner = parseStatusFile(content);
      if (!owner || !hookBelongsToPane(owner, pane)) continue;
      current = parsed;
    } catch {
      continue;
    }
    if (current.pane !== paneId) continue;

    const eventsFile = eventsFilePath(dir, paneId);
    const recent = existsSync(eventsFile) ? readLastEvents(eventsFile, 12) : [];
    const plan = acknowledgePlan(current, recent, now);

    if (plan.status) {
      try {
        writeFileAtomic(statusFile, JSON.stringify(plan.status) + '\n');
      } catch {
        // Best effort — acknowledgement is non-critical
      }
    }
    if (plan.appendAck && existsSync(eventsFile)) {
      try {
        appendFileSync(eventsFile, JSON.stringify({ event: 'Acknowledged', ts: now }) + '\n');
      } catch {
        // Best effort
      }
    }
    return;
  }
}

// Acknowledge every ready agent across all tracked panes in one sweep — backs
// the status-line "clear all" chip. Reuses acknowledgePane's ready-only gating,
// so working/waiting/asking agents are left untouched.
export function acknowledgeAllReady(dirs: AgentDir[]): void {
  const live = listPanesResult();
  if (!live.ok) return;
  const panes = new Map(live.panes.map((pane) => [pane.paneId, pane]));
  for (const hook of resolvePaneHooks(live.panes, readAllStatusDirs(dirs)).values()) {
    acknowledgeHook(hook, panes.get(hook.pane)!);
  }
}

export function refreshSlowCaches(panes: PaneInfo[], hookStatuses: ResolvedHookStatus[], includeDetails = true): void {
  refreshSlowCachesWithCapture(panes, hookStatuses, capturePaneLines, includeDetails);
}

// ponytail: fixed cap on concurrent slow-tick spawns — an unbounded
// Promise.all would fire N captures + 3×paths git forks at once, spiking
// process creation exactly when the box is already loaded. Raise only if slow
// ticks measurably lag with many panes.
const SLOW_SPAWN_LIMIT = 8;

// Bounded parallel map. The index pull (i++) is synchronous between awaits, so
// each item is claimed exactly once; result order matches input order.
export async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]!);
      }
    }),
  );
  return out;
}

// The git-cache refresh gate, shared by the sync/async slow ticks: TTL
// expired, or the pane path set changed.
function gitRefreshDue(paths: Set<string>, nowMs: number): boolean {
  return (
    nowMs - gitMetadataUpdatedAt >= GIT_METADATA_REFRESH_MS ||
    paths.size !== gitMetadataCache.size ||
    [...paths].some((path) => !gitMetadataCache.has(path))
  );
}

// One pane_pid map from the caller's list-panes, shared by port detection and
// hook-less discovery — no extra tmux/ps spawns.
function panePidMap(panes: PaneInfo[]): Map<number, string> {
  const panePids = new Map<number, string>();
  for (const p of panes) {
    if (!Number.isNaN(p.panePid)) panePids.set(p.panePid, p.paneId);
  }
  return panePids;
}

// Everything after the gather: writes portCache, runs hook-less discovery,
// classifies each capture exactly once, prunes. Shared by the sync and async
// slow ticks so both paths produce identical cache state from the same inputs.
function applySlowCaches(
  panes: PaneInfo[],
  hookStatuses: ResolvedHookStatus[],
  gather: { psTable: string[]; ports: PanePort[]; captureCache: Map<string, string[]> },
): void {
  const { psTable, ports, captureCache } = gather;
  const panePids = panePidMap(panes);

  const newPorts = new Map<string, number[]>();
  for (const pp of ports) {
    const existing = newPorts.get(pp.paneId) ?? [];
    existing.push(pp.port);
    newPorts.set(pp.paneId, existing);
  }
  portCache = newPorts;

  // Scraping and display use the same ownership check before freshness wins.
  const paneAgent = resolvePaneHooks(panes, hookStatuses);

  // Hook-less agent discovery: map allowlisted processes with no .status file to
  // their host pane and classify working from the spinner glyph, reusing the
  // captures + pane/ps tables above (zero extra subprocess spawns). A synthetic
  // agent here fills refreshStates' no-hook branch, so a hooked agent's status
  // always wins its pane and discovery never shadows it. Failure -> empty, and
  // the pane falls back to SHELL exactly as before Phase 3.
  try {
    const now = Math.floor(Date.now() / 1000);
    const discovered = scanDiscovered(captureCache, panePids, psTable, discoveryLastWorking, now);
    discoveryCache = new Map(discovered.agents.map((a) => [a.paneId, a]));
    discoveryLastWorking = discovered.lastWorking;
  } catch {
    discoveryCache = new Map();
  }

  // Every pane's agent identity is now known (winning hook first, discovery
  // second, claude as the fallback) — classify each capture exactly once
  // against the right manifest.
  const seen = new Set<string>();
  for (const p of panes) {
    seen.add(p.paneId);
    backgroundTasksByPane.delete(p.paneId);
    const lines = captureCache.get(p.paneId);
    if (!lines) {
      scrapeCache.set(p.paneId, null);
      scrapeRuleCache.set(p.paneId, null);
      continue;
    }
    const agent = paneAgent.get(p.paneId)?.agent ?? discoveryCache.get(p.paneId)?.agentType ?? 'claude';
    if (agent === 'agy') {
      const count = antigravityBackgroundTaskCount(lines);
      if (count) backgroundTasksByPane.set(p.paneId, { panePid: p.panePid, count });
    }
    const detected = detectFromPaneContent(lines, loadDetectionManifest(agent));
    scrapeCache.set(p.paneId, detected.status);
    scrapeRuleCache.set(p.paneId, detected.ruleId);
  }
  for (const paneId of scrapeCache.keys()) {
    if (!seen.has(paneId)) {
      scrapeCache.delete(paneId);
      scrapeRuleCache.delete(paneId);
      backgroundTasksByPane.delete(paneId);
    }
  }
  scrapeCacheTs = Math.floor(Date.now() / 1000);

  pruneDoneTracking(discoveryDone, new Set(discoveryCache.keys()));
}

// Same scan as refreshSlowCaches, but the per-pane capture is supplied by the
// caller. Used by the CLI (one-shot, blocking is fine) and exercised directly
// by tests; the TUI slow tick uses refreshSlowCachesAsync instead.
export function refreshSlowCachesWithCapture(
  panes: PaneInfo[],
  hookStatuses: ResolvedHookStatus[],
  captureFn: (paneId: string) => string[],
  includeDetails = true,
): void {
  // Status chips need discovery and scrape signals, but no Git/port metadata.
  if (includeDetails) {
    const paths = new Set(panes.map((p) => p.currentPath));
    const nowMs = Date.now();
    if (gitRefreshDue(paths, nowMs)) {
      gitMetadataCache.clear();
      for (const path of paths) gitMetadataCache.set(path, readGitMetadata(path));
      gitMetadataUpdatedAt = nowMs;
    }
  }

  const psTable = readPsTable();
  let ports: PanePort[] = [];
  if (includeDetails) {
    const { ppidByPid } = parsePsTable(psTable);
    try {
      ports = detectPorts(panePidMap(panes), ppidByPid);
    } catch {}
  }

  // Layer 3: pane scraping (~50ms per pane) — slow cycle only. Capture each
  // pane ONCE, without classifying yet: classification needs the pane's agent
  // identity, and hook-less panes are only named by discovery below.
  const captureCache = new Map<string, string[]>();
  for (const p of panes) {
    const lines = captureFn(p.paneId);
    if (lines.length > 0) captureCache.set(p.paneId, lines);
  }

  applySlowCaches(panes, hookStatuses, { psTable, ports, captureCache });
}

// Async slow tick for the TUI: git, ps, and the per-pane captures gather
// concurrently (bounded by SLOW_SPAWN_LIMIT) with the event loop free between
// spawns — the fix for the every-5s input freeze under load. The shared
// applySlowCaches tail then runs unchanged. captureFn is async: the fork path
// passes capturePaneLinesAsync; the control-mode path a lookup into its
// pre-fetched cache.
export async function refreshSlowCachesAsync(
  panes: PaneInfo[],
  hookStatuses: ResolvedHookStatus[],
  captureFn: (paneId: string) => Promise<string[]>,
): Promise<void> {
  const paths = new Set<string>();
  for (const p of panes) paths.add(p.currentPath);
  const nowMs = Date.now();

  const gitP = gitRefreshDue(paths, nowMs)
    ? mapLimited([...paths], SLOW_SPAWN_LIMIT, async (path) => ({ path, meta: await readGitMetadataAsync(path) }))
    : null;
  const psP = readPsTableAsync();
  const capP = mapLimited(panes, SLOW_SPAWN_LIMIT, async (p) => ({
    paneId: p.paneId,
    lines: await captureFn(p.paneId),
  }));

  const psTable = await psP;
  const { ppidByPid } = parsePsTable(psTable);
  const ports = await detectPortsAsync(panePidMap(panes), ppidByPid);
  const caps = await capP;

  if (gitP) {
    gitMetadataCache.clear();
    for (const { path, meta } of await gitP) gitMetadataCache.set(path, meta);
    gitMetadataUpdatedAt = nowMs;
  }

  const captureCache = new Map<string, string[]>();
  for (const { paneId, lines } of caps) {
    if (lines.length > 0) captureCache.set(paneId, lines);
  }

  applySlowCaches(panes, hookStatuses, { psTable, ports, captureCache });
}

// Fast refresh: ONE tmux call + status file reads + last-line JSONL reads. No
// git, no lsof. The full (slow) path threads its own pane list + hook statuses
// through `pre` so they're read once per tick, not once per phase.
export function refreshStates(
  dirs: AgentDir[],
  pre?: { panesResult: ListPanesResult; hookStatuses: ResolvedHookStatus[] },
): AgentState[] {
  const hookStatuses = pre?.hookStatuses ?? readAllStatusDirs(dirs);
  const { ok: tmuxOk, panes } = pre?.panesResult ?? listPanesResult();
  lastTmuxOk = tmuxOk;

  // Pane ids can be reused after a server restart. An old hook must not claim
  // a new occupant, even when its status timestamp is newer.
  const hookByPane = resolvePaneHooks(panes, hookStatuses);

  const states: AgentState[] = [];

  for (const pane of panes) {
    const hook = hookByPane.get(pane.paneId);

    let status: AgentStatus;
    let tool: string | null = null;
    let ts = Math.floor(Date.now() / 1000);
    let agentType = ''; // shell pane: honestly no agent (cards.ts filters it out)
    let tracking: 'hook' | 'discovery' | 'shell' = 'shell';
    let decision: StateDecision | undefined;

    if (hook) {
      // Read events from the WINNING hook's own dir (not a first-match scan
      // across all dirs, which could read the wrong agent's stream on collision).
      const eventsFile = eventsFilePath(hook.statusDir, pane.paneId);
      const recent = readLastEvents(eventsFile, 12);
      const eventStatus = recent.length > 0 ? deriveStatusFromEvents(recent) : null;
      const eventTs = recent.at(-1)?.ts ?? null;

      tool = hook.tool || null;
      ts = hook.ts;
      agentType = hook.agent;
      tracking = 'hook';

      // The pane title is re-read every fast tick, so a title-rule match (codex's
      // "Action Required", a braille working spinner) is both fresher and cheaper
      // than the ~5s-stale scrape cache — when it fires, it takes the scrape slot
      // in the fusion; the screen scrape covers the ticks where the title is
      // silent. The rule id rides along so the observability API can report why
      // the scrape slot read what it did.

      // The cached scrape is a snapshot from the last slow tick. A hook/event
      // write since then means the screen has changed (a prompt was answered, a
      // turn ended) — drop the snapshot rather than let a stale PERMIT/QUESTION
      // mask the fresher signal until the next slow tick.
      const scrapeFresh = Math.max(hook.ts, eventTs ?? 0) <= scrapeCacheTs;
      const cachedScrape = scrapeFresh ? (scrapeCache.get(pane.paneId) ?? null) : null;
      const titleResult = refineTitleWithScreen(
        hook.agent,
        detectFromTitle(pane.paneTitle, loadDetectionManifest(hook.agent)),
        { status: cachedScrape, ruleId: scrapeFresh ? (scrapeRuleCache.get(pane.paneId) ?? null) : null },
      );
      const titleStatus = titleResult.status;

      const fused = fuseState({
        hookState: hook.state,
        hookTs: hook.ts,
        eventStatus,
        eventTs,
        scrapeStatus: titleStatus ?? cachedScrape,
        // The title's rule id wins when it fired; otherwise attribute the cached
        // scrape's own rule id (retained in scrapeRuleCache) so a cached
        // PERMIT/QUESTION/BUSY read is traceable too. Only the status feeds the
        // fusion, so this doesn't change what state is decided.
        scrapeRuleId:
          titleStatus !== null ? titleResult.ruleId : scrapeFresh ? (scrapeRuleCache.get(pane.paneId) ?? null) : null,
      });
      status = fused.status;
      decision = fused.decision;
    } else {
      // No winning hook. Before falling to SHELL, check hook-less discovery: an
      // allowlisted process in this pane surfaces as a synthetic agent, fusing
      // the spinner glyph with its own manifest's screen scrape and title rules
      // (via the same engine fusion as the hook path) — so a discovered agent
      // can show PERMIT/QUESTION/DONE, not just BUSY/IDLE, even when no hook is
      // writing (e.g. the plugin's hooks were silently unloaded).
      const disc = discoveryCache.get(pane.paneId);
      if (disc) {
        const manifest = loadDetectionManifest(disc.agentType);
        const cachedScrape = scrapeCache.get(pane.paneId) ?? null;
        const titleResult = refineTitleWithScreen(disc.agentType, detectFromTitle(pane.paneTitle, manifest), {
          status: cachedScrape,
          ruleId: scrapeRuleCache.get(pane.paneId) ?? null,
        });
        const scrapeStatus = titleResult.status ?? cachedScrape;
        const scrapeRuleId =
          titleResult.status !== null ? titleResult.ruleId : (scrapeRuleCache.get(pane.paneId) ?? null);
        status = resolveDiscoveredStatus(
          pane.paneId,
          {
            glyphWorking: disc.working,
            scrape: cachedScrape,
            title: titleResult.status,
            focused: pane.focused,
          },
          discoveryDone,
          ts,
        );
        decision = discoveredDecision(status, disc.working, scrapeStatus, scrapeRuleId, ts);
        agentType = disc.agentType;
        tracking = 'discovery';
      } else {
        status = AgentStatus.SHELL;
      }
    }

    const git = gitMetadataCache.get(pane.currentPath) ?? null;
    const background = agentType === 'agy' ? backgroundTasksByPane.get(pane.paneId) : undefined;

    states.push({
      paneId: pane.paneId,
      paneNum: pane.paneNum,
      panePid: pane.panePid,
      backgroundTaskCount: background?.panePid === pane.panePid ? background?.count : undefined,
      session: pane.sessionName,
      window: pane.windowName,
      windowId: pane.windowId,
      paneLeft: pane.paneLeft,
      paneTop: pane.paneTop,
      claudeName: extractClaudeName(pane.paneTitle),
      // Hook name first (codex's only channel; pi's extension writes the same
      // value), then pi's terminal title — which needs nothing loaded into pi
      // and covers hookless/discovered pi panes too. Gated to identified pi
      // panes: the title parse trusts non-empty titles (see extractPiTitleName).
      agentName: hook?.name ?? (agentType === 'pi' ? extractPiTitleName(pane.paneTitle, pane.currentPath) : null),
      customName: renameCache.get(pane.sessionName) ?? null,
      status,
      tool,
      project: shortenPath(pane.currentPath),
      branch: branchLabel(git),
      git,
      ports: portCache.get(pane.paneId) ?? [],
      ts,
      agentType,
      tracking,
      paneTitle: pane.paneTitle,
      decision,
    });
  }

  return states;
}

// Interaction-time validation only: fresh identity, lifecycle files, and one
// screen capture. Never run git, lsof or an all-pane scrape on a submit key.
// A failed read is not IDLE; callers preserve the draft / decline the action.
export function refreshActionState(target: AgentState, dirs: AgentDir[]): AgentState {
  const panesResult = listPanesResult();
  if (!panesResult.ok) throw new Error('Cannot verify target: tmux unavailable');
  const hookStatuses = readAllStatusDirs(dirs);
  const current = refreshStates(dirs, { panesResult, hookStatuses }).find((s) => s.paneId === target.paneId);
  if (!current || current.panePid !== target.panePid || current.agentType !== target.agentType) {
    throw new Error(`Target ${target.paneId} disappeared or changed`);
  }
  if (
    current.agentType === 'agy' &&
    tmuxOrThrow(
      ['display-message', '-p', '-t', target.paneId, '#{pane_current_command}'],
      'Cannot verify Antigravity',
    ).trim() !== 'agy'
  ) {
    throw new Error('Antigravity no longer owns the pane input');
  }
  const lines = processCaptureOutput(
    tmuxOrThrow(['capture-pane', '-p', '-t', target.paneId], 'Cannot verify target screen'),
    50,
  );
  const manifest = loadDetectionManifest(current.agentType || 'claude');
  const screen = detectFromPaneContent(lines, manifest);
  const title = detectFromTitle(current.paneTitle ?? '', manifest);
  const decision = current.decision;
  if (decision && current.tracking === 'hook') {
    // An old event must not authorize an action over a newer working hook.
    const eventIsFresh = decision.eventTs !== null && decision.eventTs >= decision.hookTs;
    current.status = fuseState({
      hookState: hookStateForStatus(decision.candidates.hook ?? AgentStatus.IDLE),
      hookTs: decision.hookTs,
      eventStatus: eventIsFresh ? decision.candidates.event : null,
      eventTs: decision.eventTs,
      scrapeStatus: screen.status ?? title.status,
      scrapeRuleId: screen.status !== null ? screen.ruleId : title.ruleId,
    }).status;
  } else if (screen.status !== null || title.status !== null) {
    current.status = screen.status ?? title.status!;
  }
  return current;
}

// Full refresh: one list-panes + one status-dir read feed both the slow caches
// and the fast refresh. Sync — used by one-shot CLI paths, where blocking is
// fine. The TUI uses fullRefreshStatesAsync / fullRefreshStatesTui instead.
export function fullRefreshStates(dirs: AgentDir[], includeDetails = true): AgentState[] {
  const panesResult = listPanesResult();
  const hookStatuses = readAllStatusDirs(dirs);
  refreshSlowCaches(panesResult.panes, hookStatuses, includeDetails);
  return refreshStates(dirs, { panesResult, hookStatuses });
}

// Async full refresh for the TUI: the whole gather (list-panes, captures, git,
// ps, lsof) is non-blocking; the classification tail is shared with the sync
// path. File reads stay sync — they're mtime-cached since F4.
export async function fullRefreshStatesAsync(dirs: AgentDir[]): Promise<AgentState[]> {
  const panesResult = await listPanesResultAsync();
  const hookStatuses = readAllStatusDirs(dirs);
  await refreshSlowCachesAsync(panesResult.panes, hookStatuses, capturePaneLinesAsync);
  return refreshStates(dirs, { panesResult, hookStatuses });
}

// Fork-path fast tick: one async list-panes + cached file reads.
async function refreshStatesForkAsync(dirs: AgentDir[]): Promise<AgentState[]> {
  const panesResult = await listPanesResultAsync();
  const hookStatuses = readAllStatusDirs(dirs);
  return refreshStates(dirs, { panesResult, hookStatuses });
}

// --- TUI control-mode refresh seam ---------------------------------------
// Async variants the TUI tick selects between. When the control client is
// live, list-panes + per-pane capture go through it (one long-lived child,
// zero forks); on ANY throw the latch flips, the client is closed, and the
// batch re-runs through the synchronous fork path. After a flip, the latch
// stays dead for the whole session — no retries. These are thin shells over
// the shared refreshStates / refreshSlowCachesWithCapture so pane data shapes
// are identical between paths. CLI one-shot paths never call these.
export async function refreshStatesTui(
  dirs: AgentDir[],
  client: TmuxControlClient | null,
  latch: ControlLatch,
): Promise<AgentState[]> {
  if (client === null || latch.dead) return refreshStatesForkAsync(dirs);
  try {
    const panesResult = await listPanesResultVia(client);
    const hookStatuses = readAllStatusDirs(dirs);
    return refreshStates(dirs, { panesResult, hookStatuses });
  } catch {
    flipControlDead(latch);
    try {
      await client.close();
    } catch {}
    return refreshStatesForkAsync(dirs);
  }
}

export async function fullRefreshStatesTui(
  dirs: AgentDir[],
  client: TmuxControlClient | null,
  latch: ControlLatch,
): Promise<AgentState[]> {
  if (client === null || latch.dead) return fullRefreshStatesAsync(dirs);
  try {
    // Resync barrier before the scan batch — drains any stale/unsolicited
    // blocks so the list-panes read pairs with its own response.
    await client.sync();
    const panesResult = await listPanesResultVia(client);
    const hookStatuses = readAllStatusDirs(dirs);
    // Pre-fetch every pane's capture via the control client (one child, one
    // pipe — sequential by nature), then gather the rest (git/ps/lsof)
    // concurrently through the shared async slow tick.
    const captureCache = new Map<string, string[]>();
    for (const p of panesResult.panes) {
      const lines = await capturePaneLinesVia(client, p.paneId);
      if (lines.length > 0) captureCache.set(p.paneId, lines);
    }
    await refreshSlowCachesAsync(panesResult.panes, hookStatuses, async (id) => captureCache.get(id) ?? []);
    return refreshStates(dirs, { panesResult, hookStatuses });
  } catch {
    flipControlDead(latch);
    try {
      await client.close();
    } catch {}
    return fullRefreshStatesAsync(dirs);
  }
}
