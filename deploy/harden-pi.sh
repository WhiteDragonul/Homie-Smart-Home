#!/bin/sh
# Hardens the Pi against someone standing next to it (USB stick, USB keyboard / "BadUSB", USB network
# adapter, keyboard shortcuts out of the kiosk) and against the LAN (SSH, firewall). README.md "Security".
# Run on the Pi from the repo root, with ONLY the Arduino plugged into USB (no stick, keyboard or mouse):
#     sudo sh deploy/harden-pi.sh
# Undo everything:  sudo sh deploy/unharden-pi.sh   (backups of changed files end in .pre-harden)
# Wi-Fi, SSH and outbound HTTPS stay: the hub needs Supabase for the phone app.
set -e
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
U=${SUDO_USER:-homie}
H=$(getent passwd "$U" | cut -d: -f6)
REPO=$(cd "$(dirname "$0")/.." && pwd)
say() { printf '\n== %s\n' "$*"; }
keep() { [ -e "$1" ] && [ ! -e "$1.pre-harden" ] && cp -a "$1" "$1.pre-harden"; return 0; }

say "1. USB: sticks and USB network adapters cannot load a driver"
cat > /etc/modprobe.d/homie-usb.conf <<'EOF'
# deploy/harden-pi.sh: no USB mass storage, no USB network (stick, "LAN Turtle", phone tethering)
install usb-storage /bin/false
install uas /bin/false
install cdc_ether /bin/false
install cdc_ncm /bin/false
install cdc_eem /bin/false
install rndis_host /bin/false
install r8152 /bin/false
install ax88179_178a /bin/false
install asix /bin/false
install usbnet /bin/false
EOF
for m in uas usb_storage cdc_ether cdc_ncm rndis_host r8152 ax88179_178a asix usbnet; do modprobe -r "$m" 2>/dev/null || true; done

say "2. USBGuard: only the USB devices plugged in now are allowed (Arduino), the rest is blocked and logged"
if ! command -v usbguard >/dev/null; then
  apt-get install -y usbguard >/dev/null || { echo "!! usbguard not installed (no internet?): run again online"; exit 1; }
fi
echo "Devices that will be ALLOWED (everything else is blocked):"
usbguard generate-policy | sed 's/ hash .*//' || true
lsusb | grep -v "root hub" || true
printf 'Only the Arduino (and USB hubs) should be above. Continue? [y/N] '
read ok
[ "$ok" = y ] || [ "$ok" = Y ] || { echo "stopped: unplug the rest and run again"; exit 1; }
keep /etc/usbguard/rules.conf
usbguard generate-policy > /etc/usbguard/rules.conf   # with a hash of each descriptor: a look-alike is refused
chmod 600 /etc/usbguard/rules.conf
conf=/etc/usbguard/usbguard-daemon.conf
keep $conf
# AuthorizedDefault=none: the kernel never lets a new device talk before USBGuard decides, and it logs
# "Device is not authorized for usage", which the hub's IDS shows on the screen (hub/homie/security.py)
for kv in ImplicitPolicyTarget=block PresentDevicePolicy=apply-policy InsertedDevicePolicy=apply-policy \
          AuthorizedDefault=none IPCAllowedUsers=root IPCAllowedGroups=; do
  k=${kv%%=*}
  if grep -q "^#\?$k=" $conf; then sed -i "s/^#\?$k=.*/$kv/" $conf; else echo "$kv" >> $conf; fi
done
systemctl enable --now usbguard >/dev/null
systemctl restart usbguard
usbguard list-devices | grep -c allow | sed 's/^/allowed devices: /'

