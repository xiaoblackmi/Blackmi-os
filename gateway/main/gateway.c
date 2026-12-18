#include "gateway.h"
#include "dns.h"
#include "ingress.h"
#include "link.h"
#include "storage.h"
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
#ifdef CONFIG_LWIP_DHCPS_ADD_DNS
#error Disable automatic DHCP DNS to avoid duplicate option 6
#endif
_Static_assert(ESP_WIFI_MAX_CONN_NUM == 15, "Review SDK station limits");
_Static_assert(CONFIG_LWIP_DHCPS_MAX_STATION_NUM >= ESP_WIFI_MAX_CONN_NUM, "Insufficient leases");
static esp_netif_t *ap, *sta;
static struct netif *ap_if, *sta_if;
static nvs_handle_t storage;
char admin_key[33];
site_t *sites;
entry_t *entry;
atomic_bool entry_active;
static SemaphoreHandle_t lock;
static QueueHandle_t commands;
typedef enum { SCAN, JOIN, HOTSPOT } action_t;
typedef struct { action_t action; profile_t profile; } command_t;
static atomic_uint ap_bytes,sta_bytes,dropped,ap_epoch,attempt,lan=LAN_PRIMARY;
static atomic_uint resolver,net_generation;
static atomic_bool forwarding,reboot,overflow;
static atomic_int scan_done;
static int64_t now_ms(void) { return esp_timer_get_time()/1000; }
static QueueHandle_t events;
static profile_t last_good;
static link_t link_state;
static bool volatile_config;
static atomic_bool store_error;
static bool unclaimed;
const char *lan_address(void) {return lan==LAN_PRIMARY ? LAN_ADDR : "172.29.77.1";}
bool link_ready(void) {return forwarding;}
unsigned network_generation(void) {return net_generation;}
uint32_t dns_gateway_lan(void) {return htonl(atomic_load(&lan)+1u);}
uint32_t dns_gateway_resolver(void) {return atomic_load(&resolver);}
bool dns_gateway_forwarding(void) {return atomic_load(&forwarding);}
bool dns_gateway_intercept(void) {return atomic_load(&entry_active);}

// ESP-IDF 5.5.5 appends options before writing END. The AP always advertises
// the local resolver so the fixed entry and offline navigation do not depend
// on upstream DHCP DNS. No captive portal or extra DHCP options are enabled.
void gateway_dns_option(struct netif *in,unsigned kind,unsigned char **end)
{
    if (in!=ap_if || (kind!=2 && kind!=5)) return;
    uint32_t dns=dns_gateway_lan();
    unsigned char *d=*end;
    d[0]=6; d[1]=4;
    memcpy(d+2,&dns,4);
    *end=d+6;
}

