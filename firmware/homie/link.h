// Signed serial link to the Pi (docs/protocol.md).
#pragma once
#include <ArduinoJson.h>

// Return false if args are invalid (-> "bad_args").
typedef bool (*CommandFn)(JsonObjectConst args);

struct Command {
  const char *name;
  CommandFn fn;
};

void link_setup(const Command *commands, uint8_t count);
void link_loop();                       // reads serial, verifies, runs commands
void link_send(JsonDocument &msg);      // adds ctr + mac and writes one line
bool link_failsafe();                   // true if no valid command from the Pi for 10 s
bool link_quiet();                     // safe moment for code that blocks interrupts (DHT11): see link.cpp
uint32_t link_rx_ctr();                // highest hub counter accepted (sent in `hello` so the hub never falls behind)
