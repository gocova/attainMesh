import { createSignal, For, Show } from 'solid-js';
import type { Column, ProjectVariable } from '../model/project.ts';

export interface FormulaTextFieldProps {
  text: string;
  label: string;
  columns: readonly Column[];
  variables: readonly ProjectVariable[];
  rows?: number;
  invalid?: boolean;
  filterColumn?: (column: Column) => boolean;
  filterGlobal?: (variable: ProjectVariable) => boolean;
  onInput: (text: string) => void;
  onKeyDown?: (event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) => void;
  fieldRef?: (element: HTMLTextAreaElement) => void;
}

interface SuggestionContext {
  readonly opening: '[' | '{';
  readonly start: number;
  readonly end: number;
  readonly query: string;
}

interface FormulaSuggestion {
  readonly label: string;
  readonly insert: string;
  readonly detail: string;
}

function findSuggestionContext(text: string, caret: number): SuggestionContext | undefined {
  let opening: '[' | '{' | '' = '';
  let start = -1;
  let quoted = false;
  for (let index = 0; index < caret; index++) {
    const char = text[index];
    if (char === '\\' && (opening || quoted)) { index++; continue; }
    if (opening) {
      if (char === (opening === '[' ? ']' : '}')) opening = '';
    } else if (char === '"') {
      quoted = !quoted;
    } else if (!quoted && (char === '[' || char === '{')) {
      opening = char;
      start = index;
    }
  }
  if (!opening) return;
  let end = caret;
  const closing = opening === '[' ? ']' : '}';
  for (let index = caret; index < text.length; index++) {
    if (text[index] === '\\') { index++; continue; }
    if (text[index] === closing) { end = index + 1; break; }
  }
  return { opening, start, end, query: text.slice(start + 1, caret).replace(/\\(.)/g, '$1') };
}

function escapeName(name: string, opening: '[' | '{'): string {
  const closing = opening === '[' ? ']' : '}';
  return name.replaceAll('\\', '\\\\').replaceAll(closing, `\\${closing}`).replaceAll(opening, `\\${opening}`);
}

function referenceText(kind: 'column' | 'global', id: string, name: string, duplicate: boolean): string {
  if (!name || duplicate) return `${kind === 'column' ? 'COLUMN_ID' : 'GLOBAL_ID'}(${JSON.stringify(id)})`;
  if (kind === 'column') return `[${escapeName(name, '[')}]`;
  return `{${escapeName(name, '{')}}`;
}

let nextList = 0;

export default function FormulaTextField(props: FormulaTextFieldProps) {
  const listId = `formula-suggestions-${++nextList}`;
  const [suggestions, setSuggestions] = createSignal<readonly FormulaSuggestion[]>([]);
  const [active, setActive] = createSignal(0);
  const [focused, setFocused] = createSignal(false);
  const [listLabel, setListLabel] = createSignal('Column suggestions');
  let textarea: HTMLTextAreaElement | undefined;

  const context = () => {
    if (!focused()) return undefined;
    const text = textarea?.value ?? props.text;
    const caret = textarea?.selectionStart ?? text.length;
    return findSuggestionContext(text, caret);
  };

  const refresh = () => {
    const found = context();
    if (!found) { setSuggestions([]); setActive(0); return; }
    setListLabel(found.opening === '{' ? 'Global suggestions' : 'Column suggestions');
    const query = found.query.toLowerCase();
    let items: FormulaSuggestion[];
    if (found.opening === '[') {
      const columns = props.columns.filter(column => !column.worldVarying && (!props.filterColumn || props.filterColumn(column)));
      const counts = new Map<string, number>();
      for (const column of props.columns) counts.set(column.label, (counts.get(column.label) ?? 0) + 1);
      items = columns.filter(column => column.label.toLowerCase().includes(query))
        .map(column => ({
          label: column.label,
          insert: referenceText('column', String(column.id), column.label, (counts.get(column.label) ?? 0) > 1),
          detail: `${column.type === 'money' ? `money (${column.currency})` : column.type} · ${column.id}`,
        }));
    } else {
      const variables = (props.variables ?? []).filter(variable => !props.filterGlobal || props.filterGlobal(variable));
      const counts = new Map<string, number>();
      for (const variable of props.variables ?? []) counts.set(variable.name, (counts.get(variable.name) ?? 0) + 1);
      items = variables.filter(variable => variable.name.toLowerCase().includes(query))
        .map(variable => ({
          label: variable.name,
          insert: referenceText('global', String(variable.id), variable.name, (counts.get(variable.name) ?? 0) > 1),
          detail: `${variable.type} · ${variable.id}`,
        }));
    }
    setSuggestions(items.slice(0, 12));
    setActive(0);
  };

  function choose(index: number) {
    const found = context();
    const item = suggestions()[index];
    if (!found || !item || !textarea) return;
    const text = textarea.value;
    const end = Math.max(found.end, textarea.selectionEnd);
    const next = text.slice(0, found.start) + item.insert + text.slice(end);
    const nextCaret = found.start + item.insert.length;
    setSuggestions([]);
    props.onInput(next);
    textarea.value = next;
    textarea.setSelectionRange(nextCaret, nextCaret);
    queueMicrotask(() => textarea?.focus());
  }

  function keyDown(event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
    const items = suggestions();
    if (items.length) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const index = (active() + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        setActive(index);
        document.getElementById(`${listId}-${index}`)?.scrollIntoView({ block: 'nearest' });
        return;
      }
      if (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey)) { event.preventDefault(); choose(active()); return; }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setSuggestions([]); return; }
    }
    props.onKeyDown?.(event);
  }

  return <div class="formula-text-field">
    <textarea ref={element => { textarea = element; props.fieldRef?.(element); }} aria-label={props.label} rows={props.rows ?? 3}
      spellcheck={false} value={props.text} aria-invalid={props.invalid ? 'true' : undefined}
      aria-autocomplete="list" aria-controls={suggestions().length ? listId : undefined}
      aria-activedescendant={suggestions().length ? `${listId}-${active()}` : undefined}
      onFocus={() => { setFocused(true); queueMicrotask(refresh); }}
      onBlur={() => { setFocused(false); setSuggestions([]); }}
      onClick={refresh} onKeyUp={event => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) refresh(); }}
      onKeyDown={keyDown}
      onInput={event => {
        const element = event.currentTarget;
        props.onInput(element.value);
        refresh();
      }} />
    <Show when={focused() && suggestions().length}>
      <div id={listId} class="formula-suggestions" role="listbox" aria-label={listLabel()}>
        <For each={suggestions()}>{(item, index) =>
          <div id={`${listId}-${index()}`} role="option" aria-selected={index() === active() ? 'true' : 'false'}
            class={index() === active() ? 'formula-suggestion active' : 'formula-suggestion'}
            onMouseDown={event => { event.preventDefault(); choose(index()); }}
            onMouseEnter={() => setActive(index())}>
            <strong>{item.label}</strong><span>{item.detail}</span>
          </div>
        }</For>
      </div>
    </Show>
  </div>;
}
