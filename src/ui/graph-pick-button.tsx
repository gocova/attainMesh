import { createEffect, onCleanup, Show } from 'solid-js';
import type { Node, Port } from '../model/project.ts';
import type { TableRevision } from '../model/table-history.ts';
import type { GraphPickController } from './graph-picking.ts';

export function syncGraphInputSelect(
  control: () => HTMLSelectElement | undefined, selected: () => string, options: () => unknown,
) {
  // The browser can reset selection when options are inserted or replaced.
  createEffect(() => ({ value: selected(), options: options() }), ({ value }) => {
    const select = control();
    if (select && select.value !== value) select.value = value;
  });
}

export default function GraphPickButton(props: {
  controller?: GraphPickController;
  fieldLabel: string;
  acceptsRevision?: (revision: TableRevision) => boolean;
  compatiblePorts?: (node: Node) => readonly Port[];
  onPickRevision?: (revision: TableRevision) => void;
  onPickNode?: (node: Node, port: Port) => void;
  returnFocus?: () => HTMLElement | null | undefined;
}) {
  let stopPicking: (() => void) | undefined;
  onCleanup(() => stopPicking?.());
  return <Show when={props.controller}>{controller => <button type="button" class="graph-pick-button" data-pick-field={props.fieldLabel}
    onClick={() => { stopPicking = controller().start({
      fieldLabel: props.fieldLabel,
      acceptsRevision: props.acceptsRevision,
      compatiblePorts: props.compatiblePorts,
      onPickRevision: props.onPickRevision,
      onPickNode: props.onPickNode,
      returnFocus: props.returnFocus?.() ?? null,
    }); }}>Pick from graph</button>}</Show>;
}
