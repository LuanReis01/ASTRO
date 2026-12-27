import numpy as np, json, re, glob, random, feat, pickle, sys
from negcv import rd
from scipy.signal import fftconvolve
from concurrent.futures import ProcessPoolExecutor

W = 12
END = lambda i: (76 + 8 * i) * 160 + 352


def spans():
    M = json.load(open("cvmeta.json"))
    out = []
    for a in glob.glob("al_*.json"):
        for r in json.load(open(a)):
            t = ""
            pos = []
            for tok in r["tokens"]:
                pos.append(len(t))
                t += tok.replace("▁", " ")
            for m in re.finditer(r"\w*ast(?:ro)(s?)\b", t.lower()):
                e = m.end() - len(m.group(1))
                i0 = max(i for i, p in enumerate(pos) if p <= m.start())
                i1 = max(i for i, p in enumerate(pos) if p < e)
                ts = r["ts"]
                nx = ts[i1 + 1] if i1 + 1 < len(ts) else ts[i1] + 0.24
                en = min(nx, ts[i1] + 0.24)
                st = ts[i0]
                if en - st > 1.1 or en - st < 0.15:
                    continue
                f = r["f"]
                cv = f in M
                w = m.group()
                out.append(
                    dict(
                        f=("cvp/" if cv else "mlsp/") + f,
                        st=st,
                        en=en,
                        w=w,
                        l=M[f][0] if cv else "mls",
                        h=M[f][2] if cv else -1,
                        s=M[f][1] if cv else f.split("_")[0],
                    )
                )
                break
    return out


_N = None


def noise(nr, L, b):
    f = np.fft.rfftfreq(L, 1 / 16000)
    n = np.fft.irfft(np.fft.rfft(nr.randn(L)) / np.maximum(f, 40) ** b, L)
    return (n / n.std()).astype("f4")


def bg(rs, n):
    global _N
    if _N is None:
        _N = sorted(glob.glob("fl/train/*.wav"))
    x = rd(rs.choice(_N))
    o = rs.randrange(max(1, len(x) - n))
    x = x[o : o + n]
    return x / max(0.01, np.abs(x).max())


def aug(x, rs, nr):
    L = len(x)
    x = x / max(0.01, np.abs(x).max())
    if rs.random() < 0.35:
        t = rs.uniform(0.1, 0.5)
        h = nr.randn(int(16000 * t)) * np.exp(-6.9 * np.arange(int(16000 * t)) / (16000 * t))
        h *= rs.uniform(0.05, 0.35) / np.sqrt((h**2).sum())
        h[0] = 1
        x = fftconvolve(x, h)[:L].astype("f4")
    if rs.random() < 0.25:
        s = bg(rs, L)
        x[: len(s)] += s * rs.uniform(0.03, 0.2)
    if rs.random() < 0.3:  # equalização
        X = np.fft.rfft(x)
        f = np.linspace(0, 1, len(X))
        X *= 10 ** ((rs.uniform(-8, 8) * (f - 0.3)) / 20 * 2)
        x = np.fft.irfft(X, L).astype("f4")
    lv = rs.uniform(0.05, 0.95)
    x = x / max(0.01, np.abs(x).max()) * lv
    return np.clip(x + noise(nr, L, rs.uniform(0, 1)) * 10 ** rs.uniform(-4.2, -1.8) * lv, -1, 1)


def cut(sp, rs, iso=None):
    """devolve áudio com a palavra a acabar numa amostra conhecida"""
    x = rd(sp["f"])
    x = x / max(0.01, np.abs(x).max())
    a = int(sp["st"] * 16000)
    b = int(sp["en"] * 16000)
    own = re.match(r"astros?$", sp["w"])
    mode = rs.random() if iso is None else (0 if iso else 1)
    if mode < 0.6:
        a2 = a - 800 if own else a + int(16000 * rs.uniform(0.0, 0.1))
        a2 = max(0, a2)
        y = x[a2 : b + rs.choice([800, 1600])].copy()
        k = min(160, len(y))
        y[:k] *= np.linspace(0, 1, k)
        bb = b - a2
        pre = np.zeros(int(16000 * rs.uniform(1.7, 2.2)), "f4")
        if iso is None and rs.random() < 0.3:
            s = bg(rs, len(pre) - int(16000 * rs.uniform(0.05, 0.5)))
            pre[: len(s)] = s * rs.uniform(0.2, 1)
        post = np.zeros(int(16000 * rs.uniform(0.5, 1.1)), "f4")
        if rs.random() < 0.6:
            g = int(16000 * rs.uniform(0, 0.3))
            s = bg(rs, len(post) - g)
            post[g : g + len(s)] = s * rs.uniform(0.4, 1)
        return np.concatenate([pre, y, post]), len(pre) + bb
    lo = max(0, b - 35000)
    y = x[lo : b + 14000]
    p = max(0, 35000 - (b - lo))
    q = max(0, 14000 - (len(x) - b))
    return np.concatenate([np.zeros(p, "f4"), y, np.zeros(q, "f4")]), p + b - lo


