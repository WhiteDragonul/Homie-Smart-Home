# Protocol (shared contract)

Keep this file, `hub/homie/link.py` (including `FakeArduino`) and `firmware/homie/link.cpp` in sync.

## 1. Pi <-> Arduino (USB serial, 115200 baud)

One JSON object per line (`\n`-terminated, max 200 bytes). Both directions are signed.

### Frame

```
{"id":42,"ctr":1007,"cmd":"lock.set","args":{"locked":false},"mac":"<64 hex chars>"}
```

- **Body** = the line with `,"mac":"..."` removed, i.e. everything before `,"mac":"` plus `}`.
- **mac** = lowercase hex HMAC-SHA256(key, body). The receiver never re-serializes JSON: it cuts the line at the last `,"mac":"`, appends `}`, hashes those exact bytes and compares.
- **ctr** = counter, strictly increasing per sender. Receiver rejects `ctr <= last accepted` (anti-replay).
  - Both senders persist their counter, reserving a block of 1000 per boot, so it never goes back after a restart (hub: file in its data dir, Arduino: EEPROM addr 0).
  - Both receivers also persist the highest counter they accepted (hub: `rx_counter` file, Arduino: EEPROM addr 4, written every 1024 frames). After a reset an old frame is only replayable inside that last window, not from zero.
  - `ctr` must be a JSON integer (`true` is rejected).
- After boot the Arduino sends `hello` once, with `rx` = its saved receive counter. The hub raises its own counter above `rx`, so a wiped hub data dir cannot lock the Arduino out.
- Opening the serial port resets the Mega (DTR). The hub waits ~2 s after opening, and reopens the port by itself after a USB error. Use a fixed udev name (`deploy/99-homie.rules` -> `/dev/homie-arduino`).
- A line is at most 200 bytes, MAC included. Error replies for unverified frames (`bad_mac`, `replay`, `too_long`, `bad_args`) are limited to one per 100 ms.
- The key is the same on both sides: `firmware/homie/secrets.h` and the hub env var `HOMIE_HMAC_KEY`. Never committed.

### Pi -> Arduino: commands

`{"id", "ctr", "cmd", "args", "mac"}`. The Arduino replies (signed) with
`{"re":42,"ctr":..,"ok":true,"mac":..}` or `{"re":42,"ctr":..,"ok":false,"err":"bad_mac","mac":..}`.
For `bad_mac` / `replay` the Arduino still replies so the hub IDS can log the attempt.

`lock.set {"locked": false}` unlocks for 5 s, then the Arduino locks again by itself. With `"hold": true` it stays
unlocked until a `lock.set {"locked": true}`: the hub uses it for a confirmed SOS / gas emergency, so the door is still
open when rescuers arrive.

### Arduino -> Pi: events

`{"evt":"motion","ctr":..,<fields>,"mac":..}`, pushed without being asked.

### Heartbeat and fail-safe

- Hub sends `ping` every 2 s. Arduino sends `heartbeat` every 2 s.
- Arduino with no valid command for 10 s, or none yet since boot: fail-safe mode (RFID whitelist in EEPROM still unlocks the door, D13 blinks fast on gas).
- Hub with no heartbeat for 10 s: alert "Arduino offline" on the UI.

## 2. Hub <-> touchscreen (HTTP + WebSocket, local)

| Method | Path | What |
|---|---|---|
| GET | `/api/auth/status` | account exists, logged in, on the touchscreen |
| POST | `/api/auth/register` | first account (touchscreen only), returns a one-time recovery code |
| POST | `/api/auth/login` / `logout` / `password` / `recovery-code` | session in an HttpOnly cookie `homie_session` |
| POST | `/api/auth/door-card` / `reset-card` / `kiosk-exit` | password again; reset card and kiosk exit on the touchscreen only |
| POST | `/api/auth/reset/start` / `status` / `finish` | password reset with the reset card or the recovery code (touchscreen only) |
| GET | `/api/state` | the state object |
| POST | `/api/command` | `{"cmd": "light.set", "args": {...}}` -> `{"ok": true}` or `{"ok": false, "err": "..."}` |
| POST | `/api/alerts/{id}/ack` | dismiss an alert |
| GET | `/api/photos/{name}`, `/api/camera/stream` | camera photos and live MJPEG |
| POST | `/api/tts` | Piper voice for a sentence (404 without Piper: the screen uses the browser voice) |
| POST | `/api/dev/event` | sensor simulator, touchscreen only, never with `HOMIE_PROD=1` |
| WS | `/ws` | `{"type": "state", "state": {...}}` on every change; same-origin only |

Every call needs a logged-in session, otherwise 401 `login_required`. There is no PIN.
Texts the hub produces (alerts, decisions, Homie answers) arrive already in the house language (`hub/homie/text.py`).

## 3. Hub <-> phones (Supabase)

The house never accepts connections from the internet. The hub signs in to Supabase as its own user and:

- writes a reduced copy of the state to `home_state` (no address, medical notes, photos, cards or chat history);
- reads `commands` the phones queued, runs only the allowed ones (`hub/homie/cloud.py` `PHONE_COMMANDS`, checked again
  by the database policy `phone_command_ok`), and writes back `status` + `result`. Commands older than 2 minutes expire;
- calls the `notify` edge function for alerts marked push; it stores the notification and sends Web Push to every phone;
- creates one-time invite codes (`create_invite`, 10 minutes, only the hash is stored). A phone joins with `join_home`.

A phone can never unlock the door, disarm the alarm, add cards or change settings: the card at the door does that.
Schema and policies: `supabase/migrations/0001_init.sql`.
