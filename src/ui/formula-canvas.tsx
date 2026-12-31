import { createMemo, For } from 'solid-js';
import { tokenizeFormula } from './formula-canvas.ts';

export function FormulaTokens(props: { text: string; label?: string }) {
  const tokens = createMemo(() => tokenizeFormula(props.text));
  return <code class="formula-display" aria-label={props.label}>
    <For each={tokens()}>{(token) =>
      <span class={`formula-token-${token.kind}`}>{token.text}</span>
    }</For>
  </code>;
}
