import type { Draft } from '../model/project.ts';
import { matchesDraft, type RunIdentity } from '../services/run.ts';
export function createSimulationRun<Manifest extends RunIdentity, Result>(
  execute: (request: { kind: 'run'; manifest: Manifest }, signal: AbortSignal, progress: (completed: number) => void) => Promise<Result>,
  getDraft: () => Draft | undefined,
) {
  let active: AbortController | undefined;

  async function start(manifest: Manifest, observer: {
    progress(completed: number): void;
    complete(result: Result): void;
    failed(cause: unknown, cancelled: boolean): void;
    settled(): void;
  }) {
    active?.abort();
    const task = new AbortController();
    active = task;
    try {
      const result = await execute({ kind: 'run', manifest }, task.signal, completed => {
        if (active === task) observer.progress(completed);
      });
      const latest = getDraft();
      if (active === task && !task.signal.aborted && latest && matchesDraft(manifest, latest)) {
        observer.complete(result);
      }
    } catch (cause) {
      if (active === task) observer.failed(cause, task.signal.aborted);
    } finally {
      if (active === task) {
        active = undefined;
        observer.settled();
      }
    }
  }

  return {
    start,
    cancel: () => active?.abort(),
    invalidate() {
      const task = active;
      active = undefined;
      task?.abort();
    },
  };
}
