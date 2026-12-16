#include "gateway.h"
#include "ingress.h"
#include <stdatomic.h>
#include <stdio.h>
#include <string.h>
#include "bootloader_random.h"
#include "esp_event.h"
#include "esp_heap_caps.h"
#include "esp_netif.h"
#include "esp_netif_net_stack.h"
#include "esp_random.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/semphr.h"
#include "lwip/inet.h"
#include "lwip/netif.h"
#include "lwip/prot/ip4.h"
#include "nvs_flash.h"

#define SCANS 16
#define LOGS 10
#define LAN_NET 0xc0a84d00u
#define MASK 0xffffff00u
_Static_assert(ESP_WIFI_MAX_CONN_NUM == 15, "Review SDK station limits");
_Static_assert(CONFIG_LWIP_DHCPS_MAX_STATION_NUM >= ESP_WIFI_MAX_CONN_NUM, "Insufficient leases");
static esp_netif_t *ap, *sta;
static struct netif *ap_if, *sta_if;
static nvs_handle_t storage;
char admin_key[33];
site_t *sites;
static SemaphoreHandle_t lock;
static QueueHandle_t commands;
typedef enum { SCAN, JOIN, HOTSPOT } action_t;
typedef struct { action_t action; profile_t profile; } command_t;
static atomic_uint ap_bytes, sta_bytes, dropped, got_ip, ap_epoch;
static atomic_bool forwarding,reboot;
static atomic_int disconnected, scan_done;
static int64_t now_ms(void) { return esp_timer_get_time()/1000; }

// Runs in lwIP before NAPT, including packets addressed to a different interface.
// Do not allocate, log, block, or trust IPv4 lengths in this hook.
int gateway_ingress(struct pbuf *p, struct netif *in)
{
    if (in != ap_if && in != sta_if) return 0;
    if (p->len < IP_HLEN) goto drop;
    const struct ip_hdr *ip = p->payload;
    uint32_t dst = ntohl(ip->dest.addr);
    if (in == sta_if) {
        if ((dst & MASK) == LAN_NET) goto drop;
        unsigned h = IPH_HL_BYTES(ip);
        if (IPH_PROTO(ip) == 6 && !(ntohs(IPH_OFFSET(ip)) & IP_OFFMASK) &&
            (h < IP_HLEN || p->tot_len < h+4 ||
             (pbuf_get_at(p,h+2)==0 && pbuf_get_at(p,h+3)==80))) goto drop;
        atomic_fetch_add_explicit(&sta_bytes,p->tot_len,memory_order_relaxed);
    } else {
        if ((dst & MASK) != LAN_NET && dst != UINT32_MAX && dst < 0xe0000000u &&
            !atomic_load_explicit(&forwarding,memory_order_relaxed)) goto drop;
        atomic_fetch_add_explicit(&ap_bytes,p->tot_len,memory_order_relaxed);
    }
    return 0;
drop:
    pbuf_free(p);
    atomic_fetch_add_explicit(&dropped,1,memory_order_relaxed);
    return 1;
}

typedef struct {
    char ssid[33];
    int rssi, channel;
} found_t;
typedef struct {
    profile_t hotspot, uplink;
    int cpu, clients, rssi, channel, count, scan_seq;
    bool scanning, napt, online, saved;
    char ip[16], dns[16], logs[LOGS][72];
    unsigned cursor, ap_kbps, sta_kbps;
    found_t results[SCANS];
} state_t;
static state_t state; // Single writer (main task). HTTP takes a snapshot under lock.
static state_t published;

static void note(const char *event, int code)
{
    char *s = state.logs[state.cursor++ % LOGS];
    snprintf(s,72,"%lus  %s (%d)",(unsigned long)(now_ms()/1000),event,code);
    printf("%s\n",s);
}

bool persist(const char *key, const void *data, size_t size)
{
    return nvs_set_blob(storage,key,data,size)==ESP_OK && nvs_commit(storage)==ESP_OK;
}

