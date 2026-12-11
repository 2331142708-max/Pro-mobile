'use strict';
// Research-only paper signal. Heuristic score, not a probability.
const MODEL = 'V9-FLOW-U-16';
const TRADE_GROUP_SIZE=16;
const DEDICATED_TRADES=new Set(['BTCUSDT','BTCUSDC','ETHUSDT','ETHUSDC','SOLUSDT','BNBUSDT','ZECUSDT','EVAUSDT']);
function tradeBatches(members){const dedicated=[],ordinary=[];for(const s of members){(DEDICATED_TRADES.has(s.raw.toUpperCase())?dedicated:ordinary).push(s);}const out=dedicated.map(s=>[s]);for(let i=0;i<ordinary.length;i+=TRADE_GROUP_SIZE)out.push(ordinary.slice(i,i+TRADE_GROUP_SIZE));return out;}
// A lagged packet is not proof of a broken TCP stream. Reconnect only on actual socket failure, prolonged stream silence, or scheduled renewal.
function feedLagReport(states,local,limit){
  const samples=[...states].filter(s=>s.lagSeenLocal!==null&&local-s.lagSeenLocal<=5000&&Number.isFinite(s.observedLag));
  const percentile=(values)=>{const a=values.filter(Number.isFinite).sort((x,y)=>x-y);return a.length?Math.round(a[Math.ceil(a.length*.95)-1]):null;};
  return {sampled:samples.length,delayed:samples.filter(s=>Math.abs(s.observedLag)>limit).length,receiveP95Ms:percentile(samples.map(s=>s.observedLag)),publishP95Ms:percentile(samples.map(s=>s.tradePublishLag)),worst:samples.slice().sort((a,b)=>b.observedLag-a.observedLag).slice(0,5).map(s=>({symbol:s.symbol,receiveMs:Math.round(s.observedLag),publishMs:Number.isFinite(s.tradePublishLag)?Math.round(s.tradePublishLag):null}))};
}
// Independently track each symbol's persistent event delay.
function noteFeedLag(g,symbol,local,lag,limit){
    if(!g.lagBySymbol)g.lagBySymbol=new Map();
    if(lag<=limit){g.lagBySymbol.delete(symbol);return false;}
    let v=g.lagBySymbol.get(symbol);
    if(!v||local-v.last>5000)v={first:local,last:local,n:0};
    v.last=local;v.n++;g.lagBySymbol.set(symbol,v);
    return v.n>=4&&local-v.first>=3000;
}
const REVIEW_PAUSE=3000, REVIEW_LIMIT=10000, QUIET_LIMIT=4000;
const BOOK_LIMIT = 24;
// Only exchange-classified digital assets. Unknown types are not silently treated as crypto.
function isCryptoContract(x) {
    if(!x || String(x.underlyingType||'').trim().toUpperCase()!=='COIN') return false;
    const tags=Array.isArray(x.underlyingSubType)?x.underlyingSubType:[x.underlyingSubType];
    return !tags.some(t=>typeof t==='string' && /(?:^|[^A-Z])(?:TRAD[ _-]?FI|EQUIT(?:Y|IES)|STOCKS?|ETF|COMMODIT(?:Y|IES)|FOREX|FX|PRE[ _-]?IPO|SECURIT(?:Y|IES)|INDEX)(?:$|[^A-Z])/i.test(t));
}
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const sum = (s, from, to) => { var _a, _b; let buy = 0, sell = 0, n = 0, first = null, last = null, hi = 0, lo = Infinity, largeBuy = 0, largeSell = 0; for (let k = from; k < to; k += 1000) {
    const b = s.bins.get(k);
    if (!b)
        continue;
    buy += b[0];
    sell += b[1];
    n += b[2];
    first !== null && first !== void 0 ? first : (first = b[3]);
    last = b[4];
    hi = Math.max(hi, (_a = b[5]) !== null && _a !== void 0 ? _a : b[4]);
    lo = Math.min(lo, (_b = b[6]) !== null && _b !== void 0 ? _b : b[4]);
    largeBuy += b[7] || 0;
    largeSell += b[8] || 0;
} const total = buy + sell; return { buy, sell, n, first, last, hi, lo, total, imb: total ? (buy - sell) / total : 0, ret: first && last ? (last / first - 1) : 0, largeBuy, largeSell }; };
function displayWindows(s,flowEnd,now){
  const first=Math.max(s.first,s.connectedAt===null?s.first:s.connectedAt);
  const start=Math.floor(first/1000)*1000;
  const windows=[];let buy=0,sell=0,count=0,previous=0;
  for(const seconds of [5,10,30,180,300,600]){
    for(let offset=previous+1;offset<=seconds;offset++){
      const k=flowEnd-offset*1000;if(k<start)break;
      const b=s.bins.get(k);if(b){buy+=b[0];sell+=b[1];count+=b[2];}
    }
    const coverage=Math.max(0,Math.min(seconds,Math.floor((flowEnd-first)/1000)));
    windows.push({seconds,state:coverage>=seconds?'ready':'partial',coverageSeconds:coverage,buy,sell,count,buyShare:buy+sell?buy/(buy+sell):null,at:Math.min(flowEnd,now)});
    previous=seconds;
  }
  return windows;
}
// Experimental grading; legacy directional trigger and scenario stay unchanged.
function edgeQuality(s,end,a,b,c,flow,d,bookImb,spread){
    const prior=sum(s,end-30000,end-10000),older=sum(s,end-60000,end-30000);
    const ready=s.first<=end-60000&&older.n>=5&&older.total>0;
    const accel=prior.total?d*(a.imb-prior.imb):null,rel=ready?b.total/older.total:null;
    const reversal=d*a.ret<-.00015,absorption=d*a.imb>=.30&&d*a.ret<=.00003;
    const stretched=Math.abs(b.ret)>Math.max(.006,ready?Math.abs(older.ret)*3:.006);
    const reasons=[];
    if(accel!==null&&accel<-.18)reasons.push('资金减速');
    if(reversal)reasons.push('短窗反向');
    if(absorption)reasons.push('资金价格背离');
    if(stretched)reasons.push('急涨跌后谨慎');
    if(b.n<20||rel!==null&&rel<.65)reasons.push('样本或相对量偏低');
    if(bookImb===null)reasons.push('盘口未复核');
    else if(d*bookImb<-.18)reasons.push('盘口反向');
    if(spread!==null&&spread>.001)reasons.push('价差偏大');
    if(!ready)reasons.push('60秒基线不足');
    let score=35*clamp((d*flow-.12)/.58)+20*(accel===null?.5:clamp((accel+.35)/.7))
      +15*(reversal||absorption?0:stretched?.35:clamp(d*a.ret/.0005))
      +15*(.5*clamp(b.n/35)+.5*(rel===null?.5:clamp(rel/1.5)))
      +15*(bookImb===null?.5:clamp((d*bookImb+.35)/.7));
    if(reversal||absorption)score=Math.min(score,54);
    if(stretched||bookImb!==null&&d*bookImb<-.18||spread!==null&&spread>.001)score=Math.min(score,69);
    if(bookImb===null||!ready)score=Math.min(score,84);
    score=Math.round(score);
    return {score,grade:score>=85?'极强':score>=70?'较强':score>=55?'一般':'衰竭风险',reasons,accel,relativeVolume:rel,bookChecked:bookImb!==null};
}
// Frozen samples; compare legacy strong and new >=70 on identical observation rules.
function newEdgeAudit(clock=Date.now){
    const make=()=>({started:0,settled:0,invalid:0,correct:0,flat:0,costPositive:0,scenarioCount:0,target:0,stop:0,ambiguous:0,timeout:0});
    const groups={all:make(),oldStrong:make(),newHigh:make(),activePrice:make()},startedAt=clock(),invalidReasons=Object.create(null);
    function finish(p,result,reason='未知原因'){
        if(!result)invalidReasons[reason]=(invalidReasons[reason]||0)+1;
        for(const key of p.groups){const g=groups[key];if(!result){g.invalid++;continue;}g.settled++;g.correct+=Number(result.ret>0);g.flat+=Number(result.ret===0);g.costPositive+=Number(result.ret>p.cost);if(result.hit){g.scenarioCount++;g[result.hit]++;}}
    }
    function observe(s,edge,now,end,continuous,fresh){
        let p=s.edgeAuditPending;
        if(p){
            if(!continuous||s.gaps!==p.gaps||s.first!==p.first||now<p.at||now>p.until+3000){const reason=s.gaps!==p.gaps||s.first!==p.first?'成交断档':s.repair?'成交补查':!s.tradeOnline?'成交流断开':s.resumePending?'等待连续成交':!continuous?'校时或传输延迟':now<p.at?'时间倒退':'观察结算超时';finish(p,null,reason);s.edgeAuditPending=null;}
            else if(end>=p.until){
                const w=sum(s,p.start,p.until),tail=sum(s,p.until-2000,p.until);
                if(!w.n||!tail.n||!w.last||!fresh)finish(p,null,!w.n||!w.last?'窗口无有效成交':!tail.n?'结束前2秒无成交':'结束行情过期');
                else{
                    let hit=p.scenario?'timeout':null;
                    if(p.scenario){for(let t=p.start;t<p.until;t+=1000){const x=s.bins.get(t);if(!x)continue;const hi=x[5]??x[4],lo=x[6]??x[4];const tp=p.d===1?hi>=p.scenario.target:lo<=p.scenario.target,sl=p.d===1?lo<=p.scenario.stop:hi>=p.scenario.stop;if(tp||sl){hit=tp&&sl?'ambiguous':tp?'target':'stop';break;}}}
                    finish(p,{ret:p.d*(w.last/p.price-1),hit});
                }
                s.edgeAuditPending=null;
            }
        }
        if(!s.edgeAuditPending&&continuous&&fresh&&edge&&edge.direction!=='neutral'&&edge.quality&&now>=(s.edgeAuditNext||0)){
            const start=Math.ceil(now/1000)*1000,keys=['all'];if(edge.strength==='较强')keys.push('oldStrong');if(edge.quality.score>=70)keys.push('newHigh');if(edge.activity?.pass)keys.push('activePrice');
            s.edgeAuditPending={at:now,start,until:start+60000,first:s.first,gaps:s.gaps,price:edge.price,d:edge.direction==='up'?1:-1,groups:keys,scenario:edge.scenario,cost:.0014+(edge.spread??0)};
            s.edgeAuditNext=start+60000;for(const k of keys)groups[k].started++;
        }
    }
    function abandon(s){if(s.edgeAuditPending){finish(s.edgeAuditPending,null,'样本重置或合约移除');s.edgeAuditPending=null;}}
    return {observe,abandon,snapshot:()=>({model:'EDGE-Q1',startedAt,invalidReasons:{...invalidReasons},groups:Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,{...v}]))})};
}
// Price activity gate for observational display only. No future price or fill guarantee.
function edgeActivity(s,end,a,b,px){
    const range30=(b.hi-b.lo)/px,range10=(a.hi-a.lo)/px;
    let tradeSeconds=0,changeSeconds=0,prev=null;
    for(let t=end-10000;t<end;t+=1000){const v=s.bins.get(t);if(!v||!v[2])continue;tradeSeconds++;const first=v[3],last=v[4],hi=v[5]??last,lo=v[6]??last;if(hi>lo||(prev!==null&&first!==prev))changeSeconds++;prev=last;}
    const pass=Number.isFinite(range30)&&Number.isFinite(range10)&&range30>=.002&&range10>=.0008&&tradeSeconds>=6&&changeSeconds>=3;
    return {pass,range30,range10,tradeSeconds,changeSeconds};
}
// Separate observational module: no influence on paper confirmation or ledger.
function marketEdge(s,now,end,fresh,qfresh){
    if(!fresh||!Number.isFinite(s.price)||s.price<=0||s.first===null||s.first>end-30000)return null;
    const a=sum(s,end-10000,end),b=sum(s,end-30000,end),c=sum(s,end-60000,end);
    if(a.n<3||b.n<10||!a.total||!b.total||!b.first||!b.last)return null;
    const px=s.price,flow=.65*b.imb+.35*a.imb,move=b.ret;
    const direction=Math.abs(flow)>=.12&&Math.sign(flow)===Math.sign(move)?(flow>0?'up':'down'):'neutral';
    const q=qfresh?s.book:null;
    const spread=q&&q.bid>0&&q.ask>=q.bid?(q.ask-q.bid)/((q.ask+q.bid)/2):null;
    const bookImb=q&&q.bq+q.aq>0?(q.bq-q.aq)/(q.bq+q.aq):null;
    const strong=direction!=='neutral'&&Math.abs(flow)>=.3&&Math.sign(a.imb)===Math.sign(b.imb)&&c.n>=20&&Math.sign(c.imb)===Math.sign(flow);
    const edge={direction,strength:strong?'较强':direction==='neutral'?'不明确':'一般',at:s.last,price:px,buy10:(a.imb+1)/2,buy30:(b.imb+1)/2,ret30:move,net30:b.buy-b.sell,count30:b.n,bookImb,weight:Math.abs(flow),activity:edgeActivity(s,end,a,b,px),scenario:null};
    // Illustrative paper scenario based on observed range, not a prediction or fill estimate.
    if(direction!=='neutral'&&s.first<=end-60000&&c.n>=20&&Number.isFinite(c.lo)&&Number.isFinite(c.hi)&&c.lo>0&&c.hi>=c.lo){
        const d=direction==='up'?1:-1;
        const risk=Math.max(.0015,(c.hi-c.lo)/px*.5,(spread||0)*3);
        const cost=.0014+(spread||0);
        if(risk<=.012&&(spread===null||spread<=.001)&&!(bookImb!==null&&d*bookImb<-.18)){
            const stop=px*(1-d*risk),target=px*(1+d*(1.5*risk+2.5*cost));
            if(stop>0&&target>0)edge.scenario={stop,target,riskPct:risk*100,hold:60,bookChecked:spread!==null};
        }
    }
    if(direction!=='neutral'){edge.quality=edgeQuality(s,end,a,b,c,flow,direction==='up'?1:-1,bookImb,spread);edge.spread=spread;}
    return edge;
}

 // HF1 is a research-only shadow cohort, isolated from legacy paper confirmations.
