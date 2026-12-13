#!/usr/bin/env python3
"""Validate the Weave plan or list tasks ready for assignment (Python 3.9+)."""

import argparse
import json
import re
from graphlib import TopologicalSorter
from pathlib import Path


DOCS = Path(__file__).resolve().parents[1] / "docs"
STATUSES = ("pending", "running", "review", "passed", "blocked")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def load(path):
    data = json.loads(path.read_text(encoding="utf-8"))
    require(isinstance(data, dict), f"{path.name}: expected a JSON object")
    return data


def index(records, prefix, count):
    expected = {f"{prefix}{n:02}" for n in range(1, count + 1)}
    by_id = {row["id"]: row for row in records}
    require(len(records) == count and by_id.keys() == expected,
            f"Expected {prefix}01–{prefix}{count} exactly once each")
    return by_id


def read_plan(suffix, language, alternate):
    path = DOCS / f"implementation-tasks{suffix}.json"
    data = load(path)
    require(data["version"] == 1 and data["language"] == language
            and data["alternate"] == alternate, f"{path.name}: invalid metadata")
    tasks = index(data["tasks"], "W", 22)
    tests = index(data["tests"], "T", 24)
    rows = {}
    for key, task in tasks.items():
        gate = "human" if key in {"W08", "W14", "W21"} else "automated"
        require(task["acceptance"] == gate, f"{key}: invalid approval gate")
        start, end = task["window"]
        deps, scope = task["dependsOn"], task["scope"]
        require(type(start) is int and type(end) is int and 0 <= start < end,
                f"{key}: invalid time window")
        require(isinstance(deps, list) and len(set(deps)) == len(deps)
                and set(deps) <= tasks.keys(), f"{key}: invalid dependencies")
        require(task["owner"] in set("ABCDEFQ"), f"{key}: invalid owner")
        require(isinstance(scope, list) and scope and all(isinstance(p, str) and p.strip() for p in scope),
                f"{key}: missing file scope")
        rows[key] = [task["owner"], " ".join(deps) or "—", f"{start}–{end}",
                     task["title"], task["done"]]
    for key, test in tests.items():
        number = int(key[1:])
        gate = "conditional" if number == 13 else "M2" if 7 <= number <= 12 else "M1"
        require(test["gate"] == gate and test["task"] in tasks, f"{key}: invalid gate or task")
        rows[key] = [gate, test["task"], test["title"], test["pass"]]
    for name in ("implementation-plan", "implementation-guide"):
        check_table(DOCS / f"{name}{suffix}.md", rows)
    # Text may differ by language. All other fields must match.
    for task in tasks.values():
        del task["title"], task["done"]
    for test in tests.values():
        del test["title"], test["pass"]
    return tasks, tests


def check_table(path, expected):
    missing = set(expected)
    for line_num, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.startswith("|"):
            continue
        key, *fields = (cell.strip() for cell in line.strip().strip("|").split("|"))
        if re.fullmatch(r"[WT]\d+", key):
            require(key in missing and all(fields) and fields == expected[key],
                    f"{path.name}:{line_num}: duplicate or inconsistent row {key}")
            missing.remove(key)
    require(not missing, f"{path.name}: missing rows {sorted(missing)}")


def check_schedule(tasks, tests):
    graph = {key: task["dependsOn"] for key, task in tasks.items()}
    ancestors = {}
    last_by_owner = {}
    for key in TopologicalSorter(graph).static_order():
        ancestors[key] = {key}.union(*(ancestors[dep] for dep in graph[key]))
    for key in sorted(tasks, key=lambda k: tasks[k]["window"]):
        start, _ = tasks[key]["window"]
        owner = tasks[key]["owner"]
        previous = last_by_owner.get(owner)
        require(not previous or tasks[previous]["window"][1] <= start,
                f"{key} overlaps {previous} for owner {owner}")
        last_by_owner[owner] = key
        for dep in graph[key]:
            require(tasks[dep]["window"][1] <= start, f"{key} starts before {dep} finishes")
    for key, test in tests.items():
        if test["gate"] == "M1":
            require(test["task"] in ancestors["W14"], f"W14 does not cover {key}")
        require(test["task"] in ancestors["W21"], f"W21 does not cover {key}")
    require(ancestors["W21"] == tasks.keys(), "Tasks disconnected from final delivery")


def ready_tasks(tasks, state):
    for key, status in state.items():
        require(key in tasks and status in STATUSES, f"Invalid state: {key}={status}")
    ready = []
    for key, task in sorted(tasks.items()):
        status = state.get(key, "pending")
        unlocked = all(state.get(dep) == "passed" for dep in task["dependsOn"])
        if status == "pending" and unlocked:
            ready.append(key)
        if status in ("running", "review", "passed"):
            require(unlocked, f"{key} is {status} with unmet dependencies")
    return ready


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ready", action="store_true", help="print ready task IDs, space-separated")
    parser.add_argument("--state", type=Path, help="optional JSON map of task IDs to statuses")
    args = parser.parse_args()
    try:
        tasks, tests = read_plan("", "en", "implementation-tasks-zh.json")
        translated = read_plan("-zh", "zh-CN", "implementation-tasks.json")
        require((tasks, tests) == translated, "Task or test metadata differs between languages")
        check_schedule(tasks, tests)
        ready = ready_tasks(tasks, load(args.state) if args.state else {})
    except (OSError, ValueError, TypeError, KeyError) as error:
        parser.error(str(error))
    if args.ready:
        print(*ready)
    else:
        print(f"Plan validated: {len(tasks)} tasks, {len(tests)} acceptance cases, both languages.")


if __name__ == "__main__":
    main()
