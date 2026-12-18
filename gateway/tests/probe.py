"""Run the real probe against deterministic task, DNS and connect outcomes."""
import os
from pathlib import Path
from subprocess import run
source=Path('main/probe.c').read_text()
code=r'''
#include "../../main/gateway.h"
#include "esp_timer.h"
#include <netdb.h>
#include <sys/socket.h>
#include <arpa/inet.h>
#include <fcntl.h>
#include <errno.h>
#include <unistd.h>
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <stdatomic.h>
typedef void *QueueHandle_t;
static int tasks, queues, allocated, conns, mode;
static unsigned generation;
static bool online=true, queued;
#define pdTRUE 1
#define pdPASS 1
#define portMAX_DELAY 0
bool link_ready(void){return online;}
unsigned network_generation(void){return generation;}
static void *xQueueCreate(int count,size_t size){
    assert(count==1);
    if (mode==1) return NULL;
    queues++;
    return calloc(1,size);
}
static void vQueueDelete(void *q){free(q);queues--;}
static int xTaskCreate(void (*task)(void*),const char *name,int stack,void *arg,int prio,void *out){
    if (mode==2) return 0;
    tasks++;return 1;
}
#define xQueueSend(q,p,t) (mode==3 ? 0 : (memcpy(q,p,sizeof(*(p))),queued=true,1))
#define xQueueReceive(q,p,t) (!queued ? 0 : (memcpy(p,q,sizeof(*(p))),queued=false,1))
static int resolve_test(const char *host,const char *service,const struct addrinfo *hints,struct addrinfo **out){
    if (mode==4) return EAI_FAIL;
    if (mode==5) generation++;
    struct addrinfo only=*hints;
    only.ai_flags=AI_NUMERICHOST;
    return getaddrinfo(mode==6?"10.0.0.2":"1.1.1.1",NULL,&only,out);
}
static int connect_test(int fd,const struct sockaddr *a,socklen_t len){
    conns++;
    if (mode==7) {errno=ECONNREFUSED;return -1;}
    if (mode==8) {errno=EINPROGRESS;return -1;}
    return 0;
}
static int wait_test(int n,fd_set *r,fd_set *w,fd_set *e,struct timeval *tv){
    assert(tv->tv_sec==4);return 0;
}
static int socket_test(int family,int type,int proto){
    int fd=socket(family,type,proto);assert(fd>=0);allocated++;return fd;
}
static int close_test(int fd){assert(close(fd)==0);allocated--;return 0;}
#define getaddrinfo resolve_test
#define connect connect_test
#define select wait_test
#define socket socket_test
#define close close_test
'''
code+=source[source.index('// One admin-requested'):]
code+=r'''
int main(void) {
    const char *url="https://example.org/";
    mode=1;assert(!probe_start(url) && !queues && !tasks);
    mode=2;assert(!probe_start(url) && !queues && !tasks);
    mode=3;assert(!probe_start(url) && probe_result()==-5);
    for(int i=0;i<1000;i++){
        mode=4+i%6;
        int old=conns;
        assert(probe_start(url) && probe_result()==-1 && !probe_start(url));
        worker(NULL);
        const int expected[]={-2,-6,-3,-4,-4,0};
        assert(probe_result()==expected[mode-4]);
        assert(conns==old+(mode>=7));
        assert(tasks==1 && queues==1 && allocated==0);
    }
    online=false;assert(probe_start(url));worker(NULL);assert(probe_result()==-6);
    vQueueDelete(work);
    puts("Probe: 1000 jobs, simulated queue/task failures and DNS changes, Linux socket cleanup passed");
}
'''
target=Path('build/host/probe.c')
target.write_text(code)
run(['cc','-Itests/mock','-I'+os.environ['IDF_PATH']+'/components/json/cJSON','-std=gnu11','-Wall','-Werror','-no-pie','-fsanitize=address,undefined',target,'main/policy.c','-o',target.with_suffix('')],check=True)
run([target.with_suffix('')],check=True)
