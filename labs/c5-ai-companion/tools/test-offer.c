#include <assert.h>
#include <stdio.h>
#include "lab.h"

#define FINGERPRINT "a=fingerprint:sha-256 " \
    "AB:CD:12:34:AB:CD:12:34:AB:CD:12:34:AB:CD:12:34:" \
    "AB:CD:12:34:AB:CD:12:34:AB:CD:12:34:AB:CD:12:34\r\n"
#define MEDIA "m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n"
#define HOST "a=candidate:1 1 udp 123 192.0.2.4 7000 typ host\r\n"

int main(void)
{
    assert(lab_valid_offer("v=0\r\n" MEDIA FINGERPRINT HOST));
    assert(lab_valid_offer("v=0\n" MEDIA FINGERPRINT "a=candidate:1 1 udp 123 mock.local 7000 typ host\n"));
    assert(!lab_valid_offer("v=0\r\n" MEDIA FINGERPRINT "a=candidate:1 1 udp 123 192.0.2.4 7000 typ relay\n"));
    assert(!lab_valid_offer("v=0\r\n" MEDIA FINGERPRINT HOST "m=audio 9 UDP/TLS/RTP/SAVPF 0\r\n"));
    assert(!lab_valid_offer("v=0\r\n" MEDIA "a=fingerprint:sha-256 AB\r\n" HOST));
    assert(!lab_valid_offer("v=0\r\n" MEDIA FINGERPRINT));
    puts("SDP validation: 6 fixtures passed");
}
