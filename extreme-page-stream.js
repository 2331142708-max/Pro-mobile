// Read-only page stream. Called only after the existing endpoint authorization.
'use strict';
let clients=0;
function serve(req,res,snapshot){
 if(clients>=16){res.writeHead(503,{'Content-Type':'text/plain','Cache-Control':'no-store'});res.end('Busy');return;}
 clients++;let timer,expiry,closed=false;
 function finish(){if(closed)return;closed=true;clients--;clearInterval(timer);clearTimeout(expiry);if(!res.destroyed&&!res.writableEnded)res.end();}
 res.once('close',finish);res.once('error',finish);req.once('aborted',finish);
 function send(){if(closed)return;try{if(res.destroyed||res.writableEnded||res.writableNeedDrain){finish();return;}const frame='data: '+JSON.stringify(snapshot())+'\n\n';if(!res.write(frame))finish();}catch{finish();}}
 try{res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});res.flushHeaders?.();send();if(!closed){timer=setInterval(send,250);expiry=setTimeout(finish,10000);timer.unref?.();expiry.unref?.();}}catch{finish();}
}
module.exports={serve};
