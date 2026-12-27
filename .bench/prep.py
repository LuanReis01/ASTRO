import csv,subprocess,json
seen=set();out=[]
for r in csv.reader(open('/tmp/v/fleurs/test.tsv'),delimiter='\t',quoting=csv.QUOTE_NONE):
    if r[0] in seen: continue
    seen.add(r[0]); out.append(r)
out=out[::max(1,len(out)//40)][:40]
j=[]
for i,r in enumerate(out):
    f=f'/tmp/v/wav/{i:02d}.wav'
    subprocess.run(['ffmpeg','-loglevel','error','-y','-i',f'/tmp/v/fleurs/test/{r[1]}','-ar','16000','-ac','1','-c:a','pcm_s16le',f],check=True)
    j.append(dict(f=f,ref=r[2],sec=int(r[5])/16000,g=r[6]))
json.dump(j,open('/tmp/v/set.json','w'),ensure_ascii=False)
print(len(j),sum(x['sec'] for x in j))
