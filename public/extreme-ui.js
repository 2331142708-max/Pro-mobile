(() => {
    'use strict';
    const $ = id => document.getElementById(id), root = $('markets');
    if (!root)
        return;
    const style = document.createElement('style');
    style.textContent = `#extremePanel,#extremeTab,#live{display:none!important}#markets .market-row .market-name-line>.tag,#markets .market-row .row-meta>.tag,#markets .market-row .market-sub,#markets .market-row .market-side>:not(.v9-all-quote){display:none!important}#markets .market-row .row-meta:not(:has(.venue)){display:none!important}#markets .v9-all-flow{grid-column:1/-1;min-width:0;font-size:12px;line-height:1.45;margin:1px 0 0;padding-top:6px;border-top:1px solid #8883;font-variant-numeric:tabular-nums}#markets .v9-all-flow p{margin:2px 0}#markets .v9-all-flow .v9-flow-label{display:flex;justify-content:space-between;gap:4px;white-space:nowrap;font-size:11px}#markets .v9-flow-track{display:flex;overflow:hidden;height:4px;border-radius:3px;background:#8883;margin:2px 0 4px}#markets .v9-buy{background:#16a34a}#markets .v9-sell{background:#dc2626}#markets .v9-all-quote{font-size:17px;text-align:right;font-weight:700;line-height:1.3;font-variant-numeric:tabular-nums}#markets .v9-all-quote small{display:block;font-size:11px;font-weight:400;color:#888}#v9-all-status{padding:7px 12px;font-size:11px;line-height:1.5;color:inherit;opacity:.8;border-bottom:1px solid #8883}#markets .market-row{overflow-anchor:none}#markets .market-row.v9-paper-up{background:rgba(22,163,74,.09)!important;border-left:4px solid #16a34a!important}#markets .market-row.v9-paper-down{background:rgba(220,38,38,.09)!important;border-left:4px solid #dc2626!important}.v9-all-evidence{font-size:11px;overflow-wrap:anywhere}.v9-all-flow .v9-paper-price{font-weight:650}`;
    style.textContent += '#markets .market-row{transition:none!important}#markets .v9-all-quote small{min-height:2.6em;line-height:1.3}#markets .v9-flow-label span{overflow:hidden;text-overflow:ellipsis;min-width:0}#markets .v9-all-flow p:empty{display:none}#v9-all-status{min-height:42px;overflow-anchor:none}'; style.textContent += `#v9-all-status{box-sizing:border-box;height:112px;min-height:112px;max-height:112px;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}#v9-observation-panel{box-sizing:border-box;height:138px;min-height:138px;max-height:138px;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}#v9-observation-panel>strong{display:block;line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#v9-observation-panel .v9-observation-list{height:72px;overflow:auto;white-space:pre-line;line-height:18px;overscroll-behavior:contain}#markets .market-row{border-left-width:4px!important;border-left-style:solid!important;border-left-color:transparent;padding-left:12px!important;grid-template-rows:72px auto;align-items:start}#markets .market-row.pinned{border-left-color:var(--blue,#3275c9)}#markets .market-row.selected{border-left-color:#07a85b}#markets .market-row .market-name-line{flex-wrap:nowrap;min-width:0}#markets .market-row .sym{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#markets .market-row .mini-btn{flex-shrink:0}#markets .market-row-main,#markets .market-side{min-width:0;max-height:72px;overflow:hidden}#markets .v9-all-quote small{height:2.6em;min-height:2.6em;max-height:2.6em;overflow:hidden}#markets .v9-all-quote small:last-child{height:1.3em;min-height:1.3em;max-height:1.3em;white-space:nowrap;text-overflow:ellipsis}#markets .v9-all-flow p{box-sizing:border-box;height:2.9em;min-height:2.9em;max-height:2.9em;overflow:auto;overscroll-behavior:contain;margin:2px 0}#markets .v9-all-flow p:empty{display:block}#markets .v9-all-flow p:first-child{height:1.45em;min-height:1.45em;max-height:1.45em;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}#markets .v9-all-flow .v9-flow-label{height:16px;min-height:16px}#markets .market-row{overflow-anchor:auto}`;style.textContent += `#markets .v9-all-flow p{height:1.45em;min-height:1.45em;max-height:1.45em;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}#markets .v9-all-flow .v9-all-evidence{height:2.9em;min-height:2.9em;max-height:2.9em;white-space:normal;overflow:auto}#markets .v9-all-flow p:empty{height:0;min-height:0;max-height:0;margin:0}#markets .v9-all-flow p.v9-evidence-slot:empty{display:block;height:0;min-height:0;margin:0}#markets .v9-all-flow .v9-paper-price{font-variant-numeric:tabular-nums}`;document.head.append(style);
    const create = (tag, cls = '', text = '') => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
    const set = (e, t) => { if (e && e.textContent !== t)
        e.textContent = t; };
    const fmt = (v, d = 2) => Number.isFinite(v) ? v.toFixed(d) : '—';
    const price = v => Number.isFinite(v) && v > 0 ? String(+v.toPrecision(8)) : '—';
    const amount = v => !Number.isFinite(v) ? '—' : v >= 1e8 ? fmt(v / 1e8, 2) + '亿' : v >= 1e4 ? fmt(v / 1e4, 2) + '万' : fmt(v, 0);
    const status = create('div', '', '正在连接全市场公开行情 · 模拟研究');
    status.id = 'v9-all-status';
    root.before(status);
    const monitor=create('section');monitor.id='v9-observation-panel';monitor.style.cssText='padding:8px 12px;border-bottom:1px solid #8883;font-size:12px;line-height:1.55;overflow-wrap:anywhere';const monitorTitle=create('strong'),monitorList=create('div','v9-observation-list'),monitorAudit=create('details'),monitorSummary=create('summary','','最近模拟结束 / 失效原因'),monitorEnds=create('div');monitorAudit.append(monitorSummary,monitorEnds);monitor.append(monitorTitle,monitorList,monitorAudit);root.before(monitor);let auditInfo={};const recentObservations=new Map();

    // Independent panel. Shares existing snapshot; does not schedule requests or change order.
    const edgePanel=create('section');edgePanel.id='v9-market-edge';
    edgePanel.style.cssText='box-sizing:border-box;height:240px;min-height:240px;max-height:240px;overflow:hidden;padding:8px 12px;border-bottom:1px solid #8883;font-size:12px;line-height:1.5;overflow-anchor:none';
    const edgeTitle=create('strong','','实时多空优势 · 独立观察'),edgeNote=create('p','','原模型止盈止损表现未验证，暂停展示实时价格计划；保留历史模拟对照。'),edgeList=create('div');
    edgeNote.style.cssText='margin:4px 0;color:#888;font-size:11px';edgeList.style.cssText='height:174px;overflow:auto;overscroll-behavior:contain;white-space:pre-line;font-variant-numeric:tabular-nums';
    const cohortPanel=create('details'),cohortSummary=create('summary','','V9.2 十二项分组研究 · 仅模拟历史汇总'),cohortText=create('div');
    cohortPanel.style.cssText='margin:8px 12px;font-size:12px;overflow-wrap:anywhere';cohortText.style.cssText='white-space:pre-line;line-height:1.65;margin:6px 0';cohortPanel.append(cohortSummary,cohortText);
    const riskPanel=create('details'),riskSummary=create('summary','','止损风险 · 60秒历史对照'),riskText=create('div');riskPanel.style.cssText='margin:8px 12px;font-size:12px;overflow-wrap:anywhere';riskText.style.cssText='white-space:pre-line;line-height:1.65;margin:6px 0';riskPanel.append(riskSummary,riskText);edgePanel.append(edgeTitle,edgeNote,riskPanel,cohortPanel,edgeList);root.before(edgePanel);
    style.textContent += '#v9-market-edge{display:none}.market-panel[data-market-filter="realtime"] #v9-market-edge{display:block;height:auto!important;min-height:240px!important;max-height:none!important;overflow:visible!important}.market-panel[data-market-filter="realtime"] #markets,.market-panel[data-market-filter="realtime"] .list-title,.market-panel[data-market-filter="realtime"] #more,.market-panel[data-market-filter="realtime"] .list-foot{display:none!important}#realtimeTab{flex:none;white-space:nowrap}';
    edgeList.id='v9-edge-cards';edgeList.style.cssText='min-height:174px;font-variant-numeric:tabular-nums';
    style.textContent += `#v9-market-edge{padding:8px 0!important}#v9-market-edge>strong,#v9-market-edge>p{display:block;margin:4px 12px}#v9-edge-cards .market-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(90px,auto);grid-template-rows:auto auto;gap:8px;padding:12px;border-left:4px solid transparent;border-bottom:1px solid #8883;transition:none!important;align-items:start;overflow-anchor:auto}#v9-edge-cards .market-row.edge-up{background:rgba(22,163,74,.07);border-left-color:#16a34a}#v9-edge-cards .market-row.edge-down{background:rgba(220,38,38,.07);border-left-color:#dc2626}#v9-edge-cards .market-row.edge-old{background:transparent;border-left-color:#999}#v9-edge-cards .market-row.pinned{box-shadow:inset 0 0 0 1px #3275c955}#v9-edge-cards .market-name-line{display:flex;align-items:center;flex-wrap:nowrap;gap:5px;min-width:0}#v9-edge-cards .sym{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#v9-edge-cards .mini-btn{flex:none}#v9-edge-cards .market-side{min-width:0;text-align:right}#v9-edge-cards .market-price{font-size:17px;font-weight:700;overflow-wrap:anywhere}#v9-edge-cards .edge-time{font-size:11px;color:#888}#v9-edge-cards .edge-body{grid-column:1/-1;min-width:0;border-top:1px solid #8883;padding-top:6px;display:grid;gap:5px;font-size:12px;line-height:1.45}#v9-edge-cards .edge-headline{font-weight:700;min-height:1.45em}#v9-edge-cards .edge-prices{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}#v9-edge-cards .edge-cell{background:#8881;border:1px solid #8882;border-radius:5px;padding:5px 6px;min-width:0}#v9-edge-cards .edge-cell small{display:block;color:#888;font-size:11px}#v9-edge-cards .edge-cell b{display:block;font-size:13px;overflow-wrap:anywhere}#v9-edge-cards .edge-flow{display:grid;gap:3px}#v9-edge-cards .edge-flow-label{display:flex;justify-content:space-between;gap:4px;font-size:11px;flex-wrap:wrap}#v9-edge-cards .edge-track{display:flex;overflow:hidden;height:4px;border-radius:3px;background:#8883}#v9-edge-cards .edge-track i:first-child{background:#16a34a}#v9-edge-cards .edge-track i:last-child{background:#dc2626}#v9-edge-cards .edge-foot{min-height:2.9em;color:#888;overflow-wrap:anywhere}#v9-edge-cards .edge-old .edge-track{opacity:.45}#v9-edge-cards .edge-empty{padding:16px 12px;color:#888}`;

    let marketView='all',edgeQuery='',edgeExchange='all';

    let edgeInfo={count:0},edgeAuditInfo=null,extendedInfo=null;
    const edgeRecords=new Map();
    const EDGE_PAUSE_MS=10000,EDGE_HISTORY_LIMIT=24;
    const qualifiesEdge=x=>x?.edge?.activity?.pass===true;
    function reconcileEdge(records,rows,ok,now,receivedAt){
        const bySymbol=new Map(rows.map(x=>[x.symbol,x]));
        const eligible=rows.filter(x=>x.fresh&&qualifiesEdge(x)&&x.edge&&(x.edge.direction==='up'||x.edge.direction==='down')&&Number.isFinite(x.edge.at)).sort((a,b)=>(b.edge.quality?.score??-1)-(a.edge.quality?.score??-1)||Number(b.edge.strength==='较强')-Number(a.edge.strength==='较强')||b.edge.weight-a.edge.weight||a.symbol.localeCompare(b.symbol)) .slice(0,12);
        const ranked=ok?eligible:[];
        // A delayed response can seed historical cards, never live cards.
        if(!ok&&receivedAt){for(const x of eligible){const prev=records.get(x.symbol);if(!prev)records.set(x.symbol,{row:x,seen:receivedAt-EDGE_PAUSE_MS,state:'historical',reason:'收到延迟快照 · 非实时',previousDirection:null,reversalUntil:0});}}
        const selected=new Set(ranked.map(x=>x.symbol));
        for(const x of ranked){
            const previous=records.get(x.symbol);
            const changed=previous&&previous.row.edge.direction!==x.edge.direction;
            records.set(x.symbol,{row:x,seen:receivedAt,state:'live',reason:'',previousDirection:changed?previous.row.edge.direction:previous?.previousDirection||null,reversalUntil:changed?now+EDGE_PAUSE_MS:previous?.reversalUntil||0});
        }
        for(const [symbol,r] of records){
            if(selected.has(symbol))continue;
            const x=bySymbol.get(symbol);
            if(!qualifiesEdge(r.row)||(ok&&x?.fresh&&x.edge&&!qualifiesEdge(x))){records.delete(symbol);continue;}
            if(ok&&x?.fresh&&x.edge?.direction==='neutral'){
                r.state='invalid';r.reason='资金价格优势消失 · 原观察结束';
            }else if(ok&&x?.fresh&&x.edge&&(x.edge.direction==='up'||x.edge.direction==='down')){
                r.state='invalid';r.reason=x.edge.direction!==r.row.edge.direction?'检测到反向 · 原观察失效':'暂离优势榜 · 仅历史';
            }else if(r.state!=='invalid'){
                r.state=now-r.seen<EDGE_PAUSE_MS?'paused':'historical';
                r.reason=!ok?'页面快照待更新':x?.detail?'成交待更新或样本不足':'本次未返回该合约详情';
            }
        }
        const live=[...records.values()].filter(r=>r.state==='live');
        const history=[...records.values()].filter(r=>r.state!=='live').sort((a,b)=>b.seen-a.seen);
        for(const r of history.slice(EDGE_HISTORY_LIMIT-live.length))records.delete(r.row.symbol);
        return {live,history:history.slice(0,EDGE_HISTORY_LIMIT-live.length)};
    }
    const edgeCards=new Map(),edgeEmpty=create('div','edge-empty');
    const mtfReviews=new Map(),mtfCandidates=new Map();let mtfRequestBusy=false,reviewedOnly=false,mtfNextRequest=0,mtfCacheBusy=false,mtfCacheNext=0,mtfCacheError='',mtfVisibleSymbols=[],mtfLiveSymbols=new Set();
    const mtfToggle=create('button','','仅看已完成数据复核');mtfToggle.type='button';mtfToggle.setAttribute('aria-pressed','false');mtfToggle.style.cssText='margin:6px 12px;padding:7px 10px;border:1px solid #8885;border-radius:6px;background:transparent;color:inherit;font:inherit';
    const mtfHint=create('p','','历史复核独立于秒级行情，近期观察自动排队读取15m/1H/4H已收盘K线；数据完整度不是交易评分。');
    const mtfCompleted=create('details'),mtfCompletedTitle=create('summary','','后台已完成历史复核（等待记录）'),mtfCompletedText=create('div','','仅显示已结束研究案例，不是当前价格计划。');mtfCompleted.style.cssText='margin:8px 12px;font-size:12px;line-height:1.65;overflow-wrap:anywhere';mtfCompletedText.style.cssText='white-space:pre-line;padding:6px 0';mtfCompleted.append(mtfCompletedTitle,mtfCompletedText);edgeList.before(mtfToggle,mtfHint,mtfCompleted);
    function showCompletedReviews(rows){
        const valid=rows.filter(x=>x&&typeof x.symbol==='string'&&Number.isFinite(x.closedAt)&&Number.isFinite(x.computedAt)&&x.closedAt<=x.computedAt).slice(0,12);
        set(mtfCompletedTitle,'后台已完成历史复核 · '+valid.length+'只（不依赖当前候选）');
        const labels={target:'先触及目标',stop:'先触及止损',ambiguous:'同根K线顺序未知',timeout:'60分钟内均未触及'};
        set(mtfCompletedText,['最近后台计算记录，重启或缓存淘汰后可能清空；不代表当前方向或收益。',...valid.map(x=>{const e=validSettledExample(x.settledExample,x.closedAt);return x.symbol+' · 计算 '+new Date(x.computedAt).toLocaleString('zh-CN',{hour12:false})+' · K线截至 '+new Date(x.closedAt).toLocaleString('zh-CN',{hour12:false})+'\n'+(e?(e.kind==='control'?'已结束历史对照（未满足完整规则） ':'已结束历史规则匹配案例 ')+new Date(e.at).toLocaleString('zh-CN',{hour12:false})+' · '+labels[e.outcome]+'\n历史参考 '+price(e.entry)+' · 模拟目标 '+price(e.target)+' · 模拟止损 '+price(e.stop)+'（未计成本）\n'+historicalHorizonText(e):'没有足够的有效历史样本');})].join('\n\n'));
    }
    function currentReview(symbol){
        const item=mtfReviews.get(symbol);if(!item||item.state!=='done')return null;
        const x=item.value,periodMs=x.period==='5m'?300000:900000;
        const elapsed=Date.now()-item.receivedAt;if(!Number.isFinite(x.closedAt)||!Number.isFinite(x.asOf)||!Number.isFinite(item.receivedAt)||elapsed<0||x.closedAt>x.asOf||x.asOf-x.closedAt+(x.cacheAgeMs||0)+elapsed+30000>=periodMs)return null;
        return item;
    }
    function dataReviewed(r){const c=currentReview(r.row.symbol)?.value.checks;return r.state==='live'&&r.row.fresh===true&&r.row.bookFresh===true&&!!c&&['hour','four','trend','momentum','macd','volatility','volumeVWAP','flowSame'].every(k=>c[k]===true);}
    mtfToggle.addEventListener('click',()=>{reviewedOnly=!reviewedOnly;mtfToggle.setAttribute('aria-pressed',String(reviewedOnly));set(mtfToggle,reviewedOnly?'已开启：仅看数据已复核（点此关闭）':'仅看已完成数据复核');queue();});
    function paintMtf(f,symbol,live){
        const item=mtfReviews.get(symbol),valid=currentReview(symbol);
        const trend=valid?.value.checks?.hour===true?valid.value.historicalTrend:null;
        const label=trend==='up'?'偏多':trend==='down'?'偏空':trend==='neutral'?'中性':'待确认';
        set(f.mtfTrend,'1H历史趋势：'+label+'（非入场信号）');f.mtfTrend.style.color=trend==='up'?'#16834b':trend==='down'?'#cf414b':'inherit';
        const prefix=live?'':'历史卡片 · 非当前信号\n';
        const example=valid?.value.settledExample;
        for(const [i,key] of ['entry','target','stop'].entries())set(f.mtfPriceFields[i],example?price(example[key]):'—');
        const outcomeLabels={target:'先触及目标',stop:'先触及止损',ambiguous:'同根K线均触及，顺序未知',timeout:'60分钟内均未触及'};
        set(f.mtfExample,example?(example.kind==='control'?'已结束历史对照（未满足完整规则） · ':'已结束历史规则匹配案例 · ')+new Date(example.at).toLocaleString('zh-CN',{hour12:false})+'\n历史结果：'+outcomeLabels[example.outcome]+' · 不含手续费及滑点，不是当前价格计划。\n'+historicalHorizonText(example):valid?'没有足够的有效历史样本，无法计算对照价格。':'历史模拟价格：等待有效K线复核。');
        if(item?.state==='pending'){set(f.mtfText,prefix+'正在读取已收盘K线…');return;}
        if(item?.state==='queued'){set(f.mtfText,prefix+'自动排队 · 无需手动操作');return;}
        if(item?.state==='error'){set(f.mtfText,prefix+'采集暂未成功 · 自动重试：'+item.error);return;}
        if(!valid){set(f.mtfText,prefix+(item?'历史复核已过期，等待自动更新。':mtfCandidates.has(symbol)?'已进入历史复核队列 · 无需手动操作':'等待近期观察加入队列'));return;}
        const x=valid.value,c=x.checks||{},v=x.values||{};
        const labels={hour:'1H EMA趋势',four:'4H辅助条件',trend:'Supertrend',momentum:'RSI',macd:'MACD',volatility:'布林带/ATR',volumeVWAP:'成交量/VWAP',flowSame:'主动成交辅助'};
        const count=Object.keys(labels).filter(k=>c[k]===true).length;
        set(f.mtfText,prefix+'已收盘历史复核 · '+x.period+' · '+new Date(x.closedAt).toLocaleString('zh-CN',{hour12:false})+'\n数据完整度 '+Math.round(count/8*100)+'/100 · '+count+'/8（非交易强度）\n'+Object.entries(labels).map(([k,label])=>label+'：'+(c[k]===true?'已计算':'缺失')).join(' · ')+'\nRSI '+fmt(v.rsi,2)+' · ATR '+price(v.atr)+' · 量比 '+fmt(v.volume,2)+'\n新闻/节假日/背离未验证；仅研究，不用于实时方向合并。');
    }
    function rememberMtf(rows,now=Date.now()){
        mtfVisibleSymbols=[...new Set(rows.map(r=>r.row.symbol).filter(s=>typeof s==='string'&&/^[\p{L}0-9]{3,30}$/u.test(s)))].slice(0,24);
        mtfLiveSymbols=new Set(rows.filter(r=>r.state==='live').map(r=>r.row.symbol));
        for(const r of rows){
            const symbol=r.row.symbol;
            if(typeof symbol!=='string'||! /^[\p{L}0-9]{3,30}$/u.test(symbol)||!Number.isFinite(r.seen))continue;
            const age=Math.max(0,performance.now()-r.seen);if(age>180000)continue;
            mtfCandidates.set(symbol,Math.max(mtfCandidates.get(symbol)||0,now-age));
        }
        for(const [symbol,seen] of mtfCandidates)if(now-seen>180000)mtfCandidates.delete(symbol);
        if(mtfCandidates.size>24){const oldest=[...mtfCandidates].sort((a,b)=>a[1]-b[1]);for(const [symbol] of oldest.slice(0,mtfCandidates.size-24))mtfCandidates.delete(symbol);}
    }
    function historicalHorizonText(e){
        const labels={target:'先触及目标',stop:'先触及止损',ambiguous:'同根顺序未知',timeout:'到期未触及'};
        return '历史观察期限（非最低持仓）：'+e.outcomes.map(x=>x.minutes+'分钟 '+labels[x.outcome]+(x.outcome==='timeout'?'':'（'+x.fromMinutes+'–'+x.throughMinutes+'分钟区间）')).join(' · ')+'。触及止损不等到期限，K线无法确定精确成交时间。';
    }
    function validSettledExample(e,closedAt){
        if(!e||!Number.isFinite(closedAt)||!Number.isFinite(e.at)||e.settledThrough!==e.at+3600000||closedAt-e.at<7200000||e.settledThrough>closedAt||![e.entry,e.target,e.stop].every(v=>Number.isFinite(v)&&v>0)||!['target','stop','ambiguous','timeout'].includes(e.outcome))return null;
        if(!['matched','control'].includes(e.kind))return null;
        const horizons=e.barMinutes===15?[15,30,45,60]:e.barMinutes===5?[10,15,30,45,60]:null;
        if(!horizons||!Array.isArray(e.outcomes)||e.outcomes.length!==horizons.length||!e.outcomes.every((x,i)=>x&&x.minutes===horizons[i]&&['target','stop','ambiguous','timeout'].includes(x.outcome)&&Number.isFinite(x.fromMinutes)&&Number.isFinite(x.throughMinutes)&&x.fromMinutes>=0&&x.throughMinutes>=x.fromMinutes&&x.throughMinutes<=x.minutes&&(x.outcome==='timeout'?x.fromMinutes===x.minutes&&x.throughMinutes===x.minutes:x.throughMinutes-x.fromMinutes===e.barMinutes&&x.fromMinutes%e.barMinutes===0))||e.outcome!==e.outcomes.at(-1).outcome)return null;
        return e;
    }
    function storeMtfResult(symbol,x,attemptAt){
        if(x.symbol!==symbol||x.period!=='15m'||!x.dataChecks||!Number.isFinite(x.cacheAgeMs)||x.cacheAgeMs<0||!Number.isFinite(x.closedAt)||!Number.isFinite(x.asOf)||x.closedAt>x.asOf||x.asOf-x.closedAt+x.cacheAgeMs+30000>=900000)return false;
        const prev=currentReview(symbol);if(prev&&prev.value.asOf>x.asOf)return true;
        mtfReviews.set(symbol,{state:'done',attemptAt,receivedAt:Date.now(),nextAt:Date.now()+30000,value:{symbol:x.symbol,period:x.period,closedAt:x.closedAt,asOf:x.asOf,cacheAgeMs:x.cacheAgeMs,checks:x.dataChecks,historicalTrend:x.historicalTrend,settledExample:validSettledExample(x.settledExample,x.closedAt),values:x.values||{}}});
        return true;
    }
    async function readMtfCache(){
        const now=Date.now();if(mtfCacheBusy||now<mtfCacheNext||!visible()||marketView!=='realtime' )return;
        mtfCacheBusy=true;mtfCacheNext=now+8000;
        const symbols=mtfVisibleSymbols.slice(),wanted=new Set(symbols);
        try{const r=await fetch('/api/pro2/mtf-cache?'+new URLSearchParams({symbols:symbols.join(',')}),{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('HTTP '+r.status);const x=await r.json();if(!Array.isArray(x.rows))throw Error('缓存响应异常');for(const v of x.rows)if(wanted.has(v.symbol))storeMtfResult(v.symbol,v,mtfReviews.get(v.symbol)?.attemptAt||now);if(Array.isArray(x.completed))showCompletedReviews(x.completed);else set(mtfCompletedTitle,'后台历史复核 · 服务端版本待更新');mtfCacheError='';}
        catch(e){mtfCacheError=String(e.message||e).slice(0,80);mtfCacheNext=Date.now()+15000;}
        finally{mtfCacheBusy=false;while(mtfReviews.size>96)mtfReviews.delete(mtfReviews.keys().next().value);queue();}
    }
    function autoMtf(){
        const now=Date.now();if(mtfRequestBusy||now<mtfNextRequest||!visible()||marketView!=='realtime')return;
        const eligible=[...mtfCandidates].filter(([symbol,seen])=>now-seen<=180000&&!currentReview(symbol)&&(mtfReviews.get(symbol)?.nextAt||0)<=now);
        eligible.sort((a,b)=>Number(mtfLiveSymbols.has(b[0]))-Number(mtfLiveSymbols.has(a[0]))||(mtfReviews.get(a[0])?.attemptAt||0)-(mtfReviews.get(b[0])?.attemptAt||0)||a[1]-b[1]);
        if(eligible.length)void requestMtf(eligible[0][0]);
    }
    async function requestMtf(symbol){
        if(mtfRequestBusy)return;mtfRequestBusy=true;const attemptAt=Date.now();mtfReviews.set(symbol,{state:'pending',attemptAt});queue();
        let delay=15000;
        try{
            const query=new URLSearchParams({symbol,period:'15m',auto:'1'});
            const r=await fetch('/api/pro2/mtf-confirmation?'+query,{cache:'no-store',signal:AbortSignal.timeout(50000)});
            const x=await r.json();
            if(r.status===202||r.status===429){delay=Math.max(5000,Math.min(300000,Number(x.retryMs)||15000));if(!currentReview(symbol))mtfReviews.set(symbol,{state:'queued',attemptAt,nextAt:Date.now()+delay});return;}
            if(!r.ok){delay=Math.max(30000,Math.min(300000,Number(x.retryMs)||30000));throw Error(x.error||'接口不可用');}
            if(!storeMtfResult(symbol,x,attemptAt))throw Error('复核响应不匹配或已跨收盘窗口');
        }catch(e){delay=Math.max(delay,30000);if(!currentReview(symbol))mtfReviews.set(symbol,{state:'error',attemptAt,nextAt:Date.now()+delay,error:String(e.message||e).slice(0,160)});}
        finally{mtfNextRequest=Date.now()+delay;mtfRequestBusy=false;while(mtfReviews.size>96)mtfReviews.delete(mtfReviews.keys().next().value);queue();}
    }
    function makeEdgeCard(symbol){
        const card=create('article','market-row');card.dataset.edgeSymbol=symbol;card.tabIndex=0;card.setAttribute('role','button');card.setAttribute('aria-label','查看'+symbol+'分析');
        const main=create('div','market-row-main'),name=create('div','market-name-line'),sym=create('strong','sym',symbol),fav=create('button','mini-btn star'),pin=create('button','mini-btn');
        fav.type=pin.type='button';fav.dataset.edgeAction='favorite';pin.dataset.edgeAction='pin';name.append(sym,fav,pin);main.append(name,create('div','venue','币安U本位'));
        const side=create('div','market-side'),quote=create('div','market-price'),time=create('div','edge-time');side.append(quote,time);
        const body=create('div','edge-body'),headline=create('div','edge-headline'),prices=create('div','edge-prices'),fields=[];
        for(const label of ['观察价','模拟目标','模拟止损']){const cell=create('div','edge-cell'),key=create('small','',label),val=create('b');cell.append(key,val);prices.append(cell);fields.push({key,val});}
        const flow=create('div','edge-flow'),bars=[];
        for(const seconds of [10,30]){const label=create('div','edge-flow-label'),period=create('span','',seconds+'秒主动资金'),buy=create('span'),sell=create('span'),track=create('div','edge-track'),b=create('i'),s=create('i');buy.style.color='#16a34a';sell.style.color='#dc2626';label.append(period,buy,sell);track.append(b,s);flow.append(label,track);bars.push({buy,sell,b,s});}
        const basis=create('div'),research=create('div'),foot=create('div','edge-foot');research.style.cssText='border:1px solid rgba(128,128,128,.22);border-radius:8px;padding:7px 9px;margin:6px 0;font-size:12px;line-height:1.65;white-space:pre-line;overflow-wrap:anywhere;min-height:5.5em';const mtfBox=create('div'),mtfTitle=create('strong','','新模型 · 多周期历史复核'),mtfText=create('div'),mtfTrend=create('strong','','1H历史趋势：待确认');mtfTrend.style.cssText='display:block;margin:5px 0';mtfBox.style.cssText='border:1px solid #8883;border-radius:8px;padding:7px 9px;white-space:pre-line;line-height:1.65;overflow-wrap:anywhere';const mtfExample=create('div');mtfExample.style.cssText='border-top:1px solid #8883;margin-top:6px;padding-top:6px;white-space:pre-line';const mtfPriceTitle=create('strong','','15～60分钟历史模拟价格（非当前）'),mtfPriceGrid=create('div'),mtfPriceFields=[];mtfPriceGrid.style.cssText='display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;margin:6px 0';for(const label of ['历史参考价','历史模拟目标','历史模拟止损']){const cell=create('div'),head=create('div','',label),value=create('strong','','—');cell.style.cssText='border:1px solid #8884;border-radius:6px;padding:5px;overflow-wrap:anywhere';head.style.cssText='font-size:11px;opacity:.8';value.style.cssText='display:block';cell.append(head,value);mtfPriceGrid.append(cell);mtfPriceFields.push(value);}mtfBox.append(mtfTitle,mtfText,mtfTrend,mtfPriceTitle,mtfPriceGrid,mtfExample);
        body.append(headline,prices,flow,basis,research,mtfBox,foot);card.append(main,side,body);
        return {card,fav,pin,quote,time,headline,fields,bars,basis,research,foot,mtfText,mtfTrend,mtfExample,mtfPriceFields};
    }
    function researchCardText(x,live){
        const v=x.edge?.research,h=x.edge?.researchHealth;
        if(!live)return '新增指标复核 · 历史或暂停\n当前数据不可用，不作实时确认';
        if(!v||!Number.isFinite(v.at))return '新增指标复核 · 等待数据\n现货 / OI / 爆仓 / 资金费率 / 价差待更新';
        const count=['spotLink','oiRise','liquidationBuy','fundingPositive','basisPositive'].filter(k=>typeof v[k]==='boolean').length;
        const age=ms=>Number.isFinite(ms)?Math.floor(ms/1000)+'秒前':'尚无样本';
        const label=(k,yes,no,missing='缺数据')=>v[k]===true?yes:v[k]===false?no:missing;
        const spot=h?(h.enabled===false?'采集关闭':!h.spotConnected?'连接待恢复':h.spotAge==null?'未收到该现货报价':age(h.spotAge)+' · '+(h.spotSamples??0)+'个缓存样本 · 等待有效60秒窗口'):'缺数据';
        const oi=h?(h.oiError?'接口异常 · '+h.oiError:h.oiSamples<2?'等待两次采样':'样本 '+age(h.oiAge)+' · 超出复核时限'):'缺数据';
        const liq=h?(h.enabled===false?'采集关闭':!h.liquidationConnected?'连接待恢复':'60秒窗口内无有效公开快照（非零爆仓证明）'):'缺数据';
        const fr=h?.fundingWS||h?.fundingRest;
        const fund=fr&&Number.isFinite(fr.rate)&&Number.isFinite(fr.at)?(fr.rate*100).toFixed(4)+'% · '+(h?.fundingWS?'WS':'REST')+' '+new Date(fr.at).toLocaleTimeString('zh-CN',{hour12:false})+'（仅参考，不计复核）':h?.fundingError?'本合约备用接口异常 · '+h.fundingError:'等待本合约有效费率';
        const p=x.paper,confirmed=x.fresh&&x.bookFresh&&p?.state==='active';
        return '新增指标复核 · '+count+'/5满足原数据时效 · 仅模拟研究\n现货 '+label('spotLink','同向','未同向',spot)+' · OI '+label('oiRise','增加','未增加',oi)+'\n爆仓快照 '+label('liquidationBuy','BUY','SELL',liq)+'\n资金费率 '+label('fundingPositive','正','非正',fund)+(typeof v.fundingPositive==='boolean'&&fr?' · '+fund:'')+'\n合约价差 '+label('basisPositive','高于现货','未高于现货','等待时间对齐报价')+'\n原模型状态：'+(confirmed?'已确认模拟观察（'+(p.direction===x.edge.direction?'同向':'不同向')+'）':'未确认模拟观察')+'；新增指标未验证';
    }
    function paintEdgeCard(f,r,now){
        const x=r.row,e=x.edge,live=r.state==='live',up=e.direction==='up';
        const status=live?'实时观察':r.state==='paused'?'暂停 · 非当前信号':r.state==='invalid'?'已结束/失效 · 非当前信号':'历史 · 非当前信号';
        const reversed=live&&r.previousDirection&&now<r.reversalUntil?' · 原'+(r.previousDirection==='up'?'多向':'空向')+'已失效':'';
        f.card.classList.toggle('edge-up',live&&up);f.card.classList.toggle('edge-down',live&&!up);f.card.classList.toggle('edge-old',!live);
        const actions=window.__v9CardActions,star=!!actions?.favorite(x.symbol),pinned=!!actions?.pinned(x.symbol);
        f.card.classList.toggle('pinned',pinned);f.fav.classList.toggle('active',star);f.pin.classList.toggle('active',pinned);set(f.fav,star?'★':'☆');set(f.pin,pinned?'◆':'◇');
        f.fav.setAttribute('aria-label',star?'取消自选':'加入自选');f.pin.setAttribute('aria-label',pinned?'取消置顶':'蓝色置顶');
        set(f.quote,price(e.price));set(f.time,(live?'观察时间 ':'历史时间 ')+new Date(e.at).toLocaleTimeString('zh-CN',{hour12:false}));
        const q=e.quality;set(f.headline,status+' · '+(up?'偏多':'偏空')+' · '+(q?(q.grade==='衰竭风险'?'衰竭风险':'优势'+q.grade)+' '+q.score+'/100':'优势'+e.strength));f.headline.style.color=live?(up?'#16a34a':'#dc2626'):'#888';
        const labels=live?['观察价','模拟目标（暂停）','模拟止损（暂停）']:['上次观察价','历史目标（暂停）','历史止损（暂停）'];
        [e.price,null,null].forEach((v,i)=>{set(f.fields[i].key,labels[i]);set(f.fields[i].val,price(v));});
        [e.buy10,e.buy30].forEach((v,i)=>{const b=f.bars[i],ok=Number.isFinite(v)&&v>=0&&v<=1;set(b.buy,ok?'买 '+fmt(v*100,1)+'%':'买 —');set(b.sell,ok?'卖 '+fmt((1-v)*100,1)+'%':'卖 —');b.b.style.width=ok?v*100+'%':'0%';b.s.style.width=ok?(1-v)*100+'%':'0%';});
        set(f.basis,'30秒价格 '+fmt(e.ret30*100,3)+'% · 净主动资金 '+(Number.isFinite(e.net30)?(e.net30>=0?'+':'−')+amount(Math.abs(e.net30)):'—')+' '+(x.quoteUnit||'')+(e.activity?' · '+(live?'':'历史')+'振幅30秒 '+fmt(e.activity.range30*100,3)+'% / 10秒 '+fmt(e.activity.range10*100,3)+'% · 变价 '+e.activity.changeSeconds+'/10秒':''));
        set(f.research,researchCardText(x,live));paintMtf(f,x.symbol,live);
        const review=e.riskReview;set(f.foot,live?'60秒方向观察 · 价格计划暂停 · '+(review?.reasons?.length?review.reasons.join(' / '):'仍待样本外验证')+reversed:(r.reason||'历史观察')+' · 不可作为当前价格计划');if(q&&live)set(f.foot,f.foot.textContent+' · 规则分非胜率');
    }
    function renderEdgeCards(rows,now,emptyText){
        const keep=new Set(rows.map(r=>r.row.symbol));
        for(const [symbol,f] of edgeCards)if(!keep.has(symbol)){f.card.remove();edgeCards.delete(symbol);}
        if(!rows.length){set(edgeEmpty,emptyText);if(!edgeEmpty.isConnected)edgeList.append(edgeEmpty);return;}
        edgeEmpty.remove();
        let cursor=edgeList.firstElementChild;
        for(const r of rows){const symbol=r.row.symbol;let f=edgeCards.get(symbol);if(!f){f=makeEdgeCard(symbol);edgeCards.set(symbol,f);}paintEdgeCard(f,r,now);if(f.card!==cursor)edgeList.insertBefore(f.card,cursor);cursor=f.card.nextElementSibling;}
    }
    edgeList.addEventListener('click',event=>{const card=event.target.closest('[data-edge-symbol]');if(!card)return;const actions=window.__v9CardActions,symbol=card.dataset.edgeSymbol,action=event.target.closest('[data-edge-action]')?.dataset.edgeAction;if(action==='favorite')actions?.toggleFavorite(symbol);else if(action==='pin')actions?.togglePin(symbol);else actions?.open(symbol);});
    edgeList.addEventListener('keydown',event=>{if(event.target.closest('button'))return;if(event.key==='Enter'||event.key===' '){const card=event.target.closest('[data-edge-symbol]');if(card){event.preventDefault();card.click();}}});
    function drawEdge(ok){
        const now=performance.now(),view=reconcileEdge(edgeRecords,[...data.values()],ok,now,last);
        set(edgeTitle,ok?'实时多空优势 · 实时 '+view.live.length+'只 · 暂停/历史 '+view.history.length+'只':'实时多空优势 · 数据待更新 · 保留 '+view.history.length+'条');
        const count=$('realtimeNum');if(count)set(count,ok?String(view.live.length):'—');
        const matches=r=>edgeExchange!=='coin'&&(!edgeQuery||r.row.symbol.toLowerCase().includes(edgeQuery));
        const shownLive=view.live.filter(matches).filter(r=>!reviewedOnly||dataReviewed(r)),shownHistory=reviewedOnly?[]:view.history.filter(matches);
        if(marketView==='realtime'){set($('resultsCount'),ok?shownLive.length+' 只实时观察':'实时观察待更新');}
        if(marketView!=='realtime')return;
        rememberMtf([...view.live.filter(matches),...view.history.filter(matches)]);void readMtfCache();autoMtf();
        set(mtfHint,'历史K线复核 · 当前卡片 '+mtfVisibleSymbols.length+' 只 · 有效缓存 '+mtfVisibleSymbols.filter(s=>!!currentReview(s)).length+' 只 · '+(mtfRequestBusy?'采集中':Date.now()<mtfNextRequest?'限速等待 '+Math.ceil((mtfNextRequest-Date.now())/1000)+'秒':'采集空闲')+(mtfCacheError?' · 缓存读取异常 '+mtfCacheError:'')+' · 数据完整度不是交易评分。');
        const ag=edgeAuditInfo?.groups,rate=g=>g?.settled?fmt(100*g.correct/g.settled,1)+'%':'—';
        set(edgeNote,'价格活跃度筛选：30秒振幅≥0.20%，10秒振幅≥0.08%，10秒内有成交≥6秒、有价格变化≥3秒；不限净资金额。规则评分非胜率；60秒模拟方向对照（本进程）'+(ag?' · 全部 '+ag.all.settled+'样本 '+rate(ag.all)+' / 旧较强 '+ag.oldStrong.settled+'样本 '+rate(ag.oldStrong)+' / 新≥70 '+ag.newHigh.settled+'样本 '+rate(ag.newHigh)+(ag.activePrice?' / 活跃筛选 '+ag.activePrice.settled+'样本 '+rate(ag.activePrice)+'（持平 '+ag.activePrice.flat+'）':'')+' · 无效 '+ag.all.invalid+(edgeAuditInfo.invalidReasons?'（'+Object.entries(edgeAuditInfo.invalidReasons).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([k,v])=>k+' '+v).join(' / ')+'）':''):' · 等待对照样本')+'；非入场确认。');
        const rg=edgeAuditInfo?.groups;const metric=(v,n)=>n?fmt(v*100/n,3)+'%':'—';const riskLabels={activePrice:'原活跃模型（基准）',bookKnown:'盘口有复核且有原情景',bookUnknown:'盘口或原情景不足',rangeTight:'原止损距离小于30秒振幅',rangeNotTight:'原止损距离不小于30秒振幅',rangeUnknown:'止损/振幅关系未知',riskFlag:'存在衰竭、反向或数据风险标记',riskNoFlag:'未见上述风险标记（非确认）'};set(riskText,['保留原模型内部情景，停止显示实时止盈止损。下列为重启后历史对照，分组可重叠；无自动交易。','净方向变化按60秒终点减假设成本计算，不是止盈止损策略实际收益。MFE/MAE是完整60秒窗口最大有利/不利变化；盘口缺失时成本未含价差。',...Object.entries(riskLabels).map(([k,label])=>{const g=rg?.[k];if(!g)return label+'：等待样本';return label+'：已结算 '+g.settled+' / 无效 '+g.invalid+' · 原情景 '+g.scenarioCount+' · 止盈 '+g.target+' / 止损 '+g.stop+' / 同秒不明 '+g.ambiguous+' / 超时 '+g.timeout+' · 止损占比 '+(g.scenarioCount?fmt(100*g.stop/g.scenarioCount,1)+'%':'—')+' · MFE '+metric(g.mfeSum,g.excursionCount)+' / MAE '+metric(g.maeSum,g.excursionCount)+' · 终点净方向变化 '+metric(g.horizonNetSum,g.excursionCount);})].join('\n\n'));
        const paired=edgeAuditInfo?.tenMinute;
        const names={trend3:'3分钟趋势同向',trend5:'5分钟趋势同向',flow:'三个10秒资金窗同向',volume:'相对成交额≥1',book:'盘口同向',risk:'未标记减速/背离/反向/急涨跌',score:'原评分≥70',composite:'原七项全部符合',spotLink:'现货60秒价格同向',oiRise:'低频OI增加（非固定10分钟）',liquidationBuy:'60秒内最近爆仓快照为BUY',fundingPositive:'资金费率为正',basisPositive:'合约价高于同名现货报价',fullData:'十二项数据均可用（非方向确认）'};
        const desc=g=>{if(!g)return '—';const n=g.settled||0,k=g.earlyKnown||0;return '已结算 '+n+' / 无效 '+g.invalid+' · 10分钟净均值 '+(n?fmt(g.ten.netSum*100/n,3)+'%':'—')+' · 止损 '+(n?fmt(g.ten.stop*100/n,1)+'%':'—')+' · 前10秒反向 '+(k?fmt(g.earlyOpposite*100/k,1)+'%':'—')+' · 缺盘口 '+g.bookMissing;};
        cohortPanel.hidden=!paired?.factors?.length;
        if(!cohortPanel.hidden)set(cohortText,[extendedInfo?'新增数据采集：'+(extendedInfo.enabled?'已启用':'关闭')+' · 现货连接 '+(extendedInfo.spotConnected?'已连接':'等待')+' · 爆仓连接 '+(extendedInfo.liquidationConnected?'已连接':'等待')+' · 当前覆盖（合约数）：现货报价 '+(extendedInfo.coverage?.spot??0)+' / OI '+(extendedInfo.coverage?.oi??0)+' / 最近爆仓快照 '+(extendedInfo.coverage?.liquidation??0)+' / 资金费率 '+(extendedInfo.coverage?.funding??0)+' · OI累计采样 '+(extendedInfo.oiOK??0)+(extendedInfo.oiError?' · OI异常 '+extendedInfo.oiError:''):'新增数据采集：当前版本未提供状态','新增五项为描述性分组，不是独立方向投票；OI轮询覆盖有限，爆仓流为采样快照，缺失不视为零；正资金费率及正价差不代表看多。','相同模拟样本可进入多个分组，不可把组数相加。分组只使用信号出现前的资料，不改变原筛选、评分或信号。成本为假设，缺盘口价差未计入，非真实成交。','结算规则：仅历史研究，等待真实成交序列覆盖结束时刻；起始最多等待5秒，结算宽限90秒，终点使用前10秒内最后真实成交（不是实时成交价）。','累计启动 '+(paired.groups?.all?.started??0)+' · 已结算 '+(paired.groups?.all?.settled??0)+' · 待结算 '+paired.pending+' · 等待数据 '+(paired.waitingData??0)+' · 延迟后结算 '+(paired.recovered??0)+' · 延后起点 '+(paired.delayedEntry??0)+' · 使用较早终点报价 '+(paired.relaxedEndpoint??0),'无效原因：'+(Object.entries(paired.invalidReasons||{}).map(([k,v])=>k+' '+v).join(' / ')||'暂无'),...paired.factors.map(k=>(names[k]||k)+'\n符合：'+desc(paired.groups?.[k+'Yes'])+'\n不符合：'+desc(paired.groups?.[k+'No'])+'\n数据不足：'+desc(paired.groups?.[k+'Unknown']))].join('\n\n'));
        if(paired){
            const pct=(x,n)=>n?fmt(x*100/n,3)+'%':'—', row=(label,g)=>g?label+' '+g.settled+'组 · 1分钟净均值 '+pct(g.one.netSum,g.settled)+' / 10分钟 '+pct(g.ten.netSum,g.settled)+' · 10分钟止损 '+(g.settled?fmt(100*g.ten.stop/g.settled,1)+'%':'—'):'';
            const all=paired.groups?.all;
            set(edgeNote,edgeNote.textContent+' | V9 影子研究（仅历史汇总，非实时下单） · 启动 '+new Date(paired.startedAt).toLocaleString()+' · 等待结算 '+paired.pending+'（等待数据 '+(paired.waitingData??0)+'） · 延迟后结算 '+(paired.recovered??0)+' · 无效 '+(all?.invalid??0)+' · '+row('全部配对',all)+' · '+row('低振幅/原模型较强',paired.groups?.lowStrong)+' · '+row('高振幅/原模型较强',paired.groups?.highStrong)+' · 缺盘口估算 '+(all?.bookMissing??0)+' · 假设费用/滑点及可用价差，非真实成交；重启清零');
        }
        const ordered=shownLive.slice().sort((a,b)=>(b.row.edge.quality?.score??-1)-(a.row.edge.quality?.score??-1)||Number(b.row.edge.strength==='较强')-Number(a.row.edge.strength==='较强')||b.row.edge.weight-a.row.edge.weight||a.row.symbol.localeCompare(b.row.symbol));
        renderEdgeCards([...ordered,...shownHistory],now,reviewedOnly?'暂无完成多周期数据复核且盘口新鲜的观察；关闭筛选可继续查看待复核记录。':(edgeQuery||edgeExchange==='coin')?'当前展示的观察记录中无匹配合约':ok?'当前无符合价格活跃度且方向有效的实时观察。':'尚未收到有效观察，等待新鲜行情。');
    }
    function observationText(o){if(!o)return '';const d=o.direction==='up'?'多向':'空向';return o.state==='paused'?'已确认观察暂停 · '+o.reason:o.state==='review'?'二级 '+d+'复核 '+o.count+'/4'+(o.paused?' · 暂停':''):'一级 '+d+'候选 · 观察分上限 '+o.score+'/100';}
    let dailyInfo=null,dailyRows=new Map(), volumeInfo={at:0,count:0,error:''}, data = new Map(), last = 0, serverAt = 0, busy = false, queued = false, health = '', transport = '', lastOrder = '', error = '', nextPoll = 0, request = null, snapshotRtt = Infinity, failures = 0; const lastQuotes = new Map(), lastFlows = new Map();
    let foregroundReady=false,wasVisible=false,visibilityEpoch=0;
    function usable() { return foregroundReady && visible() && !!last && performance.now() - last + snapshotRtt < 2000; }
    let fallbackNotice='', lastPacketAt=0;
    function snapshotAge(d,elapsed){const age=Number.isFinite(d.pageBuiltAt)?Math.max(0,d.pageBuiltAt-d.serverAt):Infinity;return elapsed+age;}
    function activePaper(x) { var _a; return usable() && (x === null || x === void 0 ? void 0 : x.fresh) && (x === null || x === void 0 ? void 0 : x.bookFresh) && ((_a = x.paper) === null || _a === void 0 ? void 0 : _a.state) === 'active' ? x.paper : null; }
    const dailyCurrent=()=>dailyInfo&&dailyInfo.day===new Date(Date.now()+28800000).toISOString().slice(0,10)?dailyInfo:null;
    window.__v9UResearch = { setView:(view,query,exchange)=>{marketView=view;edgeQuery=query||'';edgeExchange=exchange||'all';queue();}, dailyInfo:dailyCurrent, daily:s=>dailyCurrent()?dailyRows.get(s)||null:null, catalog: () => data.size ? [...data.values()] : null, paper: s => activePaper(data.get(s)), turnover: s => data.get(s)?.quoteVolume24h??null, turnoverInfo:()=>volumeInfo };
    function notify() { const list = [...data.values()], key = list.map(x => x.symbol).sort().join('|') + '#' + list.filter(x => activePaper(x)).map(x => x.symbol + ':' + x.paper.at).sort().join('|')+'#'+volumeInfo.at+'#'+(dailyCurrent()?dailyInfo.day+':'+dailyInfo.rows.map(x=>x.symbol+':'+x.count).join('|')+':'+dailyInfo.error:'no-day'); if (key !== lastOrder) {
        lastOrder = key;
        window.dispatchEvent(new Event('v9-u-research-order'));
    } }
    const mounted = new WeakMap();
    function attach(row) { let f = mounted.get(row); if (f && f.box.isConnected)
        return f; const side = row.querySelector('.market-side'); if (!side)
        return null; const q = create('div', 'v9-all-quote'), qv = create('span'), qa = create('small'), vol = create('small'); vol.style.minHeight='0'; q.append(qv, qa, vol); side.append(q); const box = create('div', 'v9-all-flow'), headline = create('p'), entry = create('p'), exit = create('p'), why = create('p'), evidence = create('p', 'v9-all-evidence'), bounds = create('p', 'v9-all-evidence'), rows = []; headline.style.fontWeight = '700'; box.append(headline, entry, exit); for (const seconds of [180, 300, 600]) {
        const label = create('div', 'v9-flow-label'), buy = create('span'), sell = create('span'), track = create('div', 'v9-flow-track'), b = create('span', 'v9-buy'), s = create('span', 'v9-sell');
        buy.style.color = '#16a34a';
        sell.style.color = '#dc2626';
        const period=create('span', '', seconds / 60 + '分钟'); label.append(period, buy, sell);
        track.append(b, s);
        box.append(label, track);
        rows.push({ seconds, period, buy, sell, b, s });
    } box.append(why, evidence, bounds); row.append(box); f = { box, qv, qa, vol, headline, entry, exit, why, evidence, bounds, rows }; mounted.set(row, f); return f; }
    function draw() {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k;
        queued = false;
        const isUsable = usable();
        drawEdge(isUsable);
        const cards=marketView==='realtime'?[]:[...root.querySelectorAll('.market-row[data-row]')];
        // Attach once, then read layout in a single batch before changing text.
        const newCards=new Set();for(const row of cards){if(!mounted.get(row)?.box.isConnected){attach(row);newCards.add(row);}}
        const viewport=window.innerHeight||800;
        const visibleCards=cards.filter(row=>{const b=row.getBoundingClientRect();return newCards.has(row)||(b.bottom>=-viewport&&b.top<=2*viewport)||row.classList.contains('v9-paper-up')||row.classList.contains('v9-paper-down')||!!activePaper(data.get(row.dataset.row));});
        for (const row of visibleCards) {
            const f = attach(row);
            if (!f)
                continue;
            const st = data.get(row.dataset.row), p = isUsable && st && st.detail && st.fresh && st.bookFresh ? st.paper : null, active = (p === null || p === void 0 ? void 0 : p.state) === 'active';
            const isBuy = (p === null || p === void 0 ? void 0 : p.direction) === 'up';
            row.classList.toggle('v9-paper-up', !!active && isBuy);
            row.classList.toggle('v9-paper-down', !!active && !isBuy);
            const symbol = row.dataset.row;
            const observation=isUsable&&st?.detail?st.observation:null;
            const historical=dailyCurrent()?dailyRows.get(symbol):null, hp=historical?.lastPlan && historical.lastPlan.at===historical.lastAt ? historical.lastPlan : null;
            const historyText=historical?'今日确认 '+historical.count+' 次 · 最近 '+(historical.lastDirection==='up'?'多向':'空向')+' '+new Date(historical.lastAt).toLocaleTimeString('zh-CN',{hour12:false,timeZone:'Asia/Shanghai'})+'（历史）':'';
            let q = null;
            if (isUsable && st && st.detail) {
                if (st.price > 0) q = {value:st.price, label:'最新成交', at:st.priceAt || serverAt};
                else if (st.mid > 0) q = {value:st.mid, label:'盘口中间价', at:st.priceAt || serverAt};
                else if (st.mark > 0) q = {value:st.mark, label:'标记价（非成交价）', at:st.markAt || serverAt};
                else if (st.restPrice > 0 && st.restPriceAt > 0) q = {value:st.restPrice,label:'REST备用报价（非实时信号）',at:st.restPriceAt};
                else if(st.lastObservedPrice>0&&st.lastObservedPriceAt>0)q={value:st.lastObservedPrice,label:'历史成交价 · 非实时',at:st.lastObservedPriceAt};
                if(q) lastQuotes.set(symbol,q);
            }
            const saved = q || lastQuotes.get(symbol);
            const legacy = row.querySelector('.market-price');
            set(f.qv, saved ? price(saved.value) : legacy && legacy.textContent !== '—' ? legacy.textContent : '—');
            set(f.qa, saved ? (q ? q.label : '上次报价 · 已过期') + ' · ' + new Date(saved.at).toLocaleTimeString('zh-CN',{hour12:false}) : legacy && legacy.textContent !== '—' ? '旧版参考价 · 未验证' : '尚无报价 · 等待连接');
            const turnover=st?.quoteVolume24h;
            set(f.vol,Number.isFinite(turnover)?'24h额 '+amount(turnover)+' '+(st.quoteUnit||'')+(Date.now()-volumeInfo.at>180000?'（旧）':''):'24h额 待更新');
            const storedFlow=st&&st.detail&&st.tradeFlow;const flow=storedFlow?(isUsable?storedFlow:{...storedFlow,state:'historical'}):null; const w30=flow&&flow.windows.find(w=>w.seconds===180);
            const flowLabel=w30&&w30.count>0&&Number.isFinite(w30.buyShare)?(flow.state==='live'?'':'历史 · ')+(w30.state==='partial'?'3分钟积累中 · ':'3分钟')+(w30.buyShare>=.6?'资金偏买':w30.buyShare<=.4?'资金偏卖':'资金均衡'):'';
            set(f.headline, active ? (isBuy ? '模拟多向已确认' : '模拟空向已确认') + ' · 模拟强度 ' + p.score + '/100' : !isUsable ? (flowLabel||'数据待更新')+' · 信号无效' : observation ? observationText(observation)+' · 非入场' : flowLabel ? flowLabel+' · 非进场信号' : st&&st.detail&&st.fresh ? '等待策略复核' : st&&st.detail&&st.connected ? '已连接 · 等待成交' : st&&!st.detail?'等待本行数据':'行情待连接');
            f.headline.style.color = active ? (isBuy ? '#16a34a' : '#dc2626') : observation?.state==='candidate'?'#b45309':observation?.state==='review'?'#2563eb':'#888';
            set(f.entry, active ? '模拟入场 ' + price(p.entry) + ' · 持仓 ' + p.hold + '秒 / 剩 ' + p.remaining + '秒' : hp ? '历史模拟入场 '+price(hp.entry)+' · 非当前信号' : historyText || '模拟入场：今日暂无已记录确认');
            set(f.exit, active ? '模拟止盈 ' + price(p.target) + ' · 止损 ' + price(p.stop) : hp ? '历史止盈 '+price(hp.target)+' / 止损 '+price(hp.stop) : historical ? '旧记录无计划价格 · 不补造' : '模拟止盈 / 止损：待复核');
            set(f.why, active ? '模拟研究 · 规则分非胜率 · 假设成本 ' + fmt(p.costPct, 3) + '%' : !isUsable ? '页面快照过期 · 不代表币安断线 · 旧信号不可用' : observation?.reason || (st?.detail&&st.paper?.reason?.includes('成交传输延迟')?st.paper.reason+(Number.isFinite(st.feedLagMs)?' · 接收 '+Math.round(st.feedLagMs)+'ms':'')+(Number.isFinite(st.publishLagMs)?' · 发布 '+Math.round(st.publishLagMs)+'ms':''):'') || (st && st.detail && st.paper && st.paper.reason) || '等待新鲜成交与盘口 · 不生成计划');
            set(f.evidence, active ? '依据：30秒主动买占 ' + fmt(((_c = p.metrics) === null || _c === void 0 ? void 0 : _c.buyShare) * 100, 1) + '% · 成交量倍率 ' + fmt((_d = p.metrics) === null || _d === void 0 ? void 0 : _d.rel, 2) + ' · 买一卖一失衡 ' + fmt(((_e = p.metrics) === null || _e === void 0 ? void 0 : _e.bookImb) * 100, 1) + '% · 资金差 ' + amount(Math.abs((_f = p.metrics) === null || _f === void 0 ? void 0 : _f.cvd)) + ' ' + (((_g = p.metrics) === null || _g === void 0 ? void 0 : _g.cvd) >= 0 ? '偏买' : '偏卖') + ' · 资金加速度 ' + fmt((_h = p.metrics) === null || _h === void 0 ? void 0 : _h.accel, 2) : historical ? historyText+(historical.lastEnd?' · '+(historical.lastEnd.status==='invalid'?'失效':'结束')+' · '+historical.lastEnd.reason:' · 当前有效性另行判断') : '');
            set(f.bounds, active ? '过去60秒成交区间 ' + price(p.observedLow) + ' — ' + price(p.observedHigh) + '（仅历史参考，不能判断涨跌终点）' : flow&&flow.at ? '资金统计截至 '+new Date(flow.at).toLocaleTimeString('zh-CN',{hour12:false})+' · '+(flow.state==='live'?'实时窗口':'历史窗口，非实时信号') : '等待真实成交样本');
            for (const r of f.rows) {
                let w=flow&&flow.windows.find(x=>x.seconds===r.seconds);
                const flowKey=symbol+':'+r.seconds;
                const hasData=!!(w&&(w.state==='ready'||w.state==='partial'));
                const isNew=!!(hasData&&flow.state==='live');
                if(hasData)lastFlows.set(flowKey,w);else w=lastFlows.get(flowKey);
                set(r.period,r.seconds/60+'分钟'+(w&&w.state==='partial'?' '+w.coverageSeconds+'/'+r.seconds+'秒':''));
                const oldLabel=isNew?(w.state==='partial'?'（积累）':''):'（历史）';
                const ok = w && (w.state==='ready'||w.state==='partial') && Number.isFinite(w.buyShare), share = ok ? Math.max(0, Math.min(1, w.buyShare)) : 0;
                const zero = (w === null || w === void 0 ? void 0 : w.state) === 'ready' && w.count === 0;
                set(r.buy, ok ? '买 ' + amount(w.buy) + ' ' + (st && st.quoteUnit || '') + ' ' + fmt(share * 100, 1) + '%' + oldLabel : zero ? '买 0 · 无成交' + oldLabel : '买 暂无样本');
                set(r.sell, ok ? '卖 ' + amount(w.sell) + ' ' + (st && st.quoteUnit || '') + ' ' + fmt((1 - share) * 100, 1) + '%' + oldLabel : zero ? '卖 0 · 无成交' + oldLabel : '卖 暂无样本');
                r.b.style.width = ok ? share * 100 + '%' : '0%'; r.b.style.opacity = r.s.style.opacity = isNew ? '1' : '.4';
                r.s.style.width = ok ? (1 - share) * 100 + '%' : '0%';
            }
        }
        const observations=[...data.values()].filter(x=>x.observation).sort((a,b)=>Number(b.observation.state!=='candidate')-Number(a.observation.state!=='candidate')||(b.observation.score||0)-(a.observation.score||0)||a.symbol.localeCompare(b.symbol));
        const currentSymbols=new Set(observations.map(x=>x.symbol)),displayNow=performance.now();
        if(isUsable){for(const x of observations)recentObservations.set(x.symbol,{o:x.observation,until:displayNow+10000});}
        for(const [symbol,x] of recentObservations)if(x.until<displayNow)recentObservations.delete(symbol);
        const recentLines=[...recentObservations].filter(([symbol])=>!currentSymbols.has(symbol)).slice(0,8).map(([symbol,x])=>symbol+' · 上次观察已结束 · 非当前信号');
        set(monitorTitle,isUsable?'一级候选 '+(auditInfo.candidates??0)+' · 二级复核 '+(auditInfo.reviewing??0)+' · 三级确认 '+(auditInfo.activeCount??0)+' · 暂停 '+(auditInfo.paused??0):'信号观察 · 数据待更新');
        const lines=isUsable?[...observations.slice(0,24).map(x=>x.symbol+' '+observationText(x.observation)+' · '+x.observation.reason),...recentLines]:['数据待更新 · 所有观察暂不可用'];set(monitorList,lines.length?lines.join('\n'):'暂无候选，等待真实条件满足');
        set(monitorEnds,(auditInfo.recentEnds||[]).slice(0,10).map(x=>x.symbol+' · '+(x.status==='invalid'?'失效':'结束')+' · '+Math.round(x.durationMs/1000)+'秒 · '+x.reason).join('\n')||'本进程暂无结束记录');monitorEnds.style.whiteSpace='pre-line';
        set(status, (isUsable ? health + ' · ' + transport : '页面快照待更新 · 已隐藏过期信号' + (last ? ' · 上次快照 '+Math.floor((performance.now()-last)/1000)+'秒前' : ' · 尚未收到快照') + (busy?' · 正在请求':!foregroundReady&&last?' · 恢复后待重新确认':'')) + (error ? ' · '+error : '') + (fallbackNotice?' · '+fallbackNotice:'') + (!isUsable&&last?' · 上次后台诊断（历史）：'+health:'') + ' · 模拟研究');
    }
    function queue() { if (!queued) {
        queued = true;
        requestAnimationFrame(draw);
    } }
    new MutationObserver(queue).observe(root, { childList: true });
    function accept(d, t, elapsed) { var _a, _b, _c, _d, _e, _f, _g, _h; if (!d || !Array.isArray(d.venues) || !Number.isFinite(d.serverAt))
        throw Error('invalid'); if(d.serverAt<serverAt)return;lastPacketAt=performance.now();if(d.serverAt!==serverAt||!last||!foregroundReady){serverAt=d.serverAt;last=lastPacketAt;snapshotRtt=snapshotAge(d,elapsed);foregroundReady=true;const updated=$('updated');if(updated)set(updated,new Date(serverAt).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}));}
        const map=new Map();for(const v of d.venues){for(const pair of v.catalogSymbols||[])map.set(pair[0],{symbol:pair[0],quoteUnit:pair[1],quoteVolume24h:pair[2]??null,detail:false});for(const x of v.symbols||[])map.set(x.symbol,{...x,detail:true});}data=map; edgeInfo=d.edgeInfo||{count:0}; edgeAuditInfo=d.edgeAudit||null; extendedInfo=d.extendedResearch||null; auditInfo={...d.paperAudit,activeCount:d.activeCount}; dailyInfo=d.dailySignals&&Array.isArray(d.dailySignals.rows)?d.dailySignals:null;dailyRows=new Map((dailyInfo?.rows||[]).map(x=>[x.symbol,x])); volumeInfo=d.volume24h||{at:0,count:0,error:''}; const lag = (_a = d.transport) === null || _a === void 0 ? void 0 : _a.eventLag; health = (d.timeSync ? (d.timeSync.ready ? '校时偏差 '+d.timeSync.offsetMs+'ms · 往返 '+d.timeSync.rttMs+'ms · ' : '校时未就绪 '+(d.timeSync.error||'')+' · ') : '') + '加密U本位 ' + d.total + ' 合约 · 排除非加密/未分类 '+d.venues.reduce((n,v)=>n+(v.excluded||0),0)+' · 成交已连接 ' + ((_b = d.connectedCount) !== null && _b !== void 0 ? _b : 0) + '/' + d.total + ' · 报价 ' + ((_c = d.quoteCount) !== null && _c !== void 0 ? _c : 0) + '/' + d.total + ' · 2秒内成交 ' + d.scanned + ' · ' + d.warmed + ' 短窗就绪 · ' + d.activeCount + ' 有效模拟 · 本进程累计确认 '+(d.paperAudit?.confirmed??'—')+' · 失效 '+(d.paperAudit?.invalid??'—')+' · 结束 '+(d.paperAudit?.completed??'—')+(d.paperAudit?.last?' · 最近确认 '+d.paperAudit.last.symbol+' '+new Date(d.paperAudit.last.at).toLocaleTimeString('zh-CN',{hour12:false}):'')+' · 候选盘口 ' + (((_g = (_f = (_e = (_d = d.transport) === null || _d === void 0 ? void 0 : _d.diagnostics) === null || _e === void 0 ? void 0 : _e.channels) === null || _f === void 0 ? void 0 : _f.public) === null || _g === void 0 ? void 0 : _g.state) || '—') + ' · 校时后成交延迟 P95 ' + fmt(lag === null || lag === void 0 ? void 0 : lag.p95, 0) + 'ms · 交易所发布P95 '+fmt(d.transport?.publishLagP95,0)+'ms · 连接组 '+(d.transport?.diagnostics?.openGroups??'—')+'/'+(d.transport?.diagnostics?.totalGroups??'—')+' · 成交补查 '+(d.transport?.diagnostics?.repairPending??0)+' / 已补齐 '+(d.transport?.diagnostics?.repairOK??0)+' / 失败 '+(d.transport?.diagnostics?.repairFailed??0)+' · 成交流断线 '+(d.transport?.diagnostics?.reconnectCount??'—')+' · 重叠切换 '+(d.transport?.diagnostics?.handoffCount??'—')+' · 切换失败 '+(d.transport?.diagnostics?.shadowFailures??'—')+' · 最近断线 '+(d.transport?.diagnostics?.lastDisconnect||'无')+' · 事件循环延迟 '+fmt(d.transport?.diagnostics?.loopDelayMs,0)+'ms · 计算 ' + fmt((_h = d.transport) === null || _h === void 0 ? void 0 : _h.processingMs, 0) + 'ms' + (d.venues.some(v => v.error) ? ' · 目录异常 '+d.venues.filter(v=>v.error).map(v=>String(v.error).slice(0,80)).join('；') : ''); if(d.paperAudit?.stages){health+=' · 主要未确认原因 '+Object.entries(d.paperAudit.stages).filter(([k])=>k!=='有效模拟').sort((a,b)=>b[1]-a[1]).slice(0,4).map(([k,v])=>k+' '+v+'只').join(' / ');} transport = t; error = ''; fallbackNotice=d.fallback?.error?'备用REST报价失败（不代表成交流断线）：'+d.fallback.error:''; notify(); queue(); }
    const visible = () => !document.hidden && document.body.dataset.proView === 'market';
    function close(){if(request)request.abort();}
    function wantedSymbols(){
        const tracked=[...edgeRecords.values()].sort((a,b)=>Number(b.state==='live')-Number(a.state==='live')||b.seen-a.seen).slice(0,12).map(r=>r.row.symbol);
        if(marketView==='realtime')return tracked;
        const rows=[...root.querySelectorAll('.market-row[data-row]')],h=window.innerHeight||800;
        const visible=rows.filter(r=>{const b=r.getBoundingClientRect();return b.bottom>=-h&&b.top<=h*2;});
        const cardSymbols=(visible.length?visible:rows.slice(0,24)).map(r=>r.dataset.row);
        return [...new Set([...cardSymbols.slice(0,36),...tracked,...cardSymbols])].slice(0,48);
    }
    async function poll(){
        if(busy||!visible()||performance.now()<nextPoll)return;
        busy=true;const started=performance.now(),epoch=visibilityEpoch;nextPoll=started+900;
        const c=new AbortController();request=c;let timedOut=false;const timer=setTimeout(()=>{timedOut=true;c.abort();},4000);
        try{
            const url='/api/pro2/extreme-signals?view=page&mode='+(marketView==='realtime'?'realtime':'market')+'&symbols='+encodeURIComponent(wantedSymbols().join(','));
            const r=await fetch(url,{cache:'no-store',signal:c.signal,credentials:'same-origin'});
            if(r.status===401){window.location.replace('/login');return;}
            if(!r.ok)throw Error('HTTP '+r.status);
            const d=await r.json(),elapsed=performance.now()-started;if(!visible()||epoch!==visibilityEpoch)return;
            accept(d,'轻量行情 · 页面往返 '+Math.round(elapsed)+'ms',elapsed);
            failures=0;if(snapshotAge(d,elapsed)>=2000){error='页面响应 '+Math.round(elapsed)+'ms · 快照非实时，等待新鲜行情';nextPoll=Math.max(started+900,performance.now()+250);}
        }catch(e){if(visible()&&epoch===visibilityEpoch){failures++;nextPoll=performance.now()+Math.min(1500,300*2**Math.min(failures,3));error=timedOut?'页面请求超时（4秒）· 自动重试':'页面请求失败 · '+String(e.message||e).slice(0,80);}}
        finally{busy=false;request=null;clearTimeout(timer);queue();}
    }
    let previousUsable=false,lastStalePaint=0;
    function tick(){const showing=visible();if(showing!==wasVisible){wasVisible=showing;visibilityEpoch++;foregroundReady=false;previousUsable=false;nextPoll=0;if(!showing)close();notify();queue();}if(!showing)return;void poll();const ok=usable();if(ok!==previousUsable){previousUsable=ok;notify();queue();}else if(!ok&&performance.now()-lastStalePaint>=1000){lastStalePaint=performance.now();queue();}}
    setInterval(tick,250);
    setInterval(()=>{if(visible()&&marketView==='realtime'){void readMtfCache();autoMtf();queue();}},2000);
    document.addEventListener('visibilitychange',()=>{if(visible()){nextPoll=0;}tick();});
    window.addEventListener('online',()=>{nextPoll=0;tick();});
    window.addEventListener('pagehide',()=>{foregroundReady=false;wasVisible=false;visibilityEpoch++;close();});
    window.addEventListener('pageshow',()=>{nextPoll=0;tick();});
    window.addEventListener('scroll',()=>{if(visible()){void poll();queue();}},{passive:true,capture:true});
    tick();
})();
