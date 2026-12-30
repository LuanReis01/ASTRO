"""Troca só a Internet: o Smart Life e a Amazon são falsos, o Home Assistant e as suas integrações são os reais.

Entra por PYTHONPATH. Os pedidos ficam em pedidos.jsonl, para os testes os lerem.
"""

import json
import os
import pathlib
import threading
import time

FILE = pathlib.Path(os.environ.get("ASTRO_CASA_PEDIDOS", "/config/pedidos.jsonl"))


NEW = FILE.with_name("aparelhos-novos.json")
# Como NEW, mas o Smart Life avisa logo, como faz a sério.
PAIRED = FILE.with_name("aparelhos-emparelhados.json")


def note(**what):
    with FILE.open("a") as out:
        out.write(json.dumps(what) + "\n")


def tuya():
    import tuya_sharing
    from tuya_sharing import CustomerDevice, LoginControl, Manager
    from tuya_sharing.device import DeviceFunction, DeviceStatusRange

    points = {
        "switch_led": ("Boolean", "{}", False),
        "work_mode": ("Enum", '{"range":["white","colour","scene","music"]}', "white"),
        "bright_value_v2": ("Integer", '{"min":10,"max":1000,"scale":0,"step":1}', 1000),
        "temp_value_v2": ("Integer", '{"min":0,"max":1000,"scale":0,"step":1}', 0),
        "colour_data_v2": ("Json", '{"h":{"min":0,"scale":0,"unit":"","max":360,"step":1},"s":{"min":0,"scale":0,"unit":"","max":1000,"step":1},"v":{"min":0,"scale":0,"unit":"","max":1000,"step":1}}', '{"h":0,"s":1000,"v":1000}'),
    }

    def device(id, name, online, category="dj", points=points):
        return CustomerDevice(
            id=id, name=name, local_key="", category=category, product_id="falso", product_name="Aparelho falso", sub=False,
            uuid=id, asset_id="", online=online, icon="", ip="", time_zone="+00:00", active_time=0, create_time=0,
            update_time=0, set_up=False, support_local=False, local_strategy={},
            status={code: value for code, (_, _, value) in points.items()},
            function={code: DeviceFunction(code=code, desc="", name=code, type=kind, values=values) for code, (kind, values, _) in points.items()},
            status_range={code: DeviceStatusRange(code=code, type=kind, values=values, report_type=None) for code, (kind, values, _) in points.items()},
        )

    def qr_code(self, client, schema, user_code):
        note(service="smartlife", user_code=user_code)
        if user_code != "teste12":
            return {"success": False, "code": 1106, "msg": "permission deny"}
        return {"success": True, "result": {"qrcode": "codigo-falso"}}

    scans = []

    def login_result(self, token, client, user_code):
        # Da primeira vez, como se a pessoa carregasse em Enter sem ler o código.
        scans.append(token)
        if len(scans) == 1:
            return False, {"code": 0, "msg": "not scanned"}
        return True, {"t": 0, "uid": "u", "expire_time": 7200, "access_token": "a", "refresh_token": "r",
                      "terminal_id": "t", "endpoint": "https://smartlife.invalid", "username": "luan"}

    def extra():
        # Como se a pessoa os tivesse acabado de juntar no Smart Life.
        found = [(name, name, category) for name, category in json.loads(NEW.read_text())] if NEW.exists() else []
        found += json.loads(PAIRED.read_text()) if PAIRED.exists() else []
        # "sp" é uma câmera. "record_switch" diz se está a gravar.
        kinds = {"dj": points, "cz": {"switch_1": points["switch_led"]}, "sp": {"record_switch": ("Boolean", "{}", True)}}
        return {f"novo-{id}": device(f"novo-{id}", name, True, category, kinds.get(category, {})) for id, name, category in found}

    def update(self):
        self.device_map.clear()
        for one in [device("lamp1", "Luz do quarto", True), device("lamp2", "Luz desligada da tomada", False), *extra().values()]:
            self.device_map[one.id] = one

    class Quiet:
        def __getattr__(self, name):
            return lambda *args, **kwargs: None

    def listen(self):
        """O aviso de um aparelho acabado de emparelhar, pelo caminho verdadeiro da biblioteca."""
        self.mq = Quiet()

        def look():
            while self.device_listeners:
                for id, _, _ in json.loads(PAIRED.read_text()) if PAIRED.exists() else []:
                    if f"novo-{id}" not in self.device_map:
                        self._on_device_other(f"novo-{id}", "bindUser", {})
                time.sleep(1)

        threading.Thread(target=look, daemon=True).start()

    def send(self, device_id, commands):
        note(service="smartlife", device=device_id, commands=commands)
        # A lâmpada verdadeira confirma pouco depois, por outro caminho.
        threading.Timer(0.3, lambda: self._on_device_report(device_id, commands)).start()

    def stream(self, device_id, kind):
        # Em vez do endereço da transmissão, uma imagem fixa: o ffmpeg verdadeiro tira dela o fotograma.
        note(service="smartlife", stream=device_id)
        return "/falso/camera.png"

    Manager.get_device_stream_allocate = stream
    LoginControl.qr_code, LoginControl.login_result = qr_code, login_result
    Manager.update_device_cache, Manager.send_commands = update, send
    Manager.refresh_mq = listen
    Manager._update_device_list_info_cache = lambda self, ids: self.device_map.update({id: one for id, one in extra().items() if id in ids})
    Manager.unload = lambda self: note(service="smartlife", revoked=True)


