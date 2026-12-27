import {createRequire} from 'node:module';import {readFileSync,writeFileSync} from 'node:fs';import {norm,dist} from './wer.mjs';
const so=createRequire('/tmp/v/s/x.js')('sherpa-onnx-node');const d=process.argv[2];const set=JSON.parse(readFileSync('/tmp/v/set.json'));
let t=performance.now();const m='/tmp/v/m/'+d;
const r=new so.OfflineRecognizer({featConfig:{sampleRate:16000,featureDim:80},modelConfig:{transducer:{encoder:m+'/encoder.int8.onnx',decoder:m+'/decoder.int8.onnx',joiner:m+'/joiner.int8.onnx'},tokens:m+'/tokens.txt',numThreads:2,provider:'cpu',modelType:'nemo_transducer'}});
const load=performance.now()-t;let e=0,n=0,ms=0,sec=0;const out=[];
for(const x of set){t=performance.now();const s=r.createStream();s.acceptWaveform(so.readWave(x.f));r.decode(s);const h=r.getResult(s).text;ms+=performance.now()-t;sec+=x.sec;const a=norm(x.ref);const k=dist(a,norm(h));e+=k;n+=a.length;if(k)out.push(k+'\n R '+x.ref+'\n H '+h)}
writeFileSync('/tmp/v/out-'+d,out.join('\n'));
console.log(d,{load:load|0,wer:(100*e/n).toFixed(1),rtf:(ms/1000/sec).toFixed(3),rssMB:process.resourceUsage().maxRSS/1024|0});
// 2
