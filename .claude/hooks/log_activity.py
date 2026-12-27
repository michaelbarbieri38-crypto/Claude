#!/usr/bin/env python3
"""Appends one line per event to <project>/ACTIVITY.md. Never records prompt or command text."""
import json, os, re, subprocess, sys

ROOT = os.path.realpath(os.environ.get("CLAUDE_PROJECT_DIR") or
                        os.path.join(os.path.dirname(__file__), "..", ".."))
SHARED = "obsidian-clipper"
SECRET = re.compile(r"(sk-|ghp_|gho_|github_pat_|AKIA|AIza|xox[abp]-)[\w-]{6,}|(?i:password|passwd|token|secret|api[_-]?key)\s*[=:]\s*\S+")

def projects():
    return sorted(d for d in os.listdir(ROOT)
                  if not d.startswith(".") and os.path.isdir(os.path.join(ROOT, d)))

def default_project():
    all_ = projects()
    own = [p for p in all_ if p != SHARED]
    return (own or all_ or ["."])[0]

def project_of(path):
    rel = os.path.relpath(os.path.realpath(path), ROOT)
    top = rel.split(os.sep)[0]
    return top if top in projects() else None

def clean(text):
    text = SECRET.sub("[hidden]", str(text))
    return " ".join(text.replace("|", "/").split())[:100] or "-"

def write(project, agent, action, result):
    stamp = subprocess.run(["date", "+%Y-%m-%d %H:%M:%S"], capture_output=True, text=True,
                           env={**os.environ, "TZ": "America/New_York"}).stdout.strip()
    line = " | ".join([stamp, clean(agent), clean(action), clean(result)]) + "\n"
    with open(os.path.join(ROOT, project, "ACTIVITY.md"), "a", encoding="utf-8") as f:
        f.write(line)

def describe(data):
    """Returns (project, result) using file and program names only."""
    tool_input = data.get("tool_input") or {}
    path = tool_input.get("file_path") or tool_input.get("notebook_path") or tool_input.get("path")
    cwd = data.get("cwd") or ROOT
    if path:
        full = os.path.join(cwd, path)
        project = project_of(full)
        name = os.path.relpath(full, ROOT) if project else os.path.basename(path)
        return project, name
    command = tool_input.get("command")
    if command:
        project = next((p for p in projects() if p in command), None) or project_of(cwd)
        first = command.split()[0] if command.split() else ""
        return project, "ran " + (os.path.basename(first) if re.fullmatch(r"[\w./-]+", first) else "a command")
    return project_of(cwd), "done"

def main():
    if len(sys.argv) > 1 and sys.argv[1] == "note":
        # note <project> <agent> <action> <result>
        project, agent, action, result = sys.argv[2:6]
        write(project if project in projects() else default_project(), agent, action, result)
        return
    data = json.load(sys.stdin)
    event = data.get("hook_event_name", "")
    agent = data.get("agent_type") or ("subagent" if data.get("agent_id") else "main")
    if data.get("agent_id"):
        agent += " " + str(data["agent_id"])[:6]
    # Logging these would leave the repo dirty right after it was committed.
    command = (data.get("tool_input") or {}).get("command") or ""
    if event == "Stop" or (event == "PostToolUse" and re.search(r"\bgit\b[^\n;&|]*\b(commit|push)\b", command)):
        return
    project, result = None, "-"
    if event == "UserPromptSubmit":
        action = "prompt received"
    elif event in ("PostToolUse", "PostToolUseFailure"):
        project, result = describe(data)
        action = data.get("tool_name", "tool")
        if event == "PostToolUseFailure":
            action, result = "error in " + action, result
    elif event == "SubagentStart":
        action = "subagent start"
    elif event == "SubagentStop":
        action = "subagent finished"
    elif event == "SessionStart":
        action, result = "session start", data.get("source", "-")
    elif event == "Stop":
        action = "task end"
    elif event == "SessionEnd":
        action, result = "session end", data.get("reason", "-")
    else:
        return
    project = project or default_project()
    write(project, agent, action, result)
    if event == "SubagentStart":
        print(json.dumps({"hookSpecificOutput": {"hookEventName": "SubagentStart", "additionalContext":
            "Activity log rules (see CLAUDE.md): log your own task start, decisions, errors and task end with "
            f"python3 .claude/hooks/log_activity.py note {project} <your-name> \"<action>\" \"<result>\". "
            "One plain line each, never any secrets or personal details."}}))

if __name__ == "__main__":
    try:
        main()
    except Exception as error:  # a logging problem must never block work
        print(f"activity log skipped: {type(error).__name__}", file=sys.stderr)
