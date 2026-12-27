import numpy as np, json, glob, onnxruntime as o, feat, soundfile as sf, os
from concurrent.futures import ProcessPoolExecutor

S = None


def pr(x):
    global S
    if S is None:
        so = o.SessionOptions()
        so.intra_op_num_threads = 1
        S = o.InferenceSession("../../openclaw-web/models/astro.onnx", so)
    e = feat.emb(x.astype("f4")).astype("f4")
    w = np.lib.stride_tricks.sliding_window_view(e, 12, 0).transpose(0, 2, 1)
    p = S.run(None, {"input": w})[0]
    return np.minimum(p[1:], p[:-1])


def fa(f):
    x, _ = sf.read(f, dtype="float32")
    x = x / max(1e-3, np.abs(x).max()) * 0.5
    y = np.concatenate([np.zeros(24000, "f4"), x, np.zeros(16000, "f4")])
    m = pr(y)
    out = []
    l = -99
    for i in np.where(m >= 0.2)[0]:
        if i - l > 25:
            end = (76 + 8 * (i + 12)) * 160 + 352
            n = f"fa/{os.path.basename(f)[:-4]}_{i}.wav"
            sf.write(n, y[max(0, end - 32000) : end + 64000], 16000)
            out.append((os.path.basename(n), float(m[i : i + 4].max())))
            l = i
    return len(x) / 57.6e6, out


def po(f):
    x, _ = sf.read(f, dtype="float32")
    return os.path.basename(f), float(pr(x).max())


if __name__ == "__main__":
    with ProcessPoolExecutor(4) as ex:
        P = dict(ex.map(po, sorted(glob.glob("tpw/*.wav"))))
        R = list(ex.map(fa, sorted(glob.glob("fl/test/*.wav") + glob.glob("fl/dev/*.wav")), chunksize=8))
    json.dump(dict(P=P, h=sum(h for h, _ in R), F=dict(q for _, l in R for q in l)), open("e2e.json", "w"))
    print(sum(h for h, _ in R), sum(len(l) for _, l in R))
