#pragma once
#include <stdint.h>
#include <stdbool.h>

// Control task owns these fields. An association and its DHCP event must
// belong to the same attempt, in this order, before credentials are saved.
typedef enum { WAITING, JOINING, ADDRESSING, ONLINE } phase_t;
typedef struct {
    phase_t phase;
    unsigned generation, failures, trial;
    int64_t next, deadline;
    uint32_t lease;
} link_t;

static inline void link_reset(link_t *l,int64_t now,bool trial)
{
    *l=(link_t){.generation=l->generation+1,.next=now+800,.trial=trial};
}
static inline bool link_begin(link_t *l,int64_t now)
{
    if (l->phase!=WAITING || now<l->next) return false;
    l->generation++;
    l->phase=JOINING;
    l->deadline=now+30000;
    return true;
}
static inline void link_connected(link_t *l,unsigned generation)
{
    if (generation==l->generation && l->phase==JOINING) l->phase=ADDRESSING;
}
static inline bool link_address(link_t *l,unsigned generation,uint32_t offered,uint32_t actual)
{
    if (generation!=l->generation || (l->phase!=ADDRESSING && l->phase!=ONLINE) ||
        !offered || offered!=actual) return false;
    l->lease=actual;
    l->phase=ONLINE;
    l->trial=l->failures=0;
    return true;
}
static inline bool expired(const link_t *l,int64_t now)
{
    return (l->phase==JOINING || l->phase==ADDRESSING) && now>=l->deadline;
}
static inline bool link_failed(link_t *l,int64_t now)
{
    if (l->phase==WAITING) return false;
    if (l->trial && l->failures>=1) {
        link_reset(l,now,false);
        return true;
    }
    l->generation++;
    l->phase=WAITING;
    l->lease=0;
    unsigned delay=l->failures>=5 ? 60 : (2u<<l->failures);
    if (l->failures<6) l->failures++;
    l->next=now+delay*1000;
    return false;
}

// A Wi-Fi uplink used as an IPv4 default route needs a usable next hop.
// This checks DHCP fields, not Internet connectivity or portal authorization.
static inline bool usable_lease(uint32_t ip,uint32_t mask,uint32_t gw)
{
    uint32_t hosts=~mask;
    if (!mask || (hosts & (hosts+1u)) || ip==gw) return false;
    if (!(ip>>24) || (ip>>24)==127 || ip>=0xe0000000u ||
        !(gw>>24) || (gw>>24)==127 || gw>=0xe0000000u) return false;
    if (hosts>1 && (!(ip&hosts) || (ip&hosts)==hosts)) return false;
    if (hosts>1 && (ip&mask)==(gw&mask) && (!(gw&hosts) || (gw&hosts)==hosts)) return false;
    return true;
}

#define LAN_PRIMARY 0xc0a84d00u
#define LAN_BACKUP  0xac1d4d00u
#define LAN_MASK    0xffffff00u
static inline uint32_t choose_lan(uint32_t current,uint32_t ip,uint32_t mask)
{
    if (!mask || (~mask & (~mask+1u))) return 0;
    uint32_t common=mask & LAN_MASK;
    if ((ip & common)!=(current & common)) return current;
    uint32_t other=current==LAN_PRIMARY?LAN_BACKUP:LAN_PRIMARY;
    return (ip & common)==(other & common)?0:other;
}
