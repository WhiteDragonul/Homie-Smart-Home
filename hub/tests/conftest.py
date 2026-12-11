import pytest
from fastapi.testclient import TestClient

from homie import config
from homie.__main__ import build

PW = "Tz9#mQ4!vLp2wK"


@pytest.fixture
def house(tmp_path):
    """A full hub with the simulated Arduino. Yields (hub, touchscreen client, other client)."""
    s = config.load({"HOMIE_DATA": str(tmp_path), "HOMIE_UI": str(tmp_path / "no-ui")})
    hub, app = build(s)
    with TestClient(app, base_url="http://localhost", client=("127.0.0.1", 50000)) as screen, \
            TestClient(app, base_url="http://localhost", client=("192.168.1.20", 50000)) as laptop:
        yield hub, screen, laptop


def setup_account(screen):
    r = screen.post("/api/auth/register", json={"email": "ana@example.com", "name": "Ana",
                                                "password": PW, "password2": PW})
    assert r.status_code == 200, r.text
    return r.json()
