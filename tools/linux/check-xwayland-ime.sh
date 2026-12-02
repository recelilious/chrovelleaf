#!/usr/bin/env bash
set -euo pipefail

output=${1:?Pass the local artifact directory}
export LC_ALL=C.UTF-8
unset WAYLAND_DISPLAY WAYLAND_SOCKET AT_SPI_BUS_ADDRESS

initial=$(xprop -root XIM_SERVERS)
case "$initial" in
    'XIM_SERVERS:  not found.'|'XIM_SERVERS:  no such atom on any window.') ;;
    *) printf 'XIM is already registered on this display: %s\n' "$initial" >&2; exit 1 ;;
esac
xdpyinfo -queryExtensions | grep -E 'XWAYLAND[[:space:]]+\(opcode:'

scratch=$(mktemp -d /tmp/chrovelleaf-xwayland-ime.XXXXXX)
export XDG_CONFIG_HOME="$scratch/config" XDG_CACHE_HOME="$scratch/cache" XDG_DATA_HOME="$scratch/data"
cleanup() {
    if [[ -n ${client_pid-} ]]; then kill "$client_pid" 2>/dev/null || :; wait "$client_pid" || :; fi
    if [[ -n ${ime_pid-} ]]; then kill "$ime_pid" 2>/dev/null || :; wait "$ime_pid" || :; fi
    if [[ $(xprop -root XIM_SERVERS) == 'XIM_SERVERS(ATOM) = @server=chrovelleaf-probe' ]]; then
        xprop -root -remove XIM_SERVERS
    fi
    rm -rf -- "$scratch"
    printf 'Restored XIM registry: %s\n' "$(xprop -root XIM_SERVERS)"
}
trap cleanup EXIT
trap 'exit 124' TERM

if [[ ${NATIVE_IME_SYSROOT-} ]]; then
    libraries="$NATIVE_IME_SYSROOT/usr/lib64"
    gcc -std=c11 -Wall -Wextra -Werror -I "$NATIVE_IME_SYSROOT/usr/include" \
        -L "$libraries" -Wl,-rpath-link,"$libraries" -Wl,-rpath,"$libraries" \
        tools/linux/ime-x11-server.c -lxcb-imdkit -lxcb -o "$output/xim-probe"
    server=(env "LD_LIBRARY_PATH=$libraries" "$output/xim-probe")
else
    read -r -a flags <<< "$(pkg-config --cflags --libs xcb-imdkit xcb)"
    gcc -std=c11 -Wall -Wextra -Werror tools/linux/ime-x11-server.c "${flags[@]}" -o "$output/xim-probe"
    server=("$output/xim-probe")
fi

"${server[@]}" >"$output/xwayland-ime-service.log" 2>&1 &
ime_pid=$!
for attempt in {1..30}; do
    if grep -qs 'XIM probe opened' "$output/xwayland-ime-service.log"; then break; fi
    sleep .1
done
[[ $(xprop -root XIM_SERVERS) == 'XIM_SERVERS(ATOM) = @server=chrovelleaf-probe' ]]
printf 'XIM transport service: @server=chrovelleaf-probe\n'

rm -f -- "$output/xwayland-ime.state" "$output/xwayland-ime.events.jsonl"
XMODIFIERS=@im=chrovelleaf-probe SLINT_SCALE_FACTOR=1 "$output/menus-ime-linux" \
    --ime-observe "$output/xwayland-ime.state" >"$output/xwayland-ime-client.log" 2>&1 &
client_pid=$!
python3 -B tools/linux/ime-x11-drive.py "$output/xwayland-ime" "$client_pid"
