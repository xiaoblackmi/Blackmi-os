#pragma once
#include <string.h>
#include <stdlib.h>
typedef void *httpd_handle_t;
typedef struct {
    int method;
    const char *uri,*host,*key,*body;
    size_t content_len;
    char reply[65536];
    cJSON *response;
} httpd_req_t;
typedef struct {
    int stack_size,max_open_sockets,lru_purge_enable,recv_wait_timeout,send_wait_timeout;
    int (*open_fn)(httpd_handle_t,int);
    void (*close_fn)(httpd_handle_t,int);
    int uri_match_fn;
} httpd_config_t;
typedef struct { const char *uri; int (*handler)(httpd_req_t *);int method; } httpd_uri_t;
#define HTTPD_DEFAULT_CONFIG() {0}
enum { HTTP_GET,HTTP_POST,httpd_uri_match_wildcard };
static int httpd_start(httpd_handle_t *s,httpd_config_t *c){return 0;}
static int httpd_register_uri_handler(httpd_handle_t s,httpd_uri_t *r){return 0;}
static int httpd_req_recv(httpd_req_t *r,char *p,size_t n){
    if(n>7)n=7;
    memcpy(p,r->body,n);
    r->body+=n;
    return n;
}
static void httpd_resp_set_status(httpd_req_t *r,const char *v){cJSON_AddNumberToObject(r->response,"status",atoi(v));}
static void httpd_resp_set_hdr(httpd_req_t *r,const char *k,const char *v){cJSON_AddStringToObject(r->response,k,v);}
static void httpd_resp_set_type(httpd_req_t *r,const char *v){httpd_resp_set_hdr(r,"Content-Type",v);}
static int httpd_resp_sendstr(httpd_req_t *r,const char *v){
    assert(strlen(r->reply)+strlen(v)<sizeof(r->reply));strcat(r->reply,v);return 0;
}
#define httpd_resp_sendstr_chunk httpd_resp_sendstr
static int httpd_resp_send_chunk(httpd_req_t *r,const char *p,int size){return 0;}
static size_t httpd_req_get_hdr_value_len(httpd_req_t *r,const char *k){return strlen(r->key);}
static int httpd_req_get_hdr_value_str(httpd_req_t *r,const char *k,char *s,size_t n){
    const char *v=!strcmp(k,"Host")?r->host:r->key;
    if(strlen(v)>=n)return -1;
    strcpy(s,v);return 0;
}
#define CONFIG_LWIP_MAX_SOCKETS 16
#define HTTPD_SOCK_ERR_FAIL (-1)
static int httpd_req_to_sockfd(httpd_req_t *r){return 1;}
static int httpd_sess_set_recv_override(httpd_handle_t h,int fd,int (*fn)(httpd_handle_t,int,char*,size_t,int)){return 0;}
static int httpd_sess_set_send_override(httpd_handle_t h,int fd,int (*fn)(httpd_handle_t,int,const char*,size_t,int)){return 0;}
