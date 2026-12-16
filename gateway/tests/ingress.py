"""Compile the firmware's actual hook body with host-side pbuf substitutes."""
from pathlib import Path
from subprocess import run
src=Path('main/gateway.c').read_text()
start=src.index('int gateway_ingress(')
hook=src[start:src.index('\n}',start)+2]
target=Path('build/host')
target.mkdir(exist_ok=True,parents=True)
code=r'''
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdatomic.h>
#include <arpa/inet.h>
#include <stdio.h>
#include <string.h>
struct netif {int id;} local,uplink;
struct netif *ap_if=&local,*sta_if=&uplink;
static atomic_bool forwarding;
static atomic_uint sta_bytes,ap_bytes,dropped;
struct pbuf {unsigned len,tot_len; void *payload;};
struct ip_hdr {uint8_t vhl,tos; uint16_t len,id,offset; uint8_t ttl,proto; uint16_t sum; uint32_t src;struct {uint32_t addr;} dest;};
#define IP_HLEN 20
#define IP_OFFMASK 8191
#define IPH_PROTO(h) ((h)->proto)
#define IPH_OFFSET(h) ((h)->offset)
#define IPH_HL_BYTES(h) (((h)->vhl&15)*4u)
static int frees;
static void pbuf_free(struct pbuf *p){frees++;}
static uint8_t pbuf_get_at(struct pbuf *p,unsigned n){assert(n<p->tot_len);return ((uint8_t*)p->payload)[n];}
'''
code+='\n'.join(l for l in src.splitlines() if l.startswith(('#define LAN_NET','#define MASK')))+'\n'+hook
code+=r'''
static int run(struct netif *in,const char *dest,int port,int length,int ihl){
    struct ip_hdr packet[4]={0};
    struct pbuf buf={length,length,(unsigned char*)packet};
    packet->vhl=0x40|ihl;
    packet->proto=6;
    packet->dest.addr=inet_addr(dest);
    ((uint8_t*)buf.payload)[ihl*4+2]=port>>8;
    ((uint8_t*)buf.payload)[ihl*4+3]=port;
    int before=frees,drop=gateway_ingress(&buf,in);
    assert(frees==before+drop);
    return drop;
}
int main(void){
    assert(run(sta_if,"192.168.77.1",80,40,5));
    assert(run(sta_if,"192.168.77.44",443,40,5));
    assert(run(sta_if,"192.0.2.2",80,40,5));
    assert(run(sta_if,"192.0.2.2",80,56,9));
    assert(!run(sta_if,"192.0.2.2",50220,40,5));
    assert(!run(ap_if,"192.168.77.1",80,40,5));
    assert(run(ap_if,"192.0.2.2",443,40,5));
    forwarding=true;
    assert(!run(ap_if,"192.0.2.2",443,40,5));
    assert(!run(ap_if,"192.0.2.2",80,40,5));
    assert(sta_bytes==40 && ap_bytes==120 && dropped==5);
    for(int len=0;len<=80;len++)for(int ihl=5;ihl<16;ihl++)
        assert(run(sta_if,"192.0.2.2",80,len,ihl));
    puts("Ingress hook checks passed");
}
'''
(target/'hook.c').write_text(code)
run(['cc','-std=c11','-no-pie','-fsanitize=address,undefined','-o',target/'hook',target/'hook.c'],check=True)
run([target/'hook'],check=True)
