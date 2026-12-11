// Frame: body + ,"mac":"<hex HMAC-SHA256(body)>"}. MAC is checked on the raw bytes.
#include "link.h"
#include <Crypto.h>
#include <SHA256.h>
#include <EEPROM.h>
#include <string.h>

#if __has_include("secrets.h")
#include "secrets.h"
#elif defined(HOMIE_PROD)
#error "secrets.h missing: a production build (HOMIE_PROD) must never use the dev key"
#else
#warning "secrets.h missing: using secrets.example.h (dev key). Never flash this on the real build."
#include "secrets.example.h"
#endif

static const char MAC_SEP[] = ",\"mac\":\"";
static const uint8_t EEPROM_CTR_ADDR = 0;    // uint32 tx counter block base
static const uint8_t EEPROM_RX_ADDR = 4;     // uint32 highest hub counter seen (saved every RX_SAVE_STEP)
static const uint32_t CTR_BLOCK = 1000UL;    // reserved per boot: 4 million boots before uint32 wraps
static const uint32_t RX_SAVE_STEP = 1024UL; // EEPROM write every ~30 min of pings; bounds replay after a reset
static const size_t BODY_MAX = 127;          // body + mac field must fit PROTOCOL.md's 200 byte line
static const unsigned long ERR_REPLY_GAP_MS = 100;  // a flood of bad frames must not keep the CPU in HMAC
static const unsigned long FAILSAFE_MS = 10000;

static const Command *cmds;
static uint8_t cmd_count;
static char buf[256];
static uint8_t len = 0;
static bool overflow = false;
static uint32_t tx_ctr, tx_reserved;
static uint32_t rx_ctr = 0, rx_saved = 0;
static unsigned long last_valid_ms = 0, last_err_reply_ms = 0, last_line_ms = 0;
static bool synced = false;  // false until the Pi sent one valid command: boot counts as fail-safe

static void reserve_block() {
  tx_reserved = tx_ctr + CTR_BLOCK;
  EEPROM.put(EEPROM_CTR_ADDR, tx_reserved);
}

static void hmac_hex(const char *data, size_t n, char *out_hex) {
  SHA256 sha;
  uint8_t mac[32];
  sha.resetHMAC(HMAC_KEY, strlen(HMAC_KEY));
  sha.update(data, n);
  sha.finalizeHMAC(HMAC_KEY, strlen(HMAC_KEY), mac, sizeof(mac));
  for (uint8_t i = 0; i < 32; i++) sprintf(out_hex + 2 * i, "%02x", mac[i]);
  out_hex[64] = 0;
}

static bool equal_ct(const char *a, const char *b, size_t n) {  // constant time
  uint8_t d = 0;
  for (size_t i = 0; i < n; i++) d |= a[i] ^ b[i];
  return d == 0;
}

static void reply_num(bool has_id, uint32_t id, bool ok, const char *err) {
  JsonDocument r;
  if (has_id) r["re"] = id;
  else r["re"] = nullptr;
  r["ok"] = ok;
  if (err) r["err"] = err;
  link_send(r);
}

// Errors before the MAC is trusted: rate-limited, so garbage on the wire cannot pin the CPU.
static void err_reply(JsonVariantConst id, const char *err) {
  unsigned long now = millis();
  if (now - last_err_reply_ms < ERR_REPLY_GAP_MS) return;
  last_err_reply_ms = now;
  reply_num(id.is<uint32_t>(), id | 0UL, false, err);
}

