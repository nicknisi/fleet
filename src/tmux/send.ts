import { tmux, tmuxOrThrow } from './ipc.ts';

function sendPaneInput(
  paneId: string,
  args: string[],
  label: string,
  expectedPid?: number,
  expectedCommand?: 'agy',
): void {
  if (expectedPid === undefined && expectedCommand === undefined) {
    tmuxOrThrow(args, label);
    return;
  }
  if (!/^%\d+$/.test(paneId) || expectedPid === undefined || !Number.isSafeInteger(expectedPid) || expectedPid <= 0) {
    throw new Error('Invalid pane input target');
  }
  const owner = `#{==:#{pane_pid},${expectedPid}}`;
  const command = args.map((arg) => `'${arg.replaceAll("'", "'\\''")}'`).join(' ');
  if (expectedCommand === undefined) {
    tmuxOrThrow(['if-shell', '-F', '-t', paneId, owner, command], label);
    return;
  }
  // A shell can outlive its foreground Antigravity client with the same
  // pane_pid. Check both in tmux's command queue before delivering input.
  const condition = `#{&&:${owner},#{==:#{pane_current_command},${expectedCommand}}}`;
  const rejected = 'Antigravity no longer owns the pane input';
  const output = tmuxOrThrow(
    ['if-shell', '-F', '-t', paneId, condition, command, `display-message -p '${rejected}'`],
    label,
  );
  if (output.trim() === rejected) throw new Error(rejected);
}

export function sendKeys(paneId: string, text: string, expectedPid?: number, expectedCommand?: 'agy'): void {
  const send = (args: string[], label: string) => sendPaneInput(paneId, args, label, expectedPid, expectedCommand);
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    // Retain the existing newline key even when the target has paste mode off.
    if (i > 0) send(['send-keys', '-t', paneId, 'M-Enter'], 'send-keys M-Enter failed');
    const line = lines[i]!;
    if (line.length === 0) continue;
    // Paste boundaries distinguish queued text from the following key. tmux
    // adds markers only when the target has requested bracketed paste.
    const buffer = `fleet-send-${process.pid}-${crypto.randomUUID()}`;
    try {
      tmuxOrThrow(['load-buffer', '-b', buffer, '-'], 'load-buffer failed', line);
      send(['paste-buffer', '-p', '-d', '-b', buffer, '-t', paneId], 'paste-buffer failed');
    } finally {
      // -d normally removes it; also clean up if delivery fails. Leave the
      // user's existing buffers alone and preserve any original send error.
      tmux(['delete-buffer', '-b', buffer]);
    }
  }
  send(['send-keys', '-t', paneId, 'Enter'], 'send-keys Enter failed');
}

// Send a sequence of tmux key NAMES (e.g. ['1'], ['Enter'], ['Escape']) — the
// resolved answer to a permission dialog (see state/permit-keys.ts). No -l:
// tmux translates named keys itself; single characters pass through as those
// keys. `--` guards a hypothetical key spec starting with '-'.
export function sendKeyNames(paneId: string, keys: string[], expectedPid?: number, expectedCommand?: 'agy'): void {
  for (const key of keys) {
    sendPaneInput(
      paneId,
      ['send-keys', '-t', paneId, '--', key],
      'send-keys named key failed',
      expectedPid,
      expectedCommand,
    );
  }
}

const KEYS_PER_COMMAND = 256;
const SPECIAL_KEY_NAMES = new Map<number, string>([
  [0x0d, 'Enter'],
  [0x7f, 'BSpace'],
  [0x09, 'Tab'],
]);
const ARROW_NAMES = new Map<number, string>([
  [0x41, 'Up'],
  [0x42, 'Down'],
  [0x43, 'Right'],
  [0x44, 'Left'],
]);

export function sendRawKey(paneId: string, data: Buffer, expectedPid?: number, expectedCommand?: 'agy'): void {
  const send = (args: string[], label: string) => sendPaneInput(paneId, args, label, expectedPid, expectedCommand);
  // Keep tmux's encoding for recognized leading keys: named arrows work in
  // copy mode and adapt to the target's application cursor mode. Consume the
  // whole recognized prefix rather than dropping everything after its first key.
  let offset = 0;
  while (offset < data.length) {
    const keys: string[] = [];
    while (offset < data.length && keys.length < KEYS_PER_COMMAND) {
      const first = data[offset]!;
      const third = data[offset + 2];
      const arrow =
        first === 0x1b && data[offset + 1] === 0x5b && third !== undefined ? ARROW_NAMES.get(third) : undefined;
      const key =
        arrow ??
        SPECIAL_KEY_NAMES.get(first) ??
        (first >= 0x01 && first <= 0x1a ? `C-${String.fromCharCode(first + 0x60)}` : undefined);
      if (key === undefined) break;
      keys.push(key);
      offset += arrow === undefined ? 1 : 3;
    }
    if (keys.length === 0) break;
    send(['send-keys', '-t', paneId, '--', ...keys], 'send-keys named keys failed');
  }

  // Forward the rest unchanged. In particular, an unrecognized escape
  // sequence must not become a bare Escape, and partial UTF-8 must not be
  // decoded. Leave escape/paste payloads opaque after this point.
  // Bound both paths so large reads fit within tmux's message size limit.
  for (; offset < data.length; offset += KEYS_PER_COMMAND) {
    const chunk = data.subarray(offset, offset + KEYS_PER_COMMAND);
    send(
      ['send-keys', '-t', paneId, '-H', ...Array.from(chunk, (byte) => byte.toString(16).padStart(2, '0'))],
      'send-keys raw bytes failed',
    );
  }
}
