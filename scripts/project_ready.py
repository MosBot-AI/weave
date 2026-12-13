#!/usr/bin/env python3
"""List claimable Weave tasks from GitHub Project 6. Read-only, Python 3.9+."""

import argparse
from graphlib import TopologicalSorter
import json
from pathlib import Path
import subprocess
import sys
import re


MANIFEST = Path(__file__).resolve().parents[1] / "docs" / "implementation-tasks.json"
PROJECT_ID = "PVT_kwDOFIcP2s4Bvqfi"
URL = "https://github.com/orgs/MosBot-AI/projects/6/views/1"
STATUSES = {"Backlog", "Ready", "In Progress", "Review", "Blocked", "Done"}
FIELDS = {"Task", "Depends on", "Agent", "Evidence", "Status"}
QUERY = """
query($after: String) {
  organization(login: "MosBot-AI") {
    projectV2(number: 6) {
      id closed
      fields(first: 100) { nodes { ... on ProjectV2FieldCommon { name } } }
      items(first: 50, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          fullDatabaseId isArchived
          content {
            __typename
            ... on DraftIssue { title }
            ... on Issue { title url state stateReason }
          }
          fieldValues(first: 100) {
            pageInfo { hasNextPage }
            nodes {
              ... on ProjectV2ItemFieldTextValue {
                text field { ... on ProjectV2FieldCommon { name } }
              }
              ... on ProjectV2ItemFieldSingleSelectValue {
                name field { ... on ProjectV2FieldCommon { name } }
              }
            }
          }
        }
      }
    }
  }
}
"""


def items():
    cursors = set()
    command = ["gh", "api", "graphql", "--hostname", "github.com", "-f", "query=" + QUERY]
    args = []
    while True:
        result = subprocess.run(command + args, capture_output=True, text=True, timeout=60)
        if result.returncode:
            raise ValueError("gh query failed. Check authentication and project read access.")
        response = json.loads(result.stdout)
        if response.get("errors"):
            raise ValueError("GraphQL returned errors. Refusing partial project data.")
        project = response["data"]["organization"]["projectV2"]
        if not project or project["id"] != PROJECT_ID or project["closed"] is not False:
            raise ValueError("Weave project is unavailable, closed or has an unexpected ID.")
        missing = FIELDS - {field.get("name") for field in project["fields"]["nodes"]}
        if missing:
            raise ValueError(f"Missing project fields: {sorted(missing)}")
        page = project["items"]
        yield from page["nodes"]
        if page["pageInfo"]["hasNextPage"] is False:
            return
        cursor = page["pageInfo"]["endCursor"]
        if not cursor or cursor in cursors:
            raise ValueError("Invalid project pagination cursor.")
        cursors.add(cursor)
        args = ["-f", "after=" + cursor]


def read_cards(tasks, rows):
    cards = {}
    for row in rows:
        if row["isArchived"]:
            continue
        values = row["fieldValues"]
        if values["pageInfo"]["hasNextPage"] is not False:
            raise ValueError("Incomplete project item fields.")
        fields = {}
        for node in values["nodes"]:
            if "field" in node:
                name = node["field"]["name"]
                if name in fields:
                    raise ValueError(f"Duplicate field: {name}")
                fields[name] = node.get("text", node.get("name"))
        key = fields.get("Task")
        content = row["content"]
        if not content:
            raise ValueError("Unreadable project item. Check repository access.")
        if not key and not content.get("title", "").startswith("[W"):
            continue
        if key not in tasks or key in cards:
            raise ValueError(f"Unknown, untagged or duplicate task: {key!r}")
        task = tasks[key]
        if (content["__typename"] not in {"DraftIssue", "Issue"}
                or content["title"] != f"[{key}] {task['title']}"
                or fields.get("Depends on") != (" ".join(task["dependsOn"]) or "None")
                or fields.get("Status") not in STATUSES):
            raise ValueError(f"{key}: check title, dependencies, content type and status.")
        if content["__typename"] == "Issue" and not content["url"].startswith(
                "https://github.com/MosBot-AI/weave/issues/"):
            raise ValueError(f"{key}: unexpected repository.")
        item_id = int(row["fullDatabaseId"])
        if item_id <= 0:
            raise ValueError(f"{key}: missing item ID.")
        cards[key] = (fields, content, f"{URL}?pane=issue&itemId={item_id}")
    missing = tasks.keys() - cards.keys()
    if missing:
        raise ValueError(f"Missing active cards: {sorted(missing)}")
    return cards


