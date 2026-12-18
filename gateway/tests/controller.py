"""Run the actual gateway control routines using deterministic ESP-NETIF doubles."""
from pathlib import Path
from subprocess import run
source=Path('main/gateway.c').read_text()
def part(start,end):
    a=source.index(start)
    return source[a:source.index(end,a)]
code=r'''
#include <arpa/inet.h>
#include <assert.h>
#include <stdatomic.h>
#include <stdio.h>
#include <string.h>
#include "../../main/link.h"
#include "../../main/gateway.h"
#define SCANS 16
#define LOGS 10
#define IPSTR "%u.%u.%u.%u"
#define IP2STR(v) ((uint8_t*)(v))[0],((uint8_t*)(v))[1],((uint8_t*)(v))[2],((uint8_t*)(v))[3]
#define MALLOC_CAP_SPIRAM 1
#define MALLOC_CAP_8BIT 2
#define ESP_ERR_ESP_NETIF_DHCP_ALREADY_STOPPED 123
#define ESP_NETIF_DNS_MAIN 0
typedef struct {uint32_t addr;} ip_t;
typedef struct {ip_t ip,netmask,gw;} esp_netif_ip_info_t;
typedef struct {struct {struct {ip_t ip4;} u_addr;} ip;} esp_netif_dns_info_t;
typedef struct {uint8_t bssid[6]; char ssid[33];} wifi_ap_record_t;
static int ap=1,sta=2,enabled,cleared,writes,deauth,dhcp_stop,dhcp_start;
static bool associated,ap_up=true,write_ok=true;
static unsigned largest=65536;
static esp_netif_ip_info_t lease;
static profile_t last_good;
static link_t link_state;
static atomic_uint lan=LAN_PRIMARY,resolver,net_generation,attempt;
static atomic_bool forwarding;
static uint32_t dns;
static void note(const char *s,int code){}
static int esp_netif_is_netif_up(int n){return n==1?ap_up:associated;}
static int esp_netif_dhcps_stop(int n){dhcp_stop++;return ESP_OK;}
static int esp_netif_dhcps_start(int n){dhcp_start++;return ESP_OK;}
static int esp_netif_set_ip_info(int n,esp_netif_ip_info_t *info){return ESP_OK;}
static int esp_netif_get_ip_info(int n,esp_netif_ip_info_t *info){*info=lease;return ESP_OK;}
static int esp_netif_get_dns_info(int n,int i,esp_netif_dns_info_t *out){
    out->ip.u_addr.ip4.addr=dns;return ESP_OK;
}
static int esp_netif_napt_enable(int n){enabled++;return ESP_OK;}
static int esp_netif_napt_disable(int n){cleared++;return ESP_OK;}
static int heap_caps_get_largest_free_block(int caps){return largest;}
static int esp_wifi_disconnect(void){associated=false;return ESP_OK;}
static int esp_wifi_deauth_sta(int n){deauth++;return ESP_OK;}
const char *lan_address(void){return lan==LAN_PRIMARY?LAN_ADDR:"172.29.77.1";}
bool persist(const char *k,const void *p,size_t n){writes++;return write_ok;}
'''
code+=part('typedef struct {\n    char ssid[33];','static state_t *state;')
code+=r'''
static state_t data,*state=&data;
static int esp_wifi_sta_get_ap_info(wifi_ap_record_t *rec){
    memset(rec,0,sizeof(*rec));strcpy(rec->ssid,state->uplink.ssid);
    return associated?ESP_OK:ESP_FAIL;
}
'''
code+=part('typedef enum { SCAN, JOIN, HOTSPOT }','static atomic_uint ap_bytes')
code+=part('static bool valid_profile(', 'static void initialize_storage(')
code+=r'''
#define xSemaphoreTake(a,b) ((void)0)
#define xSemaphoreGive(a) ((void)0)
#define pdTRUE 1
#define xQueueSend(q,p,t) (queued=*(p),pdTRUE)
static state_t view,*published=&view;
static command_t queued;
static bool reboot;
'''
code+=part('bool set_profile(', 'bool request_scan(')
code+='static void dequeue_profile(void){command_t cmd=queued;\n'
code+=part('            profile_t *p=&cmd.profile;', '            if (cmd.action==SCAN)')
code+='queued=cmd;}\n'
code+=part('typedef enum { ASSOCIATION','static void event(')
code+=part('static void refresh_dns(', 'static void finish_scan(')
code+=part('static bool clear_pending;', 'static void manage(')
code+=r'''
static void begin(void){
    assert(link_begin(&link_state,link_state.next));
    attempt=link_state.generation;
}
static void notify(notice_t kind,uint32_t ip){
    notice_msg_t msg={.kind=kind,.generation=attempt,.ip=ip};
    consume(&msg,link_state.next+100);
}
static void acquire(const char *ip){
    begin();associated=true;notify(ASSOCIATION,0);
    lease.ip.addr=inet_addr(ip);lease.netmask.addr=htonl(LAN_MASK);
    lease.gw.addr=htonl((ntohl(lease.ip.addr)&LAN_MASK)+1);
    notify(LEASE,lease.ip.addr);reconcile_napt();
}
int main(void){
    view.hotspot=(profile_t){.ssid="local",.limit=10,.password="test-old"};
    state->hotspot=view.hotspot;
    profile_t edit={.ssid="local",.limit=16};
    assert(!set_profile(&edit,true));
    edit=(profile_t){.ssid="local",.limit=15};
    assert(set_profile(&edit,true) && !queued.profile.password[0]);
    strcpy(state->hotspot.password,"test-new");
    dequeue_profile();
    assert(!strcmp(queued.profile.password,"test-new") && queued.profile.limit==15);
    assert(valid_profile(&view.hotspot,true));
    edit.limit=0;assert(!set_profile(&edit,true));
    assert(valid_profile(&(profile_t){.ssid="open"},false));
    assert(!valid_profile(&(profile_t){.ssid="bad",.password="short"},false));
    profile_t good={.ssid="home"},bad={.ssid="invalid"},empty={0};
    dns=inet_addr("192.0.2.1");
    change_sta(&good,0);
    acquire("192.0.2.2");
    assert(state->online && forwarding && state->saved && writes==1);
    assert(enabled==1 && !cleared && !deauth && !dhcp_stop);
    notice_msg_t stale={.generation=attempt,.ip=lease.ip.addr,.kind=LEASE};
    notify(LOST,0);notify(LEFT,0);
    assert(forwarding && state->online); // stale lost-IP with valid live state
    dns=inet_addr("192.0.2.3");refresh_dns();
    assert(resolver==dns && !deauth && !dhcp_stop && !dhcp_start);
    lease.ip.addr=inet_addr("192.0.2.4");notify(LEASE,lease.ip.addr);
    assert(cleared==1 && !forwarding);
    reconcile_napt();assert(forwarding);
    change_sta(&bad,9000);
    assert(!forwarding && cleared==2);
    begin();consume(&stale,10000);assert(!state->online);
    notice_msg_t delayed={.kind=LEFT,.generation=attempt,.ssid="home"};
    consume(&delayed,10001);assert(link_state.phase==JOINING);
    associated=true;notify(ASSOCIATION,0);associated=false;
    delayed=(notice_msg_t){.kind=LEFT,.generation=attempt,.bssid={1,2,3,4,5,6}};
    consume(&delayed,10002);assert(link_state.phase==ADDRESSING);
    associated=true;lease.gw.addr=0;notify(LEASE,lease.ip.addr);
    assert(!state->online && !state->saved && writes==1);
    assert(expired(&link_state,link_state.deadline));
    failed(link_state.deadline,-2);
    begin();notify(LEFT,0);
    assert(!strcmp(state->uplink.ssid,"home") && writes==1);
    acquire("192.168.77.33");
    assert(lan==LAN_BACKUP && dhcp_stop==1 && dhcp_start==1 && deauth==1);
    assert(forwarding && !clear_pending);
    ap_up=false;reconcile_napt();
    assert(!forwarding && clear_pending);
    int before=enabled;
    ap_up=true;largest=1024;reconcile_napt();
    assert(!forwarding && clear_pending && enabled==before);
    largest=65536;reconcile_napt();assert(forwarding && !clear_pending);
    lease.gw.addr=inet_addr("192.168.77.2");assert(route_changed(&lease));
    notify(LEASE,lease.ip.addr);assert(!forwarding && !route_changed(&lease));
    reconcile_napt();assert(forwarding);
    for (int i=0;i<1000;i++) {
        before=cleared;
        notify(LEASE,lease.ip.addr);reconcile_napt();
        assert(cleared==before && forwarding);
        associated=false;notify(LEFT,0);
        assert(!forwarding && !resolver && !state->online && cleared==before+1);
        acquire("192.168.77.33");assert(forwarding && resolver==dns && writes==1);
    }
    write_ok=false;change_sta(&empty,50000);assert(forwarding);
    write_ok=true;change_sta(&empty,51000);
    assert(!forwarding && !last_good.ssid[0]);
    puts("Controller: AP limits and queued password, stale notices, invalid leases, 1000 reconnects, NAPT, rollback and memory pressure passed");
}
'''
src=Path('build/host/controller.c')
src.write_text(code)
import os
run(['cc','-Itests/mock','-I'+os.environ['IDF_PATH']+'/components/json/cJSON','-std=gnu11','-Wall','-Werror','-no-pie','-fsanitize=address,undefined',src,'main/policy.c','-o',src.with_suffix('')],check=True)
run([src.with_suffix('')],check=True)
