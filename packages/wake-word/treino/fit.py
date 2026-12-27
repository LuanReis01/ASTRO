import numpy as np, jax, jax.numpy as jnp, optax, sys, pickle

W = 12
rng = np.random.default_rng(int(sys.argv[1]) if len(sys.argv) > 1 else 0)


def L(f):
    z = np.load(f)
    return z["e"], z["n"]


def win(e, n):
    o = []
    b = 0
    for k in n:
        if k >= W:
            o.append(np.arange(b, b + k - W + 1))
        b += k
    return np.concatenate(o)


Z = [np.load(f"feat/{q}12{r}.npz") for q, r in (("real", "_a"), ("real", ""), ("phr", ""))]
X = np.concatenate([z["X"] for z in Z])
Y = np.concatenate([z["Y"] for z in Z])
Xp = np.concatenate([X[Y == 1], np.repeat(Z[2]["X"][Z[2]["Y"] == 1], 2, 0)])
Xn = X[Y == 0]
NE = []
NI = []
off = 0
for f in ("feat/mls_train.npz", "feat/fl_train.npz", "feat/cv_train.npz"):
    e, n = L(f)
    NE.append(e)
    NI.append(win(e, n) + off)
    off += len(e)
NE = np.concatenate(NE)
NI = np.concatenate(NI)
print("pos", len(Xp), "neg sint", len(Xn), "neg fala", len(NI))
mu = NE.mean(0, dtype="f8").astype("f4")
sd = NE.std(0, dtype="f4") + 1e-3
H = 64


def init(k):
    ks = jax.random.split(k, 4)
    g = lambda k, a, b: jax.random.normal(k, (a, b)) * np.sqrt(2 / a)
    return dict(a=g(ks[0], 96 * 3, H), ab=jnp.zeros(H), b=g(ks[1], H * (W - 2), 64), bb=jnp.zeros(64), c=g(ks[2], 64, 1), cb=jnp.zeros(1))


def f(p, x, k=None):
    x = (x - mu) / sd
    x = jnp.concatenate([x[:, :-2], x[:, 1:-1], x[:, 2:]], -1)
    h = jax.nn.relu(x @ p["a"] + p["ab"])
    if k is not None:
        k1, k2 = jax.random.split(k)
        h = h * jax.random.bernoulli(k1, 0.8, h.shape) / 0.8
    h = h.reshape(len(h), -1)
    h = jax.nn.relu(h @ p["b"] + p["bb"])
    if k is not None:
        h = h * jax.random.bernoulli(k2, 0.7, h.shape) / 0.7
    return (h @ p["c"] + p["cb"])[:, 0]


def loss(p, x, y, k):
    l = f(p, x, k)
    w = jnp.where(y > 0, 1.0, 1.5)
    return (w * optax.sigmoid_binary_cross_entropy(l, y * 0.98 + 0.01)).mean()


N = 9000
opt = optax.adamw(optax.warmup_cosine_decay_schedule(0, 2e-3, 300, N, 1e-5), weight_decay=1e-2)


@jax.jit
def step(p, o, x, y, k):
    v, g = jax.value_and_grad(loss)(p, x, y, k)
    u, o = opt.update(g, o, p)
    return optax.apply_updates(p, u), o, v


F = jax.jit(f)
key = jax.random.PRNGKey(0)
p = init(key)
o = opt.init(p)
hard = np.zeros((0, W, 96), "f4")
get = lambda i: NE[i[:, None] + np.arange(W)].astype("f4")
for it in range(N):
    key, k = jax.random.split(key)
    if it in (1500, 3000, 4500, 6000, 7500):
        sc = np.concatenate([np.asarray(F(p, get(NI[i : i + 8192]))) for i in range(0, len(NI), 8192)])
        hi = NI[np.argsort(-sc)[:6000]]
        print(it, "fala>0:", (sc > 0).sum(), flush=True)
        ss = np.concatenate([np.asarray(F(p, Xn[i : i + 8192].astype("f4"))) for i in range(0, len(Xn), 8192)])
        hs = np.argsort(-ss)[:4000]
    a = [Xp[rng.integers(0, len(Xp), 256)], Xn[rng.integers(0, len(Xn), 192)], get(NI[rng.integers(0, len(NI), 448)])]
    if it >= 1500:
        a += [get(hi[rng.integers(0, len(hi), 160)]), Xn[hs[rng.integers(0, len(hs), 64)]]]
    else:
        a += [get(NI[rng.integers(0, len(NI), 224)])]
    x = np.concatenate(a).astype("f4")
    y = np.r_[np.ones(256), np.zeros(len(x) - 256)].astype("f4")
    p, o, v = step(p, o, x, y, k)
pickle.dump((jax.tree.map(np.asarray, p), mu, sd), open(sys.argv[2], "wb"))


def sc(fn):
    e, n = L(fn)
    b = 0
    o = []
    for k in n:
        if k >= W:
            o.append(
                1
                / (
                    1
                    + np.exp(
                        -np.asarray(F(p, np.lib.stride_tricks.sliding_window_view(e[b : b + k].astype("f4"), W, 0).transpose(0, 2, 1)))
                    )
                )
            )
        else:
            o.append(np.zeros(1))
        b += k
    return o


def ev(s, t):
    c = 0
    l = -99
    r = 0
    for i, v in enumerate(s):
        r = r + 1 if v >= t else 0
        if r >= 2 and i - l > 25:
            c += 1
            l = i
    return c


T = (0.3, 0.5, 0.7, 0.8, 0.9, 0.95)
