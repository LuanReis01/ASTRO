import train2 as t, glob, json, re, numpy as np
from concurrent.futures import ProcessPoolExecutor

S = []
for a in glob.glob("ph_*.json"):
    for r in json.load(open(a)):
        s = ""
        pos = []
        for k in r["tokens"]:
            pos.append(len(s))
            s += k.replace("▁", " ")
        m = re.search(r"\b[a-z]?astro\b", s.lower())
        if not m:
            continue
        i0 = max(i for i, p in enumerate(pos) if p <= m.start())
        i1 = max(i for i, p in enumerate(pos) if p < m.end())
        ts = r["ts"]
        en = min(ts[i1 + 1] if i1 + 1 < len(ts) else 9e9, ts[i1] + 0.24)
        S.append(dict(f="phr/" + r["f"], st=ts[i0], en=en, w="astro"))
print(len(S))
if __name__ == "__main__":
    with ProcessPoolExecutor(4) as ex:
        r = list(ex.map(t.go, [(S[i::12], 900 + i, 10) for i in range(12)]))
    X = np.concatenate([a for a, _ in r])
    Y = np.concatenate([b for _, b in r])
    np.savez("feat/phr12", X=X, Y=Y)
    print(X.shape, Y.sum())
