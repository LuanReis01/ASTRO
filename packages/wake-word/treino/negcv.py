import json, numpy as np, feat, random, math, soundfile as sf
from concurrent.futures import ProcessPoolExecutor
from scipy.signal import resample_poly


def rd(f):
    x, r = sf.read(f, dtype="float32")
    x = x.mean(1) if x.ndim > 1 else x
    if r != 16000:
        g = math.gcd(r, 16000)
        x = resample_poly(x, 16000 // g, r // g).astype("f4")
    return x


def one(L):
    out = []
    d = 0
    for f in L:
        try:
            x = rd(f)
        except Exception:
            continue
        if len(x) < 8000:
            continue
        x = x / max(1e-3, np.abs(x).max()) * random.uniform(0.1, 0.95)
        d += len(x)
        out.append(feat.emb(np.concatenate([np.zeros(24000, "f4"), x])).astype("f2"))
    return out, d / 57.6e6


def go(L, name):
    random.Random(0).shuffle(L)
    with ProcessPoolExecutor(3) as ex:
        r = list(ex.map(one, [L[i::48] for i in range(48)]))
    e = [y for a, _ in r for y in a]
    np.savez("feat/" + name, e=np.concatenate(e), n=[len(y) for y in e], h=sum(h for _, h in r))
    print(name, len(e), sum(h for _, h in r), flush=True)


if __name__ == "__main__":
    import glob, os

    M = json.load(open("cvmeta.json"))
    L = glob.glob("cvn/*")
    h = lambda f: M[os.path.basename(f)][2]
    go([f for f in L if h(f) % 2 == 0], "cv_test")
    go([f for f in L if h(f) % 2], "cv_train")
