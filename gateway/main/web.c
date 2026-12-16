#include "gateway.h"
#include "esp_http_server.h"
#include "esp_timer.h"
#include "lwip/sockets.h"
#include <string.h>
#include <stdio.h>

extern const char admin_html[] asm("_binary_admin_html_start");
static const char *field(const cJSON *o,const char *name)
{
    return cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(o,name));
}

static int number(const cJSON *o,const char *name,int max)
{
    const cJSON *v=cJSON_GetObjectItemCaseSensitive(o,name);
    if (!cJSON_IsNumber(v) || v->valueint<0 || v->valueint>max ||
        v->valuedouble!=v->valueint) return -1;
    return v->valueint;
}

static bool copy_field(cJSON *o,const char *key,char *dst,size_t size)
{
    const char *s=field(o,key);
    if (!valid_text(s,0,size)) return false;
    strcpy(dst,s);
    return true;
}
#define COPY(o,x,k) copy_field(o,#k,(x).k,sizeof((x).k))

static esp_err_t refuse(httpd_req_t *r,const char *status)
{
    httpd_resp_set_status(r,status);
    httpd_resp_set_hdr(r,"Connection","close");
    httpd_resp_sendstr(r,status);
    return ESP_FAIL; // also discard any remaining body
}

static esp_err_t lan_only(httpd_handle_t server,int fd)
{
    struct sockaddr_in local,peer;
    socklen_t n=sizeof(local);
    if (getsockname(fd,(struct sockaddr *)&local,&n) ||
        local.sin_addr.s_addr!=inet_addr(LAN_ADDR)) return ESP_FAIL;
    n=sizeof(peer);
    if (getpeername(fd,(struct sockaddr *)&peer,&n)) return ESP_FAIL;
    uint32_t a=ntohl(peer.sin_addr.s_addr);
    return a>0xc0a84d01 && a<0xc0a84dff ? ESP_OK : ESP_FAIL;
}

static bool authorized(httpd_req_t *r)
{
    char key[33];
    if (httpd_req_get_hdr_value_len(r,"X-Admin-Key")!=32 ||
        httpd_req_get_hdr_value_str(r,"X-Admin-Key",key,sizeof(key))!=ESP_OK) return false;
    volatile unsigned diff=0;
    for (int i=0;i<32;i++) diff|=key[i]^admin_key[i];
    return !diff;
}

static char *escape(char *dst,const char *s)
{
    while (*s) {
        const char *entity=NULL;
        switch (*s) {
            case '&':entity="&amp;";break;
            case '"':entity="&quot;";break;
            case '<':entity="&lt;";break;
            case '>':entity="&gt;";break;
        }
        if (entity) { strcpy(dst,entity); dst+=strlen(entity); }
        else *dst++=*s;
        s++;
    }
    *dst=0;
    return dst;
}

static esp_err_t navigation(httpd_req_t *r)
{
    static const char intro[]=
        "<!doctype html><html lang=zh-CN><meta charset=utf-8>"
        "<meta name=viewport content='width=device-width,initial-scale=1'>"
        "<title>Blackmi · 网站导航</title><style>"
        "body{margin:5vh auto;padding:0 5vw;max-width:920px;background:#f3f5f9;color:#182235;"
        "font:16px -apple-system,BlinkMacSystemFont,sans-serif}small{color:#1264ca;font-weight:bold}"
        "h1{font-size:25px;margin:10px 0 20px}main{display:grid;grid-gap:12px;"
        "grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}"
        "a{background:white;border-radius:16px;padding:19px;text-decoration:none;color:inherit;"
        "overflow-wrap:anywhere;box-shadow:0 3px 9px #17243508}a:active{background:#dceaff}"
        "b{float:right;color:#176edb}span{display:block;font-size:13px;margin-top:7px;color:#636d81}"
        "</style><small>BLACKMI &nbsp; / &nbsp; GATEWAY</small><h1>网站导航</h1><main>";
    httpd_resp_set_type(r,"text/html; charset=utf-8");
    if (httpd_resp_sendstr_chunk(r,intro)!=ESP_OK) return ESP_FAIL;
    int count=0;
    // Only this HTTP task reads or edits the site table after startup.
    for (int i=0;i<SITE_COUNT;i++) {
        site_t *s=&sites[i];
        if (!s->enabled) continue;
        char host[HOST_SIZE];
        int port;
        if (!target_host(s->url,host,&port)) continue;
        static char card[6*(sizeof(s->name)+sizeof(s->url))+HOST_SIZE+128];
        strcpy(card,"<a href=\"");
        char *d=escape(card+strlen(card),s->url);
        d+=sprintf(d,"\"><b>↗</b>");
        d=escape(d,s->name);
        sprintf(d,"<span>%s</span></a>",host);
        if (httpd_resp_sendstr_chunk(r,card)!=ESP_OK) return ESP_FAIL;
        count++;
    }
    if (!count && httpd_resp_sendstr_chunk(r,"暂时没有已启用的网站。")!=ESP_OK) return ESP_FAIL;
    if (httpd_resp_sendstr_chunk(r,"</main></html>")!=ESP_OK) return ESP_FAIL;
    return httpd_resp_send_chunk(r,NULL,0);
}

