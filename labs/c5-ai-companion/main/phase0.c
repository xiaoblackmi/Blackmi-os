#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdatomic.h>
#include <sys/time.h>
#include "cJSON.h"
#include "driver/usb_serial_jtag.h"
#include "driver/usb_serial_jtag_vfs.h"
#include "esp_idf_version.h"
#include "esp_chip_info.h"
#include "esp_event.h"
#include "esp_flash.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_psram.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "mbedtls/base64.h"
#include "mbedtls/platform_util.h"
#include "nvs_flash.h"
#include "lab.h"

#define SERIAL_LIMIT (4 * ((LAB_SDP_LIMIT + 2) / 3) + 32)
static char serial_line[SERIAL_LIMIT];
static char offer[LAB_SDP_LIMIT + 1];
static char encoded[SERIAL_LIMIT];
static atomic_bool online;
static atomic_int disconnect_reason;

int64_t lab_ms(void) { return esp_timer_get_time() / 1000; }
bool lab_online(void) { return atomic_load(&online); }

void lab_heap(const char *stage)
{
    uint32_t caps = MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT;
    printf("C5< HEAP stage=%s internal_free=%zu internal_min=%zu internal_largest=%zu psram_free=%zu stack_min=%u\n",
           stage, heap_caps_get_free_size(caps), heap_caps_get_minimum_free_size(caps),
           heap_caps_get_largest_free_block(caps), heap_caps_get_free_size(MALLOC_CAP_SPIRAM),
           (unsigned)uxTaskGetStackHighWaterMark(NULL));
}

static void hardware(void)
{
    esp_chip_info_t info;
    esp_chip_info(&info);
    uint32_t flash = 0;
    esp_err_t flash_rc = esp_flash_get_physical_size(NULL, &flash);
    size_t psram = esp_psram_is_initialized() ? esp_psram_get_size() : 0;
    printf("C5< HW target=%s chip=%d revision=%u cores=%u features=0x%lx flash=%lu flash_rc=%s psram=%zu idf=%s\n",
           CONFIG_IDF_TARGET, info.model, info.revision, info.cores,
           (unsigned long)info.features,
           (unsigned long)flash, esp_err_to_name(flash_rc), psram, esp_get_idf_version());
    lab_heap("hardware");
}

static void net_event(void *arg, esp_event_base_t base, int32_t id, void *data)
{
    if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) {
        atomic_store(&online, true);
    } else if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED) {
        atomic_store(&online, false);
        atomic_store(&disconnect_reason, ((wifi_event_sta_disconnected_t *)data)->reason);
    }
}

static void wifi_join(const unsigned char *body, size_t len)
{
    cJSON *json = cJSON_ParseWithLengthOpts((const char *)body, len + 1, NULL, true);
    cJSON *ssid = cJSON_GetObjectItemCaseSensitive(json, "ssid");
    cJSON *password = cJSON_GetObjectItemCaseSensitive(json, "password");
    const char *name = cJSON_GetStringValue(ssid);
    char *pass = password && cJSON_IsString(password) ? password->valuestring : NULL;
    wifi_config_t cfg = {0};
    esp_err_t rc = ESP_ERR_INVALID_ARG;
    if (name && pass && strlen(name) > 0 && strlen(name) <= sizeof(cfg.sta.ssid) &&
        strlen(pass) >= 8 && strlen(pass) < sizeof(cfg.sta.password)) {
        memcpy(cfg.sta.ssid, name, strlen(name));
        memcpy(cfg.sta.password, pass, strlen(pass));
        cfg.sta.threshold.authmode = WIFI_AUTH_WPA2_PSK;
        lab_rtc_end("wifi-change");
        esp_wifi_disconnect();
        atomic_store(&online, false);
        atomic_store(&disconnect_reason, 0);
        rc = esp_wifi_set_config(WIFI_IF_STA, &cfg);
        if (rc == ESP_OK) rc = esp_wifi_connect();
    }
    mbedtls_platform_zeroize(&cfg, sizeof(cfg));
    if (pass) mbedtls_platform_zeroize(pass, strlen(pass));
    cJSON_Delete(json);
    printf("C5< WIFI requested=%s\n", esp_err_to_name(rc));
}

static bool decode(const char *text, unsigned char *buf, size_t max, size_t *len)
{
    if (mbedtls_base64_decode(buf, max, len, (const unsigned char *)text, strlen(text)) != 0 || !*len)
        return false;
    if (memchr(buf, 0, *len)) return false;
    buf[*len] = 0;
    return true;
}

void lab_report_signal(const char *sdp, size_t size)
{
    size_t len;
    if (size > LAB_SDP_LIMIT ||
        mbedtls_base64_encode((unsigned char *)encoded, sizeof(encoded), &len,
                              (const unsigned char *)sdp, size) != 0) {
        puts("C5< ERROR answer_encoding");
        return;
    }
    printf("C5< ANSWER %s\n", encoded);
    mbedtls_platform_zeroize(encoded, len);
}

