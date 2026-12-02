import { AgentStatus, agentSessionName, compareStatus, windowLabel, type AgentState } from '../state/types.ts';
import { repoLabelFromId } from '../state/repo-groups.ts';
import type { PreviewSnapshot } from './preview.ts';
import { AnswerInput } from './answer-input.ts';

// A rendered dashboard line: sessions with 2+ agents get a header row followed
// by grouped (indented, window-named) agent rows; singletons render inline. In
// repo-group mode the grouping key is a repository id instead of a session.
export type DashboardRow =
  | { kind: 'header'; session: string; label: string; count: number; aggregate: AgentStatus }
  | { kind: 'agent'; state: AgentState; grouped: boolean };

export const TuiMode = {
  DASHBOARD: 'DASHBOARD',
  PREVIEW: 'PREVIEW',
  SEND: 'SEND',
  RENAME: 'RENAME',
  HELP: 'HELP',
  DECISION: 'DECISION',
  PASSTHROUGH: 'PASSTHROUGH',
  ANSWER: 'ANSWER',
  CONFIRM_KILL: 'CONFIRM_KILL',
} as const;

export type TuiMode = (typeof TuiMode)[keyof typeof TuiMode];

export interface Summary {
  total: number;
  permit: number;
  question: number;
  done: number;
  busy: number;
}

const MIN_SPLIT = 0.2;
const MAX_SPLIT = 0.8;
const DEFAULT_SPLIT = 0.45;

// Two left-presses on the same row within this window count as a double-click
// (the mouse "jump to agent" gesture, mirroring Enter).
const DOUBLE_CLICK_MS = 400;

interface GroupLabel {
  label: string;
  isRepo: boolean;
}

export class TuiApp {
  private states: AgentState[] = [];
  private filter: string = '';
  private filtering: boolean = false;
  selectedIndex: number = 0;
  mode: TuiMode = TuiMode.DASHBOARD;
  private modeBeforeSend: TuiMode = TuiMode.DASHBOARD;
  private modeBeforeRename: TuiMode = TuiMode.DASHBOARD;
  private modeBeforeKill: TuiMode = TuiMode.DASHBOARD;
  private modeBeforeAnswer: TuiMode = TuiMode.DASHBOARD;
  answerOpeningAt: number | null = null;
  answerRedrawAt: number | null = null;
  answerEpoch = 0;
  answerInput = new AnswerInput('');
  sendBuffer: string = '';
  renameBuffer: string = '';
  // An interaction owns a pane, independently of the browsing selection.
  actionTarget: AgentState | null = null;
  actionError: string | null = null;
  shouldQuit: boolean = false;
  tmuxDown: boolean = false;
  hooksMissing: boolean = false;
  splitRatio: number = DEFAULT_SPLIT;
  dragging: boolean = false;
  // True while the cursor is within the divider grab zone (preview/passthrough
  // only). Drives the divider's hover affordance so it reads as draggable.
  hoverDivider: boolean = false;
  hoverPaneId: string | null = null;
  spinnerFrame: number = 0;
  preview: PreviewSnapshot | null = null;
  // Opt-in repo-group view: groups panes by their git repository id (sibling
  // worktrees) instead of by tmux session. Off by default so ordering and
  // navigation are unchanged until the user presses `g`.
  repoGroupMode: boolean = false;
  private lastClickPaneId: string | null = null;
  private lastClickTs: number = 0;
  // visibleStates()/dashboardRows() are pure over (states, filter) but consumed
  // several times per frame (render, selection, hit-testing) — memoized here
  // and invalidated by the only mutations that change them.
  private visibleCache: AgentState[] | null = null;
  private rowsCache: DashboardRow[] | null = null;

  private invalidateViews(): void {
    this.visibleCache = null;
    this.rowsCache = null;
  }

  // The key each pane is grouped under. Session by default; the git repository
  // id in repo-group mode (falling back to session for panes with no git
  // metadata, so ungrouped panes still render). Membership never changes with
  // the mode — only the grouping key — so selection stays stable across a toggle.
  private groupKey(s: AgentState): string {
    if (this.repoGroupMode && s.git) return `repo:${s.git.repoId}`;
    return `session:${s.session}`;
  }

  // Display label + whether this is a repo group, derived from a group's first
  // (most-urgent) member.
  groupLabel(member: AgentState): GroupLabel {
    if (this.repoGroupMode && member.git) {
      return { label: repoLabelFromId(member.git.repoId), isRepo: true };
    }
    return { label: member.customName ?? member.session, isRepo: false };
  }

  // Toggle the repo-group view, preserving the selected pane across the reorder
  // so navigation position is stable (the same agent stays selected).
  toggleRepoGroupMode(): void {
    const selectedPaneId = this.selectedState()?.paneId ?? null;
    this.repoGroupMode = !this.repoGroupMode;
    this.invalidateViews();
    if (selectedPaneId) {
      const idx = this.visibleStates().findIndex((s) => s.paneId === selectedPaneId);
      if (idx >= 0) {
        this.selectedIndex = idx;
        return;
      }
    }
    this.clampSelection();
  }

