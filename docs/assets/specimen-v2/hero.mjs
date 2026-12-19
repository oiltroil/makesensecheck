const host=document.querySelector('.spec3');const ui=host.parentElement.querySelector('.spec3-tools'),img=host.querySelector('img'),canvas=host.querySelector('canvas'),help=document.getElementById('spec3-help');
const TAU=Math.PI*2, STEP=TAU/16, reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
let angle=0, goal=0, tilt=0, tiltGoal=0, active=null, prev=0, af=0, frame=0, paint3d=null, inView=true, lastTime=0;
const cache=new Map();const path=n=>new URL('./turn/'+String((n+16)%16).padStart(2,'0')+'.webp',import.meta.url).href;
function prime(n){n=(n+16)%16;if(!cache.has(n)){const im=new Image();im.src=path(n);cache.set(n,im);}return cache.get(n);}
function showFrame(){const idx=((Math.round(angle/STEP)%16)+16)%16;frame=idx;const wanted=prime(idx);const use=()=>{if(!paint3d&&idx===frame)img.src=wanted.src;};if(wanted.complete&&wanted.naturalWidth)use();else wanted.onload=use;prime(idx-1);prime(idx+1);}
function setMode(mode){host.dataset.mode=mode;help.textContent=mode==='frames'?'Ракурсы модели':mode==='live'?'Потяните, чтобы повернуть':'Загружаем 3D…';}
function offline(){paint3d=null;canvas.hidden=true;img.hidden=false;setMode('frames');showFrame();}
function tick(t){af=0;if(!inView||document.hidden)return;const dt=Math.min(.06,(t-(lastTime||t-16))/1000);lastTime=t;
 const k=reduced||active?1:1-Math.exp(-dt*17);
 angle+=k*(goal-angle);tilt+=k*(tiltGoal-tilt);const still=Math.abs(goal-angle)<.001&&Math.abs(tiltGoal-tilt)<.001;if(still){angle=goal;tilt=tiltGoal;}
 if(paint3d){try{if(paint3d(angle,tilt)){canvas.hidden=false;img.hidden=true;setMode('live');}}catch(e){offline();}}
 else showFrame();if(!still)requestDraw();}
function requestDraw(){if(!af&&inView&&!document.hidden)af=requestAnimationFrame(tick);}
function move(dir){goal+=dir*STEP;requestDraw();}
function reset(){goal=Math.round(angle/TAU)*TAU;tiltGoal=0;requestDraw();}
ui.hidden=false;ui.querySelectorAll('button').forEach(b=>b.onclick=()=>b.dataset.specAction==='reset'?reset():move(b.dataset.specAction==='left'?-1:1));
host.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight','Home'].includes(e.key)){e.preventDefault();e.key==='Home'?reset():move(e.key==='ArrowLeft'?-1:1);}});
host.addEventListener('pointerdown',e=>{if(!e.isPrimary||e.button!==0)return;active={id:e.pointerId,x:e.clientX,y:e.clientY,a:goal,b:tiltGoal,drag:false};if(e.pointerType==='mouse')host.setPointerCapture(e.pointerId);});
host.addEventListener('pointermove',e=>{if(!active||active.id!==e.pointerId)return;const dx=e.clientX-active.x,dy=e.clientY-active.y;
 if(!active.drag){if(Math.max(Math.abs(dx),Math.abs(dy))<5)return;if(e.pointerType!=='mouse'&&Math.abs(dy)>Math.abs(dx)){active=null;return;}active.drag=true;host.dataset.grabbing='';host.setPointerCapture(e.pointerId);}
 goal=active.a-dx*TAU/Math.max(260,host.clientWidth);if(paint3d&&e.pointerType==='mouse')tiltGoal=Math.max(-.12,Math.min(.62,active.b+dy*.005));requestDraw();});
function end(e){if(!active||active.id!==e.pointerId)return;if(host.hasPointerCapture(e.pointerId))host.releasePointerCapture(e.pointerId);active=null;delete host.dataset.grabbing;requestDraw();}
for(const type of ['pointerup','pointercancel','lostpointercapture'])host.addEventListener(type,end);
const ro=new ResizeObserver(requestDraw);ro.observe(host);
new IntersectionObserver(es=>{inView=es.some(e=>e.isIntersecting);lastTime=0;if(inView)requestDraw();}).observe(host);
document.addEventListener('visibilitychange',()=>{lastTime=0;requestDraw();});
(async()=>{try{setMode('loading');const lib=await import('./renderer.mjs');paint3d=await lib.makeView(canvas,host,offline);requestDraw();}catch(e){offline();}})();
