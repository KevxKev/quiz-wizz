// Films the real game picture by picture: time stands still until the next picture is wanted, so nothing ever stutters.
// First used for the trailer (24 December 2026). GUIDE_SCALE: 0.6667 = 1280 × 720 (draft), 1 = full HD, 2 = 4K.
import { chromium } from "playwright-core"; import { LANG } from "./timeline.mjs";
export const SCALE=Number(process.env.GUIDE_SCALE??2/3),FPS=Number(process.env.GUIDE_FPS??30),W=Math.round(1920*SCALE/2)*2,H=Math.round(1080*SCALE/2)*2;
export const B=process.env.GUIDE_GAME??"http://localhost:4101",sleep=ms=>new Promise(r=>setTimeout(r,ms));
const init=()=>{
 try{localStorage.setItem("olympus-quality","high");localStorage.setItem("olympus-language",window.__LANG);sessionStorage.setItem("olympus-entered","1")}catch{}
 // one clock for everything: real at first, then moved by hand, picture by picture
 const N={now:performance.now.bind(performance),raf:requestAnimationFrame.bind(window),si:setInterval.bind(window),D:Date};
 const C=window.__C={manual:false,t:0,base:N.D.now()-N.now()};const now=()=>C.manual?C.t:N.now();
 performance.now=now;const D=class extends N.D{constructor(...a){a.length?super(...a):super(C.base+now())}static now(){return Math.round(C.base+now())}};window.Date=D;
 let id=1;const T=new Map,R=new Map;
 window.setTimeout=(f,ms=0,...a)=>{T.set(id,{at:now()+(+ms||0),f,a});return id++};window.setInterval=(f,ms=0,...a)=>{T.set(id,{at:now()+Math.max(1,+ms||0),f,a,every:Math.max(1,+ms||0)});return id++};
 window.clearTimeout=window.clearInterval=i=>{T.delete(i)};
 const pump=()=>{const t=now();for(const[k,x]of[...T].sort((a,b)=>a[1].at-b[1].at)){if(x.at<=t&&T.has(k)){if(x.every)x.at=Math.max(x.at+x.every,t-1000);else T.delete(k);try{typeof x.f==="function"&&x.f(...x.a)}catch(e){console.error(e)}}}};
 N.si(()=>{if(!C.manual)pump()},4);
 window.requestAnimationFrame=f=>{R.set(id,f);return id++};window.cancelAnimationFrame=i=>{R.delete(i)};
 const frame=()=>{const l=[...R];R.clear();for(const[,f]of l)try{f(now())}catch(e){console.error(e)}};
 const loop=()=>{if(!C.manual)frame();N.raf(loop)};N.raf(loop);
 const seen=new WeakMap;
 const anims=dt=>{for(const a of document.getAnimations()){try{if(!seen.has(a)){seen.set(a,1);a.pause();if(a.currentTime==null)a.currentTime=0;continue}
   if(a.playState==="finished")continue;const e=a.effect?.getComputedTiming().endTime??Infinity,n=(+a.currentTime||0)+dt;if(n>=e){a.currentTime=e;a.finish()}else a.currentTime=n}catch{}}};
 C.take=()=>{C.t=N.now();C.manual=true;anims(0)};
 C.step=async dt=>{C.t+=dt;pump();anims(dt);await new Promise(r=>{const c=new MessageChannel;c.port1.onmessage=r;c.port2.postMessage(0)});frame();await new Promise(r=>N.raf(()=>N.raf(r)))};
 C.fast=async(ms,dt=33)=>{for(let i=0;i<ms;i+=dt){C.t+=dt;pump();anims(dt);await new Promise(r=>{const c=new MessageChannel;c.port1.onmessage=r;c.port2.postMessage(0)});frame()}};
 // the 3D world's own store
 window.__REACT_DEVTOOLS_GLOBAL_HOOK__={supportsFiber:true,renderers:new Map,inject(){return 1},onCommitFiberRoot(_,root){const c=root.containerInfo;if(c&&typeof c.getState==="function")window.__r3f=c},onCommitFiberUnmount(){},onPostCommitFiberRoot(){},onScheduleFiberRoot(){},checkDCE(){}};
 // our own camera: only while a picture is drawn, the game's camera never notices
 window.__cam=null;C.hook=()=>{const s=window.__r3f?.getState();if(!s||s.gl.__h)return !!s;{const set=s.setDpr;window.__r3f.setState({setDpr:()=>set(__SCALE)});set(__SCALE)}const gl=s.gl,o=gl.render.bind(gl);gl.__h=1;
  gl.render=(sc,cam)=>{const c=window.__cam;if(!c||cam!==window.__r3f.getState().camera)return o(sc,cam);
   const k={p:cam.position.clone(),q:cam.quaternion.clone(),f:cam.fov,a:cam.matrixAutoUpdate,v:cam.view&&{...cam.view},m:cam.projectionMatrix.clone(),mi:cam.projectionMatrixInverse.clone()};
   cam.position.set(...c.at);cam.up.set(Math.sin(c.roll??0),Math.cos(c.roll??0),0);cam.lookAt(...c.look);cam.up.set(0,1,0);cam.fov=c.fov??40;cam.view=null;cam.updateProjectionMatrix();cam.updateMatrixWorld(true);
   o(sc,cam);cam.position.copy(k.p);cam.quaternion.copy(k.q);cam.fov=k.f;cam.view=k.v;cam.projectionMatrix.copy(k.m);cam.projectionMatrixInverse.copy(k.mi);cam.updateMatrixWorld(true)};return true};
};
export const open=async(o={})=>{const b=await chromium.launch({channel:"chrome",args:["--enable-gpu","--ignore-gpu-blocklist","--use-angle=d3d11","--autoplay-policy=no-user-gesture-required","--mute-audio","--hide-scrollbars"]});const c=await b.newContext({viewport:{width:1920,height:1080},deviceScaleFactor:Math.max(1,SCALE),...o});await c.addInitScript(`window.__SCALE=${Math.max(1,SCALE)};window.__LANG="${LANG}"`);await c.addInitScript(init);const p=await c.newPage();p.on("pageerror",e=>console.log("PAGEERR",e.message.slice(0,150)));const cdp=await c.newCDPSession(p);
 p.snap=async(path,q=92)=>{const{data}=await cdp.send("Page.captureScreenshot",{format:"jpeg",quality:q,optimizeForSpeed:true,clip:{x:0,y:0,width:1920,height:1080,...p.clip,scale:SCALE/Math.max(1,SCALE)*(p.clip?.scale??1)}});(await import("node:fs")).writeFileSync(path,Buffer.from(data,"base64"))};p.b=b;return p};
export const step=(p,dt)=>p.evaluate(dt=>__C.step(dt),dt);export const cam=(p,c)=>p.evaluate(c=>{window.__cam=c},c);
