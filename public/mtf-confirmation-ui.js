(() => {
'use strict';
if(document.documentElement.dataset.proAdmin!=='1')return;
const root=document.getElementById('markets'),tabs=document.getElementById('tabs');
if(!root||!tabs)return;
const make=(tag,text)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;return e;};
const tab=make('button','多周期确认');tab.type='button';tab.dataset.filter='mtf';tabs.append(tab);
const panel=make('section');panel.id='v9-mtf-panel';
const style=make('style');style.textContent='#v9-mtf-panel{display:none;padding:12px;color:var(--text)}.market-panel[data-market-filter="mtf"] #v9-mtf-panel{display:block}.market-panel[data-market-filter="mtf"] #markets,.market-panel[data-market-filter="mtf"] .list-title,.market-panel[data-market-filter="mtf"] #more,.market-panel[data-market-filter="mtf"] .list-foot,.market-panel[data-market-filter="mtf"] #v9-observation-panel{display:none!important}#v9-mtf-panel .mtf-card{border:1px solid var(--border,#ddd);border-radius:8px;padding:12px;margin-top:12px;line-height:1.6;overflow-wrap:anywhere}#v9-mtf-panel .mtf-controls{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}#v9-mtf-panel input,#v9-mtf-panel select,#v9-mtf-panel button{font:inherit;padding:8px;max-width:100%;border:1px solid var(--border,#ddd);border-radius:5px;background:var(--paper,#fff);color:var(--text,#111)}#v9-mtf-panel .mtf-prices{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}#v9-mtf-panel .mtf-prices div{border:1px solid #8883;padding:5px;border-radius:5px}#v9-mtf-panel .mtf-prices b{display:block;overflow-wrap:anywhere}';
document.head.append(style);
const title=make('h3','多周期信号确认 · 模拟研究'),note=make('p','仅管理员 · 按需检查一只币安合约 · 5m/15m + 1H/4H 已收盘K线，不自动扫描或交易。');
const controls=make('div');controls.className='mtf-controls';
const symbol=make('input');symbol.value='BTCUSDT';symbol.placeholder='币安合约代码';symbol.maxLength=30;symbol.setAttribute('aria-label','合约代码');
const period=make('select');period.setAttribute('aria-label','主图周期');for(const p of ['15m','5m']){const opt=make('option',p==='15m'?'15分钟':'5分钟');opt.value=p;period.append(opt);}
const run=make('button','检查历史情景');run.type='button';controls.append(symbol,period,run);
const result=make('div','尚未检查');result.setAttribute('aria-live','polite');result.className='mtf-card';
panel.append(title,note,controls,result);root.before(panel);
const num=(x,d=3)=>Number.isFinite(x)?Number(x.toPrecision(8)).toString():'—';
const pct=x=>Number.isFinite(x)?(x*100).toFixed(3)+'%':'—';
let busy=false;
function line(t){result.append(make('div',t));}
function render(x){
  result.replaceChildren();const heading=make('strong',x.symbol+' · '+x.period+' · '+(x.status==='research_match'?'历史研究条件匹配':'历史研究条件未匹配'));result.append(heading);
  line('已收盘截至 '+new Date(x.closedAt).toLocaleString('zh-CN',{hour12:false})+' · 非实时入场确认');
  line('1H趋势 '+(x.direction==='up'?'向上':x.direction==='down'?'向下':'无明确方向')+' · 4H额外过滤 '+(x.checks.four?'同向':'未同向')+' · 四项确认 '+x.count+'/4');
  const labels={trend:'Supertrend方向及价格位置',emaCross:'EMA9/21本根交叉（辅助）',momentum:'RSI9低/高位回转',macd:'MACD柱转向',macdZero:'MACD零轴位置（辅助）',band:'布林带价格位置',volatility:'带宽及ATR过滤',volumeVWAP:'成交量及VWAP',flowSame:'近3根主动成交差（辅助）'};
  for(const [k,v] of Object.entries(labels))line(v+'：'+(x.checks[k]?'满足':'未满足'));
  line('RSI '+num(x.values.rsi)+' · ATR '+num(x.values.atr)+' · ATR% '+pct(x.values.atrPct)+' · 成交量倍率 '+num(x.values.volume)+' · VWAP '+num(x.values.vwap));
  line('资金费率 '+pct(x.values.rate)+' · 周末 '+(x.environment.weekend?'是':'否')+' · 极端费率 '+(x.environment.extremeFunding===null?'未验证':x.environment.extremeFunding?'是':'否'));
  line('新闻、节假日、RSI背离未接入；因此不是九条完整确认。');
  if(x.reference){const prices=make('div');prices.className='mtf-prices';for(const [label,v] of [['模拟入场参考（收盘）',x.reference.entry],['模拟止盈参考',x.reference.target],['模拟止损参考',x.reference.stop]]){const cell=make('div');cell.append(make('small',label),make('b',num(v)));prices.append(cell);}result.append(prices);line('仅历史价格情景：目标2ATR / 止损1.5ATR；未跟踪实际持仓，最长60分钟仅为研究规则。');}
  else line('条件不足，不生成模拟价格情景。');
  line(x.notice);
}
run.addEventListener('click',async()=>{if(busy)return;busy=true;run.disabled=true;result.textContent='读取已收盘K线…';try{
 const query=new URLSearchParams({symbol:symbol.value.trim().toUpperCase(),period:period.value});const r=await fetch('/api/pro2/mtf-confirmation?'+query,{cache:'no-store',signal:AbortSignal.timeout(50000)});const x=await r.json();if(!r.ok)throw Error(x.error||'数据不可用');render(x);
}catch(e){result.textContent='研究数据不可用：'+String(e.message||e);}finally{busy=false;run.disabled=false;}});
for(const el of [symbol,period])el.addEventListener('change',()=>{if(!busy)result.textContent='参数已改变，请重新检查。';});
})();