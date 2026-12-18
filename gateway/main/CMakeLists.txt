idf_component_register(SRCS "gateway.c" "storage.c" "web.c" "probe.c" "policy.c" "dns.c"
    PRIV_REQUIRES esp_wifi esp_netif nvs_flash esp_timer esp_http_server json esp_psram bootloader_support lwip
    EMBED_TXTFILES admin.html)
idf_component_get_property(lwip lwip COMPONENT_LIB)
target_compile_options(${lwip} PRIVATE "-I${PROJECT_DIR}/main")
target_compile_definitions(${lwip} PRIVATE "-DESP_IDF_LWIP_HOOK_FILENAME=\"ingress.h\"")
