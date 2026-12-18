#include "link.h"
#include "storage.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static unsigned char blocks[3][128];
static size_t lengths[3];
static bool read_error,write_error,tear;
static int index_for(const char *k)
{
    assert(!strncmp(k,"sta",3));
    return k[3] ? k[3]-'0' : 2;
}
static record_state_t read_blob(const char *k,void *buf,size_t n)
{
    if (read_error) return IO_ERROR;
    int i=index_for(k);
    if (!lengths[i]) return MISSING;
    if (lengths[i]!=n) return BROKEN;
    memcpy(buf,blocks[i],n);
    return PRESENT;
}
static bool write_blob(const char *k,const void *buf,size_t n)
{
    if (write_error) return false;
    int i=index_for(k);
    assert(n<=sizeof(blocks[i]));
    memcpy(blocks[i],buf,n);
    lengths[i]=n;
    if (tear) blocks[i][n-1]^=1;
    return true;
}
static void test_storage(void)
{
    journal_t j={read_blob,write_blob,malloc(128),120};
    slot_t s;
    uint32_t a=7,b=9,value;
    assert(journal_load(&j,&s,"sta",&value,4)==MISSING && !value);
    write_blob("sta",&a,4); // legacy
    assert(journal_load(&j,&s,"sta",&value,4)==PRESENT && value==7);
    assert(journal_save(&j,&s,"sta",&a,4));
    write_error=true;
    assert(!journal_save(&j,&s,"sta",&b,4));
    write_error=false;
    assert(journal_load(&j,&s,"sta",&value,4)==PRESENT && value==7);
    tear=true;
    assert(!journal_save(&j,&s,"sta",&b,4));
    tear=false;
    assert(journal_load(&j,&s,"sta",&value,4)==PRESENT && value==7);
    assert(journal_save(&j,&s,"sta",&b,4));
    assert(journal_load(&j,&s,"sta",&value,4)==PRESENT && value==9);
    blocks[0][0]^=2;
    assert(journal_load(&j,&s,"sta",&value,4)==PRESENT && value==7);
    lengths[1]=1;
    assert(journal_load(&j,&s,"sta",&value,4)==BROKEN && value==0);
    read_error=true;
    assert(journal_load(&j,&s,"sta",&value,4)==IO_ERROR);
    assert(!journal_save(&j,&s,"sta",&a,4));
    read_error=false;
    assert(!journal_save(&j,&s,"sta",&a,4));
    s=(slot_t){.seq=UINT32_MAX-1};
    assert(journal_save(&j,&s,"sta",&a,4) && journal_save(&j,&s,"sta",&b,4));
    assert(journal_load(&j,&s,"sta",&value,4)==PRESENT && value==9 && !s.seq);
    for (uint32_t i=0;i<10000;i++) {
        assert(journal_save(&j,&s,"sta",&i,4));
        assert(journal_load(&j,&s,"sta",&value,4)==PRESENT && value==i);
    }
    read_error=true;
    assert(!journal_save(&j,&s,"sta",&b,4) && s.bad);
    read_error=false;
    assert(!journal_save(&j,&s,"sta",&a,4));
    assert(journal_load(&j,&s,"sta",&value,4)==PRESENT && value==b && !s.bad);
    free(j.scratch);
}
static void test_link(void)
{
    assert(usable_lease(0xc0a84d02,LAN_MASK,0xc0a84d01));
    assert(!usable_lease(0xc0a84d02,LAN_MASK,0));
    assert(!usable_lease(0xc0a84d02,LAN_MASK,0xc0a84d02));
    assert(!usable_lease(0xc0a84d02,0xff00ff00,0xc0a84d01));
    assert(!usable_lease(0xc0a84d00,LAN_MASK,0xc0a84d01));
    assert(!usable_lease(0xc0a84dff,LAN_MASK,0xc0a84d01));
    assert(!usable_lease(0xc0a84d02,LAN_MASK,0xc0a84dff));
    assert(usable_lease(0x0a000000,0xfffffffe,0x0a000001));
    link_t l={0};
    assert(link_begin(&l,0));
    unsigned old=l.generation;
    assert(!link_address(&l,old,4,4));
    link_connected(&l,old);
    assert(!link_address(&l,old,4,5));
    assert(link_address(&l,old,5,5));
    link_reset(&l,1000,true);
    assert(!link_address(&l,old,5,5));
    assert(!link_begin(&l,1799) && link_begin(&l,1800));
    link_connected(&l,old);
    assert(l.phase==JOINING);
    assert(!link_failed(&l,2000) && l.next==4000);
    assert(!link_failed(&l,2001)); // duplicate
    assert(link_begin(&l,4000));
    assert(!expired(&l,33999) && expired(&l,34000));
    assert(link_failed(&l,34000)); // restore prior profile
    assert(!l.trial && l.next==34800 && link_begin(&l,34800));
    link_connected(&l,l.generation);
    assert(link_address(&l,l.generation,8,8));
    assert(!expired(&l,90000));
    int64_t t=90000;
    for (int i=0;i<1000;i++) {
        assert(!link_failed(&l,t) && l.next<=t+60000 && l.next>=t+2000);
        t=l.next;
        assert(link_begin(&l,t));
    }
    assert(choose_lan(LAN_PRIMARY,0xc0a84d0a,LAN_MASK)==LAN_BACKUP);
    assert(choose_lan(LAN_PRIMARY,0xc0a80101,0xffff0000u)==LAN_BACKUP);
    assert(choose_lan(LAN_BACKUP,0xac100102,0xfff00000u)==LAN_PRIMARY);
    assert(choose_lan(LAN_PRIMARY,0xc0a80101,LAN_MASK)==LAN_PRIMARY);
    assert(!choose_lan(LAN_PRIMARY,0x01020304,0));
    assert(!choose_lan(LAN_PRIMARY,0x01020304,0xff00ff00u));
}
int main(void)
{
    test_storage();
    test_link();
    puts("Storage, event ordering, timeouts, rollback and subnet selection passed");
}
