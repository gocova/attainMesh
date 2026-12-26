# Isolated Solid Flow and Drawflow comparison

Run these commands from this directory to install the prototype's own lockfile, check the adapters and serve the production build.

```sh
npm ci
npx tsc
npx vite build
npx vite preview --host 127.0.0.1 --port 4173 --strictPort
```

In another terminal, run `node check.mjs` against the preview. The same sequence checks native pointer connections, invalid and cancelled connections, external node identity, selection, drag and position undo, pan, zoom, deletion, unmount/remount, and keyboard-operated connect and history controls. Install Chromium with `npx playwright install chromium` or set `CHROME_BIN` to an existing Chromium executable. The script writes `command-results.json` in the working directory. To preserve the checked-in observation, invoke the script by absolute path from a scratch directory.

Run `node representative.mjs` with the preview running and a foreground Chromium window on a representative 60 Hz display. It writes `representative-with-table.json` in the working directory. Record hardware, OS, browser version, refresh rate and viewport with new results. Each candidate uses a fresh page per workload, one warmup and five alternating 30-step drags. The 40-node workload has 39 edges. The larger workload has 100 nodes, 150 edges and 1,000 rendered table rows. It includes wraparound links and acts as a rendering stress workload. Use the requested build files and gzip each file at Node zlib level 9, counting each file once per path. Report CSS separately.

The frame samples describe short windows around scripted drags and can include idle frames. The heap metric covers retained JS after forced GC. The unmount check covers DOM removal and clean remount. Native handle keyboard support, command-backed arrow-key movement, retained-listener checks, and integrated graph and router measurements remain open. The [stage ledger](../STATUS.md) records the original setup, results and approved decision.
