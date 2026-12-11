// Pushes climate / motion / gas events to the Pi.
#include <Arduino.h>
#include <DHT.h>
#include "link.h"
#include "pins.h"
#include "sensors.h"

static const int GAS_ON = 420;                 // alarm at or above; keep in sync with hub/homie/safety.py
static const int GAS_OFF = 350;                // back to normal only below this (hysteresis: no flapping around the threshold)
static const int GAS_FAULT_LOW = 5, GAS_FAULT_HIGH = 1015;  // keep in sync with hub/homie/safety.py
static const unsigned long GAS_WARMUP_MS = 90000;  // MQ-2 heater needs 1-2 min: readings before that are garbage
static const unsigned long CLIMATE_MS = 5000;
static const unsigned long GAS_MS = 1000;

static DHT dht(PIN_DHT, DHT11);
static unsigned long last_climate = 0, last_gas = 0;
static int last_gas_sent = -100;
static bool last_pir = false, gas_alarm = false, gas_warm = false;

void sensors_setup() {
  dht.begin();
  pinMode(PIN_PIR, INPUT);
}

void sensors_loop() {
  unsigned long now = millis();

  bool pir = digitalRead(PIN_PIR);
  if (pir && !last_pir) {
    JsonDocument e;
    e["evt"] = "motion";
    link_send(e);
  }
  last_pir = pir;

  // DHT11 blocks interrupts for ~5 ms: read only right after a frame from the Pi, never while one may arrive
  if (now - last_climate >= CLIMATE_MS && link_quiet()) {
    last_climate = now;
    float t = dht.readTemperature(), h = dht.readHumidity();
    if (!isnan(t) && !isnan(h)) {
      JsonDocument e;
      e["evt"] = "climate";
      e["temp_c"] = t;
      e["humidity"] = h;
      link_send(e);
    }
  }

  if (now - last_gas >= GAS_MS) {
    last_gas = now;
    int level = analogRead(PIN_GAS);
    if (now >= GAS_WARMUP_MS) gas_warm = true;  // latched: millis() wraps after 49 days and must not "cool" the sensor for 90 s
    bool warm = gas_warm;
    // A reading stuck at a rail is a cut or shorted wire, not gas: it must not open the door (the hub alerts instead)
    bool fault = level <= GAS_FAULT_LOW || level >= GAS_FAULT_HIGH;
    bool alarm = warm && !fault && (level >= GAS_ON || (gas_alarm && level >= GAS_OFF));
    if (abs(level - last_gas_sent) >= 20 || alarm != gas_alarm) {
      last_gas_sent = level;
      gas_alarm = alarm;
      JsonDocument e;
      e["evt"] = "gas";
      e["level"] = level;
      e["alarm"] = alarm;  // the Arduino decides (hysteresis + warm-up); the hub does not re-derive it
      e["warm"] = warm;
      link_send(e);
    }
  }
}

bool sensors_gas_alarm() { return gas_alarm; }
