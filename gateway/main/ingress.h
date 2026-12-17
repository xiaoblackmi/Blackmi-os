#pragma once
struct pbuf;
struct netif;
int gateway_ingress(struct pbuf *p, struct netif *in);
#define LWIP_HOOK_IP4_INPUT gateway_ingress
void gateway_dns_option(struct netif *in, unsigned kind, unsigned char **end);
#define LWIP_HOOK_DHCPS_POST_APPEND_OPTS(netif, server, kind, end) gateway_dns_option(netif,kind,end);
