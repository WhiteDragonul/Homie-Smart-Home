<div align="center">

<img src="ui/img/homie.webp" width="96" alt="Homie">

# Homie — Smart Home

**An assistive, security-first smart home that looks after the people living in it.**

🏆 **4th place at Hackathon FACIEE 2026** — team **ForLink**

[![CI](https://github.com/WhiteDragonul/Homie-Smart-Home/actions/workflows/ci.yml/badge.svg)](https://github.com/WhiteDragonul/Homie-Smart-Home/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/hub-Python%203.11-3776AB)
![Arduino](https://img.shields.io/badge/board-Arduino%20Mega-00979D)
![Supabase](https://img.shields.io/badge/cloud-Supabase-3ECF8E)

<img src="docs/img/home.jpg" width="720" alt="Home screen on the 7 inch touchscreen">

</div>

## What it is

Homie runs on a **Raspberry Pi 4 with a 7" touchscreen** and an **Arduino Mega** that drives the sensors, the door lock
and the RFID reader. It is built for older people and people with disabilities who live alone, and for the family
who wants to know they are fine:

- 🚨 **SOS and emergencies** — one tap starts a 30 second countdown to 112 with the address, the person and the medical
  notes ready; the door unlocks for the rescue team.
- 🔥 **Gas** — the valve closes, the window opens, the screen and the phones alarm.
- 💊 **Medicine** — reminders every 10 minutes, a missed critical medicine becomes an emergency.
- 🫶 **Wellbeing** — no movement for hours, too long in the bathroom or a late morning: the caregiver is told first.
- 🔐 **Security** — RFID door, alarm with a pet mode, away and vacation modes with simulated presence, doorbell with a
  photo, an intrusion detector for the board link, the login and the network.
- 🏠 **The house** — lights, curtains, TV, music, heating, coffee; scenes (morning, movie, sleep…), rules in plain
  language and an energy saver that turns off what nobody uses.
- 🤖 **Homie, the assistant** — "turn off the lights in the kitchen", "when the door opens after 22:00, tell me" —
  answered on the Pi itself, offline, with a local LLM and voice.
- 📱 **Phone app** — sign up on the phone, join the house with a code from its screen, get push notifications and
  control the house from anywhere.

| Room view | Notification over a blurred page |
|---|---|
| <img src="docs/img/room.jpg" alt="Living room"> | <img src="docs/img/security.jpg" alt="Security"> |
| **Gas alarm** | **SOS countdown** |
| <img src="docs/img/gas.jpg" alt="Gas alarm"> | <img src="docs/img/sos.jpg" alt="SOS"> |

## How it fits together

```mermaid
flowchart LR
  subgraph House["🏠 The house (works with no internet)"]
    A[Arduino Mega<br/>sensors · lock · RFID] -- "signed JSON over USB<br/>HMAC-SHA256 + counter" --> H[Hub on the Pi<br/>Python · FastAPI]
    H -- "HTTP + WebSocket" --> T[Touchscreen UI]
  end
  H -- "outbound HTTPS only" --> S[(Supabase<br/>Postgres · Auth · Realtime)]
  S -- "Web Push" --> P[📱 Phone app<br/>PWA]
  P -- "safe commands" --> S
```

- The **house never accepts connections from the internet**. The hub signs in to Supabase as its own user and pushes a
  reduced copy of its state; phones queue commands, the hub runs only the safe ones.
- **Without internet everything local keeps working**; notifications wait in a queue.
- A phone can **never unlock the door or disarm the alarm** — the card at the door does that. This is enforced twice:
  in the hub and in the database policies.

## Repository

```
hub/        Python hub: one module per area (house, security, safety, care, automation, camera, assistant, cloud)
ui/         touchscreen UI: plain ES modules, no build step, no CDN
app/        phone app (PWA): Vite + supabase-js, deployed to GitHub Pages
supabase/   database schema with row level security, and the push notification function
firmware/   Arduino Mega firmware
deploy/     Pi setup: systemd service, kiosk, firewall, hardening
docs/       protocol between the board, the hub and the apps
```

## Run it on a laptop (no hardware needed)

```bash
cd hub
python3 -m venv .venv && .venv/bin/pip install -e ".[dev]"
.venv/bin/homie-hub          # simulated Arduino, open http://127.0.0.1:8000
.venv/bin/pytest -q          # tests
```

Create the house account on the first screen. **Settings › Simulator** fakes motion, gas, door cards and the doorbell.

## Install on the Pi

1. Raspberry Pi OS (64-bit, desktop) on the Pi 4, user `homie`. Clone this repo into `~/Homie-Smart-Home`.
2. Firmware: copy `firmware/homie/secrets.example.h` to `secrets.h`, put a random key in it (`openssl rand -hex 32`), then
   ```bash
   arduino-cli lib install ArduinoJson Crypto MFRC522 "DHT sensor library" "Adafruit Unified Sensor"
   arduino-cli compile --upload -p /dev/ttyACM0 --fqbn arduino:avr:mega \
     --build-property build.extra_flags=-DSERIAL_RX_BUFFER_SIZE=256 firmware/homie
   ```
3. `sudo cp deploy/99-homie.rules /etc/udev/rules.d/` (the board becomes `/dev/homie-arduino`),
   `sudo mkdir -p /var/lib/homie && sudo chown homie: /var/lib/homie`.
4. `cp deploy/homie.env.example ~/.config/homie.env`, fill it in (the same key as `secrets.h`), then
   `sh deploy/install.sh`.
5. Optional, for a house others can touch: `sudo sh deploy/harden-pi.sh` (USB, keyboard, kiosk escape, SSH, firewall).

## Cloud and phone app

1. Create a free project on [supabase.com](https://supabase.com). With the [Supabase CLI](https://supabase.com/docs/guides/cli):
   ```bash
   supabase link --project-ref YOUR-PROJECT
   supabase db push                                   # tables, policies, functions
   npx web-push generate-vapid-keys                   # keys for push notifications
   supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com
   supabase functions deploy notify
   ```
2. In Supabase › Authentication, create a user for the hub (its own email and a long password) and put it in
   `~/.config/homie.env` with the project URL and the anon key.
3. GitHub › Settings › Pages: source **GitHub Actions**. Under Settings › Secrets and variables › Actions › Variables add
   `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `VAPID_PUBLIC_KEY`. Every push to `main` publishes the phone app.
4. On the touchscreen: **Settings › Phones › Invite a phone**. Scan the QR code with the phone, create an account, done.
   On iPhone, add the app to the home screen first (Share › Add to Home Screen) to receive notifications.

## Security

- Every frame between the Pi and the Arduino is **signed (HMAC-SHA256) with a counter**, both ways: forged or replayed
  frames are dropped and reported. If the hub goes silent, the board fails safe.
- **Every screen needs a login.** Passwords are hashed with scrypt; 5 wrong tries lock the account for an hour.
  The password is asked again only for a new door card, a new reset card and leaving the kiosk.
- Password reset happens **only on the touchscreen**, with a reset card or a one-time recovery code.
- Strict Content Security Policy, no inline scripts, every value escaped, Host and Origin checks against DNS rebinding
  and cross-site WebSocket hijacking, session cookies `HttpOnly` + `SameSite=Strict`.
- Card numbers are never shown in full (`••••C3D4`), secrets never enter the state or the logs, the database can be
  encrypted (SQLCipher), automations can never unlock the door.
- **Safety beats security**: on SOS or gas the door unlocks for the rescue team.

## Team ForLink

- [@WhiteDragonul](https://github.com/WhiteDragonul)
- [@CosminDragaescu](https://github.com/CosminDragaescu)
- [@OnicaMihai](https://github.com/OnicaMihai)

Built for Hackathon FACIEE 2026, where it took **4th place**.