const HF1=Object.freeze({mode:'shadow',minScore:70,minFlow:.20,minRelative:.80,maxSpread:.0005,minBook:0,slip:.0005,maxSlip:.0012,fee:.0014,delay:1000,hardAccel:false});
function hf1Evaluate(s,e,end,config=HF1){
    if(!e||!e.activity||!['up','down'].includes(e.direction))return null;
    const a=sum(s,end-10000,end),b=sum(s,end-30000,end),c=sum(s,end-60000,end),prior=sum(s,end-30000,end-10000),older=sum(s,end-60000,end-30000),d=e.direction==='up'?1:-1;
    const base=s.first<=end-60000&&older.n>=5&&older.total>0;
    const rel=base?b.total/older.total:null,flow=.35*a.imb+.65*b.imb,accel=prior.total?d*(a.imb-prior.imb):null;
    const consistent=[a.imb,b.imb,c.imb].every(v=>d*v>0);
    const div=d*a.imb>=.30&&d*a.ret<=.00003,rev=d*a.ret<-.00015,surge=Math.abs(b.ret)>Math.max(.006,base?3*Math.abs(older.ret):.006);
    const valid=Number.isFinite(e.spread)&&e.spread>=0&&Number.isFinite(e.bookImb),cost=valid?config.fee+e.spread+config.slip:null;
    const risk=base&&valid&&c.n>=20?Math.max(.0015,(c.hi-c.lo)/e.price*.5,e.spread*3):null;
    const gross=risk!==null?1.5*risk+2.5*cost:null,net=gross===null?null:gross-cost,rr=net===null?null:net/(risk+cost);
    const reasons=[];
    if(!e.activity.pass)reasons.push('价格活跃度不足');
    if(!consistent)reasons.push('10/30/60秒资金不同向');
    if(Math.abs(flow)<config.minFlow)reasons.push('资金失衡不足20%');
    if(b.n<20)reasons.push('30秒成交不足20笔');
    if(!base||c.n<20||rel===null||rel<config.minRelative)reasons.push('相对量或60秒基线不足');
    if(!valid)reasons.push('无有效盘口');
    if(valid&&e.spread>Math.min(config.maxSpread,.001))reasons.push('价差超限');
    if(valid&&d*e.bookImb<Math.max(config.minBook,-.18))reasons.push('盘口反向');
    if(div)reasons.push('资金价格背离');
    if(rev)reasons.push('短窗反向');
    if(surge)reasons.push('急涨急跌');
    if(accel!==null&&accel<-.18&&(config.hardAccel||rel===null||rel<config.minRelative))reasons.push('资金减速且低量');
    if(config.slip>config.maxSlip)reasons.push('预估滑点超限');
    if(risk===null||risk>.012||net===null||net+1e-12<2.5*cost||rr+1e-12<1.5)reasons.push('成本后空间或盈亏比不足');
    let score=30*clamp((Math.abs(flow)-.12)/.58)+15*(accel===null?.5:clamp((accel+.35)/.7))+15*clamp(d*a.ret/.0005)+15*(.5*clamp(b.n/35)+.5*(rel===null?0:clamp(rel/1.5)))+15*(valid?clamp((d*e.bookImb+.35)/.7):0)+10*(rr===null?0:clamp(rr/2));
    if(accel!==null&&accel<-.18)score-=12;
    if(config.slip>.0008)score-=10;
    score=Math.round(clamp(score,0,100));
    if(score<config.minScore)reasons.push('评分不足70');
    return {pass:!reasons.length,reasons,symbol:s.symbol,direction:e.direction,score,score_group:score>=85?'85+':score>=70?'70-84':'<70',fund_imb_10s:a.imb,fund_imb_30s:b.imb,fund_imb_60s:c.imb,fund_dir_consistency:consistent,amp_10s:e.activity.range10,amp_30s:e.activity.range30,trades_10s:a.n,trades_30s:b.n,trades_60s:c.n,rel_volume_30s:rel,orderbook_valid:valid,spread:e.spread,ob_imbalance:e.bookImb,accel_drop_pp:accel===null?null:-accel*100,divergence_flag:div,reverse_flag:rev,surge_flag:surge,signal_price:e.price,risk_distance:risk,gross_target_distance:gross,net_target_distance:net,total_cost:cost,net_rr:rr};
}
function newHF1Shadow(clock=Date.now){
    const make=()=>({n:0,wins:0,losses:0,flat:0,net:0,gross:0,cost:0,winSum:0,lossSum:0,peak:0,drawdown:0,streak:0,maxStreak:0,mfe:[0,0,0,0],mae:[0,0,0,0]});
    const groups=Object.create(null),denials=Object.create(null),recent=[],denied=[],startedAt=clock();let seq=0,accepted=0,rejected=0,invalid=0,unfilled=0,filled=0,baselineInvalid=0;const deniedGroups=Object.create(null);
    const push=(a,r,n=48)=>{a.unshift(r);if(a.length>n)a.pop();};
    function stat(key,gross,cost,mfe,mae){
        const g=groups[key]||(groups[key]=make()),net=gross-cost;g.n++;g.gross+=gross;g.cost+=cost;g.net+=net;
        if(net>0){g.wins++;g.winSum+=net;g.streak=0;}else if(net<0){g.losses++;g.lossSum-=net;g.streak++;g.maxStreak=Math.max(g.maxStreak,g.streak);}else{g.flat++;g.streak=0;}
        g.peak=Math.max(g.peak,g.net);g.drawdown=Math.max(g.drawdown,g.peak-g.net);
        const bucket=x=>x<.001?0:x<.003?1:x<.006?2:3;
        if(Number.isFinite(mfe))g.mfe[bucket(mfe)]++;if(Number.isFinite(mae))g.mae[bucket(mae)]++;
    }
    function row(h,now){return {...h,signal_id:'HF1-'+startedAt+'-'+(++seq),timestamp:now,mode:'shadow',sim_entry_price:null,actual_fill_price:null,slippage:null,mfe:null,mae:null,result_60s:null,hit_target:false,hit_stop:false,timeout:false,invalid_reason:null,cooldown_hit:false};}
    function reject(s,h,now,reasons){
        const key=reasons.join(' / ');
        if(s.hfDeniedKey===key&&now<(s.hfDeniedNext||0))return;
        s.hfDeniedKey=key;s.hfDeniedNext=now+60000;rejected++;
        for(const k of reasons)denials[k]=(denials[k]||0)+1;
        for(const k of ['评分 '+h.score_group,'盘口 '+(h.orderbook_valid?'有效':'缺失'),'相对量 '+(h.rel_volume_30s===null?'未知':h.rel_volume_30s<.8?'<80%':h.rel_volume_30s<1?'80-100%':h.rel_volume_30s<1.5?'100-150%':'≥150%'),'急涨跌 '+(h.surge_flag?'是':'否'),'背离 '+(h.divergence_flag?'是':'否')])deniedGroups[k]=(deniedGroups[k]||0)+1;
        push(denied,{...row(h,now),invalid_reason:key,cooldown_hit:reasons.includes('冷却中')});
    }
    function finish(s,p,reason){
        const r=p.r;
        if(reason){r.invalid_reason=reason;if(reason==='限价未成交')unfilled++;else invalid++;push(recent,r);s.hfPending=null;return;}
        const d=p.d,gross=p.exitGross;r.result_60s=p.last===null?null:d*(p.last/p.entry-1);r.mfe=p.mfe;r.mae=p.mae;r.net_result=gross-r.total_cost;
        r.hit_target=p.hit==='target';r.hit_stop=p.hit==='stop';r.timeout=p.hit==='timeout';
        r.ambiguous=p.ambiguous; r.sim_entry_price=p.entry;
        stat('固定60秒（同一模拟成交）',r.result_60s,r.total_cost,null,null);
        for(const k of ['HF1','评分 '+r.score_group,'盘口 有效','相对量 '+(r.rel_volume_30s>=1.5?'≥150%':r.rel_volume_30s>=1?'100-150%':'80-100%'),'急涨跌 否','背离 否'])stat(k,gross,r.total_cost,p.mfe,p.mae);
        if(r.hit_stop){s.hfStops=(s.hfStops||0)+1;if(s.hfStops>=2){s.hfCoolUntil=Math.max(s.hfCoolUntil||0,p.until+300000);s.hfStops=0;}}else s.hfStops=0;
        push(recent,r);s.hfPending=null;
    }
    function abandon(s,reason='样本重置'){if(s.hfPending)finish(s,s.hfPending,reason);if(s.hfBase){baselineInvalid++;s.hfBase=null;}s.hfWasPass=false;s.hfDirection=null;}
    function baseline(s,h,now,end,continuous,fresh){
        let p=s.hfBase;
        if(p){
            if(!continuous||s.gaps!==p.gaps||s.first!==p.first||now>p.until+3000){baselineInvalid++;s.hfBase=null;}
            else if(end>=p.until){
                const w=sum(s,p.start,p.until),tail=sum(s,p.until-2000,p.until);
                if(!w.n||!tail.n||!w.first||!w.last||!fresh||!s.bins.get(p.start)?.[2])baselineInvalid++;
                else{
                    const ret=w.last/w.first-1;stat('随机时点与方向60秒',p.randomDirection*ret,p.cost,null,null);
                    if(p.trend)stat('仅5分钟趋势60秒',p.trend*ret,p.cost,null,null);
                }
                s.hfBase=null;
            }
        }
        if(!h||!h.orderbook_valid||!fresh||!continuous||s.hfBase||now<(s.hfBaseNext||0))return;
        // Random offset and direction are fixed before any future trades. 5m trend is measured only from past bins.
        let seed=(Math.floor(now/60000)>>>0)^2166136261;for(const c of s.symbol)seed=Math.imul(seed^c.charCodeAt(0),16777619)>>>0;
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        const start=Math.ceil(now/1000)*1000+(1+(seed%10))*1000,trendWindow=s.first<=end-300000?sum(s,end-300000,end):null;
        s.hfBase={start,until:start+60000,first:s.first,gaps:s.gaps,randomDirection:((seed>>>12)&1)?1:-1,trend:trendWindow&&trendWindow.n>=20?Math.sign(trendWindow.ret):0,cost:h.total_cost};s.hfBaseNext=start+60000;
    }
    function observe(s,h,now,end,continuous,fresh){
        baseline(s,h,now,end,continuous,fresh);
        let p=s.hfPending;
        if(p){
            if(!continuous||s.gaps!==p.gaps||s.first!==p.first||now<p.r.timestamp||now>p.deadline+3000)finish(s,p,'行情断档或结算超时');
            else if(p.entry===null){
                if(end>=p.confirmAt&&!p.confirmed){
                    if(!fresh||!h?.pass||h.direction!==p.r.direction){finish(s,p,'延迟确认未通过');p=null;}
                    else{p.confirmed=true;p.cursor=Math.ceil(now/1000)*1000;p.fillUntil=p.cursor+10000;p.deadline=p.fillUntil+60000;}
                }
                if(p&&p.confirmed&&s.hfPending===p&&(!fresh||!h?.pass||h.direction!==p.r.direction||now<(s.hfCoolUntil||0))){finish(s,p,'限价等待期间条件失效');p=null;}
                if(p&&p.confirmed&&s.hfPending===p){
                    for(;p.cursor<Math.min(end,p.fillUntil);p.cursor+=1000){const b=s.bins.get(p.cursor);if(!b||!b[2])continue;const hi=b[5]??b[4],lo=b[6]??b[4];
                        // Require trade-through; a touch does not establish queue execution.
                        if(p.d===1?lo<p.limit:hi>p.limit){p.entry=p.limit;p.r.sim_entry_price=p.entry;p.r.sim_slippage=p.d*(p.entry/p.r.signal_price-1);p.start=p.cursor+1000;p.until=p.start+60000;p.cursor=p.start;p.deadline=p.until;filled++;break;}
                    }
                    if(p.entry===null&&end>=p.fillUntil)finish(s,p,'限价未成交');
                }
            }
            if(p&&s.hfPending===p&&p.entry!==null){
                for(;p.cursor<Math.min(end,p.until);p.cursor+=1000){const b=s.bins.get(p.cursor);if(!b||!b[2])continue;
                    const hi=b[5]??b[4],lo=b[6]??b[4],fav=p.d===1?hi/p.entry-1:1-lo/p.entry,adv=p.d===1?1-lo/p.entry:hi/p.entry-1;p.last=b[4];p.lastAt=p.cursor;
                    if(!p.hit){p.mfe=Math.max(p.mfe,fav);p.mae=Math.max(p.mae,adv);
                        const tp=fav>=p.r.gross_target_distance,sl=adv>=p.r.risk_distance;
                        if(tp||sl){p.hit=sl?'stop':'target';p.ambiguous=tp&&sl;p.exitGross=sl?-Math.max(p.r.risk_distance,adv):p.r.gross_target_distance;}
                    }
                }
                if(end>=p.until){
                    if(p.last===null||p.lastAt<p.until-2000||!fresh)finish(s,p,'结束成交不足或过期');
                    else{if(!p.hit){p.hit='timeout';p.exitGross=p.d*(p.last/p.entry-1);}finish(s,p);}
                }
            }
        }
        const was=s.hfWasPass,old=s.hfDirection;
        if(was&&(!h?.pass||h.direction!==old))s.hfCoolUntil=Math.max(s.hfCoolUntil||0,now+90000);
        if(h?.surge_flag&&!s.hfSurge)s.hfCoolUntil=Math.max(s.hfCoolUntil||0,now+60000);
        if(h)s.hfSurge=!!h.surge_flag;
        s.hfWasPass=!!(h?.pass&&fresh&&continuous&&now>=(s.hfCoolUntil||0));s.hfDirection=s.hfWasPass?h.direction:null;
        if(!h||!fresh||!continuous)return;
        if(now<(s.hfCoolUntil||0)){reject(s,h,now,['冷却中',...h.reasons]);return;}
        if(!h.pass){reject(s,h,now,h.reasons);return;}
        if(s.hfPending||now<(s.hfNext||0))return;
        const r=row(h,now);accepted++;s.hfNext=now+60000;
        s.hfPending={r,d:h.direction==='up'?1:-1,limit:h.signal_price,entry:null,confirmAt:Math.ceil((now+HF1.delay)/1000)*1000,confirmed:false,deadline:now+75000,gaps:s.gaps,first:s.first,mfe:0,mae:0,last:null,lastAt:0,hit:null,ambiguous:false};
    }
    function snapshot(){return {version:'v9-hf1-shadow',mode:'shadow',startedAt,accepted,rejected,invalid,unfilled,filled,denials:{...denials},deniedGroups:{...deniedGroups},baselineInvalid,recent:recent.slice(0,8),denied:denied.slice(0,8),groups:Object.fromEntries(Object.entries(groups).map(([k,g])=>[k,{...g,expectancy:g.n?g.net/g.n:null,netRR:g.losses&&g.wins?(g.winSum/g.wins)/(g.lossSum/g.losses):null}]))};}
    return {observe,abandon,snapshot};
}