say "3. Kiosk: the browser can only show the house UI"
mkdir -p /etc/chromium/policies/managed
cat > /etc/chromium/policies/managed/homie-kiosk.json <<'EOF'
{
  "URLBlocklist": ["file://*", "chrome://*", "chrome-untrusted://*", "devtools://*", "view-source:*", "chrome-extension://*",
                   "ftp://*", "http://*", "https://*", "javascript:*"],
  "URLAllowlist": ["http://127.0.0.1:8000", "http://localhost:8000"],
  "DeveloperToolsAvailability": 2,
  "DownloadRestrictions": 3,
  "AllowFileSelectionDialogs": false,
  "PrintingEnabled": false,
  "BrowserGuestModeEnabled": false,
  "BrowserAddPersonEnabled": false,
  "PasswordManagerEnabled": false,
  "AutofillAddressEnabled": false,
  "AutofillCreditCardEnabled": false,
  "ExtensionInstallBlocklist": ["*"],
  "TaskManagerEndProcessEnabled": false,
  "EditBookmarksEnabled": false,
  "BookmarkBarEnabled": false,
  "SharedClipboardEnabled": false,
  "ScreenCaptureAllowed": false
}
EOF
chmod 644 /etc/chromium/policies/managed/homie-kiosk.json

say "4. Desktop: no window shortcuts, no automount, the kiosk comes back if it dies"
mkdir -p "$H/.config/labwc"
rc="$H/.config/labwc/rc.xml"
[ -e "$rc" ] || cp /etc/xdg/labwc/rc.xml "$rc" 2>/dev/null || echo '<?xml version="1.0"?><labwc_config></labwc_config>' > "$rc"
keep "$rc"
python3 - "$rc" <<'EOF'
# Every key binding out (Alt+Tab, Alt+F4, the menu, a terminal...). labwc loads its default bindings when none is
# defined, so one harmless binding stays: a key no keyboard has.
import sys, xml.etree.ElementTree as ET
p = sys.argv[1]
t = ET.parse(p); r = t.getroot()
kb = r.find("keyboard")
if kb is None:
    kb = ET.SubElement(r, "keyboard")
for el in list(kb):
    if el.tag in ("keybind", "default"):
        kb.remove(el)   # other keyboard settings (repeat rate, numlock) stay
ET.SubElement(kb, "keybind", key="XF86LaunchB")   # no action
t.write(p, encoding="unicode", xml_declaration=True)
EOF
pc="$H/.config/pcmanfm/default/pcmanfm.conf"
mkdir -p "$(dirname "$pc")"; keep "$pc"; touch "$pc"
grep -q '^\[volume\]' "$pc" || printf '\n[volume]\n' >> "$pc"
for k in mount_on_startup mount_removable autorun; do
  if grep -q "^$k=" "$pc"; then sed -i "s/^$k=.*/$k=0/" "$pc"; else sed -i "/^\[volume\]/a $k=0" "$pc"; fi
done
as="$H/.config/labwc/autostart"
keep "$as"; touch "$as"
sed -i '\#deploy/kiosk/kiosk.sh#d; \#deploy/kiosk/kiosk-loop.sh#d' "$as"
echo "sh $REPO/deploy/kiosk/kiosk.sh &" >> "$as"
chown -R "$U": "$H/.config/labwc" "$H/.config/pcmanfm"

say "5. Keyboard tricks: no SysRq, no Ctrl+Alt+Del reboot, no text consoles on Ctrl+Alt+F2..F6"
cat > /etc/sysctl.d/99-homie.conf <<'EOF'
# deploy/harden-pi.sh
kernel.sysrq = 0
kernel.dmesg_restrict = 1
kernel.kptr_restrict = 2
kernel.yama.ptrace_scope = 2
kernel.unprivileged_bpf_disabled = 1
fs.protected_fifos = 2
fs.protected_regular = 2
fs.suid_dumpable = 0
net.ipv4.tcp_syncookies = 1
net.ipv4.conf.all.rp_filter = 1
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.all.accept_source_route = 0
net.ipv6.conf.all.accept_redirects = 0
EOF
sysctl -q --system >/dev/null || true
systemctl mask -q ctrl-alt-del.target
mkdir -p /etc/systemd/logind.conf.d
printf '[Login]\nNAutoVTs=0\nReserveVT=0\n' > /etc/systemd/logind.conf.d/homie.conf
for n in 2 3 4 5 6; do systemctl mask -q "getty@tty$n.service"; done

