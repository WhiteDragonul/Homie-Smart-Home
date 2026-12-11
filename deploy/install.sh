#!/bin/sh
# Run on the Pi as the desktop user, from the repo root: sh deploy/install.sh
# Installs the hub (Python venv + systemd user service) and the full-screen kiosk. Needs ~/.config/homie.env.
set -e
REPO=$(cd "$(dirname "$0")/.." && pwd)
[ -f ~/.config/homie.env ] || { echo "first: cp deploy/homie.env.example ~/.config/homie.env, fill it in, chmod 600"; exit 1; }
chmod 600 ~/.config/homie.env
python3 -m venv "$REPO/hub/.venv"
"$REPO/hub/.venv/bin/pip" install -q -e "$REPO/hub[pi]"
mkdir -p ~/.config/systemd/user ~/.config/labwc ~/.local/share/applications ~/Desktop
ln -sf "$REPO/deploy/homie.service" ~/.config/systemd/user/homie.service
systemctl --user daemon-reload
systemctl --user enable --now homie.service
loginctl enable-linger "$(id -un)" 2>/dev/null || echo "note: run 'sudo loginctl enable-linger $(id -un)' to start the hub at boot"
grep -qF "deploy/kiosk/kiosk.sh" ~/.config/labwc/autostart 2>/dev/null || echo "sh $REPO/deploy/kiosk/kiosk.sh &" >> ~/.config/labwc/autostart
cp "$REPO/deploy/kiosk/homie.desktop" ~/.local/share/applications/
cp "$REPO/deploy/kiosk/homie.desktop" ~/Desktop/ && chmod +x ~/Desktop/homie.desktop
echo "ok: hub $(systemctl --user is-active homie.service); kiosk starts at the next desktop login"
