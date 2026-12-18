#include "dns.h"
#include "policy.h"
#include <stddef.h>
#include <stdlib.h>
#include <string.h>
#include <errno.h>
#include <fcntl.h>

#ifdef ESP_PLATFORM
#include "lwip/sockets.h"
#include "esp_timer.h"
#include "esp_random.h"
#include "esp_heap_caps.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#else
#include <arpa/inet.h>
#include <sys/socket.h>
#include <sys/select.h>
#include <time.h>
#include <unistd.h>
#endif

#ifndef BMDNS_PORT
#define BMDNS_PORT 53
#endif
#ifndef BMDNS_FORWARD_PORT
#define BMDNS_FORWARD_PORT 53
#endif

#define DNS_MAX_MESSAGE 2048
#define DNS_MAX_PENDING 64
#define DNS_MAX_QUESTION 260
#define DNS_MAX_WIRE 512
#define DNS_TIMEOUT_MS 2500
#define DNS_RETRY_MS 800
#define DNS_TTL 30

typedef struct {
    uint16_t id;
    uint16_t flags;
    uint16_t qtype;
    uint16_t qclass;
    uint16_t qend;
    bool has_opt;
    char name[256];
} dns_question_t;

typedef struct {
    bool used;
    uint32_t client_addr;
    uint16_t client_port;
    uint32_t upstream;
    uint16_t client_id;
    uint16_t upstream_id;
    uint16_t qflags;
    uint16_t qtype;
    uint16_t qclass;
    uint16_t question_len;
    bool has_opt;
    uint8_t retries;
    char qname[256];
    uint8_t question[DNS_MAX_QUESTION];
    uint8_t wire[DNS_MAX_WIRE];
    uint16_t wire_len;
    int64_t expire;
    int64_t retry;
} dns_pending_t;

typedef struct {
    int down;
    int up;
    bool open;
    uint16_t serial;
    uint8_t *rx;
    uint8_t *tx;
    dns_pending_t *pending;
} dns_runtime_t;

static dns_runtime_t dns;

static uint16_t dns_u16(const uint8_t *p) { return (uint16_t)((p[0]<<8)|p[1]); }
static void dns_put16(uint8_t *p, uint16_t v) { p[0]=(uint8_t)(v>>8); p[1]=(uint8_t)v; }
static void dns_put32(uint8_t *p, uint32_t v)
{
    p[0]=(uint8_t)(v>>24); p[1]=(uint8_t)(v>>16); p[2]=(uint8_t)(v>>8); p[3]=(uint8_t)v;
}

static uint16_t dns_random16(void)
{
#ifdef ESP_PLATFORM
    return (uint16_t)esp_random();
#else
    struct timespec ts;
    uint64_t x;
    clock_gettime(CLOCK_MONOTONIC,&ts);
    x=(uint64_t)ts.tv_nsec^(uint64_t)ts.tv_sec*2654435761ULL^(uint64_t)(uintptr_t)&ts;
    x^=x>>33; x*=0xff51afd7ed558ccdULL; x^=x>>33; x*=0xc4ceb9fe1a85ec53ULL; x^=x>>33;
    return (uint16_t)x;
#endif
}

/* Decode one possibly compressed DNS name. Pointers must point backwards into the
 * message, which both follows RFC 1035 and makes compression loops impossible. */
static bool dns_name(const uint8_t *msg, size_t n, size_t start, size_t *next,
                     char *out, size_t cap)
{
    size_t pos=start, outn=0;
    unsigned hops=0;
    bool jumped=false;
    if (start>=n || !out || cap<2) return false;
    for (;;) {
        if (pos>=n) return false;
        uint8_t b=msg[pos];
        if ((b&0xc0)==0xc0) {
            if (pos+1>=n) return false;
            size_t pointer=((size_t)(b&0x3f)<<8)|msg[pos+1];
            if (pointer<12 || pointer>=pos || ++hops>16) return false;
            if (!jumped) { *next=pos+2; jumped=true; }
            pos=pointer;
            continue;
        }
        if (b&0xc0) return false;
        if (b==0) {
            if (!jumped) *next=pos+1;
            out[outn]=0;
            return true;
        }
        if (pos+1+b>n) return false;
        if (outn+(outn?1u:0u)+b>=cap) return false;
        if (outn) out[outn++]='.';
        for (unsigned i=0;i<b;i++) {
            uint8_t c=msg[pos+1+i];
            if (c>='A' && c<='Z') c=(uint8_t)(c-'A'+'a');
            out[outn++]=(char)c;
        }
        pos+=1u+b;
    }
}

