import csv, re, random, json, urllib.request, subprocess, tarfile, os, hashlib
from concurrent.futures import ThreadPoolExecutor

csv.field_size_limit(1 << 30)
R = "https://huggingface.co/datasets/fsicoli/common_voice_17_0/resolve/main/"
random.seed(4)
want = {}
meta = {}
for l in ("pt", "es", "gl"):
    for s in ("train", "dev", "test", "other", "invalidated"):
        rows = [
            (r["path"], r["client_id"], r["sentence"])
            for r in csv.DictReader(open(f"cv/{l}_{s}.tsv", encoding="utf8"), delimiter="\t", quoting=csv.QUOTE_NONE)
        ]
        k = 0
        for p, c, t in rows:
            h = int(hashlib.md5(c.encode()).hexdigest()[:8], 16) % 100
            if re.search(r"\w*astros?\b", t.lower()):
                want[p] = "cvp"
                meta[p] = (l, c[:12], h, t)
        neg = [r for r in rows if r[0] not in want and "astr" not in r[2].lower()]
        n = {"pt": {"train": 7000, "dev": 1500, "test": 1500, "other": 2500}.get(s, 0), "es": 0, "gl": 0}[l]
        for p, c, t in random.sample(neg, min(n, len(neg))):
            want[p] = "cvn"
            meta[p] = (l, c[:12], int(hashlib.md5(c.encode()).hexdigest()[:8], 16) % 100, t)
json.dump(meta, open("cvmeta.json", "w"))
print(sum(v == "cvp" for v in want.values()), len(want), flush=True)


def ls(l):
    d = json.load(urllib.request.urlopen(f"https://huggingface.co/api/datasets/fsicoli/common_voice_17_0/tree/main/audio/{l}?recursive=1"))
    return [f["path"] for f in d if f["type"] == "file" and "/validated/" not in f["path"]]


def get2(p):
    err = None
    for a in range(12):
        q = subprocess.Popen(["curl", "-sfL", R + p], stdout=subprocess.PIPE)
        c = 0
        try:
            with tarfile.open(fileobj=q.stdout, mode="r|") as T:
                for m in T:
                    b = os.path.basename(m.name)
                    if b in want:
                        open(f"{want[b]}/{b}", "wb").write(T.extractfile(m).read())
                        c += 1
            q.wait()
            return p, c
        except Exception as e:
            err = e
            q.kill()
    return p, str(err)


F = [p for l in ("pt", "gl", "es") for p in ls(l)]
print(len(F), flush=True)
with ThreadPoolExecutor(10) as ex:
    for r in ex.map(get2, F):
        print(*r, flush=True)
