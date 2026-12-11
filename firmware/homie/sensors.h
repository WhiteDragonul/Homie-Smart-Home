// DHT11 climate, PIR motion, MQ-2 gas.
#pragma once
void sensors_setup();
void sensors_loop();
bool sensors_gas_alarm();
