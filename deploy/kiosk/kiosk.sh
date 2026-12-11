#!/bin/sh
# Full-screen UI on the Pi touchscreen, started from the labwc autostart. Comes back in 2 s if the browser dies,
# so the desktop (with its terminal) never stays on the screen. Settings > Exit kiosk (password) creates
# $XDG_RUNTIME_DIR/homie-kiosk-off first and this loop stops; the "Homie" desktop icon starts it again.
URL=http://127.0.0.1:8000
PROFILE="$HOME/.cache/homie-kiosk"
FLAG="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/homie-kiosk-off"
rm -f "$FLAG"
pkill -f "[c]hromium.*127.0.0.1:8000" && sleep 1
while :; do
  for i in $(seq 1 60); do
    curl -s -o /dev/null -m 2 "$URL/api/auth/status" && break
    sleep 1
  done
  chromium --ozone-platform=wayland --kiosk --user-data-dir="$PROFILE" --autoplay-policy=no-user-gesture-required \
    --noerrdialogs --disable-infobars --incognito --disable-features=Translate --no-first-run \
    --disable-session-crashed-bubble --disable-pinch --overscroll-history-navigation=0 "$URL"
  [ -e "$FLAG" ] && exit 0
  sleep 2
done
