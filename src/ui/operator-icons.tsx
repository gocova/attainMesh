import { For, Show } from 'solid-js';
import { operatorDetails, operatorGroups } from './operator-catalog.ts';
import sprite from './operator-icons.svg?url';

export const operatorSymbol = (operation: string) => `${sprite}#${operation === 'table.edit-cells' ? 'table.range' : operation === 'table.generate-column' ? 'generator.draw' : operation}`;

export function OperatorIcon(props: { operation: string }) {
  return <Show when={operatorDetails(props.operation)}>{item =>
    <svg class="operator-icon" viewBox="0 0 24 24" aria-hidden="true" style={{ color: item().color }}>
      <use href={operatorSymbol(item().operation)} />
    </svg>
  }</Show>;
}

export function WorkspaceIcon(props: { name: 'new-table' | 'import-csv' | 'export-csv' | 'import-project' | 'key' }) {
  return <svg class="operator-icon" viewBox="0 0 24 24" aria-hidden="true">
    <use href={operatorSymbol(props.name)} />
  </svg>;
}

export function OperatorToolbar(props: { enabled: boolean; canEditCells: boolean; newTable: (trigger: HTMLButtonElement) => void; create: (operation: string) => void }) {
  return <aside class="operator-rail" aria-label="Operator palette">
    <div class="operator-toolbar" role="toolbar" aria-label="Operators" aria-orientation="vertical">
      <div class="operator-group" role="group" aria-label="Tables">
        <div class="operator-buttons"><button aria-label="New table" title="New table" onClick={event => props.newTable(event.currentTarget)}>
          <WorkspaceIcon name="new-table" />
        </button></div>
      </div>
      <For each={operatorGroups}>{group =>
        <div class="operator-group" role="group" aria-label={group.label}>
          <span class="operator-group-label" aria-hidden="true">{group.label}</span>
          <div class="operator-buttons"><For each={group.items}>{item => {
            const description = [
              item.usesProgramEditor ? 'Opens the Program Inspector' : '',
              item.usesJsonParameters ? 'Uses JSON parameters' : '',
            ].filter(Boolean).join('. ');
            return <button aria-label={`Add ${item.label.toLowerCase()}`}
              class={[item.usesProgramEditor && 'operator-button-program', item.usesJsonParameters && 'operator-button-json'].filter(Boolean).join(' ')}
              title={description ? `${item.label} · ${description}` : item.label}
              aria-description={description || undefined}
              disabled={!props.enabled || (item.operation === 'table.edit-cells' && !props.canEditCells)}
              onClick={() => props.create(item.operation)}><OperatorIcon operation={item.operation} /></button>;
          }}</For></div>
        </div>
      }</For>
    </div>
  </aside>;
}
