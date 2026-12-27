# Games list

Whenever you make a game for the user:

1. Add its name, description and link to `games/README.md`.
2. File its artifact in the "Games" folder on the user's claude.ai Artifacts page.

## Activity log

Each project folder has an `ACTIVITY.md`. One line per entry: `YYYY-MM-DD HH:MM:SS | agent | action | file or result` (Eastern time).

- Hooks in `.claude/settings.json` record prompts, tool use, subagent start and finish, and session end.
- You add the rest yourself: the start and end of every task, tests, decisions and errors:
  `python3 .claude/hooks/log_activity.py note <project-folder> <agent> "<action>" "<result>"`
- The script takes the time from the system clock (`date`). Never type, guess or backfill a timestamp.
- Append only. Never edit or delete old entries.
- One line per entry, in plain words.
- Never log passwords, API keys or other secrets. This repository is public, so no personal details either.
- Give every subagent these same rules and have it log its own work.
- Commit `ACTIVITY.md` along with your other changes.
