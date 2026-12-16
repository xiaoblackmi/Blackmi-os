#pragma once
struct pbuf;
struct netif;
int gateway_ingress(struct pbuf *p, struct netif *in);
#define LWIP_HOOK_IP4_INPUT gateway_ingress
