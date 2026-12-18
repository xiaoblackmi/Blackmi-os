#include "gateway.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "lwip/netdb.h"
#include "lwip/sockets.h"
#include <stdatomic.h>
#include <string.h>

// One admin-requested DNS + TCP check at a time. Never fetch a URL or follow redirects.
typedef struct { char host[HOST_SIZE]; int port; unsigned generation; } check_t;
static QueueHandle_t work;
static unsigned serial;
static atomic_int result; // -1 pending, -2 DNS, -3 address policy, -4 TCP, -5 local
static bool public_address(uint32_t a)
{
    return (a>>24) && (a>>24)!=10 && (a>>24)!=127 && (a>>22)!=0x191 &&
        (a>>16)!=0xa9fe && (a>>20)!=0xac1 && (a>>16)!=0xc0a8 &&
        (a>>8)!=0xc00000 && (a>>8)!=0xc00002 &&
        (a>>8)!=0xc05863 && (a&0xfffe0000u)!=0xc6120000u && (a>>8)!=0xc63364 &&
        (a>>8)!=0xcb0071 && (a>>24)<224;
}

static int check(const check_t *job)
{
    if (!link_ready() || job->generation!=network_generation()) return -6;
    struct addrinfo *answers=NULL,hints={.ai_family=AF_INET,.ai_socktype=SOCK_STREAM};
    if (getaddrinfo(job->host,NULL,&hints,&answers) || !answers) return -2;
    struct sockaddr_in address=*(struct sockaddr_in *)answers->ai_addr;
    freeaddrinfo(answers);
    if (!link_ready() || job->generation!=network_generation()) return -6;
    if (!public_address(ntohl(address.sin_addr.s_addr))) return -3;
    address.sin_port=htons(job->port);
    int fd=socket(AF_INET,SOCK_STREAM,0);
    if (fd<0) return -5;
    int rc=-5;
    if (fcntl(fd,F_SETFL,O_NONBLOCK)==0) {
        int64_t t=esp_timer_get_time();
        bool ok=connect(fd,(struct sockaddr *)&address,sizeof(address))==0;
        if (!ok && errno==EINPROGRESS) {
            fd_set wr,ex;
            FD_ZERO(&wr); FD_SET(fd,&wr); ex=wr;
            struct timeval tv={.tv_sec=4};
            int err=0;
            socklen_t n=sizeof(err);
            ok=select(fd+1,NULL,&wr,&ex,&tv)>0 && FD_ISSET(fd,&wr) &&
               getsockopt(fd,SOL_SOCKET,SO_ERROR,&err,&n)==0 && !err;
        }
        rc=ok ? (int)((esp_timer_get_time()-t+999)/1000) : -4;
    }
    close(fd);
    return rc;
}

static void worker(void *arg)
{
    check_t job;
    while (xQueueReceive(work,&job,portMAX_DELAY)==pdTRUE) {
        int rc=check(&job);
        result=link_ready() && job.generation==network_generation() ? rc : -6;
    }
}

bool probe_start(const char *url)
{
    check_t job={0};
    if (result==-1 || !target_host(url,job.host,&job.port)) return false;
    if (!work) {
        work=xQueueCreate(1,sizeof(job));
        if (!work) return false;
        if (xTaskCreate(worker,"probe",4096,NULL,3,NULL)!=pdPASS) {
            vQueueDelete(work);
            work=NULL;
            return false;
        }
    }
    job.generation=network_generation();
    serial++;
    result=-1;
    if (xQueueSend(work,&job,0)!=pdTRUE) { result=-5; return false; }
    return true;
}

int probe_result(void) { return result; }

unsigned probe_id(void) {return serial;}
