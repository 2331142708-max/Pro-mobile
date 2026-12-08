(function(root){'use strict';
function locate(img){const {width:w,height:h,data:d}=img;if(w<140||h<90||w*h>600000)return null;const n=w*h,m=new Uint8Array(n),a=new Uint8Array(n),b=new Uint8Array(n),q=new Int32Array(n);for(let i=0;i<n;i++){const r=d[i*4],g=d[i*4+1],bl=d[i*4+2];m[i]=((r+g)/2-bl>8&&r-g>=-8&&r-g<35&&g-bl>3&&r+g+bl>420)?1:0;}
// Join tiny gaps in the filled area; do not merge distant UI elements.
for(let y=0;y<h;y++)for(let x=0;x<w;x++){let v=0;for(let k=Math.max(0,x-3);k<=Math.min(w-1,x+3);k++)v|=m[y*w+k];a[y*w+x]=v;}
for(let y=0;y<h;y++)for(let x=0;x<w;x++){let v=0;for(let k=Math.max(0,y-2);k<=Math.min(h-1,y+2);k++)v|=a[k*w+x];b[y*w+x]=v;}
let best=null;for(let i=0;i<n;i++){if(!b[i])continue;let hd=0,tl=1;q[0]=i;b[i]=0;let x0=w,x1=0,y0=h,y1=0,area=0;while(hd<tl){const j=q[hd++],x=j%w,y=Math.floor(j/w);if(m[j]){area++;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);}if(x>0&&b[j-1]){b[j-1]=0;q[tl++]=j-1;}if(x<w-1&&b[j+1]){b[j+1]=0;q[tl++]=j+1;}if(y>0&&b[j-w]){b[j-w]=0;q[tl++]=j-w;}if(y<h-1&&b[j+w]){b[j+w]=0;q[tl++]=j+w;}}
const ww=x1-x0+1,hh=y1-y0+1,fill=area/(ww*hh);if(ww<Math.max(105,w*.23)||hh<25||ww/hh<1.2||ww/hh>12||fill<.10||fill>.93||area<1000)continue;const score=area*ww/w;if(!best||score>best.score)best={x:x0,y:y0,w:ww,h:hh,score};}
if(!best)return null;const t=best;return {x:t.x,y:t.y,w:t.w,h:t.h};}
function candidates(img){const b=locate(img);if(!b)return [];const out=[];for(const up of [.12,.40,.72]){const x=Math.max(0,b.x-2),y=Math.max(0,Math.round(b.y-up*b.h)),r=Math.min(img.width,b.x+b.w+2),bottom=Math.min(img.height,b.y+b.h+Math.max(5,Math.round(b.h*.07)));if(r-x<100||bottom-y<45)continue;out.push({x,y,w:r-x,h:bottom-y});}return out;}
root.ProLocalAuto={locate,candidates};if(typeof module!=='undefined')module.exports=root.ProLocalAuto;
})(typeof window!=='undefined'?window:globalThis);
