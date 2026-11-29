#include <stdio.h>
#include <string.h>
#include <time.h>
#include "cJSON.h"
#include "esp_crt_bundle.h"
#include "esp_http_client.h"
#include "mbedtls/platform_util.h"
#include "lab.h"

#define HTTP_BODY_LIMIT 8192
static char body[HTTP_BODY_LIMIT + 1];
static const char request[] =
    "{\"model\":\"deepseek-flash\",\"stream\":false,\"max_tokens\":32,"
    "\"thinking\":{\"type\":\"disabled\"},\"messages\":[{\"role\":\"user\","
    "\"content\":\"Reply with exactly the single word PONG.\"}]}";

typedef struct {
    size_t size;
    bool overflow;
} reply_t;

static esp_err_t on_http(esp_http_client_event_t *event)
{
    reply_t *reply = event->user_data;
    if (event->event_id == HTTP_EVENT_ON_DATA && event->data_len > 0) {
        size_t size = event->data_len;
        if (size > HTTP_BODY_LIMIT - reply->size) {
            reply->overflow = true;
            return ESP_FAIL;
        }
        memcpy(body + reply->size, event->data, size);
        reply->size += size;
    }
    return ESP_OK;
}

static bool valid_key(const char *key)
{
    size_t n = strlen(key);
    if (n < 8 || n > 200) return false;
    for (size_t i = 0; i < n; i++) if (key[i] < 33 || key[i] > 126) return false;
    return true;
}

void lab_cloud(bool text, const char *key)
{
    if (!lab_online() || lab_rtc_active() || time(NULL) < 1735689600LL || (text && !valid_key(key))) {
        puts("C5< ERROR cloud_precondition");
        return;
    }
    char auth[208] = {0};
    reply_t reply = {0};
    esp_http_client_config_t cfg = {
        .url = text ? "https://api.deepseek.com/chat/completions" : "https://api.deepseek.com/models",
        .method = text ? HTTP_METHOD_POST : HTTP_METHOD_GET,
        .crt_bundle_attach = esp_crt_bundle_attach,
        .disable_auto_redirect = true, .timeout_ms = 8000,
        .event_handler = on_http, .user_data = &reply,
    };
    lab_heap(text ? "before_text" : "before_tls");
    int64_t start = lab_ms();
    esp_http_client_handle_t http = esp_http_client_init(&cfg);
    esp_err_t rc = http ? ESP_OK : ESP_ERR_NO_MEM;
    if (!rc && text) {
        snprintf(auth, sizeof(auth), "Bearer %s", key);
        rc = esp_http_client_set_header(http, "Authorization", auth);
        if (!rc) rc = esp_http_client_set_header(http, "Content-Type", "application/json");
        if (!rc) rc = esp_http_client_set_post_field(http, request, sizeof(request) - 1);
    }
    if (!rc) rc = esp_http_client_perform(http);
    int http_status = http ? esp_http_client_get_status_code(http) : -1;
    int tls_code = 0, tls_flags = 0;
    if (http) {
        esp_http_client_get_and_clear_last_tls_error(http, &tls_code, &tls_flags);
        esp_http_client_cleanup(http);
    }
    mbedtls_platform_zeroize(auth, sizeof(auth));
    body[reply.size] = 0;

    size_t reply_bytes = 0;
    bool pong = false;
    if (text && !rc && http_status == 200 && !reply.overflow) {
        cJSON *json = cJSON_ParseWithLengthOpts(body, reply.size + 1, NULL, true);
        cJSON *first = cJSON_GetArrayItem(cJSON_GetObjectItemCaseSensitive(json, "choices"), 0);
        cJSON *message = cJSON_GetObjectItemCaseSensitive(first, "message");
        const char *content = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(message, "content"));
        if (content) {
            reply_bytes = strlen(content);
            pong = !strcmp(content, "PONG");
        }
        cJSON_Delete(json);
    }
    printf("C5< %s rc=%s http=%d tls_code=%d verify_flags=%d elapsed_ms=%lld "
           "body_bytes=%zu overflow=%d reply_bytes=%zu pong=%d\n",
           text ? "TEXT" : "TLS", esp_err_to_name(rc), http_status, tls_code, tls_flags,
           (long long)(lab_ms() - start), reply.size, reply.overflow, reply_bytes, pong);
    mbedtls_platform_zeroize(body, sizeof(body));
    lab_heap(text ? "after_text" : "after_tls");
}
