set -eu
IFS= read -r public_key
type=${public_key%% *}
blob=${public_key#* }
umask 077
dir="$HOME/.ssh"
keys="$dir/authorized_keys"
[ ! -L "$dir" ] && [ ! -L "$keys" ]
mkdir -p "$dir"
chmod go-w "$dir"
lock="$dir/.happiest-authorized-keys.lock"
mkdir "$lock"
trap 'rmdir "$lock"' EXIT
[ ! -e "$keys" ] || [ -f "$keys" ]
touch "$keys"
chmod 600 "$keys"
if ! awk -v type="$type" -v blob="$blob" '
    /^[[:space:]]*#/ { next }
    { for (i = 1; i < NF; i++) if ($i == type && $(i + 1) == blob) { found = 1; exit } }
    END { exit !found }
' "$keys"; then
    printf '\n%s\n' "$public_key" >> "$keys"
fi
