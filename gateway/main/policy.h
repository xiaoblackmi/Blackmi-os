#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define LAN_ADDR "192.168.77.1"
#define SITE_COUNT 16
#define HOST_SIZE 128
typedef struct {
    char name[49], url[385], host[HOST_SIZE], path[129];
    uint8_t enabled;
} site_t;

bool valid_text(const char *s, size_t min, size_t capacity);
bool valid_domain(const char *s);
bool valid_site(const site_t *s, const site_t *list, int index);
bool target_host(const char *url, char *host, int *port);
const char *redirect_for(const site_t *list, const char *host, const char *path);
void initial_site(site_t *first);
