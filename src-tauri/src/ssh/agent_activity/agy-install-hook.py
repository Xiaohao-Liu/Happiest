import fcntl
import json
from pathlib import Path
import os
import sys
import tempfile

# Add a namespaced hook without replacing existing user hooks. An invalid config
# or a symlink is left alone so starting the CLI can still succeed.
path = Path(sys.argv[1])
group = "happiest-session-status"
try:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.with_name(".happiest-status.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if path.is_symlink():
            sys.exit(0)
        original = path.read_bytes() if path.exists() else None
        hooks = json.loads(original) if original is not None else {}
        settings = json.loads(sys.argv[2])
        if not isinstance(hooks, dict) or hooks.get(group) == settings:
            sys.exit(0)
        hooks[group] = settings
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as file:
                temporary = Path(file.name)
                json.dump(hooks, file, indent=2, ensure_ascii=False)
                file.write("\n")
            if not path.is_symlink() and (path.read_bytes() if path.exists() else None) == original:
                os.replace(temporary, path)
                temporary = None
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)
except (OSError, ValueError, TypeError):
    pass
