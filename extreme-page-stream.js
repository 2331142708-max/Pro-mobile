// Read-only authenticated market transport.
'use strict';
let clients=0;
function pageSnapshot(snap,params){
 const wanted=new Set(String(params.get('symbols')||'').slice(0,4096).split(',').filter(Boolean).slice(0,48));
 const allRows=(snap.venues||[]).flatMap(v=>v.symbols||[]);
 const edgeRows=snap.hf1?[]:allRows.filter(x=>x.fresh&&x.edge&&x.edge.direction!=='neutral'&&x.edge.activity?.pass===true).sort((a,b)=>(b.edge.quality?.score??-1)-(a.edge.quality?.score??-1)||Number(b.edge.strength==='较强')-Number(a.edge.strength==='较强')||b.edge.weight-a.edge.weight||a.symbol.localeCompare(b.symbol));
 const edges=new Set(edgeRows.slice(0,12).map(x=>x.symbol));
 const venues=(snap.venues||[]).map(v=>{
  const rows=v.symbols||[];
  const observations=new Set(rows.filter(x=>x.observation).sort((a,b)=>Number(b.observation.state!=='candidate')-Number(a.observation.state!=='candidate')||(b.observation.score||0)-(a.observation.score||0)||a.symbol.localeCompare(b.symbol)).slice(0,24).map(x=>x.symbol));
  return {...v,catalogSymbols:rows.map(x=>[x.symbol,x.quoteUnit,x.quoteVolume24h==null?null:x.quoteVolume24h]),symbols:rows.filter((x,i)=>wanted.has(x.symbol)||edges.has(x.symbol)||observations.has(x.symbol)||(!wanted.size&&params.get('mode')!=='realtime'&&i<24)||(x.fresh&&x.bookFresh&&x.paper&&x.paper.state==='active'))};
 });
 return {...snap,venues:snap.hf1?venues.map(v=>({...v,symbols:v.symbols.map(x=>({...x,edge:null}))})):venues,signals:[],recent:[],pageMode:true,pageBuiltAt:Date.now(),edgeInfo:{count:edgeRows.length,displayed:edges.size}};
}
function serve(req,res,snapshot,authorize=()=>true){
 if(clients>=16){res.writeHead(503,{'Content-Type':'text/plain','Cache-Control':'no-store'});res.end('Busy');return;}
 clients++;let timer,expiry,closed=false,lastSent=0,blocked=0;
 function finish(){if(closed)return;closed=true;clients--;clearInterval(timer);clearTimeout(expiry);if(!res.destroyed&&!res.writableEnded)res.end();}
 res.once('close',finish);res.once('error',finish);req.once('aborted',finish);
 function send(){if(closed)return;try{
  if(!authorize()||res.destroyed||res.writableEnded){finish();return;}
  if(res.writableNeedDrain){if(!blocked)blocked=Date.now();if(Date.now()-blocked>5000)finish();return;}
  blocked=0;const d=snapshot();if(d.serverAt===lastSent)return;lastSent=d.serverAt;res.write('data: '+JSON.stringify(d)+'\n\n');
 }catch{finish();}}
 try{res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});if(res.flushHeaders)res.flushHeaders();send();if(!closed){timer=setInterval(send,1000);expiry=setTimeout(finish,60000);if(timer.unref)timer.unref();if(expiry.unref)expiry.unref();}}catch{finish();}
}
module.exports={serve,pageSnapshot};
