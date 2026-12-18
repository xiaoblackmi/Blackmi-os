#include "../main/web.c"

char admin_key[33]="0123456789abcdef0123456789abcdef";
static site_t table[SITE_COUNT];
site_t *sites=table;
static entry_t active_entry;
entry_t *entry=&active_entry;
atomic_bool entry_active;
static bool fail;
static int scans;
bool json_failed;
static unsigned id;
unsigned probe_id(void){return id;}
void claim_admin(void){}
static const char *local_ip=LAN_ADDR;
const char *lan_address(void){return local_ip;}
bool rotate_key(const char *next){if (fail) return false;memcpy(admin_key,next,33);return true;}
bool persist(const char *key,const void *data,size_t len){return !fail;}
bool request_scan(void){scans++;return true;}
bool set_profile(profile_t *p,bool ap){return p->ssid[0] && (!ap || p->limit<=15);}
void request_restart(void){}
int probe_result(void){return getenv("NO_UPLINK") ? -6 : -2;}
bool probe_start(const char *url){id++;return true;}
void network_info(cJSON *out){
    cJSON *snap=cJSON_Parse("{\"online\":1,\"ap\":\"Blackmi Gateway\",\"limit\":10,\"ssid\":\"Test\",\"ip\":\"192.0.2.1\",\"channel\":6,\"dns\":\"192.0.2.2\",\"dual\":0,\"logs\":[\"mock\"],\"clients\":3,\"heap\":23572,\"min\":22560,\"largest\":12000,\"psram\":8213555,\"psramTotal\":8388608,\"cpu\":5,\"uptime\":45222,\"rssi\":-55,\"napt\":1,\"apKbps\":222,\"staKbps\":556,\"drop\":0,\"saved\":1}");
    if (getenv("NO_UPLINK")) {
        cJSON_ReplaceItemInObject(snap,"online",cJSON_CreateNumber(0));
        cJSON_ReplaceItemInObject(snap,"napt",cJSON_CreateNumber(0));
        cJSON_ReplaceItemInObject(snap,"ip",cJSON_CreateString(""));
        cJSON_ReplaceItemInObject(snap,"dns",cJSON_CreateString(""));
    }
    while(snap->child){
        cJSON *v=cJSON_DetachItemFromArray(snap,0);
        char name[40];strcpy(name,v->string);cJSON_AddItemToObject(out,name,v);
    }
    cJSON_Delete(snap);
    cJSON_AddNumberToObject(out,"seq",scans);
    cJSON_AddItemToObject(out,"scan",cJSON_Parse(scans?"[[\"Lab\",-50,6]]":"[]"));
}
#include "sessions.h"
int main(void)
{
    if (getenv("TEST_SESSIONS")) return test_sessions();
    initial_entry(entry);
    atomic_store(&entry_active,true);
    if (getenv("FRESH_BOARD")) initial_site(sites);
    io_t budget={0};
    assert(in_budget(&budget,false,100));
    assert(in_budget(&budget,false,2499999));
    assert(!in_budget(&budget,false,2500100));
    assert(in_budget(&budget,true,3000000));
    assert(!in_budget(&budget,true,5500001));
    failures_t a={0};
    for (int i=0;i<12;i++) bad_key(&a,10);
    assert(limited(&a,24) && !limited(&a,25));
    char line[65536];
    while(fgets(line,sizeof(line),stdin)){
        cJSON *in=cJSON_Parse(line);
        assert(in);
        fail=number(in,"fail",1)==1;
        httpd_req_t r={.uri=field(in,"uri"),.host=field(in,"host"),.key=field(in,"key"),
            .body=field(in,"body"),.response=cJSON_CreateObject()};
        if (r.body) {r.method=HTTP_POST;r.content_len=strlen(r.body);}
        handle(&r);
        cJSON_AddStringToObject(r.response,"body",r.reply);
        char *s=cJSON_PrintUnformatted(r.response);
        puts(s);fflush(stdout);free(s);
        cJSON_Delete(in);cJSON_Delete(r.response);
    }
}
