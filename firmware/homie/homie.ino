// Homie firmware: Arduino Mega 2560 + Osoyoo shield. See docs/protocol.md.
// Each area lives in its own file: link (serial + HMAC), sensors, access (RFID + relay).
#include "access.h"
#include "link.h"
#include "pins.h"
#include "sensors.h"

// A signed frame is ~120 B; the default 64 B RX buffer overflows while the loop is busy (DHT, RFID) and commands vanish silently.
#if SERIAL_RX_BUFFER_SIZE < 256
#error "Compile with --build-property build.extra_flags=-DSERIAL_RX_BUFFER_SIZE=256 (see README.md)"
#endif

static bool led_on = false;
static unsigned long last_hb = 0;

static bool cmd_ping(JsonObjectConst) { return true; }

static bool cmd_led_set(JsonObjectConst args) {
  if (!args["on"].is<bool>()) return false;
  led_on = args["on"];
  return true;
}

static const Command COMMANDS[] = {
  {"ping", cmd_ping},
  {"lock.set", cmd_lock_set},
  {"led.set", cmd_led_set},
  {"rfid.allow", cmd_rfid_allow},
};

void setup() {
  Serial.begin(115200);
  pinMode(PIN_LED, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_BUZZER, LOW);
  link_setup(COMMANDS, sizeof(COMMANDS) / sizeof(COMMANDS[0]));
  sensors_setup();
  access_setup();
  JsonDocument e;
  e["evt"] = "hello";
  e["fw"] = "0.1";
  e["rx"] = link_rx_ctr();
  link_send(e);
}

void loop() {
  unsigned long now = millis();
  link_loop();
  sensors_loop();
  access_loop();

  if (now - last_hb >= 2000) {
    last_hb = now;
    JsonDocument e;
    e["evt"] = "heartbeat";
    e["uptime_s"] = now / 1000;
    e["failsafe"] = link_failsafe();
    link_send(e);
  }

  // Buzzer (if fitted): beeps on gas, so a leak at night wakes someone and works without looking at the screen
  digitalWrite(PIN_BUZZER, sensors_gas_alarm() && (now / 250) % 2);

  // LED: fast blink on gas, slow blink in fail-safe, otherwise follows the simulated lights
  if (sensors_gas_alarm()) digitalWrite(PIN_LED, (now / 150) % 2);
  else if (link_failsafe()) digitalWrite(PIN_LED, (now / 1000) % 2);
  else digitalWrite(PIN_LED, led_on);
}