static bool dns_parse_question(const uint8_t *msg, size_t n, bool response, dns_question_t *q)
{
    if (n<12) return false;
    q->id=dns_u16(msg);
    q->flags=dns_u16(msg+2);
    if (((q->flags&0x8000)!=0)!=response || ((q->flags>>11)&0x0f)!=0) return false;
    if (dns_u16(msg+4)!=1) return false;
    unsigned answers=dns_u16(msg+6), authority=dns_u16(msg+8);
    if (!response && (answers || authority)) return false;
    size_t p;
    if (!dns_name(msg,n,12,&p,q->name,sizeof(q->name)) || !q->name[0] || p+4>n) return false;
    q->qtype=dns_u16(msg+p);
    q->qclass=dns_u16(msg+p+2);
    q->qend=(uint16_t)(p+4);
    if ((size_t)q->qend-12>=DNS_MAX_QUESTION) return false;
    p+=4;
    q->has_opt=false;
    unsigned additional=dns_u16(msg+10);
    unsigned records=response ? answers+authority+additional : additional;
    for (unsigned i=0;i<records;i++) {
        char owner[256];
        if (!dns_name(msg,n,p,&p,owner,sizeof(owner)) || p+10>n) return false;
        uint16_t type=dns_u16(msg+p), rdlen=dns_u16(msg+p+8);
        if (!response && type==41) {
            if (q->has_opt || owner[0]) return false;
            q->has_opt=true;
        }
        p+=10;
        if ((size_t)rdlen>n-p) return false;
        p+=rdlen;
    }
    return p==n;
}

static void dns_send_to(int fd, const uint8_t *msg, size_t n, uint32_t addr, uint16_t port)
{
    struct sockaddr_in to;
    memset(&to,0,sizeof(to));
    to.sin_family=AF_INET;
    to.sin_port=port;
    to.sin_addr.s_addr=addr;
    (void)sendto(fd,msg,n,0,(struct sockaddr *)&to,sizeof(to));
}

/* Echo the exact question bytes. Local answers carry only an A record when asked;
 * every other intercepted IN/ANY type is a valid NODATA response, including HTTPS. */
static size_t dns_build(uint8_t *out, size_t cap, const uint8_t *question, size_t qlen,
                        uint16_t id, uint16_t qflags, bool opt, bool answer, bool aa,
                        int rcode, uint32_t lan_host)
{
    size_t need=12+qlen+(answer?16:0)+(opt?11:0);
    if (need>cap || qlen>DNS_MAX_QUESTION) return 0;
    memset(out,0,need);
    dns_put16(out,id);
    uint16_t flags=(uint16_t)(0x8000|0x0080|0x0400|0x0100|(unsigned)rcode);
    flags|=(uint16_t)(qflags&0x0010); /* preserve CD, clear AD */
    if (!aa) flags&=(uint16_t)~0x0400;
    dns_put16(out+2,flags);
    dns_put16(out+4,1);
    dns_put16(out+6,answer?1:0);
    dns_put16(out+10,opt?1:0);
    memcpy(out+12,question,qlen);
    size_t p=12+qlen;
    if (answer) {
        out[p++]=0xc0; out[p++]=0x0c;
        dns_put16(out+p,1); p+=2;
        dns_put16(out+p,1); p+=2;
        dns_put32(out+p,DNS_TTL); p+=4;
        dns_put16(out+p,4); p+=2;
        dns_put32(out+p,lan_host); p+=4;
    }
    if (opt) {
        out[p++]=0;
        dns_put16(out+p,41); p+=2;
        dns_put16(out+p,1232); p+=2;
        dns_put32(out+p,0); p+=4;
        dns_put16(out+p,0); p+=2;
    }
    return p;
}

static void dns_synthetic(const dns_question_t *q, const uint8_t *raw, uint32_t addr,
                          uint16_t port, bool answer, bool aa, int rcode, uint32_t lan_host)
{
    size_t n=dns_build(dns.tx,DNS_MAX_MESSAGE,raw,(size_t)q->qend-12,q->id,q->flags,
                       q->has_opt,answer,aa,rcode,lan_host);
    if (n) dns_send_to(dns.down,dns.tx,n,addr,port);
}

static bool dns_client_allowed(const struct sockaddr_in *from, uint32_t lan_host)
{
    if (from->sin_family!=AF_INET || !from->sin_port) return false;
    uint32_t a=ntohl(from->sin_addr.s_addr);
    return (a&0xffffff00u)==(lan_host&0xffffff00u) &&
           (a&0xffu)>=2u && (a&0xffu)<=254u;
}

