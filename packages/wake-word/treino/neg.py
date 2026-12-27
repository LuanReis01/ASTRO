# embeddings de fala sem a palavra. treino/teste separados por orador (MLS) e por conjunto (FLEURS)
import feat, glob, soundfile as sf, numpy as np, random
from concurrent.futures import ProcessPoolExecutor


def one(L):
    out = []
    d = 0
    for f in L:
        x, _ = sf.read(f, dtype="float32")
        if len(x) < 16000:
            continue
        x = x / max(1e-3, np.abs(x).max()) * random.uniform(0.1, 0.95)
        d += len(x)
        out.append(feat.emb(np.concatenate([np.zeros(24000, "f4"), x])).astype("f2"))
    return out, d / 16000 / 3600


def go(L, name):
    random.Random(0).shuffle(L)
    n = 48
    with ProcessPoolExecutor(4) as ex:
        r = list(ex.map(one, [L[i::n] for i in range(n)]))
    e = [y for a, _ in r for y in a]
    np.savez("feat/" + name, e=np.concatenate(e), n=[len(y) for y in e], h=sum(h for _, h in r))
    print(name, len(e), sum(h for _, h in r), flush=True)


if __name__ == "__main__":
    N = sorted(glob.glob("neg/*.flac"))
    spk = sorted({f.split("/")[1].split("_")[0] for f in N})
    T = set(spk[::3])
    te = lambda f: f.split("/")[1].split("_")[0] in T
    go([f for f in N if te(f)], "mls_test")
    go(glob.glob("fl/test/*.wav"), "fl_test")
    go(glob.glob("fl/dev/*.wav"), "fl_dev")
    go([f for f in N if not te(f)], "mls_train")
    go(glob.glob("fl/train/*.wav"), "fl_train")
