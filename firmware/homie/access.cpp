// The Arduino decides granted/denied itself, so the door works even if the Pi is down (fail-safe).
#include <Arduino.h>
#include <EEPROM.h>
#include <MFRC522.h>
#include <SPI.h>
#include "access.h"
#include "link.h"
#include "pins.h"
#include "sensors.h"

static const int WL_ADDR = 16;     // after the counter
static const uint8_t WL_SLOTS = 10;
static const uint8_t UID_MAX = 7;  // slot = 1 length byte + 7 uid bytes
static const unsigned long RELOCK_MS = 5000;

static MFRC522 rfid(PIN_RFID_SS, PIN_RFID_RST);
static bool locked = true;
static bool hold = false;          // unlocked for rescuers (lock.set {locked:false, hold:true}): no auto-relock
static unsigned long unlocked_at = 0;

static void set_lock(bool l, bool keep = false) {
  locked = l;
  hold = !l && (hold || keep);     // a card tap while held open does not end the hold; locking does
  digitalWrite(PIN_RELAY, l ? !RELAY_ACTIVE : RELAY_ACTIVE);
  if (!l) unlocked_at = millis();
  JsonDocument e;
  e["evt"] = "lock";
  e["locked"] = l;
  link_send(e);
}

static void uid_hex(const byte *uid, uint8_t n, char *out) {
  for (uint8_t i = 0; i < n; i++) sprintf(out + 2 * i, "%02x", uid[i]);
  out[2 * n] = 0;
}

static int find_slot(const byte *uid, uint8_t n) {  // -1 if not found
  for (uint8_t s = 0; s < WL_SLOTS; s++) {
    int a = WL_ADDR + s * (UID_MAX + 1);
    if (EEPROM.read(a) != n) continue;
    bool same = true;
    for (uint8_t i = 0; i < n && same; i++) same = EEPROM.read(a + 1 + i) == uid[i];
    if (same) return s;
  }
  return -1;
}

void access_setup() {
  digitalWrite(PIN_RELAY, !RELAY_ACTIVE);  // write the level BEFORE switching to OUTPUT: no click (unlock) on boot/reset
  pinMode(PIN_RELAY, OUTPUT);
  pinMode(PIN_SPI_SS, OUTPUT);
  digitalWrite(PIN_SPI_SS, HIGH);
  SPI.begin();
  rfid.PCD_Init();
}

void access_loop() {
  // Gas alarm: fail open. Nobody may be locked inside during a gas leak, even without the Pi (building-code style egress).
  if (sensors_gas_alarm()) {
    if (locked) set_lock(false);
    unlocked_at = millis();  // stays open while the alarm lasts, relocks RELOCK_MS after it clears
  }
  if (!locked && !hold && millis() - unlocked_at > RELOCK_MS) set_lock(true);
  if (!rfid.PICC_IsNewCardPresent() || !rfid.PICC_ReadCardSerial()) return;
  uint8_t n = min(rfid.uid.size, UID_MAX);
  char hex[2 * UID_MAX + 1];
  uid_hex(rfid.uid.uidByte, n, hex);
  bool granted = find_slot(rfid.uid.uidByte, n) >= 0;
  JsonDocument e;
  e["evt"] = "rfid";
  e["uid"] = hex;
  e["granted"] = granted;
  link_send(e);
  if (granted) set_lock(false);
  rfid.PICC_HaltA();
}

bool cmd_lock_set(JsonObjectConst args) {
  if (!args["locked"].is<bool>()) return false;
  set_lock(args["locked"], args["hold"] | false);  // hold: a confirmed emergency keeps the door open until the hub locks it
  return true;
}

bool cmd_rfid_allow(JsonObjectConst args) {
  const char *hex = args["uid"] | "";
  size_t hl = strlen(hex);
  if (hl == 0 || hl % 2 || hl > 2 * UID_MAX) return false;
  byte uid[UID_MAX];
  uint8_t n = hl / 2;
  for (uint8_t i = 0; i < n; i++) {
    char b[3] = {hex[2 * i], hex[2 * i + 1], 0};
    uid[i] = strtoul(b, NULL, 16);
  }
  bool allow = args["allow"] | true;
  int s = find_slot(uid, n);
  if (!allow) {
    if (s >= 0) EEPROM.update(WL_ADDR + s * (UID_MAX + 1), 0xFF);
    return true;
  }
  if (s >= 0) return true;
  for (s = 0; s < WL_SLOTS; s++) {
    int a = WL_ADDR + s * (UID_MAX + 1);
    uint8_t l = EEPROM.read(a);
    if (l == 0xFF || l == 0) {
      EEPROM.update(a, n);
      for (uint8_t i = 0; i < n; i++) EEPROM.update(a + 1 + i, uid[i]);
      return true;
    }
  }
  return false;  // whitelist full
}
