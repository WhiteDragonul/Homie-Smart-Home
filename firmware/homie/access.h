// RFID access + relay door lock + EEPROM whitelist.
#pragma once
#include <ArduinoJson.h>
void access_setup();
void access_loop();
bool cmd_lock_set(JsonObjectConst args);
bool cmd_rfid_allow(JsonObjectConst args);