static esp_err_t status_json(httpd_req_t *r,bool list)
{
    cJSON *out=cJSON_CreateObject();
    if (!out) return refuse(r,"503 Busy");
    if (list) {
        cJSON *a=cJSON_AddArrayToObject(out,"sites");
        for (int i=0;i<SITE_COUNT;i++) {
            site_t *s=&sites[i];
            if (!*s->name) continue;
            cJSON *item=cJSON_CreateObject();
            cJSON_AddItemToArray(a,item);
            cJSON_AddNumberToObject(item,"id",i);
            cJSON_AddNumberToObject(item,"enabled",s->enabled);
            cJSON_AddStringToObject(item,"name",s->name);
            cJSON_AddStringToObject(item,"url",s->url);
            cJSON_AddStringToObject(item,"host",s->host);
            cJSON_AddStringToObject(item,"path",s->path);
        }
    } else {
        network_info(out);
        cJSON_AddNumberToObject(out,"probe",probe_result());
    }
    char *data=cJSON_PrintUnformatted(out);
    cJSON_Delete(out);
    if (!data) return refuse(r,"503 Busy");
    httpd_resp_set_type(r,"application/json");
    esp_err_t e=httpd_resp_sendstr(r,data);
    free(data);
    return e;
}

// Reject nesting before cJSON's recursive descent. The API only takes flat objects.
static cJSON *read_object(httpd_req_t *r)
{
    static char buf[1537];
    if (!r->content_len || r->content_len>=sizeof(buf)) return NULL;
    size_t n=0;
    int64_t end=esp_timer_get_time()+3000000;
    while (n<r->content_len) {
        int nr=httpd_req_recv(r,buf+n,r->content_len-n);
        if (nr<=0 || esp_timer_get_time()>end) return NULL;
        n+=nr;
    }
    buf[n]=0;
    if (buf[0]!='{' || memchr(buf,0,n) || strstr(buf,"\\u0000")) return NULL;
    bool quoted=false;
    for (size_t i=1;i<n;i++) {
        if (quoted && buf[i]=='\\') { i++; continue; }
        if (buf[i]=='"') quoted=!quoted;
        if (!quoted && (buf[i]=='{' || buf[i]=='[')) return NULL;
    }
    return cJSON_ParseWithLengthOpts(buf,n+1,NULL,true);
}

static int edit_site(cJSON *o,bool remove)
{
    int id=number(o,"id",SITE_COUNT);
    if (id<0) return 400;
    if (id==SITE_COUNT && !remove) {
        for (id=0;id<SITE_COUNT && *sites[id].name;id++) {}
        if (id==SITE_COUNT) return 409;
    } else if (id>=SITE_COUNT || !*sites[id].name) return 400;
    site_t next={0};
    if (!remove) {
        next.enabled=number(o,"enabled",1);
        if (!COPY(o,next,name) || !COPY(o,next,url) || !COPY(o,next,host) ||
            !COPY(o,next,path) || (*next.host && number(o,"authorized",1)!=1) ||
            !valid_site(&next,sites,id)) return 400;
    }
    site_t old=sites[id];
    if (!memcmp(&old,&next,sizeof(next))) return 200;
    sites[id]=next;
    if (persist("sites",sites,sizeof(site_t)*SITE_COUNT)) return 200;
    sites[id]=old;
    return 500;
}