static bool load(const char *key, void *data, size_t size)
{
    size_t n=size;
    esp_err_t e=nvs_get_blob(storage,key,data,&n);
    if (e==ESP_ERR_NVS_NOT_FOUND) return false;
    ESP_ERROR_CHECK(e);
    ESP_ERROR_CHECK(n==size ? ESP_OK : ESP_ERR_INVALID_SIZE);
    return true;
}

static void secret(char *dst, unsigned bytes)
{
    uint8_t raw[16];
    esp_fill_random(raw,bytes);
    for (unsigned i=0;i<bytes;i++) sprintf(dst+2*i,"%02x",raw[i]);
}

static bool valid_profile(const profile_t *p, bool hotspot)
{
    if (!valid_text(p->password,0,sizeof(p->password))) return false;
    for (const unsigned char *c=(const unsigned char *)p->password; *c; ++c)
        if (*c>126) return false; // WPA passphrases are printable ASCII
    return valid_text(p->ssid,hotspot ? 1 : 0,sizeof(p->ssid)) &&
        valid_text(p->password, (hotspot || *p->password) ? 8 : 0,sizeof(p->password)) &&
        p->dual<=1 && (!hotspot || (p->limit && p->limit<=ESP_WIFI_MAX_CONN_NUM));
}

static void initialize_storage(void)
{
    ESP_ERROR_CHECK(nvs_flash_init());
    ESP_ERROR_CHECK(nvs_open("blackmi1",NVS_READWRITE,&storage));
    sites=heap_caps_calloc(SITE_COUNT,sizeof(*sites),MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);
    ESP_ERROR_CHECK(sites ? ESP_OK : ESP_ERR_NO_MEM);
    load("sites",sites,SITE_COUNT*sizeof(*sites));
    for (int i=0;i<SITE_COUNT;i++) {
        if (!*sites[i].name || !valid_text(sites[i].host,0,HOST_SIZE) ||
            !valid_text(sites[i].url,0,sizeof(sites[i].url)) ||
            !valid_text(sites[i].path,0,sizeof(sites[i].path))) memset(&sites[i],0,sizeof(site_t));
    }
    for (int i=0;i<SITE_COUNT;i++) {
        if (*sites[i].name && !valid_site(&sites[i],sites,i)) memset(&sites[i],0,sizeof(site_t));
    }
    bool has_ap=load("ap",&state.hotspot,sizeof(profile_t));
    bool has_key=load("key",admin_key,sizeof(admin_key));
    if (!has_ap || !has_key) {
        bootloader_random_enable();
        if (!has_ap) {
            strcpy(state.hotspot.ssid,"Blackmi Gateway");
            state.hotspot.limit=10;
            secret(state.hotspot.password,10);
        }
        if (!has_key) secret(admin_key,16);
        bootloader_random_disable();
        ESP_ERROR_CHECK(persist("ap",&state.hotspot,sizeof(profile_t)) &&
                        persist("key",admin_key,sizeof(admin_key)) ? ESP_OK : ESP_FAIL);

    }
    ESP_ERROR_CHECK(valid_profile(&state.hotspot,true) && valid_text(admin_key,32,33) ? ESP_OK : ESP_FAIL);
    if (!strcmp(state.hotspot.ssid,"Blackmi Gateway"))
        printf("AP password = %s\n",state.hotspot.password);
    load("sta",&state.uplink,sizeof(profile_t));
    ESP_ERROR_CHECK(valid_profile(&state.uplink,false) ? ESP_OK : ESP_FAIL);
    state.saved=true;
    printf("Blackmi http://" LAN_ADDR "/admin  Admin key = %s\n",admin_key);
}