static void handle_line() {
  // find the last ,"mac":" and check the line ends with "}
  char *sep = NULL;
  for (char *p = strstr(buf, MAC_SEP); p; p = strstr(p + 1, MAC_SEP)) sep = p;
  if (!sep || len < 2 || buf[len - 1] != '}' || buf[len - 2] != '"') return err_reply(JsonVariantConst(), "bad_mac");
  char *mac = sep + strlen(MAC_SEP);
  if ((buf + len - 2) - mac != 64) return err_reply(JsonVariantConst(), "bad_mac");
  sep[0] = '}';  // body = everything before the separator + "}"
  char good[65];
  hmac_hex(buf, sep - buf + 1, good);
  if (!equal_ct(mac, good, 64)) return err_reply(JsonVariantConst(), "bad_mac");

  sep[1] = 0;
  bool has_id = false, ok = false;
  uint32_t id = 0;
  const char *err = "unknown_cmd";
  {  // the JSON document lives only here: it is freed before the reply allocates its own (no heap fragmentation)
    JsonDocument msg;
    if (deserializeJson(msg, buf)) return err_reply(JsonVariantConst(), "bad_args");
    JsonVariantConst idv = msg["id"];
    uint32_t ctr = msg["ctr"] | 0UL;
    if (ctr <= rx_ctr) return err_reply(idv, "replay");
    rx_ctr = ctr;
    if (rx_ctr - rx_saved >= RX_SAVE_STEP) {
      rx_saved = rx_ctr;
      EEPROM.put(EEPROM_RX_ADDR, rx_saved);
    }
    last_valid_ms = millis();
    synced = true;
    has_id = idv.is<uint32_t>();
    id = idv | 0UL;

    const char *name = msg["cmd"] | "";
    for (uint8_t i = 0; i < cmd_count; i++) {
      if (strcmp(cmds[i].name, name) == 0) {
        ok = cmds[i].fn(msg["args"].as<JsonObjectConst>());
        err = ok ? NULL : "bad_args";
        break;
      }
    }
  }
  reply_num(has_id, id, ok, err);
}

void link_setup(const Command *commands, uint8_t count) {
  cmds = commands;
  cmd_count = count;
  EEPROM.get(EEPROM_CTR_ADDR, tx_ctr);
  if (tx_ctr == 0xFFFFFFFFUL) tx_ctr = 0;  // blank EEPROM
  reserve_block();
  EEPROM.get(EEPROM_RX_ADDR, rx_ctr);      // hub counters at or below this were already seen before the reset
  if (rx_ctr == 0xFFFFFFFFUL) rx_ctr = 0;
  // The saved value can be up to RX_SAVE_STEP behind the last command seen. Jump past that gap on every boot, so a
  // command sniffed on the wire (an old "unlock") cannot be replayed after someone resets the board. The hub
  // catches up from "hello" (rx), or from the signed "replay" answer if hello was lost (hub/homie/link.py).
  rx_ctr += RX_SAVE_STEP;
  EEPROM.put(EEPROM_RX_ADDR, rx_ctr);
  rx_saved = rx_ctr;
}

void link_loop() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n') {
      last_line_ms = millis();
      if (len && buf[len - 1] == '\r') len--;  // CRLF: drop only the \r right before the \n
      buf[len] = 0;
      if (overflow) err_reply(JsonVariantConst(), "too_long");
      else if (len) handle_line();
      len = 0;
      overflow = false;
    } else if (len < sizeof(buf) - 1) {
      buf[len++] = c;
    } else {
      overflow = true;
    }
  }
}

void link_send(JsonDocument &msg) {
  if (++tx_ctr >= tx_reserved) reserve_block();
  msg["ctr"] = tx_ctr;
  char out[256];
  size_t n = serializeJson(msg, out, BODY_MAX);
  if (n == 0 || out[n - 1] != '}') return;
  char mac[65];
  hmac_hex(out, n, mac);
  out[n - 1] = 0;  // drop the closing brace, append the mac field
  Serial.print(out);
  Serial.print(MAC_SEP);
  Serial.print(mac);
  Serial.println("\"}");
}

bool link_failsafe() {
  return !synced || millis() - last_valid_ms > FAILSAFE_MS;
}

// The Pi pings every 2 s. Right after a line arrived the wire stays quiet, so code that turns interrupts off
// (DHT11: ~5 ms) cannot drop bytes of a frame (dropped bytes = bad_mac = a false "intrusion" alert on the Pi).
// If the Pi is silent (> 3 s) there is nothing to lose either.
bool link_quiet() {
  unsigned long since = millis() - last_line_ms;
  return !Serial.available() && len == 0 && (since < 150 || since > 3000);
}

uint32_t link_rx_ctr() { return rx_ctr; }
