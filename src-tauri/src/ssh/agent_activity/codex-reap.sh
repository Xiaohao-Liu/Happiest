# Reap only detached Happiest app-servers. A live tmux pane owns its server even
# while no Happiest window is running.
registered=$("${HAPPIEST_TMUX:-tmux}" -L happiest-prototype list-panes -a -F '#{pane_dead} #{@happiest-codex-socket}' 2>&1) || {
    case "$registered" in
        *'no server running'*|*'No such file or directory'*) registered= ;;
        *) exit 0 ;;
    esac
}
uid=$(id -u) || exit 0
rows=$(ps -ww -axo uid=,pid=,ppid=,command=) || exit 0
printf '%s\n' "$rows" | while read -r owner pid parent command; do
    [ "$owner" = "$uid" ] && [ "$parent" = 1 ] || continue
    executable=${command%% *}
    case "$executable" in
        codex|*/codex) ;;
        *) continue ;;
    esac
    case "$command" in
        *' app-server --listen unix:///tmp/happiest-codex.'*/server.sock) ;;
        *) continue ;;
    esac
    socket=${command##* app-server --listen unix://}
    case "$socket" in
        /tmp/happiest-codex.????????/server.sock) ;;
        *) continue ;;
    esac
    dir=${socket%/server.sock}
    suffix=${dir#/tmp/happiest-codex.}
    case "$suffix" in *[!a-zA-Z0-9]*) continue ;; esac
    [ -d "$dir" ] && [ ! -L "$dir" ] && [ -O "$dir" ] || continue
    [ -n "$(find "$dir" -prune -mmin +1 -print 2>/dev/null)" ] || continue
    if printf '%s\n' "$registered" | grep -Fxq "0 $socket"; then continue; fi
    # Recheck the PID immediately before signalling. Never follow a socket symlink
    # to kill a shared Codex daemon.
    current=$(ps -ww -p "$pid" -o uid=,ppid=,command=) || continue
    read -r current_owner current_parent current_command <<ROW
$current
ROW
    [ "$current_owner" = "$uid" ] && [ "$current_parent" = 1 ] && [ "$current_command" = "$command" ] || continue
    kill -TERM "$pid" 2>/dev/null || continue
    for attempt in 1 2 3 4 5; do
        kill -0 "$pid" 2>/dev/null || break
        sleep 0.1
    done
    if ! kill -0 "$pid" 2>/dev/null; then
        rm -f "$socket"
        rmdir "$dir" 2>/dev/null || :
    fi
done
