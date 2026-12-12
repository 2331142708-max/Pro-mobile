'use strict';
// Closed-bar, unleveraged research only; no order placement or account access.
const MINUTES={'5m':5,'15m':15,'1h':60,'4h':240};
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
function bars(raw,period,now){
  const step=MINUTES[period]*60000;
  if(!step||!Array.isArray(raw)||!Number.isFinite(now))throw Error('K线数据不可用');
  const expected=Math.floor(now/step)*step;
  const out=raw.filter(x=>Array.isArray(x)&&Number(x[6])<expected).map(x=>({t:+x[0],end:+x[6]+1,o:+x[1],h:+x[2],l:+x[3],c:+x[4],v:+x[5],q:+x[7],buy:+x[10]}));
  if(out.length<80||out.at(-1).end!==expected||out.some((x,i)=>!Object.values(x).every(Number.isFinite)||x.t%step!==0||x.end!==x.t+step||x.l<=0||x.h<Math.max(x.o,x.c)||x.l>Math.min(x.o,x.c)||x.v<0||x.q<0||x.buy<0||x.buy>x.q+1e-8||(i&&x.t!==out[i-1].end)))throw Error(period+' K线缺失、过期或不连续');
  return out;
}
function ema(a,n){let v=a[0];return a.map(x=>v+=(x-v)*2/(n+1));}
function wilder(a,n){let v=mean(a.slice(0,n));return a.map((x,i)=>i<n-1?null:i===n-1?v:(v=(v*(n-1)+x)/n));}
function atr(b,n){return wilder(b.map((x,i)=>i?Math.max(x.h-x.l,Math.abs(x.h-b[i-1].c),Math.abs(x.l-b[i-1].c)):x.h-x.l),n);}
function rsi(b,n){const ds=b.map((x,i)=>i?x.c-b[i-1].c:0),g=wilder(ds.map(x=>Math.max(x,0)),n),l=wilder(ds.map(x=>Math.max(-x,0)),n);return g.map((v,i)=>v===null?null:l[i]===0?(v===0?50:100):100-100/(1+v/l[i]));}
function supertrend(b,n=10,k=3){
  const a=atr(b,n);let u=null,l=null,dir=0;
  return b.map((x,i)=>{if(a[i]===null)return null;const m=(x.h+x.l)/2,bu=m+k*a[i],bl=m-k*a[i],prev=b[i-1]?.c;
    const nu=u===null||bu<u||prev>u?bu:u,nl=l===null||bl>l||prev<l?bl:l;
    if(!dir)dir=x.c>=m?1:-1;else if(dir===1&&x.c<nl)dir=-1;else if(dir===-1&&x.c>nu)dir=1;
    u=nu;l=nl;return {dir,line:dir===1?l:u};});
}
function boll(b,n=20){return b.map((x,i)=>{if(i<n-1)return null;const a=b.slice(i-n+1,i+1).map(z=>z.c),mid=mean(a),sd=Math.sqrt(mean(a.map(y=>(y-mid)**2)));return {mid,lo:mid-2*sd,hi:mid+2*sd,width:4*sd/mid};});}
function evaluate({symbol,period,main,hour,four,now,funding=null}){
  if(!['5m','15m'].includes(period))throw Error('仅支持5m/15m');
  const b=bars(main,period,now),h=bars(hour,'1h',now),f=bars(four,'4h',now);
  const c=b.map(x=>x.c),hc=h.map(x=>x.c),fc=f.map(x=>x.c),x=b.at(-1),prev=b.at(-2),i=b.length-1;
  const e20=ema(hc,20).at(-1),e50=ema(hc,50).at(-1),d=Math.sign(e20-e50),fourOK=d!==0&&d*(fc.at(-1)-ema(fc,50).at(-1))>0;
  const e9=ema(c,9),e21=ema(c,21),st=supertrend(b).at(-1),rs=rsi(b,9),r=rs[i],r0=rs[i-1],recentRS=rs.slice(-9,-1);
  const fast=ema(c,12),slow=ema(c,26),mac=fast.map((z,j)=>z-slow[j]),sig=ema(mac,9),hist=mac.map((z,j)=>z-sig[j]);
  const bb=boll(b),v=bb[i],pv=bb[i-1],widths=bb.slice(-61,-1).map(z=>z?.width).filter(Number.isFinite).sort((a,b)=>a-b),widthMid=widths[Math.floor(widths.length/2)];
  const a=atr(b,14).at(-1),atrPct=a/x.c,volMean=mean(b.slice(-21,-1).map(z=>z.v)),volume=volMean>0?x.v/volMean:null;
  const utcDay=Math.floor((x.end-1)/86400000)*86400000,day=b.filter(z=>z.t>=utcDay);
  const dayV=day.reduce((s,z)=>s+z.v,0),vwap=day[0]?.t===utcDay&&dayV>0?day.reduce((s,z)=>s+z.q,0)/dayV:null;
  const trend=d!==0&&st.dir===d&&d*(x.c-st.line)>0;
  const cross=d!==0&&d*(e9[i]-e21[i])>0&&d*(e9[i-1]-e21[i-1])<=0;
  const momentum=d===1?recentRS.some(z=>z<35)&&r0<=45&&r>45:d===-1?recentRS.some(z=>z>65)&&r0>=55&&r<55:false;
  const macOK=d!==0&&d*hist[i]>0&&d*hist[i-1]<=0;
  const band=d===1?(prev.c<=pv.mid&&x.c>v.mid||x.l<=v.lo&&x.c>v.lo):d===-1?(prev.c>=pv.mid&&x.c<v.mid||x.h>=v.hi&&x.c<v.hi):false;
  const volOK=Number.isFinite(volume)&&volume>=1.2&&vwap!==null&&d*(x.c-vwap)>0;
  const volatility=Number.isFinite(widthMid)&&v.width>=widthMid&&atrPct>=0.002&&band;
  const checks=[trend,momentum,macOK,volOK],count=checks.filter(Boolean).length;
  const quote=b.slice(-3).reduce((s,z)=>s+z.q,0),buy=b.slice(-3).reduce((s,z)=>s+z.buy,0),flow=2*buy-quote;
  const rate=funding&&funding.symbol===symbol&&Number.isFinite(+funding.time)&&+funding.time<=now&&now-+funding.time<=90000&&funding.lastFundingRate!=null&&String(funding.lastFundingRate).trim()!==''&&Number.isFinite(+funding.lastFundingRate)?+funding.lastFundingRate:null;
  const dayOfWeek=new Date(x.end-1).getUTCDay(),weekend=dayOfWeek===0||dayOfWeek===6;
  // News, holidays and RSI divergence are not inferred from price. No plan is represented as all nine rules confirmed.
  const candidate=d!==0&&trend&&volOK&&volatility&&count>=3;
  const reference=candidate&&x.c-d*1.5*a>0&&x.c+d*2*a>0?{entry:x.c,stop:x.c-d*1.5*a,target:x.c+d*2*a,referenceAt:x.end,maxMinutes:60}:null;
  return {symbol,period,asOf:now,closedAt:x.end,status:reference?'research_match':'waiting',direction:d===1?'up':d===-1?'down':'neutral',checks:{hour:d!==0,four:fourOK,trend,emaCross:cross,momentum,macd:macOK,macdZero:d!==0&&d*mac[i]>=0,band,volatility,volumeVWAP:volOK,flowSame:d!==0&&d*flow>0},count,values:{ema20:e20,ema50:e50,rsi:r,macd:mac[i],hist:hist[i],atr:a,atrPct,bbWidth:v.width,bbMedian:widthMid,volume,vwap,flow,rate},environment:{weekend,extremeFunding:rate===null?null:Math.abs(rate)>=0.001,news:'未接入',holiday:'未接入',divergence:'未实现'},reference,notice:'仅已收盘历史情景；非实时成交价，未验证收益，无自动开平仓或移动止损。'};
}
module.exports={evaluate,bars,ema,atr,rsi,supertrend,boll};