bool set_profile(profile_t *p, bool hotspot)
{
    if (hotspot && !*p->password) {
        xSemaphoreTake(lock,portMAX_DELAY);
        strcpy(p->password,published.hotspot.password);
        xSemaphoreGive(lock);
    }
    if (!valid_profile(p,hotspot)) return false;
    command_t cmd={.action=hotspot?HOTSPOT:JOIN,.profile=*p};
    return !reboot && xQueueSend(commands,&cmd,0)==pdTRUE;
}

bool request_scan(void)
{
    command_t cmd={.action=SCAN};
    return !reboot && xQueueSend(commands,&cmd,0)==pdTRUE;
}

void request_restart(void) { reboot=true; }

static void event(void *ctx, esp_event_base_t base, int32_t id, void *data)
{
    if (base==IP_EVENT) {
        if (id==IP_EVENT_STA_GOT_IP) got_ip++;
        if (id==IP_EVENT_STA_LOST_IP) disconnected=-1;
    } else if (id==WIFI_EVENT_STA_DISCONNECTED) {
        disconnected=((wifi_event_sta_disconnected_t *)data)->reason;
    } else if (id==WIFI_EVENT_SCAN_DONE) {
        scan_done=1;
    } else if (id==WIFI_EVENT_AP_START) {
        ap_epoch++;
    }
}

static esp_err_t apply_ap(const profile_t *p)
{
    wifi_config_t cfg={.ap={.channel=1,.authmode=WIFI_AUTH_WPA2_PSK,
        .pairwise_cipher=WIFI_CIPHER_TYPE_CCMP,.max_connection=p->limit,
        .ssid_len=strlen(p->ssid)}};
    memcpy(cfg.ap.ssid,p->ssid,cfg.ap.ssid_len);
    strcpy((char *)cfg.ap.password,p->password);
    return esp_wifi_set_config(WIFI_IF_AP,&cfg);
}

static esp_err_t join(const profile_t *p)
{
    wifi_config_t cfg={0};
    memcpy(cfg.sta.ssid,p->ssid,strlen(p->ssid));
    strcpy((char *)cfg.sta.password,p->password);
    cfg.sta.threshold.authmode=*p->password ? WIFI_AUTH_WPA2_PSK : WIFI_AUTH_OPEN;
    esp_err_t e=esp_wifi_set_config(WIFI_IF_STA,&cfg);
    return e==ESP_OK ? esp_wifi_connect() : e;
}

static void start_radio(void)
{
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    ap=esp_netif_create_default_wifi_ap();
    sta=esp_netif_create_default_wifi_sta();
    ESP_ERROR_CHECK(ap && sta ? ESP_OK : ESP_FAIL);
    ap_if=esp_netif_get_netif_impl(ap);
    sta_if=esp_netif_get_netif_impl(sta);
    ESP_ERROR_CHECK(ap_if && sta_if ? ESP_OK : ESP_FAIL);
    esp_netif_ip_info_t lan={.ip.addr=inet_addr(LAN_ADDR),.gw.addr=inet_addr(LAN_ADDR),
                             .netmask.addr=htonl(MASK)};
    ESP_ERROR_CHECK(esp_netif_dhcps_stop(ap));
    ESP_ERROR_CHECK(esp_netif_set_ip_info(ap,&lan));
    // No option 6 until STA has received a real resolver address.
    ESP_ERROR_CHECK(esp_netif_dhcps_start(ap));
    wifi_init_config_t init=WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&init));
    ESP_ERROR_CHECK(esp_wifi_set_storage(WIFI_STORAGE_RAM));
    ESP_ERROR_CHECK(esp_event_handler_register(WIFI_EVENT,ESP_EVENT_ANY_ID,event,NULL));
    ESP_ERROR_CHECK(esp_event_handler_register(IP_EVENT,ESP_EVENT_ANY_ID,event,NULL));
    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_APSTA));
    ESP_ERROR_CHECK(apply_ap(&state.hotspot));
    ESP_ERROR_CHECK(esp_wifi_start());
    esp_err_t band=esp_wifi_set_band_mode(state.hotspot.dual ? WIFI_BAND_MODE_AUTO : WIFI_BAND_MODE_2G_ONLY);
    if (band!=ESP_OK) {
        note("band fallback",band);
        ESP_ERROR_CHECK(esp_wifi_set_band_mode(WIFI_BAND_MODE_2G_ONLY));
        state.hotspot.dual=0;
    }
    ESP_ERROR_CHECK(esp_wifi_set_ps(WIFI_PS_NONE));
}

