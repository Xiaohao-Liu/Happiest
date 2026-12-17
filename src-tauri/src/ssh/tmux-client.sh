# A newer tmux may report an incompatible server on stderr with exit code 0.
# Probe Happiest's socket only. Never restart it or change the default socket.
_happiest_client() {
    _hc_first=$(command -v tmux) || return 0
    _hc_reply=$("$_hc_first" -L happiest-prototype display-message -p '#{version}' </dev/null 2>&1)
    case "$_hc_reply" in
        *'server version is too old'*|*'protocol version mismatch'*|*'server exited unexpectedly'*) ;;
        *) return 0 ;;
    esac
    _hc_path="$PATH:/usr/bin:/usr/local/bin:/opt/homebrew/bin:"
    while [ -n "$_hc_path" ]; do
        _hc_bin="${_hc_path%%:*}/tmux"
        _hc_path=${_hc_path#*:}
        case "$_hc_bin" in /tmux) continue ;; /*) ;; *) continue ;; esac
        [ -x "$_hc_bin" ] && [ ! "$_hc_bin" -ef "$_hc_first" ] || continue
        _hc_version=$("$_hc_bin" -L happiest-prototype display-message -p '#{version}' </dev/null 2>/dev/null) || continue
        case "$_hc_version" in
            [0-9]*.*|next-*) export HAPPIEST_TMUX="$_hc_bin"; return 0 ;;
        esac
    done
    printf '%s\n' "Happiest tmux: $_hc_reply. No compatible tmux client found on PATH." >&2
    return 1
}
unset HAPPIEST_TMUX
_happiest_client || exit 1
unset _hc_first _hc_reply _hc_path _hc_bin _hc_version
