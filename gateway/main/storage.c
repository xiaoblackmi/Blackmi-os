#include "storage.h"
#include <stdio.h>
#include <string.h>

// Each entry alternates between two NVS keys. A bad write never replaces
// the last verified slot. Sequence and payload are both covered by CRC32.
static uint32_t checksum(const record_t *r,size_t n)
{
    uint32_t c=~r->seq;
    for (size_t i=0;i<n;i++) {
        c^=r->payload[i];
        for (unsigned j=0;j<8;j++) c=(c>>1) ^ (0xedb88320u & -(c&1));
    }
    return ~c;
}

record_state_t journal_load(journal_t *j,slot_t *s,const char *key,void *dst,size_t size)
{
    if (size>j->cap) return BROKEN;
    record_t *r=j->scratch;
    *s=(slot_t){0};
    bool found=false,corrupt=false;
    memset(dst,0,size);
    for (unsigned i=0;i<2;i++) {
        char name[16];
        snprintf(name,sizeof(name),"%s%u",key,i);
        record_state_t state=j->read(name,r,sizeof(*r)+size);
        if (state==IO_ERROR) {s->bad=true;return IO_ERROR;}
        if (state==MISSING) continue;
        if (state!=PRESENT || (r->seq&1)!=i || r->crc!=checksum(r,size)) {
            corrupt=true;
            continue;
        }
        if (!found || (int32_t)(r->seq-s->seq)>0) {
            memcpy(dst,r->payload,size);
            s->seq=r->seq;
            found=true;
        }
    }
    s->degraded=corrupt;
    if (found) return PRESENT;
    if (corrupt) return BROKEN;
    // Read V1.0 only when neither new slot exists.
    record_state_t legacy=j->read(key,dst,size);
    if (legacy==IO_ERROR) s->bad=true;
    return legacy;
}

bool journal_save(journal_t *j,slot_t *s,const char *key,const void *src,size_t size)
{
    if (s->bad || size>j->cap) return false;
    record_t *r=j->scratch;
    uint32_t seq=s->seq+1;
    char name[16];
    snprintf(name,sizeof(name),"%s%u",key,(unsigned)(seq&1));
    memcpy(r->payload,src,size);
    r->seq=seq;
    r->crc=checksum(r,size);
    size_t bytes=sizeof(*r)+size;
    if (!j->write(name,r,bytes)) return false;
    memset(r,0,bytes);
    record_state_t status=j->read(name,r,bytes);
    // A committed generation may already be durable. Never overwrite an
    // unreadable slot until boot has re-established which copy is current.
    if (status==IO_ERROR) s->bad=true;
    if (status!=PRESENT || r->seq!=seq || r->crc!=checksum(r,size) ||
        memcmp(r->payload,src,size)) return false;
    s->seq=seq;
    return true;
}
