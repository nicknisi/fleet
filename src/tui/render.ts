import { TuiMode, type TuiApp } from './app.ts';
import { renderHeader, renderSessionList, renderFooter } from './dashboard.ts';
import { renderPreviewWithCursor, type PreviewRender } from './preview.ts';
import { renderSendMode } from './send.ts';
import { renderRenameMode } from './rename.ts';
import { renderKillConfirm } from './kill.ts';
import { renderHelp } from './help.ts';
import { renderDecision } from './decision.ts';
import { C } from '../terminal/colors.ts';
import { truncateAnsi, visibleLength } from '../terminal/ansi.ts';
import type { TerminalSize } from '../terminal/terminal.ts';

// DEC private mode 2026 (synchronized output): the terminal holds the screen
// update until the frame is complete.
const SYNC_BEGIN = '\x1b[?2026h';
const SYNC_END = '\x1b[?2026l';
const WRAP_OFF = '\x1b[?7l';
const WRAP_ON = '\x1b[?7h';

export function render(app: TuiApp, size: TerminalSize): string {
  const out: string[] = [];
  const { cols, rows } = size;
  const writeLine = (line = '', newline = true) => {
    // With wrap disabled, a full row leaves the cursor in its last cell.
    // Erase before drawing so that cell and its glyph are preserved.
    out.push('\x1b[K', line);
    if (newline) out.push('\r\n');
  };

  // Draw each frame as one synchronized update with the cursor hidden. A slow
  // or loaded terminal may otherwise show a part-drawn frame, with the
  // passthrough caret's visible cursor wherever the write had reached.
  // Terminals without mode 2026 ignore it. Then home the cursor and overwrite
  // in place (no screen clear, to avoid flicker).
  // Terminals and Fleet can disagree on glyph width. One wide preview row
  // must not wrap and scroll the already-drawn header out of the screen.
  out.push(SYNC_BEGIN, '\x1b[?25l', '\x1b[H', WRAP_OFF);

  if (cols < 20 || rows < 6) {
    writeLine(`${C.gray}Terminal too small${C.reset}`, false);
    out.push(WRAP_ON, '\x1b[?25l', SYNC_END);
    return out.join('');
  }

  // Header (may be multiple lines)
  const headerLines = renderHeader(app, cols);
  for (const hl of headerLines) {
    writeLine(hl);
  }

  const footerLines = renderFooter(app, cols);
  if (app.actionError) footerLines.unshift(truncateAnsi(`${C.red}${app.actionError}${C.reset}`, cols));
  // Every row between header and footer — all of them are written each frame
  // (the fill loop below), so no row can carry a stale previous frame.
  const contentRows = rows - headerLines.length - footerLines.length;
  let linesWritten = 0;
  // Absolute (1-indexed) screen position of the passthrough caret, applied at
  // the end of the frame. null → hide the hardware cursor (every non-passthrough
  // frame), so the caret only ever shows where you're actually typing.
  let cursorPos: { line: number; col: number } | null = null;

  // SEND/RENAME/CONFIRM_KILL share one modal shape: a spacer, then the modal's
  // lines. null = not a modal mode (or nothing selected — fill loop blanks it).
  const modalLines = ((): string[] | null => {
    const selected = app.actionState() ?? app.actionTarget;
    if (!selected) return null;
    switch (app.mode) {
      case TuiMode.SEND:
        return renderSendMode(selected, app.sendBuffer, cols);
      case TuiMode.RENAME:
        return renderRenameMode(selected, app.renameBuffer, cols);
      case TuiMode.CONFIRM_KILL:
        return renderKillConfirm(selected);
      default:
        return null;
    }
  })();

  if (app.mode === TuiMode.HELP || app.mode === TuiMode.DECISION) {
    // Full-screen read-only overlay: help, or the state-provenance panel for
    // the selected agent (falls back to help's blank frame if nothing selected).
    const selected = app.selectedState();
    const overlayLines = app.mode === TuiMode.DECISION && selected ? renderDecision(selected) : renderHelp();
    for (let i = 0; i < contentRows; i++) {
      writeLine(truncateAnsi(overlayLines[i] ?? '', cols));
      linesWritten++;
    }
  } else if (modalLines) {
    writeLine();
    linesWritten++;
    for (let i = 0; i < contentRows - 1 && i < modalLines.length; i++) {
      writeLine(truncateAnsi(modalLines[i]!, cols));
      linesWritten++;
    }
  } else if (app.mode === TuiMode.PREVIEW || app.isLive()) {
    const isPassthrough = app.isLive();
    const selected = isPassthrough ? app.actionState() : app.selectedState();
    const listWidth = app.listWidth(cols);
    const previewWidth = cols - listWidth - 1;

    writeLine();
    linesWritten++;
    // contentRows - 1: the spacer above consumed one content row.
    const sessionLines = renderSessionList(app, contentRows - 1, listWidth);
    const emptyPreview: PreviewRender = { lines: [], cursor: null };
    const preview = selected
      ? renderPreviewWithCursor(
          selected,
          previewWidth,
          contentRows - 1,
          isPassthrough,
          app.spinnerFrame,
          app.preview,
          app.mode === TuiMode.ANSWER ? 'ANSWER' : 'LIVE',
        )
      : emptyPreview;
    const previewLines = preview.lines;
    // Map the preview-relative caret to an absolute screen cell. Preview array
    // index r renders at screen line (headerLines.length + 2 + r) — one header
    // block, then the spacer row consumed by the split loop. The caret sits in
    // the preview column, which starts one past the divider at listWidth + 2.
    if (isPassthrough && preview.cursor) {
      cursorPos = {
        line: headerLines.length + 2 + preview.cursor.row,
        col: listWidth + 2 + preview.cursor.col,
      };
    }

    for (let row = 0; row < contentRows - 1; row++) {
      const sessionLine = sessionLines[row] ?? '';
      const previewLine = previewLines[row] ?? '';
      // Must be the same width function the layout builders pad with — a
      // code-unit count (string .length) disagrees on surrogate-pair glyphs
      // like nerd-font icons in window names, shifting the divider per row.
      const sessionVis = visibleLength(sessionLine);
      const padding = ' '.repeat(Math.max(0, listWidth - sessionVis));
      // Divider affordance: a dim thin line at rest, a bright heavy line the
      // moment the cursor enters the grab zone (hover) or a drag is underway —
      // the glyph visibly thickens so users can tell the line is draggable.
      const divider = app.dragging
        ? `${C.cyanBold}┃${C.reset}`
        : app.hoverDivider
          ? `${C.cyan}┃${C.reset}`
          : `${C.gray}│${C.reset}`;
      // Preview content is untrusted captured pane ANSI and may leave an open
      // SGR (e.g. a diff line's background). Seal the boundary with a literal
      // reset — unconditional, since the leaking codes are real ANSI even when
      // our own colors are disabled — so it can't bleed through `\x1b[K` or
      // into the next row's list column.
      writeLine(sessionLine + padding + divider + previewLine + '\x1b[0m');
      linesWritten++;
    }
  } else {
    // Dashboard mode — contentRows - 1 list rows after the spacer.
    writeLine();
    linesWritten++;
    const sessionLines = renderSessionList(app, contentRows - 1, cols);
    for (const line of sessionLines) {
      writeLine(line);
      linesWritten++;
    }
  }

  // Clear remaining content rows
  while (linesWritten < contentRows) {
    writeLine();
    linesWritten++;
  }

  // Footer (last rows)
  const footerStart = rows - footerLines.length + 1;
  for (let i = 0; i < footerLines.length; i++) {
    out.push(`\x1b[${footerStart + i};1H`);
    writeLine(footerLines[i]!, false);
  }

  // Caret: show the hardware cursor at the passthrough typing position, or hide
  // it (idempotent) on every other frame. Last write wins over the footer's
  // trailing cursor position.
  out.push(WRAP_ON);
  if (cursorPos) out.push(`\x1b[${cursorPos.line};${cursorPos.col}H\x1b[?25h`);
  else out.push('\x1b[?25l');

  out.push(SYNC_END);
  return out.join('');
}
