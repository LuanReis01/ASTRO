# palavras isoladas, muitas vozes -> npz por processo
import onnxruntime as o, json, numpy as np, random, math
from scipy.signal import resample_poly
from concurrent.futures import ProcessPoolExecutor

POS = ["ˈastɾu", "ˈastɾu", "ˈastɾʊ", "ˈaʃtɾu", "ˈaʃtɾʊ", "ˈastɾo", "ˈasːtɾu", "ˈastɾu ˈastɾu"]
POS = POS[:7]
NEG = "kˈastɾu mˈastɾu xˈastɾu lˈastɾu hˈastɾu nˈɔsu ˈowtɾu kwˈatɾu teˈatɾu mˈɛtɾu pˈedɾu ˈastɾa ˈastɾi ˈaspɾu ˈastu ɡˈastu pˈastu ˈas ˈasu ɐɡˈostu ˈatɾu ˈaktu estˈaw istˈo ˈasɪ ˈastɐ mˈostɾu mˈɛstɾi ˈɛstɾɐ estɾˈada astɾonˈawtɐ astɾonomˈia dezˈastɾi ˈasɪm ˈazas ˈaltu ˈaɡɾu vˈastu ʁˈastu ˈuɐʃ tɾˈes as tɾˈes ˈabɾu sˈɛstu fˈawstu nˈastɾu alabˈastɾu ˈistu tˈudu kˈazu pˈasu bɾˈasu".replace(
    "as tɾˈes", "astɾˈes"
).split()
V = {
    "en_US-libritts_r-medium": 904,
    "en_GB-vctk-medium": 109,
    "de_DE-mls-medium": 236,
    "fr_FR-mls-medium": 125,
    "pt_BR-cadu-medium": 1,
    "pt_BR-edresson-medium": 1,
    "pt_BR-faber-medium": 1,
    "pt_BR-jeff-medium": 1,
    "pt_PT-tugao-medium": 1,
    "es_ES-davefx-medium": 1,
    "es_ES-sharvard-medium": 2,
    "es_MX-claude-high": 1,
}
TEST = {"pt_BR-faber-medium", "pt_BR-jeff-medium", "pt_PT-tugao-medium"}


def run(a):
    v, items, seed = a
    rs = random.Random(seed)
    so = o.SessionOptions()
    so.intra_op_num_threads = 1
    s = o.InferenceSession(f"vo/{v}.onnx", so)
    c = json.load(open(f"vo/{v}.onnx.json"))
    pm = c["phoneme_id_map"]
    sr = c["audio"]["sample_rate"]
    out = []
    for sid, ph, lab in items:
        ids = [pm["^"][0], pm["_"][0]]
        for p in ph + rs.choice([".", "!", "?", ","]):
            if p in pm:
                ids += [pm[p][0], pm["_"][0]]
        ids.append(pm["$"][0])
        f = {
            "input": np.array([ids], "i8"),
            "input_lengths": np.array([len(ids)], "i8"),
            "scales": np.array([rs.uniform(0.3, 0.9), rs.uniform(0.75, 1.45), rs.uniform(0.3, 1.0)], "f4"),
        }
        if V[v] > 1:
            f["sid"] = np.array([sid], "i8")
        x = s.run(None, f)[0].reshape(-1)
        g = math.gcd(sr, 16000)
        x = resample_poly(x, 16000 // g, sr // g)
        e = np.convolve(x**2, np.ones(160) / 160, "same")
        k = np.where(e > e.max() * 0.003)[0]
        if len(k) == 0:
            continue
        x = x[k[0] : k[-1] + 1]
        x = x / np.abs(x).max() * 0.9
        if 0.2 < len(x) / 16000 < 1.6:
            out.append(((x * 32767).astype("i2"), lab, v, sid))
    return out


if __name__ == "__main__":
    r = random.Random(0)
    J = []
    for v, n in V.items():
        reps = max(1, {904: 3, 109: 6, 236: 3, 125: 3}.get(n, 150 // n))
        it = [(sid, r.choice(POS), 1) for sid in range(n) for _ in range(reps)]
        it += [(sid, r.choice(NEG), 0) for sid in range(n) for _ in range(reps)]
        r.shuffle(it)
        for i in range(0, len(it), 300):
            J.append((v, it[i : i + 300], i))
    with ProcessPoolExecutor(4) as ex:
        R = [y for z in ex.map(run, J) for y in z]
    import pickle

    pickle.dump(R, open("syn/words.pkl", "wb"))
    print(len(R), sum(y[1] for y in R), np.mean([len(y[0]) for y in R if y[1]]) / 16000)