  updateStates(newStates: AgentState[]): void {
    const selectedPaneId = this.selectedState()?.paneId ?? null;
    this.states = newStates;
    this.invalidateViews();

    if (this.actionTarget && !this.actionState()) {
      const pane = this.actionTarget.paneId;
      if (this.mode === TuiMode.CONFIRM_KILL) this.exitKillConfirm();
      if (this.mode === TuiMode.PASSTHROUGH) this.exitPassthrough();
      if (this.mode === TuiMode.ANSWER) this.exitAnswer();
      if (this.mode === TuiMode.RENAME) this.exitRename();
      // A send draft remains visible, bound to its original (now unavailable)
      // target. Nothing may silently adopt the replacement selection.
      this.actionError = `Target ${pane} disappeared or changed; nothing sent.`;
    }

    if (this.hoverPaneId && !newStates.some((s) => s.paneId === this.hoverPaneId)) {
      this.hoverPaneId = null;
    }

    if (selectedPaneId) {
      const visible = this.visibleStates();
      const newIdx = visible.findIndex((s) => s.paneId === selectedPaneId);
      if (newIdx >= 0) {
        this.selectedIndex = newIdx;
        return;
      }
    }
    this.clampSelection();
  }

  sortedStates(): AgentState[] {
    return [...this.states].sort((a, b) => {
      const cmp = compareStatus(a.status, b.status);
      if (cmp !== 0) return cmp;
      return a.session.localeCompare(b.session);
    });
  }

  // Flat agent list in rendered (grouped) order. Group order is each session's
  // first appearance in the urgency sort — i.e. its most urgent member's rank —
  // so an agent needing attention pulls its whole session to the top. Within a
  // group, rows sort by urgency then window name. dashboardRows() derives from
  // this, so selection indices stay valid against this list.
  visibleStates(): AgentState[] {
    if (this.visibleCache) return this.visibleCache;
    const sorted = this.sortedStates();
    const noShell = sorted.filter((s) => s.status !== AgentStatus.SHELL && s.status !== AgentStatus.DOWN);
    const filtered = this.applyFilter(noShell);

    const groups = new Map<string, AgentState[]>();
    for (const s of filtered) {
      const key = this.groupKey(s);
      const members = groups.get(key);
      if (members) members.push(s);
      else groups.set(key, [s]);
    }

    const out: AgentState[] = [];
    for (const members of groups.values()) {
      members.sort((a, b) => {
        const cmp = compareStatus(a.status, b.status);
        if (cmp !== 0) return cmp;
        return windowLabel(a).localeCompare(windowLabel(b));
      });
      out.push(...members);
    }
    this.visibleCache = out;
    return out;
  }

  dashboardRows(): DashboardRow[] {
    if (this.rowsCache) return this.rowsCache;
    const states = this.visibleStates();
    const rows: DashboardRow[] = [];
    let i = 0;
    while (i < states.length) {
      const key = this.groupKey(states[i]!);
      let j = i;
      while (j < states.length && this.groupKey(states[j]!) === key) j++;
      const members = states.slice(i, j);
      if (members.length === 1) {
        rows.push({ kind: 'agent', state: members[0]!, grouped: false });
      } else {
        const { label } = this.groupLabel(members[0]!);
        rows.push({
          kind: 'header',
          session: members[0]!.session,
          label,
          count: members.length,
          aggregate: members[0]!.status,
        });
        for (const member of members) rows.push({ kind: 'agent', state: member, grouped: true });
      }
      i = j;
    }
    this.rowsCache = rows;
    return rows;
  }

  // Row index (header lines included) of the selected agent, for scroll math.
  selectedRowIndex(): number {
    const selected = this.selectedState();
    if (!selected) return 0;
    const idx = this.dashboardRows().findIndex((r) => r.kind === 'agent' && r.state.paneId === selected.paneId);
    return Math.max(0, idx);
  }

  shellCount(): number {
    return this.states.filter((s) => s.status === AgentStatus.SHELL || s.status === AgentStatus.DOWN).length;
  }

  private applyFilter(states: AgentState[]): AgentState[] {
    if (this.filter.length === 0) return states;
    const lower = this.filter.toLowerCase();
    return states.filter(
      (s) =>
        s.session.toLowerCase().includes(lower) ||
        s.window.toLowerCase().includes(lower) ||
        (agentSessionName(s)?.toLowerCase().includes(lower) ?? false) ||
        (s.customName?.toLowerCase().includes(lower) ?? false) ||
        (s.project?.toLowerCase().includes(lower) ?? false),
    );
  }

  selectedState(): AgentState | null {
    const visible = this.visibleStates();
    if (visible.length === 0) return null;
    const idx = Math.min(this.selectedIndex, visible.length - 1);
    return visible[idx] ?? null;
  }

  setFilter(text: string): void {
    this.filter = text;
    this.filtering = true;
    this.selectedIndex = 0;
    this.invalidateViews();
  }

