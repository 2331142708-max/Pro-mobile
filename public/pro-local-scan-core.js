(function(root){'use strict';
const med=a=>{let s=[...a].sort((a,b)=>a-b);return s[Math.floor(s.length/2)]};
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
function detect(img){const {width:w,height:h,data:d}=img;if(w<180||h<90||w>900||h>700)return {ok:false,reason:'裁剪区域太小或尺寸异常'};
const size=w*h,lum=new Float32Array(size),gold=new Float32Array(size);for(let i=0;i<size;i++){const r=d[i*4],g=d[i*4+1],b=d[i*4+2];lum[i]=(r+g+b)/3;gold[i]=(r+g)/2-b;}
let pricePath=null;const step=2,n=Math.floor((w-8)/step),top=5,bot=h-6,hh=bot-top+1;function score(x,y,type){let i=y*w+x,l=lum[i],v=gold[i],dark=(lum[i-3*w]+lum[i+3*w])/2-l;let up=gold[i-4*w],down=gold[i+4*w];if(type==='price'){return Math.max(0,Math.min(48,(v-9)*.65+Math.max(0,v-up)*1.1+Math.max(0,down-up)*.7+Math.max(0,dark)*.22))*(v>10&&l>85&&v-up>2&&d[i*4]>=d[i*4+1]-8?1:0);}return Math.max(0,Math.min(42,dark*1.35))*(Math.abs(v-(up+down)/2)<11&&l>65&&l<245?1:0)*(pricePath&&Math.abs(y-pricePath[Math.floor((x-4)/2)])<4?.08:1);}
function trace(type){const jump=type==='price'?Math.max(12,Math.round(h*.44)):Math.max(3,Math.round(h*.025)),pen=type==='price'?.14:1.1;let a=new Float32Array(hh),b=new Float32Array(hh);let prev=new Int16Array(n*hh);let scores=new Float32Array(n*hh);for(let k=0;k<n;k++){let x=4+k*step;for(let j=0;j<hh;j++){let y=top+j;let q=Math.max(score(x,y,type),score(x+1,y,type)*.96);scores[k*hh+j]=q;if(!k){b[j]=q;continue;}let best=-Infinity,idx=j;for(let p=Math.max(0,j-jump);p<=Math.min(hh-1,j+jump);p++){let val=a[p]-Math.abs(p-j)*pen;if(val>best){best=val;idx=p;}}b[j]=best+q;prev[k*hh+j]=idx;}[a,b]=[b,a];}let j=0;for(let i=1;i<hh;i++)if(a[i]>a[j])j=i;let path=[],strength=[];for(let k=n-1;k>=0;k--){path[k]=top+j;strength[k]=scores[k*hh+j];j=prev[k*hh+j];}return {path,strength};}
const p=trace('price');pricePath=p.path;const m=trace('ma');let pc=p.strength.filter(v=>v>=5).length/n,mc=m.strength.filter(v=>v>=3.3).length/n;let end=Math.max(8,Math.floor(n*.09));const recent=(x)=>x.slice(-end);if(pc<.60||mc<.52||mean(recent(p.strength))<4.5||mean(recent(m.strength))<3||med(p.path)<h*.025||med(m.path)<h*.025||med(p.path)>h*.975||med(m.path)>h*.975)return {ok:false,reason:'未能可靠提取两条完整曲线，请重新裁剪/拍摄',pc,mc};
const smooth=a=>a.map((_,i)=>med(a.slice(Math.max(0,i-2),i+3)));const price=smooth(p.path).map(y=>-y/h),ma=smooth(m.path).map(y=>-y/h);return {ok:true,price,ma,pc,mc, ...classify(price,ma)};}
function classify(p,m){
 const n=p.length, fallback={direction:'待观察',pattern:'无法判断',reasons:['有效曲线数据不足'],reminders:['请重新拍摄清晰分时图。'],summary:'无法可靠分析',shortTerm:'不明确',confirmation:'未确认'};
 if(n<35||m.length!==n||p.some(x=>!Number.isFinite(x))||m.some(x=>!Number.isFinite(x)))return fallback;
 const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
 const section=(a,l,r)=>a.slice(Math.floor(n*l),Math.max(Math.floor(n*l)+1,Math.floor(n*r)));
 const part=(a,l,r)=>avg(section(a,l,r));
 const k=Math.max(3,Math.floor(n*.035)),tail=a=>avg(a.slice(-k));
 const gap=tail(p)-tail(m), slope=tail(m)-part(m,.76,.85), trend=part(p,.87,1)-part(p,.66,.79), move=tail(p)-part(p,.89,.94);
 const pos=gap>.014?'above':gap<-.014?'below':'near', sl=slope>.018?'up':slope<-.018?'down':'flat';
 const fraction=(l,r,sign)=>{const a=section(p,l,r),b=section(m,l,r);return a.filter((v,i)=>sign*(v-b[i])>.009).length/a.length;};
 const above=fraction(.48,1,1),below=fraction(.48,1,-1);
 // Extract meaningful swings with a reversal threshold, avoiding small pixel jitter.
 const range=Math.max(...p)-Math.min(...p),delta=Math.max(.025,range*.075),start=Math.floor(n*.48),piv=[];
 let ext={i:start,v:p[start]}, mode=0,lo=ext,hi=ext;
 for(let i=start+1;i<n;i++){const v=p[i];if(!mode){if(v<lo.v)lo={i,v};if(v>hi.v)hi={i,v};if(v-lo.v>=delta){piv.push({...lo,t:'L'});ext={i,v};mode=1;}else if(hi.v-v>=delta){piv.push({...hi,t:'H'});ext={i,v};mode=-1;}}else if(mode===1){if(v>=ext.v)ext={i,v};else if(ext.v-v>=delta){piv.push({...ext,t:'H'});ext={i,v};mode=-1;}}else{if(v<=ext.v)ext={i,v};else if(v-ext.v>=delta){piv.push({...ext,t:'L'});ext={i,v};mode=1;}}}
 const swing=t=>piv.filter(x=>x.t===t).slice(-2),hs=swing('H'),ls=swing('L');
 const compare=a=>a.length<2?0:a[1].v-a[0].v>delta*.35?1:a[1].v-a[0].v< -delta*.35?-1:0;
 const hdir=compare(hs),ldir=compare(ls),structure=hdir===1&&ldir===1?'up':hdir===-1&&ldir===-1?'down':'mixed';
 let direction='震荡 / 不明确';if(pos==='above'&&sl==='up'&&trend>-.07&&structure!=='down')direction='整体偏多';else if(pos==='below'&&sl==='down'&&trend<.07&&structure!=='up')direction='整体偏空';else if(pos==='below'&&trend<-.045)direction='短线偏空';else if(pos==='above'&&trend>.045)direction='短线偏多';
 let pattern='无明确反转形态',confirmed=false,ptype='none';
 for(let i=piv.length-3;i>=0;i--){const a=piv[i],b=piv[i+1],c=piv[i+2];if(c.i<n*.72||c.i-a.i<n*.055||Math.abs(a.v-c.v)>Math.max(.045,range*.12)||Math.min(Math.abs(b.v-a.v),Math.abs(b.v-c.v))<delta*1.35)continue;
 const end=p.slice(-k),tol=Math.max(.012,delta*.25);
 if(a.t==='L'&&b.t==='H'&&c.t==='L'&&tail(p)>=c.v-tol){if(p.slice(c.i+1).some(x=>x<c.v-tol))continue;confirmed=end.filter(x=>x>b.v+tol).length>=Math.ceil(k*.7);ptype='W';pattern=confirmed?'疑似W底 · 图上已越过颈线':'疑似W底 · 尚未突破颈线';break;}
 if(a.t==='H'&&b.t==='L'&&c.t==='H'&&tail(p)<=c.v+tol){if(p.slice(c.i+1).some(x=>x>c.v+tol))continue;confirmed=end.filter(x=>x<b.v-tol).length>=Math.ceil(k*.7);ptype='M';pattern=confirmed?'疑似M顶 · 图上已跌破颈线':'疑似M顶 · 尚未跌破颈线';break;}}
 const endPart=section(p,.80,1),high=Math.max(...endPart),low=Math.min(...endPart),hiI=endPart.indexOf(high),loI=endPart.indexOf(low),amp=high-low;
 const sharpDrop=hiI<loI&&amp>Math.max(.18,range*.35),sharpRise=loI<hiI&&amp>Math.max(.18,range*.35);
 const rebound=sharpDrop&&tail(p)-low>Math.max(.035,amp*.20),pullback=sharpRise&&high-tail(p)>Math.max(.035,amp*.20);
 if(ptype==='none'&&rebound)pattern='V形反弹 · 尚无W底确认';if(ptype==='none'&&pullback)pattern='冲高回落 · 尚无M顶确认';
 let shortTerm=rebound?'急跌后反弹':pullback?'冲高后回落':move>.035?'右端小幅回升':move<-.035?'右端小幅回落':'右端震荡或变化不明显';
 const reasons=[pos==='above'?(above>.83?'图中后半段多数价格位于MA60上方，右端仍在上方。':'右端价格位于MA60上方。'):pos==='below'?(below>.83?'图中后半段多数价格位于MA60下方，右端仍在下方。':'右端价格位于MA60下方。'):'右端价格与MA60接近，方向优势不明显。',sl==='up'?'MA60右侧向上倾斜。':sl==='down'?'MA60右侧向下倾斜。':'MA60右侧趋于走平。'];
 if(structure==='up')reasons.push('近期可识别的反弹高点、回踩低点均有抬高。');else if(structure==='down')reasons.push('近期可识别的反弹高点、下跌低点均有降低。');else if(hs.length>=2&&ls.length>=2)reasons.push('近期高低点没有形成一致的抬高或降低结构。');else reasons.push('清晰的高低点样本不足，不能确认连续趋势结构。');
 reasons.push('末端表现：'+shortTerm+'。');
 let confirmation=confirmed?'图上颈线已越过，持续性和成交量未验证':ptype!=='none'?'形态尚未确认':'暂无明确反转确认';
 const reminders=[];if(sharpDrop)reminders.push('右侧下跌幅度相对图幅较大，存在快速反弹风险，偏空不等于适合追空。');if(sharpRise)reminders.push('右侧上涨幅度相对图幅较大，存在快速回落风险，偏多不等于适合追多。');
 if(!sharpDrop&&!sharpRise&&direction.includes('偏空'))reminders.push('偏空仅表示图上结构偏弱；仍可能反弹，不代表适合追空。');if(!sharpDrop&&!sharpRise&&direction.includes('偏多'))reminders.push('偏多仅表示图上结构偏强；仍可能回落，不代表适合追多。');
 if(direction.includes('偏空')&&(rebound||move>.035))reminders.push('整体方向与末端反弹存在冲突，反转尚需验证。');if(direction.includes('偏多')&&(pullback||move<-.035))reminders.push('整体方向与末端回落存在冲突，反转尚需验证。');
 if(direction.includes('震荡'))reminders.push('均线、价格或高低点结构未一致，不宜把震荡当作明确方向。');
 reminders.push('仅分析静态图形，不读取价格数字、杠杆、成交资金或实时行情；无法确认未来30～60秒涨跌，不作为开仓指令。');
 return {direction,pattern,reasons,reminders,shortTerm,confirmation,summary:'仅看此图：'+direction+'；'+shortTerm+'。'};
}
root.ProLocalScan={detect,classify};if(typeof module!=='undefined')module.exports=root.ProLocalScan;
})(typeof window!=='undefined'?window:globalThis);
