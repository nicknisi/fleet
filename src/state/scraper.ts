import { AgentStatus, type DetectResult } from './types.ts';
import { stripAnsi } from '../terminal/ansi.ts';
import { capturePane, processCaptureOutput } from '../tmux/sessions.ts';
import { tmuxAsync } from '../tmux/ipc.ts';
import { capturePaneVia, type ControlReadClient } from '../tmux/control-adapter.ts';
import {
  CLAUDE_MANIFEST,
  getCompiledRegex,
  loadDetectionManifest,
  PROMPT_MARKER_RULE_ID,
  type DetectionManifest,
} from './detection.ts';

const SCRAPE_LINES = 50;

// The native task count includes completed commands. Only running rows in the
// panel immediately above the live footer count as background work.
export function antigravityBackgroundTaskCount(lines: string[]): number {
  const frame = lines.slice(-24).map((line) => stripAnsi(line).trim());
  if (!/^\? for shortcuts\s+.* · [1-9]\d* task\(s\) · \/tasks$/.test(frame.pop() ?? '')) return 0;
  const separator = /^─{3,}$/;
  if (!separator.test(frame.pop() ?? '')) return 0;
  const start = frame.findLastIndex((line) => separator.test(line));
  if (start < 0) return 0;
  return frame
    .slice(start + 1)
    .join('\n')
    .split(/(?=^\S+ \[\d{2}:\d{2}:\d{2}\] )/m)
    .filter((row) => /^● \[\d{2}:\d{2}:\d{2}\] [\s\S]+\s+running$/.test(row.trim())).length;
}

// Maps a manifest rule's serialized state onto the AgentStatus the scraper emits.
const RULE_STATE_TO_STATUS = {
  PERMIT: AgentStatus.PERMIT,
  QUESTION: AgentStatus.QUESTION,
  BUSY: AgentStatus.BUSY,
  IDLE: AgentStatus.IDLE,
} as const;

// Data-driven detection: walk the manifest's ordered rules (first match wins)
// over the bottom `linesFromBottom` window, then fall back to the prompt marker.
// Defaults to the built-in claude manifest so the regression tests can call it
// with a single `lines` argument and touch no disk.
export function detectFromPaneContent(lines: string[], manifest: DetectionManifest = CLAUDE_MANIFEST): DetectResult {
  // Captures preserve ANSI for previews, but detection rules describe visible
  // text. Color changes must not split a prompt or hide an anchored spinner row.
  const bottomText = stripAnsi(lines.slice(-manifest.linesFromBottom).join('\n'));

  for (const rule of manifest.rules) {
    const re = getCompiledRegex(rule);
    if (re && re.test(bottomText)) {
      return { status: RULE_STATE_TO_STATUS[rule.state], ruleId: rule.id };
    }
  }

  // Prompt-marker fallback. NB: this scans the FULL captured buffer, not just
  // the bottom window the rules use — preserved verbatim from the pre-Phase-2
  // scraper (a stale prompt high in scrollback still reads as IDLE). Tightening
  // it to the window would be a behavior change, so it stays.
  if (manifest.promptMarker.length > 0) {
    for (let i = lines.length - 1; i >= 0; i--) {
      if (lines[i]!.includes(manifest.promptMarker)) {
        return { status: AgentStatus.IDLE, ruleId: PROMPT_MARKER_RULE_ID };
      }
    }
  }

  return { status: null, ruleId: null };
}

// Classify a pane's #{pane_title} against the manifest's titleRules (first match
// wins). No prompt-marker fallback — a title that matches nothing is null, never
// IDLE. The title rides the fast tick's one list-panes call, so this is the only
// detection input available every FAST cycle: a codex "Action Required" title or
// a claude braille-spinner title lands in ~500ms instead of waiting for the ~5s
// scrape cycle.
export function detectFromTitle(title: string, manifest: DetectionManifest): DetectResult {
  for (const rule of manifest.titleRules ?? []) {
    const re = getCompiledRegex(rule);
    if (re && re.test(title)) {
      return { status: RULE_STATE_TO_STATUS[rule.state], ruleId: rule.id };
    }
  }
  return { status: null, ruleId: null };
}

// Codex shares its attention title between approvals and native questions.
export function refineTitleWithScreen(agent: string, title: DetectResult, screen: DetectResult): DetectResult {
  if (
    agent === 'codex' &&
    title.ruleId === 'permit.title-action-required' &&
    screen.status === AgentStatus.QUESTION &&
    screen.ruleId?.startsWith('question.')
  ) {
    return screen;
  }
  return title;
}

// Capture a pane's bottom window WITHOUT classifying — the slow tick captures
// every pane once, resolves each pane's agent identity (hook or discovery),
// then classifies each capture exactly once with the right manifest. Empty on
// capture failure so callers degrade to "no scrape read".
export function capturePaneLines(paneId: string): string[] {
  try {
    return capturePane(paneId, SCRAPE_LINES);
  } catch {
    return [];
  }
}

// Async twin for the TUI slow tick: same window, same empty-on-failure
// degrade, but the fork doesn't block the event loop.
export async function capturePaneLinesAsync(paneId: string): Promise<string[]> {
  const result = await tmuxAsync(['capture-pane', '-e', '-p', '-t', paneId]);
  if (result.exitCode !== 0) return [];
  return processCaptureOutput(result.stdout, SCRAPE_LINES);
}

// Control-mode variant of capturePaneLines: same SCRAPE_LINES window and
// empty-on-failure semantic for NON-control errors, but a TmuxControlError (or
// any throw from the control client) propagates so the TUI's tick wrapper can
// flip the control latch and fall back to the fork path for the whole batch.
export async function capturePaneLinesVia(client: ControlReadClient, paneId: string): Promise<string[]> {
  return await capturePaneVia(client, paneId, SCRAPE_LINES);
}

export function scrapePane(paneId: string, agent: string): AgentStatus | null {
  const lines = capturePaneLines(paneId);
  if (lines.length === 0) return null;
  // Resolve the agent's manifest (built-in, or a user override) so each agent's
  // prompts classify against its own rules; an unknown agent degrades to an
  // empty manifest (detects nothing).
  return detectFromPaneContent(lines, loadDetectionManifest(agent)).status;
}

export interface ScrapeDetail {
  result: DetectResult;
  snapshot: string[]; // the bottom window the detector evaluated
}

export function scrapePaneDetailed(paneId: string, manifest?: DetectionManifest): ScrapeDetail | null {
  let lines: string[];
  try {
    lines = capturePane(paneId, SCRAPE_LINES);
  } catch {
    return null; // capture-pane failed — explain renders "scrape unavailable"
  }
  const m = manifest ?? loadDetectionManifest('claude');
  return { result: detectFromPaneContent(lines, m), snapshot: lines.slice(-m.linesFromBottom) };
}
