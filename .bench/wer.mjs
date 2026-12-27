export const norm=s=>s.toLowerCase().normalize('NFC').replace(/[-–—/]/g,' ').replace(/[^\p{L}\p{N}\s]/gu,'').split(/\s+/).filter(Boolean);
export function dist(a,b){let p=b.map((_,i)=>i+1);p.unshift(0);for(let i=1;i<=a.length;i++){const c=[i];for(let j=1;j<=b.length;j++)c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]!==b[j-1]));p=c}return p[b.length]}
