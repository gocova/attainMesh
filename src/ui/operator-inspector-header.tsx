import { OperatorIcon } from './operator-icons.tsx';

export default function OperatorInspectorHeader(props: {
  title: string;
  titleId?: string;
  operation?: string;
  cancel?: () => void;
  apply?: () => void;
  applyLabel?: string;
  submit?: boolean;
  disabled?: boolean;
  /** Informational views replace Cancel | Apply with Close. */
  close?: () => void;
}) {
  const informational = () => props.close !== undefined;
  return <header class="transform-header">
    {informational()
      ? <button type="button" data-action="close" onClick={props.close}>Close</button>
      : <button type="button" data-action="cancel" onClick={props.cancel}>Cancel</button>}
    <h2 id={props.titleId}>
      <span class="inspector-heading-prefix" aria-hidden="true">Inspector: </span>
      {props.operation && <OperatorIcon operation={props.operation} />}
      <span class="inspector-heading-title">{props.title}</span>
    </h2>
    {informational()
      ? <span class="transform-header-spacer" aria-hidden="true" />
      : <button type={props.submit ? 'submit' : 'button'} data-action="apply" aria-label={props.applyLabel}
        disabled={props.disabled} onClick={props.apply}>Apply</button>}
  </header>;
}