static int command(const char *uri,cJSON *o)
{
    if (!strcmp(uri,"/api/reboot")) {
        if (number(o,"confirm",1)!=1) return 400;
        request_restart();
        return 200;
    }
    if (!strcmp(uri,"/api/scan")) return request_scan() ? 200 : 409;
    if (!strcmp(uri,"/api/site")) return edit_site(o,false);
    if (!strcmp(uri,"/api/delete")) return edit_site(o,true);
    if (!strcmp(uri,"/api/check")) {
        int id=number(o,"id",SITE_COUNT-1);
        if (id<0 || !*sites[id].name) return 400;
        return probe_start(sites[id].url) ? 200 : 409;
    }
    bool ap=!strcmp(uri,"/api/ap");
    if (ap || !strcmp(uri,"/api/sta")) {
        profile_t p={0};
        if (!COPY(o,p,ssid) || !COPY(o,p,password)) return 400;
        if (ap) {
            p.limit=number(o,"limit",ESP_WIFI_MAX_CONN_NUM);
            p.dual=number(o,"dual",1);
        } else if (!*p.ssid && *p.password) return 400;
        return set_profile(&p,ap) ? 200 : 400;
    }
    return 404;
}

static esp_err_t handle(httpd_req_t *r)
{
    char host[HOST_SIZE+3];
    httpd_resp_set_hdr(r,"Cache-Control","no-store");
    httpd_resp_set_hdr(r,"Referrer-Policy","no-referrer");
    httpd_resp_set_hdr(r,"X-Content-Type-Options","nosniff");
    httpd_resp_set_hdr(r,"Content-Security-Policy","default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    if (httpd_req_get_hdr_value_str(r,"Host",host,sizeof(host))!=ESP_OK)
        return refuse(r,"400 Bad Host");
    char *port=strchr(host,':');
    if (port && !strcmp(port,":80")) *port=0;
    if (strcmp(host,LAN_ADDR)) {
        const char *url=r->method==HTTP_GET ? redirect_for(sites,host,r->uri) : NULL;
        if (!url) return refuse(r,"404 Not Found");
        httpd_resp_set_status(r,"302 Found");
        httpd_resp_set_hdr(r,"Location",url);
        return httpd_resp_sendstr(r,"Redirect");
    }
    if (r->method==HTTP_GET && !strcmp(r->uri,"/")) return navigation(r);
    if (r->method==HTTP_GET && !strcmp(r->uri,"/admin")) {
        httpd_resp_set_type(r,"text/html; charset=utf-8");
        return httpd_resp_sendstr(r,admin_html);
    }
    if (strncmp(r->uri,"/api/",5)) return refuse(r,"404 Not Found");
    if (!authorized(r)) return refuse(r,"401 Unauthorized");
    if (r->method==HTTP_GET) {
        if (!strcmp(r->uri,"/api/status")) return status_json(r,false);
        if (!strcmp(r->uri,"/api/sites")) return status_json(r,true);
        return refuse(r,"404 Not Found");
    }
    cJSON *obj=read_object(r);
    if (!obj) return refuse(r,"400 Bad Request");
    int code=command(r->uri,obj);
    cJSON_Delete(obj);
    if (code!=200) return refuse(r,code==409?"409 Busy":code==500?"500 Storage Error":
                                  code==404?"404 Not Found":"400 Bad Request");
    httpd_resp_set_type(r,"application/json");
    return httpd_resp_sendstr(r,"{\"ok\":true}");
}

void web_start(void)
{
    httpd_config_t cfg=HTTPD_DEFAULT_CONFIG();
    cfg.stack_size=9216;
    cfg.max_open_sockets=7;
    cfg.lru_purge_enable=true;
    cfg.recv_wait_timeout=3;
    cfg.send_wait_timeout=3;
    cfg.open_fn=lan_only;
    cfg.uri_match_fn=httpd_uri_match_wildcard;
    httpd_handle_t server=NULL;
    ESP_ERROR_CHECK(httpd_start(&server,&cfg));
    httpd_uri_t route={.uri="/*",.handler=handle,.method=HTTP_GET};
    ESP_ERROR_CHECK(httpd_register_uri_handler(server,&route));
    route.method=HTTP_POST;
    ESP_ERROR_CHECK(httpd_register_uri_handler(server,&route));
}
