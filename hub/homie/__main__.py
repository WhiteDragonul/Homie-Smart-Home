"""Start the hub: python -m homie (simulated Arduino) or with HOMIE_SERIAL=/dev/ttyACM0 on the Pi."""
from __future__ import annotations

import time

from . import config
from .auth import Auth
from .automation import Automation
from .camera import Camera
from .care import Care
from .cloud import Cloud
from .homie import Homie
from .house import House
from .hub import Hub
from .link import BOOT_WAIT_S, Counter, FakeArduino, Link, open_serial
from .safety import Safety
from .security import Security
from .store import Store
from .web import create_app


def build(s: config.Settings):
    """Hub and features, in the order their listeners must run."""
    s.data_dir.mkdir(parents=True, exist_ok=True)
    store = Store(s.data_dir, s.db_key)
    if s.fake:
        # the fake board restarts its counter with the hub: no saved rx counter, or its frames look like replays
        link = Link(FakeArduino(s.hmac_key), s.hmac_key, Counter(s.data_dir / "tx_counter"))
    else:
        port = open_serial(s.serial)
        time.sleep(BOOT_WAIT_S)   # opening the port resets the Mega
        link = Link(port, s.hmac_key, Counter(s.data_dir / "tx_counter"),
                    opener=lambda: open_serial(s.serial), rx_path=s.data_dir / "rx_counter")
    hub = Hub(link, store, fake=s.fake, simulator=not s.prod)
    auth = Auth(hub)
    House(hub)
    Security(hub, auth)
    Safety(hub)
    Care(hub)
    Automation(hub)
    camera = Camera(hub)
    homie = Homie(hub, s.llm_url, s.piper, s.voice_dir)
    cloud = Cloud(hub, s)
    app = create_app(hub, auth, ui_dir=s.ui_dir, camera=camera, homie=homie, extra_hosts=s.extra_hosts,
                     on_start=cloud.start, on_stop=cloud.stop)
    return hub, app


def main():
    s = config.load()
    config.validate(s)   # stops with a clear message on a bad setup
    _, app = build(s)
    import uvicorn
    uvicorn.run(app, host=s.host, port=s.port, log_level="warning", proxy_headers=False)


if __name__ == "__main__":
    main()