def alexa():
    from aioamazondevices import api, structures
    from aioamazondevices.exceptions import CannotAuthenticate
    from aioamazondevices.login import AmazonLogin

    Echo, Device = api.AmazonEchoApi, structures.AmazonDevice
    echo = {name: False for name in Device.__dataclass_fields__} | {
        "account_name": "Echo do quarto", "capabilities": ["AUDIO_PLAYER"], "device_family": "ECHO", "device_type": "X",
        "primary_display_category": "ALEXA_VOICE_ENABLED", "device_owner_customer_id": "c", "device_cluster_members": {"ECHO1": None},
        "parent_clusters": [], "online": True, "serial_number": "ECHO1", "manufacturer": None, "model": "Echo", "software_version": None,
        "hardware_version": None, "entity_id": None, "endpoint_id": None, "communication_settings": {}, "voice_control_supported": True,
        "network_info": None, "features": {}, "unsupported_features": {},
    }

    async def interactive(self, code):
        note(service="amazon", code=code)
        if code != "123456":
            raise CannotAuthenticate("codigo errado")
        return {"customer_info": {"user_id": "u"}, "device_info": {"device_serial_number": "0" * 32},
                "site": "https://www.amazon.com.br"}

    async def nothing(self, *args, **kwargs):
        return {}

    async def devices(self):
        return {"ECHO1": Device(**echo)}

    def sender(kind):
        async def send(self, device, text, *args, **kwargs):
            note(service="amazon", device=device.serial_number, kind=kind, text=text)
        return send

    AmazonLogin.login_mode_interactive, AmazonLogin.login_mode_stored_data = interactive, nothing
    Echo.get_devices_data = devices
    Echo.call_alexa_speak = sender("speak")
    Echo.call_alexa_announcement = sender("announce")
    Echo.call_alexa_text_command = sender("command")
    # Uma rotina feita na aplicação Alexa.
    Echo.routines = property(lambda self: ["Hora do café"])

    async def routine(self, name, *args, **kwargs):
        note(service="amazon", kind="routine", text=name)

    Echo.call_routine = routine
    for name in ("update_routines", "start_http2_processing", "stop_http2_processing", "sync_media_state", "sync_history_state", "sync_notifications", "sync_dnd_state"):
        setattr(Echo, name, nothing)


try:
    import homeassistant  # noqa: F401  Tem de ser o primeiro: prepara as bibliotecas de rede.

    tuya()
    alexa()
except ImportError:
    pass  # Os programas auxiliares da imagem correm sem estas bibliotecas.
