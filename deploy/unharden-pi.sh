#!/bin/sh
# Undoes deploy/harden-pi.sh (for development, or if something does not work). Run on the Pi:
#     sudo sh deploy/unharden-pi.sh     then reboot
# Firewall stays (deploy/nftables-pi.conf was there before); SSH keys-only stays unless you delete
# /etc/ssh/sshd_config.d/00-homie.conf yourself.
set -e
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
U=${SUDO_USER:-homie}
H=$(getent passwd "$U" | cut -d: -f6)
back() { if [ -e "$1.pre-harden" ]; then mv -f "$1.pre-harden" "$1"; elif [ -n "$2" ]; then rm -f "$1"; fi; }

systemctl disable --now usbguard >/dev/null 2>&1 || true
back /etc/usbguard/rules.conf
back /etc/usbguard/usbguard-daemon.conf
for d in /sys/bus/usb/devices/usb*/authorized_default; do echo 1 > "$d" 2>/dev/null || true; done
rm -f /etc/modprobe.d/homie-usb.conf
rm -f /etc/chromium/policies/managed/homie-kiosk.json
back "$H/.config/labwc/rc.xml" new
back "$H/.config/pcmanfm/default/pcmanfm.conf"
back "$H/.config/labwc/autostart"
rm -f /etc/sysctl.d/99-homie.conf
systemctl unmask -q ctrl-alt-del.target
rm -f /etc/systemd/logind.conf.d/homie.conf
for n in 2 3 4 5 6; do systemctl unmask -q "getty@tty$n.service"; done
[ -d /root/pre-harden ] && mv /root/pre-harden/* /etc/sudoers.d/ 2>/dev/null && rmdir /root/pre-harden || true
chmod 755 "$H"
echo "ok: undone. Reboot: sudo reboot"
