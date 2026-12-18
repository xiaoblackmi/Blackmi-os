"""Compile the firmware's actual hook body with host-side pbuf substitutes."""
from pathlib import Path
from subprocess import run
src=Path('main/gateway.c').read_text()
start=src.index('void gateway_dns_option(')
hook=src[start:src.index('\n}',src.index('int gateway_ingress('))+2]
probe=Path('main/probe.c').read_text()
hook+='\n'+probe[probe.index('static bool public_address('):probe.index('static int check(')]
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
#include "../../main/link.h"
static atomic_uint sta_bytes,ap_bytes,dropped,resolver,lan=LAN_PRIMARY;
static uint32_t dns_gateway_lan(void){return htonl(atomic_load(&lan)+1u);}
struct pbuf {unsigned len,tot_len; void *payload;};
struct ip_hdr {uint8_t vhl,tos; uint16_t len,id,offset; uint8_t ttl,proto; uint16_t sum; struct {uint32_t addr;} src;struct {uint32_t addr;} dest;};
#define IP_HLEN 20
#define IP_OFFMASK 8191
#define IP_MF 8192
#define IPH_LEN(h) ((h)->len)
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
    packet->len=htons(length);
    packet->src.addr=inet_addr(in==ap_if?"192.168.77.44":"203.0.113.2");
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
    uint8_t b[8]={0};
    uint8_t *d=b;
    // The AP always advertises the gateway itself, even while upstream is offline.
    gateway_dns_option(ap_if,2,&d);
    uint8_t option[]={6,4,192,168,77,1};
    assert(d==b+6 && !memcmp(b,option,6));
    d=b;
    gateway_dns_option(sta_if,5,&d);assert(d==b);
    gateway_dns_option(ap_if,6,&d);assert(d==b);
    memset(b,0,8);d=b;
    gateway_dns_option(ap_if,5,&d);
    assert(d==b+6 && !memcmp(b,option,6));
    forwarding=false;resolver=inet_addr("192.0.2.2");d=b;
    gateway_dns_option(ap_if,2,&d);
    assert(d==b+6 && !memcmp(b,option,6));
    forwarding=true;
    resolver=inet_addr("192.0.2.3");
    memset(b,0,8);d=b;
    gateway_dns_option(ap_if,2,&d);
    assert(d==b+6 && !memcmp(b,option,6)); // upstream DNS must not replace option 6
    struct ip_hdr pkt[3]={0};
    struct pbuf p={40,40,pkt};
    pkt->vhl=0x45;pkt->proto=17;pkt->len=htons(40);
    pkt->dest.addr=UINT32_MAX;
    ((uint8_t *)pkt)[23]=67;
    assert(gateway_ingress(&p,ap_if)); // arbitrary source port is not DHCP
    ((uint8_t *)pkt)[21]=68;
    assert(!gateway_ingress(&p,ap_if));
    pkt->dest.addr=inet_addr("192.168.77.255");
    assert(!gateway_ingress(&p,ap_if));
    ((uint8_t *)pkt)[23]=68;
    assert(gateway_ingress(&p,sta_if));
    ((uint8_t *)pkt)[21]=67;
    assert(!gateway_ingress(&p,sta_if)); // DHCP before renumbering
    ((uint8_t *)pkt)[21]=68;((uint8_t *)pkt)[23]=67;
    pkt->dest.addr=inet_addr("192.0.2.33");
    assert(gateway_ingress(&p,ap_if)); // off-subnet source
    pkt->src.addr=inet_addr("192.168.77.44");
    assert(!gateway_ingress(&p,ap_if)); // outbound UDP
    pkt->offset=htons(IP_MF);
    assert(gateway_ingress(&p,ap_if));
    pkt->offset=0;pkt->proto=1;
    assert(!gateway_ingress(&p,ap_if)); // ICMP
    pkt->proto=6;pkt->len=htons(39);
    assert(gateway_ingress(&p,ap_if)); // clipped transport header
    lan=LAN_BACKUP;
    d=b;gateway_dns_option(ap_if,2,&d);
    uint8_t backup[]={6,4,172,29,77,1};
    assert(d==b+6 && !memcmp(b,backup,6));
    d=b;gateway_dns_option(sta_if,2,&d);assert(d==b);
    assert(run(sta_if,"172.29.77.1",443,40,5));
    const char *blocked[]={"0.1.2.3","10.0.0.8","100.64.0.0","100.127.255.255","127.0.0.1",
        "169.254.2.1","172.31.0.1","192.168.77.1","192.0.2.1","198.18.0.0","198.19.255.255",
        "198.51.100.2","203.0.113.1","224.0.0.1","255.255.255.255"};
    for (unsigned i=0;i<sizeof(blocked)/sizeof(*blocked);i++)
        assert(!public_address(ntohl(inet_addr(blocked[i]))));
    assert(public_address(ntohl(inet_addr("198.20.0.1"))));
    assert(public_address(ntohl(inet_addr("1.1.1.1"))));
    puts("Ingress, DHCP hooks and diagnostic address boundaries passed");
}
'''
(target/'hook.c').write_text(code)
run(['cc','-std=c11','-no-pie','-fsanitize=address,undefined','-o',target/'hook',target/'hook.c'],check=True)
run([target/'hook'],check=True)
