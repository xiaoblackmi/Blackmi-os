#include "../main/web.c"

char admin_key[33]="0123456789abcdef0123456789abcdef";
static site_t table[SITE_COUNT];
site_t *sites=table;
static bool fail;
static int scans;
bool persist(const char *key,const void *data,size_t len){return !fail;}
bool request_scan(void){scans++;return true;}
bool set_profile(profile_t *p,bool ap){return p->ssid[0] && (!ap || p->limit<=15);}
void request_restart(void){}
int probe_result(void){return -2;}
bool probe_start(const char *url){return true;}
void network_info(cJSON *out){
    cJSON *snap=cJSON_Parse("{\"online\":1,\"ap\":\"Blackmi Gateway\",\"limit\":10,\"ssid\":\"Test\",\"ip\":\"192.0.2.1\",\"channel\":6,\"dns\":\"192.0.2.2\",\"dual\":0,\"logs\":[\"mock\"],\"clients\":3,\"heap\":23572,\"min\":22560,\"largest\":12000,\"psram\":8213555,\"psramTotal\":8388608,\"cpu\":5,\"uptime\":45222,\"rssi\":-55,\"napt\":1,\"apKbps\":222,\"staKbps\":556,\"drop\":0,\"saved\":1}");
    while(snap->child){
        cJSON *v=cJSON_DetachItemFromArray(snap,0);
        char name[40];strcpy(name,v->string);cJSON_AddItemToObject(out,name,v);
    }
    cJSON_Delete(snap);
    cJSON_AddNumberToObject(out,"seq",scans);
    cJSON_AddItemToObject(out,"scan",cJSON_Parse(scans?"[[\"Lab\",-50,6]]":"[]"));
}
int main(void)
{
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
