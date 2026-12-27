"""Cria personal.bin, com que a página aprende uma voz: fit.py e as características de treino têm de já existir."""

import sys
import numpy as np

W, D = 12, 96
FRAMES = 15_000
LIMIT = 6
rng = np.random.default_rng(0)

E, N = [], []
for name in ("mls_train", "fl_train", "cv_train"):
    z = np.load(f"feat/{name}.npz")
    E.append(z["e"].astype("f4"))
    N.append(z["n"])
E, N = np.concatenate(E), np.concatenate(N)
start = np.r_[0, np.cumsum(N)[:-1]]
mu, sd = E.mean(0), E.std(0) + 1e-3
E = (E - mu) / sd
I = np.concatenate([np.arange(s, s + n - W + 1) for s, n in zip(start, N) if n >= W])

# Como varia a fala sem a palavra: ao longo do tempo (T) e entre características (S).
X = E[rng.choice(I, 20_000, False)[:, None] + np.arange(W)]
mean = X.mean((0, 1))
X = X - mean
S = np.einsum("nta,ntb->ab", X, X, optimize=True) / len(X) / W
for _ in range(5):
    T = np.einsum("nta,ab,nsb->ts", X, np.linalg.inv(S), X, optimize=True) / len(X) / D
    S = np.einsum("nta,ts,nsb->ab", X, np.linalg.inv(T), X, optimize=True) / len(X) / W
smooth = lambda C: np.linalg.inv(C + 0.1 * np.eye(len(C)) * np.trace(C) / len(C))

# Cerca de 20 minutos de fala ao acaso, para acertar o limiar.
frames = []
for u in rng.permutation(len(N)):
    frames.append(E[start[u] : start[u] + N[u]])
    if sum(map(len, frames)) >= FRAMES:
        break
frames = np.concatenate(frames)[:FRAMES]
with open(sys.argv[1], "wb") as out:
    for a in (mu, sd, mean, T, S, smooth(T), smooth(S)):
        out.write(np.asarray(a, "<f4").tobytes())
    out.write(np.clip(np.round(frames / LIMIT * 127), -127, 127).astype("i1").tobytes())
