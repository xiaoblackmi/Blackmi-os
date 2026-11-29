#!/usr/bin/env python3
"""Run Phase 0 through a trusted, directly attached USB serial console."""
import argparse
import base64
from collections import deque
import getpass
import json
import os
from pathlib import Path
import sys
import time
import warnings

SDP_LIMIT = 8192
LINE_LIMIT = 4 * ((SDP_LIMIT + 2) // 3) + 64
PREFIX = b"C5< "


def read_offer(path):
    with path.open("rb") as source:
        data = source.read(SDP_LIMIT * 4 + 1)
    if len(data) > SDP_LIMIT * 4:
        raise ValueError("offer.json exceeds size limit")
    try:
        offer = json.loads(data)
    except (ValueError, UnicodeError):
        raise ValueError("offer.json is invalid") from None
    if not isinstance(offer, dict) or offer.get("type") != "offer" or not isinstance(offer.get("sdp"), str):
        raise ValueError("offer.json needs type=offer plus SDP")
    return validated_signal(offer["sdp"])


def validated_signal(sdp):
    if not sdp.startswith(("v=0\r\n", "v=0\n")) or any(not (32 <= ord(c) <= 126 or c in "\r\n") for c in sdp):
        raise ValueError("invalid SDP encoding")
    result = sdp.encode("ascii")
    if len(result) > SDP_LIMIT:
        raise ValueError("SDP too long")
    return result


def save_answer(path, data):
    try:
        sdp = base64.b64decode(data, validate=True).decode("ascii")
    except (ValueError, UnicodeError):
        raise ValueError("invalid SDP answer encoding") from None
    validated_signal(sdp)
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8") as out:
        json.dump({"type": "answer", "sdp": sdp}, out, separators=(",", ":"))


class Console:
    def __init__(self, port):
        self.port = port
        self.line = bytearray()
        self.overflow = False
        self.pending = deque()

    def send(self, command, encoded=None):
        end = b"" if encoded is None else b" " + base64.b64encode(encoded)
        data = b"C5> " + command + end + b"\n"
        for i in range(0, len(data), 256):
            self.port.write(data[i:i + 256])
            if len(data) > 256:
                time.sleep(.01)
        self.port.flush()

    def read(self):
        if self.pending:
            return self.pending.popleft()
        for byte in self.port.read(min(self.port.in_waiting or 1, 4096)):
            if byte == 10:
                if not self.overflow and self.line.startswith(PREFIX):
                    self.pending.append(bytes(self.line[len(PREFIX):]).rstrip(b"\r"))
                self.line.clear()
                self.overflow = False
            elif len(self.line) < LINE_LIMIT and not self.overflow:
                self.line.append(byte)
            else:
                self.line.clear()
                self.overflow = True
        return self.pending.popleft() if self.pending else b""

    def wait(self, marker, timeout):
        until = time.monotonic() + timeout
        while time.monotonic() < until:
            line = self.read()
            if line.startswith(b"ANSWER "):
                if marker == b"ANSWER ":
                    return line[len(marker):]
                continue
            if line:
                print(line.decode("ascii", errors="replace"), flush=True)
            if line.startswith(b"ERROR "):
                raise RuntimeError("firmware rejected command")
            if line.startswith(marker):
                return line
        raise TimeoutError("no matching firmware response on USB")


def credentials(prompt):
    if not sys.stdin.isatty():
        raise ValueError("credentials require an interactive terminal")
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        return getpass.getpass(prompt)


def run(console, args):
    if args.action == "wifi":
        name = input("Authorized Wi-Fi SSID: ")
        password = credentials("Wi-Fi password: ")
        if not 1 <= len(name.encode()) <= 32 or not 8 <= len(password.encode()) <= 63 or any(ord(c) < 32 for c in name + password):
            raise ValueError("expected a WPA2 SSID and an 8–63 byte passphrase")
        encoded = json.dumps({"ssid": name, "password": password}, ensure_ascii=False).encode()
        console.send(b"WIFI", encoded)
        result = console.wait(b"WIFI ", 8)
        if result != b"WIFI requested=ESP_OK":
            raise RuntimeError("STA connection could not start")
        end = time.monotonic() + 25
        while time.monotonic() < end:
            console.send(b"STATUS")
            if b"online=1" in console.wait(b"STATUS ", 4):
                return
            time.sleep(1)
        raise TimeoutError("Wi-Fi did not receive an IPv4 address")
    if args.action in {"tls", "text"}:
        secret = credentials("DeepSeek API key: ").encode("ascii") if args.action == "text" else None
        if secret is not None and (not 8 <= len(secret) <= 200 or any(c < 33 or c > 126 for c in secret)):
            raise ValueError("invalid API key format")
        console.send(b"TIME " + str(int(time.time())).encode())
        if console.wait(b"TIME ", 4) != b"TIME ok=1":
            raise RuntimeError("firmware rejected workstation UTC time")
        marker = args.action.upper().encode()
        console.send(marker, secret)
        result = console.wait(marker + b" ", 35)
        console.wait(b"HEAP stage=after_", 3)
        passed = b"rc=ESP_OK " in result and b"verify_flags=0 " in result and b"overflow=0 " in result
        if args.action == "text":
            passed = passed and b"http=200 " in result and b"pong=1" in result
        else:
            passed = passed and (b"http=401 " in result or b"http=200 " in result)
        if not passed:
            raise RuntimeError("probe did not meet pass criteria; use the recorded metrics")
        return
    if args.action == "rtc":
        if args.answer.exists():
            raise ValueError("choose a new private output path for answer.json")
        console.send(b"RTC", read_offer(args.offer))
        try:
            data = console.wait(b"ANSWER ", 25)
            save_answer(args.answer, data)
            print("Answer file written. Import on the PAD; keep this terminal open. Ctrl+C closes the test.")
            console.wait(b"RTC ended=", 1860)
        except KeyboardInterrupt:
            return
        finally:
            try:
                console.send(b"CLOSE")
                console.wait(b"CLOSED", 5)
            except (OSError, RuntimeError):
                print("No USB close acknowledgement. The peer also has an inactivity timeout.", file=sys.stderr)
        return
    command = args.action.upper().encode()
    marker = {b"CLEAR": b"CLEARED", b"CLOSE": b"CLOSED"}.get(command, command + b" ")
    console.send(command)
    console.wait(marker, 6)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", required=True, help="C5 native USB Serial/JTAG port")
    actions = parser.add_subparsers(dest="action", required=True)
    for name in ("hw", "wifi", "status", "tls", "text", "close", "clear"):
        actions.add_parser(name)
    rtc = actions.add_parser("rtc")
    rtc.add_argument("offer", type=Path)
    rtc.add_argument("answer", type=Path)
    args = parser.parse_args()
    import serial
    try:
        port = serial.Serial(port=None, baudrate=115200, timeout=.15, write_timeout=2)
        port.dtr = False
        port.rts = False
        port.port = args.port
        with port:
            time.sleep(.2)
            run(Console(port), args)
    except UnicodeError:
        parser.exit(1, "Invalid credential encoding. API keys must use ASCII.\n")
    except (OSError, ValueError, RuntimeError, getpass.GetPassWarning) as exc:
        parser.exit(1, f"{exc}\n")
    except KeyboardInterrupt:
        parser.exit(130)


if __name__ == "__main__":
    main()
