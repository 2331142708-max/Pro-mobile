'use strict';
/** Contract Lens Pro — public market data only. No API keys, orders, or account data. */
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {URL}=require('node:url');
const {evaluateReview,COST}=require('./review');
const {evaluateTwenty}=require('./twenty');
const {createPaperTrader}=require('./paper');
const {createReviewHistory}=require('./forward-review');
const {VERSION:RULE_VERSION,binanceBar,receiveBars,analyze,buySell,startPatternFeed}=require('./pattern-feed');
const {createPro2}=require('./pro2-engine');
const {createPro2Trades}=require('./pro2-trades');
const {createResearch:createHft60}=require('./hft60-research');
const hft60Page=require('./hft60-page');
const {createExtremeScanner,isCryptoContract}=require('./extreme-scanner');

const PORT=Number(process.env.PORT||3088);
const STRUCTURE_ONLY=true; // Pause legacy market analysis while the independent historical structure study runs.
const ENABLE_LEGACY=false; // Five-contract mode: no legacy scanning or paper polling.
const FIVE_SYMBOLS=Object.freeze(['BTCUSDT','BTCUSDC','ETHUSDT','ETHUSDC','ZECUSDT']);
const allowedSymbol=s=>FIVE_SYMBOLS.includes(s);
const LIVE_SYMBOLS=Object.freeze(['BTCUSDT','EVAAUSDT']);
const isLiveSymbol=s=>LIVE_SYMBOLS.includes(s);
const researchSymbols=[...LIVE_SYMBOLS];
const BINANCE=(process.env.BINANCE_BASE||'https://fapi.binance.com').replace(/\/$/,'');
const OKX=(process.env.OKX_BASE||'https://www.okx.com').replace(/\/$/,'');
const BINANCE_WS='wss://fstream.binance.com/market/stream?streams=';
const OKX_WS=process.env.OKX_WS||'wss://ws.okx.com/ws/v5/public';
const volumePath=process.env.RAILWAY_VOLUME_MOUNT_PATH;
const dataPath=volumePath||path.join(__dirname,'data');
const DB_FILE=path.join(dataPath,'signals-five.json');
const reviewHistory=createReviewHistory({file:path.join(dataPath,'review-signals-five.json'),binance:BINANCE,okx:OKX,json});
const trial=JSON.parse(process.env.CONTRACT_LENS_PAPER_TRIAL||'null');
const allMultiple=process.env.CONTRACT_LENS_PAPER_ALL_MULTIPLE==='1';
const reverse=process.env.CONTRACT_LENS_PAPER_REVERSE==='1';
const paper=createPaperTrader({file:path.join(dataPath,reverse?'paper-reverse-orders-five.json':'paper-orders-five.json'),binance:BINANCE,okx:OKX,json,
  funding:reviewHistory.funding,quality:reviewHistory.paperQuality,durable:!!volumePath,log,trial,allMultiple,
  stoppedAt:Number(process.env.CONTRACT_LENS_PAPER_STOPPED_AT)||0,reverse});
const MARKETS=new Map();
const pro2=createPro2({markets:MARKETS,json,binance:BINANCE,okx:OKX,log,stopped:()=>stop,dataDir:dataPath,allowedSymbols:researchSymbols,onClosedBars:(m,rows,computed,t)=>alignedStudy.observe(m,rows,computed,t)});

/* Read-only BTCUSDT signal lab imported from the supplied component's source
 * commit. Inlined to comply with the existing deployment file allowlist. */
function createLab({initial=null,save=()=>{},now=Date.now,enabled=true,error=""}={}){
  const config=Object.freeze({symbol:"BTCUSDT",capital:1000,margin:100,leverage:125,tp:15,sl:15,fee:0,maxGapMs:6000});
  const labels={consensus3:"方案1 · 三模型同向",consensus32:"方案2 · 三同向＋两结果一致",consensus51:"方案3 · 五同向＋一正确",consensus24:"方案4 · 两同向＋四正确或温和",consensus55:"方案5 · 五同向＋五正确"};
  const codes=Object.keys(labels);
  const newAccount=(startedAt)=>({startedAt,balance:1000,wins:0,losses:0,invalid:0,skipped:0,observedNet:0,peak:1000,maxDrawdown:0,bySymbol:{},positions:{},lastTurn:{}});
  const fresh=()=>{const t=now();return {version:1,startedAt:t,accounts:Object.fromEntries(codes.map(code=>[code,newAccount(t)])),history:[]}};
  const s=initial||fresh();
  if(s.version!==1||!s.accounts||!Array.isArray(s.history)||!Number.isFinite(s.startedAt)||['consensus3','consensus32'].some(k=>!s.accounts[k]))throw Error("模拟记录格式不兼容");
  for(const k of codes){
    if(!s.accounts[k])s.accounts[k]=newAccount(now());
    const a=s.accounts[k];
    if(!Number.isFinite(a.balance)||!a.positions||!a.lastTurn||!a.bySymbol)throw Error("模拟记录格式不兼容");
    if(!Number.isFinite(a.startedAt))a.startedAt=s.startedAt;
  }
  let failure=error,alive=enabled&&!error,latestAt=0;
  const round=x=>Math.round(x*10000)/10000;
  const used=a=>Object.values(a.positions).reduce((n,p)=>n+p.margin,0);
  const lossLimit=500;
  const netTotal=()=>round(codes.reduce((n,k)=>n+s.accounts[k].balance-config.capital,0));
  function enforceLossLimit(t){if(!s.lossStoppedAt&&netTotal()<=-lossLimit){s.lossStoppedAt=t;return true}return false}
  function persist(){if(!alive)return;try{save(s)}catch(e){failure="保存失败，已暂停模拟："+String(e.message||e).slice(0,120);alive=false}}
  function stat(a,symbol){return a.bySymbol[symbol]||(a.bySymbol[symbol]={wins:0,losses:0,invalid:0,skipped:0,net:0,observedNet:0})}
  function finish(code,symbol,p,at,reason,price=null,observed=null){
    const a=s.accounts[code],b=stat(a,symbol);
    const pnl=reason==="tp"?config.tp:reason==="sl"?-config.sl:0;
    delete a.positions[symbol];
    if(reason==="tp"){a.wins++;b.wins++}
    else if(reason==="sl"){a.losses++;b.losses++}
    else {a.invalid++;b.invalid++}
    a.balance=round(a.balance+pnl);b.net=round(b.net+pnl);
    if(observed!==null){a.observedNet=round(a.observedNet+observed);b.observedNet=round(b.observedNet+observed)}
    a.peak=Math.max(a.peak,a.balance);a.maxDrawdown=Math.max(a.maxDrawdown,round(a.peak-a.balance));
    s.history.unshift({code,label:labels[code],symbol,turnAt:p.turnAt,detectedAt:p.detectedAt,entryAt:p.entryAt??null,entry:p.entry??null,exitAt:at,exit:price,reason,pnl:reason==="tp"||reason==="sl"?pnl:null,observedPnl:observed});
    if(s.history.length>2000)s.history.length=2000;
  }
  // A restart cannot recreate the unseen path. Never count an interrupted position as a winner.
  if(alive){let changed=false;for(const code of codes)for(const [sym,p] of Object.entries(s.accounts[code].positions)){finish(code,sym,p,now(),"restart");changed=true}if(enforceLossLimit(now()))changed=true;if(changed)persist()}
  // The inputs are completed 60-second observations, never active entry signals.
  // One distinct combination per ledger. Old records and stale observations do not vote.
  function scan(symbol,study,t=now()){
    if(symbol!==config.symbol||s.lossStoppedAt||!alive||!study?.enabled||!Number.isFinite(study.latestAt)||t-study.latestAt>config.maxGapMs||study.latestAt>t+1000)return false;
    const codes5=['exhaustion','failed_break','absorption','ofi','vwap'];
    const votes=codes5.map(k=>(study.history||[]).find(x=>x.code===k&&x.reason==='complete')).filter(x=>x&&Number.isFinite(x.change)&&Number.isFinite(x.endAt)&&x.endAt>=s.startedAt&&x.endAt<=study.latestAt&&t-x.endAt<=300000&&['回升','回落'].includes(x.direction)&&(x.code!=='ofi'||Number.isFinite(study.bookAt)&&t-study.bookAt<=10000));
    let dirty=false,entered=false;
    for(const code of codes){
      const a=s.accounts[code];
      const eligible=votes.filter(x=>x.endAt>=a.startedAt);
      const up=eligible.filter(x=>x.direction==='回升'),down=eligible.filter(x=>x.direction==='回落');
      // Direction ties are ambiguous, so they are not counted as directional samples.
      const agreeing=up.length>down.length?up:down.length>up.length?down:[];
      if(!agreeing.length)continue;
      const direction=agreeing[0].direction==='回升'?1:-1;
      const counts={correct:0,wrong:0,flat:0};
      for(const x of agreeing)counts[x.change>.005?'correct':x.change<-.005?'wrong':'flat']++;
      let qualifies=false,inputs=agreeing;
      if(code==='consensus3')qualifies=agreeing.length>=3;
      else if(code==='consensus32')qualifies=agreeing.length>=3&&Math.max(...Object.values(counts))>=2;
      else if(code==='consensus51')qualifies=agreeing.length===5&&counts.correct>=1;
      else if(code==='consensus24'){qualifies=agreeing.length>=2&&eligible.filter(x=>x.change>=-.005).length>=4;inputs=eligible}
      else if(code==='consensus55')qualifies=agreeing.length===5&&counts.correct===5;
      if(!qualifies)continue;
      const key=inputs.map(x=>x.code+':'+x.endAt+':'+x.direction).sort().join('|');
      if(a.lastTurn[symbol]===key)continue;
      a.lastTurn[symbol]=key;dirty=true;
      if(a.positions[symbol]||a.balance-used(a)<config.margin){a.skipped++;stat(a,symbol).skipped++;continue}
      a.positions[symbol]={symbol,code,direction,turnAt:Math.max(...inputs.map(x=>x.endAt)),detectedAt:t,afterAt:study.latestAt,margin:config.margin,entry:null,lastAt:t};
      entered=true;
    }
    if(dirty)persist();
    return entered;
  }
  function trade(symbol,price,at,t=now()){
    if(symbol!==config.symbol)return;
    if(!alive||!Number.isFinite(price)||price<=0||!Number.isFinite(at)||t-at>config.maxGapMs||at>t+1000)return;
    latestAt=Math.max(latestAt,at);let changed=false;
    for(const code of codes){
      const p=s.accounts[code].positions[symbol];if(!p)continue;
      if(p.entry===null){
        if(t-p.detectedAt>config.maxGapMs){finish(code,symbol,p,t,"gap");changed=true;continue}
        if(at<=p.afterAt||at<p.detectedAt)continue;
        p.entry=price;p.entryAt=at;p.lastAt=at;changed=true;continue;
      }
      if(at<p.lastAt)continue;
      if(at-p.lastAt>config.maxGapMs){finish(code,symbol,p,t,"gap");changed=true;continue}
      p.lastAt=at;
      const raw=p.direction*(price/p.entry-1)*p.margin*config.leverage;
      if(raw>=config.tp-1e-8||raw<=-config.sl+1e-8){finish(code,symbol,p,at,raw>0?"tp":"sl",price,round(raw));changed=true;if(enforceLossLimit(t))break}
    }
    if(s.lossStoppedAt){for(const code of codes)for(const [sym,p] of Object.entries(s.accounts[code].positions)){finish(code,sym,p,t,"loss_limit");changed=true}}
    if(changed)persist();
  }
  function sweep(t=now()){
    if(!alive)return;let changed=false;
    for(const code of codes)for(const [sym,p] of Object.entries(s.accounts[code].positions))if(t-p.lastAt>config.maxGapMs){finish(code,sym,p,t,"gap");changed=true}
    if(changed)persist();
  }
  function snapshot(t=now()){
    return {version:"swing-consensus-lab-btc-v1",symbol:config.symbol,config,startedAt:s.startedAt,serverAt:t,latestAt,enabled:alive,error:failure,lossGuard:{limit:lossLimit,net:netTotal(),stoppedAt:s.lossStoppedAt||null},
      accounts:codes.map(code=>{const a=s.accounts[code],count=a.wins+a.losses;return {code,label:labels[code],startedAt:a.startedAt,balance:a.balance,net:round(a.balance-config.capital),reserved:used(a),active:Object.keys(a.positions).length,wins:a.wins,losses:a.losses,invalid:a.invalid,skipped:a.skipped,observedNet:a.observedNet,maxDrawdown:a.maxDrawdown,winRate:count?round(a.wins/count*100):null,bySymbol:a.bySymbol}}),
      history:s.history.slice(0,100)};
  }
  return {scan,trade,sweep,snapshot,flush:persist};
}

function openSignalLab({file,log=()=>{}}){
 let initial=null,error='';
 try{if(fs.existsSync(file))initial=JSON.parse(fs.readFileSync(file,'utf8'))}catch(e){error='无法读取已有记录，已暂停：'+e.message;}
 const save=state=>{fs.mkdirSync(path.dirname(file),{recursive:true});const tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(state));fs.renameSync(tmp,file)};
 try{return createLab({initial,save,error})}catch(e){log('SIGNAL_LAB '+e.message);return createLab({enabled:false,error:'已有记录不兼容，已暂停：'+e.message})}
}


// Forward-only, unleveraged event study. Descriptive rules are research
// assumptions, not validated entries. No orders, money, or account balance.

// Fixed-horizon forward observational audit. No forecasts, leverage,
// execution, position sizing or selection of an optimal trading horizon.
function createHorizonAudit({initial=null,save=()=>{},now=Date.now,enabled=true,error=''}={}){
  const labels={ssr:'原SSR',exhaustion:'动能衰竭',failed_break:'假突破回归',absorption:'主动成交吸收',ofi:'订单流失衡（近似）',vwap:'VWAP均值回归'};
  const codes=Object.keys(labels),minutes=[2,3,4,5],gap=6000,flat=.005;
  const empty=()=>({n:0,same:0,opposite:0,flat:0,interrupted:0,sum:0,adverse:0,held:0});
  const fresh=()=>({version:1,startedAt:now(),models:Object.fromEntries(codes.map(k=>[k,{pending:null,lastEvent:0,skipped:0,windows:Object.fromEntries(minutes.map(m=>[m,empty()]))}])),history:[]});
  const st=initial||fresh();
  if(st.version!==1||!Array.isArray(st.history)||codes.some(k=>!st.models?.[k]||minutes.some(m=>!Number.isFinite(st.models[k].windows?.[m]?.n))))throw Error('周期复核记录不兼容');
  let alive=enabled&&!error,failure=error,latestAt=0;
  function persist(){if(!alive)return;try{save(st)}catch(e){alive=false;failure='保存失败，复核暂停：'+String(e.message||e).slice(0,100)}}
  function record(k,m,p,reason,at,value=null){
    const w=st.models[k].windows[m],valid=reason==='complete'&&Number.isFinite(value);
    if(valid){
      w.n++;w.sum+=value;w.adverse+=p.adverse;
      if(value>flat)w.same++;else if(value< -flat)w.opposite++;else w.flat++;
      if(value>flat&&p.adverse<=flat)w.held++;
    }else w.interrupted++;
    st.history.unshift({code:k,minutes:m,category:p.direction===1?'回升':'回落',endedAt:at,reason,change:valid?value:null,adverse:valid?p.adverse:null});
    st.history=st.history.slice(0,300);
  }
  function invalidate(k,reason,t){
    const model=st.models[k],p=model.pending;if(!p)return false;
    for(const m of minutes)if(!p.done[m])record(k,m,p,reason,t);
    model.pending=null;return true;
  }
  if(alive){let dirty=false;for(const k of codes)if(invalidate(k,'restart',now()))dirty=true;if(dirty)persist()}
  function event(k,direction,sourceAt,t=now()){
    if(!alive||!codes.includes(k)||![1,-1].includes(direction)||!Number.isFinite(sourceAt)||sourceAt<=0||sourceAt>t+1000||t-sourceAt>gap)return false;
    const model=st.models[k];if(sourceAt<=model.lastEvent)return false;
    model.lastEvent=sourceAt;
    if(model.pending){model.skipped++;persist();return false}
    // No retrospective fill. Reference is a subsequent real public print.
    model.pending={direction,sourceAt,detectedAt:t,entryAt:null,reference:null,lastAt:null,adverse:0,done:{}};
    persist();return true;
  }
  function trade(symbol,price,at,t=now()){
    if(!alive||symbol!=='BTCUSDT'||!Number.isFinite(price)||price<=0||!Number.isFinite(at)||at<=0||at>t+1000||t-at>gap||at<latestAt)return;
    latestAt=at;let changed=false;
    for(const k of codes){
      const model=st.models[k],p=model.pending;if(!p)continue;
      if(p.entryAt===null){
        if(t-p.detectedAt>gap){changed=invalidate(k,'gap',t)||changed;continue}
        if(at<=p.sourceAt)continue;
        p.entryAt=at;p.reference=price;p.lastAt=at;changed=true;continue;
      }
      if(at<p.lastAt)continue;
      if(at-p.lastAt>gap){changed=invalidate(k,'gap',t)||changed;continue}
      p.lastAt=at;
      const value=p.direction*100*(price/p.reference-1);
      p.adverse=Math.max(p.adverse,-value,0);
      for(const m of minutes){
        if(p.done[m]||at<p.entryAt+m*60000)continue;
        record(k,m,p,'complete',at,value);p.done[m]=true;changed=true;
      }
      if(p.done[5])model.pending=null;
    }
    if(changed)persist();
  }
  function sweep(t=now()){
    if(!alive)return;let changed=false;
    for(const k of codes){const p=st.models[k].pending;if(p&&t-(p.lastAt??p.detectedAt)>gap)changed=invalidate(k,'gap',t)||changed}
    if(changed)persist();
  }
  function snapshot(t=now()){
    return {enabled:alive,error:failure,startedAt:st.startedAt,latestAt,serverAt:t,models:codes.map(code=>{const m=st.models[code];return {code,label:labels[code],skipped:m.skipped,pending:!!m.pending,windows:minutes.map(minute=>{const w=m.windows[minute];return {minute,n:w.n,same:w.same,opposite:w.opposite,flat:w.flat,interrupted:w.interrupted,mean:w.n?w.sum/w.n:null,meanAdverse:w.n?w.adverse/w.n:null,held:w.held}})}}),history:st.history.slice(0,24)};
  }
  return {event,trade,sweep,snapshot,flush:persist};
}
function openHorizonAudit(file){
  let initial=null,error='';
  try{if(fs.existsSync(file))initial=JSON.parse(fs.readFileSync(file,'utf8'))}catch(e){error='已有复核记录无法读取'}
  const save=state=>{fs.mkdirSync(path.dirname(file),{recursive:true});const tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(state),{mode:0o600});fs.renameSync(tmp,file)};
  try{return createHorizonAudit({initial,save,error})}catch(e){return createHorizonAudit({enabled:false,error:'复核记录格式不兼容'})}
}

const horizonAudit=openHorizonAudit(path.join(dataPath,'btc-horizon-audit-v1.json'));
function createShortStudy({initial=null,save=()=>{},now=Date.now,enabled=true,error='',onEvent=()=>{}}={}){
  const definitions={
    exhaustion:{label:'动能衰竭反转',note:'比较连续价格变化、成交额和主动成交力量是否减弱'},
    failed_break:{label:'假突破回归',note:'观察前区间被突破后是否实际返回区间'},
    absorption:{label:'主动成交吸收',note:'观察主动成交偏向与实际价格位移是否背离；不推断隐藏挂单'},
    ofi:{label:'订单流失衡（快照近似）',note:'买一卖一价格与数量变化、主动成交和价格变化；不等同全量挂撤单事件'},
    vwap:{label:'VWAP均值回归',note:'真实成交额/成交数量计算滚动VWAP；按震荡或方向性样本分别统计'}
  };
  const codes=Object.keys(definitions),horizon=60000,maxGap=6000;
  const stats=()=>({samples:0,aligned:0,opposite:0,flat:0,invalid:0,sum:0,absolute:0,byRegime:{},byDirection:{}});
  const fresh=()=>({version:1,startedAt:now(),models:Object.fromEntries(codes.map(k=>[k,{stats:stats(),pending:null,lastEventAt:0}])),history:[]});
  const state=initial||fresh();
  if(state.version!==1||!Array.isArray(state.history)||codes.some(k=>!state.models?.[k]?.stats))throw Error('研究记录不兼容');
  let alive=enabled&&!error,failure=error,latestAt=0,bookAt=0,lastTrade=null,previousBook=null;
  const buckets=[],books=[],ready={};
  function persist(){if(!alive)return;try{save(state)}catch(e){alive=false;failure='保存失败，研究暂停：'+String(e.message||e).slice(0,100)}}
  function result(st,value){
    st.samples++;st.sum+=value;st.absolute+=Math.abs(value);
    if(value>.005)st.aligned++;else if(value<-.005)st.opposite++;else st.flat++;
  }
  function finalize(key,reason,at,price=null){
    const m=state.models[key],p=m.pending;if(!p)return;
    const value=reason==='complete'&&Number.isFinite(price)&&p.price>0?p.direction*100*(price/p.price-1):null;
    if(value===null)m.stats.invalid++;
    else{
      result(m.stats,value);
      const regime=m.stats.byRegime[p.regime]||(m.stats.byRegime[p.regime]=stats());result(regime,value);
      const direction=p.direction>0?'回升':'回落',part=m.stats.byDirection[direction]||(m.stats.byDirection[direction]=stats());result(part,value);
    }
    state.history.unshift({code:key,label:definitions[key].label,direction:p.direction>0?'回升':'回落',regime:p.regime,startAt:p.at,endAt:at,reference:p.price,endPrice:price,change:value,reason});
    state.history=state.history.slice(0,1000);m.pending=null;
  }
  if(alive){let changed=false;for(const key of codes)if(state.models[key].pending){finalize(key,'restart',now());changed=true}if(changed)persist()}
  function onTrade(symbol,price,at,side,notional,t=now()){
    if(!alive||symbol!=='BTCUSDT'||!Number.isFinite(price)||price<=0||!Number.isFinite(at)||t-at>maxGap||at>t+1000||!['buy','sell'].includes(side)||!Number.isFinite(notional)||notional<=0||at<latestAt)return;
    const gap=latestAt&&at-latestAt>maxGap;
    if(gap){buckets.length=0;for(const k of codes)ready[k]='成交断流，重新积累样本'}
    let changed=false;
    for(const k of codes){const p=state.models[k].pending;if(!p)continue;
      if(gap||at-p.lastAt>maxGap){finalize(k,'gap',t);changed=true}
      else if(at>=p.at+horizon){finalize(k,'complete',at,price);changed=true}
      else p.lastAt=at;
    }
    latestAt=at;lastTrade={price,at};const sec=Math.floor(at/1000)*1000;
    let b=buckets.at(-1);if(!b||b.t!==sec){b={t:sec,o:price,h:price,l:price,c:price,buy:0,sell:0,qty:0,notional:0};buckets.push(b)}
    b.h=Math.max(b.h,price);b.l=Math.min(b.l,price);b.c=price;b[side]+=notional;b.qty+=notional/price;b.notional+=notional;
    while(buckets.length&&buckets[0].t<sec-180000)buckets.shift();
    if(changed)persist();
  }
  // Observed top-of-book changes from successive public snapshots; changes
  // between snapshots are not observed and cancellation is not identifiable.
  function onBook(bid,bidQty,ask,askQty,at,t=now()){
    if(!alive||![bid,bidQty,ask,askQty,at].every(Number.isFinite)||!(bid>0&&ask>=bid&&bidQty>=0&&askQty>=0)||Math.abs(t-at)>15000||at<=bookAt)return;
    const b={bid,bidQty,ask,askQty,at},p=previousBook;
    if(p&&at-p.at<=12000){
      const imbalance=(bid>=p.bid?bidQty:0)-(bid<=p.bid?p.bidQty:0)-(ask<=p.ask?askQty:0)+(ask>=p.ask?p.askQty:0);
      const scale=bidQty+askQty+p.bidQty+p.askQty;
      if(scale>0)books.push({at,value:imbalance/scale});
    }else books.length=0;
    previousBook=b;bookAt=at;while(books.length&&books[0].at<at-60000)books.shift();
  }
  function window(a){if(!a.length)return null;const buy=a.reduce((n,b)=>n+b.buy,0),sell=a.reduce((n,b)=>n+b.sell,0),volume=buy+sell;return {o:a[0].o,c:a.at(-1).c,h:Math.max(...a.map(b=>b.h)),l:Math.min(...a.map(b=>b.l)),volume,flow:volume?(buy-sell)/volume:0,qty:a.reduce((n,b)=>n+b.qty,0),notional:a.reduce((n,b)=>n+b.notional,0),n:a.length}}
  const move=(a,b)=>100*(b/a-1);
  function scan(t=now()){
    if(!alive)return;
    let changed=false;
    for(const k of codes){const p=state.models[k].pending;if(p&&t-p.lastAt>maxGap){finalize(k,'gap',t);changed=true}}
    const end=buckets.at(-1)?.t;
    if(!lastTrade||t-latestAt>maxGap||!end||buckets[0].t>end-115000||buckets.some((b,i)=>i&&b.t-buckets[i-1].t>maxGap)){
      for(const k of codes)ready[k]='等待连续约2分钟真实成交';
      if(changed)persist();return;
    }
    // Use completed seconds only. Evaluate one event per model per
    // 60-second observation window; the reference is a later actual print.
    const closed=buckets.filter(b=>b.t<end),recent=window(closed.filter(b=>b.t>=end-15000)),
      prior=window(closed.filter(b=>b.t>=end-45000&&b.t<end-15000)),
      base=window(closed.filter(b=>b.t>=end-120000&&b.t<end-45000)),
      full=window(closed.filter(b=>b.t>=end-120000));
    if(!recent||!prior||!base||!full||recent.n<8||prior.n<16||base.n<40||!full.qty){
      for(const k of codes)ready[k]='有效成交样本不足';if(changed)persist();return;
    }
    const displacement=move(full.o,full.c),range=move(full.l,full.h),
      regime=range>0&&Math.abs(displacement)/range>=.65?'方向性':'震荡',
      d0=move(prior.o,prior.c),d1=move(recent.o,recent.c),
      candidates={exhaustion:0,failed_break:0,absorption:0,ofi:0,vwap:0};
    if(Math.abs(d0)>.025&&d0*d1<0&&recent.volume/15<prior.volume/30&&Math.abs(recent.flow)<Math.abs(prior.flow))candidates.exhaustion=-Math.sign(d0);
    if(prior.l<base.l&&recent.c>base.l&&recent.c<base.h)candidates.failed_break=1;
    else if(prior.h>base.h&&recent.c<base.h&&recent.c>base.l)candidates.failed_break=-1;
    if(Math.abs(recent.flow)>.35&&Math.abs(d1)<.015&&recent.volume/15>=prior.volume/30)candidates.absorption=-Math.sign(recent.flow);
    const goodBooks=books.filter(b=>b.at>=t-30000);
    if(goodBooks.length>=3&&t-bookAt<=10000){
      const flow=goodBooks.reduce((n,b)=>n+b.value,0)/goodBooks.length;
      if(Math.abs(flow)>.12&&flow*recent.flow>0&&flow*d1>0)candidates.ofi=Math.sign(flow);
      ready.ofi='真实买一卖一连续快照（近似OFI）';
    }else ready.ofi='等待连续盘口数量快照；不推断撤单';
    const vw=full.notional/full.qty,dev=move(vw,prior.c),closer=Math.abs(move(vw,recent.c))<Math.abs(dev);
    if(Math.abs(dev)>.025&&closer&&dev*d1<0)candidates.vwap=-Math.sign(dev);
    for(const k of codes){
      if(k!=='ofi')ready[k]='公开成交样本已就绪';
      const m=state.models[k],direction=candidates[k];
      // Count only a new occurrence, rather than resampling an unchanged condition.
      const prev=m.lastCondition||0;m.lastCondition=direction;
      if(!direction||direction===prev||m.pending||t-m.lastEventAt<horizon)continue;
      m.lastEventAt=t;
      m.pending={direction,regime,at:lastTrade.at,price:lastTrade.price,lastAt:lastTrade.at};
      onEvent(k,direction,lastTrade.at,t);changed=true;
    }
    if(changed)persist();
  }
  function summarize(st){
    return {samples:st.samples,aligned:st.aligned,opposite:st.opposite,flat:st.flat,invalid:st.invalid,mean:st.samples?st.sum/st.samples:null,alignment:st.samples?100*st.aligned/st.samples:null};
  }
  function snapshot(t=now()){
    return {enabled:alive,error:failure,startedAt:state.startedAt,latestAt,bookAt,serverAt:t,horizonSeconds:horizon/1000,
      models:codes.map(code=>{const m=state.models[code],st=m.stats;return {code,...definitions[code],status:ready[code]||'等待真实样本',...summarize(st),active:!!m.pending,
        byRegime:Object.fromEntries(Object.entries(st.byRegime).map(([k,v])=>[k,summarize(v)])),byDirection:Object.fromEntries(Object.entries(st.byDirection).map(([k,v])=>[k,summarize(v)]))}}),history:state.history.slice(0,100)};
  }
  return {onTrade,onBook,scan,snapshot,flush:persist};
}
function openShortStudy(file){
  let initial=null,error='';
  try{if(fs.existsSync(file))initial=JSON.parse(fs.readFileSync(file,'utf8'))}catch(e){error='已有研究记录读取失败'}
  const save=state=>{fs.mkdirSync(path.dirname(file),{recursive:true});const temp=file+'.tmp';fs.writeFileSync(temp,JSON.stringify(state),{mode:0o600});fs.renameSync(temp,file)};
  try{return createShortStudy({initial,save,error,onEvent:(k,d,at,t)=>horizonAudit.event(k,d,at,t)})}catch(e){return createShortStudy({enabled:false,error:'已有研究记录格式不兼容'})}
}