// Pre-NAPT hook. lwIP NAPT accesses L4 headers directly in the first pbuf.
// IPv4 reassembly is off for this target. Never parse non-initial fragments.
int gateway_ingress(struct pbuf *p, struct netif *in)
{
    if (in != ap_if && in != sta_if) return 0;
    if (p->len<IP_HLEN) goto drop;
    const struct ip_hdr *ip=p->payload;
    unsigned h=IPH_HL_BYTES(ip),len=ntohs(IPH_LEN(ip)),proto=IPH_PROTO(ip);
    unsigned needed=proto==6 ? 20 : (proto==17 || proto==1 ? 8 : 0);
    if (h<IP_HLEN || len<h+needed || p->len<h+needed || p->tot_len<len ||
        (ntohs(IPH_OFFSET(ip)) & (IP_OFFMASK|IP_MF))) goto drop;
    uint32_t dst=ntohl(ip->dest.addr),src=ntohl(ip->src.addr);
    uint32_t net=atomic_load_explicit(&lan,memory_order_relaxed);
    unsigned port=proto==6 || proto==17 ? (pbuf_get_at(p,h+2)<<8)|pbuf_get_at(p,h+3) : 0;
    unsigned dhcp_src=proto==17 && (port==67 || port==68) ?
                      (pbuf_get_at(p,h)<<8)|pbuf_get_at(p,h+1) : 0;
    if ((dst>>24)==127 || (src>>24)==127) goto drop;
    if (in==sta_if) {
        // The normal DHCP client must be able to detect overlapping leases.
        if ((dst & LAN_MASK)==net && !(dhcp_src==67 && port==68)) goto drop;
        if (proto==6 && port==80) goto drop;
        atomic_fetch_add_explicit(&sta_bytes,p->tot_len,memory_order_relaxed);
    } else {
        bool dhcp=dhcp_src==68 && port==67 &&
                  (dst==UINT32_MAX || dst==net+1 || dst==net+255);
        if (!dhcp && (src<=net+1 || src>=net+255)) goto drop;
        if ((dst & LAN_MASK)!=net && dst!=UINT32_MAX && dst<0xe0000000u &&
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
static state_t *state; // Single writer (main task). HTTP takes a snapshot under lock.
static state_t *published,*snap;

static void note(const char *event, int code)
{
    char *s = state->logs[state->cursor++ % LOGS];
    snprintf(s,72,"%lus  %s (%d)",(unsigned long)(now_ms()/1000),event,code);
    printf("%s\n",s);
}

static journal_t journal;
static slot_t slots[4];
static SemaphoreHandle_t storage_lock;

static record_state_t read_record(const char *key,void *data,size_t size)
{
    if (volatile_config) return IO_ERROR;
    size_t n=size;
    esp_err_t e=nvs_get_blob(storage,key,data,&n);
    if (e==ESP_ERR_NVS_NOT_FOUND) return MISSING;
    if (e==ESP_ERR_NVS_INVALID_LENGTH || (e==ESP_OK && n!=size)) return BROKEN;
    return e==ESP_OK ? PRESENT : IO_ERROR;
}

static bool write_record(const char *key,const void *data,size_t size)
{
    return !volatile_config && nvs_set_blob(storage,key,data,size)==ESP_OK &&
           nvs_commit(storage)==ESP_OK;
}
static slot_t *slot(const char *key)
{
    return &slots[!strcmp(key,"ap")?0:!strcmp(key,"sta")?1:!strcmp(key,"entry")?3:2];
}

bool persist(const char *key,const void *data,size_t size)
{
    xSemaphoreTake(storage_lock,portMAX_DELAY);
    bool ok=journal_save(&journal,slot(key),key,data,size);
    if (ok && !strcmp(key,"sta") && !((const profile_t *)data)->ssid[0]) {
        // A forgotten credential must not return from the previous slot.
        const char *previous=slot(key)->seq&1 ? "sta0" : "sta1";
        esp_err_t old=nvs_erase_key(storage,previous);
        esp_err_t legacy=nvs_erase_key(storage,"sta");
        if ((old!=ESP_OK && old!=ESP_ERR_NVS_NOT_FOUND) ||
            (legacy!=ESP_OK && legacy!=ESP_ERR_NVS_NOT_FOUND) ||
            nvs_commit(storage)!=ESP_OK) store_error=true;
    }
    if (!ok) store_error=true;
    xSemaphoreGive(storage_lock);
    return ok;
}

static bool load(const char *key,void *data,size_t size)
{
    record_state_t status=journal_load(&journal,slot(key),key,data,size);
    if (slot(key)->degraded) {
        note("storage CRC or size mismatch",status);
        store_error=true;
    }
    if (status==PRESENT) return true;
    memset(data,0,size);
    if (status!=MISSING) {
        note("storage read failed",status);
        store_error=true;
    }
    return false;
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
    esp_err_t e=nvs_flash_init();
    if (e==ESP_OK) e=nvs_open("blackmi1",NVS_READWRITE,&storage);
    volatile_config=e!=ESP_OK;
    if (volatile_config) {
        store_error=true;
        note("NVS unavailable, recovery AP",e);
    }
    journal=(journal_t){read_record,write_record,NULL,SITE_COUNT*sizeof(*sites)};
    journal.scratch=heap_caps_malloc(sizeof(record_t)+journal.cap,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);
    ESP_ERROR_CHECK(journal.scratch ? ESP_OK : ESP_ERR_NO_MEM);
    sites=heap_caps_calloc(SITE_COUNT,sizeof(*sites),MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);
    ESP_ERROR_CHECK(sites ? ESP_OK : ESP_ERR_NO_MEM);
    entry=heap_caps_calloc(1,sizeof(*entry),MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);
    ESP_ERROR_CHECK(entry ? ESP_OK : ESP_ERR_NO_MEM);
    bool had_sites=load("sites",sites,SITE_COUNT*sizeof(*sites));
    for (int i=0;i<SITE_COUNT;i++) {
        if (!*sites[i].name || !valid_text(sites[i].host,0,HOST_SIZE) ||
            !valid_text(sites[i].url,0,sizeof(sites[i].url)) ||
            !valid_text(sites[i].path,0,sizeof(sites[i].path))) memset(&sites[i],0,sizeof(site_t));
    }
    for (int i=0;i<SITE_COUNT;i++) {
        if (slot("sites")->degraded) sites[i].enabled=0;
        if (*sites[i].name && !valid_site(&sites[i],sites,i)) memset(&sites[i],0,sizeof(site_t));
    }
    (void)load("entry",entry,sizeof(*entry));
    if (!valid_entry(entry)) {
        initial_entry(entry);
        if (!store_error && !persist("entry",entry,sizeof(*entry))) note("initial entry not saved",0);
    }
    atomic_store(&entry_active,entry->enabled!=0);
    bool has_ap=load("ap",&state->hotspot,sizeof(profile_t)) && valid_profile(&state->hotspot,true);
    record_state_t key_state=read_record("key",admin_key,sizeof(admin_key));
    bool has_key=key_state==PRESENT && valid_text(admin_key,32,sizeof(admin_key)) &&
                 strspn(admin_key,"0123456789abcdef")==32;
    if (!had_sites && !has_ap && key_state==MISSING && !store_error) {
        initial_site(sites);
        if (!persist("sites",sites,SITE_COUNT*sizeof(*sites))) note("initial site not saved",0);
    }
    uint8_t claimed=0;
    esp_err_t marker=volatile_config ? ESP_FAIL : nvs_get_u8(storage,"claimed",&claimed);
    unclaimed=!has_key || marker==ESP_ERR_NVS_NOT_FOUND || (marker==ESP_OK && !claimed);
    if (marker!=ESP_OK && marker!=ESP_ERR_NVS_NOT_FOUND) store_error=true;
    if (!has_ap || !has_key) {
        bootloader_random_enable();
        if (!has_ap) {
            state->hotspot=(profile_t){.ssid="Blackmi Gateway",.limit=10};
            secret(state->hotspot.password,10);
        }
        if (!has_key) secret(admin_key,16);
        bootloader_random_disable();
        if (!has_ap && !persist("ap",&state->hotspot,sizeof(profile_t))) note("temporary AP",0);
        if (!has_key && !volatile_config && key_state!=IO_ERROR &&
            (nvs_set_u8(storage,"claimed",0)!=ESP_OK || nvs_commit(storage)!=ESP_OK))
            store_error=true;
        if (!has_key && (key_state==IO_ERROR ||
            !write_record("key",admin_key,sizeof(admin_key)))) {
            store_error=true;
            note("temporary admin key",0);
        }
    }
    if (!has_ap || (unclaimed && !strcmp(state->hotspot.ssid,"Blackmi Gateway")))
        printf("AP password = %s\n",state->hotspot.password);
    if (!load("sta",&state->uplink,sizeof(profile_t)) || !valid_profile(&state->uplink,false))
        state->uplink=(profile_t){0};
    last_good=state->uplink;
    state->saved=!volatile_config;
    printf("Blackmi http://" LAN_ADDR "/admin\n");
    if (unclaimed) printf("Admin key = %s\n",admin_key);
}

// HTTP task only. A claimed unit no longer prints its key on each restart.
void claim_admin(void)
{
    if (!unclaimed || volatile_config) return;
    xSemaphoreTake(storage_lock,portMAX_DELAY);
    if (nvs_set_u8(storage,"claimed",1)==ESP_OK && nvs_commit(storage)==ESP_OK) unclaimed=false;
    else store_error=true;
    xSemaphoreGive(storage_lock);
}

bool rotate_key(const char *next)
{
    char check[33];
    xSemaphoreTake(storage_lock,portMAX_DELAY);
    bool ok=write_record("key",next,sizeof(check)) &&
        read_record("key",check,sizeof(check))==PRESENT && !memcmp(check,next,sizeof(check));
    if (ok) {
        memcpy(admin_key,next,33);
    } else store_error=true;
    xSemaphoreGive(storage_lock);
    return ok;
}

bool set_profile(profile_t *p, bool hotspot)
{
    bool retain=hotspot && !*p->password;
    if (retain) {
        xSemaphoreTake(lock,portMAX_DELAY);
        strcpy(p->password,published->hotspot.password);
        xSemaphoreGive(lock);
    }
    if (!valid_profile(p,hotspot)) return false;
    command_t cmd={.action=hotspot?HOTSPOT:JOIN,.profile=*p};
    // A previous queued AP change may still be waiting for a scan.
    if (retain) memset(cmd.profile.password,0,sizeof(cmd.profile.password));
    return !reboot && xQueueSend(commands,&cmd,0)==pdTRUE;
}

bool request_scan(void)
{
    command_t cmd={.action=SCAN};
    return !reboot && xQueueSend(commands,&cmd,0)==pdTRUE;
}

void request_restart(void) { reboot=true; }

typedef enum { ASSOCIATION, LEASE, LOST, LEFT } notice_t;
typedef struct {
    unsigned generation;
    notice_t kind;
    int reason;
    uint32_t ip;
    uint8_t bssid[6];
    char ssid[33];
} notice_msg_t;
static uint8_t joined_bssid[6];

static void event(void *ctx, esp_event_base_t base, int32_t id, void *data)
{
    notice_msg_t n={.generation=attempt};
    if (base==IP_EVENT) {
        if (id==IP_EVENT_STA_GOT_IP) {
            ip_event_got_ip_t *e=data;
            if (e->esp_netif!=sta) return;
            n.kind=LEASE;
            n.ip=e->ip_info.ip.addr;
        } else if (id==IP_EVENT_STA_LOST_IP) n.kind=LOST;
        else return;
    } else if (id==WIFI_EVENT_STA_CONNECTED) {
        n.kind=ASSOCIATION;
        memcpy(n.bssid,((wifi_event_sta_connected_t *)data)->bssid,6);
    } else if (id==WIFI_EVENT_STA_DISCONNECTED) {
        wifi_event_sta_disconnected_t *e=data;
        n.kind=LEFT;
        n.reason=e->reason;
        if (e->ssid_len<=32) memcpy(n.ssid,e->ssid,e->ssid_len);
        memcpy(n.bssid,e->bssid,6);
    } else {
        if (id==WIFI_EVENT_SCAN_DONE) scan_done=1;
        if (id==WIFI_EVENT_AP_START || id==WIFI_EVENT_AP_STOP) ap_epoch++;
        return;
    }
    if (xQueueSend(events,&n,0)!=pdTRUE) overflow=true;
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
                             .netmask.addr=htonl(LAN_MASK)};
    ESP_ERROR_CHECK(esp_netif_dhcps_stop(ap));
    ESP_ERROR_CHECK(esp_netif_set_ip_info(ap,&lan));
    // Only the hook writes option 6. Two-minute leases bound DNS staleness.
    uint32_t minutes=2;
    ESP_ERROR_CHECK(esp_netif_dhcps_option(ap,ESP_NETIF_OP_SET,ESP_NETIF_IP_ADDRESS_LEASE_TIME,
                                          &minutes,sizeof(minutes)));
    ESP_ERROR_CHECK(esp_netif_dhcps_start(ap));
    wifi_init_config_t init=WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&init));
    ESP_ERROR_CHECK(esp_wifi_set_storage(WIFI_STORAGE_RAM));
    ESP_ERROR_CHECK(esp_event_handler_register(WIFI_EVENT,ESP_EVENT_ANY_ID,event,NULL));
    ESP_ERROR_CHECK(esp_event_handler_register(IP_EVENT,ESP_EVENT_ANY_ID,event,NULL));
    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_APSTA));
    ESP_ERROR_CHECK(apply_ap(&state->hotspot));
    ESP_ERROR_CHECK(esp_wifi_start());
    esp_err_t band=esp_wifi_set_band_mode(state->hotspot.dual ? WIFI_BAND_MODE_AUTO : WIFI_BAND_MODE_2G_ONLY);
    if (band!=ESP_OK) {
        note("band fallback",band);
        ESP_ERROR_CHECK(esp_wifi_set_band_mode(WIFI_BAND_MODE_2G_ONLY));
        state->hotspot.dual=0;
    }
    ESP_ERROR_CHECK(esp_wifi_set_ps(WIFI_PS_NONE));
}

