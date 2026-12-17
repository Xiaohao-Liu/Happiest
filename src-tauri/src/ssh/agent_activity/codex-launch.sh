session="$1"
history="$2"
pick_history="$3"
hook_source="$4"
set --
"${HAPPIEST_TMUX:-tmux}" -L happiest-prototype set-option -u -t "$session" @happiest-codex-hook-session-id >/dev/null 2>&1 || :
if command -v python3 >/dev/null 2>&1; then
    export HAPPIEST_CODEX_SESSION_ID="$session"
    case "$XDG_DATA_HOME" in
        /*) data=$XDG_DATA_HOME ;;
        *) data="$HOME/.local/share" ;;
    esac
    export HAPPIEST_CODEX_HOOK_PATH="$data/happiest/hooks/codex-hook.py"
    if (umask 077; mkdir -p "${HAPPIEST_CODEX_HOOK_PATH%/*}" &&
        tmp=$(mktemp "$HAPPIEST_CODEX_HOOK_PATH.XXXXXXXX") || exit 1
        printf '%s\n' "$hook_source" >"$tmp" && mv -f "$tmp" "$HAPPIEST_CODEX_HOOK_PATH" || { rm -f "$tmp"; exit 1; }
    ); then
        if [ -n "$HAPPIEST_TIED_LAUNCH" ]; then
            "${HAPPIEST_TMUX:-tmux}" -L happiest-prototype set-option -t "$session" @happiest-tied-codex-hook "$HAPPIEST_TIED_LAUNCH" >/dev/null 2>&1 || :
        fi
        hook_command='python3 "$HAPPIEST_CODEX_HOOK_PATH" "$HAPPIEST_CODEX_SESSION_ID"'
        set -- -c "hooks.SessionStart=[{hooks=[{type=\"command\",timeout=2,command='$hook_command SessionStart'}]}]" \
            -c "hooks.UserPromptSubmit=[{hooks=[{type=\"command\",timeout=2,command='$hook_command UserPromptSubmit'}]}]" \
            -c "hooks.Stop=[{hooks=[{type=\"command\",timeout=2,command='$hook_command Stop'}]}]"
    fi
fi
plain() {
    if [ -n "$history" ]; then
        exec codex "$@" resume "$history"
    elif [ "$pick_history" = yes ]; then
        exec codex "$@" resume
    fi
    exec codex "$@"
}
if ! codex --help 2>/dev/null | grep -q -- '--remote' ||
   ! codex app-server --help 2>/dev/null | grep -q -- 'unix://PATH'; then
    plain "$@"
fi
dir=$(mktemp -d /tmp/happiest-codex.XXXXXXXX) || plain "$@"
socket="$dir/server.sock"
codex "$@" app-server --listen "unix://$socket" </dev/null >/dev/null 2>&1 &
server=$!
cleanup() {
    kill "$server" 2>/dev/null || :
    wait "$server" 2>/dev/null || :
    rm -f "$socket"
    rmdir "$dir" 2>/dev/null || :
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 143' TERM
i=0
while [ ! -S "$socket" ] && kill -0 "$server" 2>/dev/null && [ "$i" -lt 40 ]; do
    sleep 0.1
    i=$((i + 1))
done
if [ ! -S "$socket" ] ||
   ! "${HAPPIEST_TMUX:-tmux}" -L happiest-prototype set-option -t "$session" @happiest-codex-socket "$socket"; then
    cleanup
    trap - EXIT HUP TERM
    plain "$@"
fi
if [ -n "$history" ]; then
    codex "$@" resume --remote "unix://$socket" "$history"
elif [ "$pick_history" = yes ]; then
    codex "$@" resume --remote "unix://$socket"
else
    codex "$@" --remote "unix://$socket"
fi
