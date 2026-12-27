import synth, random, pickle
from concurrent.futures import ProcessPoolExecutor

P = {
    "en_US-libritts_r-medium": ["ˈæstɹoʊ", "ˈɑstɹu", "ˈæstɹoʊ", "ˈæstɹu", "ˈæʃtɹu"],
    "en_GB-vctk-medium": ["ˈastɹəʊ", "ˈastɹuː", "ˈastɹʊ"],
    "es_ES-sharvard-medium": ["ˈastɾo"],
    "es_ES-davefx-medium": ["ˈastɾo"],
    "es_MX-claude-high": ["ˈastɾo"],
}
if __name__ == "__main__":
    r = random.Random(9)
    J = []
    for v, ph in P.items():
        n = synth.V[v]
        it = [(s, r.choice(ph), 1) for s in range(n) for _ in range({904: 2, 109: 4}.get(n, 40 // n))]
        J += [(v, it[i : i + 250], i) for i in range(0, len(it), 250)]
    with ProcessPoolExecutor(2) as ex:
        R = [y for z in ex.map(synth.run, J) for y in z]
    pickle.dump(R, open("syn/words2.pkl", "wb"))
    print(len(R))
