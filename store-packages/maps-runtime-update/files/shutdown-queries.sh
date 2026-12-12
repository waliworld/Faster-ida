#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Prime exactly the two reads used by the 1.16.13 shutdown marker. Its unit
# still runs all of its existing pre-start commands, in their original order.
cache=${FASTER_MAPS_QUERY_DIR:-/run/faster-maps-shutdown}
real=${FASTER_MAPS_SYSTEMCTL:-systemctl}
case "$1" in
    prepare)
        umask 077
        mkdir -p "$cache" || exit 0
        rm -f "$cache/carplay.service" "$cache/aapd.service" || exit 0
        base=${FASTER_MAPS_BASE:-/var/opt/waze-on-cluster/current}
        . "${0%/*}/file-digest.sh"
        expected=56a4ea7934c8e2864a6440274ddb18ba429838e99413672eda54fb9d60457f7f
        actual=$(file_digest "$base/shutdown_mark.sh")
        [ "$actual" = "$expected" ] || exit 0
        WOC_SYSTEMCTL="$real" /bin/sh "${0%/*}/shutdown_mark.sh" --queries "$cache"
        exit 0 ;;
    show)
        case "$2" in carplay.service|aapd.service) ;; *) exec "$real" "$@" ;; esac
        if [ "$*" = "show $2 -p ActiveState -p Result -p ExecMainCode -p ExecMainStatus -p ExecMainStartTimestampMonotonic" ]; then
            reply="$cache/$2"
            if [ -f "$reply" ]; then
                [ -s "$reply" ] && cat "$reply"
                result=$?
                rm -f "$reply"
                exit "$result"
            fi
        fi ;;
esac
exec "$real" "$@"
