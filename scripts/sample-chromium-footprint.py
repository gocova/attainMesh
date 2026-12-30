"""Sample summed macOS physical footprint for Chromium and its descendants."""

import ctypes as c
import json
import select
import sys
import time


class Usage(c.Structure):
    _fields_ = [("uuid", c.c_ubyte * 16)] + [
        (field, c.c_uint64)
        for field in (
            "user", "system", "idle", "interrupt", "pageins", "wired", "resident",
            "footprint", "start", "exit",
        )
    ]


libproc = c.CDLL("/usr/lib/libproc.dylib", use_errno=True)
libproc.proc_listchildpids.argtypes = [c.c_int, c.c_void_p, c.c_int]
libproc.proc_pid_rusage.argtypes = [c.c_int, c.c_int, c.c_void_p]
root = int(sys.argv[1])


def sample():
    total, missing = 0, 0
    pending = [root]
    visited = set()
    while pending:
        pid = pending.pop()
        if pid in visited:
            continue
        visited.add(pid)
        usage = Usage()
        if libproc.proc_pid_rusage(pid, 0, c.byref(usage)) != 0:
            if pid == root:
                raise OSError(c.get_errno(), "Cannot sample the browser process")
            missing += 1
            continue
        total += usage.footprint
        children = (c.c_int * 256)()
        count = libproc.proc_listchildpids(pid, children, c.sizeof(children))
        if count >= c.sizeof(children):
            raise RuntimeError("Chromium descendants exceeded the PID buffer")
        pending.extend(child for child in children if child > 0)
    return total, len(visited), missing


def reply(value):
    print(json.dumps(value), flush=True)


def measure():
    footprint, processes, missing = sample()
    start = last_sample = time.monotonic()
    peak = footprint
    max_gap = 0
    samples = 1
    baseline = footprint
    reply({"baselineBytes": baseline})
    while True:
        ready, _, _ = select.select([sys.stdin], [], [], max(0, last_sample + 0.002 - time.monotonic()))
        end = bool(ready)
        if end and sys.stdin.readline().strip() != "end":
            raise RuntimeError("Expected end of the sampling window")
        footprint, process_count, missed = sample()
        now = time.monotonic()
        peak = max(peak, footprint)
        processes = max(processes, process_count)
        missing += missed
        max_gap = max(max_gap, (now - last_sample) * 1000)
        last_sample = now
        samples += 1
        if end:
            reply({
                "baselineBytes": baseline, "peakBytes": peak, "endBytes": footprint,
                "samples": samples, "maxProcesses": processes, "missedPids": missing,
                "windowMs": round((now - start) * 1000, 2), "maxGapMs": round(max_gap, 2),
            })
            return


for command in sys.stdin:
    if command.strip() != "begin":
        raise RuntimeError("Expected begin of the sampling window")
    measure()
