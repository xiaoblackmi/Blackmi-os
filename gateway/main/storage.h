#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
// Backend must validate the complete stored length before reading.
typedef enum { MISSING, PRESENT, BROKEN, IO_ERROR } record_state_t;
typedef record_state_t (*reader_t)(const char *,void *,size_t);
typedef bool (*writer_t)(const char *,const void *,size_t);
typedef struct {
    uint32_t seq,crc;
    unsigned char payload[];
} record_t;
typedef struct {
    reader_t read;
    writer_t write;
    record_t *scratch;
    size_t cap;
} journal_t;
typedef struct { uint32_t seq; bool bad, degraded; } slot_t;
record_state_t journal_load(journal_t *,slot_t *,const char *,void *,size_t);
bool journal_save(journal_t *,slot_t *,const char *,const void *,size_t);
