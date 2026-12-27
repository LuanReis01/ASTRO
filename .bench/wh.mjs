import {spawnSync} from 'node:child_process';import {readFileSync,writeFileSync} from 'node:fs';import {norm,dist} from './wer.mjs';
const mod=process.argv[2];const set=JSON.parse(readFileSync('/tmp/v/set.json')).slice(0,+(process.argv[3]||40));let e=0,n=0,sec=0;const out=[];
const t=performance.now();const r=spawnSync('/usr/bin/time',['-f','RSS %M','/tmp/v/whisper.cpp/build/bin/whisper-cli','-m','/tmp/v/m/ggml/ggml-'+mod+'.bin','-l','pt','-t','2','-nt','-otxt','-ng',...set.flatMap(x=>['-f',x.f])],{encoding:'utf8',maxBuffer:1e8});
const ms=performance.now()-t;
for(const x of set){let h='';try{h=readFileSync(x.f+'.txt','utf8').trim()}catch{};const a=norm(x.ref);const k=dist(a,norm(h));e+=k;n+=a.length;sec+=x.sec;if(k)out.push(k+'\n R '+x.ref+'\n H '+h)}
writeFileSync('/tmp/v/out-'+mod,out.join('\n'));
console.log(mod,{wer:(100*e/n).toFixed(1),rtf:(ms/1000/sec).toFixed(3),rss:r.stderr.match(/RSS (\d+)/)?.[1]/1024|0, load:r.stderr.match(/load time.*/)?.[0]},r.status);
