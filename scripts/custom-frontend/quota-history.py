"""Build an optional local-only snapshot of Codex weekly quota observations."""

import datetime
import json
import os
from pathlib import Path
import subprocess
import time

WEEK = 7 * 86400
ROOT = Path(__file__).resolve().parents[2]


def observations():
    sessions = Path.home() / ".codex" / "sessions"
    now = int(time.time())
    start = now - 91 * 86400
    first = datetime.datetime.fromtimestamp(start - 86400).strftime("%Y/%m/%d")
    folders = [p for p in sessions.glob("*/*/*") if p.is_dir() and p >= sessions / first]
    if not folders:
        raise SystemExit("No recent local Codex sessions found.")
    # Only inspect token counters. Never copy session identifiers or message text.
    pattern = r'^\{"timestamp":"[^"]+",.{0,60}"type":"event_msg","payload":\{"type":"token_count".*"rate_limits":\{'
    args = ["rg", "--no-filename", "--max-columns", "8192", "--no-ignore",
            "--threads", "2", "-g", "rollout-*.jsonl", pattern, *folders]
    rows = set()
    with subprocess.Popen(args, stdout=subprocess.PIPE) as proc:
        for line in proc.stdout:
            try:
                event = json.loads(line)
                data = event["payload"]
                if event["type"] != "event_msg" or data["type"] != "token_count":
                    continue
                quota = data["rate_limits"]
                at = datetime.datetime.fromisoformat(event["timestamp"].replace("Z", "+00:00"))
                t = int(at.timestamp())
                if not start <= t <= now or quota.get("limit_id") != "codex":
                    continue
                for slot in ("primary", "secondary"):
                    window = quota.get(slot)
                    if not window or window.get("window_minutes") != 10080:
                        continue
                    reset, used = window["resets_at"], window["used_percent"]
                    if 0 <= used <= 100 and t < reset <= t + WEEK + 60:
                        rows.add((t, reset, used))
            except (ValueError, KeyError, TypeError, AttributeError):
                continue
        if proc.wait() not in (0, 1):
            raise SystemExit("Could not read quota counters.")
    return rows


def compact(rows):
    # Provider timestamps jitter by a second. Only compress the interior of a
    # flat stretch, retaining observed boundaries and offline gaps.
    groups = {}
    anchor = None
    for t, reset, used in sorted(rows, key=lambda row: (-row[1], row[0])):
        if anchor is None or anchor - reset > 2:
            anchor = reset
        groups.setdefault(anchor, set()).add((t, used))
    for reset, points in groups.items():
        prev = None
        saved = None
        for t, used in sorted(points):
            if prev and used == prev[1] and t - saved[0] < 900:
                prev = (t, used)
                continue
            if prev and prev != saved:
                yield (prev[0], reset, prev[1])
            saved = prev = (t, used)
            yield (t, reset, used)
        if prev != saved:
            yield (prev[0], reset, prev[1])


if __name__ == "__main__":
    counters = observations()
    if not counters:
        raise SystemExit("No Codex weekly quota reports found.")
    snapshot = sorted(compact(counters))
    os.umask(0o077)
    target = ROOT / ".t3/forecast-quota.json"
    target.parent.mkdir(exist_ok=True)
    temp = target.with_suffix(".tmp")
    with temp.open("w") as out:
        json.dump(snapshot, out, separators=(",", ":"), allow_nan=False)
    temp.replace(target)
    print(f"{len(counters)} weekly reports, {len(snapshot)} saved points.")
