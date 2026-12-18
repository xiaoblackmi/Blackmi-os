#pragma once
#include <stdbool.h>
#include <stdint.h>

/* Network-order IPv4 addresses for the local DNS planner. */
uint32_t dns_gateway_lan(void);
uint32_t dns_gateway_resolver(void);
bool dns_gateway_forwarding(void);
bool dns_gateway_intercept(void);

/* Starts the single bounded DNS task. Returns false if resources are unavailable. */
bool dns_start(void);
