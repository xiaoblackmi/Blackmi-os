/* Host UDP integration tests for the single DNS service in main/dns.c. */
#define BMDNS_PORT 15353
#define BMDNS_FORWARD_PORT 15354
#include "../main/dns.c"
#include <assert.h>
#include <stdio.h>

static uint32_t test_lan=0,test_up=0;
static bool test_forward=false,test_intercept=false;
uint32_t dns_gateway_lan(void){return test_lan;}
uint32_t dns_gateway_resolver(void){return test_up;}
bool dns_gateway_forwarding(void){return test_forward;}
bool dns_gateway_intercept(void){return test_intercept;}

static uint16_t t_get16(const uint8_t *p){return (uint16_t)((p[0]<<8)|p[1]);}
static void t_put16(uint8_t *p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void t_put32(uint8_t *p,uint32_t v){p[0]=(uint8_t)(v>>24);p[1]=(uint8_t)(v>>16);p[2]=(uint8_t)(v>>8);p[3]=(uint8_t)v;}
static uint32_t t_get32(const uint8_t *p){return ((uint32_t)p[0]<<24)|((uint32_t)p[1]<<16)|((uint32_t)p[2]<<8)|p[3];}

static int bind_udp(const char *ip,uint16_t port)
{
    int fd=socket(AF_INET,SOCK_DGRAM,IPPROTO_UDP);
    assert(fd>=0);
    struct sockaddr_in a;
    memset(&a,0,sizeof(a));
    a.sin_family=AF_INET;
    a.sin_addr.s_addr=inet_addr(ip);
    a.sin_port=htons(port);
    assert(bind(fd,(struct sockaddr *)&a,sizeof(a))==0);
    return fd;
}

static int receive_packet(int fd,uint8_t *buf,size_t cap,int timeout_ms,struct sockaddr_in *from)
{
    fd_set set;
    FD_ZERO(&set);
    FD_SET(fd,&set);
    struct timeval tv={timeout_ms/1000,(timeout_ms%1000)*1000};
    int ready=select(fd+1,&set,NULL,NULL,&tv);
    if (ready<=0) return -1;
    struct sockaddr_in peer;
    socklen_t len=sizeof(peer);
    int n=(int)recvfrom(fd,buf,cap,0,(struct sockaddr *)&peer,&len);
    if (from) *from=peer;
    return n;
}

static void send_dns(int fd,uint32_t addr,uint16_t port,const uint8_t *buf,size_t n)
{
    struct sockaddr_in to;
    memset(&to,0,sizeof(to));
    to.sin_family=AF_INET;
    to.sin_addr.s_addr=addr;
    to.sin_port=htons(port);
    assert(sendto(fd,buf,n,0,(struct sockaddr *)&to,sizeof(to))==(ssize_t)n);
}

static void expect_silent(int fd,int ms)
{
    uint8_t ignored[64];
    assert(receive_packet(fd,ignored,sizeof(ignored),ms,NULL)<0);
}

static size_t put_name(uint8_t *out,size_t cap,const char *name)
{
    size_t n=0;
    if (!strcmp(name,".")) {
        assert(cap>0);
        out[n++]=0;
        return n;
    }
    while (*name) {
        const char *dot=strchr(name,'.');
        size_t len=dot ? (size_t)(dot-name) : strlen(name);
        assert(len>0 && len<=63 && n+1+len<cap);
        out[n++]=(uint8_t)len;
        memcpy(out+n,name,len);
        n+=len;
        if (!dot) break;
        name=dot+1;
    }
    assert(n+1<=cap);
    out[n++]=0;
    return n;
}

static size_t make_query(uint8_t *out,size_t cap,uint16_t id,const char *name,
                         uint16_t type,uint16_t cls,bool opt,uint16_t pad,bool cd)
{
    memset(out,0,cap);
    t_put16(out,id);
    t_put16(out+2,(uint16_t)(0x0100u|(cd?0x0010u:0u)));
    t_put16(out+4,1);
    t_put16(out+10,opt?1:0);
    size_t n=12+put_name(out+12,cap-12,name);
    assert(n+4<=cap);
    t_put16(out+n,type);t_put16(out+n+2,cls);n+=4;
    if (opt) {
        assert(n+11+pad<=cap);
        out[n++]=0;
        t_put16(out+n,41);t_put16(out+n+2,1232);t_put32(out+n+4,0);
        t_put16(out+n+8,pad);n+=10;
        memset(out+n,0,pad);n+=pad;
    }
    return n;
}

static size_t question_end(const uint8_t *q)
{
    size_t p=12;
    while (q[p]) {
        assert((q[p]&0xc0)==0);
        p+=1u+q[p];
    }
    return p+1+4;
}

static size_t make_upstream_answer(uint8_t *out,const uint8_t *query,size_t query_len,
                                   uint32_t ip,uint16_t ttl)
{
    size_t qend=question_end(query);
    assert(qend<=query_len);
    memcpy(out,query,qend);
    t_put16(out+2,(uint16_t)(0x8180u|(t_get16(query+2)&0x0110u)));
    t_put16(out+6,1);t_put16(out+8,0);t_put16(out+10,0);
    size_t p=qend;
    out[p++]=0xc0;out[p++]=0x0c;
    t_put16(out+p,1);p+=2;
    t_put16(out+p,1);p+=2;
    t_put32(out+p,ttl);p+=4;
    t_put16(out+p,4);p+=2;
    t_put32(out+p,ip);p+=4;
    return p;
}

static void check_local(const uint8_t *r,size_t n,const uint8_t *q,uint16_t id,
                        uint32_t ip,bool answer,bool opt)
{
    size_t qend=question_end(q);
    assert(n>=12 && t_get16(r)==id);
    assert(t_get16(r+2)==(uint16_t)(0x8580u|(t_get16(q+2)&0x0110u)));
    assert(t_get16(r+4)==1 && t_get16(r+6)==(answer?1:0));
    assert(t_get16(r+8)==0 && t_get16(r+10)==(opt?1:0));
    assert(n==qend+(answer?16:0)+(opt?11:0));
    assert(memcmp(r+12,q+12,qend-12)==0);
    size_t p=qend;
    if (answer) {
        const uint8_t expected[12]={0xc0,0x0c,0,1,0,1,0,0,0,30,0,4};
        assert(!memcmp(r+p,expected,12));
        uint32_t wire_ip=htonl(ip);
        assert(!memcmp(r+p+12,&wire_ip,4));
        p+=16;
    }
    if (opt) {
        const uint8_t expected[11]={0,0,41,4,208,0,0,0,0,0,0};
        assert(!memcmp(r+p,expected,11));
    }
}

static void check_servfail(const uint8_t *r,size_t n,const uint8_t *q,uint16_t id,bool opt)
{
    size_t qend=question_end(q);
    assert(n==qend+(opt?11:0));
    assert(t_get16(r)==id);
    assert(t_get16(r+2)==(uint16_t)(0x8182u|(t_get16(q+2)&0x0010u)));
    assert(t_get16(r+4)==1 && t_get16(r+6)==0 && t_get16(r+8)==0);
    assert(t_get16(r+10)==(opt?1:0));
    assert(memcmp(r+12,q+12,qend-12)==0);
    if (opt) {
        assert(!memcmp(r+qend,"\0\0\x29\x04\xd0\0\0\0\0\0\0",11));
    }
}

static size_t make_bad(uint8_t *out,const char *name,bool opt,unsigned variation)
{
    size_t n=make_query(out,2048,0x7777,name,1,1,opt,0,false);
    switch (variation) {
        case 0: out[2]|=0x80; break;                 // a response, not a query
        case 1: out[2]|=0x08; break;                 // unsupported opcode
        case 2: out[5]=0; break;                     // no question
        case 3: out[5]=2; break;                     // two questions
        case 4: out[7]=1; break;                     // unexpected answer for a query
        case 5: n--; break;                          // clipped qclass
        case 6: memset(out+12,0,19); out[12]=0xc0;out[13]=12; break; // self pointer
        case 7: out[12]=0x40; break;                 // reserved label bits
        case 8: memset(out+12,0,12); out[12]=0;break; // root qname
        default: assert(0);
    }
    return n;
}

int main(void)
{
    test_lan=inet_addr("127.0.0.1");
    test_up=inet_addr("127.0.0.1");
    int client=bind_udp("127.0.0.2",0);
    int gateway_peer=bind_udp("127.0.0.1",0);
    int upstream_mock=bind_udp("127.0.0.1",BMDNS_FORWARD_PORT);
    int forged=bind_udp("127.0.0.1",0);
    assert(dns_bind());
    uint8_t q[2048],r[2048],uq[2048],ur[2048],first[2048],buf[2048];
    struct sockaddr_in from;
    const uint32_t server=inet_addr("127.0.0.1");

    // The fixed entry answers locally, even with no upstream forwarding or resolver.
    for (int k=0;k<3;k++) {
        const char *names[]={"www.iflytek.com","WWW.IFLYTEK.COM","www.iflytek.com."};
        test_intercept=true;test_forward=(k!=2);test_up=(k==2)?0:inet_addr("127.0.0.1");
        size_t n=make_query(q,sizeof(q),0x1234,names[k],1,1,false,0,k==1);
        send_dns(client,server,BMDNS_PORT,q,n);
        dns_poll(10000);
        int nr=receive_packet(client,r,sizeof(r),1000,NULL);
        assert(nr>0);check_local(r,(size_t)nr,q,0x1234,0x7f000001,true,false);
        if (k!=1) expect_silent(upstream_mock,40);
    }
    // AAAA, HTTPS and ANY return NODATA; EDNS OPT is echoed unchanged.
    uint16_t types[]={28,65,255};
    for (unsigned i=0;i<sizeof(types)/sizeof(types[0]);i++) {
        test_intercept=true;test_forward=false;test_up=0;
        size_t n=make_query(q,sizeof(q),(uint16_t)(0x2100+i),"www.iflytek.com",types[i],i==2?255:1,true,0,false);
        send_dns(client,server,BMDNS_PORT,q,n);dns_poll(10100);
        int nr=receive_packet(client,r,sizeof(r),1000,NULL);
        assert(nr>0);check_local(r,(size_t)nr,q,(uint16_t)(0x2100+i),0,false,true);
        expect_silent(upstream_mock,30);
    }
    // Other names fail fast without upstream forwarding or resolver.
    test_intercept=true;test_forward=false;test_up=inet_addr("127.0.0.1");
    size_t n=make_query(q,sizeof(q),0x3001,"offline.example.com",1,1,false,0,false);
    send_dns(client,server,BMDNS_PORT,q,n);dns_poll(10200);
    int nr=receive_packet(client,r,sizeof(r),1000,NULL);
    assert(nr>0);check_servfail(r,(size_t)nr,q,0x3001,false);
    expect_silent(upstream_mock,40);
    test_forward=true;test_up=0;
    send_dns(client,server,BMDNS_PORT,q,n);dns_poll(10300);
    nr=receive_packet(client,r,sizeof(r),1000,NULL);
    assert(nr>0);check_servfail(r,(size_t)nr,q,0x3001,false);
    expect_silent(upstream_mock,40);

    // Disabling the entry sends the same name to the normal upstream path.
    test_up=inet_addr("127.0.0.1");test_forward=true;test_intercept=false;
    n=make_query(q,sizeof(q),0x4001,"www.iflytek.com",1,1,false,0,false);
    send_dns(client,server,BMDNS_PORT,q,n);dns_poll(20000);
    int nu=receive_packet(upstream_mock,uq,sizeof(uq),1000,&from);
    assert(nu==(int)n);
    assert(t_get16(uq+2)==0x0100 && memcmp(uq+12,q+12,n-12)==0);
    size_t rn=make_upstream_answer(ur,uq,(size_t)nu,0x5db8d822,120);
    send_dns(upstream_mock,from.sin_addr.s_addr,ntohs(from.sin_port),ur,rn);
    dns_poll(20001);
    nr=receive_packet(client,r,sizeof(r),1000,NULL);
    assert(nr==(int)rn && t_get16(r)==0x4001);
    assert(t_get16(r+2)==0x8180 && t_get16(r+6)==1);
    assert(t_get32(r+rn-4)==0x5db8d822);

    // Mismatched question, ID, source port and unknown sources never reach a client.
    test_intercept=true;test_forward=true;
    uint16_t relay_id=0x3344;
    n=make_query(q,sizeof(q),relay_id,"relay.example.com",1,1,false,0,false);
    send_dns(client,server,BMDNS_PORT,q,n);dns_poll(30000);
    nu=receive_packet(upstream_mock,uq,sizeof(uq),1000,&from);
    assert(nu>0);
    rn=make_upstream_answer(ur,uq,(size_t)nu,0xcb00710a,60);
    memcpy(buf,ur,rn);buf[13]='x';
    send_dns(forged,from.sin_addr.s_addr,ntohs(from.sin_port),buf,rn);
    memcpy(buf,ur,rn);buf[0]^=0x55;
    send_dns(upstream_mock,from.sin_addr.s_addr,ntohs(from.sin_port),buf,rn);
    send_dns(forged,from.sin_addr.s_addr,ntohs(from.sin_port),ur,rn);
    dns_poll(30001);
    expect_silent(client,70);
    send_dns(upstream_mock,from.sin_addr.s_addr,ntohs(from.sin_port),ur,rn);
    dns_poll(30002);
    nr=receive_packet(client,r,sizeof(r),1000,NULL);
    assert(nr==(int)rn && t_get16(r)==relay_id);
    memcpy(buf,ur,rn);buf[0]=(uint8_t)(relay_id>>8);buf[1]=(uint8_t)relay_id;
    assert(!memcmp(r,buf,rn));

    // Queries over 512 bytes are forwarded once and are not retained for retry.
    uint16_t large_id=0x4111;
    n=make_query(q,sizeof(q),large_id,"large.example.com",1,1,true,600,false);
    assert(n>DNS_MAX_WIRE);
    send_dns(client,server,BMDNS_PORT,q,n);dns_poll(40000);
    nu=receive_packet(upstream_mock,uq,sizeof(uq),1000,&from);
    assert(nu==(int)n && memcmp(uq+2,q+2,n-2)==0);
    dns_poll(40800);
    expect_silent(upstream_mock,70);
    rn=make_upstream_answer(ur,uq,(size_t)nu,0x5db8d822,20);
    send_dns(upstream_mock,from.sin_addr.s_addr,ntohs(from.sin_port),ur,rn);
    dns_poll(40801);
    nr=receive_packet(client,r,sizeof(r),1000,NULL);
    assert(nr==(int)rn && t_get16(r)==large_id && t_get32(r+rn-4)==0x5db8d822);

    // Retry cadence, unchanged remapped ID, final SERVFAIL and ignored late reply.
    const int64_t base=800000;
    uint16_t slow_id=0x5222;
    n=make_query(q,sizeof(q),slow_id,"slow.example.com",1,1,false,0,false);
    send_dns(client,server,BMDNS_PORT,q,n);dns_poll(base);
    nu=receive_packet(upstream_mock,first,sizeof(first),1000,&from);
    assert(nu==(int)n);
    uint16_t remapped=t_get16(first);
    dns_poll(base+799);expect_silent(upstream_mock,60);
    dns_poll(base+800);
    int again=receive_packet(upstream_mock,buf,sizeof(buf),1000,NULL);
    assert(again==nu && !memcmp(buf,first,(size_t)nu));
    dns_poll(base+1599);expect_silent(upstream_mock,60);
    dns_poll(base+1600);
    again=receive_packet(upstream_mock,buf,sizeof(buf),1000,NULL);
    assert(again==nu && !memcmp(buf,first,(size_t)nu));
    dns_poll(base+2399);expect_silent(upstream_mock,60);
    dns_poll(base+2400);expect_silent(upstream_mock,60);
    dns_poll(base+2500);
    nr=receive_packet(client,r,sizeof(r),1000,NULL);
    assert(nr>0);check_servfail(r,(size_t)nr,q,slow_id,false);
    rn=make_upstream_answer(ur,first,(size_t)nu,0xcb00710a,60);
    assert(remapped==t_get16(ur));
    send_dns(upstream_mock,from.sin_addr.s_addr,ntohs(from.sin_port),ur,rn);
    dns_poll(base+2501);expect_silent(client,60);

    // Malformed queries and a non-client source are dropped without amplification.
    unsigned variations[]={0,1,2,3,4,5,6,7,8};
    for (unsigned i=0;i<sizeof(variations)/sizeof(variations[0]);i++) {
        size_t bad=make_bad(q,"malformed.example.com",false,variations[i]);
        send_dns(client,server,BMDNS_PORT,q,bad);dns_poll(900000+i);
        expect_silent(client,25);expect_silent(upstream_mock,25);
    }
    n=make_query(q,sizeof(q),0x6111,"www.iflytek.com",1,1,true,0,false);
    send_dns(gateway_peer,server,BMDNS_PORT,q,n);dns_poll(900100);
    expect_silent(gateway_peer,60);expect_silent(upstream_mock,40);

    // A full table returns immediate SERVFAIL for the 65th query. All retained
    // entries expire with bounded SERVFAIL replies and no further upstream traffic.
    test_intercept=true;test_forward=true;test_up=inet_addr("127.0.0.1");
    for (int i=0;i<DNS_MAX_PENDING;i++) assert(!dns.pending[i].used);
    const int64_t burst=1000000;
    for (int i=0;i<=DNS_MAX_PENDING;i++) {
        size_t bn=make_query(q,sizeof(q),(uint16_t)(0x5000+i),"burst.example.com",1,1,false,0,false);
        send_dns(client,server,BMDNS_PORT,q,bn);
    }
    dns_poll(burst);
    nr=receive_packet(client,r,sizeof(r),1000,NULL);
    assert(nr>0);check_servfail(r,(size_t)nr,q,0x5040,false);
    bool seen[65536];memset(seen,0,sizeof(seen));
    struct sockaddr_in first_from;
    for (int i=0;i<DNS_MAX_PENDING;i++) {
        nu=receive_packet(upstream_mock,uq,sizeof(uq),1000,i?NULL:&first_from);
        assert(nu>0);
        uint16_t uid=t_get16(uq);
        assert(!seen[uid]);seen[uid]=true;
        assert(!memcmp(&first_from,(i?&from:&from),0)); // keep first sender address
        from=first_from;
    }
    expect_silent(upstream_mock,40);
    uint64_t expired_ids=0;
    dns_poll(burst+2500);
    for (int i=0;i<DNS_MAX_PENDING;i++) {
        nr=receive_packet(client,r,sizeof(r),1000,NULL);
        assert(nr>0 && t_get16(r+2)==(uint16_t)(0x8182u));
        uint16_t id=t_get16(r);
        assert(id>=0x5000 && id<0x5000+DNS_MAX_PENDING);
        expired_ids|=1ULL<<(id-0x5000);
    }
    assert(expired_ids==UINT64_MAX);
    for (int i=0;i<DNS_MAX_PENDING;i++) assert(!dns.pending[i].used);
    expect_silent(client,40);expect_silent(upstream_mock,40);

    // A backup-subnet local answer carries the new gateway address.
    uint8_t backup_answer[64];
    size_t qend=question_end(q);
    uint32_t backup_ip=ntohl(inet_addr("172.29.77.1"));
    size_t bn=dns_build(backup_answer,sizeof(backup_answer),q+12,qend-12,0x6200,
                        t_get16(q+2),false,true,true,0,backup_ip);
    assert(bn==qend+16);
    assert(!memcmp(backup_answer+qend+12,"\xac\x1d\x4d\x01",4));

    dns_close();
    close(forged);close(upstream_mock);close(gateway_peer);close(client);
    puts("DNS local interception, forwarding, retries, bounds and source checks passed");
    return 0;
}