static bool dns_id_in_use(uint16_t id)
{
    for (int i=0;i<DNS_MAX_PENDING;i++)
        if (dns.pending[i].used && dns.pending[i].upstream_id==id) return true;
    return false;
}

static uint16_t dns_fresh_id(void)
{
    for (int i=0;i<1024;i++) {
        dns.serial=(uint16_t)(dns.serial+0x9e37u);
        uint16_t id=(uint16_t)(dns_random16()^dns.serial);
        if (!dns_id_in_use(id)) return id;
    }
    return 0;
}

static void dns_handle_query(uint8_t *msg, size_t n, const struct sockaddr_in *from, int64_t now)
{
    uint32_t lan_host=ntohl(dns_gateway_lan());
    if (!dns_client_allowed(from,lan_host)) return;
    dns_question_t q;
    if (!dns_parse_question(msg,n,false,&q)) return;
    uint32_t caddr=from->sin_addr.s_addr;
    uint16_t cport=from->sin_port;
    const uint8_t *raw=msg+12;

    if (dns_gateway_intercept() && !strcmp(q.name,ENTRY_HOST) &&
        (q.qclass==1 || q.qclass==255)) {
        bool answer=q.qtype==1 && q.qclass==1;
        dns_synthetic(&q,raw,caddr,cport,answer,true,0,lan_host);
        return;
    }

    uint32_t upstream=dns_gateway_resolver();
    if (!dns_gateway_forwarding() || !upstream) {
        dns_synthetic(&q,raw,caddr,cport,false,false,2,0);
        return;
    }
    dns_pending_t *p=NULL;
    for (int i=0;i<DNS_MAX_PENDING;i++) if (!dns.pending[i].used) { p=&dns.pending[i]; break; }
    if (!p) {
        dns_synthetic(&q,raw,caddr,cport,false,false,2,0);
        return;
    }
    memset(p,0,sizeof(*p));
    p->used=true;
    p->client_addr=caddr;
    p->client_port=cport;
    p->upstream=upstream;
    p->client_id=q.id;
    p->upstream_id=dns_fresh_id();
    p->qflags=q.flags;
    p->qtype=q.qtype;
    p->qclass=q.qclass;
    p->question_len=(uint16_t)((size_t)q.qend-12);
    p->has_opt=q.has_opt;
    strcpy(p->qname,q.name);
    memcpy(p->question,raw,p->question_len);
    p->expire=now+DNS_TIMEOUT_MS;
    p->retry=now+DNS_RETRY_MS;
    if (n<=DNS_MAX_WIRE) {
        memcpy(p->wire,msg,n);
        p->wire_len=(uint16_t)n;
        dns_put16(p->wire,p->upstream_id);
    }
    dns_put16(msg,p->upstream_id);
    struct sockaddr_in target;
    memset(&target,0,sizeof(target));
    target.sin_family=AF_INET;
    target.sin_port=htons(BMDNS_FORWARD_PORT);
    target.sin_addr.s_addr=upstream;
    if (sendto(dns.up,msg,n,0,(struct sockaddr *)&target,sizeof(target))<0) {
        p->used=false;
        dns_synthetic(&q,raw,caddr,cport,false,false,2,0);
    }
}

static void dns_handle_upstream(uint8_t *msg, size_t n, const struct sockaddr_in *from)
{
    if (n<12 || from->sin_family!=AF_INET || from->sin_port!=htons(BMDNS_FORWARD_PORT)) return;
    dns_pending_t *p=NULL;
    uint16_t id=dns_u16(msg);
    for (int i=0;i<DNS_MAX_PENDING;i++)
        if (dns.pending[i].used && dns.pending[i].upstream_id==id &&
            dns.pending[i].upstream==from->sin_addr.s_addr) { p=&dns.pending[i]; break; }
    if (!p) return;
    dns_question_t q;
    if (!dns_parse_question(msg,n,true,&q)) return;
    if (strcmp(q.name,p->qname) || q.qtype!=p->qtype || q.qclass!=p->qclass) return;
    msg[0]=(uint8_t)(p->client_id>>8);
    msg[1]=(uint8_t)p->client_id;
    dns_send_to(dns.down,msg,n,p->client_addr,p->client_port);
    p->used=false;
}

