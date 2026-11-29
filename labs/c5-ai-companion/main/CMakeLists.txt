idf_component_register(SRCS "phase0.c" "rtc.c" "cloud.c"
                       INCLUDE_DIRS "."
                       PRIV_REQUIRES esp_driver_usb_serial_jtag esp_event esp_wifi esp_netif
                                     nvs_flash esp_psram spi_flash esp_timer esp_http_client mbedtls json)
