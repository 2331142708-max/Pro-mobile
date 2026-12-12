'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{bars,ema,rsi,evaluate}=require('./mtf-confirmation');
const now=Date.UTC(2026,11,12,12,3);
function fixture(minutes,n=150,slope=.05){
 const step=minutes*60000,end=Math.floor(now/step)*step;
 return Array.from({length:n+1},(_,i)=>{const t=end-(n-i)*step,c=100+slope*i;return [t,c,c+.5,c-.5,c,10,t+step-1,c*10,10,5,c*5];});
}
test('exclude unfinished candle and enforce continuous closed history',()=>{
 const a=fixture(15),x=bars(a,'15m',now);assert.equal(x.length,150);assert.equal(x.at(-1).end,Math.floor(now/900000)*900000);
 const missing=a.filter((_,i)=>i!==100);assert.throws(()=>bars(missing,'15m',now),/不连续/);
 assert.throws(()=>bars(a.slice(0,-2),'15m',now),/过期/);
});
test('ema and RSI constant-series invariants',()=>{assert.equal(ema([1,1,1],20).at(-1),1);assert.equal(rsi(Array.from({length:30},()=>({c:100})),9).at(-1),50);});
test('only closed data used and missing funding not fabricated',()=>{
 const x={symbol:'BTCUSDT',period:'15m',main:fixture(15),hour:fixture(60),four:fixture(240),now};
 const a=evaluate(x);x.main.at(-1)[4]=999999;const b=evaluate(x);
 assert.deepEqual(a,b);assert.equal(a.direction,'up');assert.equal(a.status,'waiting');assert.equal(a.reference,null);assert.equal(a.values.rate,null);assert.equal(a.environment.news,'未接入');
});
test('hour trend can be neutral and incomplete Kline refuses research',()=>{
 const x={symbol:'BTCUSDT',period:'5m',main:fixture(5,320),hour:fixture(60,150,0),four:fixture(240),now};
 assert.equal(evaluate(x).direction,'neutral');assert.equal(evaluate(x).reference,null);
 assert.throws(()=>evaluate({...x,four:[]}),/不连续/);
});