static void refresh_dns(void)
{
    esp_netif_dns_info_t dns={0};
    uint32_t addr=0;
    if (esp_netif_get_dns_info(sta,ESP_NETIF_DNS_MAIN,&dns)==ESP_OK)
        addr=dns.ip.u_addr.ip4.addr;
    uint32_t host=ntohl(addr);
    if ((host & LAN_MASK)==lan || (host>>24)==127 || host>=0xe0000000u) addr=0;
    if (atomic_exchange(&resolver,addr)==addr) return;
    if (addr) {
        snprintf(state->dns,sizeof(state->dns),IPSTR,IP2STR(&dns.ip.u_addr.ip4));
        note("DNS updated, renew leases",0);
    } else {
        state->dns[0]=0;
        note("DNS unavailable",0);
    }
}

static void finish_scan(bool done)
{
    state->count=0;
    uint16_t count=SCANS;
    wifi_ap_record_t *r=calloc(count,sizeof(*r));
    if (done && r && esp_wifi_scan_get_ap_records(&count,r)==ESP_OK) {
        for (int i=0;i<count;i++) {
            if (!valid_text((char *)r[i].ssid,1,sizeof(r[i].ssid))) continue;
            found_t *f=&state->results[state->count++];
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
    state->scanning=false;
    state->scan_seq++;
}

static void sample(void)
{
    static int64_t last;
    static uint32_t idle;
    int64_t us=esp_timer_get_time();
    if (us-last<1000000) return;
    uint32_t cur=ulTaskGetIdleRunTimeCounter();
    int pct=(uint64_t)(cur-idle)*100/(us-last);
    state->cpu=pct>=100 ? 0 : 100-pct;
    idle=cur;
    state->ap_kbps=(uint64_t)atomic_exchange(&ap_bytes,0)*8000/(us-last);
    state->sta_kbps=(uint64_t)atomic_exchange(&sta_bytes,0)*8000/(us-last);
    last=us;
    wifi_sta_list_t clients;
    state->clients=esp_wifi_ap_get_sta_list(&clients)==ESP_OK ? clients.num : -1;
    wifi_ap_record_t rec;
    state->rssi=esp_wifi_sta_get_ap_info(&rec)==ESP_OK ? rec.rssi : 0;
    uint8_t channel=0;
    wifi_second_chan_t secondary;
    esp_wifi_get_channel(&channel,&secondary);
    state->channel=channel;
    esp_netif_dhcp_status_t dhcp;
    if (esp_netif_is_netif_up(ap) && esp_netif_dhcps_get_status(ap,&dhcp)==ESP_OK &&
        dhcp!=ESP_NETIF_DHCP_STARTED) {
        esp_err_t e=esp_netif_dhcps_start(ap);
        if (e!=ESP_OK) note("DHCP restart failed",e);
    }
    if (state->online) refresh_dns();
}

static bool clear_pending;
static esp_netif_ip_info_t active_ip;

static void invalidate(void)
{
    forwarding=false;
    resolver=0;
    net_generation++;
    if (state->napt) clear_pending=true;
    state->napt=false;
    state->dns[0]=0;
}

static void reconcile_napt(void)
{
    if (!esp_netif_is_netif_up(ap)) {
        if (state->napt) invalidate();
        return;
    }
    // Re-arming after an AP restart can allocate too. Check *both*
    // enable paths, including the path used to clear an old mapping table.
    if ((clear_pending || (state->online && !state->napt)) &&
        heap_caps_get_largest_free_block(MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT)<32768) return;
    if (clear_pending) {
        // A re-added lwIP netif may have lost its flag even though the global
        // table is still allocated. Re-arm before disabling in that case.
        if (esp_netif_napt_enable(ap)!=ESP_OK || esp_netif_napt_disable(ap)!=ESP_OK) return;
        clear_pending=false;
    }
    if (!state->online || state->napt) return;
    // Another thread can allocate between cleanup and the new enable.
    if (heap_caps_get_largest_free_block(MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT)<32768) return;
    if (esp_netif_napt_enable(ap)!=ESP_OK) return;
    state->napt=true;
    refresh_dns();
    forwarding=true;
}

static void offline(void)
{
    invalidate();
    state->online=false;
    state->ip[0]=0;
    active_ip=(esp_netif_ip_info_t){0};
    reconcile_napt();
}

static esp_err_t apply_lan(uint32_t subnet)
{
    esp_netif_ip_info_t next={.ip.addr=htonl(subnet+1),.gw.addr=htonl(subnet+1),
                              .netmask.addr=htonl(LAN_MASK)};
    esp_err_t e=esp_netif_dhcps_stop(ap);
    if (e!=ESP_OK && e!=ESP_ERR_ESP_NETIF_DHCP_ALREADY_STOPPED) return e;
    e=esp_netif_set_ip_info(ap,&next);
    if (e==ESP_OK) lan=subnet;
    esp_err_t start=esp_netif_dhcps_start(ap);
    return e==ESP_OK ? start : e;
}

static bool avoid_conflict(const esp_netif_ip_info_t *info)
{
    uint32_t old=lan;
    uint32_t next=choose_lan(old,ntohl(info->ip.addr),ntohl(info->netmask.addr));
    if (!next) return false;
    if (next==old) return true;
    offline();
    esp_err_t e=apply_lan(next);
    if (e!=ESP_OK) {
        note("LAN switch failed",e);
        if (lan!=old) apply_lan(old);
        return false;
    }
    printf("LAN conflict: http://%s/admin\n",lan_address());
    note("LAN changed, renew IP",next==LAN_PRIMARY?1:2);
    // Renumbering invalidates addresses. A DNS-only change never does this.
    esp_wifi_deauth_sta(0);
    return true;
}

static void failed(int64_t now,int reason)
{
    offline();
    bool rollback=link_failed(&link_state,now);
    attempt=link_state.generation;
    esp_wifi_disconnect();
    note("STA failed",reason);
    if (rollback) {
        state->uplink=last_good;
        state->saved=true;
        note("restored saved STA",0);
    }
}

static bool matching_ap(wifi_ap_record_t *rec)
{
    return esp_wifi_sta_get_ap_info(rec)==ESP_OK &&
        !strncmp((char *)rec->ssid,state->uplink.ssid,32);
}

static bool live_ip(esp_netif_ip_info_t *info)
{
    if (!esp_netif_is_netif_up(sta) || esp_netif_get_ip_info(sta,info)!=ESP_OK) return false;
    return usable_lease(ntohl(info->ip.addr),ntohl(info->netmask.addr),ntohl(info->gw.addr));
}

static bool route_changed(const esp_netif_ip_info_t *info)
{
    return active_ip.ip.addr!=info->ip.addr || active_ip.gw.addr!=info->gw.addr ||
           active_ip.netmask.addr!=info->netmask.addr;
}

static void consume(const notice_msg_t *n,int64_t now)
{
    if (n->generation!=link_state.generation || link_state.phase==WAITING) return;
    wifi_ap_record_t rec;
    esp_netif_ip_info_t info;
    if (n->kind==ASSOCIATION) {
        if (link_state.phase==JOINING && matching_ap(&rec) && !memcmp(n->bssid,rec.bssid,6)) {
            memcpy(joined_bssid,n->bssid,6);
            link_connected(&link_state,n->generation);
        }
        return;
    }
    if (n->kind==LEFT) {
        // A previous connection's event can enter the SDK loop after we
        // advanced attempt. Ignore an identifiable mismatch at dispatch.
        if (n->ssid[0] && strcmp(n->ssid,state->uplink.ssid)) return;
        static const uint8_t unknown[6]={0};
        if (link_state.phase!=JOINING && memcmp(n->bssid,unknown,6) &&
            memcmp(n->bssid,joined_bssid,6)) return;
        if (matching_ap(&rec)) return; // delayed disconnect, driver still associated
        failed(now,n->reason);
        return;
    }
    if (n->kind==LOST) {
        // The SDK's IP-lost timer can outlive the old connection.
        if (link_state.phase==ONLINE && !live_ip(&info)) failed(now,-1);
        return;
    }
    if (!matching_ap(&rec) || memcmp(rec.bssid,joined_bssid,6) || !live_ip(&info) ||
        !link_address(&link_state,n->generation,n->ip,info.ip.addr)) return;
    if (state->online && route_changed(&info)) offline();
    if (!avoid_conflict(&info)) {
        if (!state->saved && *last_good.ssid) {
            link_state.trial=1;
            link_state.failures=1;
        }
        failed(now,-3);
        return;
    }
    active_ip=info;
    state->online=true;
    snprintf(state->ip,sizeof(state->ip),IPSTR,IP2STR(&info.ip));
    if (!state->saved) {
        state->saved=persist("sta",&state->uplink,sizeof(profile_t));
        if (state->saved) last_good=state->uplink;
        else note("STA save failed",-1);
    }
    refresh_dns();
    note("STA got IP",0);
}

static void change_sta(const profile_t *p,int64_t now)
{
    if (!*p->ssid) {
        if (!persist("sta",p,sizeof(*p))) {
            note("STA forget failed",-1);
            return;
        }
        last_good=*p;
    }
    offline();
    link_reset(&link_state,now,*last_good.ssid && memcmp(p,&last_good,sizeof(*p)));
    attempt=link_state.generation;
    esp_wifi_disconnect();
    state->uplink=*p;
    state->saved=!memcmp(p,&last_good,sizeof(*p));
}

static void manage(void)
{
    int64_t scan_end=0,health=0;
    unsigned epoch=0,missed=0;
    for (;;) {
        int64_t now=now_ms();
        if (reboot && uxQueueMessagesWaiting(commands)==0) {
            vTaskDelay(pdMS_TO_TICKS(800));
            xSemaphoreTake(storage_lock,portMAX_DELAY);
            esp_restart();
        }
        unsigned current=ap_epoch;
        if (epoch!=current) {
            epoch=current;
            invalidate();
        }
        if (atomic_exchange(&overflow,false)) {
            note("event overflow",-1);
            if (link_state.phase!=WAITING) failed(now,-4);
        }
        notice_msg_t n;
        for (int i=0;i<16 && xQueueReceive(events,&n,0)==pdTRUE;i++) consume(&n,now);
        if (expired(&link_state,now)) failed(now,-2);
        if (now>=health) {
            health=now+1000;
            esp_netif_ip_info_t info;
            wifi_ap_record_t rec;
            if (state->online && (!matching_ap(&rec) || !live_ip(&info) ||
                route_changed(&info) || memcmp(rec.bssid,joined_bssid,6))) {
                if (++missed>=2) failed(now,-5);
            } else missed=0;
        }
        if (state->scanning) {
            bool done=atomic_exchange(&scan_done,0);
            if (done || now>=scan_end) finish_scan(done);
        }
        command_t cmd;
        if (!state->scanning && xQueueReceive(commands,&cmd,0)==pdTRUE) {
            profile_t *p=&cmd.profile;
            if (cmd.action==HOTSPOT && !*p->password)
                strcpy(p->password,state->hotspot.password);
            if (cmd.action==SCAN) {
                scan_done=0;
                esp_err_t e=esp_wifi_scan_start(NULL,false);
                if (e==ESP_OK) {
                    state->scanning=true;
                    scan_end=now+15000;
                } else {
                    state->count=0;
                    state->scan_seq++;
                    note("scan busy",e);
                }
            } else if (cmd.action==JOIN) {
                change_sta(p,now);
            } else if (cmd.action==HOTSPOT && memcmp(p,&state->hotspot,sizeof(*p))) {
                vTaskDelay(pdMS_TO_TICKS(500));
                bool band_change=state->hotspot.dual!=p->dual;
                esp_err_t e=apply_ap(p);
                if (e==ESP_OK && persist("ap",p,sizeof(*p))) {
                    state->hotspot=*p;
                    if (band_change) reboot=true;
                    else esp_wifi_deauth_sta(0);
                } else {
                    apply_ap(&state->hotspot);
                    note("AP update failed",e);
                }
            }
        }
        if (*state->uplink.ssid && !state->scanning && !reboot &&
            link_state.phase==WAITING && now>=link_state.next) {
            wifi_ap_record_t rec;
            if (esp_wifi_sta_get_ap_info(&rec)==ESP_OK) {
                esp_wifi_disconnect();
                link_state.next=now+800;
            } else if (link_begin(&link_state,now)) {
                attempt=link_state.generation;
                esp_err_t e=join(&state->uplink);
                if (e!=ESP_OK) failed(now,-(int)e);
            }
        }
        reconcile_napt();
        sample();
        xSemaphoreTake(lock,portMAX_DELAY);
        *published=*state;
        xSemaphoreGive(lock);
        vTaskDelay(pdMS_TO_TICKS(200));
    }
}

void network_info(cJSON *out)
{
    xSemaphoreTake(lock,portMAX_DELAY);
    *snap=*published;
    xSemaphoreGive(lock);
#define NUM(k,v) cJSON_AddNumberToObject(out,k,v)
#define STR(k,v) cJSON_AddStringToObject(out,k,v)
    STR("ap",snap->hotspot.ssid); STR("ssid",snap->uplink.ssid);
    NUM("limit",snap->hotspot.limit); NUM("dual",snap->hotspot.dual);
    STR("lan",lan_address()); NUM("storageError",store_error);
    STR("ip",snap->ip); STR("dns",snap->dns);
    NUM("uptime",now_ms()/1000); NUM("clients",snap->clients);
    NUM("channel",snap->channel); NUM("rssi",snap->rssi);
    NUM("napt",snap->napt); NUM("online",snap->online); NUM("saved",snap->saved);
    NUM("apKbps",snap->ap_kbps); NUM("staKbps",snap->sta_kbps);
    NUM("cpu",snap->cpu); NUM("drop",atomic_load(&dropped));
    uint32_t caps=MALLOC_CAP_INTERNAL|MALLOC_CAP_8BIT;
    NUM("heap",heap_caps_get_free_size(caps));
    NUM("min",heap_caps_get_minimum_free_size(caps));
    NUM("largest",heap_caps_get_largest_free_block(caps));
    NUM("psram",heap_caps_get_free_size(MALLOC_CAP_SPIRAM));
    NUM("psramTotal",heap_caps_get_total_size(MALLOC_CAP_SPIRAM));
    NUM("scanning",snap->scanning); NUM("seq",snap->scan_seq);
    cJSON *logs=cJSON_AddArrayToObject(out,"logs");
    for (unsigned i=0;logs && i<LOGS && i<snap->cursor;i++)
        cJSON_AddItemToArray(logs,cJSON_CreateString(snap->logs[(snap->cursor-1-i)%LOGS]));
    cJSON *scan=cJSON_AddArrayToObject(out,"scan");
    for (int i=0;scan && i<snap->count;i++) {
        cJSON *item=cJSON_CreateArray();
        if (!item || !cJSON_AddItemToArray(scan,item)) {cJSON_Delete(item); break;}
        cJSON_AddItemToArray(item,cJSON_CreateString(snap->results[i].ssid));
        cJSON_AddItemToArray(item,cJSON_CreateNumber(snap->results[i].rssi));
        cJSON_AddItemToArray(item,cJSON_CreateNumber(snap->results[i].channel));
    }
}

bool json_failed;
static void *json_alloc(size_t n)
{
    void *p=heap_caps_malloc(n,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);
    if (!p) json_failed=true;
    return p;
}

void app_main(void)
{
    lock=xSemaphoreCreateMutex();
    storage_lock=xSemaphoreCreateMutex();
    events=xQueueCreate(16,sizeof(notice_msg_t));
    commands=xQueueCreate(3,sizeof(command_t));
    ESP_ERROR_CHECK(lock && storage_lock && events && commands ? ESP_OK : ESP_ERR_NO_MEM);
    // Keep cold control data out of internal SRAM without moving lwIP or
    // Wi-Fi library BSS into external memory.
    state=heap_caps_calloc(3,sizeof(*state),MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);
    ESP_ERROR_CHECK(state ? ESP_OK : ESP_ERR_NO_MEM);
    published=state+1;
    snap=state+2;
    initialize_storage();
    note("reset reason",esp_reset_reason());
    start_radio();
    if (!dns_start()) note("DNS service unavailable",0);
    *published=*state;
    cJSON_Hooks hooks={.malloc_fn=json_alloc,.free_fn=free};
    cJSON_InitHooks(&hooks);
    web_start();
    manage();
}
