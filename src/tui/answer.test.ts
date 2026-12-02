import { describe, expect, test } from 'bun:test';
import { answersQuestionInPlace, codexInputFocus, isClaudeQuestionForm, questionKind } from './answer.ts';
import { AnswerInput } from './answer-input.ts';
import { AgentStatus, type AgentState } from '../state/types.ts';

// Bottom-of-pane text captured from real Claude Code 2.1.280 in tmux.
const rule = '─'.repeat(60);
const transcript = ['❯ Ask the fixture questions.', '', '● An earlier reply that mentions Esc to cancel.'];
const screens = {
  tabs: [
    ...transcript,
    rule,
    '←  ☐ Colour  ☐ Note  ✔ Submit  →',
    '',
    'Which fixture colour should Fleet select?',
    '',
    '\x1b[36m❯ 1. Red\x1b[39m',
    '     Use the red fixture.',
    '  2. Blue',
    '     Use the blue fixture.',
    '  3. Type something.',
    rule,
    '  4. Chat about this',
    '',
    'Enter to select · Tab/Arrow keys to navigate · Esc to cancel',
    '',
  ],
  typing: [
    '←  ☒ Colour  ☐ Note  ✔ Submit  →',
    'What note should Fleet attach?',
    '❯ 3. café fixture note',
    rule,
    '  4. Chat about this',
    'Enter to select · Tab/Arrow keys to navigate · ctrl+g to edit in Vim · Esc to cancel',
  ],
  single: [
    ' ☐ Colour',
    'Which fixture colour?',
    '❯ 1. Red',
    '  2. Blue',
    '  3. Type something.',
    rule,
    '  4. Chat about this',
    'Enter to select · ↑/↓ to navigate · Esc to cancel',
  ],
  multiSelect: [
    '←  ☐ Extras  ✔ Submit  →',
    '❯ 1. [ ] Red',
    '  2. [ ] Blue',
    '  3. [ ] Type something',
    '     Submit',
    rule,
    '  4. Chat about this',
    'Enter to select · ↑/↓ to navigate · Esc to cancel',
  ],
  review: [
    '←  ☒ Colour  ☒ Note  ✔ Submit  →',
    'Review your answers',
    ' ● Which fixture colour should Fleet select?',
    '   → Blue',
    '',
    'Ready to submit your answers?',
    '',
    '❯ 1. Submit answers',
    '  2. Cancel',
  ],
};
const notForms = {
  permission: [
    ' Bash command',
    '   mkdir fleet-fixture-dir',
    ' Do you want to proceed?',
    ' ❯ 1. Yes',
    '   2. Yes, and always allow access to /fixture from this project',
    '   4. No',
    '',
    ' Esc to cancel · Tab to amend',
  ],
  planApproval: [
    '   Exit plan mode?',
    '    Claude wants to exit plan mode',
    '    ❯ 1. Yes, and switch to default (ask each time) for this session',
    '      2. No',
  ],
  answered: [
    ...screens.review,
    '● User answered Claude’s questions:',
    '  ⎿  · Which fixture colour should Fleet select? → Blue',
    rule,
    '❯ ',
    rule,
    '  ? for shortcuts',
  ],
  transcript,
  empty: [],
};

describe('Claude question form recognition', () => {
  test.each(Object.entries(screens))('recognizes the %s page', (_name, lines) => {
    expect(isClaudeQuestionForm(lines)).toBe(true);
  });

  test('recognizes the Claude 2.1.330 review with live submit controls', () => {
    const review = screens.review.filter((line) => line !== 'Ready to submit your answers?');
    expect(isClaudeQuestionForm(review)).toBe(true);
    expect(isClaudeQuestionForm(review.filter((line) => !line.includes('→ Blue')))).toBe(false);
    expect(isClaudeQuestionForm(review.filter((line) => line !== 'Review your answers'))).toBe(false);
    expect(isClaudeQuestionForm([...review, ...notForms.permission])).toBe(false);
  });

  test('recognizes a native wrapped review question without accepting unrelated intervening rows', () => {
    const review = [
      'Review your answers',
      ' │ ● Which fixture colour should Fleet select? Please include enough detail',
      ' │   about the fixture that the long question wraps.',
      '   → Blue',
      '❯ 1. Submit answers',
      '  2. Cancel',
    ];
    expect(isClaudeQuestionForm(review)).toBe(true);
    expect(isClaudeQuestionForm(review.map((line) => line.replace(' │   about', '   about')))).toBe(false);
  });

  test('recognizes a review whose heading is far above the controls in a narrow pane', () => {
    const question = [' │ ● Which', ...Array.from({ length: 12 }, () => ' │   fixture'), '   → Blue'];
    const review = ['Review your answers', ...Array(4).fill(question).flat(), '❯ 1. Submit answers', '  2. Cancel'];
    expect(isClaudeQuestionForm(review)).toBe(true);
    expect(isClaudeQuestionForm([...review, ...notForms.permission])).toBe(false);
  });

  test.each(Object.entries(notForms))('never treats %s as a question form', (_name, lines) => {
    expect(isClaudeQuestionForm(lines)).toBe(false);
  });
});

