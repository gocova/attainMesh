import { For } from 'solid-js';
import { tokenizeFormula } from './formula-canvas.ts';

export function FormulaTokens(props: { text: string; label?: string }) {
  return <code class="formula-display" aria-label={props.label}>
    <For each={tokenizeFormula(props.text)}>{(token) =>
      <span class={`formula-token-${token.kind}`}>{token.text}</span>
    }</For>
  </code>;
}
