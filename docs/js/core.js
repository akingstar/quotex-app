// Shared by AI Lab and Top 3.
function features(c){let e9=c[0].c,e21=c[0].c,g=0,l=0;return c.map((k,i)=>{e9+=(k.c-e9)*.2;e21+=(k.c-e21)/11;const d=i?k.c-c[i-1].c:0;g+=(Math.max(d,0)-g)/14;l+=(Math.max(-d,0)-l)/14;
const col=x=>x&&x.c>x.o?'G':x&&x.c<x.o?'R':'D',rsi=100*g/(g+l||1),w=c.slice(Math.max(0,i-19),i+1),m=w.reduce((s,x)=>s+x.c,0)/w.length,sd=Math.sqrt(w.reduce((s,x)=>s+(x.c-m)**2,0)/w.length);
return{p3:col(c[i-2])+col(c[i-1])+col(k),p1:col(k),trend:e9>e21?'up':'down',rsi:rsi<30?'low':rsi>70?'high':'mid',bb:k.c<m-2*sd?'below':k.c>m+2*sd?'above':'in',body:Math.abs(k.c-k.o)>.6*(k.h-k.l)?'strong':'weak'}})}
// Hand rules plus rules the app builds itself from feature combinations.
const HAND={'Trend follow':f=>f.trend,'RSI reversal':f=>f.rsi==='low'?'up':f.rsi==='high'?'down':0,'Bollinger bounce':f=>f.bb==='below'?'up':f.bb==='above'?'down':0,'Last candle ulta':f=>f.p1==='G'?'down':f.p1==='R'?'up':0};
const COMBOS=[['p3'],['p3','trend'],['p3','rsi'],['p1','trend','body'],['rsi','bb','trend'],['p3','trend','body']];
const key=(f,k)=>k.map(x=>f[x]).join('|');
function learn(c,F){const n=c.length-1,a=Math.floor(n*.6),b=Math.floor(n*.8),Y=i=>c[i+1].c>c[i+1].o?'up':c[i+1].c<c[i+1].o?'down':0;
const rules=Object.entries(HAND).map(([name,fn])=>({name,fn}));
for(const k of COMBOS){const m={};for(let i=20;i<a;i++){const y=Y(i);if(y)(m[key(F[i],k)]??={up:0,down:0})[y]++}
rules.push({name:'Self-made: '+k.join('+'),fn:f=>{const v=m[key(f,k)];if(!v||v.up+v.down<15)return 0;const p=v.up/(v.up+v.down);return p>.57?'up':p<.43?'down':0}})}
const score=(r,from,to)=>{let w=0,t=0;for(let i=from;i<to;i++){const s=r.fn(F[i]),y=Y(i);if(s&&y){t++;w+=s===y}}return{t,w,p:t?100*w/t:0}};
rules.forEach(r=>{r.val=score(r,a,b);r.test=score(r,b,n)});
// Pick on the validation part, judge on the untouched test part.
rules.sort((x,y)=>(y.val.t>=30?y.val.p:0)-(x.val.t>=30?x.val.p:0));return rules}
function low(w,n){if(!n)return 0;const p=w/n,z=1.64;return 100*(p+z*z/2/n-z*Math.sqrt(p*(1-p)/n+z*z/4/n/n))/(1+z*z/n)}