say "6. Accounts: sudo needs the password, root is locked"
nopw=$(grep -rls "NOPASSWD" /etc/sudoers.d/ 2>/dev/null || true)
if [ -n "$nopw" ]; then
  printf 'sudo works WITHOUT a password now (%s). Do you know the password of "%s"? Type it to check (or Enter to skip): ' "$nopw" "$U"
  stty -echo 2>/dev/null; read pw; stty echo 2>/dev/null; echo
  if [ -n "$pw" ] && python3 - "$U" "$pw" <<'EOF'
import crypt, spwd, sys  # deprecated but present on the Pi's Python 3.11
h = spwd.getspnam(sys.argv[1]).sp_pwdp
sys.exit(0 if h and crypt.crypt(sys.argv[2], h) == h else 1)
EOF
  then
    for f in $nopw; do mkdir -p /root/pre-harden; mv "$f" /root/pre-harden/; done
    echo "ok: sudo asks for the password from now on (old files in /root/pre-harden)"
  else
    echo "!! skipped: wrong or empty password. Set one with 'sudo passwd $U' and run this again"
  fi
  unset pw
fi
passwd -l root >/dev/null 2>&1 || true

say "7. SSH: keys only, no root, few tries"
if [ -s "$H/.ssh/authorized_keys" ]; then
  mkdir -p /etc/ssh/sshd_config.d
  # sshd keeps the first value it reads: 00- comes before any other file
  cat > /etc/ssh/sshd_config.d/00-homie.conf <<'EOF'
# deploy/harden-pi.sh
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
MaxAuthTries 3
LoginGraceTime 20
X11Forwarding no
AllowAgentForwarding no
EOF
  sshd -t && systemctl reload ssh && echo "ok: SSH accepts keys only"
else
  echo "!! skipped: $H/.ssh/authorized_keys is empty, so passwords stay on (add your key: ssh-copy-id $U@<pi>)"
fi

say "8. Firewall and services"
if ! nft list tables 2>/dev/null | grep -q homie; then
  nft -c -f "$REPO/deploy/nftables-pi.conf"
  keep /etc/nftables.conf
  cp "$REPO/deploy/nftables-pi.conf" /etc/nftables.conf
  systemctl enable --now nftables >/dev/null && systemctl restart nftables
fi
echo "firewall: $(nft list tables | tr '\n' ' ')"
for s in cups cups-browsed rpcbind rpcbind.socket wayvnc vncserver-x11-serviced; do
  systemctl disable --now "$s" >/dev/null 2>&1 || true
done
[ -x /usr/bin/raspi-config ] && raspi-config nonint do_vnc 1 >/dev/null 2>&1 || true

say "9. Files: secrets readable only by $U"
chmod 700 "$H"
[ -e "$H/.config/homie.env" ] && chmod 600 "$H/.config/homie.env"
[ -d /var/lib/homie ] && chmod 700 /var/lib/homie
[ -d "$REPO/hub/data" ] && chmod -R go-rwx "$REPO/hub/data"

say "10. Boot: the Pi must not start from a USB stick"
if command -v rpi-eeprom-config >/dev/null; then
  bo=$(rpi-eeprom-config 2>/dev/null | sed -n 's/^BOOT_ORDER=//p')
  case "$bo" in
    0xf1|0x1) echo "ok: BOOT_ORDER=$bo (SD card only)" ;;
    *) echo "!! BOOT_ORDER=${bo:-default}: a USB stick can boot its own system if the SD card fails or is pulled."
       echo "   Fix by hand: sudo -E rpi-eeprom-config --edit   -> BOOT_ORDER=0xf1, save, reboot" ;;
  esac
fi

say "Done. Reboot now (sudo reboot), then check:"
cat <<'EOF'
  - a USB stick: nothing opens, the screen shows "Dispozitiv USB blocat"   (sudo usbguard list-devices | tail -3)
  - a USB keyboard: blocked the same way; Ctrl+Alt+F2, Alt+F4, Alt+Tab do nothing
  - Settings > Minimize asks for the password; a killed kiosk comes back in 2 s
  - SSH with your key still works; sudo asks for the password
Undo: sudo sh deploy/unharden-pi.sh
EOF
