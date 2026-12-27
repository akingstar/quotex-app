// Shared by AI Lab and Top 3.
// ICT-style structure, MACD, ADX and higher timeframes. Uses past candles only.
function extras(c){const step=c.length>1?Math.min(...c.slice(1,50).map((k,i)=>k.t-c[i].t)):60;
let e12=c[0].c,e26=c[0].c,sg=0,e200=c[0].c,tr=0,pd=0,md=0,adx=0,last=0,sh=null,sl=null,ob=0;
const H=[300,900,3600].filter(s=>s>step).map(s=>({s,b:null,close:0,e:null,d:'na'}));
return c.map((k,i)=>{const p=c[i-1]||k;e12+=(k.c-e12)*2/13;e26+=(k.c-e26)*2/27;const m=e12-e26;sg+=(m-sg)*.2;e200+=(k.c-e200)*2/201;
const up=k.h-p.h,dn=p.l-k.l;tr+=(Math.max(k.h-k.l,Math.abs(k.h-p.c),Math.abs(k.l-p.c))-tr)/14;pd+=((up>dn&&up>0?up:0)-pd)/14;md+=((dn>up&&dn>0?dn:0)-md)/14;adx+=(100*Math.abs(pd-md)/(pd+md||1)-adx)/14;
// swing point confirmed two candles later
if(i>=4){const w=c.slice(i-4,i+1),x=c[i-2];if(x.h===Math.max(...w.map(y=>y.h)))sh=x.h;if(x.l===Math.min(...w.map(y=>y.l)))sl=x.l}
let br='none';if(sh!==null&&k.c>sh&&p.c<=sh){br=last<0?'chochUp':'bosUp';last=1;ob=1}else if(sl!==null&&k.c<sl&&p.c>=sl){br=last>0?'chochDn':'bosDn';last=-1;ob=-1}
const sweep=sh!==null&&k.h>sh&&k.c<sh?'highSweep':sl!==null&&k.l<sl&&k.c>sl?'lowSweep':'none';
const a=c[i-2],fvg=a&&k.l>a.h?'bull':a&&k.h<a.l?'bear':'none';
const w=c.slice(Math.max(0,i-49),i+1),hi=Math.max(...w.map(y=>y.h)),lo=Math.min(...w.map(y=>y.l));
const htf=H.map(h=>{const b=Math.floor(k.t/h.s);if(h.b!==null&&b!==h.b){h.e=h.e===null?h.close:h.e+(h.close-h.e)*.2;h.d=h.close>h.e?'u':h.close<h.e?'d':'f'}h.b=b;h.close=k.c;return h.d}).join('');
return{br,sweep,fvg,zone:k.c>(hi+lo)/2?'premium':'discount',order:ob>0?'bullOB':ob<0?'bearOB':'none',macd:m>sg?'up':'down',adx:adx>25?'trending':'flat',ema200:k.c>e200?'above':'below',htf}})}
function features(c){const X=extras(c);let e9=c[0].c,e21=c[0].c,g=0,l=0;return c.map((k,i)=>{e9+=(k.c-e9)*.2;e21+=(k.c-e21)/11;const d=i?k.c-c[i-1].c:0;g+=(Math.max(d,0)-g)/14;l+=(Math.max(-d,0)-l)/14;
const col=x=>x&&x.c>x.o?'G':x&&x.c<x.o?'R':'D',rsi=100*g/(g+l||1),w=c.slice(Math.max(0,i-19),i+1),m=w.reduce((s,x)=>s+x.c,0)/w.length,sd=Math.sqrt(w.reduce((s,x)=>s+(x.c-m)**2,0)/w.length);
return{...X[i],p3:col(c[i-2])+col(c[i-1])+col(k),p1:col(k),trend:e9>e21?'up':'down',rsi:rsi<30?'low':rsi>70?'high':'mid',bb:k.c<m-2*sd?'below':k.c>m+2*sd?'above':'in',body:Math.abs(k.c-k.o)>.6*(k.h-k.l)?'strong':'weak'}})}
// Hand rules plus rules the app builds itself from feature combinations.
const HAND={'Trend follow':f=>f.trend,'RSI reversal':f=>f.rsi==='low'?'up':f.rsi==='high'?'down':0,'Bollinger bounce':f=>f.bb==='below'?'up':f.bb==='above'?'down':0,'Last candle ulta':f=>f.p1==='G'?'down':f.p1==='R'?'up':0};
const COMBOS=[['p3'],['p3','trend'],['p3','rsi'],['p1','trend','body'],['rsi','bb','trend'],['p3','trend','body'],['br','htf'],['sweep','zone'],['fvg','trend'],['order','zone','p1'],['macd','adx','p1'],['ema200','htf','p1']];
const key=(f,k)=>k.map(x=>f[x]).join('|');
function learn(c,F){const n=c.length-1,a=Math.floor(n*.6),b=Math.floor(n*.8),Y=i=>c[i+1].c>c[i+1].o?'up':c[i+1].c<c[i+1].o?'down':0;
const rules=Object.entries(HAND).map(([name,fn])=>({name,fn}));
for(const k of COMBOS){const m={};for(let i=20;i<a;i++){const y=Y(i);if(y)(m[key(F[i],k)]??={up:0,down:0})[y]++}
rules.push({name:'Self-made: '+k.join('+'),fn:f=>{const v=m[key(f,k)];if(!v||v.up+v.down<15)return 0;const p=v.up/(v.up+v.down);return p>.57?'up':p<.43?'down':0}})}
const score=(r,from,to)=>{let w=0,t=0;for(let i=from;i<to;i++){const s=r.fn(F[i]),y=Y(i);if(s&&y){t++;w+=s===y}}return{t,w,p:t?100*w/t:0}};
rules.forEach(r=>{r.val=score(r,a,b);r.test=score(r,b,n)});
// Rolling walk-forward: 4 windows, each judged by a rule trained only on data before it.
for(const r of rules){const combo=r.name.startsWith('Self-made: ')?r.name.slice(11).split('+'):null;r.folds=[0,1,2,3].map(j=>{const from=Math.floor(n*(.4+j*.15)),to=Math.floor(n*(.55+j*.15));let fn=r.fn;
if(combo){const m={};for(let i=20;i<from-1;i++){const y=Y(i);if(y)(m[key(F[i],combo)]??={up:0,down:0})[y]++}fn=f=>{const v=m[key(f,combo)];if(!v||v.up+v.down<15)return 0;const p=v.up/(v.up+v.down);return p>.57?'up':p<.43?'down':0}}
return score({fn},from,to)});r.good=r.folds.filter(x=>x.t>=10&&x.p>50).length}
// Pick on the validation part, judge on the untouched test part.
rules.sort((x,y)=>(y.val.t>=30?y.val.p:0)-(x.val.t>=30?x.val.p:0));return rules}
function low(w,n){if(!n)return 0;const p=w/n,z=1.64;return 100*(p+z*z/2/n-z*Math.sqrt(p*(1-p)/n+z*z/4/n/n))/(1+z*z/n)}