def go(a):
    sps, seed, reps = a
    rs = random.Random(seed)
    nr = np.random.RandomState(seed)
    X = []
    Y = []
    for sp in sps:
        for _ in range(reps):
            if isinstance(sp, dict):
                x, end = cut(sp, rs)
            else:
                w = sp[0].astype("f4") / 32768
                pre = np.zeros(int(16000 * rs.uniform(1.7, 2.2)), "f4")
                post = np.zeros(16000, "f4")
                if rs.random() < 0.6:
                    g = int(16000 * rs.uniform(0, 0.3))
                    s = bg(rs, 16000 - g)
                    post[g : g + len(s)] = s * rs.uniform(0.4, 1)
                x = np.concatenate([pre, w, post])
                end = len(pre) + len(w)
            e = feat.emb(aug(x, rs, nr).astype("f4"))
            for i in range(W - 1, len(e)):
                d = (END(i) - end) / 16000
                if 0 <= d <= 0.32:
                    X.append(e[i - W + 1 : i + 1])
                    Y.append(1)
                elif (d < -0.4 or d > 1.05) and rs.random() < 0.25:
                    X.append(e[i - W + 1 : i + 1])
                    Y.append(0)
    return np.array(X, "f2").reshape(-1, W, 96), np.array(Y, "i1")


def ts(a):
    sp, iso, seed = a
    rs = random.Random(seed)
    x, _ = cut(sp, rs, iso)
    x = x / np.abs(x).max() * 0.4
    return feat.emb(
        np.concatenate([np.zeros(16000, "f4"), x + noise(np.random.RandomState(seed), len(x), 0.5) * 0.001]).astype("f4")
    ).astype("f2")


if __name__ == "__main__":
    S = spans()
    te = [s for s in S if s["l"] == "pt" and s["h"] % 2 == 0]
    tm = [s for s in S if s["l"] == "mls" and s["w"].strip() == "astro"]
    mspk = {s["s"] for s in tm}
    tr = [s for s in S if s["l"] in ("es", "gl") or (s["l"] == "pt" and s["h"] % 2)]
    tr = [s for s in tr if s["s"] not in {t["s"] for t in te}]
    from collections import Counter

    c = Counter()
    random.Random(0).shuffle(tr)
    tr2 = []
    for s in tr:
        c[s["s"]] += 1
        if c[s["s"]] <= 12:
            tr2.append(s)
    print(
        "treino",
        len(tr2),
        "oradores",
        len(c),
        "próprios",
        sum(s["w"].strip() == "astro" for s in tr2),
        "teste pt",
        len(te),
        len({t["s"] for t in te}),
        "mls",
        len(tm),
        flush=True,
    )
    json.dump([te, tm], open("tests.json", "w"))
    D = [(w, l) for w, l, *_ in pickle.load(open("syn/words2.pkl", "rb"))]
    with ProcessPoolExecutor(4) as ex:
        for nm, L in (("pt", te), ("mls", tm)):
            for iso in (0, 1):
                E = list(ex.map(ts, [(s, iso, i) for i, s in enumerate(L)]))
                np.savez(f"feat/tr_{nm}_{'isolado' if iso else 'na_frase'}", e=np.concatenate(E), n=[len(e) for e in E])
        r = list(ex.map(go, [(tr2[i::32], i, int(sys.argv[1])) for i in range(32)] + [(D[i::16], 100 + i, 1) for i in range(16)]))
    X = np.concatenate([a for a, _ in r])
    Y = np.concatenate([b for _, b in r])
    np.savez("feat/real12", X=X, Y=Y)
    print(X.shape, Y.sum())