COMMIT = re.compile(r"https://github\.com/MosBot-AI/weave/commit/([0-9a-f]{40})")


def published_commits(cards):
    """Resolve all evidence objects against the intended repository in one API request."""
    shas = sorted({m[1] for fields, _, _ in cards.values()
                   if (m := COMMIT.fullmatch(fields.get("Evidence", "")))})
    if not shas:
        return set()
    selections = " ".join(f'c{i}:object(oid:"{sha}"){{__typename oid}}' for i, sha in enumerate(shas))
    query = 'query{repository(owner:"MosBot-AI",name:"weave"){' + selections + '}}'
    response = subprocess.run(["gh", "api", "graphql", "--hostname", "github.com", "-f", "query=" + query],
                              capture_output=True, text=True, timeout=60)
    if response.returncode:
        raise ValueError("Could not verify evidence SHAs on GitHub.")
    body = json.loads(response.stdout)
    if body.get("errors"):
        raise ValueError("Incomplete evidence response.")
    nodes = body["data"]["repository"]
    return {node["oid"] for node in nodes.values() if node and node["__typename"] == "Commit"}


def evaluate(tasks, cards, published):
    graph = {key: task["dependsOn"] for key, task in tasks.items()}
    verified, ready, warnings = set(), [], []
    for key in TopologicalSorter(graph).static_order():
        fields, content, url = cards[key]
        status = fields["Status"]
        claimed = bool(fields.get("Agent", "").strip())
        issue = content["__typename"] == "Issue"
        waiting = [dep for dep in graph[key] if dep not in verified]
        reason = None
        if status == "Done":
            match = COMMIT.fullmatch(fields.get("Evidence", ""))
            if not match or match[1] not in published:
                reason = "Done without a verified Weave commit URL"
            elif issue and (content["state"] != "CLOSED" or content["stateReason"] != "COMPLETED"):
                reason = "Done requires an issue closed as completed"
            elif waiting:
                reason = "Done with unverified prerequisites"
            else:
                verified.add(key)
        elif issue and content["state"] != "OPEN":
            reason = "closed issue outside Done"
        elif status in {"Backlog", "Ready"} and claimed:
            reason = f"{status} already has an Agent"
        elif status in {"In Progress", "Review"} and not claimed:
            reason = f"{status} without an Agent"
        elif waiting and status not in {"Backlog", "Blocked"}:
            reason = "unverified prerequisites: " + " ".join(waiting)
        elif not waiting and status == "Backlog":
            reason = "eligible for promotion to Ready"
        elif status == "Ready":
            ready.append(f"{key} {url}")
        if reason:
            warnings.append(f"{key}: {reason} {url}")
    return sorted(ready), warnings


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.parse_args()
    try:
        rows = json.loads(MANIFEST.read_text(encoding="utf-8"))["tasks"]
        tasks = {row["id"]: row for row in rows}
        if len(tasks) != len(rows) or not tasks:
            raise ValueError("Invalid task manifest.")
        cards = read_cards(tasks, items())
        ready, warnings = evaluate(tasks, cards, published_commits(cards))
    except (OSError, subprocess.TimeoutExpired, ValueError, KeyError, TypeError, AttributeError) as exc:
        parser.error(f"Cannot verify project: {exc}")
    for warning in warnings:
        print("Warning:", warning, file=sys.stderr)
    for line in ready:
        print(line)


if __name__ == "__main__":
    main()