  getFilter(): string {
    return this.filter;
  }

  isFiltering(): boolean {
    return this.filtering;
  }

  acceptFilter(): void {
    this.filtering = false;
  }

  clearFilter(): void {
    this.filter = '';
    this.filtering = false;
    this.selectedIndex = 0;
    this.invalidateViews();
  }

  actionState(): AgentState | null {
    const target = this.actionTarget;
    if (!target) return null;
    return (
      this.states.find(
        (s) => s.paneId === target.paneId && s.agentType === target.agentType && s.panePid === target.panePid,
      ) ?? null
    );
  }

  enterSend(): void {
    this.actionTarget = this.selectedState();
    this.actionError = null;
    this.modeBeforeSend = this.mode;
    this.mode = TuiMode.SEND;
    this.sendBuffer = '';
  }

  exitSend(): void {
    this.mode = this.modeBeforeSend;
    this.actionTarget = null;
    this.actionError = null;
    this.sendBuffer = '';
  }

  enterRename(prefill: string): void {
    this.actionTarget = this.selectedState();
    this.actionError = null;
    this.modeBeforeRename = this.mode;
    this.mode = TuiMode.RENAME;
    this.renameBuffer = prefill;
  }

  exitRename(): void {
    this.mode = this.modeBeforeRename;
    this.renameBuffer = '';
    this.actionTarget = null;
  }

  enterKillConfirm(): void {
    this.actionTarget = this.selectedState();
    this.actionError = null;
    this.modeBeforeKill = this.mode;
    this.mode = TuiMode.CONFIRM_KILL;
  }

  exitKillConfirm(): void {
    this.mode = this.modeBeforeKill;
    this.actionTarget = null;
  }

  enterPassthrough(): void {
    this.actionTarget = this.selectedState();
    this.actionError = null;
    this.mode = TuiMode.PASSTHROUGH;
  }

  exitPassthrough(): void {
    this.mode = TuiMode.PREVIEW;
    this.actionTarget = null;
  }

  // Passthrough and answering both forward keys to a live preview of one pane.
  isLive(): boolean {
    return this.mode === TuiMode.PASSTHROUGH || this.mode === TuiMode.ANSWER;
  }

  // A passthrough limited to one native question form: it owns the selected
  // pane like passthrough, and returns to the previous view once it closes.
  enterAnswer(target = this.selectedState(), queued = false): void {
    this.answerEpoch++;
    this.modeBeforeAnswer =
      this.mode === TuiMode.SEND
        ? this.modeBeforeSend
        : this.mode === TuiMode.PREVIEW
          ? TuiMode.PREVIEW
          : TuiMode.DASHBOARD;
    this.actionTarget = target;
    this.actionError = null;
    this.answerOpeningAt = queued ? Date.now() : null;
    this.answerRedrawAt = null;
    this.answerInput = new AnswerInput(target?.agentType ?? '');
    this.mode = TuiMode.ANSWER;
  }

  exitAnswer(): void {
    this.answerEpoch++;
    this.mode = this.modeBeforeAnswer;
    this.actionTarget = null;
    this.answerOpeningAt = null;
    this.answerRedrawAt = null;
  }

  moveUp(): void {
    if (this.selectedIndex > 0) this.selectedIndex--;
  }

  moveDown(): void {
    const max = this.visibleStates().length - 1;
    if (this.selectedIndex < max) this.selectedIndex++;
  }

  summary(): Summary {
    return {
      total: this.states.length,
      permit: this.states.filter((s) => s.status === AgentStatus.PERMIT).length,
      question: this.states.filter((s) => s.status === AgentStatus.QUESTION).length,
      done: this.states.filter((s) => s.status === AgentStatus.DONE).length,
      busy: this.states.filter((s) => s.status === AgentStatus.BUSY).length,
    };
  }

  listWidth(cols: number): number {
    return Math.floor(cols * this.splitRatio);
  }

  startDrag(): void {
    this.dragging = true;
  }

  updateDrag(x: number, cols: number): void {
    if (!this.dragging) return;
    this.splitRatio = Math.max(MIN_SPLIT, Math.min(MAX_SPLIT, x / cols));
  }

  endDrag(): void {
    this.dragging = false;
  }

  // True when this left-press completes a double-click: the same pane pressed
  // again within DOUBLE_CLICK_MS. Resets on a match so a triple-click isn't read
  // as two overlapping doubles. `now` (ms) is injected so callers stay testable.
  registerClick(paneId: string, now: number): boolean {
    const isDouble = paneId === this.lastClickPaneId && now - this.lastClickTs <= DOUBLE_CLICK_MS;
    if (isDouble) {
      this.lastClickPaneId = null;
      this.lastClickTs = 0;
    } else {
      this.lastClickPaneId = paneId;
      this.lastClickTs = now;
    }
    return isDouble;
  }

  private clampSelection(): void {
    const max = Math.max(0, this.visibleStates().length - 1);
    if (this.selectedIndex > max) this.selectedIndex = max;
  }
}
