// Pinout.
#pragma once

#define PIN_DHT      2
#define PIN_PIR      3
#define PIN_RELAY    7
#define PIN_GAS      A0
#define PIN_RFID_SS  48   // shield RFID header: SDA
#define PIN_RFID_RST 49
#define PIN_LED      13
#define PIN_BUZZER   4    // optional active 5 V buzzer (3-pin port D4): gas alarm. Not in our kit yet: harmless if absent.
#define PIN_SPI_SS   53   // Mega hardware SS: must stay an OUTPUT (HIGH) or SPI drops to slave mode and the RC522 dies

#define RELAY_ACTIVE HIGH  // set the relay module jumper to "High Level Trigger" and add a 10k pull-down D7 -> GND, so it stays off while the Mega boots