const shortStudy=openShortStudy(path.join(dataPath,'btc-short-observation-v1.json'));

// Reverse-pattern retrospective paper study, isolated from current market views.
// Reference is the first full hourly bar after observation, only evaluated once closed.
// OHLC does not reveal intrabar order or actual fills.
function createAlignedStudy({initial=null,save=()=>{},now=Date.now,enabled=true,error=''}={}){
  const step=3600000,capital=1000,margin=100,leverage=125,tp=45,sl=20,lossLimit=500;
  const state=initial||{version:1,startedAt:now(),accounts:{},history:[],total:{net:0,wins:0,losses:0,ambiguous:0,invalid:0,skipped:0},stoppedAt:null};
  if(state.version!==1||!Number.isFinite(state.startedAt)||!state.accounts||!Array.isArray(state.history)||!state.total)throw Error('同向研究记录不兼容');
  let alive=enabled&&!error,failure=error,dirty=!initial;
  const round=x=>Math.round(x*100)/100;
  function flush(){if(!alive||!dirty)return;try{save(state);dirty=false}catch(e){alive=false;failure='保存失败，研究已暂停'}}
  function account(m){return state.accounts[m.symbol]||(state.accounts[m.symbol]={symbol:m.symbol,label:m.displaySymbol||m.symbol,balance:capital,peak:capital,drawdown:0,wins:0,losses:0,ambiguous:0,invalid:0,skipped:0,seenAt:0,pending:null})}
  function finish(a,reason,at,pnl){
    const p=a.pending;
    if(!p)return;
    if(reason==='tp'){a.wins++;state.total.wins++}
    else if(reason==='sl'||reason==='ambiguous'){a.losses++;state.total.losses++;if(reason==='ambiguous'){a.ambiguous++;state.total.ambiguous++}}
    else {a.invalid++;state.total.invalid++}
    if(Number.isFinite(pnl)){a.balance=round(a.balance+pnl);state.total.net=round(state.total.net+pnl);a.peak=Math.max(a.peak,a.balance);a.drawdown=Math.max(a.drawdown,round(a.peak-a.balance));}
    state.history.unshift({symbol:a.symbol,label:a.label,names:p.names,original:p.original,observedAt:p.observedAt,entryAt:p.entryAt??null,exitAt:at,durationMs:p.entryAt==null?null:Math.max(0,at-p.entryAt),reason,pnl:Number.isFinite(pnl)?pnl:null});
    state.history=state.history.slice(0,2000);a.pending=null;dirty=true;
    if(state.total.net<=-lossLimit&&!state.stoppedAt)state.stoppedAt=at;
  }
  function observe(m,rows,computed,t=now()){
    if(!alive||!Array.isArray(rows)||!rows.length)return;
    let a=state.accounts[m.symbol];
    const p=a?.pending;
    if(p){
      const firstNeeded=p.nextAt??p.startAt;
      if(rows[0].t>firstNeeded){finish(a,'gap',t,null)}
      else for(const b of rows){
        if(!a.pending)break;
        if(b.t<(p.nextAt??p.startAt))continue;
        if(b.t!==(p.nextAt??p.startAt)||b.t+step>t||!(b.o>0&&b.h>=b.o&&b.l>0&&b.l<=b.o)){finish(a,'gap',t,null);break}
        if(p.entry==null){p.entry=b.o;p.entryAt=b.t;}
        // Normalized theoretical P/L only, not actual exchange liquidation.
        const direction=p.original==='up'?1:-1,notional=margin*leverage;
        const best=direction*( (direction===1?b.h:b.l)/p.entry-1)*notional;
        const worst=direction*( (direction===1?b.l:b.h)/p.entry-1)*notional;
        const tpHit=best>=tp-1e-8, slHit=worst<=-sl+1e-8;
        if(slHit||tpHit){finish(a,slHit?(tpHit?'ambiguous':'sl'):'tp',b.t+step,slHit?-sl:tp);break}
        p.nextAt=b.t+step;dirty=true;
      }
    }
    if(!computed?.ready||!Array.isArray(computed.matches)||computed.closedAt<state.startedAt||state.stoppedAt)return;
    if(!computed.matches.length)return;
    a=a||account(m);
    if(a.seenAt>=computed.closedAt)return;
    a.seenAt=computed.closedAt;dirty=true;
    if(a.pending||a.balance<margin||a.drawdown>=lossLimit||computed.matches.length!==1||state.total.net-(Object.values(state.accounts).filter(x=>x.pending).length+1)*sl < -lossLimit){a.skipped++;state.total.skipped++;return}
    const hit=computed.matches[0];
    if(!['up','down'].includes(hit.direction)||!Array.isArray(hit.names)||!hit.names.length)return;
    a.pending={original:hit.direction,names:[...new Set(hit.names)],observedAt:t,startAt:Math.ceil((t+1)/step)*step,entry:null,entryAt:null};
  }
  function snapshot(t=now()){
    const list=Object.values(state.accounts);
    return {version:'aligned-1h-review-v1',enabled:alive,error:failure,startedAt:state.startedAt,serverAt:t,config:{capital,margin,leverage,tp,sl,lossLimit},stoppedAt:state.stoppedAt,total:state.total,accountCount:list.length,active:list.filter(a=>a.pending).length,accounts:list.map(a=>({symbol:a.symbol,label:a.label,balance:a.balance,net:round(a.balance-capital),wins:a.wins,losses:a.losses,ambiguous:a.ambiguous,invalid:a.invalid,skipped:a.skipped,drawdown:a.drawdown})).sort((a,b)=>a.symbol.localeCompare(b.symbol)),history:state.history.slice(0,100)};
  }
  return {observe,flush,snapshot};
}
function openAlignedStudy(file){
  let initial=null,error='';
  try{if(fs.existsSync(file))initial=JSON.parse(fs.readFileSync(file,'utf8'))}catch{error='原研究记录读取失败'}
  const save=state=>{fs.mkdirSync(path.dirname(file),{recursive:true});const tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(state),{mode:0o600});fs.renameSync(tmp,file)};
  try{return createAlignedStudy({initial,save,error})}catch{return createAlignedStudy({enabled:false,error:'记录格式不兼容'})}
}
const alignedStudy=openAlignedStudy(path.join(dataPath,'aligned-1h-pattern-review-v1.json'));

