#!/bin/sh
# Bluetooth only for the speaker that is already paired (JBL Go 4, README.md). Run once with sudo, after pairing.
# - no new pairing and never discoverable (set again at every boot)
# - no keyboard, mouse or network over Bluetooth (input, hog, network plugins off): only audio is left
# - classic Bluetooth only (Bluetooth Low Energy off)
# The pairing itself stays in /var/lib/bluetooth and survives reboots and a wiped hub database.
set -e
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
conf=/etc/bluetooth/main.conf
cp -n $conf $conf.orig
sed -i 's/^#\?ControllerMode = .*/ControllerMode = bredr/' $conf
sed -i 's/^#\?AlwaysPairable = .*/AlwaysPairable = false/' $conf
mkdir -p /etc/systemd/system/bluetooth.service.d
cat > /etc/systemd/system/bluetooth.service.d/homie.conf <<'EOF'
[Service]
ExecStart=
ExecStart=/usr/libexec/bluetooth/bluetoothd --noplugin=input,hog,network
ExecStartPost=/bin/sh -c 'sleep 3; /usr/bin/bluetoothctl pairable off; /usr/bin/bluetoothctl discoverable off'
EOF
systemctl daemon-reload
systemctl restart bluetooth
echo "Bluetooth locked to the paired speaker."