describe('rows answered in place', () => {
  const row = (agentType: string, status: AgentState['status']): AgentState => ({
    paneId: '%1',
    paneNum: 1,
    session: 's',
    window: 'w',
    windowId: '@1',
    claudeName: null,
    customName: null,
    status,
    tool: null,
    project: null,
    branch: null,
    ports: [],
    ts: 0,
    agentType,
  });

  test('asking Claude and Codex rows advertise answering in place', () => {
    expect(answersQuestionInPlace(row('claude', AgentStatus.QUESTION))).toBe(true);
    expect(answersQuestionInPlace(row('claude', AgentStatus.PERMIT))).toBe(false);
    expect(answersQuestionInPlace(row('codex', AgentStatus.QUESTION))).toBe(true);
    expect(answersQuestionInPlace(row('opencode', AgentStatus.QUESTION))).toBe(true);
    expect(answersQuestionInPlace(row('opencode', AgentStatus.PERMIT))).toBe(false);
  });
});

describe('Codex live question controls', () => {
  const queued = ['• Working (3m • esc to interrupt)', '• Queued follow-up inputs', '  ? 2 questions · 1m 5s'];
  test.each([' + ', '+'].flatMap((plus) => [`alt${plus}↓`, `shift${plus}→`].map((main) => ({ plus, main }))))(
    'accepts queued and active shortcuts %j',
    ({ plus, main }) => {
      const queue = [...queued, `    shift${plus}← to answer`];
      expect(questionKind('codex', queue)).toBe('queued');
      expect(questionKind('codex', [...queue, '', '› Ask Codex to do anything', ''])).toBe('queued');
      for (const skip of [`ctrl${plus}]`, '^]']) {
        const footer = `enter submit   ${skip} skip   ${main} main prompt`;
        for (const hint of ['', `   shift${plus}← next question`, `\n    shift${plus}← next question`]) {
          const form = ['Which colour?', '› 1. Blue', ...`${footer}${hint}`.split('\n'), ''];
          expect(questionKind('codex', form)).toBe('form');
          expect(questionKind('codex', [...form, '› A new prompt'])).toBeNull();
          expect(questionKind('codex', [...form, 'Press Enter to confirm or Esc to cancel'])).toBeNull();
        }
      }
      expect(questionKind('codex', [...queue, 'Allow command?'])).toBeNull();
    },
  );
  test('a collapsed queue permits the native composer, particles and configured status line', () => {
    const queue = [...queued, '    shift + ← to answer'];
    const screen = [...queue, '  ⠁  ⠐', '› Ask Codex to do anything', '  ⡀  ⠠', '  model max · ~/fixture · main'];
    expect(questionKind('codex', screen)).toBe('queued');
    expect(questionKind('codex', [...screen, 'Press Enter to confirm or Esc to cancel'])).toBeNull();
    expect(questionKind('codex', [...queue, 'Allow command?'])).toBeNull();
  });
  test('Codex 0.162 caret skip controls preserve async text focus and digits in Other', () => {
    const form = ['Which colour?', '› 1. Red', '  2. Other', 'enter submit   ^] skip   shift+→ main prompt'];
    expect(codexInputFocus(form, false)).toBe('async-options');
    expect(codexInputFocus(form, true)).toBe('async-editing');
    expect(
      new AnswerInput('codex').prefix(Buffer.from('café 2026 notes'), codexInputFocus(form, false)).toString(),
    ).toBe('café 2026 notes');
  });
  test('recognizes built-in question and notes footers, including a wrap', () => {
    for (const footer of [
      'tab to add notes | enter to submit answer | ←/→ to navigate questions | esc to interrupt',
      'enter to submit all | tab to add notes |\n  esc to interrupt',
      'tab or esc to clear notes | enter to submit all',
    ])
      expect(questionKind('codex', footer.split('\n'))).toBe('form');
  });
  test('permissions and quoted or incomplete controls are not answerable', () => {
    for (const lines of [
      ['Press Enter to confirm or Esc to cancel'],
      ['> enter submit   ctrl+] skip   alt+↓ main prompt'],
      ['enter submit   ctrl+] skip'],
      ['> enter submit   ^] skip   shift+→ main prompt'],
      ['enter submit   ^] skip'],
      ['  ? 1 question', 'shift+← to answer'],
      [],
    ])
      expect(questionKind('codex', lines)).toBeNull();
  });
});

test('OpenCode answers only while its question controls are live', () => {
  const footer = '  ┃ ⇆ tab  enter confirm  esc close';
  expect(questionKind('opencode', ['  ┃ Questions', footer, '  ┃', ''])).toBe('form');
  expect(questionKind('opencode', [footer, '  ┃ Send a message'])).toBeNull();
  expect(questionKind('opencode', ['  ┃ enter confirm  esc dismiss'])).toBeNull();
});
