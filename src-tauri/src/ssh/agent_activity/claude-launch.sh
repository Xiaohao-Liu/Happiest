session=$1
session_uuid=$2
history=$3
version=$4
settings=$5
hook=$6
help=$(claude --help 2>/dev/null)
set --

if command -v python3 >/dev/null 2>&1 && printf '%s' "$help" | grep -q -- '--settings'; then
    case "$XDG_CACHE_HOME" in
        /*) cache=$XDG_CACHE_HOME ;;
        *) cache="$HOME/.cache" ;;
    esac
    directory="$cache/happiest/claude/$version"
    case "$XDG_DATA_HOME" in
        /*) data=$XDG_DATA_HOME ;;
        *) data="$HOME/.local/share" ;;
    esac
    hook_path="$data/happiest/hooks/claude-hook.py"
    if python3 -c '
import os
from pathlib import Path
import sys
import tempfile

for name, source in zip(sys.argv[1:3], sys.argv[3:]):
    path = Path(name)
    directory = path.parent
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    data = source.encode("utf-8")
    if path.is_file() and path.read_bytes() == data:
        continue
    with tempfile.NamedTemporaryFile(dir=directory, delete=False) as file:
        temporary = Path(file.name)
        try:
            file.write(data)
            file.close()
            os.replace(temporary, path)
        finally:
            if temporary.exists():
                temporary.unlink()
' "$hook_path" "$directory/settings.json" "$hook" "$settings" 2>/dev/null; then
        export HAPPIEST_CLAUDE_HOOK_PATH="$hook_path"
        export HAPPIEST_CLAUDE_SESSION_ID="$session"
        set -- --settings "$directory/settings.json"
    fi
fi

if [ -n "$history" ]; then
    set -- "$@" --resume "$history"
elif [ -n "$session_uuid" ] && printf '%s' "$help" | grep -q -- '--session-id'; then
    set -- "$@" --session-id "$session_uuid"
fi

exec claude "$@"
