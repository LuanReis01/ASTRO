import numpy as np, pickle, sys, glob

W = 12
P = [pickle.load(open(f, "rb")) for f in sys.argv[1:]]


def F(p, mu, sd, x):
    x = (x - mu) / sd
    x = np.concatenate([x[:, :-2], x[:, 1:-1], x[:, 2:]], -1)
    h = np.maximum(x @ p["a"] + p["ab"], 0).reshape(len(x), -1)
    h = np.maximum(h @ p["b"] + p["bb"], 0)
    return (h @ p["c"] + p["cb"])[:, 0]


def sc(fn):
    z = np.load(fn)
    e, n = z["e"].astype("f4"), z["n"]
    b = 0
    o = []
    idx = []
    ln = []
    for k in n:
        m = max(0, k - W + 1)
        idx.append(np.arange(b, b + m))
        ln.append(m)
        b += k
    I = np.concatenate(idx)
    r = []
    for i in range(0, len(I), 8192):
        x = e[I[i : i + 8192, None] + np.arange(W)]
        r.append(np.mean([F(*p, x) for p in P], 0))
    r = 1 / (1 + np.exp(-np.concatenate(r)))
    return np.split(r, np.cumsum(ln)[:-1])


def ev(s, t, H):
    c = 0
    l = -99
    r = 0
    for i, v in enumerate(s):
        r = r + 1 if v >= t else 0
        if r >= H and i - l > 25:
            c += 1
            l = i
    return c


T = (0.2, 0.3, 0.5, 0.7, 0.9)
A = {fn[8:-4]: sc(fn) for fn in sorted(glob.glob("feat/t[pr]_*.npz")) if "real" not in fn}
N = [(sc(f"feat/{d}.npz"), h) for d, h in (("mls_test", 1.95), ("fl_test", 3.24), ("fl_dev", 1.29), ("cv_test", 5.71))]
for H in (1, 2):
    print("acertos seguidos", H, "limiares", T)
    for k, s in A.items():
        print(k.ljust(24), [sum(ev(x, t, H) > 0 for x in s) for t in T], "de", len(s))
    print("falsos/h".ljust(24), [round(sum(ev(x, t, H) for S, _ in N for x in S) / sum(h for _, h in N), 1) for t in T])
