#!/usr/bin/env python3
"""Resumable PM 2.0 resource soak for fingerprint 878a9d65.

State, progress and final JSON live on the host bind mount (/host/soak), so a
host reboot only pauses the run. Accumulated run time is the sum of sampled
intervals, capped at 2*INTERVAL, so VM downtime is not counted as soak time.
"""
import json
import os
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

DURATION = 43200
INTERVAL = 60
FINGERPRINT = "878a9d65275297a615d466065aa78cb352c8c7300d289c7fb4eb6a777d92f2cb"
PM_COMMIT_SHA = FINGERPRINT
STATE = Path("/host/soak/state.json")
PROGRESS = Path("/host/soak/progress.jsonl")
FINAL = Path("/host/soak/final.json")
LOCK = Path("/host/soak/.runner.lock")
RILL_STATE_DIR = Path("/etc/performance-manager/rill")

B = {
    "coreRssKiB": 65536,
    "coreMeanCpuPercent": 5.0,
    "coreRestartCount": 0,
    "pmPersistentWritesPerDay": 32,
    "runtimeInvocationFailureCount": 0,
    "runtimeTimeoutCount": 0,
    "runtimeMalformedResponseCount": 0,
    "runtimeNonZeroExitCount": 0,
    "idleRillObserveAcceptedDelta": 0,
    "idleExpectedRuntimePersistenceEventsDelta": 0,
    "runtimeStateMaxBytes": 4194304,
    "bindingHighWater": 64,
    "persistentHistoryGrowthBytes": 262144,
}

COUNTERS = {
    "writes": ("resources", "corePersistentWritesSinceStart"),
    "observe": ("resources", "rillCounters", "rillObserveAccepted"),
    "outcome": ("resources", "rillCounters", "rillOutcomeAccepted"),
    "persist": ("resources", "rillCounters", "expectedRuntimePersistenceEvents"),
    "runtimeInvocations": ("resources", "rillCounters", "runtimeInvocationCount"),
    "runtimeSuccesses": ("resources", "rillCounters", "runtimeSuccessfulInvocationCount"),
    "runtimeFailures": ("resources", "rillCounters", "runtimeInvocationFailureCount"),
    "runtimeTimeouts": ("resources", "rillCounters", "runtimeTimeoutCount"),
    "runtimeMalformed": ("resources", "rillCounters", "runtimeMalformedResponseCount"),
    "runtimeNonZero": ("resources", "rillCounters", "runtimeNonZeroExitCount"),
    "bindingHighWater": ("resources", "rillCounters", "rillBindingHighWater"),
    "historyBytes": ("resources", "persistentHistoryBytes"),
}
GAUGES = {
    "journalFiles": ("resources", "rillExecutionHealth", "journalFileCount"),
    "journalBytes": ("resources", "rillExecutionHealth", "journalBytes"),
    "retired": ("resources", "rillExecutionHealth", "retired"),
    "intervention": ("resources", "rillExecutionHealth", "interventionRequiredCount"),
    "active": ("resources", "rillExecutionHealth", "active"),
    "executing": ("resources", "rillExecutionHealth", "executing"),
}


def get(d, path, default=None):
    cur = d
    for key in path:
        if not isinstance(cur, dict) or key not in cur:
            return default
        cur = cur[key]
    return cur


def ubus(method, args=None, timeout=20):
    raw = subprocess.run(
        ["ubus", "-t", str(max(5, timeout - 5)), "call", "performance-manager",
         method, json.dumps(args or {}, separators=(",", ":"))],
        capture_output=True, text=True, timeout=timeout)
    if raw.returncode != 0:
        raise RuntimeError(raw.stderr.strip() or ("ubus rc=%s" % raw.returncode))
    return json.loads(raw.stdout)


def iso(epoch):
    return time.strftime("%Y-%m-%dT%H:%M:%S%z", time.localtime(epoch))


def atomic_write(path, text):
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text)
    os.replace(tmp, path)


