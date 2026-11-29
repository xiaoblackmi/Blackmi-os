import base64
import io
import json
import os
from pathlib import Path
import tempfile
from unittest import TestCase
from unittest.mock import patch

from c5ctl import Console, LINE_LIMIT, read_offer, save_answer

SDP = "v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n"


class Port(io.BytesIO):
    @property
    def in_waiting(self):
        return len(self.getvalue()) - self.tell()


class TransportTests(TestCase):
    def test_signal_exchange_and_exclusive_output(self):
        with tempfile.TemporaryDirectory() as temp:
            offer, answer = (Path(temp) / name for name in ("offer.json", "answer.json"))
            offer.write_text(json.dumps({"type": "offer", "sdp": SDP}))
            self.assertEqual(read_offer(offer), SDP.encode())
            wire = base64.b64encode(SDP.encode())
            save_answer(answer, wire)
            self.assertEqual(json.loads(answer.read_text()), {"type": "answer", "sdp": SDP})
            if os.name == "posix":
                self.assertEqual(answer.stat().st_mode & 0o777, 0o600)
            with self.assertRaises(FileExistsError):
                save_answer(answer, wire)

    def test_bad_or_oversize_signal_is_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            data = Path(temp) / "input"
            data.write_text(json.dumps({"type": "offer", "sdp": "v=0\n" + "x" * 8192}))
            with self.assertRaises(ValueError):
                read_offer(data)
            with self.assertRaises(ValueError):
                save_answer(data, b"not*base64")

    def test_logging_never_echoes_answer_sdp(self):
        wire = b"boot bytes\nC5< RTC state=5\r\nC5< ANSWER not-a-diagnostic\r\nC5< CLOSED\n"
        with patch("builtins.print") as output:
            self.assertEqual(Console(Port(wire)).wait(b"CLOSED", 1), b"CLOSED")
            for call in output.call_args_list:
                self.assertNotIn("not-a-diagnostic", repr(call))

    def test_overlong_input_is_dropped_until_newline(self):
        wire = b"C5< ANSWER " + b"x" * LINE_LIMIT + b"\nC5< RTC state=7\n"
        self.assertEqual(Console(Port(wire)).wait(b"RTC ", 1), b"RTC state=7")