static void dns_expire(int64_t now)
{
    for (int i=0;i<DNS_MAX_PENDING;i++) {
        dns_pending_t *p=&dns.pending[i];
        if (!p->used) continue;
        if (now>=p->expire) {
            dns_question_t q;
            memset(&q,0,sizeof(q));
            q.id=p->client_id;
            q.flags=p->qflags;
            q.qtype=p->qtype;
            q.qclass=p->qclass;
            q.qend=(uint16_t)(12+p->question_len);
            q.has_opt=p->has_opt;
            strcpy(q.name,p->qname);
            dns_synthetic(&q,p->question,p->client_addr,p->client_port,false,false,2,0);
            p->used=false;
        } else if (now>=p->retry && p->retries<2 && p->wire_len) {
            struct sockaddr_in target;
            memset(&target,0,sizeof(target));
            target.sin_family=AF_INET;
            target.sin_port=htons(BMDNS_FORWARD_PORT);
            target.sin_addr.s_addr=p->upstream;
            (void)sendto(dns.up,p->wire,p->wire_len,0,(struct sockaddr *)&target,sizeof(target));
            p->retries++;
            p->retry=now+DNS_RETRY_MS;
        }
    }
}

static void dns_poll(int64_t now)
{
    struct sockaddr_in from;
    socklen_t fromlen;
    int n;
    for (;;) {
        fromlen=sizeof(from);
        n=recvfrom(dns.down,dns.rx,DNS_MAX_MESSAGE,0,(struct sockaddr *)&from,&fromlen);
        if (n<=0) break;
        dns_handle_query(dns.rx,(size_t)n,&from,now);
    }
    for (;;) {
        fromlen=sizeof(from);
        n=recvfrom(dns.up,dns.rx,DNS_MAX_MESSAGE,0,(struct sockaddr *)&from,&fromlen);
        if (n<=0) break;
        dns_handle_upstream(dns.rx,(size_t)n,&from);
    }
    dns_expire(now);
}

static void dns_close(void)
{
    if (dns.down>=0) close(dns.down);
    if (dns.up>=0) close(dns.up);
    free(dns.rx);
    free(dns.tx);
    free(dns.pending);
    memset(&dns,0,sizeof(dns));
    dns.down=-1;
    dns.up=-1;
}

static bool dns_bind(void)
{
    memset(&dns,0,sizeof(dns));
    dns.down=-1;
    dns.up=-1;
#ifdef ESP_PLATFORM
    dns.rx=(uint8_t *)heap_caps_malloc(DNS_MAX_MESSAGE,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);
    dns.tx=(uint8_t *)heap_caps_malloc(DNS_MAX_MESSAGE,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);
    dns.pending=(dns_pending_t *)heap_caps_malloc(sizeof(dns_pending_t)*DNS_MAX_PENDING,
                                                   MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);
#else
    dns.rx=(uint8_t *)malloc(DNS_MAX_MESSAGE);
    dns.tx=(uint8_t *)malloc(DNS_MAX_MESSAGE);
    dns.pending=(dns_pending_t *)malloc(sizeof(dns_pending_t)*DNS_MAX_PENDING);
#endif
    if (!dns.rx || !dns.tx || !dns.pending) goto fail;
    memset(dns.pending,0,sizeof(dns_pending_t)*DNS_MAX_PENDING);
    dns.down=socket(AF_INET,SOCK_DGRAM,IPPROTO_UDP);
    dns.up=socket(AF_INET,SOCK_DGRAM,IPPROTO_UDP);
    if (dns.down<0 || dns.up<0) goto fail;
    if (fcntl(dns.down,F_SETFL,O_NONBLOCK)!=0 || fcntl(dns.up,F_SETFL,O_NONBLOCK)!=0) goto fail;
    struct sockaddr_in local;
    memset(&local,0,sizeof(local));
    local.sin_family=AF_INET;
    local.sin_addr.s_addr=htonl(INADDR_ANY);
    local.sin_port=htons(BMDNS_PORT);
    if (bind(dns.down,(struct sockaddr *)&local,sizeof(local))!=0) goto fail;
    local.sin_port=0;
    if (bind(dns.up,(struct sockaddr *)&local,sizeof(local))!=0) goto fail;
    dns.open=true;
    return true;
fail:
    dns_close();
    return false;
}

#ifdef ESP_PLATFORM
static int64_t dns_now_ms(void)
{
    return esp_timer_get_time()/1000;
}

static void dns_service(void *arg)
{
    (void)arg;
    for (;;) {
        dns_poll(dns_now_ms());
        vTaskDelay(pdMS_TO_TICKS(5));
    }
}

bool dns_start(void)
{
    if (dns.open) return true;
    if (!dns_bind()) return false;
    if (xTaskCreate(dns_service,"gateway_dns",6144,NULL,4,NULL)!=pdPASS) {
        dns_close();
        return false;
    }
    return true;
}
#endif
