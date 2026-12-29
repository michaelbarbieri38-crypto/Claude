#!/bin/bash
# Cloud sessions only: install graphify and build the code map (local, no AI calls).
[ "$CLAUDE_CODE_REMOTE" = "true" ] || exit 0
export PATH="$HOME/.local/bin:$PATH"
command -v graphify >/dev/null || uv tool install -q graphifyy==0.9.137 >/dev/null 2>&1 || exit 0
[ -n "$CLAUDE_ENV_FILE" ] && echo 'export PATH="$HOME/.local/bin:$PATH"' >> "$CLAUDE_ENV_FILE"
cd "$CLAUDE_PROJECT_DIR" && graphify update . >/dev/null 2>&1
exit 0