const dailySignalFile=path.join(dataPath,'extreme-daily-signals-v1.json');
const extremeScanner=createExtremeScanner({binance:BINANCE,okx:OKX,log,dailyLoad:()=>{try{return JSON.parse(fs.readFileSync(dailySignalFile,'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}},dailySave:state=>{fs.mkdirSync(dataPath,{recursive:true});const tmp=dailySignalFile+'.tmp';fs.writeFileSync(tmp,JSON.stringify(state),{mode:0o600});fs.renameSync(tmp,dailySignalFile);}});
const hft60=createHft60({symbols:LIVE_SYMBOLS,file:path.join(dataPath,'hft60-research-v1.json'),log});
const pro2Trades=createPro2Trades({markets:MARKETS,log,stopped:()=>stop,onTrade:(symbol,price,at,side,amount)=>{try{hft60.onTrade(symbol,price,at,side,amount)}catch(e){log('HFT60_TRADE_ERROR '+String(e.message||e).slice(0,100))}if(symbol==='BTCUSDT'){shortStudy.onTrade(symbol,price,at,side,amount);horizonAudit.trade(symbol,price,at)}}});

// Retain observed SSR events, not future trade signals. The 60-second window
// measures the outcome, rather than extending validity of the original rule.
function createSwingFollow({initial=null,save=()=>{},now=Date.now,symbols=[],enabled=true,error='',onEvent=()=>{}}={}){
  const duration=60000,gap=6000;
  const fresh=()=>({version:1,startedAt:now(),items:{}});
  const state=initial||fresh();
  if(state.version!==1||!state.items||typeof state.items!=='object')throw Error('观察记录格式不兼容');
  let alive=enabled&&!error,failure=error;
  const pending=new Map();
  function slot(symbol){return state.items[symbol]||(state.items[symbol]={active:null,history:[],seenAt:0,stats:{completed:0,interrupted:0,aligned:0,opposite:0,flat:0,kept:0,conditionLost:0,totalConfirmMs:0,totalConditionMs:0}})}
  function persist(){if(!alive)return;try{save(state)}catch(e){alive=false;failure='观察记录保存失败：'+String(e.message||e).slice(0,100)}}
  function finish(v,reason,t,price=null){
    const p=v.active;if(!p)return;
    const valid=reason==='complete'&&Number.isFinite(price)&&price>0;
    const change=valid?100*(price/p.reference-1):null;
    const signed=change===null?null:p.direction*change;
    const elapsed=Math.max(0,Math.min(duration,(p.lastAt||p.confirmedAt)-p.confirmedAt));
    const kept=valid&&!p.lostAt;
    const conditionMs=Math.max(0,Math.min(duration,(p.lostAt||p.lastAt||p.confirmedAt)-p.confirmedAt));
    const record={...p,endedAt:t,reason,change,signed,elapsedMs:elapsed,conditionMs,kept};
    v.history.unshift(record);v.history=v.history.slice(0,100);v.active=null;
    const st=v.stats;
    if(valid){
      st.completed++;st.totalConfirmMs+=Math.max(0,p.confirmedAt-p.firstAt);st.totalConditionMs+=conditionMs;
      if(kept)st.kept++;else st.conditionLost++;
      if(signed>.005)st.aligned++;else if(signed<-.005)st.opposite++;else st.flat++;
    }else st.interrupted++;
  }
  if(alive){
    let changed=false;
    for(const symbol of Object.keys(state.items)){const v=state.items[symbol];if(v?.active){finish(v,'restart',now());changed=true}}
    if(changed)persist();
  }
  function observe(symbol,view,t=now()){
    if(!alive||!symbols.includes(symbol))return;
    const v=slot(symbol),p=v.active;
    const at=view?.latestAt,price=view?.price;
    const good=!!view?.ready&&Number.isFinite(at)&&at>0&&at<=t+1000&&t-at<=gap&&Number.isFinite(price)&&price>0;
    const phase=view?.phase,code=phase?.code||'';
    const observed=good&&/^(up|down)_(early|elapsed)$/.test(code)&&Number.isFinite(phase.turnAt)&&phase.turnAt<=at;
    const direction=observed?(code.startsWith('up')?1:-1):0;
    if(p){
      if(!good){
        pending.delete(symbol);
        // A transient missing view is not a fabricated reversal. Only an
        // actual sample gap invalidates the whole outcome.
        if(t-p.lastAt>gap){finish(v,'gap',t);persist()}
        return;
      }
      if(at<=p.lastAt)return;
      if(at-p.lastAt>gap){finish(v,'gap',t);pending.delete(symbol);persist();return}
      p.lastAt=at;p.lastPrice=price;
      // Original classification may expire naturally. Track that loss of
      // condition separately from the actually measured price outcome.
      if(!p.lostAt&&(!observed||direction!==p.direction||phase.turnAt!==p.turnAt)){
        p.lostAt=at;p.lossReason=observed&&direction!==p.direction?'原分类发生反向变化':'原分类条件不再满足';persist();
      }
      if(at>=p.confirmedAt+duration){finish(v,'complete',at,price);persist()}
      return;
    }
    if(!observed){pending.delete(symbol);return}
    if(phase.turnAt<=v.seenAt){pending.delete(symbol);return}
    const c=pending.get(symbol);
    // Two distinct public samples for stable display; not a new strategy.
    if(!c||c.turnAt!==phase.turnAt||c.direction!==direction||at-c.lastAt>3000){
      pending.set(symbol,{turnAt:phase.turnAt,direction,firstAt:at,lastAt:at});return;
    }
    if(at<=c.lastAt)return;
    if(at-c.firstAt<1000)return;
    v.seenAt=phase.turnAt;
    v.active={direction,turnAt:phase.turnAt,firstAt:c.firstAt,confirmedAt:at,reference:price,lastPrice:price,lastAt:at,lostAt:null,lossReason:null};
    pending.delete(symbol);persist();onEvent(symbol,direction,at,t);
  }
  function snapshot(symbol,t=now()){
    if(!symbols.includes(symbol))return null;
    const v=state.items[symbol],p=v?.active,c=pending.get(symbol);
    const st=v?.stats||{completed:0,interrupted:0,aligned:0,opposite:0,flat:0,kept:0,conditionLost:0,totalConfirmMs:0,totalConditionMs:0};
    const valid=alive&&p&&t-p.lastAt<=gap&&p.lastAt<=t+1000;
    const history=v?.history||[];
    return {enabled:alive,error:failure,stage:!alive?'paused':p?(valid?(p.lostAt?'lost':'observing'):'gap'):c&&t-c.lastAt<=gap?'checking':history.length?'reviewed':'waiting',durationSeconds:60,
      active:p?{...p,elapsedSeconds:Math.max(0,Math.min(60,Math.floor((p.lastAt-p.confirmedAt)/1000)))}:null,
      last:history[0]||null,history:history.slice(0,10),stats:{...st,meanConfirmMs:st.completed?st.totalConfirmMs/st.completed:null,meanConditionMs:st.completed?st.totalConditionMs/st.completed:null}};
  }
  return {observe,snapshot,flush:persist};
}
function openSwingFollow(file,symbols){
  let initial=null,error='';
  try{if(fs.existsSync(file))initial=JSON.parse(fs.readFileSync(file,'utf8'))}catch(e){error='已有观察记录无法读取'}
  const save=state=>{fs.mkdirSync(path.dirname(file),{recursive:true});const tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(state),{mode:0o600});fs.renameSync(tmp,file)};
  try{return createSwingFollow({initial,save,symbols,error,onEvent:(symbol,d,at,t)=>{if(symbol==='BTCUSDT')horizonAudit.event('ssr',d,at,t)}})}catch(e){return createSwingFollow({symbols,enabled:false,error:'已有观察记录格式不兼容'})}
}

const swingFollow=openSwingFollow(path.join(dataPath,'ssr-follow-v1.json'),researchSymbols);
let signalLabTimer=null;
function scanSignalLab(){
  if(stop)return;
  try{const now=Date.now();try{hft60.tick(symbol=>{const m=MARKETS.get(symbol),info=publicCatalog.get('binance');const row=info?.info?.symbols?.find(x=>x.symbol===symbol);return m&&row&&row.status==='TRADING'&&now-(info?.at||0)<600000&&now-(m.priceAt||0)<15000?{type:m.contractType,quote:m.quoteAsset,volume:m.quoteVolume24h,onboard:Number(row.onboardDate)}:null},now)}catch(e){log('HFT60_TICK_ERROR '+String(e.message||e).slice(0,100))}alignedStudy.flush();horizonAudit.sweep(now);shortStudy.scan(now);for(const symbol of researchSymbols){if(!MARKETS.has(symbol)||(!allowedSymbol(symbol)&&!pro2Trades.getLatestPrint(symbol)))continue;const view=pro2Trades.getSwing(symbol);swingFollow.observe(symbol,view,now)}}
  catch(e){log('SIGNAL_LAB_SCAN '+String(e.message||e).slice(0,120))}
}

let stopPatternFeed;
const state={startedAt:Date.now(),binance:{connected:false,rest:false,ws:false,at:0,error:''},
  okx:{connected:false,rest:false,ws:false,at:0,error:''},historyDone:0,historyTotal:0,
  historyErrors:0,marketSetAt:0,baseCount:0,addedCount:0,lastAnalysis:0,alerts:[],
  okxSymbols:new Map(),okxSubs:new Set(),deep:[],updatedAt:0,wsB:null,wsO:null,errors:[]};
let stop=false,initStarted=false,binanceTimer=null,okxTimer=null,saveTimer=null;
function log(msg){console.log(`[${new Date().toISOString()}] ${msg}`)}
function errorStatus(exchange,e){const message=String(e?.message||e).slice(0,200);
  state[exchange].error=message;state[exchange].connected=false;
  log(`${exchange}: ${message}`);}
function safeNumber(x,or=0){let n=Number(x);return Number.isFinite(n)?n:or}
async function json(url, timeout=9500){
  const controller=new AbortController();const t=setTimeout(()=>controller.abort(),timeout);
  try{
    const r=await fetch(url,{signal:controller.signal,headers:{'Accept':'application/json','User-Agent':'ContractLensPro/1.0'}});
    if(!r.ok)throw new Error(`HTTP ${r.status} ${new URL(url).host}`);
    const data=await r.json();
    if(data?.code && data.code!=='0')throw new Error(`${data.code} ${data.msg||'API error'}`);
    return data;
  }finally{clearTimeout(t)}
}
function newMarket(symbol,price,volume){return {symbol,price,priceAt:Date.now(),quoteVolume24h:volume,
  change24h:0,candles:[],klineAt:0,depth:null,depthSeries:[],oi:null,okx:null,
  okxTrade:{window:[],buy:0,sell:0,at:0},okxDepth:null,view:null};}
function loadSignals(){try{const raw=JSON.parse(fs.readFileSync(DB_FILE,'utf8'));
  if(Array.isArray(raw))state.alerts=raw.filter(s=>s?.ruleVersion===RULE_VERSION&&allowedSymbol(s.symbol)&&Number.isFinite(s.createdAt)).slice(-3000);
 }catch{state.alerts=[]}}
loadSignals();
function persistSignals(){
  try{fs.mkdirSync(path.dirname(DB_FILE),{recursive:true});
    const tmp=DB_FILE+'.tmp';fs.writeFileSync(tmp,JSON.stringify(state.alerts.slice(-3000),null,2));
    fs.renameSync(tmp,DB_FILE);
  }catch(e){log(`保存信号失败: ${e.message}`)}
}

async function initBinance(){
 if(initStarted)return;initStarted=true;
 try{
  const [info,tickers]=await Promise.all([
   json(BINANCE+'/fapi/v1/exchangeInfo',18000),
   Promise.allSettled(LIVE_SYMBOLS.map(symbol=>json(BINANCE+'/fapi/v1/ticker/24hr?symbol='+symbol,12000))).then(rows=>rows.filter(x=>x.status==='fulfilled').map(x=>x.value))
  ]);
  const by=new Map((Array.isArray(tickers)?tickers:[]).map(x=>[x.symbol,x]));
  for(const x of info.symbols||[]){
   if(!isLiveSymbol(x.symbol)||x.status!=='TRADING'||!x.contractType||x.contractType==='NONE')continue;
   const t=by.get(x.symbol)||{},px=safeNumber(t.lastPrice),key=x.symbol;
   let m=MARKETS.get(key);
   if(!m){m=newMarket(key,px,safeNumber(t.quoteVolume));MARKETS.set(key,m)}
   m.exchange='binance';m.displaySymbol=key;m.apiSymbol=key;
   m.exchangeLabel='币安U本位';m.quoteAsset=x.quoteAsset||'USDT';m.contractType=x.contractType;
   const lot=x.filters?.find(f=>f.filterType==='MARKET_LOT_SIZE'&&+f.stepSize>0)||
     x.filters?.find(f=>f.filterType==='LOT_SIZE');
   m.paperProduct=x.quoteAsset==='USDT'&&x.marginAsset==='USDT'&&+lot?.stepSize>0?
      {unit:1,step:+lot.stepSize,minQty:+lot.minQty||+lot.stepSize}:null;
   if(px>0&&safeNumber(t.closeTime)>0){m.price=px;m.priceAt=safeNumber(t.closeTime)}else{m.price=0;m.priceAt=0}
   m.quoteVolume24h=safeNumber(t.quoteVolume);m.change24h=safeNumber(t.priceChangePercent);
  }
  state.baseCount=[...MARKETS.values()].filter(x=>x.exchange==='binance').length;
  state.marketSetAt=Date.now();state.historyTotal=MARKETS.size;
  state.binance.rest=true;state.binance.connected=true;state.binance.at=Date.now();state.binance.error='';
  log('PRO_V3_BINANCE_U '+state.baseCount);
  connectBinanceWS();void refreshBinanceBooks();
 }catch(e){errorStatus('binance',e);initStarted=false;if(!stop)setTimeout(initBinance,20000).unref()}
}
// Exchange-wide public ticker streams; changed symbols arrive in arrays.
const quoteStreams=new Map();
function applyMarketTicker(exchange,t,now=Date.now()){
  const key=(exchange==='coin'?'COIN:':'')+String(t?.s||''),m=MARKETS.get(key);
  if(!m||m.exchange!==exchange)return false;
  const p=Number(t.c),at=Number(t.E),open=Number(t.o);
  if(!Number.isFinite(p)||p<=0||!Number.isFinite(at)||at<=0||now-at>60000||at>now+1000||at<(m.priceAt||0))return false;
  m.price=p;m.priceAt=at;
  if(Number.isFinite(open)&&open>0)m.change24h=100*(p/open-1);
  if(exchange==='binance'&&Number.isFinite(Number(t.q))&&Number(t.q)>=0)m.quoteVolume24h=Number(t.q);
  return true;
}
function connectMarketQuotes(exchange){
  if(stop||exchange!=='binance'||quoteStreams.has(exchange))return;
  let ws;
  try{
    ws=new WebSocket(BINANCE_WS+LIVE_SYMBOLS.map(s=>s.toLowerCase()+'@miniTicker').join('/'));
  }catch(e){if(!stop)setTimeout(()=>connectMarketQuotes(exchange),7000).unref();return}
  const ctx={ws,openedAt:0,lastPacketAt:Date.now()};
  quoteStreams.set(exchange,ctx);
  if(exchange==='binance')state.wsB=ws;
  ws.addEventListener('open',()=>{
    if(quoteStreams.get(exchange)!==ctx)return;
    ctx.openedAt=ctx.lastPacketAt=Date.now();
    if(exchange==='binance'){state.binance.ws=true;state.binance.connected=true;state.binance.error='';state.binance.at=ctx.lastPacketAt;}
    log('PUBLIC_ALL_TICKERS_CONNECTED '+exchange);
  });
  ws.addEventListener('message',event=>{
    if(quoteStreams.get(exchange)!==ctx||stop)return;
    try{
      const packet=JSON.parse(String(event.data)),data=packet.data??packet;
      const rows=Array.isArray(data)?data:[data],now=Date.now();
      let count=0;
      for(const t of rows)if(t?.e==='24hrMiniTicker'||t?.e==='24hrTicker')if(applyMarketTicker(exchange,t,now))count++;
      if(rows.some(t=>t?.e==='24hrMiniTicker'||t?.e==='24hrTicker')){ctx.lastPacketAt=now;if(exchange==='binance')state.binance.at=now;}
    }catch(e){log('PUBLIC_TICKER_PARSE '+exchange+' '+String(e.message||e).slice(0,100))}
  });
  ws.addEventListener('error',()=>{if(exchange==='binance')state.binance.error='实时行情连接错误';try{ws.close()}catch{}});
  ws.addEventListener('close',()=>{
    if(quoteStreams.get(exchange)!==ctx)return;
    quoteStreams.delete(exchange);
    if(exchange==='binance'){state.binance.ws=false;state.binance.connected=false;state.binance.error='WS断开，等待重连';}
    if(!stop)setTimeout(()=>connectMarketQuotes(exchange),6000).unref();
  });
}
function connectBinanceWS(){connectMarketQuotes('binance')}
function updateBook(m,bid,ask,at){
  if(+bid>0&&+ask>=+bid&&at>=(m.book?.at||0))m.book={bid:+bid,ask:+ask,at};
}
let booksPending=false;
async function refreshBinanceBooks(){
  if(booksPending||stop)return;booksPending=true;
  try{await Promise.allSettled(LIVE_SYMBOLS.filter(s=>MARKETS.has(s)).map(async s=>{
    const row=await json(BINANCE+'/fapi/v1/ticker/bookTicker?symbol='+encodeURIComponent(s),5000);
    const m=MARKETS.get(s),at=safeNumber(row.time);
    if(m&&row.symbol===s&&at&&Math.abs(Date.now()-at)<30000){updateBook(m,row.bidPrice,row.askPrice,at);quantBook(m,row,at);}
  }));}finally{booksPending=false}
}
function selectCandidate(m,scan,twenty,now){
  if(!twenty?.reviewed||m.review?.status!=='passed')return null;
  const signals=scan.matches;
  if(signals.some(hit=>hit.direction!==twenty.direction)||
     new Set(signals.flatMap(hit=>hit.names)).size<2)return null;
  const book=m.book;
  if(!book||!(book.bid>0&&book.ask>=book.bid)||!(book.at>=now-30000&&book.at<=now+5000))return null;
  const side=twenty.direction==='up'?1:-1;
  const entry=side===1?book.ask:book.bid;
  const spread=book.ask-book.bid;
  const distance=side*(entry-twenty.key);
  const risk=side*(entry-twenty.invalid);
  const room=side*(twenty.obstacle-entry)-entry*COST-spread;
  if(!(distance>=0&&distance<=twenty.atr*.5&&risk>0&&room/risk>=1.5&&spread/entry<=.0012))return null;
  return {ratio:room/risk,spreadPct:100*spread/entry};
}
function activity(m,now){
  const bars=m.bars5||[];
  const bar=bars.at(-1);
  const step=300000;
  if(!bar||now-bar.t>=2*step+5000)return null;
  const end=bar.t+step;
  if(end>now)return null;
  if(m.activityCache?.end===end)return m.activityCache;
  const recent=bars.slice(-21);
  if(recent.length<21||recent.some((b,i)=>i&&b.t!==recent[i-1].t+step))return null;
  const base=recent.slice(0,-1);
  const median=values=>{
    values.sort((a,b)=>a-b);
    return (values[9]+values[10])/2;
  };
  const range=b=>(b.h-b.l)/b.o;
  const volBase=median(base.map(b=>b.v));
  const rangeBase=median(base.map(range));
  const rel=(value,baseline)=>baseline>0?Math.min(4,value/baseline):value>0?4:0;
  const score=.65*rel(bar.v,volBase)+.35*rel(range(bar),rangeBase);
  const quiet=range(bar)<=.001&&bar.v<=volBase*.6;
  const level=quiet||score<.4?'极低':score<.75?'低':score<1.4?'中':score<2.2?'高':'极高';
  return m.activityCache={end,level};
}
function publishedView(m, now) {
  const scan=analyze(m,now);
  const matches=scan.matches;
  const twenty=matches.some(h=>h.period===15)?evaluateTwenty(m,scan,now):null;
  const up=matches.some(hit=>hit.direction==='up'), down=matches.some(hit=>hit.direction==='down');
  return {
    symbol:m.symbol,displaySymbol:m.displaySymbol,exchange:m.exchange,exchangeLabel:m.exchangeLabel,
    quoteAsset:m.quoteAsset,contractType:m.contractType,price:m.price,priceAt:m.priceAt,change24h:m.change24h,
    quoteVolume24h:m.quoteVolume24h,historyReady:scan.ready.length>0,
    activity:activity(m,now),readyPeriods:scan.ready,matches,flow:buySell(m,now),
    twenty,selected:selectCandidate(m,scan,twenty,now),
    review:matches.length&&m.review?{status:now-m.priceAt>30000?'waiting':m.review.status,
      reason:now-m.priceAt>30000?'实时价格待核':m.review.reason,distinct:m.review.distinct,duplicate:m.review.duplicate}:null,
    stale:!m.priceAt||now-m.priceAt>60000,
    direction:up&&down?'mixed':up?'up':down?'down':'neutral',
    phase:matches.length?'形态已命中':scan.ready.length?'未命中':'等待已收盘K线'
  };
}
function runAnalysis(){
  const now=Date.now();
  let changed=false;
  for(const m of MARKETS.values()){
    const scan=analyze(m,now);
    m.review=evaluateReview(m,scan,buySell(m,now),now);
    reviewHistory.add(m,scan,m.review,now);
    m.needFive=scan.matches.find(h=>h.period===15)?.closedAt||0;
    m.paperDecision=evaluateTwenty(m,scan,now);
    m.paperTrialHits=scan.matches;
    m.paperNames=m.paperDecision?.reviewed?
      [...new Set(scan.matches.filter(hit=>hit.direction===m.paperDecision.direction).flatMap(hit=>hit.names))]:[];
    reviewHistory.addTwenty(m,scan,m.paperDecision,now);
    for(const hit of scan.matches){
      const key=[hit.period,hit.direction].join(':');
      m.patternSeen??=new Map();
      if((m.patternSeen.get(key)||0)>=hit.closedAt)continue;
      m.patternSeen.set(key,hit.closedAt);
      state.alerts.push({...hit,symbol:m.symbol,displaySymbol:m.displaySymbol,exchangeLabel:m.exchangeLabel,
        ruleVersion:RULE_VERSION,createdAt:now,result:null});
      changed=true;
    }
  }
  if(state.alerts.length>3000)state.alerts=state.alerts.slice(-3000);
  for(const s of state.alerts){
    if(s.result!==null||now<s.closedAt+s.period*60000)continue;
    const market=MARKETS.get(s.symbol);
    const next=market&&analyze(market,now).bars[s.period].find(k=>k.t===s.closedAt);
    if(next){
      const change=(next.c-s.close)/s.close*100;
      s.result={change,aligned:s.direction==='up'?change>0:change<0};
      changed=true;
    }
  }
  if(changed){clearTimeout(saveTimer);saveTimer=setTimeout(persistSignals,1800);}
  reviewHistory.advance(MARKETS,now);
  paper.advance(MARKETS,now);
  state.lastAnalysis=now;
}
function currentSnapshot(){
  const now=Date.now(), all=[...MARKETS.values()].map(m=>publishedView(m,now));
  const venues={binance:0,coin:0,okxSwaps:0,okxFutures:0};
  for(const row of all){
    const key=row.exchange==='okx'?(row.contractType==='SWAP'?'okxSwaps':'okxFutures'):row.exchange;
    venues[key]++;
  }
  const loaded=all.filter(row=>MARKETS.get(row.symbol).bars15?.length>=10).length;
  return {serverTime:now,ruleVersion:RULE_VERSION, sources:{binance:state.binance,okx:state.okx},
    counts:{eligible:all.length,venues,loaded,ready:all.filter(v=>v.historyReady).length,
      up:all.filter(v=>v.matches.some(h=>h.direction==='up')).length,
      down:all.filter(v=>v.matches.some(h=>h.direction==='down')).length},
    symbols:all,alerts:state.alerts.slice(-70).reverse(),lastAnalysis:state.lastAnalysis,
    reviewStats:reviewHistory.groups(),comparison20:reviewHistory.comparison20(),
    stats:[15,30].map(period=>{
      const records=state.alerts.filter(s=>s.period===period);
      const checked=records.filter(s=>s.result);
      return {period,samples:checked.length,pending:records.length-checked.length,
        aligned:checked.filter(s=>s.result.aligned).length};
    })};
}
function marketDetail(symbol){
  const m=MARKETS.get(symbol);
  if(!m)return null;
  const now=Date.now(),scan=analyze(m,now);
  return {...publishedView(m,now),review:evaluateReview(m,scan,buySell(m,now),now),success:reviewHistory.contract(m.symbol),charts:{5:(m.bars5||[]).slice(-32),15:scan.bars[15].slice(-80),30:scan.bars[30].slice(-80)}};
}
const PUBLIC=path.join(__dirname,'public');
const MIME={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8',
  '.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png'};
function reply(res,status,body,contentType='application/json; charset=utf-8'){
  res.writeHead(status,{'Content-Type':contentType,'Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
  res.end(typeof body==='string'||Buffer.isBuffer(body)?body:JSON.stringify(body));
}


// Invite-only account registration. Credentials stay in server-local data.
const crypto=require('node:crypto');
const ACCESS_FILE=path.join(dataPath,'.pro-access-code');
const ACCOUNTS=path.join(dataPath,'accounts-v1');
const SESSION_TTL=12*60*60*1000;
const SESSION_FILE=path.join(dataPath,'remembered-sessions-v1.json');
const sessions=new Map();
const USER_RE=/^[a-z0-9_]{3,24}$/;
let failures=[],pendingLogins=0;
const accountLoginAttempts=new Map();
const ACCOUNT_LOGIN_WINDOW=30*60*1000;
function reserveAccountLogin(name,now=Date.now()){
  for(const [key,list] of accountLoginAttempts){
    const recent=list.filter(t=>t>now-ACCOUNT_LOGIN_WINDOW);
    if(recent.length)accountLoginAttempts.set(key,recent);else accountLoginAttempts.delete(key);
  }
  const attempts=accountLoginAttempts.get(name)||[];
  if(attempts.length>=5)return false;
  attempts.push(now);accountLoginAttempts.set(name,attempts);return true;
}
function minimumPasswordLength(account){return 4;}

const digest=v=>crypto.createHash('sha256').update(v).digest();
function readAccessCode(){
  try{const v=fs.readFileSync(ACCESS_FILE,'utf8').trim();return v.length>=8&&Buffer.byteLength(v)<=128?v:null}catch{return null}
}
function readAccount(name){
  if(!USER_RE.test(name))return null;
  try{const v=JSON.parse(fs.readFileSync(path.join(ACCOUNTS,name+'.json'),'utf8'));return v.username===name&&typeof v.nickname==='string'&&/^[a-f0-9]{32}$/.test(v.salt)&&/^[a-f0-9]{64}$/.test(v.hash)?v:null}
  catch(e){if(e.code==='ENOENT')return null;throw e}
}

// Owner privilege is restricted to the account already present before the
// confirmed enrollment cutoff. A future registration cannot obtain this role.
const OWNER_ACCOUNT_DIGEST='3f7a55cf514d56f94a9ae453e6ecaa2f03606b7eb1117935dfc2005b42397fb1';
const OWNER_ENROLLED_BEFORE=Date.parse('2026-11-26T04:40:00+08:00');
function isOwnerAccount(account){
  return !!(account&&typeof account.username==='string'&&USER_RE.test(account.username)&&
    digest(account.username).toString('hex')===OWNER_ACCOUNT_DIGEST&&
    Number.isSafeInteger(account.createdAt)&&account.createdAt>0&&account.createdAt<OWNER_ENROLLED_BEFORE);
}
function isAdmin(user){
  if(!user||typeof user.username!=='string'||digest(user.username).toString('hex')!==OWNER_ACCOUNT_DIGEST)return false;
  try{return isOwnerAccount(readAccount(user.username))}catch{return false}
}
function remainingRestriction(account,now=Date.now()){
  return Number.isSafeInteger(account?.blockedUntil)&&account.blockedUntil>now?Math.ceil((account.blockedUntil-now)/1000):0;
}

function passwordHash(password,salt){
  return new Promise((resolve,reject)=>crypto.scrypt(password,Buffer.from(salt,'hex'),32,{N:16384,r:8,p:1,maxmem:64*1024*1024},(e,key)=>e?reject(e):resolve(key)));
}
function saveAccount(v){
  fs.mkdirSync(ACCOUNTS,{recursive:true,mode:0o700});
  if(fs.readdirSync(ACCOUNTS).filter(n=>/^[a-z0-9_]{3,24}\.json$/.test(n)).length>=200)throw Error('注册人数已达上限');
  const temp=path.join(ACCOUNTS,'.new-'+crypto.randomBytes(16).toString('hex'));
  try{fs.writeFileSync(temp,JSON.stringify(v),{mode:0o600,flag:'wx'});fs.linkSync(temp,path.join(ACCOUNTS,v.username+'.json'))}
  finally{try{fs.unlinkSync(temp)}catch{}}
}
function rememberedAccount(req){
  return /(?:^|;\s*)pro_remember_user=([a-z0-9_]{3,24})(?:;|$)/.exec(req.headers.cookie||'')?.[1]||'';
}
function loginPage(res,message='',status=200,register=false,remembered=''){
  const saved=USER_RE.test(remembered)?remembered:'';
  const remember=register?'':'<label class="remember"><input type="checkbox" name="remember" value="1" '+(saved?'checked':'')+'>记住登录（7天免输密码）</label><p class="remember-note">仅在自己的设备上勾选；登录后7天内重启网站仍可恢复会话。退出登录、修改密码或被管理员撤销后需重新登录。密码自动填充由浏览器管理。</p>';
  const fields=register?'<label for="nickname">昵称</label><input id="nickname" name="nickname" required maxlength="24" autocomplete="nickname" placeholder="分享圈显示的名字">':'';
  const invite=register?'<label for="invite">注册邀请码</label><input id="invite" name="invite" type="password" required maxlength="128" autocomplete="off" placeholder="原网站登录码">':'';
  const confirm=register?'<label for="confirm">确认密码</label><input id="confirm" name="confirm" type="password" required minlength="4" maxlength="128" autocomplete="new-password">':'';
  const html='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>合约实时数据Pro v9 '+(register?'注册':'登录')+'</title><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#ededed;color:#171717;font:16px system-ui,sans-serif;padding:20px}main{width:100%;max-width:390px;background:white;padding:28px;border-radius:12px}h1{font-size:26px;margin:0 0 7px}p{font-size:13px;color:#666;line-height:1.6}label{display:block;font-size:14px;font-weight:600;margin:16px 0 7px}input,button{width:100%;min-height:46px;font:inherit;border-radius:6px;padding:10px}input{border:1px solid #ddd;background:#fafafa}button{background:#07a85b;color:white;border:0;margin-top:20px;font-weight:700}a{color:#087a42}.msg{color:#aa3030}.warn{color:#8a5c17}.remember{display:flex;align-items:center;gap:8px;font-weight:500;margin:16px 0 4px;color:#333}.remember input{width:18px;height:18px;min-height:0;margin:0;padding:0;accent-color:#07a85b}.remember-note{font-size:11px;margin:4px 0;color:#777}</style></head><body><main><h1>合约实时数据Pro v9 · '+(register?'注册':'登录')+'</h1><p>私人观察台</p><form method="post" action="'+(register?'/register':'/login')+'"><label for="username">账号</label><input id="username" name="username" required minlength="3" maxlength="24" autocomplete="username" value="'+(register?'':saved)+'" autocapitalize="none" spellcheck="false" placeholder="3–24位字母、数字或下划线">'+fields+'<label for="password">密码</label><input id="password" name="password" type="password" required maxlength="128" '+(register?'minlength="4" autocomplete="new-password" placeholder="至少4位，建议使用更长的专属密码"':'autocomplete="current-password"')+'>'+confirm+invite+remember+'<button type="submit">'+(register?'注册并登录':'登录')+'</button></form><p class="msg" role="status">'+message+'</p><div style="background:#edf7f0;border:1px solid #c7e3d0;border-radius:7px;padding:10px 12px;margin-top:14px;font-size:13px;line-height:1.6;color:#215e3b"><strong>密码规则已更新</strong><br>所有用户（含管理员）密码最低4位，支持纯数字。老用户原密码不变，登录后可在「我 → 账号安全 · 修改密码」自行修改。管理员尤其建议使用更长的专属密码。</div><p>'+(register?'已有账号？ <a href="/login">返回登录</a>':'没有账号？ <a href="/register">立即注册</a>')+'</p><p class="warn">如浏览器显示连接不安全，密码及内容可能被网络窃听。请使用本站专属密码，不要上传敏感信息。</p></main></body></html>';
  res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"});
  res.end(html);
}
function cookieOptions(req){
  const secure=req.socket.encrypted||req.headers['x-forwarded-proto']==='https';
  return '; Path=/; HttpOnly; SameSite=Strict'+(secure?'; Secure':'');
}

// Only remembered sessions survive restart. Store a one-way digest of each
// random cookie, never the password or the cookie itself.
function persistRememberedSessions(){
  const now=Date.now(),rows=[];
  for(const [key,v] of sessions){
    if(!v.remember||v.until<=now)continue;
    rows.push([key,{until:v.until,remember:true,user:v.user,credentialVersion:v.credentialVersion,
      quickLocked:!!v.quickLocked,quickHash:v.quickHash||null,quickFailures:v.quickFailures||0}]);
  }
  const tmp=SESSION_FILE+'.tmp';
  try{
    fs.mkdirSync(dataPath,{recursive:true,mode:0o700});
    fs.writeFileSync(tmp,JSON.stringify({version:1,rows}),{mode:0o600});
    fs.renameSync(tmp,SESSION_FILE);return true;
  }catch(e){
    // Fail closed rather than restoring a previously revoked token on restart.
    try{fs.unlinkSync(SESSION_FILE)}catch{}
    try{fs.unlinkSync(tmp)}catch{}
    log('REMEMBER_SESSION_SAVE_FAILED '+String(e.code||'internal'));
    return false;
  }
}
function deleteSession(key){
  const v=sessions.get(key);if(!v)return false;
  sessions.delete(key);if(v.remember)persistRememberedSessions();return true;
}
function restoreRememberedSessions(){
  try{
    const doc=JSON.parse(fs.readFileSync(SESSION_FILE,'utf8')),now=Date.now();
    if(doc.version!==1||!Array.isArray(doc.rows))throw Error('invalid session file');
    for(const [key,v] of doc.rows.slice(-256)){
      if(!/^[a-f0-9]{64}$/.test(key)||v?.remember!==true||!Number.isSafeInteger(v.until)||v.until<=now||v.until>now+7*86400000||!USER_RE.test(v.user?.username||''))continue;
      const account=readAccount(v.user.username);
      if(!account||remainingRestriction(account,now)||digest(account.hash).toString('hex')!==v.credentialVersion)continue;
      // Preserve locks and their failure count. Never restore a malformed lock as unlocked.
      if(v.quickLocked&&!/^[a-f0-9]{64}$/.test(v.quickHash||''))continue;
      if((v.quickFailures||0)>=3)continue;
      sessions.set(key,{until:v.until,remember:true,user:{username:account.username,nickname:account.nickname},credentialVersion:v.credentialVersion,
        quickLocked:!!v.quickLocked,quickHash:/^[a-f0-9]{64}$/.test(v.quickHash||'')?v.quickHash:undefined,quickFailures:Number.isInteger(v.quickFailures)&&v.quickFailures>=0?v.quickFailures:0});
    }
    persistRememberedSessions();
  }catch(e){if(e.code!=='ENOENT')log('REMEMBER_SESSION_RESTORE_FAILED');}
}

function sessionToken(req){const raw=/(?:^|;\s*)pro_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1];return raw?digest(raw).toString('hex'):undefined}
function currentUser(req){
  const token=sessionToken(req),session=token&&sessions.get(token);
  if(!session||session.until<=Date.now()||!session.user||session.quickLocked)return null;
  return session.user;
}
function startSession(req,res,user,remember=false){
  if(sessions.size>=256)deleteSession(sessions.keys().next().value);
  const token=sessionToken(req);if(token)deleteSession(token);
  const t=crypto.randomBytes(32).toString('hex');
  const seconds=remember?7*86400:SESSION_TTL/1000;
  const key=digest(t).toString('hex');
  sessions.set(key,{until:Date.now()+seconds*1000,remember:!!remember,credentialVersion:digest(user.hash).toString('hex'),user:{username:user.username,nickname:user.nickname}});
  if(remember)persistRememberedSessions();
  const cookies=['pro_session='+t+cookieOptions(req)+'; Max-Age='+seconds,'pro_remember_user='+(remember?user.username:'')+cookieOptions(req)+'; Max-Age='+(remember?30*86400:0)];
  res.writeHead(303,{'Location':'/','Cache-Control':'no-store','Set-Cookie':cookies});res.end();
}

function quickPinHash(token,pin){return crypto.createHmac('sha256',token).update('pro-quick-pin:'+pin).digest('hex')}
function quickPinMatches(token,pin,hash){
  return /^[0-9]{1,8}$/.test(pin)&&typeof hash==='string'&&/^[a-f0-9]{64}$/.test(hash)&&crypto.timingSafeEqual(Buffer.from(quickPinHash(token,pin),'hex'),Buffer.from(hash,'hex'));
}
function quickPage(req,res,session,message='',status=200){
  if(!session.quickCsrf)session.quickCsrf=crypto.randomBytes(24).toString('hex');
  const field='<input type="hidden" name="csrf" value="'+session.quickCsrf+'">';
  const form=(op,body)=>'<form method="post" action="/device-lock">'+field+'<input type="hidden" name="op" value="'+op+'">'+body+'</form>';
  const pinInput='<label for="quickPin">数字快捷码</label><input id="quickPin" name="pin" type="password" inputmode="numeric" pattern="[0-9]{1,8}" maxlength="8" minlength="1" required autocomplete="off">';
  const configured=!!session.quickHash;
  const main=session.quickLocked?form('unlock',pinInput+'<button>解锁</button>')+'<p>输入错误三次将结束本次登录。</p>':
    (configured?form('lock','<button>立即锁定本设备</button>')+form('remove','<button class="secondary">关闭快捷解锁</button>'):'')+
    form('setup','<label for="fullPassword">当前完整登录密码</label><input id="fullPassword" name="password" type="password" maxlength="128" required autocomplete="current-password">'+pinInput+'<p>可设置1至8位数字。设置后立即锁定，原登录密码不变。</p><button>'+ (configured?'重新设置并锁定':'设置并锁定')+'</button>');
  const back=session.quickLocked?'<a href="/login">使用完整密码重新登录</a>':'<a href="/">返回网站</a>';
  res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"});
  res.end('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>管理员快捷解锁</title><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;background:#ededed;display:grid;place-items:center;font:16px system-ui,sans-serif;color:#171717;padding:20px}main{width:100%;max-width:390px;background:#fff;border-radius:12px;padding:24px}h1{font-size:23px;margin:0 0 12px}p{color:#666;font-size:13px;line-height:1.6}label{display:block;font-weight:600;margin:12px 0 6px}input,button{font:inherit;width:100%;min-height:44px;border-radius:6px;padding:10px}input{border:1px solid #ddd}button{border:0;background:#168568;color:#fff;margin:12px 0 4px;font-weight:600}.secondary{background:#e9eeec;color:#333}.msg{color:#b52f3d}a{color:#2563b8;font-size:14px}</style></head><body><main><h1>管理员 · '+(session.quickLocked?'快捷解锁':'快捷解锁设置')+'</h1><p>仅当前已验证的登录会话有效；退出登录、会话过期或服务重启后仍需完整密码。</p><p class="msg" role="status">'+message+'</p>'+main+'<p>'+back+'</p><p>短数字码仅用于临时锁定，不替代账号密码。请勿在不可信设备或不安全网络上使用。</p></main></body></html>');
}
function quickDeviceRoute(req,res,url,token,session){
  if(!session||session.until<=Date.now()||!isAdmin(session.user)){reply(res,403,{error:'仅已验证的管理员会话可使用'});return}
  if(req.method==='GET'){quickPage(req,res,session);return}
  if(req.method!=='POST'||req.headers['sec-fetch-site']==='cross-site'||!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type']||'')){reply(res,403,{error:'无效操作'});req.resume();return}
  if(session.quickBusy){reply(res,429,{error:'操作处理中'});req.resume();return}
  session.quickBusy=true;
  let chunks=[],size=0,done=false;
  const release=()=>{session.quickBusy=false};
  const abort=()=>{if(!done){done=true;release()}};
  req.setTimeout(10000,()=>{abort();req.destroy()});req.on('aborted',abort);req.on('error',abort);req.on('close',abort);
  req.on('data',b=>{if(done)return;size+=b.length;if(size>4096){abort();req.destroy();return}chunks.push(b)});
  req.on('end',async()=>{
    if(done)return;done=true;
    const live=()=>sessions.get(token)===session&&session.until>Date.now()&&isAdmin(session.user);
    const redirect=loc=>{if(session.remember)persistRememberedSessions();res.writeHead(303,{'Location':loc,'Cache-Control':'no-store'});res.end()};
    const fail=msg=>quickPage(req,res,session,msg,400);
    const revoke=()=>{deleteSession(token);res.writeHead(303,{'Location':'/login','Cache-Control':'no-store','Set-Cookie':'pro_session='+cookieOptions(req)+'; Max-Age=0'});res.end()};
    const miss=msg=>{session.quickFailures=(session.quickFailures||0)+1;if(session.quickFailures>=3)revoke();else{if(session.remember)persistRememberedSessions();fail(msg+'，剩余 '+(3-session.quickFailures)+' 次。')}};
    try{
      if(!live()){revoke();return}
      const p=new URLSearchParams(Buffer.concat(chunks).toString('utf8')),op=p.get('op'),pin=p.get('pin')||'';
      if(!session.quickCsrf||p.get('csrf')!==session.quickCsrf){reply(res,403,{error:'无效请求'});return}
      if(session.quickLocked){
        if(op!=='unlock'){fail('请先解锁');return}
        if(!quickPinMatches(token,pin,session.quickHash)){miss('快捷码错误');return}
        session.quickLocked=false;session.quickFailures=0;session.quickCsrf=crypto.randomBytes(24).toString('hex');redirect('/');return;
      }
      if(op==='lock'){
        if(!session.quickHash){fail('请先设置快捷码');return}
        session.quickLocked=true;session.quickFailures=0;session.quickCsrf=crypto.randomBytes(24).toString('hex');redirect('/device-lock');return;
      }
      if(op==='remove'){delete session.quickHash;session.quickFailures=0;session.quickCsrf=crypto.randomBytes(24).toString('hex');redirect('/device-lock');return}
      if(op!=='setup'||!/^[0-9]{1,8}$/.test(pin)){fail('快捷码须为1至8位数字');return}
      const password=p.get('password')||'';
      if(!password||Buffer.byteLength(password)>128){miss('完整密码错误');return}
      const account=readAccount(session.user.username),candidate=await passwordHash(password,account.salt);
      if(!live()||readAccount(session.user.username)?.hash!==account.hash){revoke();return}
      if(!crypto.timingSafeEqual(candidate,Buffer.from(account.hash,'hex'))){miss('完整密码错误');return}
      session.quickHash=quickPinHash(token,pin);session.quickFailures=0;session.quickLocked=true;session.quickCsrf=crypto.randomBytes(24).toString('hex');redirect('/device-lock');
    }catch{if(!res.headersSent)reply(res,500,{error:'快捷解锁操作失败，请重新登录'})}
    finally{release()}
  });
}

function accessGate(req,res,url){
  const now=Date.now();for(const [t,s] of sessions)if(s.until<=now)deleteSession(t);
  const token=sessionToken(req),user=currentUser(req),quickSession=token&&sessions.get(token);
  if(url.pathname==='/device-lock'){quickDeviceRoute(req,res,url,token,quickSession);return false}
  if(req.method==='GET'&&url.pathname==='/api/pro2/health'&&!user){reply(res,200,{ok:true});return false}
  if(req.method==='POST'&&url.pathname==='/logout'){
    if(req.headers['sec-fetch-site']==='cross-site'){reply(res,403,{error:'无效请求'});return false}
    if(token)deleteSession(token);
    res.writeHead(303,{'Location':'/','Cache-Control':'no-store','Set-Cookie':'pro_session='+cookieOptions(req)+'; Max-Age=0'});res.end();return false;
  }
  const register=url.pathname==='/register';
  if(req.method==='POST'&&(register||url.pathname==='/login')){
    if(req.headers['sec-fetch-site']==='cross-site'){reply(res,403,{error:'无效请求'});req.resume();return false}
    failures=failures.filter(t=>t>now-5*60*1000);
    if(failures.length>=24||pendingLogins>=3){loginPage(res,'请求次数过多，请稍后再试。',429,register);req.resume();return false}
    if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type']||'')){loginPage(res,'请求格式错误。',400,register);req.resume();return false}
    pendingLogins++;
    let chunks=[],size=0,ended=false,released=false;
    const release=()=>{if(!released){released=true;pendingLogins--}};
    const abort=()=>{if(!ended){ended=true;release()}};
    req.setTimeout(10000,()=>{abort();req.destroy()});req.on('aborted',abort);req.on('error',abort);req.on('close',abort);
    req.on('data',chunk=>{if(ended)return;size+=chunk.length;if(size>4096){abort();req.destroy();return}chunks.push(chunk)});
    req.on('end',async()=>{
      if(ended)return;ended=true;
      const reject=(msg,status=400)=>{failures.push(Date.now());if(!res.destroyed)loginPage(res,msg,status,register)};
      try{
        const p=new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
        const name=(p.get('username')||'').trim().toLowerCase(),password=p.get('password')||'';
        if(!USER_RE.test(name)||!password||Buffer.byteLength(password)>128){reject('账号或密码格式不正确。');return}
        let account;
        if(register){
          const nickname=(p.get('nickname')||'').trim(),invite=readAccessCode();
          if(!invite||!crypto.timingSafeEqual(digest(invite),digest(p.get('invite')||''))){reject('注册邀请码不正确。',403);return}
          if(!nickname||nickname.length>24||/[\x00-\x1f\x7f]/.test(nickname)||password.length<minimumPasswordLength(null)||password!==p.get('confirm')){reject('请填写有效昵称，密码至少4位且两次一致。');return}
          if(readAccount(name)){reject('账号已存在，请换一个。',409);return}
          const salt=crypto.randomBytes(16).toString('hex'),hash=(await passwordHash(password,salt)).toString('hex');
          if(res.destroyed)return;
          account={username:name,nickname,salt,hash,createdAt:Date.now()};
          try{saveAccount(account)}catch(e){if(e.code==='EEXIST'){reject('账号已存在，请换一个。',409);return}throw e}
        }else{
          account=readAccount(name);
          if(account&&!reserveAccountLogin(name)){loginPage(res,'登录尝试过多，请在30分钟内稍后重试。',429,false);return}
          const candidate=await passwordHash(password,account?.salt||'00000000000000000000000000000000');
          if(!account||!crypto.timingSafeEqual(candidate,Buffer.from(account.hash,'hex'))){reject('账号或密码错误。',401);return}
        }
        const latest=readAccount(name);
        if(!latest||latest.hash!==account.hash){reject('账号状态已改变，请重新登录。',409);return}
        const wait=remainingRestriction(latest);
        if(wait){if(!res.destroyed)loginPage(res,'账号暂时限制登录，请在 '+wait+' 秒后重试。',423,false);return}
        if(!register)accountLoginAttempts.delete(name);
        if(!res.destroyed)startSession(req,res,latest,!register&&p.get('remember')==='1');
      }catch(e){log('ACCOUNT_ERROR '+String(e.code||'internal'));if(!res.destroyed)loginPage(res,'账号操作失败，请稍后重试。',500,register)}
      finally{release()}
    });return false;
  }
  if(req.method==='GET'&&(url.pathname==='/register'||url.pathname==='/login')){
    if(user&&!register){res.writeHead(303,{'Location':'/','Cache-Control':'no-store'});res.end();return false;}
    loginPage(res,'',200,register,rememberedAccount(req));return false;
  }
  if(quickSession?.quickLocked){
    if(req.method==='GET'&&(url.pathname==='/'||url.pathname==='/index.html')){quickPage(req,res,quickSession);return false}
    reply(res,423,{error:'设备已锁定，请重新打开网站解锁'});return false;
  }
  if(user)return true;
  if(req.method==='GET'&&(url.pathname==='/'||url.pathname==='/index.html')){loginPage(res,'',200,false,rememberedAccount(req));return false}
  reply(res,401,{error:'请先登录'});return false;
}

const SHARE_DIR=path.join(dataPath,'share-circle-v1');
const SHARE_ID=/^[0-9]{13}-[a-f0-9]{24}$/;
const SHARE_MAX=450*1024, SHARE_BODY=6*1024*1024;
let sharePending=0;
function shareIds(){
  fs.mkdirSync(SHARE_DIR,{recursive:true,mode:0o700});
  return fs.readdirSync(SHARE_DIR,{withFileTypes:true}).filter(e=>e.isDirectory()&&SHARE_ID.test(e.name)).map(e=>e.name).sort().reverse();
}
function shareMeta(id,user){
  const m=JSON.parse(fs.readFileSync(path.join(SHARE_DIR,id,'meta.json'),'utf8'));
  const author=m.owner?readAccount(m.owner):null;
  return {id,createdAt:m.createdAt,text:m.text,author:author?.nickname||m.nickname||'历史动态',avatar:author?.avatar?accountPublic(author).avatar:null,authorAccount:author?.username||null,canDelete:!!(isAdmin(user)||(m.owner&&user&&m.owner===user.username)),images:Array.from({length:m.count},(_,i)=>'/api/share/image/'+id+'/'+i)};
}
function shareImage(v){
  if(typeof v!=='string'||v.length>Math.ceil(SHARE_MAX/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(v))throw Error('图片格式或大小不符合要求');
  const b=Buffer.from(v,'base64');
  if(b.length<4||b.length>SHARE_MAX||b.toString('base64')!==v||b[0]!==255||b[1]!==216||b[2]!==255||b[b.length-2]!==255||b[b.length-1]!==217)throw Error('仅支持JPEG图片');
  return b;
}
function shareCreate(p,user){
  if(!p||typeof p.text!=='string'||p.text.length>2000||!Array.isArray(p.images)||p.images.length>9)throw Error('文字最多2000字，图片最多9张');
  const text=p.text.trim(),images=p.images.map(shareImage);
  if(!text&&!images.length)throw Error('请输入文字或添加图片');
  if(shareIds().length>=200)throw Error('已达200条上限，请删除旧记录');
  const createdAt=Date.now(),id=String(createdAt)+'-'+crypto.randomBytes(12).toString('hex');
  const temp=fs.mkdtempSync(path.join(SHARE_DIR,'.pending-'));
  try{
    for(let i=0;i<images.length;i++)fs.writeFileSync(path.join(temp,i+'.jpg'),images[i],{mode:0o600,flag:'wx'});
    fs.writeFileSync(path.join(temp,'meta.json'),JSON.stringify({createdAt,text,count:images.length,owner:user.username,nickname:user.nickname}),{mode:0o600,flag:'wx'});
    fs.renameSync(temp,path.join(SHARE_DIR,id));
  }catch(e){try{fs.rmSync(temp,{recursive:true,force:true})}catch{}throw e;}
  return shareMeta(id,user);
}
function shareRoute(req,res,url){
  const p=url.pathname,user=currentUser(req);
  if(!p.startsWith('/api/share/'))return false;
  const fail=(status,error)=>reply(res,status,{error});
  try{
    if(req.method==='GET'&&p==='/api/share/posts'){
      const before=url.searchParams.get('before');
      if(before&&!SHARE_ID.test(before)){fail(400,'无效分页');return true;}
      const ids=shareIds().filter(id=>!before||id<before),batch=ids.slice(0,15);
      reply(res,200,{posts:batch.map(id=>shareMeta(id,user)),next:ids.length>15?batch.at(-1):null});return true;
    }
    const im=/^\/api\/share\/image\/([0-9]{13}-[a-f0-9]{24})\/([0-8])$/.exec(p);
    if(req.method==='GET'&&im){
      try{reply(res,200,fs.readFileSync(path.join(SHARE_DIR,im[1],im[2]+'.jpg')),'image/jpeg')}catch{fail(404,'图片不存在')}
      return true;
    }
    if(req.method!=='POST'&&req.method!=='DELETE'){fail(405,'不支持的操作');return true;}
    if(req.headers['x-pro-share']!=='1'){fail(403,'无效操作');req.resume();return true;}
    const del=/^\/api\/share\/posts\/([0-9]{13}-[a-f0-9]{24})$/.exec(p);
    if(req.method==='DELETE'&&del){
      const dir=path.join(SHARE_DIR,del[1]);
      if(!fs.existsSync(dir)){fail(404,'记录不存在');return true;}
      const meta=JSON.parse(fs.readFileSync(path.join(dir,'meta.json'),'utf8'));
      if(!user||(meta.owner!==user.username&&!isAdmin(user))){fail(403,'只能删除自己发表的动态');return true;}
      fs.rmSync(dir,{recursive:true,force:false});
      if(meta.owner!==user.username)log('ADMIN_MODERATION '+JSON.stringify({action:'delete_post',actor:user.username,target:meta.owner||null,post:del[1],at:Date.now()}));
      reply(res,200,{ok:true});return true;
    }
    if(req.method!=='POST'||p!=='/api/share/posts'){fail(404,'接口不存在');return true;}
    if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')){fail(415,'仅支持JSON');req.resume();return true;}
    if(Number(req.headers['content-length'])>SHARE_BODY){fail(413,'图片总大小超过限制');req.resume();return true;}
    if(sharePending>=2){fail(429,'正在处理其他发表，请稍后再试');req.resume();return true;}
    sharePending++;
    let parts=[],size=0,finished=false;
    const finish=()=>{if(finished)return false;finished=true;sharePending--;return true;};
    req.setTimeout(30000,()=>{finish();req.destroy()});
    req.on('aborted',finish);req.on('error',finish);req.on('close',finish);
    req.on('data',chunk=>{if(finished)return;size+=chunk.length;if(size>SHARE_BODY){finish();parts=[];fail(413,'图片总大小超过限制');req.resume();return;}parts.push(chunk)});
    req.on('end',()=>{
      if(!finish())return;
      const author=currentUser(req);
      if(!author){fail(401,'登录已过期，请重新登录');return;}
      let payload;try{payload=JSON.parse(Buffer.concat(parts).toString('utf8'))}catch{fail(400,'无效内容');return;}
      try{reply(res,201,{post:shareCreate(payload,author)})}catch(e){if(e.code){log('SHARE_WRITE_ERROR '+String(e.code));fail(500,'保存失败，请检查服务器存储')}else fail(400,String(e.message).slice(0,120))}
    });
    return true;
  }catch(e){log('SHARE_ERROR '+String(e.code||'internal'));fail(500,'分享圈读取或操作失败');return true;}
}


// Profile settings are authenticated and stored atomically beside the account.
function accountPublic(account){
  return {username:account.username,nickname:account.nickname,avatar:account.avatar?'/api/account/avatar/'+account.username+'?v='+Number(account.avatarAt||0):null};
}
function replaceAccount(account){
  const temp=path.join(ACCOUNTS,'.edit-'+crypto.randomBytes(16).toString('hex'));
  try{fs.writeFileSync(temp,JSON.stringify(account),{mode:0o600,flag:'wx'});fs.renameSync(temp,path.join(ACCOUNTS,account.username+'.json'))}
  finally{try{fs.unlinkSync(temp)}catch{}}
}
let profilePending=0,profileFailures=new Map();
function accountRoute(req,res,url){
  const p=url.pathname;
  if(!p.startsWith('/api/account/'))return false;
  const user=currentUser(req),fail=(status,error)=>reply(res,status,{error});
  if(!user){fail(401,'请先登录');return true}
  try{
    const account=readAccount(user.username);
    if(!account){fail(401,'账号不存在');return true}
    if(req.method==='GET'&&p==='/api/account/me'){reply(res,200,{...accountPublic(account),admin:isOwnerAccount(account)});return true}
    const match=/^\/api\/account\/avatar\/([a-z0-9_]{3,24})$/.exec(p);
    if(req.method==='GET'&&match){
      const other=match[1]===user.username?account:readAccount(match[1]);
      if(!other?.avatar){fail(404,'尚未设置头像');return true}
      reply(res,200,Buffer.from(other.avatar,'base64'),'image/jpeg');return true;
    }
    if(req.method!=='POST'||!['/api/account/profile','/api/account/password'].includes(p)){fail(404,'接口不存在');return true}
    if(req.headers['x-pro-account']!=='1'||req.headers['sec-fetch-site']==='cross-site'){fail(403,'无效操作');req.resume();return true}
    if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')){fail(415,'仅支持JSON');req.resume();return true}
    const limit=p.endsWith('/password')?4096:650*1024;
    if(Number(req.headers['content-length'])>limit){fail(413,'内容超过限制');req.resume();return true}
    if(profilePending>=3){fail(429,'请求过多，请稍后重试');req.resume();return true}
    profilePending++;
    let chunks=[],size=0,done=false,released=false;
    const release=()=>{if(!released){released=true;profilePending--}};
    const abort=()=>{if(!done){done=true;release()}};
    req.setTimeout(15000,()=>{abort();req.destroy()});req.on('aborted',abort);req.on('error',abort);req.on('close',abort);
    req.on('data',b=>{if(done)return;size+=b.length;if(size>limit){abort();chunks=[];fail(413,'内容超过限制');req.resume();return}chunks.push(b)});
    req.on('end',async()=>{
      if(done)return;done=true;
      try{
        if(currentUser(req)?.username!==user.username){fail(401,'登录已过期');return}
        let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{fail(400,'无效内容');return}
        if(!body||typeof body!=='object'||Array.isArray(body)){fail(400,'无效内容');return}
        const fresh=readAccount(user.username);
        if(!fresh){fail(401,'账号不存在');return}
        if(p.endsWith('/profile')){
          const nickname=typeof body.nickname==='string'?body.nickname.trim():'';
          if(!nickname||nickname.length>24||/[\x00-\x1f\x7f]/.test(nickname)){fail(400,'昵称需为1–24个有效字符');return}
          if(Object.hasOwn(body,'avatar')){
            if(body.avatar===null){delete fresh.avatar;delete fresh.avatarAt}
            else{try{shareImage(body.avatar)}catch(e){fail(400,e.message);return}fresh.avatar=body.avatar;fresh.avatarAt=Date.now()}
          }
          fresh.nickname=nickname;replaceAccount(fresh);
          for(const sess of sessions.values())if(sess.user?.username===fresh.username)sess.user.nickname=nickname;
          reply(res,200,accountPublic(fresh));return;
        }
        const {oldPassword,newPassword,confirm}=body;
        if(typeof oldPassword!=='string'||typeof newPassword!=='string'||Buffer.byteLength(oldPassword)>128||Buffer.byteLength(newPassword)>128||newPassword.length<minimumPasswordLength(fresh)||newPassword!==confirm||oldPassword===newPassword){fail(400,'新密码至少'+minimumPasswordLength(fresh)+'位，两次输入一致，且不同于旧密码');return}
        const now=Date.now(),attempts=(profileFailures.get(user.username)||[]).filter(t=>t>now-5*60*1000);
        if(attempts.length>=5){fail(429,'旧密码尝试过多，五分钟后再试');return}
        attempts.push(now);profileFailures.set(user.username,attempts);
        const candidate=await passwordHash(oldPassword,fresh.salt);
        if(!crypto.timingSafeEqual(candidate,Buffer.from(fresh.hash,'hex'))){fail(403,'旧密码错误');return}
        const salt=crypto.randomBytes(16).toString('hex'),hash=(await passwordHash(newPassword,salt)).toString('hex');
        const latest=readAccount(user.username);
        if(!latest||latest.hash!==fresh.hash||currentUser(req)?.username!==user.username){fail(409,'账号状态已改变，请重新登录');return}
        latest.salt=salt;latest.hash=hash;replaceAccount(latest);
        profileFailures.delete(user.username);
        for(const [token,sess] of sessions)if(sess.user?.username===user.username)deleteSession(token);
        reply(res,200,{ok:true,relogin:true});
      }catch(e){log('PROFILE_ERROR '+String(e.code||'internal'));if(!res.destroyed)fail(500,'账号设置保存失败')}
      finally{release()}
    });return true;
  }catch(e){log('PROFILE_ERROR '+String(e.code||'internal'));fail(500,'账号设置读取失败');return true}
}


// Private friend requests and direct messages. All operations require a session.
const CHAT_DIR=path.join(dataPath,'private-chat-v1');
const CHAT_PAIR=/^[a-z0-9_]{3,24}\.[a-z0-9_]{3,24}\.json$/;
const CHAT_LIMIT=500;
let chatPending=0;
function chatFile(a,b){return path.join(CHAT_DIR,[a,b].sort().join('.')+'.json')}
function chatGet(a,b){
  if(!USER_RE.test(a)||!USER_RE.test(b)||a===b)return null;
  try{return JSON.parse(fs.readFileSync(chatFile(a,b),'utf8'))}catch(e){if(e.code==='ENOENT')return null;throw e}
}
function chatSave(v){
  fs.mkdirSync(CHAT_DIR,{recursive:true,mode:0o700});
  const tmp=path.join(CHAT_DIR,'.tmp-'+crypto.randomBytes(12).toString('hex'));
  try{fs.writeFileSync(tmp,JSON.stringify(v),{flag:'wx',mode:0o600});fs.renameSync(tmp,chatFile(...v.users))}
  finally{try{fs.unlinkSync(tmp)}catch{}}
}
function chatFiles(){
  try{return fs.readdirSync(CHAT_DIR).filter(n=>CHAT_PAIR.test(n))}catch(e){if(e.code==='ENOENT')return [];throw e}
}
function chatOwnFiles(name,files=chatFiles()){
  return files.filter(n=>{const a=n.split('.');return a[0]===name||a[1]===name});
}

const PRESENCE_FILE=path.join(dataPath,'chat-last-active-v1.json');
const presenceLast=new Map();
let presenceLoaded=false,presenceDirty=false,presenceSavedAt=0;
const PRESENCE_ONLINE_MS=20000;
function loadPresence(){
  if(presenceLoaded)return;presenceLoaded=true;
  try{
    const value=JSON.parse(fs.readFileSync(PRESENCE_FILE,'utf8'));
    for(const [name,at] of Object.entries(value))if(USER_RE.test(name)&&Number.isSafeInteger(at)&&at>0&&at<=Date.now()+1000)presenceLast.set(name,at);
  }catch(e){if(e.code!=='ENOENT')log('PRESENCE_READ '+String(e.code||'invalid'))}
}
function savePresence(force=false){
  if(!presenceDirty||(!force&&Date.now()-presenceSavedAt<30000))return;
  try{
    fs.mkdirSync(dataPath,{recursive:true,mode:0o700});
    const tmp=PRESENCE_FILE+'.tmp';fs.writeFileSync(tmp,JSON.stringify(Object.fromEntries(presenceLast)),{mode:0o600});fs.renameSync(tmp,PRESENCE_FILE);
    presenceSavedAt=Date.now();presenceDirty=false;
  }catch(e){log('PRESENCE_SAVE '+String(e.code||'internal'))}
}
function touchPresence(req,now=Date.now()){
  const session=sessions.get(sessionToken(req));
  if(!session?.user||session.until<=now)return;
  loadPresence();session.activeAt=now;
  presenceLast.set(session.user.username,now);presenceDirty=true;savePresence();
}
function chatPresence(name,now=Date.now()){
  loadPresence();
  let online=false;
  for(const session of sessions.values())if(session.user?.username===name&&session.until>now&&Number.isFinite(session.activeAt)&&now-session.activeAt<=PRESENCE_ONLINE_MS&&session.activeAt<=now+1000){online=true;break}
  const at=presenceLast.get(name)||null;
  return {online,lastActiveAt:at,ageMs:at===null?null:Math.max(0,now-at)};
}
function chatPeer(account,accepted){
  const p=accountPublic(account);
  return accepted?{...p,presence:chatPresence(account.username)}:p;
}

function chatList(name){
  const result=[];
  for(const file of chatOwnFiles(name)){
    const [a,b]=file.split('.'),peer=a===name?b:a,v=chatGet(name,peer),acc=readAccount(peer);
    if(!v||!acc||!v.users.includes(name))continue;
    const last=v.messages.at(-1),read=v.read[name]||0;
    result.push({peer:chatPeer(acc,v.state==='accepted'),adminAddedBy:v.adminAddedBy||null,state:v.state,incoming:v.state==='pending'&&v.requester!==name,last:last?{text:last.text,at:last.at,from:last.from}:null,unread:v.state==='accepted'?v.messages.filter(m=>m.from!==name&&m.id>read).length:0,lastIncoming:v.state==='accepted'?(v.messages.filter(m=>m.from!==name).at(-1)?.id||0):0,updatedAt:v.updatedAt});
  }
  result.sort((a,b)=>Number(b.incoming)-Number(a.incoming)||b.updatedAt-a.updatedAt);
  return {items:result,unread:result.reduce((n,v)=>n+v.unread+(v.incoming?1:0),0)};
}
function chatOperation(name,p,body){
  const err=(status,message)=>({status,data:{error:message}});
  const ok=data=>({status:200,data});
  const peer=body?.peer;
  if(typeof peer!=='string'||!USER_RE.test(peer)||peer===name)return err(400,'请输入其他用户的正确账号');
  const account=readAccount(peer);
  if(!account)return err(404,'未找到该账号');
  let v=chatGet(name,peer);
  if(p==='request'){
    const admin=isAdmin({username:name});
    if(v){
      if(v.state==='pending'&&admin){
        v.state='accepted';v.adminAddedBy=name;v.updatedAt=Date.now();chatSave(v);
        log('ADMIN_FRIEND_ADD '+JSON.stringify({actor:name,target:peer,at:v.updatedAt}));
        return ok({ok:true,state:'accepted'});
      }
      return err(409,v.state==='accepted'?'已经是好友':'好友申请已存在');
    }
    const files=chatFiles();
    if(files.length>=500||chatOwnFiles(name,files).length>=40||chatOwnFiles(peer,files).length>=40)return err(409,'好友或申请数量已达上限');
    v={users:[name,peer].sort(),state:admin?'accepted':'pending',requester:name,updatedAt:Date.now(),messages:[],read:{[name]:0,[peer]:0}};
    if(admin)v.adminAddedBy=name;
    chatSave(v);
    if(admin)log('ADMIN_FRIEND_ADD '+JSON.stringify({actor:name,target:peer,at:v.updatedAt}));
    return ok({ok:true,state:v.state});
  }
  if(!v||!v.users.includes(name)||!v.users.includes(peer))return err(403,'请先添加好友');
  if(p==='accept'||p==='reject'){
    if(v.state!=='pending'||v.requester!==peer)return err(403,'只能处理收到的好友申请');
    if(p==='reject'){fs.unlinkSync(chatFile(name,peer));return ok({ok:true})}
    v.state='accepted';v.updatedAt=Date.now();chatSave(v);return ok({ok:true});
  }
  if(v.state!=='accepted')return err(403,'好友申请尚未通过');
  if(p==='send'){
    const text=typeof body.text==='string'?body.text.trim():'';
    if(!text||text.length>1000||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text))return err(400,'消息须为1–1000字');
    if(v.messages.length>=CHAT_LIMIT)return err(409,'此会话已达500条保存上限');
    const clientId=body.clientId;
    if(typeof clientId!=='string'||!/^[a-zA-Z0-9_-]{12,80}$/.test(clientId))return err(400,'无效消息标识');
    const previous=v.messages.find(m=>m.from===name&&m.clientId===clientId);
    if(previous)return ok({message:previous});
    const m={id:(v.messages.at(-1)?.id||0)+1,from:name,text,at:Date.now(),clientId};
    v.messages.push(m);v.updatedAt=m.at;chatSave(v);return ok({message:m});
  }
  if(p==='read'){
    const upTo=body.upTo;
    if(!Number.isSafeInteger(upTo)||upTo<1)return err(400,'无效已读标记');
    const last=v.messages.filter(m=>m.from===peer&&m.id<=upTo).at(-1);
    if(last&&last.id>(v.read[name]||0)){v.read[name]=last.id;chatSave(v)}
    return ok({ok:true});
  }
  return err(404,'接口不存在');
}
function chatRoute(req,res,url){
  const prefix='/api/chat/';
  if(!url.pathname.startsWith(prefix))return false;
  const user=currentUser(req),p=url.pathname.slice(prefix.length),fail=(status,error)=>reply(res,status,{error});
  if(!user){fail(401,'请先登录');return true}
  try{
    if(req.method==='GET'&&p==='list'){if(req.headers['x-pro-presence']==='1'&&req.headers['sec-fetch-site']!=='cross-site')touchPresence(req);reply(res,200,chatList(user.username));return true}
    if(req.method==='GET'&&p==='messages'){
      const peer=url.searchParams.get('peer')||'',v=chatGet(user.username,peer);
      if(!v||v.state!=='accepted'||!v.users.includes(user.username)){fail(403,'只能查看自己的好友会话');return true}
      const acc=readAccount(peer);if(!acc){fail(404,'账号不存在');return true}
      const before=url.searchParams.has('before')?Number(url.searchParams.get('before')):Infinity;
      if(before!==Infinity&&(!Number.isSafeInteger(before)||before<1)){fail(400,'分页无效');return true}
      const all=v.messages.filter(m=>m.id<before),messages=all.slice(-80).map(m=>({id:m.id,from:m.from,text:m.text,at:m.at}));
      reply(res,200,{me:user.username,peer:chatPeer(acc,true),messages,peerRead:v.read[peer]||0,myRead:v.read[user.username]||0,hasOlder:all.length>80});return true;
    }
    if(req.method!=='POST'||!['request','accept','reject','send','read'].includes(p)){fail(404,'接口不存在');return true}
    if(req.headers['x-pro-chat']!=='1'||req.headers['sec-fetch-site']==='cross-site'){fail(403,'无效请求');req.resume();return true}
    if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')){fail(415,'仅支持JSON');req.resume();return true}
    if(Number(req.headers['content-length'])>8192){fail(413,'请求过大');req.resume();return true}
    if(chatPending>=8){fail(429,'请求过多，请稍后重试');req.resume();return true}
    chatPending++;let parts=[],size=0,done=false;
    const finish=()=>{if(done)return false;done=true;chatPending--;return true};
    req.setTimeout(10000,()=>{finish();req.destroy()});req.on('aborted',finish);req.on('error',finish);req.on('close',finish);
    req.on('data',b=>{if(done)return;size+=b.length;if(size>8192){finish();parts=[];fail(413,'请求过大');req.resume();return}parts.push(b)});
    req.on('end',()=>{
      if(!finish())return;
      try{
        if(currentUser(req)?.username!==user.username){fail(401,'登录已过期');return}
        let body;try{body=JSON.parse(Buffer.concat(parts).toString('utf8'))}catch{fail(400,'无效请求');return}
        const result=chatOperation(user.username,p,body);reply(res,result.status,result.data);
      }catch(e){log('CHAT_WRITE_ERROR '+String(e.code||'internal'));fail(500,'消息操作失败，请稍后重试')}
    });return true;
  }catch(e){log('CHAT_READ_ERROR '+String(e.code||'internal'));fail(500,'聊天读取失败');return true}
}


let moderationPending=0;
function moderateAccount(actor,target,minutes){
  const fail=(status,error)=>({status,data:{error}});
  if(!isAdmin(actor))return fail(403,'需要管理员权限');
  if(typeof target!=='string'||!USER_RE.test(target)||target===actor.username)return fail(400,'请选择其他账号');
  if(!Number.isInteger(minutes)||minutes<0||minutes>5)return fail(400,'限制时间仅允许0至5分钟');
  const account=readAccount(target);
  if(!account)return fail(404,'账号不存在');
  if(isOwnerAccount(account))return fail(403,'不能限制管理员');
  const now=Date.now();
  // Do not accidentally shorten an existing restriction when only kicking.
  const until=Math.max(Number.isSafeInteger(account.blockedUntil)?account.blockedUntil:0,minutes?now+minutes*60000:0);
  if(until>now){account.blockedUntil=until;replaceAccount(account)}
  let revoked=0;
  for(const [token,sess] of sessions)if(sess.user?.username===target){deleteSession(token);revoked++}
  log('ADMIN_MODERATION '+JSON.stringify({actor:actor.username,action:minutes?'kick_and_restrict':'kick',target,minutes,revoked,blockedUntil:until>now?until:0,at:now}));
  return {status:200,data:{ok:true,revoked,blockedUntil:until>now?until:0}};
}
function moderationRoute(req,res,url){
  if(!url.pathname.startsWith('/api/moderation/'))return false;
  const user=currentUser(req),fail=(status,error)=>reply(res,status,{error});
  if(!isAdmin(user)){fail(403,'需要管理员权限');req.resume();return true}
  if(req.method!=='POST'||url.pathname!=='/api/moderation/kick'){fail(404,'接口不存在');req.resume();return true}
  if(req.headers['x-pro-admin']!=='1'||req.headers['sec-fetch-site']==='cross-site'||!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')){fail(403,'无效操作');req.resume();return true}
  if(Number(req.headers['content-length'])>1024||moderationPending>=2){fail(429,'请求过多或过大');req.resume();return true}
  moderationPending++;
  let chunks=[],size=0,done=false;
  const finish=()=>{if(done)return false;done=true;moderationPending--;return true};
  req.setTimeout(10000,()=>{finish();req.destroy()});req.on('aborted',finish);req.on('error',finish);req.on('close',finish);
  req.on('data',b=>{if(done)return;size+=b.length;if(size>1024){finish();chunks=[];fail(413,'请求过大');req.resume();return}chunks.push(b)});
  req.on('end',()=>{
    if(!finish())return;
    try{
      const actor=currentUser(req);
      if(actor?.username!==user.username||!isAdmin(actor)){fail(403,'管理员会话已失效');return}
      let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{fail(400,'无效内容');return}
      const r=moderateAccount(actor,body?.target,body?.minutes);reply(res,r.status,r.data);
    }catch(e){log('MODERATION_ERROR '+String(e.code||'internal'));fail(500,'管理员操作失败')}
  });return true;
}


// Clearly labeled virtual practice ledger. No payment, withdrawal, exchange
// credentials, real orders, leverage, or monetary entitlement.
const SIM_DIR=path.join(dataPath,'practice-points-v1');
const SIM_AMOUNTS=[100,500,1000,5000];
const SIM_CAP=100000;
let simPending=0;
function simFile(name){if(!USER_RE.test(name))throw Error('Invalid account');return path.join(SIM_DIR,name+'.json')}
function simGet(name){
  try{return JSON.parse(fs.readFileSync(simFile(name),'utf8'))}
  catch(e){if(e.code==='ENOENT')return {balance:0,positions:{},requests:[],trades:[]};throw e}
}
function simSave(name,v){
  fs.mkdirSync(SIM_DIR,{recursive:true,mode:0o700});
  const tmp=path.join(SIM_DIR,'.tmp-'+crypto.randomBytes(12).toString('hex'));
  try{fs.writeFileSync(tmp,JSON.stringify(v),{flag:'wx',mode:0o600});fs.renameSync(tmp,simFile(name))}
  finally{try{fs.unlinkSync(tmp)}catch{}}
}
function simQuote(symbol,now=Date.now()){
  const m=MARKETS.get(symbol);
  if(!allowedSymbol(symbol)||!m)return null;
  const price=Number(m.price),at=Number(m.priceAt);
  return {symbol,price:Number.isFinite(price)&&price>0?price:null,at:Number.isFinite(at)?at:0,
    fresh:Number.isFinite(price)&&price>0&&Number.isFinite(at)&&at>0&&Math.abs(now-at)<45000,
    change:Number.isFinite(m.change24h)?m.change24h:null,
    book:m.book&&Number.isFinite(m.book.at)&&Math.abs(now-m.book.at)<30000&&m.book.bid>0&&m.book.ask>=m.book.bid?{bid:m.book.bid,ask:m.book.ask,at:m.book.at}:null};
}
function simRequests(){
  let files=[];try{files=fs.readdirSync(SIM_DIR)}catch(e){if(e.code!=='ENOENT')throw e}
  const out=[];
  for(const file of files){
    if(!/^[a-z0-9_]{3,24}\.json$/.test(file))continue;
    const name=file.slice(0,-5),v=simGet(name);
    for(const r of v.requests)if(r.status==='pending')out.push({...r,username:name});
  }
  return out.sort((a,b)=>a.at-b.at);
}
function simView(name){
  const v=simGet(name),quotes=FIVE_SYMBOLS.map(symbol=>simQuote(symbol)||{symbol,price:null,at:0,fresh:false,change:null});
  return {unit:'虚拟练习点',balance:v.balance,positions:v.positions,requests:v.requests.slice(-50).reverse(),trades:v.trades.slice(-50).reverse(),quotes,serverTime:Date.now()};
}
function simOperation(user,op,body){
  const fail=(status,error)=>({status,data:{error}}),ok=data=>({status:200,data});
  if(!body||typeof body!=='object'||Array.isArray(body))return fail(400,'无效请求');
  const name=user.username;
  if(op==='review'){
    if(!isAdmin(user))return fail(403,'需要管理员权限');
    const target=body.username,id=body.id;
    if(typeof target!=='string'||!USER_RE.test(target)||typeof id!=='string'||!/^[a-f0-9]{24}$/.test(id)||!['approve','reject'].includes(body.decision))return fail(400,'无效审核操作');
    if(!readAccount(target))return fail(404,'账号不存在');
    const v=simGet(target),r=v.requests.find(x=>x.id===id);
    if(!r)return fail(404,'申请不存在');
    if(r.status!=='pending')return fail(409,'申请已处理，请刷新');
    if(body.decision==='approve'&&v.balance+r.amount>SIM_CAP)return fail(409,'虚拟余额将超过上限，请拒绝或稍后审核');
    if(body.decision==='approve')v.balance+=r.amount;
    r.status=body.decision==='approve'?'approved':'rejected';r.reviewedAt=Date.now();r.reviewer=name;
    simSave(target,v);log('PRACTICE_REVIEW '+JSON.stringify({actor:name,target,id,decision:body.decision,amount:r.amount,at:r.reviewedAt}));
    return ok({ok:true});
  }
  const v=simGet(name);
  if(op==='request'){
    if(!SIM_AMOUNTS.includes(body.amount))return fail(400,'请选择预设虚拟额度');
    if(v.requests.some(r=>r.status==='pending'))return fail(409,'已有待审核申请');
    if(v.requests.length>=200)return fail(409,'申请记录已达上限');
    if(v.balance+body.amount>SIM_CAP)return fail(409,'虚拟余额将超过上限');
    const r={id:crypto.randomBytes(12).toString('hex'),amount:body.amount,status:'pending',at:Date.now()};
    v.requests.push(r);simSave(name,v);return ok({request:r});
  }
  if(op!=='practice')return fail(404,'接口不存在');
  const {symbol,side,clientId}=body;
  if(typeof clientId!=='string'||!/^[a-zA-Z0-9_-]{12,80}$/.test(clientId))return fail(400,'无效练习标识');
  const previous=v.trades.find(x=>x.clientId===clientId);
  if(previous)return ok({trade:previous});
  if(v.trades.length>=500)return fail(409,'练习记录已达500条上限');
  if(!allowedSymbol(symbol)||!['buy','sell'].includes(side))return fail(400,'无效合约或操作');
  const quote=simQuote(symbol);if(!quote?.fresh)return fail(409,'报价过期，暂停模拟操作');
  const price=quote.price,old=v.positions[symbol]||{qty:0,cost:0};
  let amount,qty;
  if(side==='buy'){
    amount=body.amount;
    if(!Number.isInteger(amount)||amount<1||amount>1000||amount>v.balance)return fail(400,'请输入1–1000练习点，且不得超过余额');
    qty=amount/price;
    v.balance-=amount;v.positions[symbol]={qty:old.qty+qty,cost:old.cost+amount};
  }else{
    if(!(old.qty>0))return fail(400,'没有该合约的模拟持有记录');
    qty=old.qty;amount=Math.floor(qty*price*100)/100;
    if(!Number.isFinite(amount)||amount<0||v.balance+amount>SIM_CAP)return fail(409,'模拟结算超过余额上限');
    v.balance=Math.round((v.balance+amount)*100)/100;delete v.positions[symbol];
  }
  const trade={id:crypto.randomBytes(12).toString('hex'),clientId,symbol,side,price,qty,amount,at:Date.now(),quoteAt:quote.at};
  v.trades.push(trade);simSave(name,v);return ok({trade});
}

const SIM_PERIODS=['line','1s','1m','3m','5m','15m','30m','1h','2h'];
const simDataCache=new Map();
let simDataActive=0;
async function simCached(key,ttl,loader){
  const now=Date.now();let item=simDataCache.get(key);
  if(item?.pending)return item.pending;
  if(item&&now-item.at<ttl)return item.value;
  if(simDataActive>=5)throw Error('行情请求繁忙');
  item={at:now,value:null,pending:null};simDataCache.set(key,item);simDataActive++;
  item.pending=(async()=>{try{item.value=await loader();return item.value}finally{item.at=Date.now();item.pending=null;simDataActive--}})();
  return item.pending;
}
function simBar(r){
  const [t,o,h,l,c,v]=r.map(Number);
  return [t,o,h,l,c,v].every(Number.isFinite)&&t>0&&o>0&&l>0&&h>=Math.max(o,c,l)&&l<=Math.min(o,c)&&v>=0?{t,o,h,l,c,v}:null;
}
function simSecondBars(trades){
  if(!Array.isArray(trades))return [];
  const map=new Map();
  for(const a of [...trades].sort((x,y)=>Number(x.T)-Number(y.T)||Number(x.a)-Number(y.a))){
    const p=Number(a.p),q=Number(a.q),t=Math.floor(Number(a.T)/1000)*1000;
    if(!Number.isFinite(t)||t<=0||!(p>0)||!Number.isFinite(p)||!(q>=0)||!Number.isFinite(q))continue;
    const b=map.get(t);
    if(b){b.h=Math.max(b.h,p);b.l=Math.min(b.l,p);b.c=p;b.v+=q}
    else map.set(t,{t,o:p,h:p,l:p,c:p,v:q});
  }
  return [...map.values()].slice(-150);
}
async function simChartData(symbol,interval){
  return simCached('chart:'+symbol+':'+interval,interval==='1s'?5000:15000,async()=>{
    const query='symbol='+encodeURIComponent(symbol);
    if(interval==='1s'){
      const raw=await json(BINANCE+'/fapi/v1/aggTrades?'+query+'&limit=1000',8000);
      return {symbol,interval,rows:simSecondBars(raw),source:'近期公开聚合成交按秒归并；无成交秒留空，覆盖长度随成交频率变化。'};
    }
    const p=interval==='line'?'1m':interval;
    const raw=await json(BINANCE+'/fapi/v1/klines?'+query+'&interval='+p+'&limit=150',8000);
    if(!Array.isArray(raw))throw Error('无有效K线');
    return {symbol,interval,rows:raw.map(simBar).filter(Boolean),source:interval==='line'?'1分钟公开K线收盘价连线（末根可能未收盘）':'交易所公开K线，末根可能尚未收盘'};
  });
}
async function simPublicInfo(symbol){
  return simCached('info:'+symbol,10000,async()=>{
    const q='symbol='+encodeURIComponent(symbol);
    const [fund,depth]=await Promise.allSettled([json(BINANCE+'/fapi/v1/premiumIndex?'+q,7000),json(BINANCE+'/fapi/v1/depth?'+q+'&limit=5',7000)]);
    const f=fund.status==='fulfilled'?fund.value:null,d=depth.status==='fulfilled'?depth.value:null;
    const levels=a=>Array.isArray(a)?a.slice(0,5).map(r=>({price:Number(r[0]),qty:Number(r[1])})).filter(r=>Number.isFinite(r.price)&&Number.isFinite(r.qty)&&r.price>0&&r.qty>=0):[];
    const rate=Number(f?.lastFundingRate),next=Number(f?.nextFundingTime),fundAt=Number(f?.time),mark=Number(f?.markPrice),at=Number(d?.T||d?.E);
    return {symbol,funding:f&&Number.isFinite(rate)&&Number.isFinite(next)&&next>0&&Number.isFinite(fundAt)&&fundAt>0?{rate,next,at:fundAt,mark:Number.isFinite(mark)&&mark>0?mark:null}:null,
      depth:d&&Number.isFinite(at)&&at>0?{asks:levels(d.asks),bids:levels(d.bids),at}:null};
  });
}

const PRACTICE_PAUSED=true;
function simRoute(req,res,url){
  if(!url.pathname.startsWith('/api/practice/'))return false;
  if(PRACTICE_PAUSED){req.resume();reply(res,503,{error:'暂停服务，请返回其他界面',paused:true});return true}
  const user=currentUser(req),p=url.pathname.slice('/api/practice/'.length),fail=(status,error)=>reply(res,status,{error});
  if(!user){fail(401,'请先登录');return true}
  try{
    if(req.method==='GET'&&p==='state'){reply(res,200,simView(user.username));return true}
    if(req.method==='GET'&&(p==='chart'||p==='public-info')){
      const symbol=url.searchParams.get('symbol')||'',interval=url.searchParams.get('interval')||'2h';
      if(!allowedSymbol(symbol)||!SIM_PERIODS.includes(interval)){fail(400,'无效合约或周期');return true}
      const task=p==='chart'?simChartData(symbol,interval):simPublicInfo(symbol);
      task.then(value=>{if(!res.destroyed)reply(res,value?200:503,value||{error:'公开行情暂不可用'})}).catch(()=>{if(!res.destroyed)fail(503,'公开行情暂不可用')});
      return true;
    }
    if(req.method==='GET'&&p==='review'){
      if(!isAdmin(user)){fail(403,'需要管理员权限');return true}
      reply(res,200,{pending:simRequests()});return true;
    }
    if(req.method!=='POST'||!['request','review','practice'].includes(p)){fail(404,'接口不存在');return true}
    if(req.headers['x-pro-practice']!=='1'||req.headers['sec-fetch-site']==='cross-site'||!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')){fail(403,'无效请求');req.resume();return true}
    if(Number(req.headers['content-length'])>4096||simPending>=6){fail(429,'请求过多或过大');req.resume();return true}
    simPending++;let chunks=[],size=0,done=false;
    const finish=()=>{if(done)return false;done=true;simPending--;return true};
    req.setTimeout(10000,()=>{finish();req.destroy()});req.on('aborted',finish);req.on('error',finish);req.on('close',finish);
    req.on('data',b=>{if(done)return;size+=b.length;if(size>4096){finish();chunks=[];fail(413,'请求过大');req.resume();return}chunks.push(b)});
    req.on('end',()=>{
      if(!finish())return;
      try{
        const actor=currentUser(req);if(actor?.username!==user.username){fail(401,'登录已过期');return}
        let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{fail(400,'无效内容');return}
        const r=simOperation(actor,p,body);reply(res,r.status,r.data);
      }catch(e){log('PRACTICE_ERROR '+String(e.code||'internal'));fail(500,'模拟记录保存失败')}
    });return true;
  }catch(e){log('PRACTICE_ERROR '+String(e.code||'internal'));fail(500,'模拟数据读取失败');return true}
}


function publicQuoteView(symbol,market,trade,now=Date.now()){
  const valid=(p,at)=>Number.isFinite(p)&&p>0&&Number.isFinite(at)&&at>0&&at<=now+1000;
  const tape=trade&&valid(trade.price,trade.at)?{price:trade.price,at:trade.at,receivedAt:trade.receivedAt,source:'aggTrade'}:null;
  const ticker=valid(market?.price,market?.priceAt)?{price:market.price,at:market.priceAt,source:'ticker'}:null;
  // Prefer the real trade time. A ticker event timestamp does not prove a new trade.
  // If tape is stale, fall back to the separate ticker quote with its own label.
  const q=tape&&now-tape.at<=2500?tape:ticker&&now-ticker.at<=2500?ticker:(tape&&(!ticker||tape.at>=ticker.at)?tape:ticker);
  const age=q?Math.max(0,now-q.at):null;
  return {symbol,price:q?.price??null,at:q?.at??null,source:q?.source??null,ageMs:age,fresh:age!==null&&age<=2500,serverTime:now};
}


const classicFlowCache=new Map();
let classicPulseCache=null;
function classicLiveView(symbol,now=Date.now()){
  const market=MARKETS.get(symbol);
  if(!market)return null;
  pro2Trades.watch(symbol);
  let cached=classicFlowCache.get(symbol);
  if(!cached||now-cached.at>=750){
    cached={at:now,micro:pro2Trades.getMicro(symbol),largeTrades:pro2Trades.getStats(symbol)};
    classicFlowCache.set(symbol,cached);
  }
  if(!classicPulseCache||now-classicPulseCache.at>=2000){
    classicPulseCache={at:now,value:pro2Trades.getMarketPulse()};
  }
  return {symbol,serverTime:now,quote:publicQuoteView(symbol,market,pro2Trades.getLatestPrint(symbol),now),
    micro:cached.micro,largeTrades:cached.largeTrades,flowAt:cached.at,marketPulse:classicPulseCache.value};
}


// Completed-candle retrospective study only. No active or pending trade indication.
function trendBreakReview(raw,minutes,now){
  const step=minutes*60000;
  const bars=(Array.isArray(raw)?raw:[]).map(r=>({t:Number(r[0]),o:Number(r[1]),h:Number(r[2]),l:Number(r[3]),c:Number(r[4]),end:Number(r[6])+1})).filter(r=>[r.t,r.o,r.h,r.l,r.c,r.end].every(Number.isFinite)&&r.t%step===0&&r.end===r.t+step&&r.end<=now&&r.l>0&&r.h>=Math.max(r.o,r.c,r.l)&&r.l<=Math.min(r.o,r.c)).sort((x,y)=>x.t-y.t);
  const contiguous=[];for(const bar of bars){if(contiguous.length&&bar.t!==contiguous.at(-1).t+step)contiguous.length=0;contiguous.push(bar)}
  const rows=contiguous,latestAt=rows.at(-1)?.end||0;
  if(rows.length<12||now-latestAt>step+30000)return {minutes,status:'等待连续已收盘K线',latestAt,n:0,same:0,opposite:0,flat:0,last:null};
  const mean=(arr)=>arr.reduce((x,y)=>x+y,0)/arr.length;
  function line(arr,field){const y=mean(arr.map(r=>r[field]));let top=0,bottom=0;for(let i=0;i<arr.length;i++){const dx=i-(arr.length-1)/2;top+=dx*(arr[i][field]-y);bottom+=dx*dx}const slope=top/bottom;return {slope,at:x=>y+slope*(x-(arr.length-1)/2)}}
  let n=0,same=0,opposite=0,flat=0,last=null;
  // The next candle must already have closed before a record is exposed.
  for(let i=10;i<rows.length-1;i++){
    const r=rows[i],p=rows[i-1],next=rows[i+1],prior=rows.slice(i-8,i),hi=line(prior,'h'),lo=line(prior,'l');
    const ma5=mean(rows.slice(i-4,i+1).map(r=>r.c)),ma10=mean(rows.slice(i-9,i+1).map(r=>r.c));
    const up=hi.slope<0&&p.c<=hi.at(7)&&r.c>hi.at(8)&&r.c>ma5&&ma5>ma10;
    const down=lo.slope>0&&p.c>=lo.at(7)&&r.c<lo.at(8)&&r.c<ma5&&ma5<ma10;
    if(up===down)continue;
    const direction=up?'上破':'下破',change=100*(next.c/r.c-1)*(up?1:-1);
    n++;if(change>.005)same++;else if(change<-.005)opposite++;else flat++;
    last={direction,breakAt:r.end,reviewAt:next.end,change};
  }
  return {minutes,status:'滚动历史复核',latestAt,n,same,opposite,flat,last};
}
const trendReviewCache=new Map();
let trendReviewBusy=false,trendReviewTimer=null;
async function sampleTrendReview(){
  if(stop||trendReviewBusy||!MARKETS.has('BTCUSDT'))return;
  trendReviewBusy=true;
  try{
    await Promise.all([1,3].map(async minutes=>{
      try{const raw=await json(BINANCE+'/fapi/v1/klines?symbol=BTCUSDT&interval='+minutes+'m&limit=150',7000);const t=Date.now();trendReviewCache.set(minutes,{...trendBreakReview(raw,minutes,t),fetchedAt:t});}
      catch{const old=trendReviewCache.get(minutes);trendReviewCache.set(minutes,{...old,minutes,status:'接口暂不可用 · 上次复核',fetchedAt:old?.fetchedAt||0});}
    }));
  }finally{trendReviewBusy=false}
}
function trendReviewView(symbol,now=Date.now()){
  if(symbol!=='BTCUSDT')return null;
  return [1,3].map(minutes=>{const x=trendReviewCache.get(minutes);return x?{...x,status:now-x.fetchedAt>45000?'数据待更新 · 上次复核':x.status}:{minutes,status:'等待已收盘K线',n:0,same:0,opposite:0,flat:0,last:null}});
}

let shortBookBusy=false,shortBookTimer=null;
async function sampleStudyBook(){
  if(stop||shortBookBusy||!MARKETS.has('BTCUSDT'))return;
  shortBookBusy=true;
  try{
    const row=await json(BINANCE+'/fapi/v1/ticker/bookTicker?symbol=BTCUSDT',5000);
    if(row.symbol==='BTCUSDT')shortStudy.onBook(Number(row.bidPrice),Number(row.bidQty),Number(row.askPrice),Number(row.askQty),Number(row.time));
  }catch{}finally{shortBookBusy=false}
}


function swingStudySummary(symbol,study,now=Date.now()){
  if(symbol!=='BTCUSDT')return {supported:false,reason:'新增五类模型目前仅有 BTCUSDT 独立研究数据，不混用其他合约样本'};
  const d=study.snapshot(now);
  const fresh=d.enabled&&Number.isFinite(d.latestAt)&&d.latestAt>0&&now-d.latestAt<=6000&&d.latestAt<=now+1000;
  const bookFresh=Number.isFinite(d.bookAt)&&d.bookAt>0&&now-d.bookAt<=10000&&d.bookAt<=now+1000;
  return {supported:true,enabled:d.enabled,fresh,latestAt:d.latestAt||null,bookFresh,bookAt:d.bookAt||null,horizonSeconds:d.horizonSeconds,serverAt:now,
    models:d.models.map(m=>{
      const last=d.history.find(x=>x.code===m.code&&x.reason==='complete');
      return {code:m.code,label:m.label,note:m.note,status:!d.enabled?'研究已暂停':!fresh?'等待新鲜公开成交':m.code==='ofi'&&!bookFresh?'等待有效盘口快照':m.status,
        samples:m.samples,aligned:m.aligned,opposite:m.opposite,flat:m.flat,invalid:m.invalid,mean:m.mean,alignment:m.alignment,lastCompletedAt:last?.endAt||null,lastCompleted:last&&Number.isFinite(last.change)?{direction:last.direction,change:last.change,endAt:last.endAt}:null,
        byRegime:m.code==='vwap'?m.byRegime:undefined};
    })};
}

// Lightweight public catalog, intentionally separate from the five-symbol research engine.
const catalogVenues=[{key:'binance',label:'币安U本位',base:BINANCE,api:'/fapi/v1',prefix:''},{key:'binance_coin',label:'币安币本位',base:'https://dapi.binance.com',api:'/dapi/v1',prefix:'COIN:'}];
const publicCatalog=new Map();let catalogTimer=null,catalogBusy=false;
function catalogRows(venue,info,tickers,t){
  if(!Array.isArray(info?.symbols)||!Array.isArray(tickers))throw Error('invalid catalog');
  const tick=new Map(tickers.map(x=>[x.symbol,x]));
  return info.symbols.filter(x=>(x.status||x.contractStatus)==='TRADING'&&x.contractType&&x.contractType!=='NONE'&&isCryptoContract(x)).map(x=>{
    const q=tick.get(x.symbol),px=Number(q?.lastPrice),chg=Number(q?.priceChangePercent),at=Number(q?.closeTime);
    return {symbol:venue.prefix+x.symbol,displaySymbol:x.symbol,exchange:venue.key==='binance_coin'?'coin':'binance',exchangeLabel:venue.label,contractSize:Number(x.contractSize)||0,quoteAsset:x.quoteAsset||'',contractType:x.contractType,price:Number.isFinite(px)&&px>0?px:null,change24h:Number.isFinite(chg)?chg:null,priceAt:Number.isFinite(at)&&at>0?at:0,quoteVolume24h:venue.key==='binance'?Number(q?.quoteVolume)||0:0,ready:false,selected:false,multi:false,matches:[],direction:'neutral',quoteOnly:true,reason:'仅公开行情 · 未运行研究模型',stale:!Number.isFinite(at)||t-at>45000||at>t+1000};
  });
}
async function refreshPublicCatalog(){
  if(stop||catalogBusy)return;catalogBusy=true;
  try{await Promise.all(catalogVenues.filter(v=>!STRUCTURE_ONLY||v.key==='binance').map(async v=>{
    const prev=publicCatalog.get(v.key);
    try{
      const info=await json(v.base+v.api+'/exchangeInfo',10000),now=Date.now();
      const rows=catalogRows(v,info,[],now);
      if(!rows.length)throw Error('empty trading catalog');
      publicCatalog.set(v.key,{info,infoAt:now,rows,at:now,error:false});
      if(v.key==='binance'){
        for(const x of rows.filter(x=>isLiveSymbol(x.symbol))){
          let m=MARKETS.get(x.symbol);
          if(!m){m=newMarket(x.symbol,0,0);m.priceAt=0;MARKETS.set(x.symbol,m)}
          m.exchange=x.exchange;m.exchangeLabel=x.exchangeLabel;m.apiSymbol=x.displaySymbol;m.displaySymbol=x.displaySymbol;m.quoteAsset=x.quoteAsset;m.contractType=x.contractType;m.contractSize=x.contractSize;
        }
        for(const symbol of LIVE_SYMBOLS)if(!rows.some(x=>x.symbol===symbol)){MARKETS.delete(symbol);log('PRIORITY_NOT_TRADING '+symbol);}
      }
    }catch{publicCatalog.set(v.key,{...prev,error:true});}
  }));}finally{catalogBusy=false}
}

// F/E retrospective observations, not current direction or order instructions.
// Each tag carries the historical interval and its public data evidence.
const QUANT_NAMES={ofi:'F订单流失衡',absorb:'F大单吸收打法',cross:'F跨交易所联动',cvd:'F累计成交量差',liq:'F爆仓清算打法',ratio:'E多空账户比',spot:'E现货合约联动',news:'E市场信息驱动',depth:'m盘口深度失衡',oi:'m持仓量（OI）',large:'m大额成交',speed:'m成交速度',funding:'m资金费率'};
const quantData=new Map(),quantBooks=new Map(),quantQuotes=new Map(),quantLiq=new Map(),quantRatios=new Map(),quantSockets=new Map();
let quantTimer=null,quantRatioTimer=null,quantBusy=false,quantRatioBusy=false,quantRatioCursor=0,quantEnd=0;
const qStep=300000;
const quantExtra=new Map(),quantFunding=new Map();let quantExtraTimer=null,quantExtraBusy=false,quantExtraCursor=0;
function quantTag(code,end,evidence,observedSide='neutral'){return {code,name:QUANT_NAMES[code],end,evidence,observedSide:['up','down'].includes(observedSide)?observedSide:'neutral'}}
function quantSide(value){return value>0?'up':value<0?'down':'neutral'}
function quantBook(m,row,at){
  const bid=Number(row.bidPrice),ask=Number(row.askPrice),b=Number(row.bidQty),a=Number(row.askQty);
  if(!(bid>0&&ask>=bid&&b>=0&&a>=0&&b+a>0))return;
  const prev=quantBooks.get(m.symbol)||[],last=prev.at(-1);
  if(last&&at<=last.at)return;
  prev.push({at,bid,ask,b,a});while(prev.length&&prev[0].at<at-3*qStep)prev.shift();quantBooks.set(m.symbol,prev);
}
function quantBookReview(rows,end){
  const r=(rows||[]).filter(x=>x.at>=end-qStep&&x.at<end);let n=0,sum=0;
  for(let i=1;i<r.length;i++){const p=r[i-1],q=r[i];if(q.at-p.at>45000)continue;
    const scale=q.b+q.a+p.b+p.a;if(!scale)continue;
    sum+=((q.bid>=p.bid?q.b:0)-(q.bid<=p.bid?p.b:0)-(q.ask<=p.ask?q.a:0)+(q.ask>=p.ask?p.a:0))/scale;n++;}
  return n>=8&&Math.abs(sum/n)>=.15?quantTag('ofi',end,'买一卖一历史快照净失衡，非全量挂撤单',quantSide(sum)):null;
}
function quantTapeReview(w){
  if(!w)return [];
  const tags=[],total=w.buy+w.sell,large=w.largeBuy+w.largeSell;
  if(!(total>0&&w.first>0&&w.last>0))return tags;
  if(w.buyCount+w.sellCount>=100&&Math.abs(w.buy-w.sell)/total>=.35)tags.push(quantTag('cvd',w.end,'已结束5分钟主动成交额差占比异常（计价金额CVD）',quantSide(w.buy-w.sell)));
  if(large>0&&w.largeBuyCount+w.largeSellCount>=3&&large/total>=.15&&Math.abs(w.largeBuy-w.largeSell)/large>=.6&&Math.abs(w.last/w.first-1)<=.0005)tags.push(quantTag('absorb',w.end,'10万门槛聚合成交明显偏向但价格净位移较小；不能证明隐藏挂单或推断后续方向','neutral'));
  return tags;
}

function quantDepthReview(book,end){
  const sum=levels=>{if(!Array.isArray(levels)||levels.length<10)return null;let total=0;for(const x of levels.slice(0,20)){const p=Number(x[0]),q=Number(x[1]);if(!(p>0&&q>=0&&Number.isFinite(p)&&Number.isFinite(q)))return null;total+=q;}return total;};
  const bid=sum(book?.bids),ask=sum(book?.asks);
  if(bid===null||ask===null||!(bid+ask>0)||!(Number(book.bids[0][0])<Number(book.asks[0][0])))return null;
  const imbalance=(bid-ask)/(bid+ask);
  return Math.abs(imbalance)>=.4?quantTag('depth',end,'公开前20档挂单数量失衡；单次快照，非成交或真实意图',quantSide(imbalance)):null;
}
function quantOIReview(rows,end){
  if(!Array.isArray(rows))return null;
  const valid=rows.map(x=>({at:Number(x.timestamp),oi:Number(x.sumOpenInterest)})).filter(x=>x.at>0&&x.at<=end&&x.oi>0&&Number.isFinite(x.oi)).sort((a,b)=>a.at-b.at);
  const last=valid.at(-1),prev=valid.at(-2);
  if(!last||!prev||last.at-prev.at!==qStep||end-last.at>qStep)return null;
  const pct=100*(last.oi/prev.oi-1);
  return Math.abs(pct)>=2?quantTag('oi',last.at,'已发布5分钟持仓量变化 '+pct.toFixed(2)+'%；总持仓变化不区分多空','neutral'):null;
}
function quantExtraTape(w,prior){
  if(!w)return [];
  const tags=[],large=w.largeBuy+w.largeSell;
  if(large>0&&w.largeBuyCount+w.largeSellCount>=3&&Math.abs(w.largeBuy-w.largeSell)/large>=.5)
    tags.push(quantTag('large',w.end,'历史10万计价单位以上聚合成交偏向；不能识别大户身份',quantSide(w.largeBuy-w.largeSell)));
  const n=w.buyCount+w.sellCount,p=prior?prior.buyCount+prior.sellCount:0;
  if(prior&&p>=100&&n>=200&&n/p>=2)tags.push(quantTag('speed',w.end,'已结束5分钟聚合成交笔数为前5分钟的 '+(n/p).toFixed(2)+' 倍；非逐笔原始成交','neutral'));
  return tags;
}
async function sampleQuantExtra(){
  if(stop||quantExtraBusy)return;quantExtraBusy=true;
  try{
    const list=[...MARKETS.values()].filter(m=>m.exchange==='binance'||m.exchange==='coin').sort((a,b)=>a.symbol.localeCompare(b.symbol));
    if(!list.length)return;
    const m=list[quantExtraCursor++%list.length],base=m.exchange==='coin'?'https://dapi.binance.com':BINANCE,api=m.exchange==='coin'?'/dapi/v1':'/fapi/v1';
    const end=Math.floor(Date.now()/qStep)*qStep-qStep;
    const tasks=[json(base+api+'/depth?symbol='+encodeURIComponent(m.apiSymbol)+'&limit=20',6000)];
    if(m.exchange==='binance')tasks.push(json(BINANCE+'/futures/data/openInterestHist?symbol='+encodeURIComponent(m.apiSymbol)+'&period=5m&limit=5',6000));
    const results=await Promise.allSettled(tasks),old=quantExtra.get(m.symbol)||{},next={...old};
    if(results[0]?.status==='fulfilled'){
      const row=results[0].value,at=Number(row.T||row.E);
      if(at>0&&Math.abs(Date.now()-at)<60000){next.depth={at,tag:quantDepthReview(row,at)};try{hft60.onBook(m.symbol,row,at)}catch(e){log('HFT60_BOOK_ERROR '+String(e.message||e).slice(0,100))}}
    }
    if(results[1]?.status==='fulfilled'){const tag=quantOIReview(results[1].value,end);next.oi={at:tag?.end||end,tag}}
    quantExtra.set(m.symbol,next);
  }catch{}finally{quantExtraBusy=false}
}
async function sampleQuantFunding(){
  await Promise.allSettled(catalogVenues.map(async v=>{
    const rows=await json(v.base+v.api+'/premiumIndex',6000);if(!Array.isArray(rows))return;
    const now=Date.now();
    for(const x of rows){
      const key=v.prefix+x.symbol,m=MARKETS.get(key),at=Number(x.time),rate=Number(x.lastFundingRate);
      if(!m||m.contractType!=='PERPETUAL'||!Number.isFinite(rate)||!(at>0&&Math.abs(now-at)<90000))continue;
      const old=quantFunding.get(key)||[];
      if(old.at(-1)?.at>=at)continue;
      old.push({at,tag:Math.abs(rate)>=.0005?quantTag('funding',at,'公开资金费率快照 '+(rate*100).toFixed(4)+'%；不推断价格方向','neutral'):null});
      while(old.length&&old[0].at<now-900000)old.shift();quantFunding.set(key,old);
    }
  }));
}

function quantQuoteSample(key,price,at){
  if(!(price>0&&Number.isFinite(at)&&at>0&&Math.abs(Date.now()-at)<90000))return;
  const r=quantQuotes.get(key)||[];if(r.at(-1)?.at>=at)return;r.push({at,price});
  while(r.length&&r[0].at<at-3*qStep)r.shift();quantQuotes.set(key,r);
}
function quantMove(key,end){
  const rows=quantQuotes.get(key)||[],start=end-qStep;
  const left=rows.filter(x=>x.at<=start).at(-1),right=rows.filter(x=>x.at<=end).at(-1);
  if(!left||!right||start-left.at>75000||end-right.at>75000||right.at<=left.at)return null;
  return 100*(right.price/left.price-1);
}
function quantLink(m,end,code){
  if(m.exchange!=='binance'||m.contractType!=='PERPETUAL'||m.quoteAsset!=='USDT'||!m.apiSymbol.endsWith('USDT'))return null;
  const base=m.apiSymbol.slice(0,-4),own=quantMove('f:'+m.symbol,end),other=quantMove((code==='spot'?'s:':'x:')+base+'USDT',end);
  if(own===null||other===null||Math.abs(own)<.15||Math.abs(other)<.15||own*other<=0||Math.abs(own-other)>.2)return null;
  return quantTag(code,end,code==='spot'?'币安现货及永续历史5分钟同向变化':'币安与OKX同标的USDT永续历史5分钟同向变化',quantSide(own));
}
function connectQuantLiq(ex){
  if(stop||quantSockets.has(ex))return;
  let ws;try{ws=new WebSocket(ex==='coin'?'wss://dstream.binance.com/ws/!forceOrder@arr':BINANCE_WS+LIVE_SYMBOLS.map(s=>s.toLowerCase()+'@forceOrder').join('/'))}catch{return}
  quantSockets.set(ex,ws);
  ws.addEventListener('message',event=>{if(stop||quantSockets.get(ex)!==ws)return;try{
    const data=JSON.parse(String(event.data)),d=data.data||data;
    for(const item of Array.isArray(d)?d:[d]){
      const v=item?.o;if(item?.e!=='forceOrder'||!v)continue;
      const key=(ex==='coin'?'COIN:':'')+v.s,m=MARKETS.get(key),at=Number(v.T),qty=Number(v.z),px=Number(v.ap);
      if(!m||!(qty>0&&px>0&&at>0&&Math.abs(Date.now()-at)<90000))continue;
      const value=ex==='coin'?qty*m.contractSize:qty*px;
      if(!(value>0)||!['BUY','SELL'].includes(v.S))continue;
      const r=quantLiq.get(key)||[],id=[at,v.S,qty,px].join(':');
      if(r.some(x=>x.id===id))continue;r.push({id,at,value,side:v.S});
      while(r.length&&(r[0].at<Date.now()-3*qStep||r.length>1000))r.shift();quantLiq.set(key,r);
    }
  }catch{}});
  ws.addEventListener('error',()=>{try{ws.close()}catch{}});
  ws.addEventListener('close',()=>{if(quantSockets.get(ex)===ws)quantSockets.delete(ex)});
}
async function sampleQuantRatios(){
  if(stop||quantRatioBusy)return;quantRatioBusy=true;
  try{
    const list=[...MARKETS.values()].filter(m=>m.exchange==='binance'&&m.contractType==='PERPETUAL').sort((a,b)=>a.symbol.localeCompare(b.symbol));
    if(!list.length)return;
    const m=list[quantRatioCursor++%list.length];
    const data=await json(BINANCE+'/futures/data/globalLongShortAccountRatio?symbol='+encodeURIComponent(m.apiSymbol)+'&period=5m&limit=4',6000);
    if(!Array.isArray(data))return;
    const now=Date.now(),cut=Math.floor(now/qStep)*qStep-qStep;
    const valid=data.filter(x=>Number(x.timestamp)<=cut&&Number(x.timestamp)>cut-2*qStep&&Number(x.longShortRatio)>0).sort((a,b)=>Number(a.timestamp)-Number(b.timestamp)).at(-1);
    if(valid){const r=Number(valid.longShortRatio),at=Number(valid.timestamp);quantRatios.set(m.symbol,{at,tag:r>=2||r<=.5?quantTag('ratio',at,'公开全市场账户多空比偏离均衡；表示账户数量偏向，非仓位金额或方向预测',quantSide(r-1)):null})}
  }catch{}finally{quantRatioBusy=false}
}
async function sampleQuantHistory(){
  if(stop||quantBusy)return;quantBusy=true;
  try{
    connectQuantLiq('binance');
    for(const m of MARKETS.values())if(m.exchange==='binance')quantQuoteSample('f:'+m.symbol,m.price,m.priceAt);
    await Promise.allSettled([
      sampleQuantFunding(),
      json('https://api.binance.com/api/v3/ticker/24hr',8000).then(rows=>{if(Array.isArray(rows))for(const x of rows)if(isLiveSymbol(x.symbol))quantQuoteSample('s:'+x.symbol,Number(x.lastPrice),Number(x.closeTime))}),
      json(OKX+'/api/v5/market/tickers?instType=SWAP',8000).then(res=>{if(Array.isArray(res?.data))for(const x of res.data)if(x.instId?.endsWith('-USDT-SWAP')&&isLiveSymbol(x.instId.replace('-USDT-SWAP','USDT')))quantQuoteSample('x:'+x.instId.replace('-USDT-SWAP','USDT'),Number(x.last),Number(x.ts))})
    ]);
    const end=Math.floor(Date.now()/qStep)*qStep-qStep;
    if(end===quantEnd)return;quantEnd=end;
    for(const m of MARKETS.values()){
      const w=pro2Trades.historicalWindow(m.symbol,end),prior=pro2Trades.historicalWindow(m.symbol,end-qStep);
      const tags=[...quantTapeReview(w),...quantExtraTape(w,prior)],book=quantBookReview(quantBooks.get(m.symbol),end);
      if(book)tags.push(book);
      for(const code of ['cross','spot']){const q=quantLink(m,end,code);if(q)tags.push(q)}
      const liq=(quantLiq.get(m.symbol)||[]).filter(x=>x.at>=end-qStep&&x.at<end);
      if(liq.length&&liq.reduce((n,x)=>n+x.value,0)>=100000){const buy=liq.filter(x=>x.side==='BUY').reduce((n,x)=>n+x.value,0),sell=liq.filter(x=>x.side==='SELL').reduce((n,x)=>n+x.value,0);const side=buy+sell>0&&Math.abs(buy-sell)/(buy+sell)>=.35?quantSide(buy-sell):'neutral';tags.push(quantTag('liq',end,'历史公开清算买卖订单偏向；推送可能漏报，不预测后续方向',side));}
      quantData.set(m.symbol,tags);
    }
    for(const key of quantData.keys())if(!MARKETS.has(key)){quantData.delete(key);quantBooks.delete(key);quantLiq.delete(key);quantRatios.delete(key);quantExtra.delete(key);quantFunding.delete(key)}
  }finally{quantBusy=false}
}
function quantFor(symbol,now=Date.now()){
  const tags=(quantData.get(symbol)||[]).filter(t=>now-t.end<=2*qStep+90000&&t.end<=now-qStep);
  const ratio=quantRatios.get(symbol);
  if(ratio?.tag&&now-ratio.at<=45*60000)tags.push(ratio.tag);
  const extra=quantExtra.get(symbol)||{};
  for(const code of ['depth','oi']){const v=extra[code];if(v?.tag&&now-v.at>=qStep&&now-v.at<=45*60000)tags.push(v.tag);}
  const fund=(quantFunding.get(symbol)||[]).filter(x=>x.at<=now-qStep).at(-1);if(fund?.tag&&now-fund.at<=2*qStep+90000)tags.push(fund.tag);
  return tags;
}

function publicQuoteRows(now=Date.now()){
  return [...MARKETS.values()].filter(m=>isLiveSymbol(m.symbol)).map(m=>{
    const q=publicQuoteView(m.symbol,m,pro2Trades.getLatestPrint(m.symbol),now);
    return {symbol:m.symbol,price:q.price,priceAt:q.at||0,change24h:m.change24h,stale:!q.fresh,ageMs:q.ageMs,source:q.source,checked:false,trade:pro2Trades.getStats(m.symbol),quoteVolume24h:m.quoteVolume24h};
  });
}
function fullMarketSnapshot(core,now=Date.now(),compact=false){
  const live=new Map(publicQuoteRows(now).map(x=>[x.symbol,x]));
  const rows=new Map(core.symbols.filter(x=>isLiveSymbol(x.symbol)).map(x=>[x.symbol,{...x,...live.get(x.symbol),quant:quantFor(x.symbol,now),priority:true}]));
  for(const s of LIVE_SYMBOLS)if(!rows.has(s))rows.set(s,{symbol:s,displaySymbol:s,exchange:'binance',exchangeLabel:'币安U本位',price:null,priceAt:0,stale:true,ready:false,quoteOnly:true,priority:true,matches:[],direction:'neutral',reason:'重点合约 · 等待交易所确认'});
  const standby=new Map();
  for(const v of catalogVenues){for(const x of publicCatalog.get(v.key)?.rows||[]){if(!rows.has(x.symbol))standby.set(x.symbol,{symbol:x.symbol,displaySymbol:x.displaySymbol,exchange:x.exchange,exchangeLabel:x.exchangeLabel,price:null,priceAt:0,stale:true,ready:false,quoteOnly:true,standby:true,reason:'待机中',matches:[],direction:'neutral'});}}
  return {...core,symbols:compact?[...rows.values()]:[...rows.values(),...standby.values()],priorityMode:true,compact,catalog:{count:rows.size+standby.size,researchCount:core.counts.eligible,venues:catalogVenues.map(v=>({label:v.label,count:publicCatalog.get(v.key)?.rows?.length||0,at:publicCatalog.get(v.key)?.at||0,error:!!publicCatalog.get(v.key)?.error}))}};
}

let lastPageHealthLog=0;
const mtfCache=new Map();let mtfBusy=false,mtfNext=0;
// Retrospective illustration only: require the entire future 60-minute window
// to have closed before exposing an example. No new live price plan.
function settledMtfExample(model,input){
  const step=input.period==='15m'?900000:300000;
  const horizon=3600000,closed=model.bars(input.main,input.period,input.now);
  const end=closed.at(-1).end;
  // Historical comparison only. Keep identical original model levels for all horizons.
  // 15m bars cannot determine a 10m exit or the precise within-bar touch time.
  const horizons=input.period==='15m'?[15,30,45,60]:[10,15,30,45,60];
  let control=null;
  for(let offset=2*horizon;offset<=12*horizon;offset+=step){
    const at=end-offset;
    try{
      const sample=model.evaluate({...input,now:at,funding:null});
      if(sample.closedAt!==at)continue;
      const d=sample.direction==='up'?1:sample.direction==='down'?-1:0;
      const base=closed.find(b=>b.end===at),atr=sample.values?.atr;
      const matched=!!sample.reference;
      // Deterministic historical control, not a qualifying rule match. Never use the latest price.
      if(!matched&&(control||!d||!base||!Number.isFinite(atr)||atr<=0))continue;
      const ref=sample.reference||{entry:base.c,target:base.c+d*2*atr,stop:base.c-d*1.5*atr,referenceAt:at};
      if(ref.referenceAt!==at||![ref.entry,ref.target,ref.stop].every(v=>Number.isFinite(v)&&v>0))continue;
      const future=closed.filter(b=>b.t>=at&&b.end<=at+horizon);
      if(future.length!==horizon/step||future[0].t!==at||future.at(-1).end!==at+horizon)continue;
      const up=sample.direction==='up';if(!up&&sample.direction!=='down')continue;
      let hit=null;
      for(const b of future){
        const target=up?b.h>=ref.target:b.l<=ref.target,stop=up?b.l<=ref.stop:b.h>=ref.stop;
        if(target||stop){hit={outcome:target&&stop?'ambiguous':target?'target':'stop',fromMinutes:(b.t-at)/60000,throughMinutes:(b.end-at)/60000};break;}
      }
      const outcomes=horizons.map(minutes=>hit&&hit.throughMinutes<=minutes?{minutes,...hit}:{minutes,outcome:'timeout',fromMinutes:minutes,throughMinutes:minutes});
      const result={kind:matched?'matched':'control',at,settledThrough:at+horizon,entry:ref.entry,target:ref.target,stop:ref.stop,outcome:outcomes.at(-1).outcome,barMinutes:step/60000,outcomes};
      if(matched)return result;
      control=result;
    }catch{} // Insufficient earlier history is not a valid example.
  }
  return control;
}
function mtfDataOnly(x,age){
  const c=x.checks||{},v=x.values||{},finite=k=>Number.isFinite(v[k]);
  const checks={hour:finite('ema20')&&finite('ema50'),four:typeof c.four==='boolean',trend:typeof c.trend==='boolean',momentum:finite('rsi'),macd:finite('macd')&&finite('hist'),volatility:finite('atr')&&finite('bbWidth')&&finite('bbMedian'),volumeVWAP:finite('volume')&&finite('vwap'),flowSame:finite('flow')};
  const historicalTrend=checks.hour?(v.ema20>v.ema50?'up':v.ema20<v.ema50?'down':'neutral'):null;
  return {symbol:x.symbol,period:x.period,closedAt:x.closedAt,asOf:x.asOf,cacheAgeMs:age,dataChecks:checks,historicalTrend,settledExample:x.settledExample||null,values:{rsi:v.rsi,atr:v.atr,volume:v.volume}};
}
// V10 historical six-stage research. Inlined into the existing deployed server file.
const structureState={rows:new Map(),errors:new Map(),queue:[],cut:0,total:0,processed:0,busy:false,nextAt:0,current:null,cycleDone:0,completedStudies:[],startedAt:0,lastProgressAt:0,lastRequestAt:0,requests:0,cacheHits:0,backoffReason:''};
let structureTimer=null;
const structureCandleCache=new Map();
const STRUCTURE_REQUEST_GAP=650,STRUCTURE_CACHE_MAX=1800;
function structureCut(now){return Math.floor((now-7200000)/900000)*900000;}
function structureCacheKey(symbol,period){return symbol+':'+period;}
function structureCacheEnd(period,cut){const step={'1d':86400000,'4h':14400000,'1h':3600000}[period];return step?Math.floor(cut/step)*step:null;}
async function structureReadCandles(symbol,period,limit,cut){
  const x=structureState,key=structureCacheKey(symbol,period),end=structureCacheEnd(period,cut),cached=structureCandleCache.get(key);
  const aligned=cut===end;
  if(end!==null&&cached?.end===end&&cached.aligned===aligned){x.cacheHits++;return cached.raw;}
  const delay=Math.max(0,x.lastRequestAt+STRUCTURE_REQUEST_GAP-Date.now());if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
  if(stop)throw Error('study stopped');
  x.lastRequestAt=Date.now();x.requests++;
  const raw=await json(BINANCE+'/fapi/v1/klines?'+new URLSearchParams({symbol,interval:period,limit:String(limit),endTime:String(cut+(period==='5m'?3600000:0)-1)}),10000);
  if(end!==null){const step={'1d':86400000,'4h':14400000,'1h':3600000}[period];structureBars(raw,step,cut,period==='1d'?30:40);structureCandleCache.delete(key);structureCandleCache.set(key,{end,aligned,raw:raw.filter(row=>Number(row[0])+step<=end)});if(structureCandleCache.size>STRUCTURE_CACHE_MAX)structureCandleCache.delete(structureCandleCache.keys().next().value);}
  return raw;
}
function structureBars(raw,step,end,min){
  if(!Array.isArray(raw))throw Error('K线响应无效');
  const rows=raw.map(x=>({t:Number(x[0]),end:Number(x[0])+step,o:Number(x[1]),h:Number(x[2]),l:Number(x[3]),c:Number(x[4]),v:Number(x[5]),quote:x[7]==null?null:Number(x[7]),buyQuote:x[10]==null?null:Number(x[10])})).filter(x=>x.end<=end).sort((a,b)=>a.t-b.t);
  if(rows.length<min||rows.some((b,i)=>![b.t,b.o,b.h,b.l,b.c,b.v].every(Number.isFinite)||b.l<=0||b.h<Math.max(b.o,b.c)||b.l>Math.min(b.o,b.c)||b.v<0||(i&&b.t!==rows[i-1].end))||rows.at(-1).end!==Math.floor(end/step)*step)throw Error('历史K线不足、过期或不连续');
  return rows;
}
function classifyStructure(daily,four,hour,main,five){
  // A deliberately simple, unvalidated translation of the qualitative video.
  const avg=x=>x.reduce((a,b)=>a+b,0)/x.length,ema=(a,n)=>a.slice(1).reduce((p,x)=>p+2/(n+1)*(x.c-p),a[0].c);
  const hi=a=>Math.max(...a.map(x=>x.h)),lo=a=>Math.min(...a.map(x=>x.l));
  const sign=x=>x>0?1:x<0?-1:0;
  const dayDir=sign(ema(daily,9)-ema(daily,20)),fourDir=sign(ema(four,9)-ema(four,20)),hourDir=sign(ema(hour,9)-ema(hour,20));
  const d=dayDir===fourDir?fourDir:0;
  const last=main.at(-1),prior=main.slice(-9,-1),older=main.slice(-17,-9),local=five.slice(-12),boxHigh=hi(prior),boxLow=lo(prior);
  const tr=main.slice(-15).map((b,i,a)=>i?Math.max(b.h-b.l,Math.abs(b.h-a[i-1].c),Math.abs(b.l-a[i-1].c)):b.h-b.l).slice(1);
  const atr=avg(tr),range=boxHigh-boxLow,priorRange=hi(older)-lo(older);
  if(!(atr>0&&priorRange>0&&range>0))return {stage:0,reason:'结构或波动不足'};
  const trend=d===1?'历史上行结构':d===-1?'历史下行结构':'历史趋势不一致';
  const compressed=range<=priorRange*.8;
  const breakUp=last.c>boxHigh,breakDown=last.c<boxLow;
  const broke=d===1?breakUp:d===-1?breakDown:false,opposite=d===1?breakDown:d===-1?breakUp:false;
  const localAligned=d!==0&&d*(local.at(-1).c-local[0].c)>0;
  const recent=hour.slice(-8),earlier=hour.slice(-16,-8),trendAdvance=d===1?hi(recent)>hi(earlier):d===-1?lo(recent)<lo(earlier):false;
  const pull=d===1?(hi(recent)-hour.at(-1).c)/hour.at(-1).c:d===-1?(hour.at(-1).c-lo(recent))/hour.at(-1).c:0;
  const pullLarge=pull>=2*atr/last.c;
  const nearBoundary=d===1?hi(four.slice(-20,-1))-last.c:d===-1?last.c-lo(four.slice(-20,-1)):0;
  const weakClose=d!==0&&d*(last.c-last.o)<=0;
  const volumeRatio=avg(main.slice(-21,-1).map(x=>x.v))>0?last.v/avg(main.slice(-21,-1).map(x=>x.v)):null;
  const wickRisk=(last.h-last.l)>0&&Math.abs(last.c-last.o)/(last.h-last.l)<.35;
  let stage=0,reason='结构不明确';
  if(!d){stage=6;reason='日线和4小时趋势不一致，暂归震荡观察';}
  else if(opposite&&trendAdvance&&nearBoundary<=atr){stage=5;reason='大级别边界附近出现历史反向破位';}
  else if(opposite||hourDir!==d){stage=3;reason='小时方向分歧或局部反向破位';}
  else if(broke&&compressed&&localAligned&&!wickRisk){stage=pullLarge&&trendAdvance?4:1;reason=stage===4?'先前趋势回撤后局部历史再突破':'局部收敛后历史结构突破';}
  else if(trendAdvance&&compressed&&!pullLarge&&!broke&&!opposite){stage=2;reason='趋势内局部收敛整理';}
  else if(trendAdvance&&pullLarge){stage=3;reason='历史趋势内较大回撤';}
  else if(weakClose&&nearBoundary<=atr){stage=5;reason='接近大级别历史边界并出现反向实体';}
  else if(compressed){stage=6;reason='区间收敛但未形成清晰阶段';}
  const support=lo(four.slice(-20,-1)),resistance=hi(four.slice(-20,-1));
  return {stage,trend,reason,compressed,localAligned,wickRisk,volumeRatio,atr,support,resistance,boxHigh,boxLow,matched:[1,2,4].includes(stage)};
}
// V10.1: experimental historical checks only; no live orders or extra exchange requests.
const STRUCTURE_CHECK_NAMES=['retest','stability','trend','volume','vwap','cvd','atr','space'];
const STRUCTURE_HORIZONS=[10,15,30,45,60];
const STRUCTURE_COST=.0014; // illustrative 0.10% round-trip fees + 0.04% round-trip slippage.
function structureConfirmations(r,h,f,m,five,cut){
  const side=r.trend==='历史上行结构'?1:r.trend==='历史下行结构'?-1:0;
  const unknown=Object.fromEntries(STRUCTURE_CHECK_NAMES.map(k=>[k,null]));
  if(!r.matched||!side||!Number.isFinite(r.atr)||r.atr<=0)return unknown;
  const entry=m.at(-1).c,atr=r.atr,level=side===1?r.boxHigh:r.boxLow;
  const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
  const ema=(a,n)=>a.slice(1).reduce((p,x)=>p+2/(n+1)*(x.c-p),a[0].c);
  const last=five.slice(-3);
  // Require a break, retest and later close, all before or at the historical cutoff.
  const broke=b=>side*(b.c-level)>0;
  const retest=last.length===3&&broke(last[0])&&broke(last[1])&&broke(last[2])&&(side===1?last[1].l<=level+.2*atr:last[1].h>=level-.2*atr)&&side*(last[2].c-last[1].c)>0;
  const stability=last.length===3&&last.every(b=>broke(b))&&side*(last[2].c-last[0].c)>0;
  const trend=h.length>=50&&f.length>=50?side*(ema(h,20)-ema(h,50))>0&&side*(ema(f,20)-ema(f,50))>0:null;
  const base=mean(five.slice(-23,-3).map(b=>b.v));
  const volume=base>0?last.filter(b=>b.v>=1.2*base).length>=2:null;
  const dayStart=Math.floor((cut-1)/86400000)*86400000,day=m.filter(b=>b.t>=dayStart);
  const completeDay=day.length>0&&day[0].t===dayStart&&day.at(-1).end===cut;
  const dayVol=day.reduce((s,b)=>s+b.v,0);
  const vwap=completeDay&&dayVol>0&&day.every(b=>Number.isFinite(b.quote)&&b.quote>=0)?day.reduce((s,b)=>s+b.quote,0)/dayVol:null;
  const cvd=last.every(b=>Number.isFinite(b.quote)&&Number.isFinite(b.buyQuote)&&b.quote>=0&&b.buyQuote>=0&&b.buyQuote<=b.quote)&&last.some(b=>b.quote>0)?side*last.reduce((s,b)=>s+2*b.buyQuote-b.quote,0)>0:null;
  const atrRatio=atr/entry,atrOk=atrRatio>=.001&&atrRatio<=.03;
  const risk=side*(entry-(side===1?r.boxLow:r.boxHigh)),room=side*((side===1?r.resistance:r.support)-entry);
  const space=risk>0&&room>=1.5*risk;
  return {retest,stability,trend,volume,vwap:vwap===null?null:side*(entry-vwap)>0,cvd,atr:atrOk,space};
}
function structureGroups(r,checks){
  return {A:!!r.matched,B:!!r.matched&&checks.retest===true,C:!!r.matched&&checks.trend===true&&checks.volume===true,D:!!r.matched&&STRUCTURE_CHECK_NAMES.every(k=>checks[k]===true)};
}
// Grades describe completed retrospective cohorts only; not position sizing or current entry advice.
function structureReviewGrade(r,checks,example,entry){
  const passed=STRUCTURE_CHECK_NAMES.filter(k=>checks?.[k]===true).length;
  const available=STRUCTURE_CHECK_NAMES.filter(k=>typeof checks?.[k]==='boolean').length;
  const required=['retest','stability','trend','atr','space'];
  const missing=required.filter(k=>checks?.[k]!==true);
  const side=r.trend==='历史上行结构'?1:r.trend==='历史下行结构'?-1:0;
  const validPrices=!!example&&side!==0&&[entry,example.target,example.stop].every(v=>Number.isFinite(v)&&v>0)&&side*(example.target-entry)>0&&side*(entry-example.stop)>0&&side*(example.target-entry)/entry>STRUCTURE_COST;
  let grade='wait',reason='未达到严格复核条件';
  if(!r.matched||![1,4].includes(r.stage))reason='非启动或二波启动阶段';
  else if(available!==8)reason='复核数据不足';
  else if(!validPrices)reason='无有效历史价格区间或空间不足以覆盖假设成本';
  else if(missing.length)reason='必要条件未全部符合';
  else if(passed===8){grade='medium';reason='八项完整符合，仅用于历史模拟分组';}
  else if(passed===7){grade='light';reason='七项符合且必要条件齐全，仅用于历史模拟分组';}
  return {grade,passed,available,missing,validPrices,reason};
}
function structureHistoricalReturns(example,side,entry,future){
  if(!example||!side)return null;
  return STRUCTURE_HORIZONS.map(minutes=>{
    const bars=future.slice(0,minutes/5);let kind='timeout',exit=bars.at(-1).c;
    for(const b of bars){
      if(side*(b.o-example.stop)<=0){kind='stop';exit=b.o;break;}
      if(side*(b.o-example.target)>=0){kind='target';exit=example.target;break;}
      const t=side===1?b.h>=example.target:b.l<=example.target,sl=side===1?b.l<=example.stop:b.h>=example.stop;
      if(t&&sl){kind='ambiguous';exit=null;break;}
      if(t||sl){kind=t?'target':'stop';exit=t?example.target:example.stop;break;}
    }
    return {minutes,kind,net:exit===null?null:side*(exit/entry-1)-STRUCTURE_COST};
  });
}
function structureGroupStats(rows){
  const groups={};
  for(const id of ['A','B','C','D','E6','E7','E8','light','medium','wait']){
    const selected=rows.filter(r=>r.groups?.[id]===true);
    groups[id]={matched:selected.length,missingPrice:selected.filter(r=>!r.researchReturns).length,horizons:STRUCTURE_HORIZONS.map(minutes=>{
      const records=selected.flatMap(r=>r.researchReturns?.filter(v=>v.minutes===minutes)||[]);
      const valid=records.filter(v=>Number.isFinite(v.net)),wins=valid.filter(v=>v.net>0).length;
      return {minutes,n:valid.length,wins,winRate:valid.length?wins/valid.length:null,meanNet:valid.length?valid.reduce((s,v)=>s+v.net,0)/valid.length:null,target:records.filter(v=>v.kind==='target').length,stop:records.filter(v=>v.kind==='stop').length,timeout:records.filter(v=>v.kind==='timeout').length,ambiguous:records.filter(v=>v.kind==='ambiguous').length};
    })};
  }
  return groups;
}
function settledStructureStudy(raw,cut){
  const minute=60000;
  const d=structureBars(raw['1d'],1440*minute,cut,30),f=structureBars(raw['4h'],240*minute,cut,40),h=structureBars(raw['1h'],60*minute,cut,40),m=structureBars(raw['15m'],15*minute,cut,40);
  const allFive=structureBars(raw['5m'],5*minute,cut+60*minute,36),five=allFive.filter(b=>b.end<=cut),future=allFive.filter(b=>b.t>=cut);
  if(five.length<24||future.length!==12||future[0].t!==cut)throw Error('历史观察窗口未完整');
  const r=classifyStructure(d,f,h,m,five),entry=m.at(-1).c;
  const outcomes=[10,15,30,45,60].map(minutes=>{const bars=future.slice(0,minutes/5);return {minutes,change:bars.at(-1).c/entry-1,high:Math.max(...bars.map(b=>b.h)),low:Math.min(...bars.map(b=>b.l))}});
  // Retrospective structure-boundary illustration only, with a fully closed outcome window.
  const direction=r.trend==='历史上行结构'?1:r.trend==='历史下行结构'?-1:0;
  const target=direction===1?r.resistance:r.support,stopLevel=direction===1?r.boxLow:r.boxHigh;
  let example=null;
  if(r.matched&&direction&&[entry,target,stopLevel].every(v=>Number.isFinite(v)&&v>0)&&direction*(target-entry)>0&&direction*(entry-stopLevel)>0){
    let hit=null;
    for(const b of future){
      const t=direction===1?b.h>=target:b.l<=target,sl=direction===1?b.l<=stopLevel:b.h>=stopLevel;
      if(t||sl){hit={kind:t&&sl?'ambiguous':t?'target':'stop',from:(b.t-cut)/minute,to:(b.end-cut)/minute};break;}
    }
    example={target,stop:stopLevel,hit:hit||{kind:'timeout',from:60,to:60}};
  }
  const reentered=[1,4].includes(r.stage)&&future.some(b=>direction===1?b.c<=r.boxHigh:direction===-1?b.c>=r.boxLow:false);
  const checks=structureConfirmations(r,h,f,m,five,cut),groups=structureGroups(r,checks),researchReturns=structureHistoricalReturns(example,direction,entry,future);
  const reviewGrade=structureReviewGrade(r,checks,example,entry);
  for(const count of [6,7,8])groups['E'+count]=r.matched&&reviewGrade.available===8&&reviewGrade.passed===count;
  groups.light=reviewGrade.grade==='light';groups.medium=reviewGrade.grade==='medium';groups.wait=reviewGrade.grade==='wait'&&r.matched;
  return {...r,cut,settledThrough:cut+60*minute,entry,outcomes,example,reentered,checks,groups,researchReturns,reviewGrade};
}
function structureSnapshot(){
  const x=structureState,rows=[...x.rows.values()].filter(r=>r.matched&&r.cut===x.cut).sort((a,b)=>a.symbol.localeCompare(b.symbol));
  const stages={};for(const r of x.rows.values())if(r.cut===x.cut)stages[r.stage]=(stages[r.stage]||0)+1;
  return {version:'v10-six-stage-history-v1',historical:true,comparison:{cost:STRUCTURE_COST,current:structureGroupStats([...x.rows.values()]),completedCycles:x.completedStudies.length,combined:structureGroupStats(x.completedStudies.flatMap(c=>c.rows))},serverAt:Date.now(),nextCut:structureCut(Date.now()),startedAt:x.startedAt,lastProgressAt:x.lastProgressAt,requests:x.requests,cacheHits:x.cacheHits,backoffReason:x.backoffReason,cut:x.cut,cycleDone:x.cycleDone,total:x.total,processed:x.processed,valid:x.rows.size,failed:x.errors.size,busy:x.busy,current:x.current,nextAt:x.nextAt,stages,errors:[...x.errors.entries()].slice(-5).map(([symbol,error])=>({symbol,error})),rows};
}
async function structureStep(){
  const x=structureState;if(stop||!STRUCTURE_ONLY||x.busy)return;
  const now=Date.now(),catalog=publicCatalog.get('binance');
  if(now<x.nextAt)return;
  x.backoffReason='';
  if(!x.queue.length){
    const cut=structureCut(now);
    if(x.cut&&cut<=x.cut)return;
    if(!catalog?.rows?.length||catalog.error||now-catalog.at>600000){x.backoffReason='等待有效合约目录';return;}
    x.cut=cut;x.queue=[...new Set(catalog.rows.map(r=>r.symbol))].sort();x.total=x.queue.length;x.processed=0;x.cycleDone=0;x.startedAt=now;x.lastProgressAt=now;x.requests=0;x.cacheHits=0;x.rows.clear();x.errors.clear();
  }
  const symbol=x.queue.shift();x.busy=true;x.current=symbol;
  try{
    const raw={};
    for(const [period,limit] of [['1d',70],['4h',80],['1h',80],['15m',100],['5m',100]]){
      if(stop)return;
      raw[period]=await structureReadCandles(symbol,period,limit,x.cut);
    }
    const result=settledStructureStudy(raw,x.cut);x.rows.set(symbol,{symbol,...result,computedAt:Date.now()});
    x.nextAt=Date.now();
  }catch(e){const message=String(e.message||e).slice(0,140);x.errors.set(symbol,message);const wait=/HTTP 418/.test(message)?900000:/HTTP 429/.test(message)?300000:5000;x.nextAt=Date.now()+wait;x.backoffReason=message;}
  finally{x.processed++;x.lastProgressAt=Date.now();x.busy=false;x.current=null;if(!x.queue.length){x.cycleDone=Date.now();const last=x.completedStudies.at(-1);if(!last||x.cut-last.cut>=3600000){x.completedStudies.push({cut:x.cut,rows:[...x.rows.values()].filter(r=>r.matched).map(r=>({groups:r.groups,researchReturns:r.researchReturns}))});if(x.completedStudies.length>24)x.completedStudies.shift();}}}
}
function startStructureStudy(){if(structureTimer)return;structureTimer=setInterval(()=>void structureStep(),250);structureTimer.unref?.();}
function structureCatalogSnapshot(){
  const rows=(publicCatalog.get('binance')?.rows||[]).map(r=>({...r,price:null,priceAt:0,change24h:null,stale:true,standby:true,reason:'旧实时分析暂停 · 合约目录'}));
  return {version:'v10-structure-priority',serverTime:Date.now(),intervalMinutes:60,symbols:rows,counts:{eligible:rows.length,loaded:0,ready:0,up:0,down:0,multiple:0},alerts:[],verification:{samples:0,pending:0},catalog:{count:rows.length,venues:[]},priorityMode:false,compact:false,structureOnly:true};
}
const server=http.createServer((req,res)=>{
  let url;try{url=new URL(req.url,'http://localhost')}catch{return reply(res,400,{error:'无效请求'})}
  if(!accessGate(req,res,url))return;
  if(shareRoute(req,res,url))return;
  if(accountRoute(req,res,url))return;
  if(chatRoute(req,res,url))return;
  if(moderationRoute(req,res,url))return;
  if(simRoute(req,res,url))return;
  if(req.method!=='GET')return reply(res,405,{error:'只允许GET；无交易/下单API'});
  if(url.pathname==='/api/ui-error'){log('PRO_FRONTEND_ERROR '+(url.searchParams.get('message')||'unknown').slice(0,200));return reply(res,200,{ok:true})}
  if(url.pathname==='/hft60'||url.pathname==='/api/hft60/research'){
    if(!isAdmin(currentUser(req)))return reply(res,403,{error:'仅管理员可查看模拟研究'});
    return url.pathname==='/hft60'?reply(res,200,hft60Page,MIME['.html']):reply(res,200,hft60.snapshot());
  }
  if(url.pathname==='/api/pro2/structure-study'){
    if(!currentUser(req))return reply(res,401,{error:'请先登录'});
    return reply(res,200,structureSnapshot());
  }
  if(STRUCTURE_ONLY){
    if(url.pathname==='/api/pro2/snapshot')return reply(res,200,structureCatalogSnapshot());
    if(url.pathname==='/api/pro2/quotes')return reply(res,200,{serverAt:Date.now(),rows:[],paused:true});
    if(url.pathname==='/api/pro2/health')return reply(res,200,{ok:true,mode:'structure-history',legacyPaused:true});
    if(['/api/pro2/mtf-cache','/api/pro2/mtf-confirmation','/api/pro2/extreme-signals','/api/pro2/detail','/api/pro2/classic-live','/api/pro2/quote','/api/pro2/swing'].includes(url.pathname))return reply(res,503,{paused:true,error:'旧实时分析已暂停'});
  }
  // Cache-only historical data read: never starts an upstream request.
  if(url.pathname==='/api/pro2/mtf-cache'){
    if(!currentUser(req))return reply(res,401,{error:'请先登录'});
    const requested=[...new Set((url.searchParams.get('symbols')||'').split(',').filter(s=>/^[\p{L}0-9]{3,30}$/u.test(s)))].slice(0,24);
    const now=Date.now(),rows=[];
    for(const symbol of requested){
      const item=mtfCache.get(symbol+':15m');
      if(!item)continue;
      const age=now-item.at,x=item.value;
      if(age<0||!Number.isFinite(x.asOf)||!Number.isFinite(x.closedAt)||x.closedAt>x.asOf)continue;
      if(x.asOf-x.closedAt+age+30000>=900000)continue;
      rows.push(mtfDataOnly(x,age));
    }
    // Completed collection records are independent of current candidate membership.
    // Only retrospective simulation examples, never a current price plan.
    const completed=[...mtfCache.entries()].filter(([key,item])=>key===item.value.symbol+':15m'&&Number.isFinite(item.at)&&item.at<=now&&Number.isFinite(item.value.closedAt)&&item.value.closedAt<=item.at).sort((a,b)=>b[1].at-a[1].at).slice(0,12).map(([,item])=>({symbol:item.value.symbol,closedAt:item.value.closedAt,computedAt:item.at,settledExample:item.value.settledExample||null}));
    return reply(res,200,{rows,completed,busy:mtfBusy,retryMs:Math.max(0,mtfNext-now)});
  }
  if(url.pathname==='/api/pro2/mtf-confirmation'){
    if(!currentUser(req))return reply(res,401,{error:'请先登录'});
    const symbol=(url.searchParams.get('symbol')||'').toUpperCase(),period=url.searchParams.get('period')||'15m';
    if(!/^[\p{L}0-9]{3,30}$/u.test(symbol)||!['5m','15m'].includes(period))return reply(res,400,{error:'合约或周期不支持'});
    const snap=extremeScanner.snapshot();
    if(!snap.venues?.some(v=>v.id==='binance'&&v.symbols?.some(x=>x.symbol===symbol)))return reply(res,404,{error:'不在已确认币安加密合约目录'});
    const auto=url.searchParams.get('auto')==='1',key=symbol+':'+period+(auto?'':':manual'),old=mtfCache.get(key),step=period==='5m'?300000:900000;
    const age=old?Date.now()-old.at:Infinity;
    if(old&&age>=0&&Number.isFinite(old.value.asOf)&&Number.isFinite(old.value.closedAt)&&old.value.asOf-old.value.closedAt+age+30000<step){
      return reply(res,200,auto?mtfDataOnly(old.value,age):old.value);
    }
    if(mtfBusy||Date.now()<mtfNext){
      const retryMs=mtfBusy?5000:Math.max(1000,mtfNext-Date.now());
      return reply(res,auto?202:429,{state:'queued',retryMs,error:'研究接口排队中'});
    }
    mtfBusy=true;mtfNext=Date.now()+15000;const started=Date.now();let stage='time';
    (async()=>{try{
      const t=await json(BINANCE+'/fapi/v1/time',6000),now=Number(t.serverTime),localAt=Date.now();
      if(!Number.isFinite(now)||Math.abs(Date.now()-now)>5000)throw Error('交易所时间未校验');
      const load=p=>json(BINANCE+'/fapi/v1/klines?symbol='+encodeURIComponent(symbol)+'&interval='+p+'&limit='+ (p==='5m'?320:150),8000);
      // Serial requests limit additional network load on the existing service.
      stage=period;const main=await load(period);stage='1h';const hour=await load('1h');stage='4h';const four=await load('4h');
      stage='funding';let funding=null;if(!auto){try{funding=await json(BINANCE+'/fapi/v1/premiumIndex?symbol='+encodeURIComponent(symbol),4000)}catch{}}
      stage='validate';const model=require('./mtf-confirmation'),input={symbol,period,main,hour,four,now:now+Math.max(0,Date.now()-localAt),funding};
      const value=model.evaluate(input);
      if(auto){try{value.settledExample=settledMtfExample(model,input)}catch{value.settledExample=null;}}
      if(Date.now()-now>45000)throw Error('采集耗时过长，结果不展示');
      mtfCache.set(key,{at:Date.now(),value});if(mtfCache.size>32)mtfCache.delete(mtfCache.keys().next().value);
      log('MTF_REVIEW '+JSON.stringify({symbol,period,status:'ok',elapsed:Date.now()-started,closedAt:value.closedAt}));return reply(res,200,auto?mtfDataOnly(value,0):value);
    }catch(e){const message=String(e.message||e).slice(0,160);log('MTF_REVIEW '+JSON.stringify({symbol,period,status:'error',stage,elapsed:Date.now()-started,error:message}));if(/HTTP (429|418)/.test(message))mtfNext=Date.now()+300000;return reply(res,503,{error:message,retryMs:Math.max(30000,mtfNext-Date.now())})}finally{mtfBusy=false;mtfNext=Math.max(mtfNext,Date.now()+15000);}})();
    return;
  }
  if(url.pathname==='/api/pro2/signal-lab'){
    if(!isAdmin(currentUser(req)))return reply(res,403,{error:'实时模拟未开放'});
    return reply(res,200,alignedStudy.snapshot());
  }
  if(url.pathname==='/api/pro2/extreme-signals'){
    const stream=require('./extreme-page-stream');
    if(String(req.headers.accept||'').includes('text/event-stream'))return stream.serve(req,res,()=>extremeScanner.snapshot(),()=>!!currentUser(req));
    const started=Date.now(),snap=extremeScanner.snapshot();
    if(url.searchParams.get('view')!=='page')return reply(res,200,snap);
    const page=stream.pageSnapshot(snap,url.searchParams),body=JSON.stringify(page),built=Date.now();
    if(built-lastPageHealthLog>=30000){lastPageHealthLog=built;let done=false;const report=state=>{if(done)return;done=true;log('FLOWALL PAGE_HEALTH '+JSON.stringify({state,buildMs:built-started,writeMs:Date.now()-built,snapshotAgeMs:Math.max(0,built-snap.serverAt),bytes:Buffer.byteLength(body),total:snap.total,scanned:snap.scanned,connected:snap.connectedCount,edges:page.edgeInfo.count,displayed:page.edgeInfo.displayed,timeReady:snap.timeSync?.ready,invalidReasons:snap.edgeAudit?.invalidReasons,restError:snap.fallback?.error||'',loopMs:snap.transport?.diagnostics?.loopDelayMs,p95:snap.transport?.eventLag?.p95}));};res.once('finish',()=>report('finished'));res.once('close',()=>report('closed'));}
    return reply(res,200,body);
  }
  if(url.pathname==='/api/pro2/snapshot')return reply(res,200,fullMarketSnapshot(pro2.snapshot(pro2Trades),Date.now(),url.searchParams.get('priority')==='1'));
  if(url.pathname==='/api/pro2/quotes')return reply(res,200,{serverAt:Date.now(),rows:publicQuoteRows()});
  if(url.pathname==='/api/pro2/flow-health')return reply(res,200,pro2Trades.health());
  if(url.pathname==='/api/pro2/detail'){
    const symbol=(url.searchParams.get('symbol')||'').toUpperCase();
    // Public, read-only detail requests activate a bounded temporary trade stream.
    pro2Trades.watch(symbol);
    const value=pro2.detail(symbol,pro2Trades);return reply(res,value?200:404,value?{...value,quant:quantFor(symbol)}:{error:'合约不可用'});
  }
  if(url.pathname==='/api/pro2/classic-live'){
    const symbol=(url.searchParams.get('symbol')||'').toUpperCase();
    const value=classicLiveView(symbol);
    return reply(res,value?200:404,value||{error:'合约不可用'});
  }
  if(url.pathname==='/api/pro2/quote'){
    const symbol=(url.searchParams.get('symbol')||'').toUpperCase(),m=MARKETS.get(symbol);
    if(!m)return reply(res,404,{error:'合约不可用'});
    return reply(res,200,publicQuoteView(symbol,m,pro2Trades.getLatestPrint(symbol)));
  }
  if(url.pathname==='/api/pro2/swing'){
    const symbol=(url.searchParams.get('symbol')||'').toUpperCase();
    const m=MARKETS.get(symbol);if(!m)return reply(res,404,{error:'合约不可用'});
    if(!pro2Trades.watch(symbol))return reply(res,200,{version:'ssr-research-v1',symbol,ready:false,reason:'该合约暂无支持的公开主动成交流',periods:[]});
    return reply(res,200,{...pro2Trades.getSwing(symbol),symbol,exchangeLabel:m.exchangeLabel,shortStudy:swingStudySummary(symbol,shortStudy),trendReview:trendReviewView(symbol),follow:swingFollow.snapshot(symbol),horizonAudit:symbol==='BTCUSDT'?horizonAudit.snapshot():null,closedLab:null});
  }
  if(url.pathname==='/api/pro2/health')return reply(res,200,pro2.state());
  if(url.pathname==='/api/paper'){
    if(!isAdmin(currentUser(req)))return reply(res,403,{error:'实时模拟未开放'});
    return reply(res,200,paper.snapshot(Date.now()));
  }
  if(url.pathname==='/api/snapshot')return reply(res,200,currentSnapshot());
  if(url.pathname==='/api/detail'){
    const symbol=(url.searchParams.get('symbol')||'').toUpperCase();
    const value=marketDetail(symbol);return reply(res,value?200:404,value||{error:'币种不可用'});
  }
  if(url.pathname==='/api/health')return reply(res,200,{status:state.binance.ws?'online':'waiting',ruleVersion:RULE_VERSION,
    binance:state.binance,okx:state.okx,markets:MARKETS.size,historyDone:[...MARKETS.values()].filter(m=>m.bars15?.length>=10).length});
  const clean=url.pathname==='/'?'/index.html':url.pathname;
  let filepath; try { const decoded=decodeURIComponent(clean); if(decoded.includes(String.fromCharCode(0))) return reply(res,400,{error:'Bad Request'}); filepath=path.resolve(PUBLIC,'.'+decoded); } catch { return reply(res,400,{error:'Bad Request'}); }
  if(!filepath.startsWith(PUBLIC+path.sep))return reply(res,403,{error:'禁止访问'});
  fs.readFile(filepath,(e,data)=>{
    if(e)return reply(res,404,{error:'Not Found'});
    if(filepath===path.join(PUBLIC,'index.html')){
      const user=currentUser(req);if(!user)return loginPage(res);
      return reply(res,200,data.toString('utf8').replace('data-pro-account=""','data-pro-account="'+user.username+'"').replace('data-pro-admin="0"','data-pro-admin="'+(isAdmin(user)?'1':'0')+'"').replace('<form class="me-logout"',isAdmin(user)?'<div style="padding:12px 16px;background:white;border-top:1px solid #eee"><a href="/device-lock" style="display:block;color:#168568;font-weight:600;text-decoration:none">管理员快捷解锁设置 / 锁定设备 ›</a></div><form class="me-logout"':'<form class="me-logout"'),MIME['.html']);
    }
    reply(res,200,data,MIME[path.extname(filepath)]||'application/octet-stream');
  });
});
restoreRememberedSessions();
server.listen(PORT,'127.0.0.1',()=>{
  if(STRUCTURE_ONLY){void refreshPublicCatalog();catalogTimer=setInterval(refreshPublicCatalog,300000);catalogTimer.unref?.();startStructureStudy();log('V10 historical structure study active; legacy analysis paused');return;}
  extremeScanner.start();
  pro2.start();pro2Trades.start();connectBinanceWS();quantTimer=setInterval(()=>void sampleQuantHistory(),60000);quantTimer.unref?.();quantRatioTimer=setInterval(()=>void sampleQuantRatios(),3000);quantRatioTimer.unref?.();quantExtraTimer=setInterval(()=>void sampleQuantExtra(),3000);quantExtraTimer.unref?.();void sampleQuantHistory();void refreshPublicCatalog();catalogTimer=setInterval(refreshPublicCatalog,300000);catalogTimer.unref?.();alignedStudy.flush();shortStudy.flush();swingFollow.flush();horizonAudit.flush();trendReviewTimer=setInterval(sampleTrendReview,15000);trendReviewTimer.unref?.();void sampleTrendReview();shortBookTimer=setInterval(sampleStudyBook,5000);shortBookTimer.unref?.();signalLabTimer=setInterval(scanSignalLab,1000);signalLabTimer.unref?.();
  log(`合约实时数据Pro v9 本地运行: http://localhost:${PORT}`);
  if(ENABLE_LEGACY)stopPatternFeed=startPatternFeed({markets:MARKETS,json,binance:BINANCE,okx:OKX,
    okxWs:OKX_WS,stopped:()=>stop,log});
  initBinance(); // No OKX or COIN-M directory, sockets or polling.
  if(ENABLE_LEGACY)setInterval(runAnalysis,3000);
  setInterval(refreshBinanceBooks,20000).unref();
  void refreshBinanceBooks();

});
function shutdown(){stop=true;clearInterval(structureTimer);extremeScanner.stop();try{hft60.stop()}catch(e){log('HFT60_STOP_ERROR')}clearInterval(binanceTimer);clearInterval(okxTimer);
  clearTimeout(saveTimer);persistSignals();reviewHistory.save();paper.save();
  clearInterval(quantTimer);clearInterval(quantRatioTimer);clearInterval(quantExtraTimer);for(const ws of quantSockets.values())try{ws.close()}catch{};clearInterval(signalLabTimer);clearInterval(catalogTimer);clearInterval(trendReviewTimer);clearInterval(shortBookTimer);savePresence(true);shortStudy.flush();alignedStudy.flush();swingFollow.flush();horizonAudit.flush();stopPatternFeed?.();pro2.stop();pro2Trades.stop();
  for(const ctx of quoteStreams.values())try{ctx.ws.close()}catch{}
  server.close(()=>process.exit(0));setTimeout(()=>process.exit(0),2000).unref();
}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);


// Feed watchdog and public REST recovery.
let proQuotesBusy=false,proKlinesBusy=false,proLogAt=0;
async function recoverQuotes(){
  if(stop||STRUCTURE_ONLY||proQuotesBusy||MARKETS.size===0)return;
  proQuotesBusy=true;
  try{
    const data=(await Promise.allSettled(LIVE_SYMBOLS.filter(symbol=>MARKETS.has(symbol)).map(symbol=>json(BINANCE+'/fapi/v1/ticker/24hr?symbol='+encodeURIComponent(symbol),12000)))).filter(x=>x.status==='fulfilled').map(x=>x.value);
    if(!data.length)throw Error('No selected ticker response');
    const now=Date.now();let n=0;
    if(!Array.isArray(data))throw Error('Invalid ticker list');
    for(const t of data){
      const m=MARKETS.get(t.symbol);if(!m)continue;
      const timestamp=safeNumber(t.closeTime,0),price=safeNumber(t.lastPrice,0);
      // A valid and recent exchange event time is required; no manufactured freshness.
      if(!timestamp||Math.abs(now-timestamp)>45000||price<=0||timestamp<=(m.priceAt||0))continue;
      m.price=price;m.priceAt=timestamp;
      const q=safeNumber(t.quoteVolume);
      if(q>0)m.quoteVolume24h=q;
      const change=safeNumber(t.priceChangePercent,NaN);
      if(Number.isFinite(change))m.change24h=change;
      n++;
    }
    state.binance.rest=true;
    if(!state.binance.ws)state.binance.error='WebSocket暂停，公开REST报价补充中';
    if(now-proLogAt>60000){proLogAt=now;log('PRO_QUOTES_RECOVERY '+JSON.stringify({updated:n,ws:state.binance.ws,wsAge:now-state.binance.at}))}
  }catch(e){if(Date.now()-proLogAt>60000){proLogAt=Date.now();log('PRO_QUOTES_RECOVERY_ERROR '+String(e.message||e))}}
  finally{proQuotesBusy=false}
}
const proWatch=setInterval(()=>{
  if(stop||STRUCTURE_ONLY)return;
  const now=Date.now();
  for(const exchange of ['binance']){
    const ctx=quoteStreams.get(exchange);
    if(!ctx){connectMarketQuotes(exchange);continue}
    if(now-ctx.lastPacketAt>26000){
      log('PUBLIC_TICKER_STALL '+exchange);
      try{ctx.ws.close(4000,'stalled feed')}catch{}
    }
  }
},12000);
proWatch.unref();
const proQuotes=setInterval(()=>{void recoverQuotes()},10000);proQuotes.unref();
/* 2小时版不再启动分钟K线自动恢复。 */
setTimeout(()=>{void recoverQuotes()},4500).unref();


