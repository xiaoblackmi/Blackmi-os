#include <ctype.h>
#include <stdio.h>
#include <string.h>
#include "esp_peer_default.h"
#include "lab.h"

#define LABEL "blackmi-c5-phase0"
#define PREFIX_LEN 11
static esp_peer_handle_t peer;
static char pending[LAB_WIRE_LIMIT];
static int pending_size;
static uint16_t stream;
static bool opened, closing, answer_sent;
static int64_t deadline, next_beacon, last_ack;
static unsigned tx, rx, beacon, ack, errors;
static char expected_ack[PREFIX_LEN + 1];

bool lab_valid_offer(const char *sdp)
{
    bool media = false, candidate = false, fingerprint = false;
    if (strncmp(sdp, "v=0\r\n", 5) && strncmp(sdp, "v=0\n", 4)) return false;
    for (const char *line = sdp; *line;) {
        size_t len = strcspn(line, "\n");
        if (len && line[len - 1] == '\r') --len;
        if (len > 1024) return false;
        if (len >= 2 && !strncmp(line, "m=", 2)) {
            if (media || len < 14 || strncmp(line, "m=application ", 14)) return false;
            media = true;
        }
        if (len >= 12 && !strncmp(line, "a=candidate:", 12)) {
            const char *type = strstr(line, " typ host");
            if (!type || type + 9 > line + len || (type + 9 < line + len && type[9] != ' ')) return false;
            candidate = true;
        }
        if (len == 117 && !strncmp(line, "a=fingerprint:sha-256 ", 22)) {
            fingerprint = true;
            for (size_t i = 22; i < len; ++i) {
                bool valid = ((i - 22) % 3 == 2) ? line[i] == ':' : isxdigit((unsigned char)line[i]);
                if (!valid) return false;
            }
        }
        line += strcspn(line, "\n");
        if (*line) ++line;
    }
    return media && candidate && fingerprint;
}

static int on_signal(esp_peer_msg_t *msg, void *ctx)
{
    if (msg->type == ESP_PEER_MSG_TYPE_SDP && !answer_sent && msg->size > 0) {
        size_t size = msg->size;
        if (msg->data[size - 1] == 0) --size;
        if (size > LAB_SDP_LIMIT || memchr(msg->data, 0, size)) {
            closing = true;
            puts("C5< ERROR answer_size");
        } else {
            answer_sent = true;
            lab_report_signal((const char *)msg->data, size);
        }
    }
    return 0;
}

static int on_state(esp_peer_state_t state, void *ctx)
{
    printf("C5< RTC state=%d\n", state);
    if (state == ESP_PEER_STATE_CONNECT_FAILED || state == ESP_PEER_STATE_DISCONNECTED ||
        state == ESP_PEER_STATE_DATA_CHANNEL_DISCONNECTED) closing = true;
    return 0;
}

static int on_open(esp_peer_data_channel_info_t *channel, void *ctx)
{
    if (opened || !channel->label || strcmp(channel->label, LABEL)) {
        closing = true;
        return 0;
    }
    stream = channel->stream_id;
    opened = true;
    last_ack = next_beacon = lab_ms();
    puts("C5< RTC channel_open");
    lab_heap("rtc_open");
    return 0;
}

static int on_close(esp_peer_data_channel_info_t *channel, void *ctx)
{
    closing = true;
    return 0;
}

static int on_data(esp_peer_data_frame_t *f, void *ctx)
{
    if (!opened || f->stream_id != stream || f->type != ESP_PEER_DATA_CHANNEL_STRING ||
        f->size < PREFIX_LEN || f->size > LAB_WIRE_LIMIT || !f->data) {
        ++errors;
        return 0;
    }
    if (f->size == PREFIX_LEN && !memcmp(f->data, expected_ack, PREFIX_LEN) &&
        expected_ack[0] == 'A') {
        last_ack = lab_ms();
        expected_ack[0] = 0;
        ++ack;
    } else if (f->data[0] == 'E' && f->data[1] == ':' && f->data[10] == ':' && !pending_size) {
        memcpy(pending, f->data, f->size);
        pending_size = f->size;
        ++rx;
    } else ++errors;
    return 0;
}

static bool send_text(char *data, int size)
{
    esp_peer_data_frame_t frame = {
        .type = ESP_PEER_DATA_CHANNEL_STRING, .stream_id = stream,
        .data = (uint8_t *)data, .size = size,
    };
    if (esp_peer_send_data(peer, &frame) == ESP_PEER_ERR_NONE) return true;
    ++errors;
    return false;
}

bool lab_rtc_active(void) { return peer != NULL; }

void lab_rtc_begin(char *offer)
{
    esp_peer_default_cfg_t extra = {
        .data_ch_cfg = {.send_cache_size = 4096, .recv_cache_size = 4096},
        .agent_recv_timeout = 100, .max_candidates = 8,
    };
    esp_peer_cfg_t cfg = {
        .role = ESP_PEER_ROLE_CONTROLLED, .no_auto_reconnect = true,
        .enable_data_channel = true, .manual_ch_create = true,
        .extra_cfg = &extra, .extra_size = sizeof(extra),
        .on_state = on_state, .on_msg = on_signal, .on_data = on_data,
        .on_channel_open = on_open, .on_channel_close = on_close,
    };
    closing = opened = answer_sent = false;
    expected_ack[0] = 0;
    pending_size = 0;
    tx = rx = beacon = ack = errors = 0;
    deadline = lab_ms() + 120000;
    lab_heap("before_rtc");
    int err = esp_peer_open(&cfg, esp_peer_get_default_impl(), &peer);
    // Like the vendor demo, arm both roles. The controlled peer waits for the offer.
    if (!err) err = esp_peer_new_connection(peer);
    if (!err) {
        esp_peer_msg_t description = {
            .type = ESP_PEER_MSG_TYPE_SDP, .data = (uint8_t *)offer,
            .size = strlen(offer),
        };
        err = esp_peer_send_msg(peer, &description);
    }
    if (err) {
        printf("C5< ERROR start_rtc rc=%d\n", err);
        lab_rtc_end("start-error");
    }
}

void lab_rtc_end(const char *reason)
{
    if (!peer) return;
    esp_peer_close(peer);
    peer = NULL;
    memset(pending, 0, sizeof(pending));
    pending_size = 0;
    opened = false;
    printf("C5< RTC ended=%s echo_rx=%u echo_tx=%u beacons=%u beacon_ack=%u errors=%u\n",
           reason, rx, tx, beacon, ack, errors);
    lab_heap("after_rtc");
}

void lab_rtc_poll(void)
{
    if (!peer) return;
    int64_t now = lab_ms();
    if (closing || !lab_online() || (!opened && now >= deadline) || (opened && now - last_ack >= 20000)) {
        lab_rtc_end(closing ? "peer" : !lab_online() ? "wifi" : opened ? "beacon-timeout" : "handshake-timeout");
        return;
    }
    esp_peer_main_loop(peer);
    if (!opened || closing) return;
    if (pending_size) {
        if (send_text(pending, pending_size)) ++tx;
        pending_size = 0;
    }
    if (now >= next_beacon) {
        char frame[48];
        ++beacon;
        int size = snprintf(frame, sizeof(frame), "B:%08x:C5 beacon", beacon);
        if (send_text(frame, size)) snprintf(expected_ack, sizeof(expected_ack), "A:%08x:", beacon);
        next_beacon = now + 5000;
    }
}