static void refresh_dns(void)
{
    esp_netif_dns_info_t dns={0};
    if (esp_netif_get_dns_info(sta,ESP_NETIF_DNS_MAIN,&dns)!=ESP_OK ||
        !dns.ip.u_addr.ip4.addr) return;
    char str[16];
    snprintf(str,sizeof(str),IPSTR,IP2STR(&dns.ip.u_addr.ip4));
    if (!strcmp(str,state.dns)) return;
    // The DHCP server has its own resolver field. Update it on tcpip_thread.
    esp_err_t e=esp_netif_set_dns_info(ap,ESP_NETIF_DNS_MAIN,&dns);
    if (e==ESP_OK && !*state.dns) {
        uint8_t offer=2; // DHCPS_OFFER_DNS in IDF examples/wifi/softap_sta
        e=esp_netif_dhcps_stop(ap);
        if (e==ESP_OK || e==ESP_ERR_ESP_NETIF_DHCP_ALREADY_STOPPED) {
            e=esp_netif_dhcps_option(ap,ESP_NETIF_OP_SET,ESP_NETIF_DOMAIN_NAME_SERVER,
                                     &offer,sizeof(offer));
            esp_err_t start=esp_netif_dhcps_start(ap);
            if (start!=ESP_OK) e=start;
        }
    }
    if (e==ESP_OK) {
        strcpy(state.dns,str);
        note("DHCP DNS changed",0);
        // Prompt old leases to renew on the new DNS address only.
        esp_wifi_deauth_sta(0);
    } else note("DNS update failed",e);
}

static void finish_scan(bool done)
{
    state.count=0;
    uint16_t count=SCANS;
    wifi_ap_record_t *r=calloc(count,sizeof(*r));
    if (done && r && esp_wifi_scan_get_ap_records(&count,r)==ESP_OK) {
        for (int i=0;i<count;i++) {
            if (!valid_text((char *)r[i].ssid,1,sizeof(r[i].ssid))) continue;
            found_t *f=&state.results[state.count++];
            strcpy(f->ssid,(char *)r[i].ssid);
            f->channel=r[i].primary;
            f->rssi=r[i].rssi;
        }
    } else {
        esp_wifi_scan_stop();
        esp_wifi_clear_ap_list();
        note("scan failed",-1);
    }
    free(r);
    state.scanning=false;
    state.scan_seq++;
}

static void sample(void)
{
    static int64_t last;
    static uint32_t idle;
    int64_t us=esp_timer_get_time();
    if (us-last<1000000) return;
    uint32_t cur=ulTaskGetIdleRunTimeCounter();
    int pct=(uint64_t)(cur-idle)*100/(us-last);
    state.cpu=pct>=100 ? 0 : 100-pct;
    idle=cur;
    state.ap_kbps=(uint64_t)atomic_exchange(&ap_bytes,0)*8000/(us-last);
    state.sta_kbps=(uint64_t)atomic_exchange(&sta_bytes,0)*8000/(us-last);
    last=us;
    wifi_sta_list_t clients;
    state.clients=esp_wifi_ap_get_sta_list(&clients)==ESP_OK ? clients.num : -1;
    wifi_ap_record_t rec;
    state.rssi=esp_wifi_sta_get_ap_info(&rec)==ESP_OK ? rec.rssi : 0;
    uint8_t channel=0;
    wifi_second_chan_t secondary;
    esp_wifi_get_channel(&channel,&secondary);
    state.channel=channel;
    esp_netif_dhcp_status_t dhcp;
    if (esp_netif_is_netif_up(ap) && esp_netif_dhcps_get_status(ap,&dhcp)==ESP_OK &&
        dhcp!=ESP_NETIF_DHCP_STARTED) {
        esp_err_t e=esp_netif_dhcps_start(ap);
        if (e!=ESP_OK) note("DHCP restart failed",e);
    }
    if (state.online) refresh_dns();
}

