import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { Browser, Page } from '@playwright/test';

type RequestKind = 'table-preview' | 'run' | 'replay';
interface BrowserProbe {
  start(event: 'click' | 'input', kind: RequestKind, previousDraw?: string): void;
  finish(): Record<string, number | boolean | undefined>;
}

export interface PhaseProbe {
  phase(name: string, event: 'click' | 'input', request: RequestKind | null,
    action: () => Promise<void>, previousDraw?: string): Promise<void>;
  close(): void;
}

export async function createPhaseProbe(browser: Browser, page: Page): Promise<PhaseProbe> {
  const mode = process.env.WORKER_BENCH_PROBE;
  if (mode === 'footprint') {
    if (process.platform !== 'darwin') throw new Error('The physical footprint sampler requires macOS.');
    const cdp = await browser.newBrowserCDPSession();
    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
    await cdp.detach();
    const pid = processInfo.find(item => item.type === 'browser')?.id;
    if (!pid) throw new Error('Chromium did not report its browser PID.');
    const sampler = spawn('python3', ['scripts/sample-chromium-footprint.py', String(pid)], {
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    let workersStarted = 0;
    page.on('worker', () => { workersStarted++; });
    const lines = createInterface({ input: sampler.stdout })[Symbol.asyncIterator]();
    async function command(value: string) {
      sampler.stdin.write(value + '\n');
      const line = await lines.next();
      if (line.done) throw new Error('Chromium footprint sampler exited early.');
      return JSON.parse(line.value);
    }
    return {
      async phase(name, _event, _request, action) {
        await command('begin');
        const workersBefore = page.workers().length;
        const startedBefore = workersStarted;
        try {
          await action();
        } finally {
          const measurement = await command('end');
          console.log(JSON.stringify({ probe: 'footprint', phase: name, ...measurement,
            workersBefore, workersStarted: workersStarted - startedBefore, workersAfter: page.workers().length }));
        }
      },
      close() { sampler.stdin.end(); },
    };
  }
  if (mode === 'speed') {
    await page.addInitScript(() => {
      type Request = { kind: string; requestId?: number };
      type Reply = { kind: string; requestId?: number; elapsed?: number };
      interface Phase {
        kind: RequestKind;
        previousDraw?: string;
        eventAt?: number;
        postAt?: number;
        postedAt?: number;
        replyAt?: number;
        readyAt?: number;
        workerCreatedAt?: number;
        elapsed?: number;
        requestId?: number;
      }
      let phase: Phase | undefined;
      const ready = (current: Phase) => {
        if (current.kind === 'table-preview') {
          const region = document.querySelector('section[aria-label="World table preview"]');
          const grid = region?.querySelector('.spreadsheet-grid:not([aria-hidden="true"])');
          const draw = grid?.querySelector('[data-rgcol="2"][data-rgrow="0"][data-preview-version]')?.textContent?.trim();
          return draw && /\d/.test(draw) && draw !== current.previousDraw;
        }
        if (current.kind === 'run') {
          return Array.from(document.querySelectorAll('section > p[aria-live]')).some(p =>
            p.textContent === 'Simulation complete.' && /worlds · .*peak column buffers/.test(p.nextElementSibling?.textContent ?? ''));
        }
        return Array.from(document.querySelectorAll('section[aria-label="World replay"] > p')).some(p =>
          p.textContent === 'From world replay' && p.nextElementSibling?.textContent?.startsWith('Selected node '));
      };
      const observer = new MutationObserver(() => {
        if (phase?.replyAt !== undefined && phase.readyAt === undefined && ready(phase)) {
          phase.readyAt = performance.now();
          observer.disconnect();
        }
      });
      const createdAt = new WeakMap<Worker, number>();
      const NativeWorker = window.Worker;
      window.Worker = class extends NativeWorker {
        constructor(url: string | URL, options?: WorkerOptions) {
          const start = performance.now();
          super(url, options);
          createdAt.set(this, start);
          this.addEventListener('message', ({ data }: MessageEvent<Reply>) => {
            const current = phase;
            if (!current || current.postedAt === undefined || current.replyAt !== undefined ||
                current.requestId !== data.requestId) return;
            if (data.kind !== (current.kind === 'run' ? 'complete' : current.kind)) return;
            current.replyAt = performance.now();
            current.elapsed = data.elapsed;
            observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
          });
        }
        postMessage(message: Request, options?: StructuredSerializeOptions | Transferable[]) {
          const current = phase?.kind === message.kind && phase.eventAt !== undefined ? phase : undefined;
          if (current) {
            current.postAt = performance.now();
            current.workerCreatedAt = createdAt.get(this);
            current.requestId = message.requestId;
          }
          if (Array.isArray(options)) super.postMessage(message, options);
          else super.postMessage(message, options);
          if (current) current.postedAt = performance.now();
        }
      };
      Object.assign(window, {
        stage3Probe: {
          start(event: 'click' | 'input', kind: RequestKind, previousDraw?: string) {
            const current: Phase = phase = { kind, previousDraw };
            window.addEventListener(event, () => { current.eventAt = performance.now(); }, { capture: true, once: true });
          },
          finish() {
            const current = phase;
            phase = undefined;
            observer.disconnect();
            if (!current || current.eventAt === undefined || current.postAt === undefined ||
                current.postedAt === undefined || current.replyAt === undefined || current.readyAt === undefined) {
              throw new Error(`Missing marker in speed probe: ${JSON.stringify(current)}`);
            }
            return {
              eventToPostMs: current.postAt - current.eventAt,
              workerCreatedAfterEvent: (current.workerCreatedAt ?? 0) >= current.eventAt,
              postCloneMs: current.postedAt - current.postAt,
              postedToReplyMs: current.replyAt - current.postedAt,
              replyToDomReadyMs: current.readyAt - current.replyAt,
              domReadyToVerifiedMs: performance.now() - current.readyAt,
              workerRunMs: current.elapsed,
            };
          },
        } satisfies BrowserProbe,
      });
    });
    return {
      async phase(name, event, request, action, previousDraw) {
        if (!request) return action();
        await page.evaluate(({ event, request, previousDraw }) => {
          (window as unknown as { stage3Probe: BrowserProbe }).stage3Probe.start(event, request, previousDraw);
        }, { event, request, previousDraw });
        await action();
        const phases = await page.evaluate(() => (window as unknown as { stage3Probe: BrowserProbe }).stage3Probe.finish());
        console.log(JSON.stringify({ probe: 'speed', phase: name, ...phases }));
      },
      close() {},
    };
  }
  if (mode) throw new Error('WORKER_BENCH_PROBE must be footprint or speed.');
  return { phase: (_name, _event, _request, action) => action(), close() {} };
}
