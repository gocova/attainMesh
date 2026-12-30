import { createSimulationHandler } from './simulation-handler.ts';
import type { SimulationWorkerRequest } from './simulation-protocol.ts';

const handler = createSimulationHandler();
self.onmessage = (event: MessageEvent<SimulationWorkerRequest>) => {
  for (const reply of handler.handle(event.data)) self.postMessage(reply);
};