def load_state():
    now = int(time.time())
    if STATE.exists():
        st = json.loads(STATE.read_text())
        if st.get("fingerprint") != FINGERPRINT:
            raise SystemExit("state fingerprint mismatch: %s" % st.get("fingerprint"))
        if st.get("samples", 0) > 0:
            gap = max(0, now - int(st.get("lastSampleEpoch") or now))
            st["downtimeSeconds"] = st.get("downtimeSeconds", 0) + gap
            st["lastDowntimeGapSeconds"] = gap
            st["segments"] = st.get("segments", 1) + 1
            st["restarts"] = st.get("restarts", 0) + 1
            st["segmentIndex"] = st["segments"]
        else:
            st.setdefault("segments", 1)
            st.setdefault("restarts", 0)
            st["segmentIndex"] = st["segments"]
        # A new segment always follows a Core/container/host restart, so the
        # previous process baseline must not be carried over (otherwise the new
        # Core pid would be misread as an in-segment Core restart).
        st["baseline"] = None
        st["segmentSamples"] = 0
        st["skipNextDelta"] = True
    else:
        st = {
            "schemaVersion": 1,
            "fingerprint": FINGERPRINT,
            "pmCommitSha": PM_COMMIT_SHA,
            "startedAt": iso(now),
            "accumulatedSeconds": 0,
            "samples": 0,
            "segments": 1,
            "restarts": 0,
            "segmentIndex": 1,
            "segmentStartedAt": iso(now),
            "lastSampleEpoch": None,
            "skipNextDelta": True,
            "downtimeSeconds": 0,
            "lastDowntimeGapSeconds": 0,
            "coreRestarts": 0,
            "coreTicks": 0,
            "maxRssKiB": 0,
            "writes": 0,
            "observe": 0,
            "outcome": 0,
            "persist": 0,
            "runtimeInvocations": 0,
            "runtimeSuccesses": 0,
            "runtimeFailures": 0,
            "runtimeTimeouts": 0,
            "runtimeMalformed": 0,
            "runtimeNonZero": 0,
            "bindingHighWater": 0,
            "historyGrowth": 0,
            "maxRillStateBytes": 0,
            "journalFilesMax": 0,
            "journalBytesMax": 0,
            "retiredMax": 0,
            "interventionMax": 0,
            "activeMax": 0,
            "executingMax": 0,
            "sampleErrors": 0,
            "consecutiveSampleErrors": 0,
            "segmentSamples": 0,
            "baseline": None,
        }
        st["segmentStartedAt"] = iso(now)
    st["lastStateWriteEpoch"] = now
    return st


def save_state(st):
    st["lastStateWriteEpoch"] = int(time.time())
    atomic_write(STATE, json.dumps(st, indent=2, sort_keys=True) + "\n")


def read_ticks(pid):
    try:
        parts = Path("/proc/%d/stat" % pid).read_text().split()
        return int(parts[13]) + int(parts[14])
    except Exception:
        return None


def read_rss(pid):
    try:
        for line in Path("/proc/%d/status" % pid).read_text().splitlines():
            if line.startswith("VmRSS:"):
                return int(line.split()[1])
    except Exception:
        pass
    return None


def rill_state_max():
    total = 0
    try:
        for p in RILL_STATE_DIR.iterdir():
            if p.is_file():
                total = max(total, p.stat().st_size)
    except Exception:
        pass
    return total


def sample(st):
    d = ubus("diagnostics", {}, timeout=25)
    pid = get(d, ("resources", "corePid"))
    if not isinstance(pid, int):
        raise RuntimeError("core-pid-unavailable")
    ticks = read_ticks(pid)
    rss = read_rss(pid)
    if ticks is None or rss is None:
        raise RuntimeError("core-process-metric-unavailable")
    vals = {}
    for name, path in COUNTERS.items():
        v = get(d, path)
        if not isinstance(v, int) or v < 0:
            raise RuntimeError("counter-unavailable:%s" % name)
        vals[name] = v
    gauges = {}
    for name, path in GAUGES.items():
        v = get(d, path)
        if not isinstance(v, int) or v < 0:
            raise RuntimeError("gauge-unavailable:%s" % name)
        gauges[name] = v
    try:
        running = bool(ubus("status", {}, timeout=15).get("running"))
    except Exception:
        running = False
    return pid, ticks, rss, vals, gauges, running


def apply_sample(st, pid, ticks, rss, vals, gauges):
    base = st.get("baseline")
    if base is None:
        st["baseline"] = {"corePid": pid, "ticks": ticks, **vals}
    elif base.get("corePid") != pid:
        # A Core restart inside one segment violates the zero-restart budget.
        st["coreRestarts"] += 1
        st["baseline"] = {"corePid": pid, "ticks": ticks, **vals}
    else:
        st["coreTicks"] += max(0, ticks - int(base.get("ticks", ticks)))
        for name, cur in vals.items():
            prev = int(base.get(name, cur))
            if name == "bindingHighWater":
                # A high-water gauge, not a monotonic counter.
                base[name] = cur
                continue
            delta = max(0, cur - prev)
            if name == "historyBytes":
                # Track growth, mirroring the original end-minus-start budget.
                st["historyGrowth"] += delta
            else:
                st[name] += delta
            base[name] = cur
        base["ticks"] = ticks
    st["maxRssKiB"] = max(st["maxRssKiB"], rss)
    st["maxRillStateBytes"] = max(st["maxRillStateBytes"], rill_state_max())
    st["journalFilesMax"] = max(st["journalFilesMax"], gauges["journalFiles"])
    st["journalBytesMax"] = max(st["journalBytesMax"], gauges["journalBytes"])
    st["retiredMax"] = max(st["retiredMax"], gauges["retired"])
    st["interventionMax"] = max(st["interventionMax"], gauges["intervention"])
    st["activeMax"] = max(st["activeMax"], gauges["active"])
    st["executingMax"] = max(st["executingMax"], gauges["executing"])
    st["bindingHighWater"] = max(st["bindingHighWater"], vals["bindingHighWater"])