function plan(s, now, fresh, end, preflight = false) {
    if (!fresh) return {state:'waiting',reason:'等待新鲜成交与盘口'};
    if (s.first === null || s.first > end - 180000) return {state:'waiting',reason:'策略样本积累 '+Math.max(0,Math.min(180,Math.floor((end-(s.first===null?end:s.first))/1000)))+'/180秒'};
    const q = s.book;
    if (!preflight && (!q || now - q.at > 2000 || now - q.at < -2000))
        return { state: 'waiting', reason: '盘口待更新' };
    const spread = preflight ? 0 : (q.ask - q.bid) / ((q.bid + q.ask) / 2);
    if (!Number.isFinite(spread) || spread < 0 || spread > 0.001)
        return { state: 'waiting', reason: '价差过大或异常' };
    const a = sum(s, end - 10000, end), b = sum(s, end - 30000, end), c = sum(s, end - 60000, end), p = sum(s, end - 60000, end - 30000), base = sum(s, end - 180000, end - 60000);
    if (a.n < 8 || b.n < 25 || c.n < 45 || base.n < 60 || !base.total || !b.total || !p.total)
        return { state: 'waiting', reason: '有效成交样本不足' };
    const ranges = [];
    for (let t = end - 60000; t < end; t += 5000) {
        const w = sum(s, t, t + 5000);
        if (w.first && w.last)
            ranges.push((w.hi - w.lo) / w.first);
    }
    if (ranges.length < 8)
        return { state: 'waiting', reason: '短窗波动样本不足' };
    ranges.sort((a, b) => a - b);
    const vol = ranges[Math.floor(ranges.length / 2)], risk = Math.max(0.0015, vol * 2.5, spread * 3), cost = 0.001 + spread + 0.0004;
    if (risk > 0.012)
        return { state: 'waiting', reason: '波动过大' };
    const rel = b.total / (base.total / 4), bookImb = preflight ? 0 : (q.bq - q.aq) / (q.bq + q.aq), flowAccel = a.imb - b.imb, flowChange = b.imb - p.imb;
    const scores = [1, -1].map(d => {
        const flow = clamp((d * b.imb - .12) / .35) * 25, short = clamp((d * a.imb - .12) / .40) * 15, price = clamp(d * b.ret / Math.max(vol * 3, .001)) * 20, accel = clamp((d * flowAccel + .05) / .30) * 10, confirm = clamp((d * c.imb + .04) / .32) * 10, volume = clamp((rel - 1) / 1.5) * 10, book = preflight ? 10 : clamp((d * bookImb + .05) / .45) * 10;
        const adverse = d * b.ret <= 0 || d * a.ret < -Math.max(vol, .0003) || d * b.imb < .16 || d * a.imb < .12 || d * c.imb < .03 || (!preflight && d * bookImb < -.18) || rel < 1.05 || d * flowChange < -.25 || Math.abs(b.ret) > Math.max(.008, vol * 9);
        return { d, score: Math.round(flow + short + price + accel + confirm + volume + book), adverse };
    }).sort((x, y) => y.score - x.score);
    // Upper bound for subscription allocation only, never an actionable plan.
    if(preflight){const x=scores.find(v=>!v.adverse&&v.score>=55);return x?{state:x.score>=72?'book-candidate':'watch-candidate',direction:x.d===1?'up':'down',priority:x.score,turnover:b.total,reason:x.score>=72?'等待盘口复核':'观察分上限未达72'}:{state:'waiting',reason:'成交资金、价格或量能尚未共振'};}
    const x = scores[0];
    if (x.adverse || x.score < 72 || x.score - scores[1].score < 22)
        return { state: 'waiting', reason: '订单流与价格未形成一致优势', score: x.score };
    const entry = x.d === 1 ? q.ask : q.bid, stop = entry * (1 - x.d * risk), target = entry * (1 + x.d * (risk * 1.5 + cost * 2.5));
    const hold = x.score >= 85 ? 60 : 90;
    return { state: 'candidate', direction: x.d === 1 ? 'up' : 'down', score: x.score, entry, stop, target, hold, costPct: cost * 100, reason: '短窗资金/价格/盘口共振', observedLow: c.lo, observedHigh: c.hi, metrics: { buyShare: (b.imb + 1) / 2, rel, bookImb, cvd: b.buy - b.sell, accel: flowAccel, vol } };
}
function updatePaper(s, now, fresh, end, continuity = false, quiet = false) {
    let old = s.paper;
    const q = s.book;
    const bookFresh = q && now - q.at >= -2000 && now - q.at <= 2000;
    if (old && old.state === 'active') {
        if ((!fresh && !quiet) || !bookFresh) {
            s.paper = null;
            s.pending = null;
            s.cooldown = now + 15000;
            return { state: 'waiting', reason: !bookFresh?'盘口过期，模拟结果无效':continuity?'成交静默或盘口不可用，模拟结果无效':'成交断档或延迟，模拟结果无效' };
        }
        const px = old.direction === 'up' ? q.bid : q.ask, d = old.direction === 'up' ? 1 : -1;
        if (d * (px - old.stop) <= 0 || d * (px - old.target) >= 0 || now >= old.expiresAt) {
            s.paper = null;
            s.pending = null;
            s.cooldown = now + 15000;
            return { state: 'waiting', reason: '模拟观察已结束 · 冷却15秒' };
        }
        if(!fresh)return {state:'paused',direction:old.direction,reason:'暂无新成交 · 已确认观察暂停，不可使用旧计划'};
        return { ...old, remaining: Math.max(0, Math.ceil((old.expiresAt - now) / 1000)) };
    }
    if (now < (s.cooldown || 0))
        return { state: 'waiting', reason: '冷却中' };
    // A quiet market or momentarily unchanged BBO is not a negative model observation.
    // Preserve only bounded progress on a continuous, verified feed. Never count missing data.
    if(!fresh){
        const p=s.pending;
        if(continuity&&p&&now-p.lastAt<=REVIEW_PAUSE&&now-p.at<=REVIEW_LIMIT)
            return {state:'waiting',direction:p.direction,score:p.score,confirmationCount:p.count,reason:'复核暂停 · 等待新鲜数据 ('+p.count+'/4)',confirmationPaused:true};
        s.pending=null;
        return {state:'waiting',reason:'等待新鲜成交与盘口'};
    }
    const x = plan(s, now, fresh, end);
    if (x.state !== 'candidate') {
        s.pending = null;
        return x;
    }
    let p=s.pending;
    if(!p||p.direction!==x.direction||now-p.lastAt>REVIEW_PAUSE||now-p.at>REVIEW_LIMIT){
        p=s.pending={direction:x.direction,at:now,lastAt:now,lastEnd:end,count:1,score:x.score};
    }else if(end>p.lastEnd){
        p.lastEnd=end;p.lastAt=now;p.count++;p.score=x.score;
    }
    if(p.count<4||now-p.at<3000)
        return { ...x, state:'waiting',reason:'方向复核中 ('+p.count+'/4)',confirmationCount:p.count };
    s.paper = { ...x, state: 'active', at: now, expiresAt: now + x.hold * 1000, remaining: x.hold };
    s.pending = null;
    return s.paper;
}
function dailySignalLedger({clock=Date.now,load=()=>null,save=()=>{},log=()=>{}}={}){
    const date=t=>new Date(t+28800000).toISOString().slice(0,10);
    let day=date(clock()), rows=new Map(), startedAt=clock(), error='';
    try{
        const saved=load();
        if(saved&&saved.day===day&&Array.isArray(saved.rows)){
            if(Number.isFinite(saved.startedAt))startedAt=saved.startedAt;
            for(const x of saved.rows)if(typeof x.symbol==='string'&&Number.isSafeInteger(x.count)&&x.count>0&&Number.isFinite(x.lastAt))rows.set(x.symbol,{...x});
        }
    }catch(e){error='历史读取失败';log('FLOWALL DAILY_READ_ERROR '+String(e.message||e));}
    function rotate(){
        const next=date(clock());
        if(next>day){day=next;rows=new Map();startedAt=Date.parse(next+'T00:00:00+08:00');}
    }
    function snapshot(){
        rotate();
        return {day,startedAt,error,rows:[...rows.values()]};
    }
    function record(symbol,at,direction,plan){
        rotate();
        if(!Number.isFinite(at)||date(at)!==day)return;
        const old=rows.get(symbol);
        if(old&&at<=old.lastAt)return;
        rows.set(symbol,{...old,symbol,count:(old?.count||0)+1,up:(old?.up||0)+(direction==='up'?1:0),down:(old?.down||0)+(direction==='down'?1:0),lastAt:at,lastDirection:direction,lastPlan:plan&&[plan.entry,plan.target,plan.stop,plan.score].every(Number.isFinite)?{at,entry:plan.entry,target:plan.target,stop:plan.stop,score:plan.score,direction}:null,lastEnd:null});
        try{save(snapshot());if(error!=='历史读取失败')error='';}catch(e){error='历史保存失败';log('FLOWALL DAILY_WRITE_ERROR '+String(e.message||e));}
    }
    function recordEnd(event){rotate();const old=rows.get(event.symbol);if(!old||date(event.at)!==day||old.lastAt!==event.at)return;rows.set(event.symbol,{...old,lastEnd:{at:event.end,durationMs:event.durationMs,status:event.status,reason:event.reason},invalidCount:(old.invalidCount||0)+(event.status==='invalid'?1:0)});try{save(snapshot());if(error!=='历史读取失败')error='';}catch(e){error='历史保存失败';log('FLOWALL DAILY_WRITE_ERROR '+String(e.message||e));}}
    return {record,recordEnd,snapshot};
}
function createExtremeScanner({ clock = Date.now, makeSocket = url => new WebSocket(url), log = () => { }, fetcher = globalThis.fetch, dailyLoad, dailySave } = {}) {
    const daily=dailySignalLedger({clock,load:dailyLoad,save:dailySave,log});
    const edgeAudit=newEdgeAudit(clock),hf1=newHF1Shadow(clock);
    const venues = [{ id: 'binance', label: '币安U本位 · 仅加密货币', rest: 'https://fapi.binance.com/fapi/v1/exchangeInfo', base: 'wss://fstream.binance.com', prefix: '' }];
    const states = new Map(), groups = new Map();
    // Independently compare Binance server time with the local clock. Never infer clock offset from delayed WebSocket messages.
    let sync = null, syncBusy = false, syncNext = 0, syncError = '正在校时', syncEpoch = 0;
    const mono = () => performance.now();
    function clockReady() { return !!sync && mono()-sync.mono < 90000 && Math.abs((clock()-sync.local)-(mono()-sync.mono)) < 500; }
    function exchangeNow(local=clock()) { return local + (sync ? sync.offset : 0); }
    function freshness() { return 2000 - (sync ? sync.uncertainty : 2000); }
    function resetTimeData() {
        for (const s of states.values()) { if(s.paper)s.invalidReason='校时重置';s.paper=null;s.pending=null;s.book=null;s.bookOnline=false;s.mark=null;s.markTime=null;s.view=null;s.resumePending=true; }
        quotes.clear(); cache=null;
    }
    async function calibrate() {
        if (syncBusy || !active) return;
        syncBusy=true; const epoch=syncEpoch; const samples=[];
        try {
            for (let i=0;i<3;i++) {
                const ctrl=new AbortController(), timer=setTimeout(()=>ctrl.abort(),3500);
                const a=clock(), p=mono();
                try {
                    const r=await fetcher('https://fapi.binance.com/fapi/v1/time',{signal:ctrl.signal,cache:'no-store',headers:{'Cache-Control':'no-cache'}});
                    if(!r.ok) throw Error('HTTP '+r.status);
                    const d=await r.json(), b=clock(), q=mono(), rtt=q-p, t=+d.serverTime;
                    if(Number.isFinite(t)&&t>0&&rtt>=0&&rtt<=800&&Math.abs((b-a)-rtt)<100) samples.push({offset:t-(a+b)/2,rtt,uncertainty:Math.ceil(rtt/2)+50});
                } catch(e) { syncError=String(e.message||e).slice(0,100); }
                finally { clearTimeout(timer); }
            }
            if(!active||epoch!==syncEpoch) return;
            samples.sort((a,b)=>a.rtt-b.rtt);
            if(samples.length<2||!samples.slice(1).some(v=>Math.abs(v.offset-samples[0].offset)<=v.uncertainty+samples[0].uncertainty)) throw Error('校时样本不一致或往返延迟过高');
            const best=samples[0], resetNeeded=!sync||!clockReady()||Math.abs(best.offset-sync.offset)>250;
            sync={offset:best.offset,uncertainty:best.uncertainty,rtt:best.rtt,local:clock(),mono:mono()}; syncError='';
            if(resetNeeded) resetTimeData();
            log('FLOWALL clock offset='+Math.round(best.offset)+'ms rtt='+Math.round(best.rtt)+'ms');
        } catch(e) { if(epoch===syncEpoch) syncError=String(e.message||e).slice(0,100); }
        finally { if(epoch===syncEpoch) {syncBusy=false;syncNext=clock()+(clockReady()?20000:5000);} }
    }
    let timer = null, active = false, loading = false, cache = null, computed = 0, nextCatalog = 0, markSocket = null, markAt = 0, markNext = 0, markFail = 0;
    let restBusy = false, restNext = 0, restError = '', restAt = 0, generation = 0; const quotes = new Map();
    let volumes=new Map(),volumeAt=0,volumeNext=0,volumeBusy=false,volumeError='';
    let bookSocket=null,bookSet=new Set(),bookTarget=new Set(),bookOpened=false,bookNext=0,bookCheck=0,bookAt=0,bookFail=0,bookSeq=0;
    function clearBook(symbol){const s=states.get(symbol);if(s){if(s.paper)s.invalidReason='盘口订阅断开或切换';s.book=null;s.bookOnline=false;s.paper=null;s.pending=null;}}
    function closeBook(retry=true){const w=bookSocket;bookSocket=null;bookOpened=false;for(const x of bookSet)clearBook(x);bookSet.clear();bookNext=retry?clock()+Math.min(30000,1000*2**Math.min(bookFail++,5))+Math.random()*500:Infinity;try{if(w)w.close();}catch{}}
    function applyBookTarget(){
      if(!bookOpened||!bookSocket)return;
      const removed=[...bookSet].filter(x=>!bookTarget.has(x)),added=[...bookTarget].filter(x=>!bookSet.has(x));
      try{
        if(removed.length)bookSocket.send(JSON.stringify({method:'UNSUBSCRIBE',params:removed.map(x=>x.toLowerCase()+'@bookTicker'),id:++bookSeq}));
        for(const x of removed){bookSet.delete(x);clearBook(x);}
        if(added.length)bookSocket.send(JSON.stringify({method:'SUBSCRIBE',params:added.map(x=>x.toLowerCase()+'@bookTicker'),id:++bookSeq}));
        for(const x of added)bookSet.add(x);
      }catch(e){log('FLOWALL book subscribe '+String(e.message||e).slice(0,100));closeBook();}
    }
    function connectBook(now){
      if(!bookTarget.size||bookSocket||now<bookNext)return;
      try{
        const w=makeSocket('wss://fstream.binance.com/public/stream');bookSocket=w;bookAt=now;
        w.addEventListener('open',()=>{if(!active||bookSocket!==w)return;bookOpened=true;bookAt=clock();applyBookTarget();});
        w.addEventListener('message',ev=>{if(!active||bookSocket!==w)return;try{
          const raw=JSON.parse(ev.data),p=raw.data||raw;
          if(raw.code!=null||raw.error){log('FLOWALL book subscription rejected');closeBook();return;}
          if(p.e!=='bookTicker'||(p.st!=null&&+p.st!==1)||!bookSet.has(p.s))return;
          const s=states.get(p.s);if(!s)return;
          const t=clock();bookAt=t;if(!clockReady())return;
          const n=exchangeNow(t),age=n-(+p.E);
          if(!Number.isFinite(age)||Math.abs(age)>freshness())return;
          bookFail=0;book(s,p,n);
        }catch(e){log('FLOWALL book parse '+String(e.message||e).slice(0,100));}});
        const fail=()=>{if(bookSocket===w)closeBook();};w.addEventListener('close',fail);w.addEventListener('error',fail);
      }catch(e){closeBook();}
    }
    function selectBooks(localNow){
      if(localNow<bookCheck)return;bookCheck=localNow+1500;
      const now=exchangeNow(localNow),limit=freshness(),end=Math.floor(now/1000)*1000,candidates=[],ready=clockReady();
      for(const s of states.values()){
        const age=s.last===null?Infinity:now-s.last;
        const fresh=ready&&s.tradeOnline&&!s.repair&&!s.resumePending&&age>=-limit&&age<=limit&&Math.abs(now-s.event)<=limit&&now-s.received<=limit&&Math.abs(s.received-s.event)<=limit;
        s.preflight=plan(s,now,fresh,end,true);
        if(ready&&s.tradeOnline&&!s.repair&&!s.resumePending&&age>=-limit&&age<=QUIET_LIMIT&&s.paper&&s.paper.state==='active')candidates.push({s,rank:1000,volume:0});
        else if(s.pending&&ready&&s.tradeOnline&&!s.repair&&!s.resumePending&&now-s.pending.lastAt<=REVIEW_PAUSE&&now-s.pending.at<=REVIEW_LIMIT)candidates.push({s,rank:500,volume:0});
        else if(s.preflight.state==='book-candidate'||s.preflight.state==='watch-candidate'){
            s.bookUntil=localNow+15000;
            // Prewarm BBO for preliminary observations; the final 72-point rule is unchanged.
            candidates.push({s,rank:(s.preflight.state==='book-candidate'?100:0)+s.preflight.priority+(bookTarget.has(s.symbol)?4:0),volume:s.preflight.turnover});
        }else if(bookTarget.has(s.symbol)&&s.bookUntil>localNow&&ready&&s.tradeOnline&&!s.repair&&!s.resumePending){
            // Hold the existing candidate subscription briefly, subject to the existing capacity limit.
            candidates.push({s,rank:25,volume:0});
        }
      }
      // Fill spare slots with liquid pairs to avoid repeatedly closing/reopening an empty candidate stream.
      const existing=new Set(candidates.map(x=>x.s.symbol));
      if(ready&&candidates.length<BOOK_LIMIT){for(const s of states.values())if(!existing.has(s.symbol)&&s.hfBookResearch&&s.tradeOnline&&!s.repair&&!s.resumePending){candidates.push({s,rank:10,volume:volumes.get(s.symbol)||0});existing.add(s.symbol);}}
      if(ready&&candidates.length<BOOK_LIMIT){for(const s of states.values())if(!existing.has(s.symbol)&&s.tradeOnline&&!s.repair&&!s.resumePending&&(volumes.get(s.symbol)||0)>0)candidates.push({s,rank:0,volume:volumes.get(s.symbol)});}
      candidates.sort((a,b)=>b.rank-a.rank||b.volume-a.volume||a.s.symbol.localeCompare(b.s.symbol));
      bookTarget=new Set(candidates.slice(0,BOOK_LIMIT).map(x=>x.s.symbol));
      if(bookSocket&&bookTarget.size&&localNow-bookAt>(bookOpened?60000:15000))closeBook();
      if(bookSocket)applyBookTarget();else connectBook(localNow);
    }
    const state = (v, x) => ({ symbol: v.prefix + x.symbol, raw: x.symbol, venue: v.id, unit: x.quoteAsset || 'USD', size: v.id === 'coin' ? +x.contractSize : 0, bins: new Map(), first: null, last: null, id: null, event: null, received: null, gaps: 0, book: null, mark: null, markTime: null, connectedAt: null, paper: null, pending: null, cooldown: 0, price: null, lag: null, lagSeenLocal: null, observedLag: null, tradeOnline: false, bookOnline: false, prune: 0, view: null, lastObserved: null, resumePending:true, repair:null, repairAfter:0, lastGapAt:null, bookUntil:0, auditActive:null });
    function reset(s) { edgeAudit.abandon(s);hf1.abandon(s); if(s.paper)s.invalidReason='成交序号或时间断档';s.bins.clear(); s.first = null; s.last = null; s.id = null; s.event = null; s.received = null; s.price = null; s.lag = null; s.paper = null; s.pending = null; s.view = null; s.prune = 0; s.connectedAt = null; s.resumePending=true; }
    function invalidate(g) { for (const s of g.members) {
        if (g.kind === 'trade') {
            s.tradeOnline = false;
            s.resumePending=true; if(s.paper)s.invalidReason='成交流连接中断';s.paper=null; s.pending=null; s.view=null;
        }
        else {
            s.bookOnline = false;
            s.book = null;
            s.paper = null;
            s.pending = null;
        }
    } }
    let reconnectCount=0, handoffCount=0, shadowFailures=0, shadowOwner=null, loopDelayMs=0, loopMaxMs=0, lastTickMono=null, lastFeedLog=0; let lastDisconnect=''; const reconnectReasons=Object.create(null);
    function closeShadow(g,failed=false){const w=g.shadow;g.shadow=null;if(shadowOwner===g)shadowOwner=null;if(failed){shadowFailures++;g.shadowNext=clock()+30000;}try{if(w)w.close();}catch{}}
    function noteReconnect(reason){reconnectCount++;lastDisconnect=reason;reconnectReasons[reason]=(reconnectReasons[reason]||0)+1;log('FLOWALL reconnect '+reason);}
    function disconnect(g, retry = true, reason='socket closed') { const w = g.ws; if(retry)noteReconnect(reason); closeShadow(g); g.ws = null; g.open=false; g.backlogAt=0;g.backlogN=0;g.lagBySymbol=null;invalidate(g); g.next = retry ? clock() + Math.min(30000, 1000 * 2 ** Math.min(g.fail++, 5)) + Math.random() * 500 : Infinity; try {
        w === null || w === void 0 ? void 0 : w.close();
    }
    catch { } }
    let repairBusy=false,repairNext=0,repairOK=0,repairFailed=0,repairFills=0,repairError='';
    function validFill(p,now){
        return p.e==='aggTrade'&&Number.isSafeInteger(+p.a)&&+p.a>=0&&[+p.T,+p.E,+p.p,+p.q,(+p.p)*(+p.q)].every(Number.isFinite)&&+p.T>0&&+p.E>0&&+p.p>0&&+p.q>0&&typeof p.m==='boolean'&&+p.T<=now+2000&&+p.E<=now+2000;
    }
    function trade(s,p,now){
        if(!validFill(p,now))return;
        const id=+p.a;
        if(s.id!==null&&id<=s.id)return;
        if(s.repair){
            s.repair.buffer.set(id,{p,now});
            if(s.repair.buffer.size>1000) abandonRepair(s,'buffer limit');
            else drainRepair(s);
            return;
        }
        if(s.id!==null&&id>s.id+1&&id-s.id<=1001&&clock()>=(s.repairAfter||0)&&+p.T>=s.last&&+p.T-s.last<=180000){
            s.repair={started:clock(),from:s.id+1,buffer:new Map([[id,{p,now}]])};
            s.gaps++;s.lastGapAt=clock();if(s.paper)s.invalidReason='成交缺口补查';s.paper=null;s.pending=null;s.resumePending=true;cache=null;
            return;
        }
        applyTrade(s,p,now);
    }
    function drainRepair(s){
        const r=s.repair;if(!r)return;
        const online=s.tradeOnline;
        while(r.buffer.has(s.id+1)){
            const x=r.buffer.get(s.id+1);
            if(+x.p.T<s.last){abandonRepair(s,'trade timestamp regression');return;}
            r.buffer.delete(s.id+1);applyTrade(s,x.p,x.now);
        }
        if(!r.buffer.size){s.repair=null;repairOK++;s.repairAfter=clock()+2000;cache=null;}
        else s.resumePending=true;
        if(!online){s.tradeOnline=false;s.resumePending=true;}
    }
    function abandonRepair(s,reason){
        const r=s.repair;if(!r)return;
        const online=s.tradeOnline;
        s.repair=null;repairFailed++;repairError=reason;s.repairAfter=clock()+30000;
        const batch=[...r.buffer.values()].sort((a,b)=>+a.p.a-+b.p.a);
        for(const x of batch)applyTrade(s,x.p,x.now);
        if(!online){s.tradeOnline=false;s.resumePending=true;}
        cache=null;
    }
    async function repairTick(local){
        for(const s of states.values())if(s.repair&&local-s.repair.started>10000)abandonRepair(s,'repair deadline');
        if(repairBusy||local<repairNext||!active)return;
        const s=[...states.values()].find(x=>x.repair&&x.tradeOnline);
        if(!s)return;
        const r=s.repair,from=s.id+1,first=Math.min(...r.buffer.keys()),count=first-from;
        if(count<=0){drainRepair(s);return;}
        if(count>1000){abandonRepair(s,'gap too large');return;}
        repairBusy=true;repairNext=local+3000;
        const c=new AbortController(),timer=setTimeout(()=>c.abort(),3500);
        try{
            const resp=await fetcher('https://fapi.binance.com/fapi/v1/aggTrades?symbol='+encodeURIComponent(s.raw)+'&fromId='+from+'&limit='+count,{signal:c.signal,cache:'no-store'});
            if(!resp.ok){if(resp.status===429||resp.status===418)repairNext=clock()+120000;throw Error('HTTP '+resp.status);}
            const rows=await resp.json();
            if(!active||states.get(s.symbol)!==s||s.repair!==r)return;
            if(!Array.isArray(rows))throw Error('invalid response');
            const n=exchangeNow(),byId=new Map();
            for(const x of rows){
                const p={...x,e:'aggTrade',s:s.raw,E:x.T};
                if(validFill(p,n)&&+p.a>=from&&+p.a<first)byId.set(+p.a,{p,now:n});
            }
            for(let id=from;id<first;id++)if(id>s.id&&!r.buffer.has(id)&&!byId.has(id))throw Error('incomplete REST range');
            for(const [id,x] of byId)if(id>s.id&&!r.buffer.has(id)){r.buffer.set(id,x);repairFills++;}
            drainRepair(s);
            if(s.repair)s.resumePending=true;
            repairError='';
        }catch(e){if(active&&s.repair===r)abandonRepair(s,String(e.message||e).slice(0,80));}
        finally{clearTimeout(timer);repairBusy=false;}
    }
    function applyTrade(s, p, now) {
        var _a, _b;
        const t = +p.T, e = +p.E, px = +p.p, q = +p.q, id = +p.a, amount = s.venue === 'coin' ? q * s.size : px * q;
        if (p.e !== 'aggTrade' || !Number.isSafeInteger(id) || ![t, e, px, q, amount].every(Number.isFinite) || px <= 0 || q <= 0 || amount <= 0 || typeof p.m !== 'boolean' || t > now + 2000 || e > now + 2000)
            return;
        if (s.id !== null && id <= s.id)
            return;
        if (s.id !== null && (id !== s.id + 1 || t < s.last)) {
            s.gaps++;s.lastGapAt=clock();
            reset(s);
        }
        s.tradeOnline = true; s.resumePending=false;
        (_a = s.connectedAt) !== null && _a !== void 0 ? _a : (s.connectedAt = t);
        s.id = id;
        (_b = s.first) !== null && _b !== void 0 ? _b : (s.first = t);
        s.last = t;
        s.event = e;
        s.received = now;
        s.price = px;
        s.lag = now - e;
        const k = Math.floor(t / 1000) * 1000;
        let b = s.bins.get(k);
        if (!b) {
            b = [0, 0, 0, px, px, px, px, 0, 0];
            s.bins.set(k, b);
        }
        b[p.m ? 1 : 0] += amount;
        b[2]++;
        b[4] = px;
        b[5] = Math.max(b[5], px);
        b[6] = Math.min(b[6], px);
        if (amount >= 100000)
            b[p.m ? 8 : 7] += amount;
        if (k > s.prune) {
            s.prune = k;
            for (const x of s.bins.keys()) {
                if (x < k - 605000)
                    s.bins.delete(x);
                else
                    break;
            }
        }
    }
    function book(s, p, now) { var _a; const bid = +p.b, ask = +p.a, bq = +p.B, aq = +p.A, at = +p.E; if (![bid, ask, bq, aq, at].every(Number.isFinite) || bid <= 0 || ask < bid || bq <= 0 || aq <= 0 || Math.abs(now - at) > 2000 || at < (((_a = s.book) === null || _a === void 0 ? void 0 : _a.at) || 0))
        return; s.bookOnline = true; s.book = { bid, ask, bq, aq, at }; }
    function connect(g, now, replacement=false, reason='') { try {
        const route = g.venue.id === 'coin' ? '' : g.kind === 'trade' ? '/market' : '/public';
        const suffix = g.kind === 'trade' ? '@aggTrade' : '@bookTicker';
        const streams=g.members.map(s=>encodeURIComponent(s.raw.toLowerCase())+suffix);
        const w=makeSocket(g.venue.base+route+(streams.length===1?'/ws/'+streams[0]:'/stream?streams='+streams.join('/')));
        if(replacement){g.shadow=w;g.shadowAt=now;g.shadowReason=reason;shadowOwner=g;}
        else{g.ws=w;g.at=now;g.open=false;g.openedAt=0;}
        w.addEventListener('open', () => { if(!active)return;if(g.shadow===w)return;if(g.ws!==w)return; g.at = clock();g.open=true;g.openedAt=g.at; if (g.kind === 'trade')
            for (const s of g.members) {
                s.tradeOnline = true;
                s.resumePending=true;
            } });
        const lookup = new Map(g.members.map(s => [s.raw, s]));
        w.addEventListener('message', ev => { if (!active || (g.ws !== w && g.shadow!==w))
            return; try {
            const raw = JSON.parse(ev.data), p = raw.data || raw, s = lookup.get(p.s);
            if (!s || (p.st != null && +p.st !== 1))
                return;
            const t=clock();
            if(g.shadow===w){
                // Keep old socket until a real fresh, non-duplicate fill arrives on replacement.
                const n=exchangeNow(t),event=+p.E,tradeAt=+p.T,id=+p.a;
                if(!clockReady()||p.e!=='aggTrade'||!Number.isSafeInteger(id)||!Number.isFinite(event)||!Number.isFinite(tradeAt)||!Number.isFinite(+p.p)||!Number.isFinite(+p.q)||!(+p.p>0)||!(+p.q>0)||typeof p.m!=='boolean'||Math.abs(n-event)>freshness()||Math.abs(n-tradeAt)>freshness()||(s.id!==null&&id<=s.id))return;
                const old=g.ws;g.ws=w;g.shadow=null;if(shadowOwner===g)shadowOwner=null;g.open=true;g.openedAt=t;g.at=t;g.backlogAt=0;g.backlogN=0;g.lagBySymbol=null;g.fail=0;g.shadowNext=t+30000;
                // Other symbols must verify their first post-switch trade before a new plan.
                for(const member of g.members){member.resumePending=true;if(member.paper)member.invalidReason='成交流切换待验证';member.paper=null;member.pending=null;}
                handoffCount++;log('FLOWALL overlapping handoff '+g.shadowReason);try{if(old)old.close();}catch{}
            }
            g.at=t;
            // Preserve timestamped fills during a REST clock outage; freshness remains gated.
            if(!clockReady()){
                if(sync&&g.kind==='trade'){const n=sync.local+sync.offset+(mono()-sync.mono);if(Number.isFinite(+p.E)&&Math.abs(n-(+p.E))<=60000&&Math.abs(n-(+p.T))<=60000)trade(s,p,n);}
                return;
            }
            const corrected=exchangeNow(t), event=+p.E, age=corrected-event;
            if (!Number.isFinite(event)) return;
            if (g.kind==='trade') {
                 if(!validFill(p,corrected)||(s.id!==null&&+p.a<=s.id))return;
                 s.observedLag=age;s.tradePublishLag=event-(+p.T);s.lagSeenLocal=t;
                 // Keep the connected stream: one delayed symbol must not interrupt the other members.
                 // Freshness gates below still reject delayed packets for signal confirmation.
             }
            if (Math.abs(age)>freshness() || (g.kind==='trade' && (corrected-(+p.T)>freshness() || +p.T>corrected+freshness()))) {
                // Keep valid sequential delayed fills as timestamped observations.
                // Never extend a confirmed paper plan from a delayed packet.
                if(g.kind==='trade'){
                    if(s.paper)s.invalidReason='成交传输延迟';s.paper=null;s.pending=null;
                    if(age>=0&&age<=60000&&Number.isFinite(+p.T)&&corrected-(+p.T)<=60000)trade(s,p,corrected);
                }else{s.book=null;s.paper=null;s.pending=null;}
                // Delay detection above is independent for each symbol.
                return;
            }
            g.fail=0;
            if (g.kind === 'trade') trade(s,p,corrected);
            else book(s,p,corrected);
        }
        catch { } });
        const fail = ev => { if(g.shadow===w){closeShadow(g,true);return;}if (g.ws === w) disconnect(g,true,ev&&ev.code?'close '+ev.code:'socket error'); };
        w.addEventListener('close', fail);
        w.addEventListener('error', fail);
    }
    catch {
        if(replacement)closeShadow(g,true);else disconnect(g,true,'connect exception');
    } }
    function requestHandoff(g,now,reason){if(!g.open||!g.ws||g.shadow||shadowOwner||now<(g.shadowNext||0)||!clockReady())return;g.shadowNext=now+30000;connect(g,now,true,reason);}
    function reconcile(v, rows) {
        const wanted = new Map(rows.map(x => [v.prefix + x.symbol, x]));
        for (const [key, s] of states) {
            if (s.venue === v.id && !wanted.has(key)) {
                edgeAudit.abandon(s);hf1.abandon(s,'合约移除');
                states.delete(key);
            }
        }
        for (const [key, x] of wanted) {
            if (!states.has(key))
                states.set(key, state(v, x));
        }
        // Do not restart unaffected groups when an asset is listed/delisted.
        const assigned=new Set();
        for(const [key,g] of groups){
            if(g.venue!==v)continue;
            if(g.members.some(s=>!wanted.has(s.symbol)||states.get(s.symbol)!==s)){disconnect(g,false);groups.delete(key);}
            else for(const s of g.members)assigned.add(s.symbol);
        }
        const members=[...states.values()].filter(s=>s.venue===v.id&&!assigned.has(s.symbol)).sort((a,b)=>a.raw.localeCompare(b.raw));
        let stagger=0;
        for(const batch of tradeBatches(members)){
            const key=v.id+':'+batch[0].symbol;
            groups.set(key,{venue:v,kind:'trade',members:batch,ws:null,next:clock()+stagger++*750,at:0,fail:0,rotationOffset:stagger*20000});
        }
    }
    async function catalog() { if (loading || !active)
        return; loading = true; try {
        await Promise.all(venues.map(async (v) => { var _a; const c = new AbortController(), timeout = setTimeout(() => c.abort(), 20000); try {
            const r = await fetcher(v.rest, { signal: c.signal, cache:'no-store' });
            if (!r.ok)
                throw Error('HTTP ' + r.status);
            const d = await r.json();
            if (!active)
                return;
            const eligible = (_a = d.symbols) === null || _a === void 0 ? void 0 : _a.filter(x => (x.status || x.contractStatus) === 'TRADING' && x.contractType && x.contractType !== 'NONE' && typeof x.symbol === 'string' && x.symbol.length > 0 && x.symbol.length <= 80 && !/[/?#\s]/.test(x.symbol) && (v.id !== 'coin' || +x.contractSize > 0));
            if(!Array.isArray(eligible)||!eligible.length)throw Error('empty catalog');
            const rows=eligible.filter(isCryptoContract);
            if(!rows.length)throw Error('没有交易所明确标为加密货币的合约，保留上次已确认目录');
            v.excluded=eligible.length-rows.length;
            v.unknown=eligible.filter(x=>!String(x.underlyingType||'').trim()).length;
            reconcile(v, rows);
            log('FLOWALL crypto-only included='+rows.length+' excluded='+v.excluded+' unknown='+v.unknown);
            v.catalogAt = clock();
            v.error = '';
        }
        catch (e) {
            v.error = String(e.message || e);
            log('FLOWALL catalog ' + v.id + ' ' + v.error);
        }
        finally {
            clearTimeout(timeout);
        } }));
    }
    finally {
        loading = false;
        nextCatalog = clock() + (venues.some(v => v.error) ? 30000 : 300000);
    } }
    function closeMark(retry = true) { const w = markSocket; markSocket = null; markNext = retry ? clock() + Math.min(30000, 1000 * 2 ** Math.min(markFail++, 5)) : Infinity; try {
        w === null || w === void 0 ? void 0 : w.close();
    }
    catch { } }
    function connectMark(now) { try {
        const w = makeSocket('wss://fstream.binance.com/market/ws/!markPrice@arr@1s');
        markSocket = w;
        markAt = now;
        w.addEventListener('message', ev => { if (!active || markSocket !== w)
            return; try {
            const payload = JSON.parse(ev.data), rows = payload.data || payload;
            if (!Array.isArray(rows))
                return;
            const local=clock(); markAt=local; if(!clockReady()) return; const t=exchangeNow(local);
            markFail = 0;
            for (const x of rows) {
                const s = states.get(x.s), px = +x.p, at = +x.E;
                if (s && (x.st==null||+x.st===1) && Number.isFinite(px) && px > 0 && Number.isFinite(at) && Math.abs(t - at) <= 4000 && at >= (s.markTime || 0)) {
                    s.mark = px;
                    s.markTime = at;
                }
            }
        }
        catch { } });
        const fail = () => { if (markSocket === w)
            closeMark(); };
        w.addEventListener('close', fail);
        w.addEventListener('error', fail);
    }
    catch {
        closeMark();
    } }
    async function refreshQuotes() {
        if (restBusy || !active || !states.size) return;
        restBusy = true; const gen = generation; let interval = 15000;
        const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 8000);
        try {
            const r = await fetcher('https://fapi.binance.com/fapi/v2/ticker/price', {signal:controller.signal});
            if (!r.ok) { if (r.status === 429 || r.status === 418) interval = 120000; throw Error('HTTP '+r.status); }
            const rows = await r.json(); if (!Array.isArray(rows)) throw Error('invalid ticker array');
            if (!active || gen !== generation) return;
            const t = exchangeNow(); let n = 0;
            for (const x of rows) { const p = +x.price, at = +x.time; if (states.has(x.symbol) && p > 0 && Number.isFinite(p) && at > 0 && at <= t + 2000) { quotes.set(x.symbol,{price:p,at}); n++; } }
            if (!n) throw Error('no matching ticker'); restAt = t; restError = '';
            for (const key of quotes.keys()) if (!states.has(key)) quotes.delete(key);
        } catch(e) { if (gen === generation) { restError = String(e.message || e).slice(0,100); interval = Math.max(interval,30000); } }
        finally { clearTimeout(timeout); restBusy = false; restNext = clock()+interval; }
    }
    // Exchange rolling 24h quote turnover, sampled in one low-frequency public request.
    // Not used by the short-window direction model.
    async function refreshVolumes(){
        if(volumeBusy||!active||!states.size)return;
        volumeBusy=true;const gen=generation;let interval=60000;
        const c=new AbortController(),timeout=setTimeout(()=>c.abort(),10000);
        try{
            const r=await fetcher('https://fapi.binance.com/fapi/v1/ticker/24hr',{signal:c.signal,cache:'no-store'});
            if(!r.ok){if(r.status===429||r.status===418)interval=300000;throw Error('HTTP '+r.status);}
            const rows=await r.json();
            if(!Array.isArray(rows))throw Error('invalid turnover response');
            if(!active||generation!==gen)return;
            const next=new Map();
            for(const x of rows){
                if(!x||!states.has(x.symbol)||x.quoteVolume===null||x.quoteVolume===undefined||String(x.quoteVolume).trim()==='')continue;
                const v=Number(x.quoteVolume);
                if(Number.isFinite(v)&&v>=0)next.set(x.symbol,v);
            }
            if(!next.size)throw Error('no matching turnover');
            volumes=next;volumeAt=clock();volumeError='';cache=null;
        }catch(e){if(gen===generation){volumeError=String(e.message||e).slice(0,80);interval=Math.max(interval,60000);}}
        finally{clearTimeout(timeout);volumeBusy=false;volumeNext=clock()+interval;}
    }
    function tick() { if (!active)
        return; const now = clock(),mt=mono(); if(lastTickMono!==null){loopDelayMs=Math.max(0,mt-lastTickMono-250);loopMaxMs=Math.max(loopMaxMs,loopDelayMs);}lastTickMono=mt; if(!syncBusy&&now>=syncNext) void calibrate(); if (now >= nextCatalog && !loading)
        void catalog(); if (markSocket && now - markAt > 30000)
        closeMark(); if (!markSocket && now >= markNext)
        connectMark(now); for (const g of groups.values()) {
        if(g.ws&&(!g.open&&now-g.at>15000))disconnect(g,true,'handshake timeout');
        else if(g.ws&&g.open&&now-g.at>180000)disconnect(g,true,'no packets 180s');
        else if(g.ws&&g.open&&now-g.openedAt>23*3600000+(g.rotationOffset||0))requestHandoff(g,now,'scheduled 24h renewal');
        if(g.shadow&&now-g.shadowAt>15000)closeShadow(g,true);
        if (!g.ws && now >= g.next)
            connect(g, now);
    } void repairTick(now); selectBooks(now);
    if(now>=restNext&&!restBusy&&states.size&&(!markSocket||now-markAt>8000||![...states.values()].some(x=>x.markTime!==null&&exchangeNow(now)-x.markTime<=4000)))void refreshQuotes();
    if(now>=volumeNext&&!volumeBusy&&states.size)void refreshVolumes();
    if (!cache || now - computed >= 500) compute(now);
     if(clockReady()&&states.size&&now-lastFeedLog>=30000){lastFeedLog=now;const d=feedLagReport(states.values(),now,freshness());log('FLOWALL FEED_HEALTH '+JSON.stringify({model:MODEL,...d,groups:[...groups.values()].filter(g=>g.open).length,totalGroups:groups.size,maxGroupSize:Math.max(0,...[...groups.values()].map(g=>g.members.length)),dedicatedGroups:[...groups.values()].filter(g=>g.members.length===1).length,loopMs:Math.round(loopDelayMs),loopMaxMs:Math.round(loopMaxMs),computeMs:Math.round(cache?.transport?.processingMs||0),handoffCount,reconnectCount,repairPending:[...states.values()].filter(s=>s.repair).length,active:cache?.activeCount||0,confirmed:confirmedTotal}));}
    }
    let confirmedTotal=0, invalidTotal=0, completedTotal=0, lastConfirmed=null;const endReasons=Object.create(null), recentEnds=[];
    function auditPaper(s,paper,now,fresh,qfresh){
        const current=s.paper&&s.paper.state==='active'?s.paper:null;
        if(s.auditActive&&(!current||current.at!==s.auditActive.at)){
            const previous=s.auditActive;s.auditActive=null;
            const complete=!!(paper&&paper.reason==='模拟观察已结束 · 冷却15秒');
            if(complete)completedTotal++;else invalidTotal++;
            const reason=complete?paper.reason:(s.invalidReason||paper?.reason||'上游状态重置');s.invalidReason=null;
            const event={model:MODEL,symbol:s.symbol,at:previous.at,end:now,durationMs:Math.max(0,now-previous.at),status:complete?'ended':'invalid',reason};
            if(!complete)endReasons[reason]=(endReasons[reason]||0)+1;recentEnds.unshift(event);if(recentEnds.length>20)recentEnds.pop();
            daily.recordEnd(event);log('FLOWALL PAPER_END '+JSON.stringify(event));
        }
        if(current&&fresh&&qfresh&&!s.auditActive){
            s.auditActive={at:current.at};s.invalidReason=null;
            confirmedTotal++;
            daily.record(s.symbol,current.at,current.direction,current);
            lastConfirmed={symbol:s.symbol,at:current.at,direction:current.direction,score:current.score};
            log('FLOWALL PAPER_CONFIRMED '+JSON.stringify({model:MODEL,...lastConfirmed}));
        }
    }
    function compute(now) {
        var _a, _b;
        const started = performance.now(), localNow=now, timeOK=clockReady(), limit=freshness(); now=exchangeNow(localNow);
        const symbols = [], stages=Object.create(null);
        for (const s of states.values()) {
            const age = s.last === null ? null : now - s.last, bookAge = s.book ? now - s.book.at : null;
            const fresh = timeOK && s.tradeOnline && !s.repair && !s.resumePending && age !== null && age >= -limit && age <= limit && Math.abs(now - s.event) <= limit && now - s.received <= limit && Math.abs(s.received-s.event)<=limit && !(s.lagSeenLocal!==null&&localNow-s.lagSeenLocal<5000&&Math.abs(s.observedLag)>limit);
            const qfresh = timeOK && s.bookOnline && bookAge !== null && bookAge >= -limit && bookAge <= limit;
            const end = Math.floor(now / 1000) * 1000;
            let paper;
            const endChanged = ((_a = s.view) === null || _a === void 0 ? void 0 : _a.end) !== end; // evaluate once per second unless active, and invalidate immediately on stale feed
            const continuous=timeOK&&s.tradeOnline&&!s.repair&&!s.resumePending&&s.event!==null&&s.received!==null&&Math.abs(s.received-s.event)<=limit&&!(s.lagSeenLocal!==null&&localNow-s.lagSeenLocal<5000&&Math.abs(s.observedLag)>limit);
            if (!fresh || !qfresh || s.paper || endChanged || !s.view || (s.pending&&s.view.paper&&s.view.paper.confirmationPaused))
                paper = updatePaper(s, now, fresh && qfresh, end, continuous, continuous&&qfresh&&!fresh&&age!==null&&age>=0&&age<=QUIET_LIMIT);
            else
                paper = s.view.paper;
            auditPaper(s,paper,now,fresh,qfresh);
            const stage=!timeOK?'校时未就绪':!s.tradeOnline?'连接中断':s.repair?'成交补查':s.resumePending?'等待连续成交':!fresh?(continuous?'暂无新鲜成交':'成交延迟'):!qfresh?(s.pending?'复核等待盘口':(s.preflight&&s.preflight.reason)||'候选盘口待就绪'):paper.state==='active'?'有效模拟':String(paper.reason||'等待策略').replace(/\d+\/\d+秒?/g,'进度');
            const bucket=stage.replace(/\d+\/\d+秒?/g,'进度');stages[bucket]=(stages[bucket]||0)+1;
            // Live windows use exchange time; delayed windows end at the last observed fill.
            // A delayed stream is not a live signal even though its recorded fills are real.
            const recentLag=s.lagSeenLocal!==null&&localNow-s.lagSeenLocal<5000&&Math.abs(s.observedLag)>limit;
            const delayed=!!(recentLag||(s.event!==null&&s.received!==null&&s.received-s.event>limit));
            const connected=!!s.tradeOnline;
            const observed=timeOK&&connected&&!s.repair&&!s.resumePending&&s.first!==null&&!delayed;
            const flowEnd=observed?end:s.last!==null?Math.floor(s.last/1000)*1000+1000:null;
            let windows=[];
            if(flowEnd!==null&&s.first!==null){
              windows=displayWindows(s,flowEnd,now);
              // Save only real observed windows. On disconnect retain the last dated snapshot.
              if(windows.some(w=>w.count>0))s.lastObserved={windows,at:Math.min(flowEnd,now)};
            }
            if(!windows.length&&s.lastObserved)windows=s.lastObserved.windows;
            const flowAt=flowEnd!==null?Math.min(flowEnd,now):s.lastObserved?s.lastObserved.at:null;
            const warmed=observed&&windows[2]&&windows[2].state==='ready',markFresh=timeOK&&s.markTime!==null&&Math.abs(now-s.markTime)<=4000;
            s.view={end,paper,windows};
            const backup = quotes.get(s.symbol);
             const pf=s.preflight;let observation=null;
             if(paper.state==='paused')observation={state:'paused',direction:paper.direction,reason:paper.reason};
             else if(s.pending&&paper.confirmationCount)observation={state:'review',direction:s.pending.direction,score:s.pending.score,count:s.pending.count,paused:!!paper.confirmationPaused,reason:paper.reason};
             else if(fresh&&!s.paper&&pf&&(pf.state==='book-candidate'||pf.state==='watch-candidate')&&now>=(s.cooldown||0))observation={state:'candidate',direction:pf.direction,score:pf.priority,reason:pf.state==='watch-candidate'?pf.reason:!bookTarget.has(s.symbol)?'等待盘口订阅名额':!qfresh?'等待新鲜盘口':paper.reason||'等待完整策略复核'};
            const edge=marketEdge(s,now,end,fresh,qfresh);edgeAudit.observe(s,edge,now,end,continuous,fresh);const h=hf1Evaluate(s,edge,end);s.hfBookResearch=!!(h&&edge.activity.pass&&h.fund_dir_consistency&&h.trades_30s>=20&&h.rel_volume_30s>=.8&&!h.divergence_flag&&!h.reverse_flag&&!h.surge_flag&&edge.weight>=.2);hf1.observe(s,h,now,end,continuous,fresh);
            symbols.push({ quoteVolume24h:volumes.has(s.symbol)?volumes.get(s.symbol):null, restPrice: backup ? backup.price : null, restPriceAt: backup ? backup.at : null, symbol: s.symbol, price: fresh ? s.price : null, mid: qfresh ? (s.book.bid + s.book.ask) / 2 : null, mark: markFresh ? s.mark : null, markAt: markFresh ? s.markTime : null, priceAt: fresh ? s.last : qfresh ? s.book.at : null, lastObservedPrice:s.price, lastObservedPriceAt:s.last, quoteUnit: s.unit, edge, observation, paper: fresh && qfresh ? paper : { state: 'waiting', reason: !timeOK ? '交易所校时未就绪' : !connected ? '成交流重连中' : s.repair ? '成交缺口补查中 · 暂不生成计划' : s.resumePending ? '等待首笔成交核对连续性' : delayed ? '成交传输延迟 · 历史资金仅观察' : !fresh ? '暂无新成交 · 不生成计划' : (bookTarget.has(s.symbol)?'候选盘口复核中 · 不生成计划':(s.preflight&&s.preflight.reason)||'等待资金和价格共振') }, listed: true, connected, fresh: !!fresh, bookFresh: !!qfresh, warmed:!!warmed, lastTradeAgeMs: age, feedLagMs:s.lagSeenLocal!==null&&localNow-s.lagSeenLocal<=5000?s.observedLag:null,publishLagMs:s.lagSeenLocal!==null&&localNow-s.lagSeenLocal<=5000?s.tradePublishLag??null:null, tradeFlow: { state: observed ? 'live' : windows.length ? 'historical' : 'waiting', ageMs: flowAt===null?null:Math.max(0,now-flowAt), at:flowAt, windows } });
        }
        const output = venues.map(v => { const xs = symbols.filter(x => states.get(x.symbol).venue === v.id), scanned = xs.filter(x => x.fresh).length, warmed = xs.filter(x => x.fresh && x.warmed).length; return { id: v.id, label: v.label, catalog: xs.length, excluded: v.excluded || 0, unknown: v.unknown || 0, scanned, warmed, online: scanned > 0, symbols: xs, error: v.error || null }; });
        const recentLagStates=[...states.values()].filter(s=>s.lagSeenLocal!==null&&localNow-s.lagSeenLocal<=5000);
         const l=recentLagStates.map(s=>s.observedLag).filter(Number.isFinite).sort((a,b)=>a-b),publish=recentLagStates.map(s=>s.tradePublishLag).filter(Number.isFinite).sort((a,b)=>a-b);
        computed = localNow;
        cache = { hf1: hf1.snapshot(),edgeAudit:edgeAudit.snapshot(),dailySignals:daily.snapshot(), paperAudit:{confirmed:confirmedTotal,invalid:invalidTotal,completed:completedTotal,last:lastConfirmed,stages,endReasons,recentEnds,candidates:symbols.filter(x=>x.observation?.state==='candidate').length,reviewing:symbols.filter(x=>x.observation?.state==='review').length,paused:symbols.filter(x=>x.observation?.state==='paused').length}, volume24h:{at:volumeAt,count:symbols.filter(x=>x.quoteVolume24h!==null).length,error:volumeError}, timeSync:{ready:timeOK,offsetMs:sync?Math.round(sync.offset):null,rttMs:sync?Math.round(sync.rtt):null,uncertaintyMs:sync?sync.uncertainty:null,error:syncError}, fallback: { at: restAt, error: restError, count: quotes.size }, serverAt: localNow, exchangeAt: now, intervalMs: 500, total: symbols.length, scanned: symbols.filter(s => s.fresh).length, warmed: symbols.filter(s => s.fresh && s.warmed).length, connectedCount: symbols.filter(s => s.connected).length, quoteCount: symbols.filter(s => s.price != null || s.mid != null || s.mark != null).length, activeCount: symbols.filter(x => { var _a; return ((_a = x.paper) === null || _a === void 0 ? void 0 : _a.state) === 'active'; }).length, signals: [], recent: [], venues: output, transport: { mode: 'WebSocket', eventLag: { n: l.length, avg: l.length ? l.reduce((a, b) => a + b, 0) / l.length : null, p95: l.length ? l[Math.ceil(l.length * .95) - 1] : null, max: l.length ? l[l.length - 1] : null }, publishLagP95:publish.length?publish[Math.ceil(publish.length*.95)-1]:null,processingMs: performance.now() - started, diagnostics: { gapCount: [...states.values()].reduce((n, s) => n + s.gaps, 0),repairPending:[...states.values()].filter(s=>s.repair).length,repairOK,repairFailed,repairFills,repairError, reconnectCount,lastDisconnect,reconnectReasons,handoffCount,shadowFailures,shadowActive:!!shadowOwner,loopDelayMs,loopMaxMs,openGroups:[...groups.values()].filter(g=>g.open).length,totalGroups:groups.size, channels: { market: { state: symbols.filter(s => s.fresh).length + '/' + symbols.length }, public: { state: symbols.filter(s => s.bookFresh).length + '/' + bookTarget.size, candidates:bookTarget.size, limit:BOOK_LIMIT } } } } };
        return cache;
    }
    function snapshot() { const now = clock(); return cache && now - computed < 750 ? cache : compute(now); }
    function start() { var _a; if (active)
        return; active = true; nextCatalog = 0; markNext = 0; tick(); timer = setInterval(tick, 250); (_a = timer.unref) === null || _a === void 0 ? void 0 : _a.call(timer); }
    function stop() { active = false; lastTickMono=null;generation++;volumes.clear();volumeAt=0;volumeNext=0;volumeError=''; syncEpoch++; sync=null;syncBusy=false;syncNext=0; quotes.clear(); restAt=0; restError=""; restNext=0; clearInterval(timer); closeMark(false); closeBook(false); bookTarget.clear(); bookCheck=0; bookNext=0; for (const g of groups.values())
        disconnect(g, false); groups.clear(); states.clear(); for (const v of venues)
        v.sig = null; cache = null; computed = 0; }
    return { start, stop, tick, snapshot };
}
module.exports = { hf1Evaluate,newHF1Shadow,HF1,marketEdge, edgeQuality, newEdgeAudit, createExtremeScanner, plan, updatePaper, isCryptoContract, noteFeedLag, dailySignalLedger, feedLagReport, tradeBatches };