static void command(char *line)
{
    unsigned char secret[256];
    size_t n = 0;
    if (!strcmp(line, "HW")) hardware();
    else if (!strcmp(line, "STATUS")) {
        wifi_ap_record_t ap = {0};
        esp_err_t rc = esp_wifi_sta_get_ap_info(&ap);
        printf("C5< STATUS online=%d wifi_reason=%d channel=%u rssi=%d rtc=%d\n",
               lab_online(), atomic_load(&disconnect_reason), rc == ESP_OK ? ap.primary : 0,
               rc == ESP_OK ? ap.rssi : 0, lab_rtc_active());
        lab_heap("status");
    } else if (!strcmp(line, "CLOSE")) {
        lab_rtc_end("usb");
        puts("C5< CLOSED");
    } else if (!strcmp(line, "CLEAR")) {
        lab_rtc_end("clear");
        esp_wifi_disconnect();
        wifi_config_t empty = {0};
        esp_wifi_set_config(WIFI_IF_STA, &empty);
        puts("C5< CLEARED");
    } else if (!strncmp(line, "TIME ", 5)) {
        char *end;
        long long epoch = strtoll(line + 5, &end, 10);
        struct timeval tv = {.tv_sec = (time_t)epoch};
        printf("C5< TIME ok=%d\n", !*end && epoch >= 1735689600LL && epoch < 4102444800LL &&
               settimeofday(&tv, NULL) == 0);
    } else if (!strcmp(line, "TLS")) lab_cloud(false, NULL);
    else if (!strncmp(line, "TEXT ", 5)) {
        if (decode(line + 5, secret, sizeof(secret) - 1, &n)) lab_cloud(true, (const char *)secret);
        else puts("C5< ERROR text_input");
    } else if (!strncmp(line, "WIFI ", 5)) {
        if (decode(line + 5, secret, sizeof(secret) - 1, &n)) wifi_join(secret, n);
        else puts("C5< ERROR wifi_input");
    } else if (!strncmp(line, "RTC ", 4)) {
        if (!lab_online()) puts("C5< ERROR wifi_offline");
        else if (lab_rtc_active()) puts("C5< ERROR peer_busy");
        else if (!decode(line + 4, (unsigned char *)offer, LAB_SDP_LIMIT, &n) || !lab_valid_offer(offer))
            puts("C5< ERROR invalid_offer");
        else lab_rtc_begin(offer);
    } else puts("C5< ERROR command");
    mbedtls_platform_zeroize(secret, sizeof(secret));
}

void app_main(void)
{
    // Application output uses curated metrics. Dependent libraries may include SDP in debug logs.
    esp_log_level_set("*", ESP_LOG_NONE);
    setvbuf(stdout, NULL, _IONBF, 0);
    usb_serial_jtag_driver_config_t usb = {.tx_buffer_size = 1024, .rx_buffer_size = 2048};
    ESP_ERROR_CHECK(usb_serial_jtag_driver_install(&usb));
    usb_serial_jtag_vfs_use_driver();
    ESP_ERROR_CHECK(nvs_flash_init());
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    if (!esp_netif_create_default_wifi_sta()) abort();
    wifi_init_config_t wifi = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&wifi));
    ESP_ERROR_CHECK(esp_wifi_set_storage(WIFI_STORAGE_RAM));
    ESP_ERROR_CHECK(esp_event_handler_register(WIFI_EVENT, WIFI_EVENT_STA_DISCONNECTED, net_event, NULL));
    ESP_ERROR_CHECK(esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, net_event, NULL));
    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
    ESP_ERROR_CHECK(esp_wifi_start());
    ESP_ERROR_CHECK(esp_wifi_set_ps(WIFI_PS_NONE));
    hardware();
    puts("C5< READY");

    size_t used = 0;
    bool overflow = false;
    for (;;) {
        uint8_t chunk[192];
        int bytes = usb_serial_jtag_read_bytes(chunk, sizeof(chunk), 0);
        for (int i = 0; i < bytes; ++i) {
            unsigned char c = chunk[i];
            if (c == '\r') continue;
            if (c == '\n') {
                serial_line[used] = 0;
                if (!overflow && !strncmp(serial_line, "C5> ", 4)) command(serial_line + 4);
                else if (overflow) puts("C5< ERROR serial_limit");
                mbedtls_platform_zeroize(serial_line, used);
                used = 0;
                overflow = false;
            } else if (c < 32 || c > 126 || used >= sizeof(serial_line) - 1) overflow = true;
            else if (!overflow) serial_line[used++] = c;
        }
        mbedtls_platform_zeroize(chunk, sizeof(chunk));
        lab_rtc_poll();
        vTaskDelay(pdMS_TO_TICKS(5));
    }
}
