#pragma once
#include "policy.h"
#include "esp_err.h"
#include "cJSON.h"
#include "esp_wifi.h"

typedef struct {
    char ssid[33], password[64];
    uint8_t limit, dual;
} profile_t;
extern char admin_key[33];
extern site_t *sites;
bool persist(const char *key, const void *data, size_t size);
bool set_profile(profile_t *next, bool ap);
bool request_scan(void);
void request_restart(void);
void network_info(cJSON *out);
void web_start(void);
bool probe_start(const char *url);
int probe_result(void);
