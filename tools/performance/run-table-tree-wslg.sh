#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 3 ]]; then
    echo 'Usage: run-table-tree-wslg.sh EXECUTABLE {wayland|xwayland} NEW_OUTPUT_DIRECTORY' >&2
    exit 2
fi

case "$2" in
    wayland) protocol=Wayland; launch=(env -u DISPLAY "$1");;
    xwayland) protocol=X11; launch=(env -u WAYLAND_DISPLAY -u WAYLAND_SOCKET "$1");;
    *) echo "Unknown WSLg protocol $2" >&2; exit 2;;
esac

mkdir "$3"
failed=0
for case_name in edit width expand table-jump tree-jump table-idle tree-idle; do
    path="$3/$case_name.json"
    if [[ $case_name == *-idle ]]; then args=(5); expected=0; else args=(20 24); expected=20; fi
    "${launch[@]}" table-tree "$case_name" "${args[@]}" > "$path" 2> "$3/$case_name.stderr" || {
        status=$?
        echo "$case_name: benchmark exited with $status; see $3/$case_name.stderr" >&2
        failed=1
        continue
    }
    if ! node -e '
        const r = JSON.parse(require("fs").readFileSync(process.argv[1]));
        if (r.geometry?.protocol !== process.argv[2] ||
            r.attempted !== Number(process.argv[3]) ||
            r.verified !== Number(process.argv[3]) ||
            r.process_resources.status !== "ok") {
            throw new Error("Unexpected protocol, action count or process counters in " + process.argv[1]);
        }
        console.log(r.case + ": " + r.geometry.protocol + ", " + r.verified + " verified");
    ' "$path" "$protocol" "$expected"; then
        failed=1
    fi
done
exit "$failed"
