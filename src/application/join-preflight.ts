import type { InputTable } from '../model/project.ts';
import { prepareJoinPreview } from '../model/table-join.ts';
import type { JoinCommand } from '../model/table.ts';

/** Structural preview only. Reuse the five-row sample while the editor changes its payload. */
export function createJoinPreflight() {
  let previous: { left: InputTable; right: InputTable; rules: JoinCommand['rules']; preview: ReturnType<typeof prepareJoinPreview> } | undefined;
  return (left: InputTable, right: InputTable, command: JoinCommand) => {
    try {
      if (!previous || previous.left !== left || previous.right !== right || previous.rules !== command.rules) {
        previous = { left, right, rules: command.rules, preview: prepareJoinPreview(left, right, command.rules, 5) };
      }
      return { kind: 'ready' as const, ...previous.preview(command.columns), diagnostics: [] as const };
    } catch (cause) {
      return { kind: 'rejected' as const, diagnostics: [{ code: 'invalid-table-join', message: cause instanceof Error ? cause.message : 'Invalid join.' }] };
    }
  };
}
