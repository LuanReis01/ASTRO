"""O Pokka Mini, sempre carregado: diz o texto de cada pedido e entrega o som à medida que o cria.

Só usa a parte nativa do Pokka e o NumPy, sem instalar mais nada. Responde a
POST /tts com `text`, e volta um WAV sem duração escrita.

Uso: python3 pokka.py PASTA_DOS_PROGRAMAS PASTA_DO_MODELO VOZ.npy
"""

import struct
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs

programs, model, voice = sys.argv[1:]
sys.path[:0] = [programs, f"{programs}/pokka"]

import numpy as np  # noqa: E402
import _native as pokka  # noqa: E402

RATE = 24_000
LANGUAGE = ("pt", "pt-BR")
# Os valores com que o Pokka corre por omissão.
SEED = 470
MAX_TOKENS = 280
MIN_TOKENS = 25
PAUSE = 0.22
PARAGRAPH = 0.45
MAX_PAUSE = 0.6
FADE = 120
FRAMES = 4

engine = pokka.PokkaEngine(model, load_frontend=True, backend="cpu", q8_flow=True)
latents = np.ascontiguousarray(np.load(voice), dtype=np.float32)


def sound(text):
    """As frases, uma a uma, sem silêncios a mais e com uma pausa entre elas."""
    known = {}

    def encode(part):
        if part not in known:
            known[part] = engine.encode(part, *LANGUAGE)
        return known[part]

    chunks = pokka.split_text_chunks(
        text, encode, max_tokens=MAX_TOKENS, split_by_sentence=True, min_tokens_per_chunk=MIN_TOKENS, spans=False
    )
    for index, chunk in enumerate(chunks):
        tokens = encode(chunk.text)
        trimmer = pokka.Trimmer(FADE, max_pause_seconds=MAX_PAUSE)
        for pcm in engine.stream_with_latents(
            tokens,
            latents,
            chunk_frames=FRAMES,
            seed=SEED + index,
            max_steps=pokka.default_chunk_max_steps(len(tokens)),
            max_silence_samples=pokka.short_chunk_silence_samples(chunk.text, len(tokens)),
        ):
            pcm = trimmer.push(np.ascontiguousarray(pcm, dtype=np.float32))
            if pcm is not None and len(pcm):
                yield pcm
        tail = trimmer.finish()
        if tail is not None and len(tail):
            yield tail
        if index + 1 < len(chunks):
            yield np.zeros(round((PARAGRAPH if chunk.paragraph_end else PAUSE) * RATE), dtype=np.float32)


def header():
    size = 0xFFFFFFFF
    return struct.pack(
        "<4sI4s4sIHHIIHH4sI", b"RIFF", size, b"WAVE", b"fmt ", 16, 1, 1, RATE, RATE * 2, 2, 16, b"data", size
    )


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("content-length", 0))).decode("utf-8")
        text = parse_qs(body).get("text", [""])[0].strip()
        if self.path != "/tts" or not text:
            self.send_error(400)
            return
        self.send_response(200)
        self.send_header("content-type", "audio/wav")
        self.end_headers()
        try:
            self.wfile.write(header())
            for pcm in sound(text):
                self.wfile.write((np.clip(pcm, -1, 1) * 32767).astype("<i2").tobytes())
        except (BrokenPipeError, ConnectionResetError):
            # A pessoa falou por cima: o resto da frase já não é preciso.
            pass

    def log_message(self, *_):
        # O que se diz não fica escrito em lado nenhum.
        pass


server = HTTPServer(("127.0.0.1", 0), Handler)
print(f"running on http://127.0.0.1:{server.server_port}", flush=True)
server.serve_forever()
