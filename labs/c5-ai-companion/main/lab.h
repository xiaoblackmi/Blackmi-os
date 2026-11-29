#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define LAB_SDP_LIMIT 8192
#define LAB_WIRE_LIMIT 768

int64_t lab_ms(void);
bool lab_online(void);
void lab_heap(const char *stage);
void lab_report_signal(const char *sdp, size_t size);
bool lab_valid_offer(const char *sdp);
bool lab_rtc_active(void);
void lab_rtc_begin(char *offer);
void lab_rtc_poll(void);
void lab_rtc_end(const char *reason);
void lab_cloud(bool text, const char *key);
