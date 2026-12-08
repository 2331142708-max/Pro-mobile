'use strict';
// Read-only forward research. Never sends orders or exposes unfinished candidates.
const fs=require('node:fs'),path=require('node:path');
const LABELS={A:'主动买盘增强',B:'主动卖盘增强',C:'急跌后回升',D:'急涨后回落'};
const CFG=Object.freeze({tp:.002,sl:.0015,holdMs:60000,fee:.0005,slippage:.0002,maxSpread:.0008,min24h:30e6,minDepth:10000,shock:.002,ratio:1.8,score:75});
const finite=Number.isFinite, sum=(a,k)=>a.reduce((s,x)=>s+x[k],0),clamp=x=>Math.max(0,Math.min(1,x));
function depthRow(raw,at){
  const side=a=>Array.isArray(a)&&a.length>=5&&a.slice(0,20).every(x=>Array.isArray(x)&&+x[0]>0&&+x[1]>=0&&finite(+x[0]*+x[1]))?a.slice(0,20).reduce((s,x)=>s+(+x[0])*(+x[1]),0):null;
  const bd=side(raw?.bids),ad=side(raw?.asks),bid=+raw?.bids?.[0]?.[0],ask=+raw?.asks?.[0]?.[0];
  return bd>0&&ad>0&&bid>0&&ask>bid&&finite(at)?{bid,ask,bd,ad,at}:null;
}
function classify(rows,book,prev,meta,t){
  if(rows.length<3600||rows.at(-1).t!==t-1000||rows[0].t>t-3600000||!book||!prev||t-book.at>6500||book.at>t||book.at-prev.at>12000||prev.at>=book.at)return null;
  if(!meta||meta.type!=='PERPETUAL'||meta.quote!=='USDT'||!(meta.volume>=CFG.min24h)||!(meta.onboard>0&&t-meta.onboard>=7*86400000))return null;
  const last=rows.slice(-3),prior=rows.slice(-33,-3),ten=rows.slice(-13,-3),minute=rows.slice(-60),five=rows.slice(-300),baseline=rows.slice(-3600,-300);
  if(rows.slice(-60).some((x,i,a)=>i&&x.t-a[i-1].t!==1000)||rows.slice(-60).filter(x=>x.n>0).length<45||last.some(x=>!x.n))return null;
  const vol=a=>sum(a,'buy')+sum(a,'sell'),v=vol(last),p=vol(prior)/10,base=vol(baseline)/11;
  if(!(p>0&&base>0&&vol(five)>=base))return null;
  const spread=(book.ask-book.bid)/((book.ask+book.bid)/2),depth=Math.min(book.bd,book.ad);
  if(spread>CFG.maxSpread||depth<CFG.minDepth)return null;
  const hi=a=>Math.max(...a.map(x=>x.h)),lo=a=>Math.min(...a.map(x=>x.l)),range=hi(minute)/lo(minute)-1;
  if(!(range>=.001&&range<=.03)||minute.some(x=>x.h/x.l-1>.008))return null;
  const buy=sum(last,'buy'),sell=sum(last,'sell'),ratio=buy/Math.max(sell,1e-9),imb=(book.bd-book.ad)/(book.bd+book.ad),flow=(buy-sell)/v;
  const score=25*clamp(v/p/2)+25*clamp(Math.abs(flow)/.5)+20*clamp(Math.abs(imb)/.4)+15*clamp(range/.004)+15*(.5*clamp(depth/50000)+.5*clamp(1-spread/CFG.maxSpread));
  if(score<CFG.score)return null;
  const c=last.at(-1).c,early=prior.slice(0,-7),late=prior.slice(-7),up=ratio>=CFG.ratio&&last.at(-1).sell<=last.at(-1).buy*1.5,down=ratio<=1/CFG.ratio&&last.at(-1).buy<=last.at(-1).sell*1.5;
  const codes=[];
  if(up&&buy>=2*sum(prior,'buy')/10&&book.bd>=prev.bd*1.1&&c>hi(ten))codes.push('A');
  if(down&&sell>=2*sum(prior,'sell')/10&&book.bd<=prev.bd*.9&&c<lo(ten))codes.push('B');
  const earlierSell=sum(early,'sell'),earlierBuy=sum(early,'buy');
  if(up&&lo(late)/early[0].o-1<=-CFG.shock&&earlierSell>earlierBuy*1.5&&lo(last)>lo(late)&&c>hi(late.slice(-3)))codes.push('C');
  if(down&&hi(late)/early[0].o-1>=CFG.shock&&earlierBuy>earlierSell*1.5&&hi(last)<hi(late)&&c<lo(late.slice(-3)))codes.push('D');
  return {codes,score:Math.round(score)};
}
function createResearch({symbols,file,now=Date.now,log=()=>{}}){
  const fresh=()=>({version:1,startedAt:now(),stats:{},history:[]});let state=fresh(),error='',dirty=false;
  try{if(fs.existsSync(file)){state=JSON.parse(fs.readFileSync(file,'utf8'));if(state.version!==1||!state.stats||!Array.isArray(state.history))throw Error('invalid record')}}catch{state=fresh();error='历史文件无法读取，已暂停研究，未覆盖旧文件'}
  const records=new Map(symbols.map(s=>[s,{bars:[],open:new Map(),lastAt:0,lastPrice:0,book:null,prev:null,next:0,pending:{},cool:{},status:'等待真实成交'}]));
  function persist(){if(!dirty||error)return;try{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file+'.tmp',JSON.stringify(state),{mode:0o600});fs.renameSync(file+'.tmp',file);dirty=false}catch(e){error='写入研究记录失败，已暂停';log('HFT60_SAVE_ERROR '+String(e.code||'unknown'))}}
  function stat(s,k){return state.stats[s+':'+k]||(state.stats[s+':'+k]={n:0,wins:0,losses:0,flat:0,invalid:0,net:0})}
  function finish(s,r,k,t,reason,net=null){const p=r.pending[k];if(!p)return;delete r.pending[k];const z=stat(s,k);if(net===null)z.invalid++;else{z.n++;z.net+=net;if(net>0)z.wins++;else if(net<0)z.losses++;else z.flat++}state.history.unshift({symbol:s,code:k,endedAt:t,reason,netPct:net===null?null:net*100});state.history=state.history.slice(0,200);dirty=true;}
  function invalidate(s,r,t,why){for(const k of Object.keys(r.pending))finish(s,r,k,t,why);r.bars=[];r.open.clear();r.next=0;r.lastPrice=0;r.lastAt=0;r.prev=null;r.book=null;}
  function onTrade(s,price,at,side,amount){const r=records.get(s),t=now();if(error||!r||!(price>0&&amount>0&&finite(price)&&finite(amount))||!finite(at)||at>t+1000||t-at>2500||at<r.lastAt||!['buy','sell'].includes(side))return;
    if(r.lastAt&&at-r.lastAt>6000)invalidate(s,r,t,'成交断流');const sec=Math.floor(at/1000)*1000;if(r.next&&sec<r.next)return;
    const b=r.open.get(sec)||{t:sec,o:price,h:price,l:price,c:price,buy:0,sell:0,n:0};b.h=Math.max(b.h,price);b.l=Math.min(b.l,price);b.c=price;b[side]+=amount;b.n++;r.open.set(sec,b);r.lastAt=at;if(!r.next)r.next=sec;
  }
  function onBook(s,raw,at){const r=records.get(s),t=now(),b=depthRow(raw,at);if(!r||!b||at>t+1000||t-at>6500||at<=(r.book?.at||0))return;r.prev=r.book;r.book=b;}
  function tick(meta,t=now()){
    if(error)return;
    for(const [s,r] of records){
      if(!r.lastAt||t-r.lastAt>6000){if(r.lastAt)invalidate(s,r,t,'成交断流');r.status='等待连续真实成交';continue}
      const end=Math.floor((t-1500)/1000)*1000; // allow late arrivals; only closed seconds
      if(r.next&&end-r.next>10000){invalidate(s,r,t,'采样中断');r.status='采样中断';continue}
      while(r.next&&r.next<end){const at=r.next,b=r.open.get(at);r.open.delete(at);if(b)r.lastPrice=b.c;if(r.lastPrice)r.bars.push(b||{t:at,o:r.lastPrice,h:r.lastPrice,l:r.lastPrice,c:r.lastPrice,buy:0,sell:0,n:0});r.next+=1000;}
      if(r.bars.length>3600)r.bars.splice(0,r.bars.length-3600);
      const b=r.book,valid=b&&b.at<=t&&t-b.at<=6500;
      for(const k of Object.keys(r.pending)){
        const p=r.pending[k],dir=['A','C'].includes(k)?1:-1;
        if(!p.entry){if(t-p.signalAt>10000)finish(s,r,k,t,'无后续有效盘口');else if(valid&&b.at>p.signalAt){p.entry=(dir===1?b.ask:b.bid)*(1+dir*CFG.slippage);p.entryAt=b.at;p.lastBook=b.at;}continue}
        if(t-p.lastBook>12000){finish(s,r,k,t,'盘口断流');continue}
        if(!valid||b.at<=p.lastBook){if(t-p.entryAt>CFG.holdMs+8000)finish(s,r,k,t,'到期无有效盘口');continue}
        p.lastBook=b.at;const exit=(dir===1?b.bid:b.ask)*(1-dir*CFG.slippage),gross=dir*(exit/p.entry-1),net=gross-CFG.fee*(1+exit/p.entry);
        if(gross>=CFG.tp||gross<=-CFG.sl||b.at-p.entryAt>=CFG.holdMs)finish(s,r,k,b.at,gross>=CFG.tp?'止盈观察':gross<=-CFG.sl?'止损观察':'到期观察',net);
      }
      r.status=r.bars.length<3600?'积累连续60分钟样本 '+r.bars.length+'/3600':!valid?'等待新鲜盘口':'研究采样中（仅展示结束样本）';
      const c=classify(r.bars,b,r.prev,meta(s),end);if(!c)continue;
      for(const k of c.codes){if(r.pending[k]||t-(r.cool[k]||0)<90000)continue;r.cool[k]=t;r.pending[k]={signalAt:t,entry:null};}
    }
    persist();
  }
  function snapshot(){return {startedAt:state.startedAt,error,serverAt:now(),symbols:[...records].map(([symbol,r])=>({symbol,status:r.status,tradeAt:r.lastAt,bookAt:r.book?.at||0,seconds:r.bars.length,models:Object.keys(LABELS).map(code=>({code,label:LABELS[code],...stat(symbol,code)}))})),history:state.history};}
  function stop(){for(const [s,r] of records)for(const k of Object.keys(r.pending))finish(s,r,k,now(),'服务重启');persist()}
  return {onTrade,onBook,tick,snapshot,stop};
}
module.exports={createResearch,classify,depthRow,CFG};
