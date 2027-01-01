import { OperatorIcon } from './operator-icons.tsx';

export default function OperatorInspectorHeader(props: {
  title: string;
  titleId?: string;
  operation?: string;
  cancel: () => void;
  apply?: () => void;
  applyLabel?: string;
  submit?: boolean;
  disabled?: boolean;
}) {
  return <header class="transform-header">
    <button type="button" data-action="cancel" onClick={props.cancel}>Cancel</button>
    <h2 id={props.titleId}>{props.operation && <><OperatorIcon operation={props.operation} /> </>}{props.title}</h2>
    <button type={props.submit ? 'submit' : 'button'} data-action="apply" aria-label={props.applyLabel}
      disabled={props.disabled} onClick={props.apply}>Apply</button>
  </header>;
}