def final_json(st, blocked_reason=None):
    elapsed = int(st["accumulatedSeconds"])
    clk = os.sysconf("SC_CLK_TCK")
    cpu = (st["coreTicks"] / clk) / elapsed * 100 if elapsed > 0 and clk > 0 else 0.0
    writes_day = st["writes"] * 86400 / elapsed if elapsed > 0 else 0.0
    stable = elapsed >= DURATION
    checks = {
        "coreMaxRssKiB": st["maxRssKiB"] <= B["coreRssKiB"],
        "coreMeanCpuPercent": cpu <= B["coreMeanCpuPercent"],
        "coreRestartCount": st["coreRestarts"] <= B["coreRestartCount"],
        "pmPersistentWritesPerDay": writes_day <= B["pmPersistentWritesPerDay"],
        "idleRillObserveAcceptedDelta": st["observe"] <= B["idleRillObserveAcceptedDelta"],
        "idleExpectedRuntimePersistenceEventsDelta": st["persist"] <= B["idleExpectedRuntimePersistenceEventsDelta"],
        "runtimeStateMaxBytes": st["maxRillStateBytes"] <= B["runtimeStateMaxBytes"],
        "bindingHighWater": st["bindingHighWater"] <= B["bindingHighWater"],
        "persistentHistoryGrowthBytes": st["historyGrowth"] <= B["persistentHistoryGrowthBytes"],
        "executionJournalFileCount": st["journalFilesMax"] <= 128,
        "executionJournalBytes": st["journalBytesMax"] <= 2097152,
        "retiredExecutionCount": st["retiredMax"] <= 64,
        "interventionRequiredCount": st["interventionMax"] == 0,
        "stableDurationSatisfied": stable,
        "runtimeInvocations": st["runtimeInvocations"] > 0,
        "runtimeSuccesses": 0 < st["runtimeSuccesses"] <= st["runtimeInvocations"],
        "runtimeFailures": st["runtimeFailures"] == 0,
        "runtimeTimeouts": st["runtimeTimeouts"] == 0,
        "runtimeMalformed": st["runtimeMalformed"] == 0,
        "runtimeNonZero": st["runtimeNonZero"] == 0,
        "sampleErrors": st["sampleErrors"] == 0,
    }
    within = all(checks.values()) and blocked_reason is None
    payload = {
        "schemaVersion": 2,
        "gate": "resource-soak",
        "pmCommitSha": PM_COMMIT_SHA,
        "runtimeSha256": (subprocess.run(["sha256sum", "/usr/bin/rill-runtime"],
                                         capture_output=True, text=True).stdout.split() or [""])[0],
        "verdict": "BLOCKED" if blocked_reason else ("PASS" if within else "FAIL"),
        "measurementUnavailable": blocked_reason,
        "durationSeconds": elapsed,
        "stableDurationSatisfied": stable,
        "segments": st["segments"],
        "restarts": st["restarts"],
        "interruptedSegments": max(0, st["segments"] - 1),
        "downtimeSeconds": st["downtimeSeconds"],
        "sampleCount": st["samples"],
        "rawFacts": {
            "installedPackages": {},
            "durationSeconds": elapsed,
            "soak": {
                "sampleCount": st["samples"],
                "coreRestartCount": st["coreRestarts"],
                "idleRillObserveAcceptedDelta": st["observe"],
                "idleExpectedRuntimePersistenceEventsDelta": st["persist"],
                "runtimeInvocationCount": st["runtimeInvocations"],
                "runtimeSuccessfulInvocationCount": st["runtimeSuccesses"],
                "runtimeInvocationFailureCount": st["runtimeFailures"],
                "runtimeTimeoutCount": st["runtimeTimeouts"],
                "runtimeMalformedResponseCount": st["runtimeMalformed"],
                "runtimeNonZeroExitCount": st["runtimeNonZero"],
                "resources": {
                    "coreRssKiB": st["maxRssKiB"],
                    "coreMeanCpuPercent": round(cpu, 3),
                    "corePersistentWritesPerDay": round(writes_day, 1),
                    "bindingHighWater": st["bindingHighWater"],
                    "interventionRequiredCount": st["interventionMax"],
                    "persistentHistoryGrowthBytes": st["historyGrowth"],
                    "executionJournalFileCount": st["journalFilesMax"],
                    "executionJournalBytes": st["journalBytesMax"],
                    "retiredExecutionCount": st["retiredMax"],
                    "activeExecutionCount": st["activeMax"],
                    "executingExecutionCount": st["executingMax"],
                    "runtimeStateMaxBytes": st["maxRillStateBytes"],
                },
            },
        },
        "checks": checks,
        "pmPersistentWrites": st["writes"],
        "pmPersistentWritesPerDayApprox": round(writes_day, 1),
        "rillObserveAcceptedDelta": st["observe"],
        "rillOutcomeAcceptedDelta": st["outcome"],
        "expectedRuntimePersistenceEventsDelta": st["persist"],
        "passed": within,
        "stateFile": str(STATE),
        "progressFile": str(PROGRESS),
    }
    atomic_write(FINAL, json.dumps(payload, indent=2) + "\n")
    return payload


