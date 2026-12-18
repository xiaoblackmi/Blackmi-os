#include "policy.h"
#include <ctype.h>
#include <string.h>
#include <strings.h>

bool valid_text(const char *s, size_t min, size_t capacity)
{
    if (!s || strnlen(s,capacity)==capacity) return false;
    size_t n = strlen(s);
    if (n < min) return false;
    // Exclude control characters and malformed UTF-8, including surrogate code points.
    const unsigned char *p = (const unsigned char *)s;
    while (*p) {
        unsigned c = *p++;
        if (c < 32 || c == 127) return false;
        if (c < 128) continue;
        if (c < 194 || c > 244) return false;
        unsigned count = c < 224 ? 1 : c < 240 ? 2 : 3;
        if ((c == 224 && *p < 160) || (c == 237 && *p >= 160) ||
            (c == 240 && *p < 144) || (c == 244 && *p >= 144)) return false;
        while (count--) if ((*p++ & 192) != 128) return false;
    }
    return true;
}

bool valid_domain(const char *s)
{
    int label = 0;
    bool dot = false;
    for (const char *p = s; *p; ++p) {
        if (*p == '.') {
            if (!label || p[-1] == '-') return false;
            label = 0;
            dot = true;
        } else {
            if (!isalnum((unsigned char)*p) && (*p != '-' || !label)) return false;
            if (++label > 63) return false;
        }
    }
    return dot && label && s[strlen(s)-1] != '-';
}

static bool safe_uri(const char *p)
{
    for (; *p; ++p) {
        if ((unsigned char)*p <= 32 || (unsigned char)*p >= 127 || strchr("\\\"<>`", *p))
            return false;
    }
    return true;
}

bool target_host(const char *url, char *host, int *port)
{
    if (!safe_uri(url)) return false;
    if (!strncmp(url,"https://",8)) { url += 8; *port = 443; }
    else if (!strncmp(url,"http://",7)) { url += 7; *port = 80; }
    else return false;
    size_t n = strcspn(url, "/?#");
    if (!n || n >= HOST_SIZE) return false;
    memcpy(host, url, n);
    host[n] = 0;
    return valid_domain(host);
}

bool valid_site(const site_t *s, const site_t *list, int index)
{
    char dest[HOST_SIZE];
    int port;
    if (!valid_text(s->name,1,sizeof(s->name)) ||
        !valid_text(s->url,1,sizeof(s->url)) ||
        !valid_text(s->host,0,sizeof(s->host)) ||
        !valid_text(s->path,0,sizeof(s->path)) ||
        !target_host(s->url,dest,&port) || s->enabled > 1) return false;
    if (!*s->host) return !*s->path;
    if (!valid_domain(s->host) || !strcasecmp(s->host,LAN_ADDR) ||
        !isalpha((unsigned char)strrchr(s->host,'.')[1]) ||
        s->path[0] != '/' || s->path[1] == '/' ||
        strpbrk(s->path,"?#") || !safe_uri(s->path)) return false;
    // A redirect must leave the set of local HTTP rule hosts.
    if (port == 80 && !strcasecmp(dest,s->host)) return false;
    for (int i=0; i<SITE_COUNT; ++i) {
        if (i == index || !*list[i].host) continue;
        char other[HOST_SIZE];
        int op;
        if ((!strcasecmp(list[i].host,s->host) && !strcmp(list[i].path,s->path)) ||
            (port == 80 && !strcasecmp(dest,list[i].host)) ||
            (target_host(list[i].url,other,&op) && op == 80 && !strcasecmp(other,s->host)))
            return false;
    }
    return true;
}

const char *redirect_for(const site_t *list, const char *host, const char *path)
{
    for (int i=0; i<SITE_COUNT; ++i) {
        if (list[i].enabled && *list[i].host &&
            !strcasecmp(host,list[i].host) && !strcmp(path,list[i].path))
            return list[i].url;
    }
    return NULL;
}

void initial_site(site_t *first)
{
    *first=(site_t){.name="讯飞星光",.url="https://www.sparklight.cn/",.enabled=1};
}

bool valid_entry(const entry_t *e)
{
    char dest[HOST_SIZE];
    int port;
    if (e->enabled>1 || !valid_text(e->url,1,sizeof(e->url)) ||
        !target_host(e->url,dest,&port) || !strcasecmp(dest,ENTRY_HOST)) return false;
    return true;
}

const char *redirect_entry(const entry_t *e, const char *host, const char *path)
{
    return e->enabled && !strcasecmp(host,ENTRY_HOST) && !strcmp(path,ENTRY_PATH) ? e->url : NULL;
}

void initial_entry(entry_t *e)
{
    *e=(entry_t){.url="https://www.sparklight.cn/",.enabled=1};
}
