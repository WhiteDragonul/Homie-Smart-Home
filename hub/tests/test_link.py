import pytest

from homie.link import Counter, FakeArduino, Link, LinkError, sign, verify

KEY = b"test-key"


def test_sign_verify_roundtrip():
    msg = {"ctr": 1, "evt": "heartbeat"}
    assert verify(sign(msg, KEY), KEY) == msg


def test_tampered_frame_is_rejected():
    line = sign({"ctr": 1, "evt": "gas", "level": 100}, KEY).replace(b"100", b"999")
    with pytest.raises(LinkError) as e:
        verify(line, KEY)
    assert e.value.err == "bad_mac"


def test_wrong_key_is_rejected():
    with pytest.raises(LinkError):
        verify(sign({"ctr": 1}, KEY), b"other")


class Port:
    def __init__(self, lines):
        self.lines = list(lines)

    def readline(self):
        return self.lines.pop(0) if self.lines else b""

    def write(self, data):
        return len(data)


def test_replayed_counter_is_rejected(tmp_path):
    frame = sign({"ctr": 5, "evt": "heartbeat"}, KEY)
    link = Link(Port([frame, frame]), KEY, Counter(tmp_path / "ctr"))
    assert link.read()["ctr"] == 5
    with pytest.raises(LinkError) as e:
        link.read()
    assert e.value.err == "replay"


def test_counter_survives_restart(tmp_path):
    a = Counter(tmp_path / "ctr")
    first = [a.next() for _ in range(3)]
    b = Counter(tmp_path / "ctr")
    assert b.next() > first[-1]


def test_fake_arduino_answers_signed(tmp_path):
    fake = FakeArduino(KEY)
    link = Link(fake, KEY, Counter(tmp_path / "ctr"))
    link.send("ping")
    msgs = [m for m in (link.read() for _ in range(5)) if m]
    assert msgs and all("ctr" in m for m in msgs)