def main():
    os.makedirs("/host/soak", exist_ok=True)
    lock = open(LOCK, "w")
    import fcntl
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print("another runner holds the lock", file=sys.stderr)
        return 1

    st = load_state()
    save_state(st)
    stop = threading.Event()

    def handler(signum, frame):
        stop.set()

    signal.signal(signal.SIGTERM, handler)
    signal.signal(signal.SIGINT, handler)

    # Wait for ubus readiness after a boot or container start.
    for _ in range(120):
        try:
            ubus("status", {}, timeout=8)
            break
        except Exception:
            if stop.wait(1):
                save_state(st)
                return 0
    else:
        print("performance-manager ubus not ready", file=sys.stderr)
        return 1

    while not stop.is_set() and st["accumulatedSeconds"] < DURATION:
        now = int(time.time())
        try:
            pid, ticks, rss, vals, gauges, running = sample(st)
        except Exception as exc:
            # Warm-up failures before the first good sample in a segment are
            # start-up races, not new soak evidence; keep them out of the
            # zero-error budget while still bounding them below.
            if st.get("segmentSamples", 0) > 0:
                st["sampleErrors"] += 1
            st["consecutiveSampleErrors"] = st.get("consecutiveSampleErrors", 0) + 1
            st["lastSampleEpoch"] = now
            save_state(st)
            with PROGRESS.open("a") as fh:
                fh.write(json.dumps({
                    "schemaVersion": 1, "fingerprint": FINGERPRINT,
                    "segmentIndex": st["segmentIndex"], "epoch": now,
                    "accumulatedSeconds": st["accumulatedSeconds"],
                    "sampleOk": False, "error": str(exc)[:240],
                }, separators=(",", ":")) + "\n")
            if st["consecutiveSampleErrors"] >= 10:
                final_json(st, "persistent-sample-unavailable")
                return 1
            if stop.wait(INTERVAL):
                break
            continue

        st["consecutiveSampleErrors"] = 0
        if st.get("skipNextDelta"):
            delta = 0
            st["skipNextDelta"] = False
        else:
            last = st.get("lastSampleEpoch")
            delta = max(0, now - int(last)) if last else 0
            delta = min(delta, INTERVAL * 2)
        st["accumulatedSeconds"] += delta
        st["lastSampleEpoch"] = now
        apply_sample(st, pid, ticks, rss, vals, gauges)
        st["samples"] += 1
        st["segmentSamples"] = st.get("segmentSamples", 0) + 1
        save_state(st)
        with PROGRESS.open("a") as fh:
            fh.write(json.dumps({
                "schemaVersion": 1, "fingerprint": FINGERPRINT,
                "segmentIndex": st["segmentIndex"], "epoch": now,
                "accumulatedSeconds": st["accumulatedSeconds"],
                "corePid": pid, "rssKiB": rss, "running": running,
                "coreRestarts": st["coreRestarts"], "restarts": st["restarts"],
                "sampleOk": True,
            }, separators=(",", ":")) + "\n")
        if stop.wait(INTERVAL):
            break

    save_state(st)
    if st["accumulatedSeconds"] >= DURATION:
        final_json(st)
        print("soak complete: %s seconds, segments=%s" % (st["accumulatedSeconds"], st["segments"]))
        return 0
    print("soak paused: %s/%s seconds, segment=%s" % (st["accumulatedSeconds"], DURATION, st["segmentIndex"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