static void offline(void)
{
    state.online=false;
    state.ip[0]=0;
    forwarding=false;
}

static void manage(void)
{
    int64_t retry=0,deadline=0,scan_end=0;
    unsigned epoch=0,delay=2;
    bool trying=false,associated=false;
    for (;;) {
        int64_t now=now_ms();
        if (reboot && uxQueueMessagesWaiting(commands)==0) {
            vTaskDelay(pdMS_TO_TICKS(800));
            esp_restart();
        }
        if (epoch!=ap_epoch || !state.napt) {
            epoch=ap_epoch;
            state.napt=esp_netif_is_netif_up(ap) && esp_netif_napt_enable(ap)==ESP_OK;
        }
        int reason=atomic_exchange(&disconnected,0);
        if (reason && (trying || associated)) {
            offline();
            trying=associated=false;
            note("STA disconnected",reason);
            retry=now+delay*1000;
            delay=delay<32 ? delay*2 : 60;
            if (reason<0) esp_wifi_disconnect();
        }
        if (atomic_exchange(&got_ip,0) && (trying || associated)) {
            esp_netif_ip_info_t info;
            wifi_ap_record_t rec;
            if (esp_wifi_sta_get_ap_info(&rec)==ESP_OK &&
                !strncmp((char *)rec.ssid,state.uplink.ssid,32) &&
                esp_netif_get_ip_info(sta,&info)==ESP_OK && info.ip.addr) {
                trying=false;
                associated=true;
                delay=2;
                uint32_t common=ntohl(info.netmask.addr)&MASK;
                if ((ntohl(info.ip.addr)&common)==(LAN_NET&common)) {
                    offline();
                    note("LAN subnet conflict",-1);
                    esp_wifi_disconnect();
                } else {
                    state.online=true;
                    snprintf(state.ip,sizeof(state.ip),IPSTR,IP2STR(&info.ip));
                    if (!state.saved) {
                        state.saved=persist("sta",&state.uplink,sizeof(profile_t));
                        if (!state.saved) note("STA save failed",-1);
                    }
                    refresh_dns();
                    note("STA got IP",0);
                }
            }
        }
        if (trying && now>=deadline) {
            esp_wifi_disconnect();
            disconnected=-2;
        }
        if (state.scanning) {
            bool done=atomic_exchange(&scan_done,0);
            if (done || now>=scan_end) finish_scan(done);
        }
        command_t cmd;
        if (!state.scanning && xQueueReceive(commands,&cmd,0)==pdTRUE) {
            profile_t *p=&cmd.profile;
            if (cmd.action==SCAN) {
                scan_done=0;
                esp_err_t e=esp_wifi_scan_start(NULL,false);
                if (e==ESP_OK) {
                    state.scanning=true;
                    scan_end=now+15000;
                } else {
                    state.count=0;
                    state.scan_seq++;
                    note("scan busy",e);
                }
            } else if (cmd.action==JOIN) {
                offline();
                trying=associated=false;
                esp_wifi_disconnect();
                retry=now+800;
                delay=2;
                state.uplink=*p;
                state.saved=!*p->ssid && persist("sta",p,sizeof(*p));
                if (!*p->ssid && !state.saved) note("STA forget failed",-1);
            } else if (cmd.action==HOTSPOT) {
                vTaskDelay(pdMS_TO_TICKS(500));
                bool band_change=state.hotspot.dual!=p->dual;
                esp_err_t e=apply_ap(p);
                if (e==ESP_OK && persist("ap",p,sizeof(*p))) {
                    state.hotspot=*p;
                    if (band_change) reboot=true;
                    else esp_wifi_deauth_sta(0);
                } else {
                    apply_ap(&state.hotspot);
                    note("AP update failed",e);
                }
            }
        }
        if (*state.uplink.ssid && !trying && !associated && !state.scanning && now>=retry && !reboot) {
            trying=true;
            deadline=now+30000;
            esp_err_t e=join(&state.uplink);
            if (e!=ESP_OK) disconnected=-(int)e;
        }
        forwarding=state.napt && state.online;
        sample();
        xSemaphoreTake(lock,portMAX_DELAY);
        published=state;
        xSemaphoreGive(lock);
        vTaskDelay(pdMS_TO_TICKS(200));
    }
}

