import { autocompletion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, redo, redoDepth, undo, undoDepth } from '@codemirror/commands';
import { forceLinting, linter, type Diagnostic as CodeMirrorDiagnostic } from '@codemirror/lint';
import { EditorSelection, EditorState, type Range } from '@codemirror/state';
import {
  Decoration, EditorView, keymap, placeholder, ViewPlugin, type DecorationSet, type ViewUpdate,
} from '@codemirror/view';
import type { FormulaDiagnostic } from '../core/formula.ts';
import type { Column, ProjectVariable } from '../model/project.ts';
import type { FormulaToken } from './formula-tokens.ts';
import type { findSuggestionContext } from './formula-reference.ts';

export interface FormulaTextModeOptions {
  readonly host: HTMLElement;
  readonly text: string;
  readonly columns: readonly Column[];
  readonly variables: readonly ProjectVariable[];
  readonly diagnostics: readonly FormulaDiagnostic[];
  readonly initialSelection?: { readonly start: number; readonly end: number };
  readonly onChange: (text: string) => void;
  readonly onToggleMode: () => void;
  readonly onHistoryChange?: (state: FormulaTextHistoryState) => void;
  readonly tokenize: (text: string) => readonly FormulaToken[];
  readonly findSuggestionContext: typeof findSuggestionContext;
  readonly referenceText: (kind: 'column' | 'global', id: string, name: string, duplicate: boolean) => string;
  readonly completionFilter: (text: string, start: number, end: number) => ((value: Column | ProjectVariable) => boolean) | undefined;
}

export interface FormulaTextModeUpdate {
  readonly text: string;
  readonly columns: readonly Column[];
  readonly variables: readonly ProjectVariable[];
  readonly diagnostics: readonly FormulaDiagnostic[];
}

export interface FormulaTextHistoryState {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

export interface FormulaTextModeHandle {
  update(options: FormulaTextModeUpdate): void;
  focus(): void;
  select(selection: { readonly start: number; readonly end: number }): void;
  replaceText(text: string): void;
  undo(): boolean;
  redo(): boolean;
  destroy(): void;
}

export type FormulaTextModeFactory = (options: FormulaTextModeOptions) => FormulaTextModeHandle;

function buildDecorations(view: EditorView, tokenize: (text: string) => readonly FormulaToken[]): DecorationSet {
  const text = view.state.doc.toString();
  const ranges: Range<Decoration>[] = [];
  let offset = 0;
  for (const token of tokenize(text)) {
    const from = offset;
    offset += token.text.length;
    if (token.kind === 'plain' || from === offset) continue;
    ranges.push(Decoration.mark({ class: `formula-token-${token.kind}` }).range(from, offset));
  }
  return Decoration.set(ranges);
}

function highlightExtension(tokenize: (text: string) => readonly FormulaToken[]) {
  return ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildDecorations(view, tokenize);
    }
    update(update: ViewUpdate) {
      if (update.docChanged) this.decorations = buildDecorations(update.view, tokenize);
    }
  }, { decorations: value => value.decorations });
}

function toCodeMirrorDiagnostic(diagnostic: FormulaDiagnostic, length: number): CodeMirrorDiagnostic {
  const from = Math.max(0, Math.min(length, diagnostic.span?.start ?? 0));
  let to = Math.max(from, Math.min(length, diagnostic.span?.end ?? from));
  if (from === to) {
    if (to < length) to++;
    else if (from > 0) {
      return {
        from: from - 1, to, severity: diagnostic.severity === 'error' ? 'error' : 'warning',
        message: diagnostic.message,
      };
    }
  }
  return { from, to, severity: diagnostic.severity === 'error' ? 'error' : 'warning', message: diagnostic.message };
}

