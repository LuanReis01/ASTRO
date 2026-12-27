import pyarrow.parquet as pq, re, glob, io, soundfile as sf, os

os.makedirs("pos", exist_ok=True)
os.makedirs("hard", exist_ok=True)
os.makedirs("neg", exist_ok=True)
from scipy.signal import resample_poly
import math


def rd(b):
    a, r = sf.read(io.BytesIO(b), dtype="float32")
    if a.ndim > 1:
        a = a.mean(1)
    if r != 16000:
        g = math.gcd(r, 16000)
        a = resample_poly(a, 16000 // g, r // g).astype("float32")
    return a


n = 0
hrs = 0
spk = {}
for f in sorted(glob.glob("mls/*.parquet")):
    pf = pq.ParquetFile(f)
    for b in pf.iter_batches(200, columns=["audio", "transcript", "speaker_id"]):
        for au, t, s in zip(b["audio"], b["transcript"], b["speaker_id"]):
            t = t.as_py().lower()
            s = str(s.as_py())
            k = None
            if re.search(r"\bastro\b", t):
                k = "pos"
            elif re.search(r"\w*astro", t):
                k = "hard"
            elif spk.get(s, 0) < 600:
                k = "neg"
            if not k:
                continue
            a = rd(au["bytes"].as_py())
            if k == "neg":
                spk[s] = spk.get(s, 0) + len(a) / 16000
            sf.write(f"{k}/{s}_{n}.flac", a, 16000)
            open(f"{k}/{s}_{n}.txt", "w").write(t)
            n += 1
print(len(spk), sum(spk.values()) / 3600)