void network_info(cJSON *out)
{
    static state_t snap; // HTTP server is single-threaded
    xSemaphoreTake(lock,portMAX_DELAY);
    snap=published;
    xSemaphoreGive(lock);
#define NUM(k,v) cJSON_AddNumberToObject(out,k,v)
#define STR(k,v) cJSON_AddStringToObject(out,k,v)
    STR("ap",snap.hotspot.ssid); STR("ssid",snap.uplink.ssid);
    NUM("limit",snap.hotspot.limit); NUM("dual",snap.hotspot.dual);
    STR("ip",snap.ip); STR("dns",snap.dns);
    NUM("uptime",now_ms()/1000); NUM("clients",snap.clients);
    NUM("channel",snap.channel); NUM("rssi",snap.rssi);
    NUM("napt",snap.napt); NUM("online",snap.online); NUM("saved",snap.saved);
    NUM("apKbps",snap.ap_kbps); NUM("staKbps",snap.sta_kbps);
    NUM("cpu",snap.cpu); NUM("drop",atomic_load(&dropped));
    uint32_t caps=MALLOC_CAP_INTERNAL|MALLOC_CAP_8BIT;
    NUM("heap",heap_caps_get_free_size(caps));
    NUM("min",heap_caps_get_minimum_free_size(caps));
    NUM("largest",heap_caps_get_largest_free_block(caps));
    NUM("psram",heap_caps_get_free_size(MALLOC_CAP_SPIRAM));
    NUM("psramTotal",heap_caps_get_total_size(MALLOC_CAP_SPIRAM));
    NUM("scanning",snap.scanning); NUM("seq",snap.scan_seq);
    cJSON *logs=cJSON_AddArrayToObject(out,"logs");
    for (unsigned i=0;i<LOGS && i<snap.cursor;i++)
        cJSON_AddItemToArray(logs,cJSON_CreateString(snap.logs[(snap.cursor-1-i)%LOGS]));
    cJSON *scan=cJSON_AddArrayToObject(out,"scan");
    for (int i=0;i<snap.count;i++) {
        cJSON *item=cJSON_CreateArray();
        cJSON_AddItemToArray(scan,item);
        cJSON_AddItemToArray(item,cJSON_CreateString(snap.results[i].ssid));
        cJSON_AddItemToArray(item,cJSON_CreateNumber(snap.results[i].rssi));
        cJSON_AddItemToArray(item,cJSON_CreateNumber(snap.results[i].channel));
    }
}

static void *json_alloc(size_t n)
{
    return heap_caps_malloc(n,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);
}

void app_main(void)
{
    lock=xSemaphoreCreateMutex();
    commands=xQueueCreate(3,sizeof(command_t));
    ESP_ERROR_CHECK(lock && commands ? ESP_OK : ESP_ERR_NO_MEM);
    initialize_storage();
    note("reset reason",esp_reset_reason());
    start_radio();
    published=state;
    cJSON_Hooks hooks={.malloc_fn=json_alloc,.free_fn=free};
    cJSON_InitHooks(&hooks);
    web_start();
    manage();
}