export function createFormulaTextMode(options: FormulaTextModeOptions): FormulaTextModeHandle {
  let columns = options.columns;
  let variables = options.variables;
  let diagnostics = options.diagnostics;
  let syncing = false;

  const complete = (context: CompletionContext): CompletionResult | null => {
    const text = context.state.doc.toString();
    const match = options.findSuggestionContext(text, context.pos);
    if (!match) return null;
    const { opening, start: from, end: to } = match;
    const query = match.query.toLowerCase();
    const accepts = options.completionFilter(text, from, to);
    if (opening === '[') {
      const counts = new Map<string, number>();
      for (const column of columns) counts.set(column.label, (counts.get(column.label) ?? 0) + 1);
      const choices = columns
        .filter(column => column.label.toLowerCase().includes(query) && (!accepts || accepts(column)))
        .map(column => {
          const insert = options.referenceText('column', String(column.id), column.label, (counts.get(column.label) ?? 0) > 1);
          return {
            label: column.label,
            apply: insert,
            detail: `${column.type === 'money' ? `money (${column.currency})` : column.type} · ${column.id}`,
          };
        });
      return { from, to, options: choices, filter: false };
    }
    const counts = new Map<string, number>();
    for (const variable of variables) counts.set(variable.name, (counts.get(variable.name) ?? 0) + 1);
    const choices = variables
      .filter(variable => variable.name.toLowerCase().includes(query) && (!accepts || accepts(variable)))
      .map(variable => {
        const insert = options.referenceText('global', String(variable.id), variable.name, (counts.get(variable.name) ?? 0) > 1);
        return {
          label: variable.name,
          apply: insert,
          detail: `${variable.type} · ${variable.id}`,
        };
      });
    return { from, to, options: choices, filter: false };
  };

  const initialSelection = options.initialSelection
    ? EditorSelection.range(
      Math.max(0, Math.min(options.text.length, options.initialSelection.start)),
      Math.max(0, Math.min(options.text.length, options.initialSelection.end)),
    )
    : undefined;
  let lastHistory: FormulaTextHistoryState = { canUndo: false, canRedo: false };
  const notifyHistory = (state: EditorState) => {
    const canUndo = undoDepth(state) > 0;
    const canRedo = redoDepth(state) > 0;
    if (canUndo === lastHistory.canUndo && canRedo === lastHistory.canRedo) return;
    lastHistory = { canUndo, canRedo };
    options.onHistoryChange?.(lastHistory);
  };
  const view = new EditorView({
    parent: options.host,
    state: EditorState.create({
      doc: options.text,
      selection: initialSelection,
      extensions: [
        history(),
        keymap.of([
          { key: 'Mod-e', run: () => { options.onToggleMode(); return true; } },
          { key: 'Mod-y', run: redo, preventDefault: true },
          { key: 'Mod-Shift-z', run: redo, preventDefault: true },
          ...historyKeymap,
          ...defaultKeymap,
        ]),
        autocompletion({ override: [complete], activateOnTyping: true, interactionDelay: 0 }),
        linter(current => {
          const length = current.state.doc.length;
          return diagnostics.map(diagnostic => toCodeMirrorDiagnostic(diagnostic, length));
        }, { delay: 0 }),
        highlightExtension(options.tokenize),
        EditorView.lineWrapping,
        placeholder('Type a formula, for example ([Revenue] + [Cost]) / [Units]'),
        EditorView.contentAttributes.of({ 'aria-label': 'Formula text', spellcheck: 'false' }),
        EditorView.updateListener.of(update => {
          if (!update.docChanged && !update.transactions.length) return;
          if (update.docChanged && !syncing) options.onChange(update.state.doc.toString());
          notifyHistory(update.state);
        }),
      ],
    }),
  });
  let destroyed = false;
  queueMicrotask(() => { if (!destroyed) forceLinting(view); });

  return {
    update(next: FormulaTextModeUpdate) {
      columns = next.columns;
      variables = next.variables;
      diagnostics = next.diagnostics;
      if (view.state.doc.toString() !== next.text) {
        syncing = true;
        try {
          view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next.text } });
        } finally {
          syncing = false;
        }
      }
    },
    focus() { view.focus(); },
    select(selection) {
      const length = view.state.doc.length;
      const start = Math.max(0, Math.min(length, selection.start));
      const end = Math.max(start, Math.min(length, selection.end));
      view.dispatch({ selection: { anchor: start, head: end } });
      view.focus();
    },
    replaceText(text) {
      if (view.state.doc.toString() !== text) {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: text },
          selection: { anchor: text.length },
          userEvent: 'input.paste',
        });
      }
      view.focus();
    },
    undo() { return undo(view); },
    redo() { return redo(view); },
    destroy() {
      destroyed = true;
      view.destroy();
    },
  };
}
