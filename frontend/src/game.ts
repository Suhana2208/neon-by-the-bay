// @ts-nocheck
// This is the game itself, still mostly the original JavaScript. Step by step we move pieces out of here
// into their own typed TypeScript files: util.ts, world/, net/, audio/ and data/ are already done.
import * as THREE from 'three';
import { $, rnd, pick, clamp, turn, rand, seedRand } from './util';
import { N, B, R, C, W, DX, DZ } from './world/constants';
import { mqttRoom } from './net/mqttRoom';
import { gameServerUrl, serverRoom } from './net/serverRoom';
import { setupVoice } from './net/voice';
import { A, STATIONS, audioInit, sfx, speak, gearRpm, engOf } from './audio/audio';
import { VT, NAMES, CAR_COLOURS, PARKED, TRAFFIC } from './data/vehicles';
import { HEROES } from './data/heroes';
import { GUNS } from './data/guns';
import { RANKS, rankOf, ACH } from './data/progress';
import { LEVELS } from './data/missions';
import { SHOPS, PLACE, ITEMS, STOCK } from './data/shops';
import { setupShopTalk } from './shop/talk';
import { makePost } from './gfx/post';
import { makeQuality, isWeak } from './gfx/quality';
import { U, LITE, groundLook, roomWindows, shopWindows, clothLook, lampLit, sandLook } from './gfx/materials';
import { carParts, styleOf, initWheels, addWheels, wheelsTick } from './gfx/cars';
import { vehParts } from './gfx/vehicles';
import { makeEffects } from './gfx/effects';
import { setupExtras } from './play/extras';
import { setupVersus } from './play/versus';
import { outOfWalls, touchPosts, touchCar } from './play/collide';
import { makeCine } from './play/cine';
import { SHORE, seaDepth, groundAt, outside, overEdge, FEEL } from './world/ground';

export function startGame(){
const S4=B-2.4;   // people walk a square loop around each block's sidewalk; this is one side of it
// closest point on that loop to (x,z), as a distance travelled along the loop
function nearPer(x0,z0,x,z){const lx=clamp(x-x0,0,S4),lz=clamp(z-z0,0,S4),d=[lz,S4-lx,S4-lz,lx],k=d.indexOf(Math.min(...d));return[lx,S4+lz,3*S4-lx,4*S4-lz][k]}
// Colours are picked as normal web colours (sRGB), but lighting maths needs "linear" colours,
// so every hex colour is converted as it is made. With ACES tone mapping the light looks like a camera photo.
{const sh=THREE.Color.prototype.setHex;THREE.Color.prototype.setHex=function(h){sh.call(this,h);return this.convertSRGBToLinear()}}
const scene=new THREE.Scene();
const lowGPU=matchMedia('(pointer:coarse)').matches,renderer=new THREE.WebGLRenderer({antialias:lowGPU,powerPreference:'high-performance'});   // laptops with two graphics chips: please use the strong one (computers smooth their edges in gfx/post.ts)
const weakGPU=isWeak(renderer.getContext(),lowGPU);LITE.on=lowGPU;renderer.debug.checkShaderErrors=import.meta.env.DEV;
// hidden things (people indoors, far cars) don't need their positions worked out
{const u=THREE.Object3D.prototype.updateMatrixWorld;THREE.Object3D.prototype.updateMatrixWorld=function(f){if(this.visible)u.call(this,f)}}
if(weakGPU)THREE.ShaderChunk.shadowmap_pars_fragment=THREE.ShaderChunk.shadowmap_pars_fragment.replace(/shadow = \(\s*texture2DCompare\( shadowMap, shadowCoord\.xy \+ vec2\( dx0, dy0 \)[\s\S]*?\) \* \( 1\.0 \/ 17\.0 \);/,
 `vec2 sF=fract(shadowCoord.xy*shadowMapSize+.5),sU=shadowCoord.xy-sF*texelSize;   // 4 looks into the shadow picture instead of 17, blended: soft enough and much faster
 shadow=mix(mix(texture2DCompare(shadowMap,sU,shadowCoord.z),texture2DCompare(shadowMap,sU+vec2(texelSize.x,0.),shadowCoord.z),sF.x),mix(texture2DCompare(shadowMap,sU+vec2(0.,texelSize.y),shadowCoord.z),texture2DCompare(shadowMap,sU+texelSize,shadowCoord.z),sF.x),sF.y);`);
let Q=null;   // the detail level in use, see gfx/quality.ts
renderer.shadowMap.enabled=true;renderer.shadowMap.type=weakGPU?THREE.PCFShadowMap:THREE.PCFSoftShadowMap;
renderer.outputEncoding=THREE.sRGBEncoding;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1;
$('game').appendChild(renderer.domElement);
const camera=new THREE.PerspectiveCamera(62,1,.3,1200);
// On a phone held upright we turn the page sideways (CSS class "rot"), so the game's width is the screen's height
const phone=matchMedia('(pointer:coarse)').matches;let VW=innerWidth,VH=innerHeight;
const resize=()=>{const rot=phone&&innerHeight>innerWidth,r=document.documentElement;r.classList.toggle('rot',rot);r.style.setProperty('--W',innerWidth+'px');r.style.setProperty('--H',innerHeight+'px');
 VW=rot?innerHeight:innerWidth;VH=rot?innerWidth:innerHeight;if(Q)renderer.setPixelRatio(Math.min(devicePixelRatio,Q.pr,Math.sqrt(Q.mp*1e6/(VW*VH))));renderer.setSize(VW,VH);camera.aspect=VW/VH;camera.updateProjectionMatrix()};
addEventListener('resize',resize);
const hemi=new THREE.HemisphereLight(0xcfe3ff,0x7a6650,.5);scene.add(hemi);
const sun=new THREE.DirectionalLight(0xfff0dd,2.6);sun.castShadow=true;sun.shadow.mapSize.set(lowGPU?1024:2048,lowGPU?1024:2048);
sun.shadow.bias=-.0003;sun.shadow.normalBias=.04;
Object.assign(sun.shadow.camera,{left:-60,right:60,top:60,bottom:-60,near:1,far:500});scene.add(sun,sun.target);
scene.fog=new THREE.Fog(0xf2d9b8,170,640);
// the sky: a huge ball around the camera, painted by a small shader program on the graphics card:
// blue overhead, warm at the horizon, a bright sun, drifting clouds, and stars at night
const skyU={top:{value:new THREE.Color()},hor:{value:new THREE.Color()},sunC:{value:new THREE.Color()},sunD:{value:new THREE.Vector3(0,1,0)},cloud:{value:new THREE.Color()},night:{value:0},time:{value:0},cover:{value:0}};
const skyMat=new THREE.ShaderMaterial({uniforms:skyU,side:THREE.BackSide,depthWrite:false,fog:false,
 vertexShader:'varying vec3 vD;void main(){vD=position;gl_Position=(projectionMatrix*modelViewMatrix*vec4(position,1.)).xyww;}',   // always the furthest thing there is
 fragmentShader:`uniform vec3 top,hor,sunC,sunD,cloud;uniform float night,time,cover;varying vec3 vD;
float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1.,0.)),f.x),mix(h2(i+vec2(0.,1.)),h2(i+vec2(1.,1.)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int k=0;k<${weakGPU?3:5};k++){s+=a*vn(p);p*=2.03;a*=.5;}return s;}
void main(){vec3 d=normalize(vD);float y=max(d.y,0.);vec3 c=mix(hor,top,pow(y,.5));
 float s=max(dot(d,sunD),0.),clear=1.-cover;c+=sunC*(pow(s,1800.)*30.+pow(s,90.)*.45+pow(s,7.)*.22)*clear;
 // clouds: where the cloud is thinner towards the sun it is bright, where it is thicker it is in its own shadow
 vec2 uv=d.xz/(d.y+.12)*.8+vec2(time*.005,time*.003);float n=fbm(uv*1.5+fbm(uv*.7)*.6),n2=fbm((uv+sunD.xz*.13)*1.5+fbm(uv*.7)*.6);
 float cl=smoothstep(.52-cover*.42,.76-cover*.3,n)*smoothstep(0.,.16,d.y),lit=clamp(.55+(n-n2)*3.2,0.,1.);
 c=mix(c,vec3(dot(c,vec3(.33)))*vec3(.82,.88,.96),cover*.75);
 vec3 cc=mix(cloud*vec3(.52,.56,.64),cloud*1.12+sunC*pow(s,6.)*.5*clear,lit)*(1.-cover*.45);c=mix(c,cc,cl*(.86+.12*cover));
 vec3 q=floor(d*420.);float st=step(.9975,h2(q.xy+q.z*7.1))*night*smoothstep(.05,.4,d.y)*(1.-cl);c+=vec3(st*1.6);
 gl_FragColor=vec4(c,1.);
 #include <tonemapping_fragment>
 #include <encodings_fragment>
}`});
const sky=new THREE.Mesh(new THREE.SphereGeometry(900,32,16),skyMat);sky.frustumCulled=false;sky.renderOrder=1;   // drawn last, so only where nothing stands in front of it
scene.add(sky);
// the same sky, small, in a scene of its own, is photographed into an "environment map":
// shiny things (car paint, windows, the sea) reflect it, and it lights everything softly from all around
const envScene=new THREE.Scene();{const m=skyMat.clone();m.uniforms=skyU;m.fragmentShader=m.fragmentShader.replace(/k<\d;k\+\+/,'k<2;k++');envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50,32,16),m))}   // (softer clouds: the reflection is blurred anyway)
// a small skyline and a dark street around it, so car paint and windows mirror a city instead of empty sky
const envCity=[];{const add=(g,c,x,y,z)=>{const m=new THREE.MeshBasicMaterial({color:c});m.userData.c=m.color.clone();envCity.push(m);const o=new THREE.Mesh(g,m);o.position.set(x,y,z);envScene.add(o)};
 add(new THREE.CylinderGeometry(48,48,1,24),0x55534f,0,-4,0);
 for(let k=0;k<30;k++){const a=k/30*6.283+.1;if(Math.abs(Math.atan2(Math.sin(a),Math.cos(a)))<.7)continue;const h=rnd(5,17);add(new THREE.BoxGeometry(rnd(4,7),h,rnd(4,7)),pick([0xb9a58f,0x8d8f93,0xa88f7c,0xc9c0b2,0x77818c]),Math.cos(a)*34,h/2-4,Math.sin(a)*34)}}
const pmrem=new THREE.PMREMGenerator(renderer);let envRT=null,envN=-1,envDirty=false;
function updateEnv(n){if(Math.abs(n-envN)<.039&&!envDirty)return;envDirty=false;envN=n;for(const m of envCity)m.color.copy(m.userData.c).multiplyScalar(Math.max(.05,.62-n*.62));
 if(!envRT){envRT=pmrem.fromScene(envScene,.02);scene.environment=envRT.texture;return}
 // Making a new environment map in one go froze the picture for a moment every ten seconds. Now the photo is taken in
 // one frame and each blurring step in a frame of its own; only when all is done do things start mirroring the new one.
 if(envJobs.length)envJobs.length=0,envNew.dispose(),pmrem._pingPongRenderTarget.dispose();
 const blur=pmrem._blur,clean=pmrem._cleanup;pmrem._blur=(...a)=>envJobs.push(a);pmrem._cleanup=()=>renderer.setRenderTarget(null);
 try{envNew=pmrem.fromScene(envScene,.02)}finally{pmrem._blur=blur;pmrem._cleanup=clean}}
const envJobs=[];let envNew=null;
function envTick(){if(!envJobs.length)return;const ac=renderer.autoClear;renderer.autoClear=false;pmrem._blur(...envJobs.shift());renderer.autoClear=ac;
 if(!envJobs.length){pmrem._cleanup(envNew);const old=envRT;envRT=envNew;scene.environment=envRT.texture;old.dispose()}renderer.setRenderTarget(null)}

const mat=c=>new THREE.MeshStandardMaterial({color:c,roughness:.85});
const box=(w,h,d,m)=>new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);
function plane(x0,x1,z0,z1,y,m){const p=new THREE.Mesh(new THREE.PlaneGeometry(x1-x0,z1-z0),m);p.rotation.x=-Math.PI/2;p.position.set((x0+x1)/2,y,(z0+z1)/2);p.receiveShadow=true;p.renderOrder=.5;/* the ground comes after what stands on it */scene.add(p);return p}
function tex(w,h,f,lin){const c=document.createElement('canvas');c.width=w;c.height=h;f(c.getContext('2d'));const t=new THREE.CanvasTexture(c);if(!lin)t.encoding=THREE.sRGBEncoding;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=renderer.capabilities.getMaxAnisotropy();return t}
// A "normal map" fakes bumps: we paint heights (bright = sticks out, dark = sunk in) and turn them into
// tiny tilts of the surface, so light catches window frames, bricks, grout and gravel as if they were 3D
function nmap(w,h,f,k=2.5){const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');f(g);
 const s=g.getImageData(0,0,w,h).data,o=g.createImageData(w,h),H=(x,y)=>s[((((y%h)+h)%h)*w+(((x%w)+w)%w))*4]/255;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const dx=(H(x-1,y)-H(x+1,y))*k,dy=(H(x,y-1)-H(x,y+1))*k,l=Math.hypot(dx,dy,1),i=(y*w+x)*4;
  o.data[i]=(dx/l*.5+.5)*255;o.data[i+1]=(-dy/l*.5+.5)*255;o.data[i+2]=(1/l*.5+.5)*255;o.data[i+3]=255}
 g.putImageData(o,0,0);const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=renderer.capabilities.getMaxAnisotropy();return t}
const mk=(L,w,h,f,k)=>L==='h'?nmap(w,h,f,k):tex(w,h,f,L==='r');   // roughness is a plain number, not a colour
const grey=v=>`rgb(${v|0},${v|0},${v|0})`;
// Building walls. One texture square = 16 m = 4 floors x 4 windows. Each kind is painted 4 times:
// c = colour, h = height (-> normal map), r = roughness (glass is smooth and shiny), e = which windows glow at night
function facade(kind){const S=512,u=S/4,glass=kind==='glass';
 const wins=[];for(let i=0;i<4;i++)for(let j=0;j<4;j++)wins.push({x:i*u+(glass?6:30),y:j*u+(glass?18:24),w:glass?u-12:u-60,h:glass?u-40:u-52,
  blind:rand()<.35?rnd(.15,.55):0,curt:rand()<.3,lit:rand()<.55,warm:pick(['#ffd08a','#ffe2b0','#ffc070','#fff0d0']),sky:rnd(-15,15)});
 const paint=L=>mk(L,S,S,g=>{
  // the wall itself
  if(L==='c'){if(kind==='brick'){g.fillStyle='#8f8a82';g.fillRect(0,0,S,S);for(let y=0;y<S;y+=10)for(let x=(y/10%2)*-11;x<S;x+=22){const v=rnd(-22,22);g.fillStyle=`rgb(${156+v},${78+v*.6},${58+v*.45})`;g.fillRect(x+1,y+1,20,8)}}
   else{g.fillStyle=glass?'#cfd5db':'#f4f1ec';g.fillRect(0,0,S,S);for(let k=0;k<5000;k++){g.fillStyle=rand()<.5?`rgba(0,0,0,${rnd(0,.05)})`:`rgba(255,255,255,${rnd(0,.08)})`;g.fillRect(rnd(0,S),rnd(0,S),2,2)}}
   for(let j=0;j<4;j++){g.fillStyle=glass?'#b9c0c7':'rgba(0,0,0,.07)';g.fillRect(0,j*u+u-8,S,8);g.fillStyle='rgba(255,255,255,.35)';g.fillRect(0,j*u+u-9,S,1)}}   // floor bands
  else if(L==='h'){g.fillStyle=grey(128);g.fillRect(0,0,S,S);if(kind==='brick'){for(let y=0;y<S;y+=10){g.fillStyle=grey(80);g.fillRect(0,y,S,2)}for(let y=0;y<S;y+=10)for(let x=(y/10%2)*-11;x<S;x+=22){g.fillStyle=grey(80);g.fillRect(x,y,2,10)}}
   else for(let k=0;k<3000;k++){g.fillStyle=grey(rnd(110,150));g.fillRect(rnd(0,S),rnd(0,S),2,2)}
   for(let j=0;j<4;j++){g.fillStyle=grey(170);g.fillRect(0,j*u+u-8,S,8)}}
  else if(L==='r'){g.fillStyle=grey(235);g.fillRect(0,0,S,S)}
  else{g.fillStyle='#000';g.fillRect(0,0,S,S)}
  for(const w of wins){const{x,y}=w,W2=w.w,H2=w.h;
   if(L==='c'){if(!glass){g.fillStyle=kind==='brick'?'#e7e0d4':'#ffffff';g.fillRect(x-6,y-8,W2+12,6);g.fillRect(x-8,y+H2,W2+16,7);   // stone lintel + sill
     g.fillStyle='rgba(0,0,0,.12)';g.fillRect(x-8,y+H2+7,W2+16,3);g.fillStyle='rgba(0,0,0,.06)';g.fillRect(x+4,y+H2+10,W2-8,20)}   // shadow + rain streak under the sill
    g.fillStyle=glass?'#39424c':kind==='brick'?'#f2efe8':'#5d6670';g.fillRect(x,y,W2,H2);                                 // frame
    const gr=g.createLinearGradient(0,y,0,y+H2);gr.addColorStop(0,`rgb(${170+w.sky},${200+w.sky},${222})`);gr.addColorStop(.5,`rgb(${92+w.sky},${120+w.sky},${145})`);gr.addColorStop(1,'#2c3946');
    g.fillStyle=gr;g.fillRect(x+4,y+4,W2-8,H2-8);                                                                         // glass reflecting the sky
    if(w.curt){g.fillStyle=pick(['#c9a27e','#a8b8a0','#d8c0c8','#b0a090']);g.fillRect(x+4,y+4,10,H2-8);g.fillRect(x+W2-14,y+4,10,H2-8)}
    if(w.blind){g.fillStyle='#e8dcc4';g.fillRect(x+4,y+4,W2-8,(H2-8)*w.blind);g.fillStyle='rgba(0,0,0,.12)';for(let b=y+8;b<y+4+(H2-8)*w.blind;b+=4)g.fillRect(x+4,b,W2-8,1)}
    g.fillStyle='rgba(255,255,255,.2)';g.beginPath();g.moveTo(x+4,y+4);g.lineTo(x+4+W2*.45,y+4);g.lineTo(x+4,y+4+H2*.6);g.fill();   // a glint
    g.fillStyle=glass?'#39424c':kind==='brick'?'#f2efe8':'#5d6670';g.fillRect(x+W2/2-2,y+4,4,H2-8);if(!glass)g.fillRect(x+4,y+H2*.4,W2-8,3)}   // window bars
   else if(L==='h'){if(!glass){g.fillStyle=grey(200);g.fillRect(x-6,y-8,W2+12,6);g.fillStyle=grey(230);g.fillRect(x-8,y+H2,W2+16,7)}
    g.fillStyle=grey(175);g.fillRect(x,y,W2,H2);g.fillStyle=grey(30);g.fillRect(x+4,y+4,W2-8,H2-8);g.fillStyle=grey(160);g.fillRect(x+W2/2-2,y+4,4,H2-8)}
   else if(L==='r'){g.fillStyle=grey(120);g.fillRect(x,y,W2,H2);g.fillStyle=grey(w.blind||w.curt?40:12);g.fillRect(x+4,y+4,W2-8,H2-8)}
   else if(w.lit){g.fillStyle=w.warm;g.fillRect(x+4,y+4+(H2-8)*w.blind,W2-8,(H2-8)*(1-w.blind));if(w.blind){g.fillStyle='rgba(255,200,120,.45)';g.fillRect(x+4,y+4,W2-8,(H2-8)*w.blind)}}}
 },kind==='brick'?1.6:2.5);
 return{c:paint('c'),h:paint('h'),r:paint('r'),e:paint('e')}}
// Ground-floor shop windows, 8 m wide x 3.8 m: aluminium frames, and through the glass you see a lit shop inside
function shopfront(){const W2=512,H2=256;let goods=[];for(let p=0;p<2;p++)for(let s=0;s<3;s++)for(let x=0;x<220;){const w=rnd(8,18);goods.push([p*256+18+x,92+s*44,w,rnd(10,26),pick(['#a8483c','#b8943a','#2f7f78','#cfc8b8','#6c4a8c','#3b5f9a','#6b8a3a','#8a6a4a','#3a3d42'])]);x+=w+3}
 const panes=[[14,40,228,190],[270,40,228,190]];
 const paint=L=>mk(L,W2,H2,g=>{
  g.fillStyle=L==='c'?'#2d3138':L==='h'?grey(150):L==='r'?grey(170):'#000';g.fillRect(0,0,W2,H2);
  if(L==='c'){g.fillStyle='#45474d';g.fillRect(0,H2-26,W2,26);for(let k=0;k<800;k++){g.fillStyle=`rgba(255,255,255,${rnd(0,.08)})`;g.fillRect(rnd(0,W2),rnd(H2-26,H2),2,2)}}   // granite kick plate
  for(const[x,y,w,h]of panes){
   if(L==='c'||L==='e'){const lit=L==='e';const gr=g.createLinearGradient(0,y,0,y+h);gr.addColorStop(0,lit?'#fff1d0':'#efe2c8');gr.addColorStop(1,lit?'#c89a60':'#8a7558');g.fillStyle=gr;g.fillRect(x,y,w,h);   // back wall, lit
    for(const yy of[0,1,2]){g.fillStyle=lit?'#a07040':'#6b5a48';g.fillRect(x+4,y+50+yy*44+28,w-8,4)}                          // shelves
    for(const[gx,gy,gw,gh,gc]of goods)if(gx>x&&gx+gw<x+w){g.fillStyle=lit?gc:gc;g.globalAlpha=lit?.7:1;g.fillRect(gx,gy+28-gh+28,gw,gh);g.globalAlpha=1}
    for(let k=0;k<4;k++){g.fillStyle=lit?'#fff':'#fff6dc';g.fillRect(x+20+k*58,y+4,26,4)}                                      // ceiling lights
    if(L==='c'){g.fillStyle='rgba(160,195,220,.28)';g.fillRect(x,y,w,h*.45);g.fillStyle='rgba(255,255,255,.22)';g.beginPath();g.moveTo(x+w*.15,y);g.lineTo(x+w*.4,y);g.lineTo(x+w*.1,y+h);g.lineTo(x-w*.15+w*.1,y+h);g.fill()}}   // reflection on the glass
   else if(L==='h'){g.fillStyle=grey(50);g.fillRect(x,y,w,h)}else{g.fillStyle=grey(8);g.fillRect(x,y,w,h)}
   if(L!=='e'){g.fillStyle=L==='c'?'#9aa1a9':L==='h'?grey(210):grey(70);g.fillRect(x-6,y-6,w+12,6);g.fillRect(x-6,y+h,w+12,6);g.fillRect(x-6,y,6,h);g.fillRect(x+w,y,6,h);g.fillRect(x,y+34,w,4)}}   // frames + transom
 },2);
 return{c:paint('c'),h:paint('h'),r:paint('r'),e:paint('e')}}
const SF=shopfront();
const _unused=tex(2,2,g=>{g.fillStyle='#000';g.fillRect(0,0,256,128);g.fillStyle='#ffd9a0';for(const x of[8,132])g.fillRect(x,16,116,106)});
const dashTex=tex(8,32,g=>{g.fillStyle='#e8c547';g.fillRect(0,0,8,16)});

// ---------- world ----------
const rep=(t,x,y)=>{t.repeat.set(x,y);return t};
const grassT=()=>tex(256,256,g=>{g.fillStyle='#5c7a40';g.fillRect(0,0,256,256);for(let k=0;k<11000;k++){g.fillStyle=pick(['#4e6d35','#6d8a4a','#435f2e','#7b9455','#5c7c40','#8d9a5c']);g.fillRect(rnd(0,256),rnd(0,256),1.4,rnd(2,5))}});
const grassN=()=>nmap(128,128,g=>{for(let k=0;k<4000;k++){g.fillStyle=grey(rnd(60,200));g.fillRect(rnd(0,128),rnd(0,128),1,3)}},1.5);
plane(-900,W+900,-900,W+900,-.03,new THREE.MeshStandardMaterial({map:rep(grassT(),300,300),normalMap:rep(grassN(),300,300),roughness:.95}));
// asphalt: small grey and pale stones in dark tar, with bumps from a normal map. Cracks, stains, tyre tracks and the gutter
// are not painted here (they would repeat every 10 m): the road shader works them out for every spot (gfx/materials.ts)
const asphaltT=tex(512,512,g=>{g.fillStyle='#48494a';g.fillRect(0,0,512,512);
 for(let k=0;k<36000;k++){const r=rand(),s=rnd(.8,2.4);g.fillStyle=r<.5?`rgba(28,28,30,${rnd(.1,.25)})`:r<.9?`rgba(128,127,124,${rnd(.06,.16)})`:`rgba(178,175,168,${rnd(.12,.3)})`;g.fillRect(rnd(0,512),rnd(0,512),s,s*rnd(.7,1.3))}});
const asphaltN=nmap(256,256,g=>{g.fillStyle=grey(128);g.fillRect(0,0,256,256);for(let k=0;k<9000;k++){g.fillStyle=grey(rnd(60,200));g.fillRect(rnd(0,256),rnd(0,256),1.5,1.5)}},1.2);
const roadRep=(W+R)/10;
plane(-R/2,W+R/2,-R/2,W+R/2,0,groundLook(new THREE.MeshStandardMaterial({map:rep(asphaltT,roadRep,roadRep),normalMap:rep(asphaltN,roadRep,roadRep),roughness:.9}),.5,true));
const sandT=tex(256,256,g=>{g.fillStyle='#d3b98c';g.fillRect(0,0,256,256);for(let k=0;k<12000;k++){g.fillStyle=pick(['#cdb07a','#e6cf9f','#c2a36d','#efdcb2'])
 g.fillRect(rnd(0,256),rnd(0,256),1.3,1.3)}});
plane(W+R/2,W+110,-900,W+900,.01,sandLook(new THREE.MeshStandardMaterial({map:rep(sandT,13,180),normalMap:rep(nmap(128,128,g=>{for(let k=0;k<5000;k++){g.fillStyle=grey(rnd(70,190));g.fillRect(rnd(0,128),rnd(0,128),2,2)}},1),8,180),roughness:1})));
// the sea: smooth and shiny, so it reflects the sky; its wave bumps slide along slowly
const seaN=nmap(256,256,g=>{g.fillStyle=grey(128);g.fillRect(0,0,256,256);for(let k=0;k<260;k++){const v=rnd(40,220);g.fillStyle=`rgba(${v|0},${v|0},${v|0},.35)`;g.beginPath();g.ellipse(rnd(0,256),rnd(0,256),rnd(8,30),rnd(3,8),0,0,7);g.fill()}},.9);
// the sea: turquoise and see-through in the shallows, deep blue further out. Two sets of wave bumps slide
// across each other (so the ripples never look like one picture being dragged), and it reflects the sky
const seaU={uT:{value:0},shallow:{value:new THREE.Color(0x46d1c6)},deep:{value:new THREE.Color(0x0a4f7a)}};
const seaM=new THREE.MeshStandardMaterial({roughness:.12,metalness:.05,envMapIntensity:.5,normalMap:rep(seaN,60,90),normalScale:new THREE.Vector2(.7,.7),transparent:true});
seaM.onBeforeCompile=sh=>{Object.assign(sh.uniforms,seaU);
 sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vW;').replace('#include <fog_vertex>','#include <fog_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;');
 sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vW;uniform float uT;uniform vec3 shallow,deep;')
  .replace('vec4 diffuseColor = vec4( diffuse, opacity );',`float sd=clamp((vW.x-${SHORE.toFixed(1)})/110.,0.,1.);vec4 diffuseColor=vec4(mix(shallow,deep,sqrt(sd)),mix(.5,1.,smoothstep(0.,.3,sd)));`)
  .replace('vec3 mapN = texture2D( normalMap, vUv ).xyz * 2.0 - 1.0;','vec3 mapN=texture2D(normalMap,vUv+vec2(uT*.006,uT*.002)).xyz+texture2D(normalMap,vUv*1.9+vec2(-uT*.003,uT*.007)).xyz-1.;')};
const sea=plane(SHORE,W+1200,-900,W+900,.04,seaM);sea.renderOrder=1;
// the shoreline: the water washes up the sand and slides back, wave crests roll in and break into foam,
// and the sand the water just left is darker and wet. One small shader program draws all of it.
const shoreU={t:{value:0},light:{value:1},foamC:{value:new THREE.Color(0xf4fbff)},wetC:{value:new THREE.Color(0x86683f)},waterC:{value:new THREE.Color(0x5fd6cc)}};
const shoreM=new THREE.ShaderMaterial({uniforms:shoreU,transparent:true,depthWrite:false,
 vertexShader:'varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
 fragmentShader:`uniform float t,light;uniform vec3 foamC,wetC,waterC;varying vec3 vW;
float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1.,0.)),f.x),mix(h2(i+vec2(0.,1.)),h2(i+vec2(1.,1.)),f.x),f.y);}
void main(){float x=vW.x-${SHORE.toFixed(1)};
 float wig=(vn(vec2(vW.z*.07,t*.15))-.5)*2.4+(vn(vec2(vW.z*.31,t*.4))-.5)*.8;     // the water's edge is never a straight line
 float swash=sin(t*.5)*2.6+sin(t*.23+1.7)*1.2+wig;                                 // and it moves up and down the beach
 float e=x-swash;                                                                   // < 0: sand, > 0: water
 vec3 c;float a;
 if(e<0.){float wet=smoothstep(-8.,-.2,e)*(.55+.45*vn(vW.xz*vec2(.5,.2)));c=wetC;a=x>0.?.96:wet*.72;}
 else{c=waterC;a=x<0.?.62*smoothstep(0.,.5,e):0.;}
 float edge=exp(-abs(e)*2.2)*(.55+.45*vn(vW.xz*vec2(1.3,.5)+t*.6));                 // foam where the water meets the sand
 float ph=fract((x+t*2.4)/10.),crest=smoothstep(.82,.97,ph)*(1.-smoothstep(.97,1.,ph))*smoothstep(1.,5.,x)*(1.-smoothstep(16.,30.,x));
 crest*=smoothstep(.35,.75,vn(vec2(vW.z*.12,x*.05+t*.1)));                          // crests break in patches, not one long line
 float foam=clamp(edge+crest*.85,0.,1.);
 c=mix(c,foamC,foam);a=max(a,foam*.9);
 a*=1.-smoothstep(160.,420.,distance(cameraPosition,vW));
 gl_FragColor=vec4(c*light,a);
 #include <tonemapping_fragment>
 #include <encodings_fragment>
}`});
const shore=plane(SHORE-14,SHORE+34,-900,W+900,.06,shoreM);shore.renderOrder=2;shore.receiveShadow=false;
for(let k=0;k<=N;k++)for(const along of[0,1]){const t=dashTex.clone();t.needsUpdate=true;t.repeat.set(1,(W+R)/6);
 const p=new THREE.Mesh(new THREE.PlaneGeometry(.3,W+R),groundLook(new THREE.MeshStandardMaterial({map:t,transparent:true,roughness:.6}),.5,false,true));
 p.rotation.set(-Math.PI/2,0,along?Math.PI/2:0);p.position.set(along?W/2:k*C,.02,along?k*C:W/2);p.receiveShadow=true;scene.add(p)}
// white lines along the edge of the road, and stop lines before the crossings
{const gs=[],line=(w,d,x,z)=>{const g=new THREE.PlaneGeometry(w,d);g.rotateX(-Math.PI/2);g.translate(x,.021,z);gs.push(g)};
 for(let k=0;k<=N;k++)for(let s=0;s<N;s++){const m=s*C+C/2;for(const o of[-6.45,6.45]){line(.13,B-7,k*C+o,m);line(B-7,.13,m,k*C+o)}
  line(5.8,.4,k*C-3.4,m-B/2+4.6);line(5.8,.4,k*C+3.4,m+B/2-4.6);line(.4,5.8,m-B/2+4.6,k*C+3.4);line(.4,5.8,m+B/2-4.6,k*C-3.4)}
 const nv=gs.length*4,pos=new Float32Array(nv*3),idx=[];gs.forEach((g,i)=>{pos.set(g.attributes.position.array,i*12);for(const q of g.index.array)idx.push(q+i*4)});
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(pos,3));g.setAttribute('normal',new THREE.BufferAttribute(new Float32Array(nv*3).map((_,i)=>i%3===1?1:0),3));g.setIndex(idx);
 const o=new THREE.Mesh(g,groundLook(new THREE.MeshStandardMaterial({color:0xd2cfc6,roughness:.7,transparent:true}),.6,false,true));o.receiveShadow=true;scene.add(o)}
function bgeo(w,h,d,du=16,dv=16){const g=new THREE.BoxGeometry(w,h,d),uv=g.attributes.uv,S=[[d,h],[d,h],0,0,[w,h],[w,h]];
 for(let f=0;f<6;f++)for(let k=0;k<4;k++){const i=f*4+k;if(!S[f]){uv.setXY(i,.02,.02);continue}uv.setXY(i,uv.getX(i)*S[f][0]/du,uv.getY(i)*S[f][1]/dv)}return g}
// lots of small shapes that share a material are glued into ONE mesh: far fewer draw calls, so it stays fast
// shapes without an index list (like pushed-out outlines) get one: corner 0,1,2, then 3,4,5 ...
const withIndex=g=>{if(!g.index){const n=g.attributes.position.count,I=new Uint32Array(n);for(let k=0;k<n;k++)I[k]=k;g.setIndex(new THREE.BufferAttribute(I,1))}return g};
function mergeG(gs){gs.forEach(withIndex);let nv=0,ni=0;for(const g of gs){nv+=g.attributes.position.count;ni+=g.index.count}
 const pos=new Float32Array(nv*3),nor=new Float32Array(nv*3),uv=new Float32Array(nv*2),idx=new Uint32Array(ni);let v=0,k=0;
 for(const g of gs){pos.set(g.attributes.position.array,v*3);nor.set(g.attributes.normal.array,v*3);uv.set(g.attributes.uv.array,v*2);
  const I=g.index.array;for(let q=0;q<I.length;q++)idx[k+q]=I[q]+v;k+=I.length;v+=g.attributes.position.count;g.dispose()}
 const M=new THREE.BufferGeometry();M.setAttribute('position',new THREE.BufferAttribute(pos,3));M.setAttribute('normal',new THREE.BufferAttribute(nor,3));
 M.setAttribute('uv',new THREE.BufferAttribute(uv,2));M.setIndex(new THREE.BufferAttribute(idx,1));M.computeBoundingSphere();return M}
const smalls=[];   // pieces made only of small things (door handles, plant pots, signs): not drawn when they are too far away to see
function batcher(){const L=new Map();return{
 add(m,g,x,y,z,ry){if(ry)g.rotateY(ry);g.translate(x,y,z);// the town is cut into nine squares, so squares behind you (or outside the shadow picture) are not drawn at all
  if(!L.has(m))L.set(m,{});const q=Math.floor(x/144)*100+Math.floor(z/144),b=L.get(m);(b[q]||(b[q]=[])).push(g)},
 flush(cast,par=scene){for(const[m,b]of L)for(const q in b){let sz=0;for(const p of b[q]){p.computeBoundingSphere();sz=Math.max(sz,p.boundingSphere.radius)}
  const g=mergeG(b[q]),c=g.boundingSphere.center.clone(),o=new THREE.Mesh(g,m);
  g.translate(-c.x,0,-c.z);g.computeBoundingSphere();o.position.set(c.x,0,c.z);   // each piece knows where it is, so near ones are drawn before far ones
  o.updateMatrix();o.castShadow=cast;o.receiveShadow=true;o.matrixAutoUpdate=false;if(sz<1.1&&par===scene)smalls.push(o);par.add(o)}L.clear()}}}
// like mergeG, but every part keeps its own colour (stored per corner, a "vertex colour")
function mergeC(gs){gs.forEach(withIndex);let nv=0,ni=0;for(const g of gs){nv+=g.attributes.position.count;ni+=g.index.count}
 const pos=new Float32Array(nv*3),nor=new Float32Array(nv*3),uv=new Float32Array(nv*2),col=new Float32Array(nv*3),idx=new Uint32Array(ni),fabs=gs.some(g=>g.userData.fab!==undefined)?new Float32Array(nv):null;let v=0,k=0;
 for(const g of gs){const n=g.attributes.position.count;pos.set(g.attributes.position.array,v*3);nor.set(g.attributes.normal.array,v*3);
  if(fabs)fabs.fill(g.userData.fab??1,v,v+n);if(g.attributes.uv)uv.set(g.attributes.uv.array,v*2);if(g.attributes.color)col.set(g.attributes.color.array,v*3);else col.fill(1,v*3,(v+n)*3);
  const I=g.index.array;for(let q=0;q<I.length;q++)idx[k+q]=I[q]+v;k+=I.length;v+=n;g.dispose()}
 const M=new THREE.BufferGeometry();M.setAttribute('position',new THREE.BufferAttribute(pos,3));M.setAttribute('normal',new THREE.BufferAttribute(nor,3));
 M.setAttribute('uv',new THREE.BufferAttribute(uv,2));M.setAttribute('color',new THREE.BufferAttribute(col,3));M.setIndex(new THREE.BufferAttribute(idx,1));if(fabs)M.setAttribute('fab',new THREE.BufferAttribute(fabs,1));M.computeBoundingSphere();return M}
const tint=(g,hex,fab)=>{if(fab!==undefined)g.userData.fab=fab;const c=new THREE.Color(hex),n=g.attributes.position.count,a=new Float32Array(n*3);for(let i=0;i<n;i++){a[i*3]=c.r;a[i*3+1]=c.g;a[i*3+2]=c.b}g.setAttribute('color',new THREE.BufferAttribute(a,3));return g};
// leaves with see-through gaps need a matching shadow shape, or their shadows would be solid rectangles
function leafy(map){const m=new THREE.MeshStandardMaterial({map,vertexColors:true,alphaTest:.45,side:THREE.DoubleSide,roughness:.8});
 const d=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking,map,alphaTest:.45});return[m,d]}
// ---------- palm trees ----------
const barkT=tex(256,64,g=>{g.fillStyle='#8a7459';g.fillRect(0,0,256,64);for(let x=0;x<256;x+=10){g.fillStyle=`rgba(62,46,30,${rnd(.45,.75)})`;g.fillRect(x,0,rnd(2,4),64);g.fillStyle='rgba(200,180,150,.35)';g.fillRect(x+5,0,2,64)}
 for(let k=0;k<700;k++){g.fillStyle=`rgba(0,0,0,${rnd(0,.15)})`;g.fillRect(rnd(0,256),rnd(0,64),rnd(1,4),1)}});
const frondT=tex(64,256,g=>{g.strokeStyle='#7a6a3a';g.lineWidth=3;g.beginPath();g.moveTo(32,256);g.lineTo(32,2);g.stroke();
 for(let y=252;y>6;y-=4.5){const t=1-y/256,L=29*Math.sin(Math.PI*(t*.92+.06));for(const s of[-1,1]){g.strokeStyle=pick(['#41803a','#4b8f3d','#386f2e','#5a9c47','#4f8a35']);g.lineWidth=2.6;
  g.beginPath();g.moveTo(32,y);g.quadraticCurveTo(32+s*L*.55,y-5,32+s*L,y-16);g.stroke()}}});
const barkM=new THREE.MeshStandardMaterial({map:barkT,roughness:.95}),[frondM,frondD]=leafy(frondT);
function frondGeo(len,pitch,yaw,droop,col,top){const n=10,pos=[],uvs=[],idx=[];
 for(let k=0;k<=n;k++){const t=k/n,w=.8*Math.sin(Math.PI*Math.min(1,t*.95+.05))**.6,d=t*len,y=Math.sin(pitch)*d-droop*d*d/len,r=Math.cos(pitch)*d;
  const cx=Math.sin(yaw)*r,cz=Math.cos(yaw)*r,sx=Math.cos(yaw),sz=-Math.sin(yaw);
  for(const s of[-1,0,1]){pos.push(top.x+cx+sx*w*s,top.y+y+(s?w*.3:0),top.z+cz+sz*w*s);uvs.push(.5+s*.5,t)}}
 for(let k=0;k<n;k++)for(let s=0;s<2;s++){const a=k*3+s;idx.push(a,a+3,a+1,a+1,a+3,a+4)}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));g.setIndex(idx);g.computeVertexNormals();return tint(g,col)}
function palmVariant(h,bend){const curve=new THREE.CatmullRomCurve3([new THREE.Vector3(0,0,0),new THREE.Vector3(bend*.15,h*.35,0),new THREE.Vector3(bend*.55,h*.7,0),new THREE.Vector3(bend,h,0)]);
 const tg=new THREE.TubeGeometry(curve,16,1,9,false),p=tg.attributes.position,uv=tg.attributes.uv,c=new THREE.Vector3();
 for(let i=0;i<=16;i++){const t=i/16;curve.getPointAt(t,c);const r=.36-.15*t+.22*(1-t)**8;for(let j=0;j<=9;j++){const q=i*10+j;p.setXYZ(q,c.x+(p.getX(q)-c.x)*r,c.y+(p.getY(q)-c.y)*r,c.z+(p.getZ(q)-c.z)*r);uv.setX(q,uv.getX(q)*h/1.6)}}
 tg.computeVertexNormals();const top=curve.getPointAt(1),trunk=[tg];
 for(let k=0;k<4;k++){const b=new THREE.SphereGeometry(.16,8,6);b.translate(top.x+Math.cos(k*1.6)*.25,top.y-.25,top.z+Math.sin(k*1.6)*.25);trunk.push(b)}   // coconuts
 const crown=[];for(let k=0;k<13;k++)crown.push(frondGeo(rnd(3.8,5),rnd(.05,.75),k*.483+rnd(-.15,.15),rnd(.45,.9),pick([0xffffff,0xf0ffe0,0xe0f0c8]),top));
 for(let k=0;k<4;k++)crown.push(frondGeo(rnd(2.4,3),-1.25,rnd(0,6.3),.05,0x9a7a48,top));                       // dead brown fronds hanging down
 return{trunk:mergeG(trunk),crown:mergeC(crown)}}
const PALMS=[[8.5,.6],[10,1.4],[7.5,1],[11,2]].map(([h,b])=>palmVariant(h,b)),palmAt=PALMS.map(()=>[]);
// solid street things (lamp posts, tree trunks, bins, hydrants, benches) are kept as small circles in a grid of 6 m squares,
// so checking whether you bump into one only looks at the few squares around you, not at all ~2000 of them
const postG=new Map(),pkey=(i,j)=>(i+200)*1000+j+200;
function post(x,z,r){const k=pkey(Math.floor(x/6),Math.floor(z/6));let l=postG.get(k);if(!l)postG.set(k,l=[]);l.push([x,z,r])}
function hitPost(x,z,r){const i=Math.floor(x/6),j=Math.floor(z/6);for(let a=i-1;a<=i+1;a++)for(let b=j-1;b<=j+1;b++){const l=postG.get(pkey(a,b));if(l)for(const[px,pz,pr]of l){const d=pr+r;if((x-px)**2+(z-pz)**2<d*d)return true}}return false}
function palm(x,z){post(x,z,.32);palmAt[Math.floor(rand()*PALMS.length)].push([x,z,rnd(0,6.3),rnd(.85,1.12)])}
// ---------- the camera look: see gfx/post.ts. V switches between cinematic, balanced and fast ----------
const pipe=makePost(renderer,!lowGPU&&renderer.capabilities.isWebGL2),PS=pipe.state;
const draw=()=>{if(Q.half&&(shF^=1))renderer.shadowMap.needsUpdate=true;pipe.render(scene,camera)};
const fxp=makeEffects(scene);initWheels(scene);
// The detail level: chosen for this graphics chip, then lowered or raised by itself so driving stays smooth
let gfxMode=3,shF=0;
const QL=makeQuality(lowGPU,weakGPU,l=>{Q=l;PS.quality=l.post;PS.samples=l.aa;const S=sun.shadow,c=S.camera;
 if(S.mapSize.x!==l.shadow){S.mapSize.set(l.shadow,l.shadow);if(S.map){S.map.dispose();S.map=null}}
 c.left=c.bottom=-l.reach;c.right=c.top=l.reach;c.updateProjectionMatrix();renderer.shadowMap.autoUpdate=!l.half;renderer.shadowMap.needsUpdate=true;resize()});
QL.start();
// ---------- life by the sea: seagulls circling over the beach, sailboats bobbing out on the water ----------
const gulls=[],boats=[];
{const wing=new THREE.BufferGeometry();wing.setAttribute('position',new THREE.BufferAttribute(new Float32Array([0,0,-.12,0,0,.18,.75,.05,0]),3));wing.computeVertexNormals();
 const gm=new THREE.MeshStandardMaterial({color:0xf4f4f0,side:THREE.DoubleSide,roughness:.8}),bm=mat(0xf4f4f0),tipM=mat(0x333333);
 for(let k=0;k<10;k++){const g=new THREE.Group(),body=new THREE.Mesh(new THREE.SphereGeometry(.12,8,6),bm);body.scale.set(1,.9,2.4);g.add(body);
  const L=new THREE.Mesh(wing,gm),Rw=new THREE.Mesh(wing,gm);Rw.scale.x=-1;g.add(L,Rw);const tip=new THREE.Mesh(new THREE.ConeGeometry(.03,.12,5),mat(0xffb020));tip.rotation.x=Math.PI/2;tip.position.z=.32;g.add(tip);
  scene.add(g);gulls.push({g,L,R:Rw,cx:W+rnd(30,90),cz:rnd(20,W-20),r:rnd(12,30),y:rnd(9,18),a:rnd(0,6.3),s:rnd(.25,.45)*pick([1,-1]),f:rnd(0,6)})}
 const hullM=mat(0xf4f4f0),sailM=new THREE.MeshStandardMaterial({color:0xfffaf0,side:THREE.DoubleSide,roughness:.9}),stripeM=[mat(0x1fb5a8),mat(0xd7263d),mat(0x2b2d42)];
 for(let k=0;k<6;k++){const g=new THREE.Group(),hull=new THREE.Mesh(new THREE.CylinderGeometry(.9,.5,5,10,1,false,0,Math.PI),hullM);hull.rotation.set(Math.PI/2,0,Math.PI);hull.position.y=.35;hull.scale.set(1,1,.6);g.add(hull);
  const deck=new THREE.Mesh(new THREE.BoxGeometry(1.75,.08,4.8),pick(stripeM));deck.position.y=.38;g.add(deck);
  const mast=new THREE.Mesh(new THREE.CylinderGeometry(.05,.06,7,6),mat(0xb9b9b9));mast.position.y=3.8;g.add(mast);
  const sail=new THREE.BufferGeometry();sail.setAttribute('position',new THREE.BufferAttribute(new Float32Array([0,.8,-2,0,7,0,0,.8,.1]),3));sail.computeVertexNormals();g.add(new THREE.Mesh(sail,sailM));
  g.position.set(W+rnd(110,260),0,rnd(0,W));g.rotation.y=rnd(0,6.3);scene.add(g);boats.push({g,ph:rnd(0,6),v:rnd(.4,1.2)})}}
function lifeTick(dt){const t=skyU.time.value;
 for(const q of gulls){q.a+=q.s*dt;const x=q.cx+Math.cos(q.a)*q.r,z=q.cz+Math.sin(q.a)*q.r;q.g.position.set(x,q.y+Math.sin(t*.7+q.f)*1.2,z);q.g.rotation.y=Math.atan2(-Math.sin(q.a)*q.s,Math.cos(q.a)*q.s);
  const fl=Math.sin(t*6+q.f)*(Math.sin(t*.5+q.f)>0?.6:.1);q.L.rotation.z=fl;q.R.rotation.z=-fl}
 for(const b of boats){b.g.position.y=Math.sin(t*.9+b.ph)*.18;b.g.rotation.z=Math.sin(t*.7+b.ph)*.06;b.g.rotation.x=Math.sin(t*.6+b.ph*2)*.04;b.g.translateZ(b.v*dt);
  if(b.g.position.x<W+90)b.g.rotation.y+=dt*.3}}
// ---------- leafy street trees ----------
const leafT=tex(256,256,g=>{const leaf=(x,y,a,L,c)=>{g.save();g.translate(x,y);g.rotate(a);const gr=g.createLinearGradient(0,-L*.3,0,L*.3);gr.addColorStop(0,c[0]);gr.addColorStop(1,c[1]);g.fillStyle=gr;
  g.beginPath();g.moveTo(-L,0);g.bezierCurveTo(-L*.4,-L*.42,L*.45,-L*.4,L,0);g.bezierCurveTo(L*.45,L*.4,-L*.4,L*.42,-L,0);g.fill();g.strokeStyle='rgba(20,45,15,.45)';g.lineWidth=1;g.beginPath();g.moveTo(-L*.9,0);g.lineTo(L*.85,0);g.stroke();g.restore()};
 const C=[['#5f9e45','#2f6526'],['#6fae4f','#3b7430'],['#4c8a3a','#24561f'],['#7cba5a','#477f34'],['#3f7a31','#1f4a1b'],['#8bbf5e','#55893a']];
 for(let k=0;k<26;k++){const cx=rnd(30,226),cy=rnd(30,226),a0=rnd(0,6.3);g.strokeStyle='#4a3a28';g.lineWidth=1.6;g.beginPath();g.moveTo(cx,cy);g.lineTo(cx+Math.cos(a0)*26,cy+Math.sin(a0)*26);g.stroke();   // a twig
  for(let q=0;q<9;q++){const t=rnd(0,1),a=a0+rnd(-1.3,1.3),L=rnd(7,12),x=cx+Math.cos(a0)*26*t+Math.cos(a)*L*.9,y=cy+Math.sin(a0)*26*t+Math.sin(a)*L*.9;leaf(x,y,a,L,pick(C))}}});
const bark2T=tex(128,256,g=>{g.fillStyle='#6e5a47';g.fillRect(0,0,128,256);for(let k=0;k<1400;k++){const v=rnd(-30,30)|0;g.fillStyle=`rgb(${110+v},${92+v},${74+v})`;g.fillRect(rnd(0,128),rnd(0,256),rnd(2,6),rnd(4,16))}
 for(let x=0;x<128;x+=rnd(7,13)){g.strokeStyle='rgba(30,22,15,.7)';g.lineWidth=rnd(1.5,3);g.beginPath();g.moveTo(x,0);for(let y=0;y<=256;y+=16)g.lineTo(x+Math.sin(y*.05+x)*3+rnd(-1.5,1.5),y);g.stroke()}});
const[leafM,leafD]=leafy(leafT),trunkM=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.95,map:rep(bark2T,2,2)});
function treeVariant(h){const trunk=[],crown=[],cx=0,cy=h,cz=0;
 const t=new THREE.CylinderGeometry(.13,.2,h,8);t.translate(0,h/2,0);trunk.push(t);
 for(let k=0;k<7;k++){const b=new THREE.CylinderGeometry(.035,.085,rnd(1.4,2),6);b.translate(0,.8,0);b.rotateZ(rnd(.45,.9));b.rotateY(k*.9+rnd(-.3,.3));b.translate(0,h-rnd(.3,1.1),0);trunk.push(b)}
 const blobs=[[0,0,0,1.5],[.9,.3,.3,1.1],[-.8,.2,-.4,1.1],[.2,.8,-.7,1],[-.3,-.3,.9,1],[.7,-.2,-.8,.9],[-.9,.6,.6,.9]];
 for(const[bx,by,bz,br]of blobs)for(let k=0;k<20;k++){const n=new THREE.Vector3(rnd(-1,1),rnd(-.6,1),rnd(-1,1)).normalize(),q=new THREE.PlaneGeometry(1.25,1.25);
  q.lookAt(n);q.translate(cx+bx+n.x*br*.75,cy+by+n.y*br*.75+.6,cz+bz+n.z*br*.75);
  const p=q.attributes.position,nr=q.attributes.normal;for(let i=0;i<4;i++){const o=new THREE.Vector3(p.getX(i)-cx,p.getY(i)-cy-.6,p.getZ(i)-cz).normalize();nr.setXYZ(i,o.x,o.y,o.z)}   // soft, round lighting
  const dark=.62+.38*Math.max(0,n.y*.5+.5);crown.push(tint(q,new THREE.Color(pick([0xffffff,0xeaf5dc,0xd8ecc0,0xf2ecc8])).multiplyScalar(dark).getHex()))}   // leaves deep inside and underneath are in shade
 return{trunk:mergeG(trunk),crown:mergeC(crown)}}
const TREES=[treeVariant(3.4),treeVariant(4)],treeAt=TREES.map(()=>[]);
function streetTree(x,z){post(x,z,.25);treeAt[Math.floor(rand()*TREES.length)].push([x,z,rnd(0,6.3),rnd(.85,1.15)])}
// all trees of one shape are ONE InstancedMesh: hundreds of trees for the price of one
const sideY=(x,z)=>{const u=((x+R/2)%C+C)%C,w=((z+R/2)%C+C)%C;return x>0&&x<W&&z>0&&z<W&&u>R&&w>R?.3:0};   // standing on a sidewalk?
function plantAll(){const o=new THREE.Object3D();
 const inst=(geo,m,depth,list)=>{if(!list.length)return;const im=new THREE.InstancedMesh(geo,m,list.length);list.forEach(([x,z,r,s],k)=>{o.position.set(x,sideY(x,z),z);o.rotation.set(0,r,0);o.scale.setScalar(s);o.updateMatrix();im.setMatrixAt(k,o.matrix)});
  im.castShadow=true;im.receiveShadow=true;im.frustumCulled=false;if(depth)im.customDepthMaterial=depth;scene.add(im)};
 PALMS.forEach((v,k)=>{inst(v.trunk,barkM,null,palmAt[k]);inst(v.crown,frondM,frondD,palmAt[k])});
 TREES.forEach((v,k)=>{inst(v.trunk,trunkM,null,treeAt[k]);inst(v.crown,leafM,leafD,treeAt[k])})}
seedRand(20261);   // from here to plantAll() the town is built from a fixed recipe: the same streets, shops and trees for every player
const solids=[],parks=[],doors=[],doorsBy={},bt=batcher();
// sidewalk: square paving stones with grout lines; the sides of the slab are the concrete curb
const paverT=tex(256,256,g=>{for(let i=0;i<4;i++)for(let j=0;j<4;j++){const v=rnd(-12,12);g.fillStyle=`rgb(${(200+v)|0},${(192+v)|0},${(180+v)|0})`;g.fillRect(i*64,j*64,64,64);
 for(let k=0;k<180;k++){g.fillStyle=`rgba(0,0,0,${rnd(0,.08)})`;g.fillRect(i*64+rnd(0,64),j*64+rnd(0,64),2,2)}}
 g.fillStyle='#8f877b';for(let k=0;k<4;k++){g.fillRect(k*64,0,3,256);g.fillRect(0,k*64,256,3)}});
const paverN=nmap(128,128,g=>{g.fillStyle=grey(180);g.fillRect(0,0,128,128);g.fillStyle=grey(40);for(let k=0;k<4;k++){g.fillRect(k*32,0,2,128);g.fillRect(0,k*32,128,2)}
 for(let k=0;k<1500;k++){g.fillStyle=grey(rnd(150,210));g.fillRect(rnd(0,128),rnd(0,128),1,1)}},3);
const paverM=groundLook(new THREE.MeshStandardMaterial({color:0xd0ccc6,map:paverT,normalMap:paverN,roughness:.88}),.4);
const walkM=groundLook(new THREE.MeshStandardMaterial({color:0x9f9b95,roughness:.9}),.4),parkM=new THREE.MeshStandardMaterial({map:rep(grassT(),7,7),normalMap:rep(grassN(),7,7),roughness:.95});
const scaleUV=(g,su,sv)=>{const uv=g.attributes.uv;for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*su,uv.getY(i)*sv);return g};
// building walls: painted stucco in pastel colours, red brick, and modern glass towers
const FAC={stucco:facade('stucco'),brick:facade('brick'),glass:facade('glass')};
const fm=(f,c)=>roomWindows(new THREE.MeshStandardMaterial({color:c,map:f.c,normalMap:f.h,roughnessMap:f.r,roughness:1,metalness:0,envMapIntensity:1.15}));
const bmats=[...[0xd9a892,0xa9bfb0,0xdccfa6,0xa9b8c6,0xd8bdb6,0xdcd7cc,0xcfa878].map(c=>fm(FAC.stucco,c)),fm(FAC.brick,0xffffff),fm(FAC.brick,0xe8d2c2),fm(FAC.glass,0x9aa3ab),fm(FAC.glass,0x7f8d99)];
const towerM=bmats.slice(-2);   // tall buildings in the centre are more often glass
const neonM=[0xff4f7b,0x2fe6d3,0xffd23f].map(c=>new THREE.MeshBasicMaterial({color:c,toneMapped:false}));
const storeM=shopWindows(new THREE.MeshStandardMaterial({map:SF.c,normalMap:SF.h,roughnessMap:SF.r,roughness:1}));
const ledgeM=mat(0xbdb5a8),roofM=new THREE.MeshStandardMaterial({color:0x6f6c68,roughness:.95}),acM=new THREE.MeshStandardMaterial({color:0xc9ccd1,metalness:.6,roughness:.4}),tankM=mat(0x9a7b5b),frameM=mat(0x2a2522);
// glass shop door: aluminium frame, a push bar and an OPEN sign, lit from inside at night
const doorT=tex(128,256,g=>{g.fillStyle='#9aa1a9';g.fillRect(0,0,128,256);const gr=g.createLinearGradient(0,0,0,256);gr.addColorStop(0,'#cfe0ea');gr.addColorStop(.5,'#8a7a62');gr.addColorStop(1,'#4a4038');
 g.fillStyle=gr;g.fillRect(12,12,104,220);g.fillStyle='#c9ced4';g.fillRect(10,128,108,8);g.fillStyle='#d7263d';g.fillRect(36,60,56,20);g.fillStyle='#fff';g.font='bold 15px Arial,sans-serif';g.textAlign='center';g.fillText('OPEN',64,76);
 g.fillStyle='rgba(255,255,255,.25)';g.beginPath();g.moveTo(12,12);g.lineTo(60,12);g.lineTo(12,120);g.fill()});
const doorM=new THREE.MeshStandardMaterial({map:doorT,roughness:.2,metalness:.2,emissive:0xffcf80,emissiveMap:doorT,emissiveIntensity:0}),lampHeadM=new THREE.MeshStandardMaterial({color:0xeeeeee,emissive:0xfff0b0,emissiveIntensity:0});
// striped fabric awnings with a scalloped edge
const awnM=[['#d7263d','#f4efe6'],['#1fb5a8','#f4efe6'],['#2b6f77','#e9d8a6'],['#ffd23f','#f4efe6'],['#3a3f8f','#f4efe6'],['#2f7d32','#f4efe6']].map(([a,b])=>new THREE.MeshStandardMaterial({roughness:.95,side:THREE.DoubleSide,
 map:tex(128,64,g=>{for(let k=0;k<8;k++){g.fillStyle=k%2?b:a;g.fillRect(k*16,0,16,64)}g.fillStyle='rgba(0,0,0,.12)';g.fillRect(0,56,128,8)})}));
const signM=SHOPS.map((s,k)=>new THREE.MeshBasicMaterial({toneMapped:false,map:tex(256,64,g=>{const gr=g.createLinearGradient(0,0,0,64);gr.addColorStop(0,'#2a2d3d');gr.addColorStop(1,'#14161f');g.fillStyle=gr;g.fillRect(0,0,256,64);
 g.strokeStyle='#8d949c';g.lineWidth=4;g.strokeRect(2,2,252,60);const c=['#ff4f7b','#2fe6d3','#ffd23f'][k%3];g.fillStyle=c;g.shadowColor=c;g.shadowBlur=10;g.font='bold 32px Georgia,serif';g.textAlign='center';g.textBaseline='middle';g.fillText(s,128,34);g.shadowBlur=0})}));
const balcM=new THREE.MeshStandardMaterial({color:0x5d6f78,roughness:.08,metalness:.35});
const glowM=[doorM,lampHeadM];   // these light up at night
function building(x,z,w,d,h,sides,i,j){const top=h+.3;
 bt.add(h>32&&rand()<.55?pick(towerM):pick(bmats),bgeo(w,h,d),x,top-h/2,z);solids.push({x0:x-w/2,x1:x+w/2,z0:z-d/2,z1:z+d/2,top});
 bt.add(storeM,bgeo(w+.12,3.8,d+.12,8,3.8),x,2.2,z);                         // shop windows on the ground floor
 bt.add(ledgeM,new THREE.BoxGeometry(w+.5,.25,d+.5),x,4.2,z);                 // ledge above the shops
 bt.add(ledgeM,new THREE.BoxGeometry(w+.6,.45,d+.6),x,top-.1,z);              // cornice round the roof
 bt.add(roofM,new THREE.BoxGeometry(w-.4,.12,d-.4),x,top+.15,z);
 if(h>9){for(const[sx,sz]of[[-1,-1],[1,-1],[-1,1],[1,1]])bt.add(ledgeM,new THREE.BoxGeometry(.6,top-4.3,.6),x+sx*(w/2-.12),(top+4.3)/2,z+sz*(d/2-.12));   // stone corners
  for(let y=12.3;y<top-3;y+=8)bt.add(ledgeM,new THREE.BoxGeometry(w+.24,.2,d+.24),x,y,z)}   // and a stone band every two floors
 for(let k=Math.floor(rnd(1,4));k--;)bt.add(acM,new THREE.BoxGeometry(1.6,1,1.2),x+rnd(2-w/2,w/2-2),top+.7,z+rnd(2-d/2,d/2-2));   // air conditioners
 if(h>22&&rand()<.6)bt.add(tankM,new THREE.CylinderGeometry(1.2,1.2,2.4,12),x+rnd(2-w/2,w/2-2),top+1.4,z+rnd(2-d/2,d/2-2));  // water tank
 if(h>40)bt.add(acM,new THREE.CylinderGeometry(.08,.08,7,6),x,top+3.6,z);     // antenna
 if(h>14&&rand()<.16)bt.add(pick(neonM),new THREE.BoxGeometry(w+.66,.12,d+.66),x,top-.42,z);
 // balconies on the side facing the street: a slab, a glass front and a handrail on every floor
 if(h>9&&h<48&&rand()<.55){const[bx,bz]=pick(sides),len=(bx?d:w)-1.6;for(let y=4.3;y+3.4<top;y+=4){const cx=x+bx*(w/2+.55),cz=z+bz*(d/2+.55),sz=(a,b,c)=>bx?new THREE.BoxGeometry(c,b,a):new THREE.BoxGeometry(a,b,c);
  if(y>5)bt.add(ledgeM,sz(len,.14,1.1),cx,y+.02,cz);if(y>5){bt.add(balcM,sz(len,.85,.04),cx+bx*.5,y+.55,cz+bz*.5);bt.add(frameM,sz(len,.05,.07),cx+bx*.5,y+1.02,cz+bz*.5);
   for(let q=-len/2+.05;q<=len/2;q+=2.1)bt.add(frameM,new THREE.BoxGeometry(.05,1,.05),cx+bx*.5+(bx?0:q),y+.55,cz+bz*.5+(bx?q:0))}}}
 // a front door with a shop sign and an awning, on a side that faces the street
 const[nx,nz]=pick(sides),ry=Math.atan2(nx,nz),al=rnd(-1,1)*Math.max(0,(nx?d:w)/2-3),fx=nx?x+nx*w/2:x+al,fz=nz?z+nz*d/2:z+al,si=Math.floor(rand()*SHOPS.length);
 bt.add(frameM,new THREE.BoxGeometry(2.1,2.9,.2),fx+nx*.06,1.75,fz+nz*.06,ry);
 bt.add(doorM,new THREE.BoxGeometry(1.6,2.6,.14),fx+nx*.1,1.6,fz+nz*.1,ry);
 bt.add(signM[si],new THREE.BoxGeometry(3.4,.7,.14),fx+nx*.16,3.65,fz+nz*.16,ry);
 const am=pick(awnM),aw=new THREE.BoxGeometry(3.6,.06,1.5);aw.rotateX(.3);bt.add(am,aw,fx+nx*.8,3.2,fz+nz*.8,ry);
 const va=new THREE.BoxGeometry(3.6,.32,.03);va.translate(0,0,.72);bt.add(am,va,fx+nx*.8,2.84,fz+nz*.8,ry);   // the hanging front edge
 if(h<45&&rand()<.45){const o=sides.filter(q=>q[0]!==nx||q[1]!==nz);if(o.length)ladder(x,z,w,d,h,pick(o))}   // some buildings have a fire-escape ladder
 // where people on the sidewalk loop turn off to walk in
 const bx=i*C+R/2+1.2,bz=j*C+R/2+1.2,lx=nx?(nx>0?S4:0):clamp(fx-bx,0,S4),lz=nz?(nz>0?S4:0):clamp(fz-bz,0,S4),ox=fx+nx*1.1,oz=fz+nz*1.1;
 const dr={x:fx,z:fz,nx,nz,ox,oz,px:bx+lx,pz:bz+lz,t:nearPer(bx,bz,bx+lx,bz+lz),name:SHOPS[si],si,pp:{x:ox,z:oz,h:ry}};
 doors.push(dr);(doorsBy[i*N+j]||(doorsBy[i*N+j]=[])).push(dr)}
// ---------- family houses at the edge of town: a lawn, a picket fence, a tiled roof, and a door you can go through ----------
const tileT=tex(128,128,g=>{g.fillStyle='#b5523b';g.fillRect(0,0,128,128);for(let r=0;r<8;r++)for(let k=0;k<9;k++){const x=k*16-(r%2)*8,y=r*16;
 g.fillStyle=`rgb(${150+rnd(-20,30)|0},${70+rnd(-15,20)|0},${50+rnd(-10,15)|0})`;g.beginPath();g.ellipse(x+8,y+12,8,7,0,0,Math.PI);g.fill();g.fillStyle='rgba(0,0,0,.25)';g.fillRect(x,y+15,16,1)}});
const tileM=new THREE.MeshStandardMaterial({map:rep(tileT,3,3),roughness:.8}),houseM=[0xf7efe2,0xf0d8b8,0xdde2dc,0xf2e6bf,0xdbe0cc,0xe8cdc0].map(c=>new THREE.MeshStandardMaterial({color:c,roughness:.92,map:FAC.stucco.h,normalMap:FAC.stucco.h,normalScale:new THREE.Vector2(.3,.3)}));
const fenceM=mat(0xf4f4f0),doorWoodM=new THREE.MeshStandardMaterial({color:0x7a4a2a,roughness:.6}),winM=new THREE.MeshStandardMaterial({color:0x1d2a36,roughness:.05,metalness:.4,emissive:0xffcf80,emissiveIntensity:0}),lawnM=parkM;
glowM.push(winM);
function house(x,z,w,d,face,lot){const[nx,nz]=face,hh=rnd(3.2,3.6),rh=rnd(1.8,2.4),ry=Math.atan2(nx,nz);
 bt.add(pick(houseM),new THREE.BoxGeometry(w,hh,d),x,.3+hh/2,z);solids.push({x0:x-w/2,x1:x+w/2,z0:z-d/2,z1:z+d/2,top:.3+hh+1.6});
 // a gable roof: a triangle pushed out along the house, the ridge running across the front
 const along=nx?d:w,across=nx?w:d,s=new THREE.Shape();s.moveTo(-across/2-.45,0);s.lineTo(across/2+.45,0);s.lineTo(0,rh);s.lineTo(-across/2-.45,0);
 const rg=new THREE.ExtrudeGeometry(s,{depth:along+.6,bevelEnabled:false});rg.translate(0,0,-(along+.6)/2);if(!nx)rg.rotateY(Math.PI/2);
 bt.add(tileM,rg,x,.3+hh,z);bt.add(mat(0x8a3b2b),new THREE.BoxGeometry(.7,1.6,.7),x+(nx?0:w*.25),.3+hh+rh*.6,z+(nx?d*.25:0));   // chimney
 // the front: door, a little porch roof, a step, windows either side
 const fx=x+nx*w/2,fz=z+nz*d/2,sx=nz,sz=-nx;   // (sx,sz) runs along the front wall
 bt.add(doorWoodM,new THREE.BoxGeometry(1.1,2.2,.12),fx+nx*.04,1.4,fz+nz*.04,ry);bt.add(fenceM,new THREE.BoxGeometry(1.4,2.45,.08),fx+nx*.01,1.5,fz+nz*.01,ry);
 bt.add(mat(0xd9c9a8),new THREE.BoxGeometry(2,.15,1),fx+nx*.5,.37,fz+nz*.5,ry);bt.add(tileM,new THREE.BoxGeometry(2.4,.1,1.4),fx+nx*.7,2.75,fz+nz*.7,ry);
 for(const o of[-1,1]){const wx=fx+sx*o*along*.3+nx*.04,wz=fz+sz*o*along*.3+nz*.04;bt.add(fenceM,new THREE.BoxGeometry(1.5,1.3,.1),wx,1.9,wz,ry);bt.add(winM,new THREE.BoxGeometry(1.3,1.1,.12),wx+nx*.02,1.9,wz+nz*.02,ry)}
 for(const o of[-1,1]){const wx=x+(nx?0:o*w/2),wz=z+(nx?o*d/2:0);bt.add(winM,new THREE.BoxGeometry(nx?1.2:.12,1.1,nx?.12:1.2),wx+(nx?0:o*.03),1.9,wz+(nx?o*.03:0))}   // side windows
 // lawn and a white picket fence round the lot, with a gap for the path
 plane(lot.x0+.4,lot.x1-.4,lot.z0+.4,lot.z1-.4,.31,lawnM);
 const L=[[lot.x0+.5,lot.z0+.5,lot.x1-.5,lot.z0+.5],[lot.x1-.5,lot.z0+.5,lot.x1-.5,lot.z1-.5],[lot.x1-.5,lot.z1-.5,lot.x0+.5,lot.z1-.5],[lot.x0+.5,lot.z1-.5,lot.x0+.5,lot.z0+.5]];
 for(const[a,b,c,e]of L){const len=Math.hypot(c-a,e-b),n=Math.round(len/.45);for(let k=0;k<=n;k++){const px=a+(c-a)*k/n,pz=b+(e-b)*k/n;
   if(Math.abs((px-fx)*sx+(pz-fz)*sz)<.9&&(px-fx)*nx+(pz-fz)*nz>0)continue;bt.add(fenceM,new THREE.BoxGeometry(.08,.9,.06),px,.75,pz)}}
 const edge=nx>0?lot.x1-fx:nx<0?fx-lot.x0:nz>0?lot.z1-fz:fz-lot.z0;bt.add(mat(0xd9c9a8),new THREE.BoxGeometry(nx?edge:1.2,.02,nx?1.2:edge),fx+nx*edge/2,.33,fz+nz*edge/2);   // garden path
 const ox=fx+nx*1.3,oz=fz+nz*1.3;doors.push({x:fx,z:fz,nx,nz,ox,oz,name:'Home',home:true,pp:{x:ox,z:oz,h:ry}})}
// ---------- fire-escape ladders: climb onto a roof (the police on foot can't follow you up there) ----------
const ladders=[];
function ladder(x,z,w,d,h,side){const[nx,nz]=side,top=h+.3,lx=x+nx*(w/2+.12),lz=z+nz*(d/2+.12),ry=Math.atan2(nx,nz);
 for(const o of[-.28,.28])bt.add(frameM,new THREE.BoxGeometry(.05,top+1,.05),lx+nz*o,(top+1)/2,lz-nx*o);
 for(let y=.4;y<top;y+=.4)bt.add(frameM,new THREE.BoxGeometry(.56,.035,.035),lx,y,lz,ry);
 ladders.push({x:lx+nx*.7,z:lz+nz*.7,tx:lx-nx*1.3,tz:lz-nz*1.3,top,b:{x0:x-w/2,x1:x+w/2,z0:z-d/2,z1:z+d/2}})}
for(let i=0;i<N;i++)for(let j=0;j<N;j++){
 const x0=i*C+R/2,z0=j*C+R/2,cx=x0+B/2,cz=z0+B/2,down=Math.max(0,1-Math.hypot(i-3.5,j-3.5)/4.5);
 bt.add(walkM,new THREE.BoxGeometry(B,.3,B),cx,.15,cz);const pv=scaleUV(new THREE.PlaneGeometry(B-.3,B-.3),(B-.3)/2,(B-.3)/2);pv.rotateX(-Math.PI/2);bt.add(paverM,pv,cx,.302,cz);
 if(rand()<.12&&i<N-1){parks.push([x0,z0]);plane(x0+2,x0+B-2,z0+2,z0+B-2,.32,parkM);for(let k=0;k<5;k++)palm(rnd(x0+6,x0+B-6),rnd(z0+6,z0+B-6))}
 else if((i===0||j===0||i===N-1||j===N-1)&&rand()<.55){const L=(B-6)/2;   // the edge of town: family houses
  for(const a of[0,1])for(const b of[0,1]){const lot={x0:x0+3+L*a,x1:x0+3+L*(a+1),z0:z0+3+L*b,z1:z0+3+L*(b+1)};house((lot.x0+lot.x1)/2,(lot.z0+lot.z1)/2,rnd(8,9.5),rnd(7,8.5),pick([[a?1:-1,0],[0,b?1:-1]]),lot)}}
 else if(rand()<.3)building(cx,cz,B-7,B-7,rnd(8,18)+down*rnd(20,55),[[1,0],[-1,0],[0,1],[0,-1]],i,j);
 else{const L=(B-6)/2;for(const a of[0,1])for(const b of[0,1])building(x0+3+L*a+L/2,z0+3+L*b+L/2,rnd(L-4,L-1),rnd(L-4,L-1),rnd(6,14)+down*rnd(10,45),[[a?1:-1,0],[0,b?1:-1]],i,j)}}
bt.flush(true);
// street lamps: one lamp shape drawn hundreds of times (an InstancedMesh) costs about the same as drawing it once
let lampGlow=null;
{const lp=[];for(let i=0;i<N;i++)for(let j=0;j<N;j++){const x0=i*C+R/2,z0=j*C+R/2;for(const u of[8,20,32])lp.push([x0+u,z0+.7,Math.PI],[x0+u,z0+B-.7,0],[x0+.7,z0+u,-Math.PI/2],[x0+B-.7,z0+u,Math.PI/2])}
 const pole=new THREE.CylinderGeometry(.07,.11,5.4,6);pole.translate(0,3,0);const arm=new THREE.BoxGeometry(.08,.08,1.5);arm.translate(0,5.6,.7);
 const head=new THREE.BoxGeometry(.32,.14,.62);head.translate(0,5.55,1.35);
 const o=new THREE.Object3D(),poles=new THREE.InstancedMesh(mergeG([pole,arm]),mat(0x3b3f46),lp.length),heads=new THREE.InstancedMesh(head,lampHeadM,lp.length);
 lp.forEach(([x,z,r],k)=>{post(x,z,.13);o.position.set(x,0,z);o.rotation.y=r;o.updateMatrix();poles.setMatrixAt(k,o.matrix);heads.setMatrixAt(k,o.matrix)});
 poles.castShadow=true;poles.frustumCulled=heads.frustumCulled=false;scene.add(poles,heads);
 const gp=new Float32Array(lp.length*3);lp.forEach(([x,z,r],k)=>{gp[k*3]=x+Math.sin(r)*1.35;gp[k*3+1]=5.4;gp[k*3+2]=z+Math.cos(r)*1.35});const pg=new THREE.BufferGeometry();pg.setAttribute('position',new THREE.BufferAttribute(gp,3));
 lampGlow=new THREE.Points(pg,new THREE.PointsMaterial({size:3.2,map:tex(64,64,g=>{const r=g.createRadialGradient(32,32,0,32,32,32);r.addColorStop(0,'rgba(255,236,190,1)');r.addColorStop(.25,'rgba(255,210,140,.5)');r.addColorStop(1,'rgba(255,200,120,0)');g.fillStyle=r;g.fillRect(0,0,64,64)}),
  color:0xffe2b0,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false}));lampGlow.frustumCulled=false;scene.add(lampGlow)}   // a soft glow round each lamp at night
for(let z=-R;z<W+R;z+=13)palm(W+R/2+4+rnd(0,6),z);
for(let k=0;k<40;k++){const t=rnd(-R,W+R),e=rnd(12,40);palm(-R/2-e,t);palm(t,-R/2-e);palm(t,W+R/2+e)}
// things on the beach: striped umbrellas with towels and loungers under them, and a lifeguard tower
{const bt2=batcher(),stripes=(a,b)=>new THREE.MeshStandardMaterial({roughness:.9,side:THREE.DoubleSide,map:tex(128,32,g=>{for(let k=0;k<8;k++){g.fillStyle=k%2?b:a;g.fillRect(k*16,0,16,32)}})});
 const umb=[stripes('#d7263d','#f4efe6'),stripes('#1fb5a8','#f4efe6'),stripes('#ffd23f','#ff6b5b'),stripes('#3a86ff','#ffffff')];
 const towel=[0xff6b5b,0x1fb5a8,0xffd23f,0x9b5de5,0xf15bb5,0x3a86ff].map(c=>mat(c)),poleM=mat(0xf4efe6),woodM=mat(0xb58a5a),redM=mat(0xd7263d),whiteM=mat(0xf4f4f0);
 for(let z=12;z<W-8;z+=rnd(16,30)){const x=W+rnd(30,54),r=rnd(0,6.3);
  const pole=new THREE.CylinderGeometry(.04,.04,2.5,6);pole.translate(0,1.25,0);bt2.add(poleM,pole,x,0,z);
  const top=new THREE.ConeGeometry(1.7,.55,8,1,true);top.translate(0,2.45,0);bt2.add(pick(umb),top,x,0,z,r);post(x,z,.12);
  for(const s of[-1,1])if(rand()<.75){const tw=new THREE.BoxGeometry(.9,.015,1.8);bt2.add(pick(towel),tw,x+s*1.1,.03,z+rnd(-.4,.4),rnd(-.2,.2))}
  if(rand()<.5){const lx=x+rnd(-1.4,1.4),lz=z+2.2;bt2.add(whiteM,new THREE.BoxGeometry(.7,.08,1.4),lx,.35,lz);
   const back=new THREE.BoxGeometry(.7,.08,.7);back.rotateX(-.9);bt2.add(whiteM,back,lx,.55,lz+.85);
   for(const[a,b]of[[-.3,-.6],[.3,-.6],[-.3,.6],[.3,.6]])bt2.add(whiteM,new THREE.BoxGeometry(.05,.35,.05),lx+a,.17,lz+b);post(lx,lz+.3,.5)}}
 for(const tz of[W*.3,W*.72]){const tx=W+46;                                        // lifeguard towers: legs, a hut and a ramp
  for(const[a,b]of[[-1,-1],[1,-1],[-1,1],[1,1]]){bt2.add(woodM,new THREE.BoxGeometry(.15,2.4,.15),tx+a*1.1,1.2,tz+b*1.1);post(tx+a*1.1,tz+b*1.1,.15)}
  bt2.add(woodM,new THREE.BoxGeometry(2.6,.15,2.6),tx,2.45,tz);bt2.add(whiteM,new THREE.BoxGeometry(2.2,1.6,2.2),tx,3.3,tz);
  bt2.add(redM,new THREE.BoxGeometry(2.6,.12,2.6),tx,4.15,tz);bt2.add(new THREE.MeshStandardMaterial({color:0x223344,roughness:.1,metalness:.3}),new THREE.BoxGeometry(2.24,.6,1.6),tx,3.45,tz);
  const ramp=new THREE.BoxGeometry(1,.08,3.4);ramp.rotateX(-.62);bt2.add(woodM,ramp,tx-2.4,1.25,tz,Math.PI/2);
  bt2.add(redM,new THREE.BoxGeometry(.05,1.2,.8),tx+1.15,4.8,tz)}                         // a red flag
 bt2.flush(true)}
// ---------- street details: crosswalks, traffic lights, benches, bins, hydrants, manholes, trees ----------
const onMap=(i,j)=>i>=0&&i<=N&&j>=0&&j<=N,nearDoorPt=(x,z,r)=>doors.some(d=>(d.x-x)**2+(d.z-z)**2<r*r);
function many(geo,m,list,shadow=true){if(!list.length)return null;const o=new THREE.Object3D(),im=new THREE.InstancedMesh(geo,m,list.length);
 list.forEach(([x,y,z,r],k)=>{o.position.set(x,y,z);o.rotation.set(0,r||0,0);o.updateMatrix();im.setMatrixAt(k,o.matrix)});im.castShadow=shadow;im.receiveShadow=true;im.frustumCulled=false;scene.add(im);return im}
const TL={};{
 // zebra crossings on every road leaving every crossroads
 const stripe=new THREE.PlaneGeometry(.55,3.2);stripe.rotateX(-Math.PI/2);const zs=[],holes=[];
 for(let i=0;i<=N;i++)for(let j=0;j<=N;j++)for(let d=0;d<4;d++){if(!onMap(i+DX[d],j+DZ[d]))continue;const cx=i*C+DX[d]*(R/2+2),cz=j*C+DZ[d]*(R/2+2);
  for(let k=-5;k<=5;k++){const o=k*1.15;zs.push(DX[d]?[cx,.025,cz+o,Math.PI/2]:[cx+o,.025,cz,0])}}
 many(stripe,groundLook(new THREE.MeshStandardMaterial({color:0xeeeeea,roughness:.65,transparent:true}),.45,false,true),zs,false);
 for(let k=0;k<70;k++){const a=Math.floor(rnd(0,N+1))*C+rnd(-2.5,2.5),b=Math.floor(rnd(0,N))*C+R/2+rnd(3,B-3);holes.push(rand()<.5?[a,.022,b]:[b,.022,a])}
 const disc=new THREE.CylinderGeometry(.42,.42,.02,16);many(disc,new THREE.MeshStandardMaterial({color:0x3a3a3c,metalness:.7,roughness:.5}),holes,false);
 // traffic lights on every corner of every crossroads: a pole, and two signal boxes (one for each road)
 const poles=[],boxes=[],bulbs={x:[[],[],[]],z:[[],[],[]]};
 for(let i=0;i<=N;i++)for(let j=0;j<=N;j++)for(const[sx,sz]of[[1,1],[1,-1],[-1,1],[-1,-1]]){const x=i*C+sx*(R/2+.5),z=j*C+sz*(R/2+.5);if(x<0||x>W||z<0||z>W)continue;
  poles.push([x,0,z]);post(x,z,.13);boxes.push([x,3.4,z,0]);boxes.push([x,3.4,z,Math.PI/2]);
  for(let c=0;c<3;c++){const y=3.75-c*.33;for(const f of[1,-1]){bulbs.z[c].push([x,y,z+f*.17]);bulbs.x[c].push([x+f*.17,y,z])}}}
 const poleG=new THREE.CylinderGeometry(.06,.08,4.2,8);poleG.translate(0,2.1,0);const metal=new THREE.MeshStandardMaterial({color:0x2e3236,metalness:.6,roughness:.45});
 many(poleG,metal,poles);many(new THREE.BoxGeometry(.3,1.05,.3),new THREE.MeshStandardMaterial({color:0x1d2024,roughness:.6}),boxes);
 const bulbG=new THREE.SphereGeometry(.11,6,4),cols=[0xff2a2a,0xffb020,0x2aff6a];
 for(const ax of['x','z'])TL[ax]=cols.map((c,k)=>{const m=new THREE.MeshStandardMaterial({color:0x222222,emissive:c,emissiveIntensity:.1,toneMapped:false});many(bulbG,m,bulbs[ax][k],false);return m});
 // benches, bins and fire hydrants along the sidewalks; leafy trees in iron grates near the curb
 const seats=[],legs=[],bins=[],hyd=[],grates=[];
 for(let i=0;i<N;i++)for(let j=0;j<N;j++){const x0=i*C+R/2,z0=j*C+R/2;if(parks.some(p=>p[0]===x0&&p[1]===z0))continue;
  const side=(u,off)=>[[x0+u,z0+off,0],[x0+u,z0+B-off,Math.PI],[x0+off,z0+u,Math.PI/2],[x0+B-off,z0+u,-Math.PI/2]];
  for(const u of[14,26])for(const[x,z]of side(u,.75))if(!nearDoorPt(x,z,3.2)){streetTree(x,z);grates.push([x,.305,z])}
  for(const[x,z,r]of side(rnd(3,6),2.15))if(!nearDoorPt(x,z,3)&&rand()<.6){for(const e of[-.5,.5])post(x+Math.cos(r)*e,z-Math.sin(r)*e,.42);seats.push([x,.3,z,r+Math.PI]);legs.push([x,.3,z,r+Math.PI])}
  for(const[x,z]of side(rnd(33,37),.55))if(!nearDoorPt(x,z,2.5)&&rand()<.5){bins.push([x,.3,z]);post(x,z,.3)}
  if(rand()<.7){const[x,z]=pick(side(rnd(16,24),.45));if(!nearDoorPt(x,z,2.5)){hyd.push([x,.3,z]);post(x,z,.2)}}}
 const wood=new THREE.MeshStandardMaterial({color:0x9a6a43,roughness:.8,map:barkT});
 const seatG=mergeG([0,1,2].map(k=>{const b=new THREE.BoxGeometry(1.7,.04,.11);b.translate(0,.46,-.13+k*.13);return b}).concat([0,1].map(k=>{const b=new THREE.BoxGeometry(1.7,.11,.04);b.rotateX(-.2);b.translate(0,.62+k*.15,-.24-k*.03);return b})));
 const legG=mergeG([-.75,.75].flatMap(x=>{const a=new THREE.BoxGeometry(.06,.46,.06),b=new THREE.BoxGeometry(.06,.42,.06),c=new THREE.BoxGeometry(.06,.06,.42);a.translate(x,.23,.1);b.translate(x,.62,-.26);c.translate(x,.43,-.08);return[a,b,c]}));
 many(seatG,wood,seats);many(legG,metal,legs);
 const binG=mergeG([new THREE.CylinderGeometry(.27,.24,.85,14).translate(0,.425,0),new THREE.CylinderGeometry(.3,.3,.06,14).translate(0,.88,0)]);
 many(binG,new THREE.MeshStandardMaterial({color:0x2f4f3a,metalness:.4,roughness:.55}),bins);
 const hydG=mergeG([new THREE.CylinderGeometry(.14,.16,.6,12).translate(0,.3,0),new THREE.SphereGeometry(.15,12,8).translate(0,.62,0),new THREE.CylinderGeometry(.06,.06,.42,8).rotateZ(Math.PI/2).translate(0,.4,0),new THREE.CylinderGeometry(.2,.2,.06,12).translate(0,.03,0)]);
 many(hydG,new THREE.MeshStandardMaterial({color:0xc0261f,roughness:.45,metalness:.2}),hyd);
 const grateG=new THREE.BoxGeometry(1.3,.02,1.3);many(grateG,new THREE.MeshStandardMaterial({color:0x2a2622,metalness:.7,roughness:.6}),grates,false)}
plantAll();seedRand(null);

// ---------- entities ----------
// cars: the body is a side-view outline "pushed out" sideways (ExtrudeGeometry) with rounded edges,
// then a glass cabin, a roof, wheels with shiny rims, lights, a grille, mirrors and number plates.
// The paint is a bit metallic and smooth, so it reflects the sky.
const wheelM=new THREE.MeshStandardMaterial({color:0x161616,roughness:.9}),glassM=new THREE.MeshStandardMaterial({color:0x0a0e12,metalness:.25,roughness:.03,envMapIntensity:1.5}),brakeM=new THREE.MeshStandardMaterial({color:0xa00d12,emissive:0xff1a1a,emissiveIntensity:4}),deadM=mat(0x2a2522);
const rimM=new THREE.MeshStandardMaterial({color:0x8d939b,metalness:.85,roughness:.35}),trimM=new THREE.MeshStandardMaterial({color:0x1a1c1f,roughness:.6});
const lampM=new THREE.MeshStandardMaterial({color:0xfff6d8,emissive:0xfff2d0,emissiveIntensity:.3,toneMapped:false}),tailM=new THREE.MeshStandardMaterial({color:0x8a0d12,emissive:0xff1a1a,emissiveIntensity:.5,roughness:.3});
const plateM=new THREE.MeshStandardMaterial({roughness:.5,map:tex(64,16,g=>{g.fillStyle='#f4f4f0';g.fillRect(0,0,64,16);g.fillStyle='#1b2a6b';g.font='bold 11px Arial,sans-serif';g.textAlign='center';g.fillText('BAY '+Math.floor(rnd(100,999)),32,12)})});
const blobT=tex(64,64,g=>{const r=g.createRadialGradient(32,32,4,32,32,32);r.addColorStop(0,'rgba(0,0,0,.55)');r.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=r;g.fillRect(0,0,64,64)});
const blobM=new THREE.MeshBasicMaterial({map:blobT,transparent:true,depthWrite:false});
const policeSideM=new THREE.MeshStandardMaterial({roughness:.35,metalness:.4,map:tex(256,64,g=>{g.fillStyle='#151b33';g.fillRect(0,0,256,64);g.fillStyle='#fff';g.font='bold 34px Arial,sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText('POLICE',128,34)})});
const paintM={},paint=c=>paintM[c]||(paintM[c]=lampLit(new THREE.MeshPhysicalMaterial({color:new THREE.Color(c).multiplyScalar(.8),metalness:.45,roughness:.32,clearcoat:1,clearcoatRoughness:.02,envMapIntensity:1.5})));   // metallic paint under a clear, mirror-like lacquer
const drlM=new THREE.MeshBasicMaterial({color:new THREE.Color(0xe8f4ff).multiplyScalar(1.8),toneMapped:false});   // white LED running lights: always on, they glow
const CARG={};{
 CARG.blob=new THREE.PlaneGeometry(2.8,5.2);CARG.blob.rotateX(-Math.PI/2)}
function carMesh(col,police,style){const g=new THREE.Group(),add=(geo,m,x=0,y=0,z=0,sh=true)=>{const o=new THREE.Mesh(geo,m);o.position.set(x,y,z);o.castShadow=sh;o.receiveShadow=true;g.add(o);return o};
 const q=carParts(style||(police?'sedan':styleOf(col)));g.rotation.order='YXZ';
 add(q.paint,paint(col));add(q.glass,glassM);add(q.trim,trimM);add(q.chrome,chromeM,0,0,0,false);add(q.head,lampM,0,0,0,false);add(q.drl,drlM,0,0,0,false);g.userData.tail=add(q.tail,tailM,0,0,0,false);add(q.plate,plateM,0,0,0,false);
 if(police){add(q.doors,policeSideM,0,0,0,false);add(cube(1.2,.06,.34),trimM,0,1.52,-.3,false);
  g.userData.lights=[0xff2244,0x2266ff].map((c,k)=>{const b=add(cube(.52,.11,.28),new THREE.MeshBasicMaterial({color:new THREE.Color(c).multiplyScalar(5)}),k?.31:-.31,1.6,-.3,false);return b})}
 addWheels(g,q.wheels,1,q.look);const b=add(CARG.blob,blobM,0,.03,0,false);b.userData.blob=true;b.renderOrder=1;b.scale.set(.86,1,.95);
 scene.add(g);return g}
// taking someone or something out of the world for good: also gives the graphics memory back
function dropMesh(m){scene.remove(m);const veh=m.userData.own;m.traverse(o=>{if(o.isMesh&&(o.material===pedM||veh))o.geometry.dispose()})}

// people: real proportions (about 1.75 m tall), a face, hair, clothes for men and women,
// and arms and legs on joints (hip -> knee, shoulder -> elbow) so they can walk and run
const gc={},gk=(k,f)=>gc[k]||(gc[k]=f()),mc={},mt=c=>mc[c]||(mc[c]=mat(c)),ballG=new THREE.SphereGeometry(1,14,10);
const cyl=(a,b,h)=>gk(`c${a}/${b}/${h}`,()=>{const g=new THREE.CylinderGeometry(a,b,h,14);g.translate(0,-h/2,0);return g});  // hangs down from its top
const cube=(w,h,d)=>gk(`b${w}/${h}/${d}`,()=>new THREE.BoxGeometry(w,h,d));
const SKINS=[0xe6b796,0xd5a07e,0xb27752,0x80533a,0xf1cdb2,0x9a6548],HAIRS=[0x1b1b1b,0x3b2416,0x6b4423,0xc9a15a,0xb5523b],PANTS=[0x33415c,0x2b2d42,0x5c4033,0x22333b];
// older people dress in quieter colours (cardigans, slacks, long skirts); children in bright ones
const OLDTOPS=[0xc8b99a,0x9fb4c8,0x7d7f80,0x7a5c44,0x6d6e4f,0x8c5a6e,0x6e7f6a,0xb59a7a,0x5a6278,0xa0524d],OLDPANTS=[0x5d5b57,0x6b5a46,0x8a8172,0x3e3a45,0x4a4038,0x5b4a5f,0x2f3b4a];
const KIDTOPS=[0xf15bb5,0xffd23f,0xb39ddb,0x4dd0c8,0x3a86ff,0xff6b5b,0x4caf50,0xff9f1c,0xffffff],KIDPANTS=[0x4a6fa5,0xd7263d,0x2b3a67,0xe86aa6,0x7b4fa0],KIDSHORTS=[0xb49a6e,0x2b3a67,0x4a6fa5,0x5d6d7e,0x3d5a40];
const PACKS=[0x2b3a67,0xd7263d,0x1fb5a8,0xff9f1c,0x6a4c93,0x333333],BAGS=[0x4a3324,0x1b1b1b,0xd9c7a7,0x8c2f39,0xf4f1ea],TIGHTS=0x6e5a4c,STICK=0x4a3020;
// ---------- other vehicles: box trucks, city buses, motorbikes and bicycles ----------
// each type has its own top speed, pick-up, steering, size (r = how close things can get) and camera distance
const boxT=tex(512,128,g=>{g.fillStyle='#f4f4f0';g.fillRect(0,0,512,128);g.fillStyle='#ff6b5b';g.fillRect(0,96,512,10);g.fillStyle='#2b2d42';g.font='bold 46px Arial,sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText('BAY FREIGHT',256,56)});
const signT=tex(128,32,g=>{g.fillStyle='#111';g.fillRect(0,0,128,32);g.fillStyle='#ffb020';g.font='bold 20px monospace';g.textAlign='center';g.textBaseline='middle';g.fillText('42 BEACH',64,17)});
const boxM=new THREE.MeshStandardMaterial({map:boxT,roughness:.6}),busSignM=new THREE.MeshBasicMaterial({map:signT,toneMapped:false});
const chromeM=new THREE.MeshStandardMaterial({color:0xc9ced6,metalness:.9,roughness:.25}),seatM=mat(0x1b1b1b);
// trucks, buses, bicycles and motorbikes (gfx/vehicles.ts): built once, then every one shares the same shapes
const amberM=new THREE.MeshStandardMaterial({color:0xb86a00,emissive:0xff8a00,emissiveIntensity:.35,roughness:.3}),metalM=new THREE.MeshStandardMaterial({color:0xc4c7cc,metalness:.55,roughness:.38});
const VSLOT={glass:glassM,trim:trimM,chrome:chromeM,metal:metalM,lamp:lampM,drl:drlM,tail:tailM,amber:amberM,box:boxM,sign:busSignM,plate:plateM},BLOB={truck:[1.1,1.6],bus:[1.2,2.4],moto:[.3,.45],bike:[.3,.45]};
function vehMesh(t,col,style){if(t==='car'||t==='sport')return carMesh(col,false,t==='sport'?'sport':style);
 const g=new THREE.Group(),q=vehParts(t);g.rotation.order='YXZ';
 for(const[k,geo]of Object.entries(q.slots)){const m=k==='paint'?paint(col):k==='body'?paint(0xffd23f):k==='stripe'?paint(0x1fb5a8):VSLOT[k];   // buses: yellow with a teal stripe
  const o=new THREE.Mesh(geo,m);o.castShadow=k==='paint'||k==='body'||k==='box'||k==='trim'||k==='metal';o.receiveShadow=true;g.add(o);if(k==='tail')g.userData.tail=o}
 if(q.wheels.length)addWheels(g,q.wheels,q.wide,q.look);
 if(q.spoked){const S=q.spoked,sp=[];for(const z of[S.fz,S.rz]){const w=new THREE.Group();w.position.set(0,S.y,z);w.rotation.order='YXZ';w.userData.front=z>0;
   const ty=new THREE.Mesh(S.tyre,wheelM),spk=new THREE.Mesh(S.spokes,chromeM);ty.castShadow=true;w.add(ty,spk);g.add(w);sp.push(w)}
  g.userData.spinners=sp;addWheels(g,[],1)}   // a bicycle's own spoked wheels turn with the same spin as everyone else's
 const[bx,bz]=BLOB[t],b=new THREE.Mesh(CARG.blob,blobM);b.position.y=.03;b.scale.set(bx,1,bz);b.userData.blob=true;b.renderOrder=1;g.add(b);
 scene.add(g);return g}
// someone riding a bike: seated, hands on the bars; on a bicycle the legs pedal round
function ridePose(m,ph,pedal){const u=m.userData,[hl,hr,sl,sr]=u.limbs,a=pedal?Math.sin(ph)*.45:0;
 hl.rotation.x=-1.25+a;hr.rotation.x=-1.25-a;u.knees[0].rotation.x=1.3-a*.8;u.knees[1].rotation.x=1.3+a*.8;
 sl.rotation.x=sr.rotation.x=-1.05;u.elbows[0].rotation.x=u.elbows[1].rotation.x=-.35}
const SEAT={moto:[.88,-.3],bike:[.62,-.22]};   // how high the rider sits, and how far back
function seatRider(m,c,lean){const[y,b]=SEAT[c.t],s=Math.sin(c.h),k=Math.cos(c.h),gy=(c.gy??vehY(c.x,c.z))+(c.py||0);
 m.position.set(c.x+s*b,gy+y-.9,c.z+k*b);m.rotation.set(.12,c.h,lean)}
// people: about 1.75 m tall, built from smooth shapes: a shaped torso (a "lathe" outline spun round),
// a jaw, ears, eyes with irises, lips, many hair styles, sleeves, shoes with soles.
// Every part that moves together is glued into ONE mesh with its colours stored per corner,
// so a whole person is just 9 meshes (body, 2 thighs, 2 shins, 2 upper arms, 2 forearms).
const pedM=clothLook(new THREE.MeshStandardMaterial({vertexColors:true,roughness:.78})),SPL=new THREE.SphereGeometry(1,12,8),SPHI=new THREE.SphereGeometry(1,28,18),SPSL=new THREE.SphereGeometry(1,6,4),SPSH=new THREE.SphereGeometry(1,14,10);
const IRIS=[0x4a2e1a,0x2b1a10,0x3a6ea5,0x4f7a3a,0x6b4a2a],SHOES=[0xf4f4f0,0x1b1b1b,0x8a5a3a,0xd7263d,0x3a86ff,0x555a60];
const torsoG={},TORUS=new THREE.TorusGeometry(.024,.0035,5,16);
// the chest, from the hips up to the collar, spun round from an outline [radius, height]: m man, f woman, k child,
// em older man, ef older woman. Then pushed out a little at the front (bust, belly) and at the back (seat),
// so a woman has a narrower waist, wider hips and a gentle bust, seen from the front and from the side
const TORSO={m:[[0,.9],[.12,.92],[.155,.94],[.16,1],[.155,1.08],[.155,1.16],[.17,1.25],[.205,1.35],[.22,1.42],[.19,1.47],[.1,1.51],[.05,1.53]],
 f:[[0,.9],[.125,.92],[.165,.94],[.176,1],[.158,1.06],[.126,1.13],[.134,1.21],[.16,1.3],[.17,1.38],[.166,1.45],[.1,1.5],[.05,1.52]],
 k:[[0,.9],[.12,.92],[.15,.94],[.152,1],[.148,1.08],[.148,1.16],[.158,1.25],[.172,1.34],[.18,1.41],[.165,1.47],[.1,1.51],[.05,1.53]],
 em:[[0,.9],[.12,.92],[.16,.94],[.168,1],[.17,1.08],[.17,1.16],[.172,1.25],[.195,1.35],[.205,1.42],[.18,1.47],[.1,1.51],[.05,1.53]],
 ef:[[0,.9],[.13,.92],[.172,.94],[.182,1],[.172,1.08],[.162,1.16],[.165,1.24],[.172,1.32],[.176,1.39],[.168,1.45],[.1,1.5],[.05,1.52]]};
const BULGE={m:[0,0,0],f:[.2,0,.16],k:[0,.04,0],em:[0,.16,0],ef:[.12,.06,.08]};   // [bust, belly, seat]
function torsoShape(k){return torsoG[k]||(torsoG[k]=(()=>{const g=new THREE.LatheGeometry(TORSO[k].map(([r,y])=>new THREE.Vector2(r,y)),24);g.scale(1,1,.62);
 const[bu,be,se]=BULGE[k],p=g.attributes.position;for(let i=0;i<p.count;i++){const y=p.getY(i),z=p.getZ(i);
  p.setZ(i,z*(1+(z>0?bu*Math.exp(-(((y-1.33)/.065)**2))+be*Math.exp(-(((y-1.1)/.1)**2)):se*Math.exp(-(((y-.99)/.075)**2)))))}
 g.computeVertexNormals();return g})())}
// o = optional fixed look {skin,hair,pant,skirt,long,beard,uniform,size} and who they are: age 'kid' | 'adult' | 'elder',
// pose 'free' | 'pocket' | 'phone' | 'bag' | 'cane', backpack (a colour), glasses, stoop. Anything left out is picked at random
function pedMesh(c,gender,o={}){const SPH=o.size===1?SPHI:SPL,SPS=o.size===1?SPSH:SPSL,g=new THREE.Group(),   // players get rounder shapes than passers-by
 fem=gender==='female',age=o.age||'adult',kid=age==='kid',old=age==='elder',u=g.userData={limbs:[],knees:[],elbows:[],gender,age,ph:0,pose:o.pose||'free'};g.rotation.order='YXZ';
 const tk=kid?'k':old?(fem?'ef':'em'):fem?'f':'m',grey=old?pick([0xdedbd4,0xc9c6c0,0xb8b5ae]):0;
 const skin=o.skin??pick(SKINS),hair=o.hair??(grey||pick(HAIRS)),pant=o.pant??pick(old?OLDPANTS:kid?(fem?KIDPANTS:KIDSHORTS):PANTS),shirt=c;
 const shoe=o.uniform?0x111111:old?pick([0x3a2a20,0x1b1b1b,0x5a4636]):pick(SHOES),sole=shoe===0xf4f4f0?0xdedad2:old?0x2a2a2a:0xf0ede6;
 const skirt=o.skirt??(fem&&rand()<(kid?.75:old?.85:.45)),longSkirt=skirt&&old,shorts=o.shorts??(kid&&!skirt);
 const longSleeve=o.uniform||old||(!kid&&rand()<.4),lip=fem?(old?0x9a5a58:0xb0434a):0x9a5a4e,iris=pick(IRIS),dark=0x1b1b1b;
 const style=o.uniform?'buzz':o.style??(old?(fem?pick(['bun','bun','short']):'fringe'):kid?(fem?pick(['pony','pigtails','long']):pick(['short','short','curly','buzz'])):
  fem?(o.long===true?'long':o.long===false?pick(['pony','bun']):pick(['long','long','pony','pony','bun','curly'])):pick(['short','short','buzz','curly','bald']));
 const glasses=o.glasses??rand()<(old?.55:kid?.06:.12);
 const fab=col=>col===skin||col===lip||col===iris||col===0xf8f6f2?0:col===shoe||col===sole||col===STICK?3:col===hair?4:col===pant||col===TIGHTS?2:1;
 const bit=(L,geo,col,x,y,z,sx=1,sy=sx,sz=sx,rx=0,ry=0,rz=0)=>{const q=geo.clone();q.scale(sx,sy,sz);if(rx||ry||rz)q.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx,ry,rz)));q.translate(x,y,z);L.push(tint(q,col,fab(col)))};
 const mesh=(par,L)=>{const m=new THREE.Mesh(mergeC(L),pedM);m.castShadow=true;m.receiveShadow=true;par.add(m);return m};
 const joint=(p,x,y,z)=>{const j=new THREE.Group();j.position.set(x,y,z);p.add(j);return j};
 // older people stoop: the higher up, the further forward (a rounded back, the head pushed forward); some men slouch a bit
 const stoop=o.stoop??(old?(fem?.34:.28):!fem&&!kid&&!o.uniform&&o.size!==1?rnd(0,.1):0),bend=y=>stoop*Math.max(0,y-1)**1.5;
 const hs=kid?1.28:1;   // a child's head is big for the body
 const wb=o.size===1||o.uniform||kid?1:old?rnd(1,1.08):rnd(.93,1.1),lt=1+(wb-1)*.6;   // build: slimmer or heavier
 const B=[],H=[];   // B: everything on the body that doesn't swing; H: the head and hair
 bit(B,SPH,pant,0,.95,-.005,(fem?.158:.142)*wb,.1,.088*wb);                                          // hips
 const t=torsoShape(tk).clone();t.scale(wb,1,wb);B.push(tint(t,shirt));                             // chest
 if(o.uniform)bit(B,cyl(.163,.163,.045),dark,0,.975,0,1,1,.66);else bit(B,cyl(.152*wb,.158*wb,.06),shirt,0,.95,0,1,1,.63);   // belt for the police, a loose shirt hem for everyone else
 if(skirt){if(longSkirt)bit(B,cyl(.168*wb,.3,.74),pant,0,1.03,0,1,1,.8);else bit(B,cyl(.165*wb,kid?.25:.28,kid?.36:.42),pant,0,1.03,0,1,1,.78)}   // grandmas wear long skirts
 bit(B,cyl(.072,.072,.04),shirt,0,1.52,0,1,1,.9);                                                // collar
 bit(B,cyl(.047,.055,.12),skin,0,1.6,0);                                                         // neck
 bit(H,SPH,skin,0,1.685,0,.1,.122,.112);bit(H,SPH,skin,0,1.627,.014,.08,.062,.088);              // head + jaw
 for(const s of[-1,1]){bit(H,SPS,skin,.1*s,1.68,-.005,.02,.034,.024);                             // ears
  bit(H,SPS,0xf8f6f2,.038*s,1.695,.096,.022,.014,.012);bit(H,SPS,iris,.038*s,1.695,.105,.01,.01,.006);   // eyes
  bit(H,cube(.044,.009,.012),hair,.04*s,1.722,.104)}                                              // eyebrows
 bit(H,SPS,skin,0,1.665,.108,.016,.03,.024);bit(H,SPS,lip,0,1.632,.1,.025,.008,.012);           // nose, lips
 if(style!=='bald'&&style!=='fringe')(style==='buzz'?bit(H,SPH,hair,0,1.712,-.016,.104,.098,.112):bit(H,SPH,hair,0,1.715,-.02,.11,.1,.113));   // hair on top
 if(style==='short')bit(H,SPH,hair,0,1.665,-.045,.1,.08,.085);
 if(style==='long'){bit(H,SPH,hair,0,1.56,-.07,.112,.2,.06);for(const s of[-1,1])bit(H,SPH,hair,.095*s,1.6,-.01,.032,.13,.06);   // open hair down the back
  bit(H,SPH,hair,0,1.76,.045,.09,.032,.055)}                                                      // and a fringe over the forehead
 let pony=null;
 if(style==='pony'){bit(H,SPS,0x2b2b2b,0,1.715,-.118,.024,.024,.02);pony=[];for(let k=0;k<=9;k++){const f=k/9;pony.push([0,-.012-f*.215,-.03-.02*Math.sin(f*Math.PI),.033+.008*Math.sin(f*Math.PI)-.013*f])}}   // a hair tie; the tail itself swings (below)
 if(style==='pigtails')for(const s of[-1,1]){bit(H,SPS,0xf15bb5,.098*s,1.665,-.06,.018);for(const[d,r]of[[.035,.03],[.075,.027],[.11,.02]])bit(H,SPH,hair,.112*s,1.665-d,-.068,r,r*1.2,r)}
 if(style==='bun')bit(H,SPH,hair,0,1.755,-.095,.055,.05,.055);
 if(style==='curly')for(let k=0;k<9;k++){const a=k*.7;bit(H,SPH,hair,Math.cos(a)*.08,1.73+Math.sin(k)*.03,Math.sin(a)*.08-.02,.05)}
 if(style==='fringe'){bit(H,SPH,hair,0,1.672,-.03,.107,.052,.104);                               // bald on top, a ring of white hair round the back and sides
  for(let k=0;k<7;k++){const x=rnd(-.045,.045),z=rnd(-.06,.04),y=1.685+.122*Math.sqrt(Math.max(0,1-(x/.1)**2-(z/.112)**2));bit(H,SPS,hair,x,y+.002,z,.004,.003,rnd(.028,.05),0,rnd(-.8,.8),0)}}   // and a few thin white hairs left on top
 if(!fem&&!kid&&(o.beard??rand()<(old?.15:.25)))bit(H,SPH,hair,0,1.605,.03,.086,.05,.075);
 if(!fem&&old&&rand()<.45)bit(H,SPH,hair,0,1.648,.104,.03,.009,.013);                            // moustache
 if(glasses){const fr=old?pick([0x2a2622,0x6b5a45,0xb8b2a8]):pick([0x111111,0x3a2a1a]);
  for(const s of[-1,1]){bit(H,TORUS,fr,.04*s,1.697,.115);bit(H,cube(.004,.006,.128),fr,.0845*s,1.7,.051,1,1,1,0,-.294*s,0)}
  bit(H,cube(.024,.005,.005),fr,0,1.7,.117)}
 if(o.uniform){const navy=0x15203a,gold=0xffc83d;bit(H,SPH,navy,0,1.75,-.01,.118,.072,.124);bit(H,cube(.18,.018,.11),dark,0,1.745,.115);bit(H,cube(.04,.035,.01),gold,0,1.79,.118);
  bit(B,cube(.045,.055,.012),gold,.08,1.37,.135);bit(B,cube(.05,.08,.04),dark,-.13,1.4,.12);bit(B,cube(.06,.14,.08),dark,.17,.98,.02)}   // cap, badges, radio, holster
 if(o.backpack){const bp=o.backpack;bit(B,cube(.27,.32,.13),bp,0,1.22,-.17);bit(B,SPH,bp,0,1.38,-.17,.135,.05,.065);bit(B,cube(.2,.13,.04),bp,0,1.13,-.245);
  for(const s of[-1,1])bit(B,cube(.035,.3,.012),dark,.085*s,1.3,.128)}                            // straps over the chest
 const sw=(kid?.19:fem?.2:.235)*(1+(wb-1)*.5);for(const s of[-1,1])bit(B,SPH,shirt,sw*s*.9,1.415,0,.055*lt,.05,.056*lt);   // shoulders
 for(const q of H){if(hs!==1){q.translate(0,-1.6,0);q.scale(hs,hs,hs);q.translate(0,1.6,0)}B.push(q)}
 if(stoop)for(const q of B){const p=q.attributes.position;for(let i=0;i<p.count;i++)p.setZ(i,p.getZ(i)+bend(p.getY(i)))}
 mesh(g,B);
 const legC=skirt?(longSkirt?TIGHTS:skin):pant;
 for(const s of[-1,1]){const hip=joint(g,(fem?.1:.095)*s*(1+(wb-1)*.5),.92,0),T=[],S=[];
  if(shorts){bit(T,SPH,pant,0,0,0,.088*lt);bit(T,cyl(.093*lt,.086*lt,.2),pant,0,0,0);bit(T,cyl(.08*lt,.062,.46),skin,0,0,0);bit(T,SPH,skin,0,-.46,0,.062)}   // shorts, bare knees
  else{bit(T,SPH,legC,0,0,0,.085*lt);bit(T,cyl(.086*lt,.064,.46),legC,0,0,0);bit(T,SPH,legC,0,-.46,0,.064)}mesh(hip,T);   // thigh + knee
  const kn=joint(hip,0,-.46,0);bit(S,cyl(.062,.044,.4),shorts?skin:legC,0,0,0);bit(S,SPH,skin,0,-.4,0,.044);
  if(kid)bit(S,cyl(.048,.047,.07),0xf4f4f0,0,-.32,0);                                             // white socks
  bit(S,SPH,shoe,0,-.428,.04,.05,.044,.122);bit(S,cube(.088,.02,.22),sole,0,-.462,.04);mesh(kn,S);                 // shin + shoe
  u.limbs.push(hip);u.knees.push(kn)}
 for(const s of[-1,1]){const sh=joint(g,sw*s,1.42,bend(1.42)),U=[],F=[];
  if(longSleeve)bit(U,cyl(.056*lt,.046*lt,.29),shirt,0,0,0);else{bit(U,cyl(.06*lt,.054*lt,.15),shirt,0,0,0);bit(U,cyl(.048*lt,.042,.29),skin,0,0,0)}
  bit(U,SPH,longSleeve?shirt:skin,0,-.29,0,.044);mesh(sh,U);                                                        // upper arm + elbow
  const el=joint(sh,0,-.29,0);bit(F,cyl(.043,.033,.25),longSleeve?shirt:skin,0,0,0);
  bit(F,SPH,skin,0,-.29,.005,.026,.052,.04);bit(F,SPS,skin,-.022*s,-.27,.03,.013,.028,.013);                          // forearm, hand, thumb
  if(s===1&&u.pose==='phone'){bit(F,cube(.068,.135,.011),0x1b1d22,0,-.31,.035);bit(F,cube(.058,.118,.002),0x8fb4dd,0,-.31,.042)}   // a phone, screen towards the face
  mesh(el,F);
  if(s===1&&(u.pose==='cane'||u.pose==='bag')){const h=joint(el,0,-.29,.01),Hg=[];   // held in the hand, always hanging straight down
   if(u.pose==='cane'){bit(Hg,cyl(.012,.011,.87),STICK,0,.015,0);bit(Hg,cyl(.014,.014,.11),STICK,0,.03,-.02,1,1,1,-Math.PI/2);bit(Hg,cyl(.016,.016,.03),dark,0,-.83,0)}   // a walking stick with a rubber tip
   else{const bc=pick(BAGS),big=fem?.8:1;bit(Hg,cube(.3*big,.24*big,.1),bc,0,-.17*big,0);for(const x of[-.05,.05])bit(Hg,cube(.012,.06,.012),bc,x,-.03,0)}   // a handbag, briefcase or shopping bag
   mesh(h,Hg);u.hang=h}
  u.limbs.push(sh);u.elbows.push(el)}
 if(pony){const y=1.6+.115*hs,j=joint(g,0,y,-.118*hs+bend(y)),Pg=[];for(const[x,py,pz,r]of pony)bit(Pg,SPH,hair,x,py,pz,r,r*1.15,r);j.scale.setScalar(hs);mesh(j,Pg);u.pony=j}
 if(o.size!==1&&!o.uniform)g.scale.setScalar(o.size??(kid?rnd(.66,.75):old?rnd(.92,1):rnd(.94,1.06)));
 u.cad=kid?1.35:old?.85:1;u.stride=kid?1.05:old?.62:1;u.bounce=kid?1.7:old?.4:1;   // children take quick bouncy steps, older people short slow ones
 scene.add(g);return g}
// t = where in the stride they are, amt = how big the steps are, run = 0 (walking) to 1 (sprinting)
function swing(m,t,amt,run=0){const u=m.userData,s=Math.sin(t)*amt,c=Math.cos(t),[hl,hr,sl,sr]=u.limbs,e=u.elbows;
 hl.rotation.x=s;hr.rotation.x=-s;sl.rotation.x=-s*.9;sr.rotation.x=s*.9;                 // opposite arm and leg swing together
 u.knees[0].rotation.x=(Math.max(0,-c)*1.3+.08)*amt*(1+run);u.knees[1].rotation.x=(Math.max(0,c)*1.3+.08)*amt*(1+run);   // knee bends as the leg comes forward
 e[0].rotation.x=e[1].rotation.x=-(.2+run*1.1);                                            // runners bend their elbows
 if(!run)switch(u.pose){                                                                    // how people carry themselves
  case'pocket':sl.rotation.x=.05-s*.12;sr.rotation.x=.05+s*.12;e[0].rotation.x=e[1].rotation.x=-.4;break;   // hands in the pockets
  case'phone':sr.rotation.x=-.45+s*.04;e[1].rotation.x=-1.3;break;                          // looking at a phone
  case'bag':sr.rotation.x=s*.3;e[1].rotation.x=-.08;break;
  case'cane':sr.rotation.x=-.18+s*.35;e[1].rotation.x=-.38;break}
 if(u.hang)u.hang.rotation.x=-(sr.rotation.x+e[1].rotation.x);
 if(u.pony){u.pony.rotation.z=Math.sin(t)*.16*Math.min(1,amt*2);u.pony.rotation.x=.12+run*.4+Math.abs(c)*.05*amt}   // the ponytail swings from side to side
 if(u.aim){sr.rotation.x=-1.45;e[1].rotation.x=0}}   // holding a gun up, pointing forward
// faster = quicker steps, bigger swing and a forward lean. Returns how much they are running (0..1)
function animate(m,speed,dt){const u=m.userData,run=clamp((speed-3.5)/4,0,1);u.ph+=(3.2+speed*1.3)*dt*(u.cad||1);swing(m,u.ph,speed>.1?Math.min(1,(.38+speed*.07)*(u.stride||1)):0,run);return run}
const inb=(i,j)=>i>=0&&i<=N&&j>=0&&j<=N;
const lanePt=(i,j,d)=>{const h=d*Math.PI/2;return[i*C-Math.cos(h)*3.5,j*C+Math.sin(h)*3.5]};
const onWalk=(x,z)=>{const u=((x+R/2)%C+C)%C,w=((z+R/2)%C+C)%C;return x>0&&x<W&&z>0&&z<W&&u>R&&w>R};
// how high you stand: up on a sidewalk, or sunk into the sea (a car floats door-deep, a person wades up to the chest)
const vehY=(x,z)=>onWalk(x,z)?.3:-.6*seaDepth(x),footY=(x,z)=>onWalk(x,z)?.3:-1.05*seaDepth(x);
const onPark=(x,z)=>parks.some(([a,b])=>x>a+2&&x<a+B-2&&z>b+2&&z<b+B-2);
const inSolid=(x,z,r)=>{for(const s of solids)if(x>s.x0-r&&x<s.x1+r&&z>s.z0-r&&z<s.z1+r)return true;return false};
function nearPosts(x,z){const i=Math.floor(x/6),j=Math.floor(z/6),L=[];for(let a=i-1;a<=i+1;a++)for(let b=j-1;b<=j+1;b++){const l=postG.get(pkey(a,b));if(l)for(const q of l)L.push(q)}return L}
let edgeT=-99;function softEdge(o,dt){const[ex,ez]=overEdge(o.x,o.z);if(!ex&&!ez)return 0;const k=Math.min(1,dt*1.4);o.x-=ex*k;o.z-=ez*k;   // no wall round the town: you are carried back gently
 if(clock-edgeT>12){edgeT=clock;toast(ex>0?'The current brings you back to the beach':'Nothing but fields out here. The town is behind you')}return Math.hypot(ex,ez)}
// in the air: only walls taller than you stop you, and the highest thing under you is your floor
function hitAt(x,z,r,y){if(!(y>.6))return hit(x,z,r);if(outside(x,z))return true;for(const s of solids)if(s.top>y+.05&&x>s.x0-r&&x<s.x1+r&&z>s.z0-r&&z<s.z1+r)return true;return false}
function floorAt(x,z){let f=0;for(const s of solids)if(x>s.x0-.3&&x<s.x1+.3&&z>s.z0-.3&&z<s.z1+.3)f=Math.max(f,s.top);return f}
// flying (superpower) and falling, on foot or in a car: P.alt is how high you are
function altTick(dt){if(P.inside||P.roof||!(P.alt>0||P.flyT>0)){P.alt=0;return}
 const p=ppos(),was=P.vy||0,c=P.mode==='car'?P.car:null;let f=floorAt(p.x,p.z);if(f>P.alt+1)f=0;
 if(P.flyT>0){P.flyT-=dt;const want=keys.Space?(P.alt<75?13:0):P.alt<f+7?7:-1.2;P.vy=was+(want-was)*Math.min(1,dt*4)}else P.vy=was-20*dt;
 if(c&&!(P.flyT>0)){const top=floorAt(c.x,c.z),lane=q=>Math.abs(q-Math.round(q/C)*C)<R/2-1.8,out=c.x<-R/2||c.x>W+R/2||c.z<-R/2||c.z>W+R/2;if(!out&&!lane(c.x)&&!lane(c.z)){   // a car never comes down on a building: it glides to the nearest road first
  const rx=Math.round(c.x/C)*C,rz=Math.round(c.z/C)*C,byX=Math.abs(rx-c.x)<Math.abs(rz-c.z),tx=byX?rx:c.x,tz=byX?c.z:rz,d=Math.hypot(tx-c.x,tz-c.z)||1,st=Math.min(d,16*dt);
  c.x+=(tx-c.x)/d*st;c.z+=(tz-c.z)/d*st;P.vy=P.alt<top+2.5?Math.max(P.vy,4):Math.max(P.vy,-5);c.v*=1-Math.min(1,dt*2);if(c.toss)c.toss.t=Math.max(c.toss.t,.5)}}
 P.alt+=P.vy*dt;if(P.alt<=f){P.alt=f;P.vy=0;if(was<-5&&seaDepth(p.x)>.05){fxp.splash(p.x,p.z,c?1.2:.7);sfx.splash(c?1:.6)}else if(was<-9){shake=.4;sfx.crash(.4)}
  if(f&&!c&&!(P.flyT>0)){const L=ladders.find(L=>p.x>L.b.x0+.5&&p.x<L.b.x1-.5&&p.z>L.b.z0+.5&&p.z<L.b.z1-.5);if(L){P.roof=L;P.y=L.top;P.alt=0;return}}}   // landed on a roof with a ladder: walk about up there
 if(c)c.py=P.alt;else P.y=P.alt}
function hit(x,z,r,noPosts){return outside(x,z)||inSolid(x,z,r)||!noPosts&&hitPost(x,z,r)}
// is (x,z) inside a car's body? (a box 4.4 m long and 2 m wide, turned the way the car points)
function inCar(x,z,r){for(const c of cars){if(c===P.car)continue;const dx=x-c.x,dz=z-c.z,s=Math.sin(c.h),k=Math.cos(c.h);const T=VT[c.t];if(Math.abs(dx*s+dz*k)<T.len+r&&Math.abs(dx*k-dz*s)<T.wid+r)return true}return false}
const far2d=(a,b)=>(a.x-b.x)**2+(a.z-b.z)**2;
function spot(){const k=Math.floor(rnd(0,N+1)),s=Math.floor(rnd(0,N)),o=s*C+rnd(R/2+4,C-R/2-4),side=pick([-5.8,5.8]);
 return rand()<.5?{x:k*C+side,z:o,h:0}:{x:o,z:k*C+side,h:Math.PI/2}}
const cars=[];
function makeCar(kind,x,z,h,t='car',col,style){const c={kind,x,z,h,t,style,v:0,slip:0,pt:0,rl:0,hp:VT[t].hp,wait:0,ghost:0,direct:false,cool:0,ni:0,nj:0,dir:0};c.m=kind==='police'?carMesh(0xf7f7f7,true):vehMesh(t,c.col=col??pick(CAR_COLOURS),style);
 if(VT[t].two&&kind==='traffic'){c.rider=pedMesh(pick([0xff6b5b,0x1fb5a8,0xffd23f,0xffffff,0x9b5de5,0x00bbf9]),pick(['male','female']));ridePose(c.rider,0,false)}c.lights=c.m.userData.lights;cars.push(c);return c}
function makeAI(kind,i,j,t='car',col){const c=makeCar(kind,0,0,0,t,col);c.dir=pick([0,1,2,3].filter(d=>inb(i+DX[d],j+DZ[d])));
 [c.x,c.z]=lanePt(i,j,c.dir);c.h=c.dir*Math.PI/2;c.ni=i+DX[c.dir];c.nj=j+DZ[c.dir];c.v=8;return c}
function removeCar(c){const k=cars.indexOf(c);if(k<0)return;dropMesh(c.m);if(c.rider)dropMesh(c.rider);cars.splice(k,1)}
const anyType=()=>pick(['car','car','car','car','truck','bus','moto','bike']);
for(const t of PARKED){const s=spot();makeCar('parked',s.x,s.z,s.h+pick([0,Math.PI]),t)}
for(const t of TRAFFIC)makeAI('traffic',Math.floor(rnd(0,N+1)),Math.floor(rnd(0,N+1)),t);
// pedestrians: states are walk (round the block), go (to a point), in (inside a shop), flee (running from a car), down
const peds=[],SHIRTS=[0xff6b5b,0x1fb5a8,0xffd23f,0xffffff,0x9b5de5,0x00bbf9,0xf15bb5,0x2b2d42];
function perPt(p,t){t=((t%(4*S4))+4*S4)%(4*S4);const seg=Math.floor(t/S4),u=t%S4,xy=[[u,0],[S4,u],[S4-u,S4],[0,S4-u]][seg];return[p.x0+xy[0],p.z0+xy[1],seg]}
// who walks round the blocks: women and men (some on the phone, with a bag or their hands in their pockets, a few
// jogging), older people walking slowly (most grandmas with a stick), and children walking beside a parent
function walker(look,v,i=Math.floor(rnd(0,N)),j=Math.floor(rnd(0,N))){const p={m:pedMesh(look.c,look.g,look),blk:i*N+j,x0:i*C+R/2+1.2,z0:j*C+R/2+1.2,t:rnd(0,4*S4),dir:pick([1,-1]),
  v,st:'walk',x:0,z:0,h:0,timer:0,cool:rnd(0,4),door:null};[p.x,p.z]=perPt(p,p.t);peds.push(p);return p}
for(let k=0;k<7;k++){const fem=k<4;walker({c:pick(OLDTOPS),g:fem?'female':'male',age:'elder',pose:fem?(k<3?'cane':'bag'):pick(['cane','free','pocket'])},rnd(.75,1.1))}
const grown=[];
for(let k=0;k<29;k++){const fem=k%2===0,jog=k>=8&&rand()<.15,pose=jog?'free':fem?pick(['free','free','bag','phone']):pick(['free','free','pocket','pocket','phone','bag']);
 grown.push(walker({c:pick(SHIRTS),g:fem?'female':'male',pose,backpack:!jog&&rand()<.15?pick(PACKS):0},jog?rnd(4.2,5.4):rnd(1.7,2.5)))}
for(let k=0;k<8;k++){const L=grown[k];L.v=rnd(1.5,1.85);const p=walker({c:pick(KIDTOPS),g:k%2?'male':'female',age:'kid',backpack:rand()<.5?pick(PACKS):0},L.v);
 p.blk=L.blk;p.x0=L.x0;p.z0=L.z0;p.dir=L.dir;p.t=L.t-.35*L.dir;p.lead=L;p.kid=true;L.hasKid=true;[p.x,p.z]=perPt(p,p.t)}
const START={x:W,z:W/2+6,h:0};
// the two characters you can play
const P={x:START.x,z:START.z,h:START.h,mode:'foot',car:null,inside:null,m:null,who:'maya',gear:{},boost:0,boostK:1,ice:0,
 guns:{},gun:null,hp:100,armor:0,fireT:0,reloadT:0,aimT:0,trig:false};   // guns you carry, health, body armour
const shadeM=mat(0x111111),coneM=mat(0xd9a45b);
// things you bought and wear: sunglasses, a cap, an ice cream in your hand
function dress(){const u=P.m.userData;(u.gear||[]).forEach(o=>o.parent&&o.parent.remove(o));u.gear=[];u.foodG=null;
 const put=(par,ge,m,x,y,z,sx=1,sy=sx,sz=sx)=>{const o=new THREE.Mesh(ge,m);o.position.set(x,y,z);o.scale.set(sx,sy,sz);par.add(o);u.gear.push(o);return o};
 if(P.gear.shades){for(const s of[-1,1])put(P.m,cube(.062,.036,.014),shadeM,.042*s,1.695,.118);put(P.m,cube(.2,.012,.012),shadeM,0,1.707,.118)}
 if(P.gear.cap){put(P.m,ballG,mt(P.gear.cap),0,1.75,-.01,.118,.07,.124);put(P.m,cube(.17,.016,.11),mt(P.gear.cap),0,1.75,.115)}
 if(P.gun){const gm=gunMesh(P.gun);gm.position.set(0,-.27,.02);u.elbows[1].add(gm);u.gear.push(gm)}
 else if(P.food){const F=FOOD[P.food.id],k=.5+.5*P.food.left/F.n,y=0,z=0,h=new THREE.Group();h.position.set(0,-.26,.07);u.elbows[1].add(h);u.gear.push(h);u.foodG=h;   // kept upright whatever the arm does   // what you bought, in your hand; it gets smaller with every bite
  if(F.k==='cone'){put(h,cyl(.04,.006,.12),coneM,0,y,z);put(h,ballG,mt(F.c),0,y+.075,z,.05*k,.045*k,.05*k);put(h,ballG,mt(F.c),.01,y+.11,z,.032*k);if(F.c2)put(h,ballG,mt(F.c2),-.016,y+.1,z+.012,.028*k)}
  else if(F.k==='can'){put(h,cyl(.03,.03,.11),mt(F.c),0,y,z);put(h,cyl(.026,.03,.012),chromeM,0,y+.06,z)}
  else if(F.k==='cup'){put(h,cyl(.04,.03,.13),mt(F.c),0,y,z);put(h,cyl(.042,.042,.014),mt(0xffffff),0,y+.068,z);if(F.straw)put(h,cyl(.004,.004,.1),mt(0xff4f6d),.01,y+.11,z)}
  else if(F.k==='bottle'){put(h,cyl(.028,.032,.16),mt(F.c),0,y,z);put(h,cyl(.014,.014,.03),mt(0xffffff),0,y+.095,z)}
  else if(F.k==='bag'){put(h,cube(.12,.15,.04),mt(F.c),0,y,z,1,k,1)}
  else if(F.k==='nut'){put(h,ballG,mt(0x7a5230),0,y,z,.07*k);put(h,cyl(.004,.004,.09),mt(0xff4f6d),.02,y+.07,z)}
  else{put(h,F.k==='wrap'?cyl(.04,.04,.17):cube(.14,.06,.1),mt(F.c),0,y,z,1,k,1);if(F.c2)put(h,F.k==='wrap'?cyl(.041,.041,.06):cube(.142,.02,.102),mt(F.c2),0,y+(F.k==='wrap'?.03:.0),z,1,k,1)}}
 if(P.gear.phones){put(P.m,cube(.2,.025,.045),shadeM,0,1.815,-.01);for(const s of[-1,1]){put(P.m,cube(.022,.13,.04),shadeM,.11*s,1.75,-.01);put(P.m,ballG,mt(0xd7263d),.112*s,1.68,-.005,.03,.045,.045)}}}
function makePlayer(id){if(P.m)dropMesh(P.m);P.who=id;const h=HEROES[id];P.m=pedMesh(h.shirt,h.gender,{...h.look,size:1});P.m.visible=P.mode==='foot';P.m.position.set(P.x,0,P.z);P.m.rotation.y=P.h;dress();$('name').textContent=h.name}
makePlayer('maya');
// where the world thinks you are: your car, the shop door you went through, or you
const ang2=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
const ppos=()=>P.mode==='car'?P.car:P.inside?P.inside.pp:P;
function marker(col){const g=new THREE.Group(),beam=new THREE.Mesh(new THREE.CylinderGeometry(2.2,2.2,40,20,1,true),new THREE.MeshBasicMaterial({color:col,transparent:true,opacity:.3,side:THREE.DoubleSide,depthWrite:false}));
 beam.position.y=20;const ring=new THREE.Mesh(new THREE.TorusGeometry(2.6,.2,8,32),new THREE.MeshBasicMaterial({color:col}));ring.rotation.x=Math.PI/2;ring.position.y=.4;g.add(beam,ring);g.visible=false;scene.add(g);return g}
const mPick=marker(0xffd23f),mDrop=marker(0x2fe6d3);
const cashM=new THREE.MeshLambertMaterial({color:0x5bd96a,emissive:0x1f7a2a}),bucks=[];
for(let k=0;k<12;k++){const m=box(1.3,.7,.3,cashM);scene.add(m);const s=spot();bucks.push({m,x:s.x,z:s.z})}

// ---------- inside a shop: one room far outside the city; every door leads here ----------
let bulb;
const IX=-420,IZ=-420,EXIT={x:IX,z:IZ-6},inSolids=[],shop=[],ib=batcher();
// not every shop has a drinks fridge or an ice-cream freezer: they are kept apart so each shop can show only its own
const FIX={D:new THREE.Group(),F:new THREE.Group()},db=batcher(),fb=batcher();scene.add(FIX.D,FIX.F);
{const fl=tex(128,128,g=>{g.fillStyle='#ece6da';g.fillRect(0,0,128,128);g.fillStyle='#d6ccba';g.fillRect(0,0,64,64);g.fillRect(64,64,64,64)});fl.repeat.set(10,7);
 plane(IX-10,IX+10,IZ-7,IZ+7,.01,new THREE.MeshLambertMaterial({map:fl}));plane(IX-1.5,IX+1.5,IZ-6.9,IZ-5,.02,mat(0x2b6f77));   // tiles, door mat
 const wallM=mat(0xf4ecdc),trimM=mat(0x2b6f77),woodM=mat(0x9a6a43),shelfM=mat(0xd9d4cc),lightM=new THREE.MeshBasicMaterial({color:0xfffbea});
 const fridgeM=new THREE.MeshLambertMaterial({color:0xcfe8ff,emissive:0x9cc8ff,emissiveIntensity:.5}),prodM=[['#d8342c','#ffd23f','BAY FLAKES',1],['#1f6fb5','#ffffff','SUNNY O\'S',1],['#ffc928','#c8102e','CRUNCH',2],['#2e8b57','#f6efe0','GREEN TEA',0],
  ['#f4efe6','#1f6fb5','PASTA',3],['#7a3fa0','#ffd23f','CHOCO',2],['#e86a1c','#ffffff','MAC & CHEESE',1],['#ffffff','#2b9fd9','SOAP',0],['#3a2a1e','#e7c48b','COFFEE',0]]
  .map(([bg,fg,w,k])=>new THREE.MeshStandardMaterial({roughness:.6,map:tex(128,128,g=>{g.fillStyle=bg;g.fillRect(0,0,128,128);   // a printed packet: colour, a picture, the name, small print
   g.fillStyle=fg;if(k===1){g.beginPath();g.arc(64,78,30,0,7);g.fill();g.fillStyle=bg;g.beginPath();g.arc(64,78,18,0,7);g.fill()}else if(k===2){for(let i=0;i<6;i++){g.beginPath();g.arc(20+i*18,80+Math.sin(i)*8,9,0,7);g.fill()}}else if(k===3){for(let i=0;i<9;i++)g.fillRect(14+i*12,64,4,46)}else{g.fillRect(0,60,128,8);g.fillRect(0,104,128,4)}
   g.fillStyle=fg;g.font=`bold ${w.length>8?15:22}px Arial,sans-serif`;g.textAlign='center';g.fillText(w,64,34);g.font='9px Arial,sans-serif';g.fillText('NET WT 400 g',64,122);g.fillStyle='rgba(255,255,255,.25)';g.fillRect(0,0,6,128)})}));
 const canM=[['#c8102e','TOMATO'],['#2b9fd9','BEANS'],['#ffd23f','CORN'],['#3f8f3f','PEAS']].map(([c,w])=>new THREE.MeshStandardMaterial({roughness:.35,metalness:.3,map:tex(128,64,g=>{g.fillStyle=c;g.fillRect(0,0,128,64);g.fillStyle='#fff';g.fillRect(0,22,128,22);g.fillStyle=c;g.font='bold 16px Arial';g.textAlign='center';g.fillText(w,32,39);g.fillText(w,96,39);g.fillStyle='#cfd3d6';g.fillRect(0,0,128,4);g.fillRect(0,60,128,4)})}));
 const exitM=new THREE.MeshBasicMaterial({map:tex(128,48,g=>{g.fillStyle='#0f5132';g.fillRect(0,0,128,48);g.fillStyle='#7dffb0';g.font='bold 30px Arial,sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText('EXIT',64,26)})});
 const B3=(w,h,d)=>new THREE.BoxGeometry(w,h,d),solid=(x,z,w,d,tag)=>inSolids.push({x0:x-w/2,x1:x+w/2,z0:z-d/2,z1:z+d/2,tag});
 for(const[w,d,x,z]of[[20.4,.2,0,7.1],[20.4,.2,0,-7.1],[.2,14.4,-10.1,0],[.2,14.4,10.1,0]]){ib.add(wallM,B3(w,4.4,d),IX+x,2.2,IZ+z);ib.add(trimM,B3(Math.max(w,.3),1.1,Math.max(d,.3)),IX+x,.55,IZ+z)}
 const ce=new THREE.Mesh(new THREE.PlaneGeometry(20.4,14.4),new THREE.MeshBasicMaterial({color:0xe8e2d4,map:(()=>{const t=tex(64,64,g=>{g.fillStyle='#fff';g.fillRect(0,0,64,64);g.fillStyle='#cfc8ba';g.fillRect(0,0,64,2);g.fillRect(0,0,2,64)});t.repeat.set(17,12);return t})()}));ce.rotation.x=Math.PI/2;ce.position.set(IX,4.4,IZ);scene.add(ce);
 for(const x of[-6,0,6])for(const z of[-3.5,0,3.5])ib.add(lightM,B3(2.4,.05,.5),IX+x,4.36,IZ+z);           // ceiling lights
 ib.add(woodM,B3(5,1.05,1.1),IX+6,.525,IZ+4);ib.add(shelfM,B3(5.2,.06,1.25),IX+6,1.08,IZ+4);ib.add(frameM,B3(.5,.3,.4),IX+5,1.26,IZ+4);solid(IX+6,IZ+4,5,1.1);  // counter + till
 for(const sz of[-1,2.5]){ib.add(shelfM,B3(9,1.9,.12),IX-3,.95,IZ+sz);solid(IX-3,IZ+sz,9,.9);             // two aisles of shelves
  for(const ly of[.15,.75,1.35]){ib.add(shelfM,B3(9,.05,.9),IX-3,ly,IZ+sz);
   for(const side of[-1,1])for(let x=-7.3;x<1.2;){if(rand()<.3){const m=pick(canM),n=Math.floor(rnd(3,6));for(let q=0;q<n;q++)for(const dz of[-.07,.07])ib.add(m,new THREE.CylinderGeometry(.055,.055,.16,12),IX+x+.06+q*.12,ly+.105,IZ+sz+side*(.25+dz));x+=n*.12+.08;continue}   // a row of tins
    const m=pick(prodM),w=rnd(.24,.36),h=rnd(.28,.42),n=Math.floor(rnd(2,5));for(let q=0;q<n;q++)ib.add(m,B3(w,h,.08),IX+x+w/2,ly+.025+h/2,IZ+sz+side*(.12+q*.09));x+=w+.05}}}   // the same packet several deep, like a real shelf
 // drinks fridges: dark cabinet, shelves of bottles, glass doors with frames, a light strip
 const cab=mat(0x2a2f36),steel=mat(0xb8bec6),bottleM=[0xd7263d,0x1fb5a8,0xffd23f,0x8ac926,0xf4efe6,0xff9f1c].map(c=>mat(c));
 db.add(cab,B3(.9,2.4,9),IX-9.55,1.2,IZ+.5);solid(IX-9.5,IZ+.5,.9,9,'D');db.add(lightM,B3(.5,.04,8.8),IX-9.4,2.36,IZ+.5);
 for(const ly of[.3,.82,1.34,1.86]){db.add(steel,B3(.7,.03,8.8),IX-9.45,ly,IZ+.5);for(let z=-3.85;z<4.9;z+=.15)db.add(pick(bottleM),new THREE.CylinderGeometry(.045,.05,.28,8),IX-9.35,ly+.155,IZ+z)}
 for(let k=0;k<=6;k++)db.add(steel,B3(.06,2.3,.06),IX-9.06,1.2,IZ-4+k*1.5);
 const glassF=new THREE.Mesh(B3(.03,2.3,9),new THREE.MeshLambertMaterial({color:0xdff2ff,transparent:true,opacity:.2,emissive:0x9cc8ff,emissiveIntensity:.3,depthWrite:false}));glassF.position.set(IX-9.07,1.2,IZ+.5);FIX.D.add(glassF);
 // price tags along every shelf edge
 const tagM=mat(0xfff7d6);for(const sz of[-1,2.5])for(const ly of[.15,.75,1.35])for(const s of[-1,1])ib.add(tagM,B3(9,.06,.02),IX-3,ly+.03,IZ+sz+s*.46);
 // front windows letting daylight in
 for(const s of[-1,1]){ib.add(new THREE.MeshBasicMaterial({color:0xd8ecf7}),B3(6.4,2.2,.06),IX+s*5.6,1.7,IZ-6.97);ib.add(steel,B3(6.6,.1,.1),IX+s*5.6,2.85,IZ-6.95);ib.add(steel,B3(6.6,.1,.1),IX+s*5.6,.55,IZ-6.95)}
 // behind the counter: a wall of snacks; on the counter: coffee machine and card reader; a gum rack in front
 ib.add(shelfM,B3(5,1.8,.4),IX+6,1.2,IZ+6.75);for(const ly of[.5,1.05,1.6])for(let x=3.7;x<8.3;){const w=rnd(.18,.32),h=rnd(.18,.34);ib.add(pick(prodM),B3(w,h,.22),IX+x+w/2,ly+h/2,IZ+6.62);x+=w+.04}
 ib.add(cab,B3(.4,.5,.4),IX+7.8,1.36,IZ+4);ib.add(cab,B3(.12,.04,.18),IX+4.2,1.13,IZ+3.7);
 for(let k=0;k<5;k++)ib.add(pick(prodM),B3(.11,.3,.08),IX+3.75+k*.13,.65,IZ+3.38);
 // ice-cream freezer with tubs under the glass
 fb.add(mat(0xf7f7f7),B3(1.2,.85,3),IX+9,.425,IZ-2);solid(IX+9,IZ-2,1.2,3,'F');for(let k=0;k<8;k++)fb.add(pick(prodM),new THREE.CylinderGeometry(.16,.14,.12,10),IX+8.75+(k%2)*.5,.9,IZ-3.1+Math.floor(k/2)*.7);
 const lid=new THREE.Mesh(B3(1.1,.04,2.9),new THREE.MeshLambertMaterial({color:0xcfe8ff,transparent:true,opacity:.3,depthWrite:false}));lid.position.set(IX+9,.99,IZ-2);FIX.F.add(lid);
 // shopping baskets and plants by the door
 const basketM=mat(0xd7263d),potM=mat(0x9a6a43),leafM2=mat(0x3fa36b);for(let k=0;k<5;k++)ib.add(basketM,B3(.5,.16,.36),IX+3,.1+k*.17,IZ-6.2);solid(IX+3,IZ-6.2,.6,.5);
 for(const x of[-9.2,9.2]){ib.add(potM,new THREE.CylinderGeometry(.3,.22,.5,10),IX+x,.25,IZ-6.3);for(let k=0;k<4;k++)ib.add(leafM2,new THREE.SphereGeometry(rnd(.25,.38),8,6),IX+x+rnd(-.2,.2),.75+k*.22,IZ-6.3+rnd(-.2,.2));solid(IX+x,IZ-6.3,.7,.7)}
 // posters
 const poster=(a,b,bg,fg)=>new THREE.MeshBasicMaterial({map:tex(128,192,g=>{g.fillStyle=bg;g.fillRect(0,0,128,192);g.fillStyle=fg;g.textAlign='center';g.font='bold 40px Arial,sans-serif';g.fillText(a,64,80);g.font='bold 22px Arial,sans-serif';g.fillText(b,64,130)})});
 ib.add(poster('SALE','2 for $5','#d7263d','#ffd23f'),B3(1.2,1.8,.04),IX+9.97,2.4,IZ+2,-Math.PI/2);
 fb.add(poster('ICE','CREAM','#ffb3c7','#2a1712'),B3(1.2,1.8,.04),IX+9.97,2.4,IZ-2,-Math.PI/2);
 db.add(poster('COLD','DRINKS','#1fb5a8','#ffffff'),B3(1.6,1.0,.04),IX-8,3.4,IZ-6.97);
 ib.add(frameM,B3(2.2,2.9,.1),IX,1.45,IZ-6.98);ib.add(glassM,B3(1.8,2.6,.12),IX,1.3,IZ-6.95);ib.add(exitM,B3(1.1,.38,.06),IX,3.2,IZ-6.95);
 ib.flush(false);db.flush(false,FIX.D);fb.flush(false,FIX.F);
 bulb=new THREE.PointLight(0xfff1d6,.8,30);bulb.position.set(IX,3.8,IZ);scene.add(bulb)}
// ---------- inside a house: a cosy living room with a bed, a sofa, a TV and a kitchen corner ----------
// sleep in the bed to rest till morning, heal up and save your game
const HX=-420,HZ=-560,homeSolids=[],hb=batcher(),BED={x:HX+6.5,z:HZ+4.2},SOFA={x:HX-4,z:HZ-1.55};
// the TV shows something: four channels drawn on a small canvas, only while you are at home
const tvCv=document.createElement('canvas');tvCv.width=256;tvCv.height=144;const tvG=tvCv.getContext('2d'),tvTex=new THREE.CanvasTexture(tvCv);let tvCh=0,tvT=0;
const TV=['Bay News','Toon Time','Sports 24','Music Hits'];
function tvDraw(t){const g=tvG,W=256,H=144,ch=tvCh%4;g.fillStyle=['#12305a','#7fd3ff','#2f7d32','#120a24'][ch];g.fillRect(0,0,W,H);
 if(ch===0){g.fillStyle='#e8eef7';g.fillRect(150,20,80,90);g.fillStyle='#d9a07a';g.beginPath();g.arc(190,48,16,0,7);g.fill();g.fillStyle='#24324a';g.fillRect(168,66,44,44);g.fillStyle='#c8102e';g.fillRect(0,108,W,36);g.fillStyle='#fff';g.font='bold 15px Arial';g.fillText('BREAKING: courier delivers 1,000th package · Beach clean-up Sunday · Police on alert downtown',W-(t*40%800),131);g.font='bold 18px Arial';g.fillText('BAY NEWS',12,30);g.font='12px Arial';g.fillText('Live from the harbour',12,50)}
 else if(ch===1){g.fillStyle='#6bd36b';g.fillRect(0,110,W,34);for(let k=0;k<3;k++){const x=(t*50+k*90)%(W+40)-20,y=95-Math.abs(Math.sin(t*4+k))*45;g.fillStyle=['#ffd23f','#ff6b5b','#9b5de5'][k];g.beginPath();g.arc(x,y,14,0,7);g.fill();g.fillStyle='#000';g.fillRect(x-6,y-4,3,4);g.fillRect(x+3,y-4,3,4)}g.fillStyle='#fff';g.beginPath();g.arc(60,30,14,0,7);g.arc(78,26,16,0,7);g.arc(96,32,12,0,7);g.fill()}
 else if(ch===2){g.strokeStyle='#fff';g.lineWidth=2;g.strokeRect(10,10,W-20,H-20);g.beginPath();g.moveTo(W/2,10);g.lineTo(W/2,H-10);g.stroke();g.beginPath();g.arc(W/2,H/2,20,0,7);g.stroke();const bx=W/2+Math.sin(t*1.3)*90,by=H/2+Math.sin(t*2.1)*45;for(let k=0;k<8;k++){g.fillStyle=k<4?'#ff3b4e':'#2b6cff';g.beginPath();g.arc(bx+Math.sin(k*1.7+t)*40-(k<4?20:-20),by+Math.cos(k*2.3+t*.8)*30,5,0,7);g.fill()}g.fillStyle='#fff';g.beginPath();g.arc(bx,by,3,0,7);g.fill();g.fillStyle='rgba(0,0,0,.6)';g.fillRect(10,10,70,18);g.fillStyle='#fff';g.font='bold 12px Arial';g.fillText('BAY 2 - 1 SUN',14,23)}
 else{for(let k=0;k<16;k++){const h=20+Math.abs(Math.sin(t*6+k*.9)*Math.cos(t*2.3+k))*90;g.fillStyle=`hsl(${(k*22+t*60)%360},90%,60%)`;g.fillRect(8+k*15,H-10-h,11,h)}g.fillStyle='#fff';g.font='bold 14px Arial';g.fillText('Sunset 88.3 · Top 20',10,22)}
 g.fillStyle='rgba(255,255,255,.85)';g.font='bold 11px Arial';g.fillText('CH '+(ch+1),W-40,14);tvTex.needsUpdate=true}
tvDraw(0);
{const B3=(w,h,d)=>new THREE.BoxGeometry(w,h,d),solid=(x,z,w,d)=>homeSolids.push({x0:x-w/2,x1:x+w/2,z0:z-d/2,z1:z+d/2});
 const planks=tex(256,256,g=>{for(let r=0;r<8;r++)for(let k=0;k<4;k++){const v=rnd(-14,14);g.fillStyle=`rgb(${168+v|0},${118+v|0},${74+v|0})`;g.fillRect(k*86-(r%2)*40,r*32,86,32);
  g.fillStyle='rgba(60,35,20,.5)';g.fillRect(k*86-(r%2)*40,r*32,2,32);g.fillRect(0,r*32,256,1.5);for(let q=0;q<6;q++){g.fillStyle='rgba(90,55,30,.18)';g.fillRect(k*86-(r%2)*40,r*32+rnd(4,28),86,1)}}});
 planks.repeat.set(5,3.5);plane(HX-10,HX+10,HZ-7,HZ+7,.01,new THREE.MeshStandardMaterial({map:planks,roughness:.55}));
 const wallM=new THREE.MeshStandardMaterial({color:0xf3e9da,roughness:.95}),skirtM=mat(0xffffff),woodM=new THREE.MeshStandardMaterial({color:0x6b4a32,roughness:.5});
 for(const[w,d,x,z]of[[20.4,.2,0,7.1],[20.4,.2,0,-7.1],[.2,14.4,-10.1,0],[.2,14.4,10.1,0]]){hb.add(wallM,B3(w,3.4,d),HX+x,1.7,HZ+z);hb.add(skirtM,B3(Math.max(w,.26),.14,Math.max(d,.26)),HX+x,.07,HZ+z)}
 const ce=new THREE.Mesh(new THREE.PlaneGeometry(20.4,14.4),new THREE.MeshBasicMaterial({color:0xf7f2ea}));ce.rotation.x=Math.PI/2;ce.position.set(HX,3.4,HZ);scene.add(ce);
 // windows with daylight, and curtains
 for(const x of[-5,3]){hb.add(new THREE.MeshBasicMaterial({color:0xcfe6f5}),B3(2.6,1.6,.05),HX+x,1.8,HZ+6.98);hb.add(skirtM,B3(2.8,.1,.1),HX+x,.98,HZ+6.95);
  for(const s of[-1,1])hb.add(mat(0x2b6f77),B3(.5,2.2,.06),HX+x+s*1.55,1.75,HZ+6.9)}
 // rug, sofa, coffee table, TV
 hb.add(mat(0xb5523b),B3(5,.02,3.4),HX-4,.02,HZ+.5);
 const sofaM=mat(0x3a5a7a);hb.add(sofaM,B3(3.6,.45,1),HX-4,.35,HZ-1.6);hb.add(sofaM,B3(3.6,.8,.3),HX-4,.75,HZ-2.05);for(const s of[-1,1])hb.add(sofaM,B3(.3,.65,1),HX-4+s*1.8,.45,HZ-1.6);
 for(let k=0;k<3;k++)hb.add(mat(0x4d7396),B3(1.1,.18,.9),HX-5.15+k*1.15,.66,HZ-1.55);solid(HX-4,HZ-1.7,3.9,1.2);
 hb.add(woodM,B3(1.6,.08,.8),HX-4,.45,HZ+.4);for(const[a,b]of[[-.7,-.3],[.7,-.3],[-.7,.3],[.7,.3]])hb.add(woodM,B3(.06,.42,.06),HX-4+a,.21,HZ+.4+b);solid(HX-4,HZ+.4,1.6,.8);
 hb.add(woodM,B3(2.6,.6,.5),HX-4,.3,HZ+3.2);hb.add(mat(0x111111),B3(2.2,1.25,.08),HX-4,1.3,HZ+3.25);solid(HX-4,HZ+3.2,2.6,.6);
 const tvScreen=new THREE.Mesh(B3(2.05,1.12,.02),new THREE.MeshBasicMaterial({color:0xffffff,map:tvTex,toneMapped:false}));tvScreen.position.set(HX-4,1.3,HZ+3.2);tvScreen.rotation.y=Math.PI;scene.add(tvScreen);
 // the bed: frame, mattress, a blanket, two pillows, a bedside lamp
 hb.add(woodM,B3(2.2,.4,3.2),BED.x,.2,BED.z+1);hb.add(mat(0xf4f4f0),B3(2,.25,3),BED.x,.52,BED.z+1);hb.add(mat(0x1fb5a8),B3(2.06,.1,2),BED.x,.68,BED.z+.5);
 for(const s of[-1,1])hb.add(mat(0xffffff),B3(.8,.16,.45),BED.x+s*.5,.72,BED.z+2.2);hb.add(woodM,B3(2.2,1.2,.12),BED.x,.6,BED.z+2.6);solid(BED.x,BED.z+1,2.2,3.2);
 hb.add(woodM,B3(.6,.6,.5),BED.x+1.6,.3,BED.z+2.2);hb.add(new THREE.MeshBasicMaterial({color:0xffe2a8}),new THREE.CylinderGeometry(.14,.2,.3,12),BED.x+1.6,.85,BED.z+2.2);
 // kitchen corner: cupboards, a worktop, a fridge, a table with chairs
 hb.add(mat(0xe8e2d4),B3(5,.9,.7),HX+6.5,.45,HZ-6.6);hb.add(mat(0x3a3f46),B3(5.1,.06,.75),HX+6.5,.93,HZ-6.6);hb.add(mat(0xe8e2d4),B3(5,.8,.4),HX+6.5,2.3,HZ-6.8);
 hb.add(mat(0xd8dde3),B3(.9,2,.8),HX+9.4,1,HZ-6.5);solid(HX+6.8,HZ-6.6,6.6,.9);
 hb.add(woodM,B3(1.6,.06,1),HX+5,.78,HZ-2.5);for(const[a,b]of[[-.7,-.4],[.7,-.4],[-.7,.4],[.7,.4]])hb.add(woodM,B3(.06,.76,.06),HX+5+a,.38,HZ-2.5+b);solid(HX+5,HZ-2.5,1.8,1.6);
 // a bookshelf and some pictures on the wall
 hb.add(woodM,B3(.4,2.2,2),HX-9.75,1.1,HZ-4);for(const ly of[.4,.95,1.5])for(let z=-.9;z<.9;z+=.12)hb.add(pick([mat(0xd7263d),mat(0x1fb5a8),mat(0xffd23f),mat(0x2b2d42)]),B3(.26,rnd(.3,.42),.1),HX-9.7,ly+.2,HZ-4+z);solid(HX-9.75,HZ-4,.4,2);
 for(const[x,c]of[[-7,0xffd23f],[-1,0xff6b5b]])hb.add(mat(c),B3(1,.7,.04),HX+x,2.1,HZ-6.98);
 hb.add(frameM,B3(2.2,2.6,.1),HX,1.3,HZ-6.98);hb.add(doorWoodM,B3(1.2,2.3,.12),HX,1.15,HZ-6.95);
 hb.flush(false)}
// which room you are in: its middle, its exit door and its furniture
const room=()=>P.inside&&P.inside.home?{x:HX,z:HZ,solids:homeSolids}:{x:IX,z:IZ,solids:inSolids},exitPt=()=>{const q=room();return{x:q.x,z:q.z-6}};
const nearBed=()=>P.inside&&P.inside.home&&(Math.hypot(P.x-BED.x,P.z-(BED.z-1))<2.2||Math.abs(P.x-(BED.x-1.5))<.9&&Math.abs(P.z-(BED.z+1))<1.8);
const nearSofa=()=>P.inside&&P.inside.home&&Math.hypot(P.x-SOFA.x,P.z-(SOFA.z+1.2))<1.8;
function getUp(){const k=P.rest&&P.rest.k;P.rest=null;if(k==='bed'){P.x=BED.x-1.6;P.z=BED.z+.6}else{P.x=SOFA.x;P.z=SOFA.z+1.3}P.m.rotation.set(0,P.h,0)}
// lying in bed (heals you quickly) or on the sofa in front of the TV
function restTick(dt){const R=P.rest,m=P.m,u=m.userData,[hl,hr,sl,sr]=u.limbs;if(keys.KeyW||keys.ArrowUp){getUp();return}P.hp=Math.min(100,P.hp+dt*(R.k==='bed'?8:3));
 if(R.k==='bed'){P.x=BED.x;P.z=BED.z+.3;P.h=0;m.position.set(P.x,.67,P.z);m.rotation.set(-Math.PI/2,Math.PI,0);hl.rotation.x=hr.rotation.x=0;u.knees[0].rotation.x=u.knees[1].rotation.x=.05;sl.rotation.x=sr.rotation.x=-.15;u.elbows[0].rotation.x=u.elbows[1].rotation.x=-.2}
 else{P.x=SOFA.x;P.z=SOFA.z+.15;P.h=0;m.position.set(P.x,-.36,P.z);m.rotation.set(0,0,0);hl.rotation.x=hr.rotation.x=-1.45;u.knees[0].rotation.x=u.knees[1].rotation.x=1.45;sl.rotation.x=sr.rotation.x=-.35;u.elbows[0].rotation.x=u.elbows[1].rotation.x=-.9}}
const inSign=new THREE.Mesh(new THREE.BoxGeometry(4.2,.85,.08),signM[0]);inSign.position.set(IX+6,3.3,IZ+6.95);inSign.rotation.y=Math.PI;scene.add(inSign);
const clerk=pedMesh(0x1fb5a8,pick(['male','female']));clerk.position.set(IX+6,0,IZ+5.2);clerk.rotation.y=Math.PI;swing(clerk,0,0);
for(const pts of[[[-8.3,.75],[2.5,.75],[2.5,-3],[-8.3,-3]],[[-8.3,4.4],[2,4.4],[2.5,.75],[-8.3,.75]],[[-8,-3],[1,-3],[1,-5],[-8,-5]]]){
 const m=pedMesh(pick(SHIRTS),pick(['male','female']));m.position.set(IX+pts[0][0],0,IZ+pts[0][1]);shop.push({m,pts,k:1,wait:rnd(0,3),v:rnd(1.2,1.6)})}
function hitIn(x,z,r){const q=room();if(Math.abs(x-q.x)>9.7-r||Math.abs(z-q.z)>6.8-r)return true;for(const s of q.solids)if((!s.tag||FIX[s.tag].visible)&&x>s.x0-r&&x<s.x1+r&&z>s.z0-r&&z<s.z1+r)return true;return false}
// where you stand to buy: at the till, in front of the drinks fridge, at the ice-cream freezer, or by the shelves
const SHOPPT={x:IX+6,z:IZ+2.5};
function station(){const x=P.x-IX,z=P.z-IZ;
 if(Math.hypot(x-6,z-2.5)<2.2)return'counter';
 if(FIX.F.visible&&Math.hypot(x-7.9,z+2)<1.9)return'freezer';
 if(FIX.D.visible&&x<-7.2&&z>-4.2&&z<5.2)return'fridge';
 if(x>-8.2&&x<2.2&&(Math.abs(z+1)<1.9||Math.abs(z-2.5)<1.9))return'shelf';return null}

// ---------- what each shop sells, and where in the shop ----------
const heal=n=>Object.assign(()=>{P.hp=Math.min(100,P.hp+n)},{hp:n}),fast=(t,k)=>()=>{P.boost=t;P.boostK=k},cone=c=>()=>{P.ice=60;P.iceC=c};
const hungry=()=>P.hp>=100&&'You feel fine already',noGun=()=>!Object.keys(P.guns).length&&'You have no gun yet';
// what each item does when you buy it (its name, price and description are in data/shops.ts)
const EFFECT={
 ice:{use:fast(20,1.1)},
 gelato:{use:fast(20,1.1)},
 cola:{use:fast(20,1.2)},
 energy:{use:fast(45,1.45)},
 icedtea:{use:fast(20,1.2)},
 coffee:{use:fast(30,1.3)},
 croissant:{use:heal(20)},
 sandwich:{use:heal(30)},
 chips:{use:heal(10)},
 taco:{use:heal(25)},
 burrito:{use:heal(50)},
 horchata:{use:heal(10)},
 coconut:{use:heal(15)},
 vitamin:{use:heal(15)},
 firstaid:{use:()=>{P.hp=100},no:()=>hungry()},
 pills:{use:heal(25),no:()=>hungry()},
 bandage:{use:heal(35),no:()=>hungry()},
 sunscreen:{use:()=>{}},
 shades:{use:()=>{P.gear.shades=true},no:()=>P.gear.shades&&'You already have these'},
 cap:{use:()=>{P.gear.cap=pick([0xff6b5b,0x1fb5a8,0xffd23f,0x3a86ff,0x2b2d42])}},
 clothes:{use:()=>{wanted=Math.max(0,wanted-2);evade=0;if(!wanted)clearCops()},no:()=>!wanted&&'No heat on you right now'},
 mask:{use:()=>{wanted=Math.max(0,wanted-1);evade=0;if(!wanted)clearCops()},no:()=>!wanted&&'No heat on you right now'},
 tokens:{use:()=>setTimeout(()=>toast(pick(['New high score!','So close…','Game over. Again?'])),1200)},
 phones:{use:()=>{P.gear.phones=true},no:()=>P.gear.phones&&'You already have these'},
 vinyl:{use:()=>{P.vinyl=(P.vinyl||0)+1}},
 paper:{use:()=>{P.tip=true},no:()=>P.tip&&'You already read today\'s paper'},
 novel:{use:()=>{}},
 comic:{use:()=>{}},
 pistol:{use:()=>giveGun('pistol')},
 shotgun:{use:()=>giveGun('shotgun')},
 ammo:{use:()=>{for(const id in P.guns)P.guns[id].ammo+=GUNS[id].mag*2},no:()=>noGun()},
 armour:{use:()=>{P.armor=50},no:()=>P.armor>=50&&'Already fully armoured'}};
// food and drink you can see in your hand and eat bite by bite (F, or the 🔫 button): k = its shape, n = bites, s = the sound
const FOOD={ice:{k:'cone',c:0xffb3c7,c2:0xfff1d6,n:4,s:'slurp'},gelato:{k:'cone',c:0xb8e08a,n:4,s:'slurp'},cola:{k:'can',c:0xc8102e,n:3,s:'gulp'},energy:{k:'can',c:0x1f6fff,n:3,s:'gulp'},
 icedtea:{k:'cup',c:0xc77b30,n:3,s:'slurp',straw:1},coffee:{k:'cup',c:0xf4efe6,n:2,s:'slurp'},croissant:{k:'bun',c:0xd99a45,n:3,s:'crunch'},sandwich:{k:'bun',c:0xe8c78b,c2:0x6bbf59,n:3,s:'crunch'},
 chips:{k:'bag',c:0xffc928,n:4,s:'crunch'},taco:{k:'bun',c:0xe7b54f,c2:0xd94f3d,n:3,s:'crunch'},burrito:{k:'wrap',c:0xead6a8,c2:0xcfc0a0,n:4,s:'crunch'},horchata:{k:'cup',c:0xf6efe0,n:3,s:'slurp',straw:1},
 coconut:{k:'nut',n:3,s:'slurp'},vitamin:{k:'bottle',c:0xff8a3d,n:3,s:'gulp'}};
function eat(){const f=P.food;if(!f||P.eatT>0)return;const F=FOOD[f.id],it=I[f.id];P.eatT=.75;sfx[F.s]();
 if(it.use.hp)P.hp=Math.min(100,P.hp+it.use.hp/F.n);else if(f.left===F.n)it.use();   // food heals a bit with every bite; drinks give their speed on the first sip
 if(--f.left<=0){P.food=null;toast(`Finished the ${it.n.toLowerCase()}. Yum!`);addXP(3);EX.did('eat')}dress()}
const I=Object.fromEntries(Object.entries(ITEMS).map(([k,v])=>[k,{...v,...EFFECT[k]}]));
let cur=[],curAt='counter';
function shopMenu(){$('shopName').textContent=P.inside.name;$('shopAt').textContent=PLACE[curAt];$('shopCash').textContent='$'+cash;const box=$('items');box.innerHTML='';
 cur.forEach((id,k)=>{const it=I[id],why=it.no&&it.no(),b=document.createElement('button');
  b.innerHTML=`<span><b>${k+1}. ${it.n}</b>${why||it.d}</span><span class="p">$${it.p}</span>`;b.disabled=cash<it.p||!!why;b.onclick=()=>buy(k);box.appendChild(b)})}
function openShop(at){curAt=at;cur=STOCK[P.inside.name][at]||[];state='shop';$('shopm').hidden=false;shopMenu();shopTalk.open({shop:P.inside.name,place:at,playerName:myName(),cash});
 if(at==='counter')say(clerk,pick(['Hi! What can I get you?','Welcome in!','Hey there!']));const f=$('items').querySelector('button:not(:disabled)');if(f)f.focus()}
function closeShop(){state='play';$('shopm').hidden=true}
// talking to the shopkeeper (shop/talk.ts): buying what they offer goes through buy(), at the shop's own price
const shopTalk=setupShopTalk({context:()=>P.inside&&STOCK[P.inside.name]?{shop:P.inside.name,place:curAt,playerName:myName(),cash}:null,
 say:t=>say(clerk,t),buy:id=>{const k=cur.indexOf(id),c0=cash,why=I[id]&&I[id].no&&I[id].no();if(k<0)return false;if(why){toast(why);return false}buy(k);return cash<c0}});
function buy(k){const id=cur[k];if(!id)return;const it=I[id];if(cash<it.p){toast('Not enough cash');return}if(it.no&&it.no())return;cash-=it.p;sfx.till();if(FOOD[id]){P.food={id,left:FOOD[id].n};if(P.gun)P.gun=null;setTimeout(()=>toast(`Press F to ${FOOD[id].s==='gulp'||FOOD[id].k==='cup'?'drink':'eat'} your ${it.n.toLowerCase()}`),1400)}else it.use();dress();
 say(clerk,pick(['Thanks!','Enjoy!','Come again!','Have a good one!']));toast(id==='vinyl'?`Records collected: ${P.vinyl}`:curAt==='counter'?`Bought: ${it.n}`:`Bought: ${it.n} (paid at the till)`);missionEvent('buy',id);addXP(5);if(!stats.shops.includes(P.inside.name)){stats.shops.push(P.inside.name);if(stats.shops.length>=5)unlock('shopper')}shopMenu()}


// ---------- speech bubbles: people (and you) say things ----------
const bubs=[],bv=new THREE.Vector3();
const BUMP=['Hey, watch it!','Excuse me!?','Whoa, careful!','Do you mind?','Ouch!'],SORRY=['Oh, sorry!','Pardon me','After you','Oops, my bad'],REPLY=['Sure!','No problem','Oh, go ahead','Sorry!'];
function say(m,text,me){let b=bubs.find(b=>b.m===m);if(!b){b={m,el:document.createElement('div')};document.body.appendChild(b.el);bubs.push(b)}b.el.className='bub'+(me?' me':'');b.el.textContent=text;b.t=2.6}
function bubTick(dt){for(let k=bubs.length;k--;){const b=bubs[k];if((b.t-=dt)<=0){b.el.remove();bubs.splice(k,1)}}}
function bubDraw(){for(const b of bubs){bv.copy(b.m.position);bv.y+=2.1;const far=bv.distanceTo(camera.position)>35;bv.project(camera);const off=far||bv.z>1||!b.m.visible;
 b.el.style.display=off?'none':'';if(!off){b.el.style.left=(bv.x+1)/2*VW+'px';b.el.style.top=(1-bv.y)/2*VH+'px'}}}


// ---------- audio: sfx, engine, siren, radio (all synthesized) ----------
function tuneLabel(){$('radio').textContent=!A.mus?'♪ music off (N)':STATIONS[A.st]?'♪ '+STATIONS[A.st].name:'♪ radio off (Q)'}
// background music on or off (🎵 button or N): engines, crashes, horns and voices keep playing; remembered for next time
function setMusic(on){A.mus=on;try{localStorage.setItem('neon-bay-music',on?'on':'off')}catch(_){}const b=$('musicBtn');b.setAttribute('aria-pressed',String(on));b.title=on?'Music: on (N)':'Music: off (N)';tuneLabel()}
function toggleMusic(){setMusic(!A.mus);toast(A.mus?'Music on':'Music off: you still hear engines, crashes and voices');sfx.click()}
function radioNext(){A.st=(A.st+1)%STATIONS.length;A.step=0;setMusic(true);toast(`Radio: ${STATIONS[A.st]?STATIONS[A.st].name:'Off'}`)}
let talkT=0;
function audioTick(){if(!A.ctx)return;const t=A.ctx.currentTime,car=P.mode==='car',c=P.car,vt=car&&VT[c.t];
 // someone is talking on voice chat: the game's own music and noise go down so you can hear them clearly
 if(voice){voice.mute(!A.on);if(voice.level()>.012)talkT=clock+.7}const duck=talkT>clock;
 A.master.gain.setTargetAtTime(A.on?(duck?.35:.6):0,t,duck?.06:.5);A.film.gain.setTargetAtTime(A.on?(duck?.35:.6):0,t,.05);const slow=CINE.on?.55:1;   // .6: the limiter at the end lifts everything a little
 A.radio.gain.setTargetAtTime(A.mus&&STATIONS[A.st]?(car?.36:.2)*(duck?.4:1):0,t,.3);   // music: quieter on foot, a bit louder in the car, never louder than the engine
 // your engine: the note climbs through each gear and drops when it changes up; a bus or truck is deep, a sports car sharp
 const v=car?Math.abs(c.v):0;
 if(car&&!vt.pedal){const k=engOf(c.t);let[g,r]=gearRpm(k,v,vt.max);if(c.air||P.alt>0)r=.25+(P.thr>0?.65:0);else if(P.thr>0&&v<4)r=Math.max(r,.3);
  A.me.set(k,r,P.thr>0?1:P.thr<0?.3:.12,.24,0,slow,g);
  if(vt.heavy){if(v>6)c.abArm=1;else if(v<.5&&c.abArm){c.abArm=0;sfx.airbrake()}}}   // a bus or truck hisses its air brakes when it stops
 else A.me.set('car',0,0,0);
 // the nearest car, truck or bus going past (bicycles and motorbikes pass silently): louder as it comes, from the side it is on, higher while it comes towards you
 const pp=ppos();let nb=null,nd=48;
 if(!P.inside){for(const o of cars){if(o===c||VT[o.t].two||Math.abs(o.v)<1)continue;const d=Math.hypot(o.x-pp.x,o.z-pp.z);if(d<nd){nd=d;nb=o}}
  for(const b of bots){if(b.ride==='foot'||VT[b.ride].two||b.stopT>0)continue;const d=Math.hypot(b.x-pp.x,b.z-pp.z);if(d<nd){nd=d;nb={x:b.x,z:b.z,h:b.h||0,v:BOT_SPD[b.ride],t:b.ride}}}}
 if(nb){const e=camera.matrixWorld.elements,dx=nb.x-camera.position.x,dz=nb.z-camera.position.z,dl=Math.hypot(dx,dz)||1,pv=car?c.v:0,ph=car?c.h:0,
   vr=((Math.sin(nb.h)*nb.v-Math.sin(ph)*pv)*-dx+(Math.cos(nb.h)*nb.v-Math.cos(ph)*pv)*-dz)/dl,k=engOf(nb.t),[g,r]=gearRpm(k,nb.v,VT[nb.t].max);
  A.near.set(k,r,.6,(1-nd/48)**2*(car?.16:.26),clamp((dx*e[0]+dz*e[2])/dl,-1,1)*.8,clamp(260/(260-vr),.8,1.25)*slow,g)}
 else A.near.set('car',0,0,0);
 // tyres rumbling on the road (and a far-off hum of traffic when you walk outside)
 A.loops(car&&!c.air?A.skidV||0:0,A.rainV||0,car?(c.air||P.alt>0||c.gnd&&c.gnd!=='road'?0:Math.min(1,v/30)*(vt.heavy?1.3:vt.two?.6:1)):P.inside?0:.12);
 {const q=car&&!c.air&&!(P.alt>0)&&c.gnd,k=Math.min(1,v/14);A.ground(q==='sea'?700+k*900:q==='sand'?1500+k*900:2600,q==='sea'?.05+k*.3:q==='sand'?k*.17:q==='grass'?k*.13:0)}   // hissing sand, swishing grass, rushing water
 const near=cars.reduce((m,o)=>o.kind==='police'?Math.min(m,Math.hypot(o.x-pp.x,o.z-pp.z)):m,1e9);
 A.sir.g.gain.setTargetAtTime(clamp(1-near/140,0,1)*.05,t,.1);A.sir.o.frequency.setTargetAtTime((clock*2.5|0)%2?720:960,t,.02)}

// ---------- state ----------
let hideT=0,saveT=20;const hideNeed=()=>5+wanted*4;
let state='title',cash=100,copSaid=false,wanted=0,evade=0,wcool=0,copT=0,bustT=0,shake=0,dayT=.05,clock=0;
const keys={};
const toastEl=$('toast'),bannerEl=$('banner');let toastT=0,bannerT=0;
const toast=s=>{toastEl.textContent=s;toastEl.style.opacity=1;toastT=2.2};
const banner=s=>{bannerEl.textContent=s;bannerEl.style.opacity=1;bannerT=2.4};
let peakW=0;function escaped(){addXP(30*peakW);stats.lost++;if(peakW>=3)unlock('ghost');peakW=0}
// police on or off (K, or the police car button): when off, nothing you do brings the police
let copsOn=(()=>{try{return localStorage.getItem('neon-bay-police')!=='off'}catch(_){return true}})();
function showCops(){const b=$('copBtn');b.setAttribute('aria-pressed',String(copsOn));b.title=copsOn?'Police: on (K)':'Police: off (K)';$('stars').style.visibility=copsOn?'':'hidden'}
function toggleCops(){copsOn=!copsOn;try{localStorage.setItem('neon-bay-police',copsOn?'on':'off')}catch(_){}showCops();
 if(!copsOn){wanted=0;evade=0;bustT=0;hideT=0;clearCops();if(job.stage&&(job.kind==='escape'||job.police)){job.stage=0;job.wait=1}}
 toast(copsOn?'Police on: break the law and they will come':'Police off: nobody will chase you');sfx.click()}
showCops();$('copBtn').onclick=()=>{toggleCops();$('copBtn').blur()};
$('micBtn').onclick=()=>{toggleMic();$('micBtn').blur()};
setMusic(A.mus);$('musicBtn').onclick=()=>{toggleMusic();$('musicBtn').blur()};
function addWanted(n){if(!copsOn||wcool>0)return;wcool=1.5;wanted=Math.min(5,wanted+n);peakW=Math.max(peakW,wanted);evade=0;sfx.alert()}
function nearCar(){let best=null,bd=1e9;for(const c of cars)if(c.kind==='parked'||c.kind==='traffic'){const d=Math.hypot(c.x-P.x,c.z-P.z)-VT[c.t].len;if(d<1.9&&d<bd){bd=d;best=c}}return best}
function exitCar(){const c=P.car;if(!c)return;c.m.rotation.z=0;c.air=null;c.onRamp=null;c.py=0;c.slip=0;c.nosOn=false;for(const s of[1,-1]){const x=c.x+Math.cos(c.h)*2.4*s,z=c.z-Math.sin(c.h)*2.4*s;if(!hit(x,z,.5)){P.x=x;P.z=z;break}P.x=x;P.z=z}
 P.h=c.h;if(c.kind!=='wreck')c.kind='parked';c.v=0;P.mode='foot';P.car=null;P.m.visible=true}
function useCar(){if(state!=='play')return;if(P.mode==='car'){if(P.car.air)return;if(P.alt>1){toast('Land first');return}exitCar();sfx.door();return}
 const c=nearCar();if(!c)return VS.steal();enterCar(c)}
function enterCar(c){const taken=c.kind==='traffic';if(taken){addWanted(1);toast('Carjacked!')}c.kind='player';c.v=0;P.car=c;rodeType(c.t);P.mode='car';P.m.visible=!!VT[c.t].two;if(c.rider){c.rider.visible=false;if(taken)say(c.m,'Hey! My bike!')}if(!VT[c.t].two)sfx.door()}
function wreck(c){if(!c.van&&c.kind!=='police'){c.hp=VT[c.t].hp*.4;c.burn=2;c.v=0;fxp.sparks(c.x,.8,c.z,20);sfx.crash(.8);if(c===P.car){shake=.5;toast('Your engine is smoking, but the car still runs')}else if(c.kind!=='player')c.kind='parked';return}   // cars smoke for a moment but never break
 c.kind='wreck';c.gone=25;c.m.traverse(o=>{if(o.isMesh&&!o.userData.blob)o.material=deadM});c.m.userData.wheels&&(c.m.userData.wheels.steer=0);if(c.lights)c.lights.length=0;sfx.boom();fxp.boom(c.x,(c.y||0)+.6,c.z);c.burn=9;if(P.car===c){exitCar();banner('WRECKED')}}
// crashes: the car you hit is thrown up and away, spins, bounces, and lands as a burnt-out wreck
function launch(o,c,imp,quiet){const dx=o.x-c.x,dz=o.z-c.z,L=Math.hypot(dx,dz)||1,fx=Math.sin(c.h)*.6+dx/L*.4,fz=Math.cos(c.h)*.6+dz/L*.4,push=imp*.85;
 const wasCop=o.kind==='police';if(o.rider)o.rider.visible=false;o.was=o.kind;o.kind='flying';o.v=0;o.y=o.m.position.y;o.rx=0;o.rz=0;o.m.rotation.order='YXZ';
 o.fly={vx:fx*push,vz:fz*push,vy:6+imp*.28,sx:rnd(-1,1)*7,sz:rnd(-1,1)*7};
 if(quiet){fxp.sparks(o.x,.8,o.z,24);sfx.crash(1);shake=.6;return}
 stats.fly++;addXP(25);EX.style('Smash',220);fxp.sparks(o.x,.8,o.z,24);unlock('air');if(stats.fly>=10)unlock('wrecker');sfx.crash(1);shake=.7;if(wasCop)addWanted(1);else if(o.was==='traffic')addWanted(1);
 fxp.debris(o.x,.9,o.z,o.fly.vx,o.fly.vz);if(c===P.car)filmFly(o);missionEvent('fly',wasCop)}
// the film shot (play/cine.ts). With other real players in town the world cannot slow down for one person, so there
// only the flying car itself goes into slow motion and you keep driving
const CINE=makeCine({solid:inSolid,groundY:vehY,onStart(){document.body.classList.add('cine');if(A.slow)A.slow(true);sfx.slowmo()},
 onLand(o){shake=.5;sfx.slam();if(seaDepth(o.x)<.05)for(let k=0;k<10;k++)fxp.smoke(o.x+rnd(-1.5,1.5),vehY(o.x,o.z)+.1,o.z+rnd(-1.5,1.5),.9)},
 onEnd(){document.body.classList.remove('cine');if(A.slow)A.slow(false)}});
function filmFly(o){const f=o.fly;f.vy+=3;f.sx*=.6;f.sz*=.6;if([...others.values()].some(q=>!q.bot)){f.slow=.4;if(!(slowSnd>clock)){slowSnd=clock+5;sfx.slowmo()}}else CINE.start(o)}
let slowSnd=0;
function flyTick(c,dt){const f=c.fly,ox=c.x,oz=c.z;if(f.slow)dt*=f.slow;if((f.slow||CINE.car===c)&&rand()<dt*70){fxp.smoke(c.x,c.y+.7,c.z,.6);if(rand()<.35)fxp.sparks(c.x,c.y+.6,c.z,1)}f.vy-=22*dt;c.x+=f.vx*dt;c.z+=f.vz*dt;c.y+=f.vy*dt;c.rx+=f.sx*dt;c.rz+=f.sz*dt;
 if(hit(c.x,c.z,1.2,true)){c.x=ox;c.z=oz;f.vx*=-.35;f.vz*=-.35}                    // bounced off a building
 const floor=vehY(c.x,c.z);
 if(c.y<=floor&&f.vy<0){c.y=floor;f.down=true;const wet=seaDepth(c.x)>.05;if(wet&&f.vy<-3){fxp.splash(c.x,c.z,1.3);sfx.splash(1);f.vy=Math.max(f.vy,-4)}
  if(f.vy<-5){f.vy*=-.35;f.vx*=.6;f.vz*=.6;f.sx*=.5;f.sz*=.5;sfx.crash(.5)}                // bounce
  else{c.fly=null;c.gy=floor;const keep=c.was!=='police'&&c.hp>0,up=keep||Math.cos(c.rx)*Math.cos(c.rz)>0;c.rx=up?0:Math.PI;c.rz=0;c.y=floor+(up?0:1.6);c.kind=c.was;
   if(keep){c.kind='parked';c.v=0;c.hp=Math.max(c.hp,VT[c.t].hp*.35);c.m.position.set(c.x,floor,c.z);c.m.rotation.set(0,c.h,0);return}wreck(c)}}   // lands on its wheels and still drives (police cars break)
 c.m.position.set(c.x,c.y,c.z);c.m.rotation.set(c.rx,c.h,c.rz)}
// doors: E near a shop door takes you inside; E by the EXIT brings you back out
let snap=false;const fadeEl=$('fade');
function fade(){fadeEl.style.transition='none';fadeEl.style.opacity=1;snap=true;requestAnimationFrame(()=>requestAnimationFrame(()=>{fadeEl.style.transition='opacity .6s';fadeEl.style.opacity=0}))}
function nearLadder(){return ladders.find(L=>Math.hypot(L.x-P.x,L.z-P.z)<1.6)}
function sleep(){fade();dayT=.94;P.hp=100;sfx.door();save();banner('GOOD MORNING');unlock('sleep');toast('You slept till morning. Health full, game saved.')}
function nearDoor(){let best=null,bd=4.8;for(const d of doors){const q=(d.ox-P.x)**2+(d.oz-P.z)**2;if(q<bd){bd=q;best=d}}return best}
function enter(d){P.inside=d;P.roof=null;P.y=0;P.alt=0;
 if(d.home){bulb.position.set(HX,3,HZ);Object.assign(P,{x:HX,z:HZ-5,h:0});fade();sfx.door();toast(wanted?'You slipped into a house to hide':'Home sweet home. The bed saves your game');return}
 bulb.position.set(IX,3.8,IZ);inSign.material=signM[d.si];const fx=STOCK[d.name].fix;FIX.D.visible=fx.includes('D');FIX.F.visible=fx.includes('F');Object.assign(P,{x:IX,z:IZ-5,h:0});fade();sfx.door();toast(wanted?`Hiding in ${d.name}`:`Welcome to ${d.name}`)}
function leave(){const d=P.inside;P.inside=null;P.rest=null;Object.assign(P,{x:d.ox+d.nx*.6,z:d.oz+d.nz*.6,h:d.pp.h});fade();sfx.door()}
function act(){if(state!=='play')return;if(P.mode==='foot'&&P.alt>1){toast('Land first');return}
 if(P.inside){if(Math.hypot(P.x-exitPt().x,P.z-exitPt().z)<2.6)return leave();
  if(P.inside.home){if(P.rest){if(P.rest.k==='bed'){sleep();getUp()}else getUp()}else if(nearBed()){P.rest={k:'bed'};toast('Comfy… E to sleep till morning, W to get up')}else if(nearSofa()){P.rest={k:'tv'};EX.did('tv');toast(`Watching ${TV[tvCh%4]}. Q changes the channel, W gets up`)}else toast('Walk to the bed to lie down, the sofa to watch TV, or the door to go out');return}
  const st=station();
  if(st&&STOCK[P.inside.name][st])openShop(st);else toast(st?`Nothing for sale at ${PLACE[st]} here`:'Walk up to the counter, a fridge or a shelf to buy, or the EXIT to leave');return}
 if(P.climb)return;
 if(P.roof){const L=P.roof;if(Math.hypot(P.x-L.tx,P.z-L.tz)<2){P.roof=null;P.climb={L,y:L.top,dir:-1,r:0};toast('Climbing down… hold W to go faster')}else toast('Walk to the ladder to climb down');return}
 if(P.mode==='foot'){const d=nearDoor();if(d)return enter(d);const L=nearLadder();if(L){P.climb={L,y:0,dir:1,r:0};toast('Climbing… hold W to climb faster, S to go back');return}}useCar()}
// on the ladder: hands and feet move rung by rung, up to the roof or down to the street
function climbTick(dt){const C=P.climb,L=C.L,l=Math.hypot(L.x-L.tx,L.z-L.tz)||1,nx=(L.x-L.tx)/l,nz=(L.z-L.tz)/l,back=keys.KeyS||keys.ArrowDown;
 C.y=clamp(C.y+(back?-C.dir:C.dir)*(keys.KeyW||keys.ArrowUp||keys.ShiftLeft?4.6:2.8)*dt,0,L.top);const r=Math.floor(C.y/.4);if(r!==C.r){C.r=r;sfx.rung()}
 P.x=L.x-nx*.38;P.z=L.z-nz*.38;P.h=Math.atan2(-nx,-nz);P.y=C.y;const m=P.m,u=m.userData,[hl,hr,sl,sr]=u.limbs,s=Math.sin(C.y*Math.PI/.8);
 sl.rotation.x=-2.75+s*.35;sr.rotation.x=-2.75-s*.35;u.elbows[0].rotation.x=-.35-Math.max(0,s)*.6;u.elbows[1].rotation.x=-.35-Math.max(0,-s)*.6;
 hl.rotation.x=-.2-Math.max(0,-s)*.95;hr.rotation.x=-.2-Math.max(0,s)*.95;u.knees[0].rotation.x=.25+Math.max(0,-s)*1.5;u.knees[1].rotation.x=.25+Math.max(0,s)*1.5;
 m.position.set(P.x,C.y,P.z);m.rotation.set(0,P.h,0);
 if(C.dir>0&&C.y>=L.top){P.climb=null;P.roof=L;P.y=L.top;P.x=L.tx;P.z=L.tz;unlock('roof');addXP(5);EX.did('roof');toast(wanted?'Up on the roof. The police on foot cannot follow you here':'Up on the roof. Nice view!')}
 else if(C.dir<0&&C.y<=0||C.dir>0&&C.y<=0&&back){P.climb=null;P.roof=null;P.y=0;P.x=L.x;P.z=L.z;if(C.dir<0)toast('Back on the street')}
 else if(C.dir<0&&C.y>=L.top&&back){P.climb=null;P.roof=L;P.y=L.top;P.x=L.tx;P.z=L.tz}}
function clearCops(){for(const c of cars.filter(c=>c.kind==='police'))removeCar(c);for(const f of officers.slice())removeOfficer(f)}
function busted(){peakW=0;banner('BUSTED');sfx.bust();speak('Busted!');const fine=Math.min(cash,300);cash-=fine;toast(fine?`Bail paid: −$${fine}. The police kept your guns.`:'Released with a warning. The police kept your guns.');
 loseGuns();
 if(P.mode==='car')exitCar();EX.end('');VS.lose();wanted=0;evade=0;bustT=0;clearCops();Object.assign(P,{x:START.x,z:START.z,h:START.h,roof:null,y:0,alt:0,vy:0,flyT:0,slowT:0})}
// ---------- missions, in levels: finish every mission of a level to reach the next one ----------
// a mission that needs a shop the town doesn't have this time is swapped for one it does
{const has=n=>doors.some(d=>d.name===n);
 if(!has('Bay Mart')&&!has('Sunset Café'))Object.assign(LEVELS[0][1][1],{items:['cola','energy','icedtea'],text:'Buy a cold drink from a shop fridge'});
 if(!has('Dock Armory'))Object.assign(LEVELS[2][1][1],{items:['firstaid','bandage','pills'],text:'Buy something from a pharmacy'})}
let level=0,mno=0;
const job={stage:0,kind:'',wait:1,done:0,count:1,t:0,pick:null,drop:null,cp:null};
const crossing=()=>({x:Math.floor(rnd(0,N+1))*C,z:Math.floor(rnd(0,N+1))*C});
function farFrom(p,make,lo,hi){let s;for(let k=0;k<60;k++){s=make();const d=Math.hypot(s.x-p.x,s.z-p.z);if(d>lo&&d<hi)return s}return s}
function startMission(){const free=level>=LEVELS.length,L=free?{kind:'deliver',count:1e9,text:'Free roam: deliver packages for cash'}:LEVELS[level][1][mno],
  m=!copsOn&&(L.kind==='escape'||L.police)?{kind:'deliver',count:2,text:'Deliver 2 packages (instead of a police mission)'}:L;   // no police? then no missions that need them
 Object.assign(job,{...m,hurry:m.hurry||1,hot:false,done:0,stage:1,t:(m.time||0)*1.35,pick:null,drop:null,cp:null});mPick.visible=mDrop.visible=false;
 if(job.kind==='deliver')nextPackage();else if(job.kind==='race')nextCheckpoint();
 banner(free?'FREE ROAM':`LEVEL ${level+1} · ${mno+1}/${LEVELS[level][1].length}`);toast(job.text)}
function nextPackage(){const pp=ppos(),a=farFrom(pp,spot,30,200);job.pick=a;job.drop=farFrom(a,spot,170,1e9);job.stage=1;
 mPick.position.set(a.x,0,a.z);mPick.visible=true;mDrop.visible=false}
function nextCheckpoint(){job.cp=farFrom(ppos(),crossing,45,130);mPick.position.set(job.cp.x,0,job.cp.z);mPick.visible=true}
function missionEvent(kind,what){if(job.stage!==1||job.kind!==kind)return;
 if(kind==='buy'&&job.items.includes(what))missionDone();
 if(kind==='fly'&&(!job.police||what)){job.done++;sfx.coin();if(job.done>=job.count)missionDone();else toast(`${job.done} of ${job.count}`)}}
function missionDone(){const free=level>=LEVELS.length;let pay=free?0:150*(level+1);addXP(free?0:100*(level+1));setTimeout(save,100);
 if(P.tip&&pay){pay=Math.round(pay*1.5);P.tip=false}
 cash+=pay;sfx.pay();job.stage=0;job.wait=3.5;mPick.visible=mDrop.visible=false;if(free)return;
 banner('MISSION PASSED'+(pay?`  +$${pay}`:''));
 if(++mno>=LEVELS[level][1].length){mno=0;level++;const bonus=500*level;cash+=bonus;
  setTimeout(()=>{banner(level>=LEVELS.length?'BAY LEGEND!':`LEVEL ${level+1}: ${LEVELS[level][0].toUpperCase()}`);toast(`Level bonus +$${bonus}`);speak('Level up!')},1800);if(level>=LEVELS.length)unlock('legend')}}
function missionFailed(why){toast(why+' Try again.');sfx.alert();job.stage=0;job.wait=3.5;mPick.visible=mDrop.visible=false}
function missionTick(dt,pp){
 if(job.stage===0){job.wait-=dt;if(job.wait<=0)startMission();return}
 const at=(q,r=6)=>q&&Math.hypot(pp.x-q.x,pp.z-q.z)<r;
 if(job.kind==='deliver'){
  if(job.stage===1&&at(job.pick)){job.stage=2;job.t=Math.round((Math.hypot(job.drop.x-job.pick.x,job.drop.z-job.pick.z)/11+22)*Math.max(.8,job.hurry));
   mPick.visible=false;mDrop.position.set(job.drop.x,0,job.drop.z);mDrop.visible=true;toast('Package loaded. Get it to the drop!');sfx.coin()}
  else if(job.stage===2){job.t-=dt;
   if(at(job.drop)){const pay=100+Math.round(job.t*8);cash+=pay;banner(`+$${pay}`);job.done++;stats.deliv++;EX.did('deliver');addXP(40);unlock('first');mDrop.visible=false;
    if(job.done>=job.count)missionDone();else{sfx.coin();toast(`Delivered ${job.done} of ${job.count}. Next one!`);nextPackage()}}
   else if(job.t<=0)missionFailed('Too slow. The client walked.')}}
 else if(job.kind==='race'){job.t-=dt;
  if(at(job.cp,7)){job.done++;sfx.coin();if(job.done>=job.count)missionDone();else nextCheckpoint()}
  else if(job.t<=0)missionFailed('Out of time.')}
 else if(job.kind==='escape'){if(!job.hot&&wanted>=job.stars){job.hot=true;toast('Now lose them!')}else if(job.hot&&!wanted){job.hot=false;missionDone()}}}
function missionText(pp){const d=q=>Math.round(Math.hypot(q.x-pp.x,q.z-pp.z)),clk=t=>`${Math.floor(t/60)}:${String(Math.max(0,Math.ceil(t%60))).padStart(2,'0')}`;
 if(job.stage===0)return level>=LEVELS.length?'Free roam':`Level ${level+1}: ${LEVELS[level][0]}`;
 const head=level>=LEVELS.length?'':`L${level+1} · `;
 switch(job.kind){
  case'deliver':return head+(job.stage===1?`Pick up the package · ${d(job.pick)} m`:`Deliver to the drop · ${d(job.drop)} m · ${clk(job.t)}`)+(job.count>1&&job.count<1e9?` · ${job.done}/${job.count}`:'');
  case'race':return head+`Checkpoint ${job.done+1}/${job.count} · ${d(job.cp)} m · ${clk(job.t)}`;
  case'fly':return head+`${job.text} · ${job.done}/${job.count}`;
  case'escape':return head+(job.hot?'Lose the police!':`Get ${job.stars} stars (now ${wanted})`);
  default:return head+job.text}}
function chooseDir(c,greedy){const opts=[0,1,2,3].filter(d=>(greedy||d!==(c.dir+2)%4)&&inb(c.ni+DX[d],c.nj+DZ[d]));if(!opts.length)return(c.dir+2)%4;
 if(greedy&&rand()<.95){const p=ppos();return opts.reduce((a,d)=>{const f=e=>((c.ni+DX[e])*C-p.x)**2+((c.nj+DZ[e])*C-p.z)**2;return f(d)<f(a)?d:a})}return pick(opts)}
function road(c,dt,speed,greedy){const[tx,tz]=lanePt(c.ni,c.nj,c.dir),dx=tx-c.x,dz=tz-c.z;
 if(dx*dx+dz*dz<4){c.dir=chooseDir(c,greedy);c.ni+=DX[c.dir];c.nj+=DZ[c.dir];return}
 c.v+=(speed-c.v)*Math.min(1,dt*2);c.h=turn(c.h,Math.atan2(dx,dz),Math.min(1,dt*6));c.x+=Math.sin(c.h)*c.v*dt;c.z+=Math.cos(c.h)*c.v*dt}
// the other players (and you) as solid things on the road
const people=()=>{const L=[];if(!(P.alt>2)&&!P.roof)L.push({x:ppos().x,z:ppos().z,r:P.inside?0:P.mode==='car'?VT[P.car.t].wid+.4:.5});for(const o of others.values())if(o.seen&&o.mode!=='in'&&!o.ghost&&!((o.y||0)>2))L.push({x:o.x,z:o.z,r:o.mode==='car'&&o.vt?VT[o.vt].wid+.4:.5});return L};
function touches(c,x,z,list){const s=Math.sin(c.h),k=Math.cos(c.h),T=VT[c.t];for(const q of list){if(!q.r)continue;const dx=q.x-x,dz=q.z-z;if(Math.abs(dx*s+dz*k)<T.len+q.r&&Math.abs(dx*k-dz*s)<T.wid+q.r)return true}return false}
function blocked(c){const fx=Math.sin(c.h),fz=Math.cos(c.h),list=[ppos(),...cars,...people()];
 for(const o of list){if(o===c)continue;const dx=o.x-c.x,dz=o.z-c.z,a=dx*fx+dz*fz;if(a>0&&a<8&&Math.abs(dx*fz-dz*fx)<2)return true}return false}

// ---------- progress: XP and ranks, achievements, seashells to find, stunt ramps, a daily bonus, and saving ----------
let xp=0,ach=[];const stats={deliv:0,fly:0,lost:0,shops:[],shells:0,rides:[],jumps:0};
function addXP(n){if(!n)return;const r0=rankOf(xp);xp+=n;const r=rankOf(xp);if(r>r0){const bonus=250*r;cash+=bonus;
 setTimeout(()=>{banner('RANK UP: '+RANKS[r][1].toUpperCase());toast(`New rank! +$${bonus}`);speak('Rank up!');sfx.pay()},900)}}
function unlock(id){if(ach.includes(id))return;ach.push(id);addXP(60);sfx.coin();setTimeout(()=>toast('🏆 '+ACH[id]),400);save()}
function rodeType(t){if(!stats.rides.includes(t)){stats.rides.push(t);if(stats.rides.length>=5)unlock('garage')}}
// glowing seashells hidden around town: on sidewalks, in parks, on the beach and up on roofs
const SHELLS=25,shellM=new THREE.MeshStandardMaterial({color:0xffb3c7,emissive:0xff6b9a,emissiveIntensity:.8,roughness:.35}),shells=[];
{const geo=mergeG([new THREE.ConeGeometry(.22,.5,10).rotateX(Math.PI/2).translate(0,.3,0),new THREE.SphereGeometry(.2,10,8).translate(0,.3,-.22)]);
 const spots=[...ladders.slice().sort(()=>rand()-.5).slice(0,6).map(L=>({x:(L.b.x0+L.b.x1)/2,z:(L.b.z0+L.b.z1)/2,y:L.top+.1,roof:true}))];
 while(spots.length<SHELLS){const r=rand();if(r<.35)spots.push({x:W+rnd(20,62),z:rnd(5,W-5),y:.05});
  else if(r<.5&&parks.length){const[x0,z0]=pick(parks);spots.push({x:x0+rnd(4,B-4),z:z0+rnd(4,B-4),y:.35})}
  else{const s=spot(),i=Math.floor(rnd(0,N)),j=Math.floor(rnd(0,N));spots.push({x:i*C+R/2+rnd(1,B-1),z:j*C+R/2+(rand()<.5?1:B-1),y:.32})}}
 for(const p of spots.slice(0,SHELLS-Math.min(SHELLS,stats.shells))){const m=new THREE.Mesh(geo,shellM);m.position.set(p.x,p.y,p.z);scene.add(m);shells.push({...p,m})}}
function shellsTick(){const me=ppos();for(let k=shells.length;k--;){const s=shells[k];s.m.rotation.y=clock*1.5;s.m.position.y=s.y+.15+Math.sin(clock*2+k)*.08;
  if(P.mode!=='car'&&!P.inside&&!!P.roof===!!s.roof&&Math.hypot(P.x-s.x,P.z-s.z)<1.3){scene.remove(s.m);shells.splice(k,1);stats.shells++;EX.did('shell');cash+=25;addXP(20);sfx.coin();
   toast(`Seashell ${stats.shells}/${SHELLS} found! +$25`);if(stats.shells>=10)unlock('shell10');if(stats.shells>=SHELLS)unlock('shellAll')}}}
// stunt ramps on the streets: hit one fast and fly. The longer you're in the air, the more it pays
seedRand(77);const ramps=[];
{const sh=new THREE.Shape();sh.moveTo(0,0);sh.lineTo(6,0);sh.lineTo(6,1.5);sh.lineTo(0,0);
 const g=new THREE.ExtrudeGeometry(sh,{depth:4,bevelEnabled:false});g.translate(0,0,-2);g.rotateY(-Math.PI/2);   // rises towards +z
 const m=new THREE.MeshStandardMaterial({color:0xffa630,roughness:.6,map:tex(64,64,c=>{c.fillStyle='#ffa630';c.fillRect(0,0,64,64);c.fillStyle='#2b2d42';for(let k=0;k<4;k++){c.beginPath();c.moveTo(k*16,0);c.lineTo(k*16+8,0);c.lineTo(k*16+16,64);c.lineTo(k*16+8,64);c.fill()}})});
 for(let k=0;k<7;k++){const along=rand()<.5,line=Math.floor(rnd(1,N)),seg=Math.floor(rnd(0,N)),o=seg*C+R/2+rnd(10,B-16),side=pick([-3.5,3.5]),dir=pick([1,-1]);
  const x=along?o:line*C+side,z=along?line*C+side:o,h=along?(dir>0?Math.PI/2:-Math.PI/2):(dir>0?0:Math.PI);
  const r=new THREE.Mesh(g,m);r.position.set(x,0,z);r.rotation.y=h;r.castShadow=r.receiveShadow=true;scene.add(r);ramps.push({x,z,h})}}
// height of the road under a car (on a ramp it rises); and where a ramp ends, the car takes off
function rampTick(c,v){const q=rampY(c),prev=c.py||0;
 if(q&&Math.cos(c.h-q.r.h)>.5){c.py=q.y;c.onRamp=q.r}
 else{if(c.onRamp&&prev>1.1&&v>10){c.air={vy:v*.3,t:0};c.py=prev}else c.py=0;c.onRamp=null}}
// tufts of tall grass in the fields around the town
{const gs=[];for(let k=0;k<9;k++){const g=new THREE.BufferGeometry(),h=rnd(.35,.75),w=.035;g.setAttribute('position',new THREE.BufferAttribute(new Float32Array([-w,0,0,w,0,0,rnd(-.05,.05),h,rnd(.08,.25)]),3));g.setAttribute('normal',new THREE.BufferAttribute(new Float32Array([0,1,0,0,1,0,0,1,0]),3));g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(6),2));
  g.rotateY(rnd(0,6.3));g.translate(rnd(-.22,.22),0,rnd(-.22,.22));gs.push(tint(g,pick([0x6d8a4a,0x7b9455,0x93a05c,0x5c7c40])))}
 const L=[];for(let k=0;k<150;k++){const a=rnd(-R-60,W+R/2-4),e=R/2+rnd(2,85),side=k%3,cx=side?a:-e,cz=side===0?rnd(-40,W+40):side===1?-e:W+e;
  for(let q=0;q<6;q++){const x=cx+rnd(-3,3),z=cz+rnd(-3,3);if(groundAt(x,z)==='grass')L.push([x,-.04,z,rnd(0,6.3)])}}
 many(mergeC(gs),new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:.95}),L,false)}
seedRand(null);
function rampY(c){for(const r of ramps){const s=Math.sin(r.h),k=Math.cos(r.h),dx=c.x-r.x,dz=c.z-r.z,u=dx*s+dz*k,w=dx*k-dz*s;if(Math.abs(w)<2.1&&u>0&&u<6)return{y:u/6*1.5,r,u}}return null}
function airTick(c,dt){const a=c.air;a.t+=dt;a.vy-=22*dt;c.py+=a.vy*dt;c.x+=Math.sin(c.h)*c.v*dt;c.z+=Math.cos(c.h)*c.v*dt;
 if(hit(c.x,c.z,VT[c.t].r,true)){c.x-=Math.sin(c.h)*c.v*dt;c.z-=Math.cos(c.h)*c.v*dt;c.v*=-.2}
 c.m.position.set(c.x,c.py,c.z);c.m.rotation.set(-a.vy*.025,c.h,0);
 if(c.py<=0&&a.vy<0){c.py=0;c.air=null;c.m.rotation.x=0;shake=.4;sfx.crash(.4);
  if(a.t>.5){const pay=Math.round(a.t*90);cash+=pay;addXP(Math.round(a.t*30));stats.jumps++;EX.did('jump');EX.style('Big air',Math.round(a.t*260));banner(`STUNT JUMP! ${a.t.toFixed(1)} s`);toast(`+$${pay}`);sfx.pay();unlock('jump')}}}
// saving: everything that matters goes into this browser's storage, so the next visit carries on
const SAVE='neon-bay-save-1';
function save(){try{localStorage.setItem(SAVE,JSON.stringify({cash,level,mno,xp,ach,stats,who:P.who,gear:P.gear,guns:P.guns,armor:P.armor,vinyl:P.vinyl||0,ext:EX.save(),t:Date.now()}))}catch(_){}}
function loadSave(){try{return JSON.parse(localStorage.getItem(SAVE)||'null')}catch(_){return null}}
function applySave(d){if(!d)return;cash=d.cash;level=d.level;mno=d.mno;xp=d.xp;ach=d.ach||[];Object.assign(stats,d.stats||{});
 while(shells.length>Math.max(0,SHELLS-stats.shells)){const q=shells.pop();scene.remove(q.m)}P.gear=d.gear||{};P.guns=d.guns||{};P.armor=d.armor||0;P.vinyl=d.vinyl||0;dress();EX.load(d.ext)}
// a bonus for coming back every day: the more days in a row, the bigger it gets
function dailyBonus(){try{const today=new Date().toDateString(),d=JSON.parse(localStorage.getItem('neon-bay-daily')||'{}');if(d.day===today)return;
 const yest=new Date(Date.now()-864e5).toDateString(),streak=d.day===yest?(d.streak||0)+1:1,bonus=100*Math.min(streak,7);
 localStorage.setItem('neon-bay-daily',JSON.stringify({day:today,streak}));cash+=bonus;setTimeout(()=>{banner(`DAY ${streak} BONUS`);toast(`Daily bonus +$${bonus}. Come back tomorrow for more!`);sfx.pay()},2500)}catch(_){}}
function progressHud(){const r=rankOf(xp),lo=RANKS[r][0],hi=(RANKS[r+1]||[lo+1])[0];txt('rank',`${RANKS[r][1]} · ${xp} XP`);$('xp').firstChild.style.width=(r+1<RANKS.length?(xp-lo)/(hi-lo)*100:100)+'%'}
function trophies(){const box=$('trophies');box.innerHTML='';for(const id in ACH){const d=document.createElement('div');d.className=ach.includes(id)?'got':'';d.textContent=(ach.includes(id)?'🏆 ':'🔒 ')+ACH[id];box.appendChild(d)}
 $('statl').textContent=`Rank: ${RANKS[rankOf(xp)][1]} (${xp} XP) · Deliveries: ${stats.deliv} · Cars sent flying: ${stats.fly} · Seashells: ${stats.shells}/${SHELLS} · Stunt jumps: ${stats.jumps} · Records: ${P.vinyl||0}`}
// ---------- people moving out of your way, bumping, talking ----------
function goTo(p,x,z,next){p.st='go';p.tx=x;p.tz=z;p.next=next}
function backToLoop(p){p.t=nearPer(p.x0,p.z0,p.x,p.z);const[x,z]=perPt(p,p.t);goTo(p,x,z,'walk')}
function dodge(p){p.dcool=3;const dx=p.x-P.x,dz=p.z-P.z,L=Math.hypot(dx,dz)||1,fx=Math.sin(P.h),fz=Math.cos(P.h),side=Math.sign(dx*fz-dz*fx)||1;
 let tx=p.x+fz*side*1.6,tz=p.z-fx*side*1.6;                    // step sideways, out of the line you are walking along
 if(hit(tx,tz,.35)){tx=p.x+dx/L*1.4;tz=p.z+dz/L*1.4;if(hit(tx,tz,.35))return}
 goTo(p,tx,tz,'back')}
// is someone standing where you are about to step? (only counts if you'd get closer to them)
function body(x,z){if(P.inside){for(const s of shop){const q=s.m.position,a=(q.x-x)**2+(q.z-z)**2;if(a<.36&&a<(q.x-P.x)**2+(q.z-P.z)**2)return s}return null}
 for(const p of peds)if(p.st!=='in'&&p.st!=='down'){const a=(p.x-x)**2+(p.z-z)**2;if(a<.36&&a<(p.x-P.x)**2+(p.z-P.z)**2)return p}return null}
function bump(o){if((o.bc||0)>clock)return;o.bc=clock+2.5;say(o.m,pick(BUMP));if(o.pts)o.wait=1.2;else dodge(o)}
function talk(){if(P.mode!=='foot')return;say(P.m,pick(['Excuse me!','Coming through!','Hi there!','Sorry, passing!']),true);
 if(P.inside){for(const s of shop)if(s.m.position.distanceTo(P.m.position)<4){s.wait=1.5;say(s.m,pick(REPLY))}
  if(Math.hypot(P.x-clerk.position.x,P.z-clerk.position.z)<6)say(clerk,'Come to the counter to buy!');return}
 for(const p of peds)if(p.st!=='in'&&p.st!=='down'&&Math.hypot(p.x-P.x,p.z-P.z)<5){dodge(p);if(rand()<.7)say(p.m,pick(REPLY))}}

// ---------- guns, health, body armour and police officers on foot ----------
const ang=(a,b)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)));   // how far apart two directions are
const gunM=mat(0x1b1b1f),woodM=mat(0x6b4423);
// a gun that sits in the right hand; its barrel points along the forearm (-y)
function gunMesh(id){const g=new THREE.Group(),L=id==='pistol'?.17:id==='smg'?.3:.55,put=(ge,m,x,y,z)=>{const o=new THREE.Mesh(ge,m);o.position.set(x,y,z);g.add(o)};
 put(cube(.045,L,.06),gunM,0,.05-L/2,0);put(cube(.035,.045,.1),id==='shotgun'?woodM:gunM,0,.02,-.06);     // body + grip
 if(id==='smg')put(cube(.03,.045,.13),gunM,0,-.09,-.08);                                               // magazine
 if(id==='shotgun')put(cube(.05,.22,.07),woodM,0,.15,0);                                               // stock
 return g}
// ---- effects: muzzle flashes and bullet tracers ----
const fx=[],flashM=new THREE.MeshBasicMaterial({color:0xffd27a,transparent:true}),trM=new THREE.LineBasicMaterial({color:0xfff2b0,transparent:true});
function flash(x,y,z,s=.22){const m=new THREE.Mesh(ballG,flashM.clone());m.scale.setScalar(s);m.position.set(x,y,z);scene.add(m);fx.push({m,t:.06,T:.06})}
function tracer(x0,y0,z0,x1,y1,z1){const g=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x0,y0,z0),new THREE.Vector3(x1,y1,z1)]);const m=new THREE.Line(g,trM.clone());scene.add(m);fx.push({m,t:.09,T:.09})}
function fxTick(dt){for(let k=fx.length;k--;){const f=fx[k];f.t-=dt;f.m.material.opacity=Math.max(0,f.t/f.T);if(f.t<=0){scene.remove(f.m);f.m.material.dispose();if(f.m.isLine)f.m.geometry.dispose();fx.splice(k,1)}}}
// ---- pickups: guns lying around town, and first-aid kits ----
const gunPicks=[],kits=[],ringG=new THREE.TorusGeometry(.8,.06,6,20),ringM=new THREE.MeshBasicMaterial({color:0xffd23f});
const kitM=new THREE.MeshLambertMaterial({color:0xffffff,emissive:0x553333}),crossM=new THREE.MeshBasicMaterial({color:0xff2a3a});
function pickMesh(id){const o=new THREE.Group(),g=gunMesh(id),r=new THREE.Mesh(ringG,ringM);g.rotation.z=Math.PI/2;g.scale.setScalar(2.6);r.rotation.x=Math.PI/2;r.position.y=-.75;o.add(g,r);scene.add(o);return o}
function dropGun(id,x,z){gunPicks.push({id,m:pickMesh(id),x,z,t:0,temp:true,life:25})}
for(let k=0;k<9;k++){const id=['pistol','smg','shotgun'][k%3],s=spot();gunPicks.push({id,m:pickMesh(id),x:s.x,z:s.z,t:0})}
for(let k=0;k<5;k++){const m=new THREE.Group();m.add(box(.7,.5,.5,kitM),box(.42,.12,.52,crossM),box(.12,.42,.52,crossM));scene.add(m);const s=spot();kits.push({m,x:s.x,z:s.z,t:0})}
function giveGun(id,quiet){const G=GUNS[id],fresh=!P.guns[id];if(fresh)P.guns[id]={mag:G.mag,ammo:G.ammo};else P.guns[id].ammo+=G.ammo;
 P.gun=id;P.reloadT=0;if(P.m)dress();if(!quiet){sfx.pickup();toast(fresh?`Picked up a ${G.name}! F or click to shoot, R to reload`:`+${G.ammo} ${G.name} ammo`)}}
function loseGuns(){P.guns={};P.gun=null;P.reloadT=0;if(P.who==='sam')giveGun('pistol',true);else dress()}   // Sam keeps a service pistol
function pickupsTick(dt){const pp=ppos();
 for(const g of gunPicks.slice()){
  if(g.t>0){if((g.t-=dt)<=0){Object.assign(g,spot());g.m.visible=true}continue}
  if(g.temp&&(g.life-=dt)<=0){scene.remove(g.m);gunPicks.splice(gunPicks.indexOf(g),1);continue}
  g.m.position.set(g.x,1+Math.sin(clock*3+g.x)*.2,g.z);g.m.rotation.y=clock*1.5;
  if(!P.inside&&Math.hypot(pp.x-g.x,pp.z-g.z)<2.4){giveGun(g.id);if(g.temp){scene.remove(g.m);gunPicks.splice(gunPicks.indexOf(g),1)}else{g.t=30;g.m.visible=false}}}
 for(const k of kits){
  if(k.t>0){if((k.t-=dt)<=0){Object.assign(k,spot());k.m.visible=true}continue}
  k.m.position.set(k.x,1+Math.sin(clock*3+k.z)*.2,k.z);k.m.rotation.y=clock*1.5;
  if(!P.inside&&P.hp<100&&Math.hypot(pp.x-k.x,pp.z-k.z)<2.4){P.hp=100;k.t=40;k.m.visible=false;sfx.pickup();toast('First-aid kit: health full')}}}
// ---- your guns ----
function switchGun(){if(P.mode!=='foot')return;const ids=[null,...Object.keys(P.guns)];if(ids.length<2)return toast('No guns yet: walk over a spinning gun');
 P.gun=ids[(ids.indexOf(P.gun)+1)%ids.length];P.reloadT=0;dress();sfx.click();toast(P.gun?GUNS[P.gun].name:'Fists (gun put away)')}
function reload(){if(state!=='play'||!P.gun||P.reloadT>0)return;const g=P.guns[P.gun],G=GUNS[P.gun];if(g.mag>=G.mag)return;
 if(!g.ammo)return toast('No spare ammo. Buy some at a shop');P.reloadT=G.reload;sfx.reload()}
// everyone and everything a bullet can hit
function targets(){const T=[];for(const p of peds)if(p.st!=='down'&&p.st!=='in'&&!p.kid)T.push({o:p,k:'ped',x:p.x,z:p.z,y:1.2});
 for(const f of officers)if(f.st!=='down')T.push({o:f,k:'cop',x:f.x,z:f.z,y:1.2});
 for(const c of cars)if(c.kind!=='wreck'&&c!==P.car)T.push({o:c,k:'car',x:c.x,z:c.z,y:.8});
 for(const o of others.values())if(o.seen&&o.mode!=='in'&&!o.ghost&&!(o.hp===0))T.push({o,k:'peer',car:o.mode==='car',x:o.x,z:o.z,y:(o.y||0)+(o.mode==='car'?.8:1.2)});return T}
// a wall that stops bullets; standing on a roof, the building under you is not in the way
const wallAt=(x,z)=>hit(x,z,0)&&!(P.roof&&x>P.roof.b.x0-.5&&x<P.roof.b.x1+.5&&z>P.roof.b.z0-.5&&z<P.roof.b.z1+.5);
function los(x0,z0,x1,z1){const n=Math.ceil(Math.hypot(x1-x0,z1-z0)/1.2);for(let i=1;i<n;i++){const t=i/n;if(wallAt(x0+(x1-x0)*t,z0+(z1-z0)*t))return false}return true}   // nothing solid in between?
// auto-aim: the target closest to where you are facing (people first, then cars)
function aimAt(range){let best=null,bs=1e9;for(const t of targets()){const dx=t.x-P.x,dz=t.z-P.z,d=Math.hypot(dx,dz);if(d>range||d<.4)continue;
 const a=ang(Math.atan2(dx,dz),P.h);if(a>.35)continue;const s=a*30+d*.4+(t.k==='car'?6:t.k==='cop'||t.k==='peer'?-2:0);if(s<bs&&los(P.x,P.z,t.x,t.z)){bs=s;best=t}}return best}
let shotAt=-9,shotX=0,shotZ=0,hurtA=0;
function fire(){const id=P.gun,G=GUNS[id],g=P.guns[id];if(P.reloadT>0||P.fireT>0)return;
 if(!g.mag){if(g.ammo)reload();else{sfx.click();P.fireT=.35;toast('Out of ammo. Find another gun or buy ammo at a shop')}return}
 g.mag--;P.fireT=G.rate;P.aimT=1.5;sfx.shot(id);P.shots=((P.shots||0)+1)%1000;shotAt=clock;shotX=P.x;shotZ=P.z;
 const t=P.target;if(t)P.h=Math.atan2(t.x-P.x,t.z-P.z);                                  // turn to face what you aim at
 const gy=P.roof?P.y:onWalk(P.x,P.z)?.3:0,ox=P.x+Math.sin(P.h)*.75+Math.cos(P.h)*.25,oz=P.z+Math.cos(P.h)*.75-Math.sin(P.h)*.25,oy=gy+1.4;flash(ox,oy,oz);
 const hits=new Map();
 for(let k=0;k<G.pellets;k++){const a=P.h+rnd(-G.spread,G.spread);let end=G.range,ht=null;
  if(t){const d=Math.hypot(t.x-P.x,t.z-P.z);if(Math.sin(ang(a,Math.atan2(t.x-P.x,t.z-P.z)))*d<(t.k==='car'||t.car?1.5:.55)){ht=t;end=d}}
  if(!ht)for(let s=1;s<G.range;s++)if(wallAt(P.x+Math.sin(a)*s,P.z+Math.cos(a)*s)){end=s;break}   // bullets stop at walls
  const ex=P.x+Math.sin(a)*end,ez=P.z+Math.cos(a)*end;tracer(ox,oy,oz,ex,ht?(onWalk(ex,ez)?.3:0)+ht.y:oy-.2,ez);
  if(ht)hits.set(ht,(hits.get(ht)||0)+G.dmg)}
 for(const[h,d]of hits)damage(h,d);
 if(!hits.size&&wanted<1&&peds.some(p=>p.st!=='in'&&(p.x-P.x)**2+(p.z-P.z)**2<500))heat(1)}   // someone heard the shots
// raise the wanted level by n (at most once every 1.5 s) and to at least min
function heat(n,min=0){if(!copsOn)return;const w=wanted;if(wcool<=0){wcool=1.5;wanted=Math.min(5,wanted+n)}wanted=Math.max(wanted,min);if(wanted!==w){evade=0;sfx.alert()}}
function knockDown(p,t=15){p.st='down';p.timer=t;p.hp=60;p.m.userData.aim=false;p.m.rotation.x=-Math.PI/2;p.m.position.y=(onWalk(p.x,p.z)?.3:0)+.12}
function scare(p,x,z){p.st='flee';p.timer=rnd(3,5);p.fh=Math.atan2(p.x-x,p.z-z);if(rand()<.25)say(p.m,pick(['Aaah!','Help!','Run!','Call the cops!']))}
function damage(t,n){const o=t.o;
 if(t.k==='peer'){VS.shot(o,n);return}
 if(t.k==='car'){if(o.kind==='police')heat(1,2);o.hp-=n*.5;if(o.kind==='traffic')o.v=0;if(o.hp<=0)wreck(o);return}
 if(t.k==='cop'){o.hp-=n;heat(1,2);if(o.hp<=0){downOfficer(o);toast('Officer down! The police are furious')}else if(rand()<.5)say(o.m,pick(['Officer hit!','Shots fired!','Need backup!']));return}
 o.hp=(o.hp??60)-n;heat(1);if(o.hp<=0){knockDown(o);say(o.m,'Ugh…')}else{say(o.m,pick(['Ow!','Aah!','Stop!']));scare(o,P.x,P.z)}}
function hurtPlayer(n){if(P.mode==='car'){P.car.hp-=n*.8;shake=Math.min(.3,shake+.1);if(P.car.hp<=0)wreck(P.car);return}
 const a=Math.min(P.armor,n*.7);P.armor-=a;P.hp-=n-a;hurtA=.9;sfx.hurt();if(P.hp<=0)wasted()}
function ko(by){if(P.koT>0)return;P.koT=4;P.flyT=0;P.slowT=0;banner('KNOCKED OUT');sfx.knocked();shake=.8;toast(`${by} knocked you out! Back in 4 seconds`);hurtA=1;if(P.car){P.car.hp=Math.max(1,P.car.hp);P.car.burn=2.5}}
function revive(){P.koT=0;P.hp=100;if(P.car)P.car.hp=Math.max(P.car.hp,VT[P.car.t].hp*.6);banner('BACK IN THE GAME');sfx.coin();toast('Full health again. Get them back!')}
function ouch(){hurtA=.9;sfx.hurt()}
function wasted(){banner('WASTED');sfx.bust();speak('Wasted');const fee=Math.min(cash,200);cash-=fee;toast(fee?`Hospital bill: −$${fee}. You dropped your guns.`:'Patched up for free. You dropped your guns.');
 if(P.mode==='car')exitCar();loseGuns();wanted=0;evade=0;bustT=0;clearCops();EX.end('');VS.lose();P.hp=100;P.koT=0;P.armor=P.who==='sam'?50:0;Object.assign(P,{x:START.x,z:START.z,h:START.h,roof:null,y:0,alt:0,vy:0,flyT:0,slowT:0});fade()}
// ---- police officers on foot: they jump out of police cars ----
const officers=[];
function makeOfficer(x,z){const fem=rand()<.3,m=pedMesh(0x1d2c4d,fem?'female':'male',{pant:0x161a2b,uniform:true,skirt:false,long:false,beard:false});
 const gm=gunMesh('pistol');gm.position.set(0,-.27,.02);m.userData.elbows[1].add(gm);
 const f={m,x,z,h:0,hp:100,st:'run',fireT:rnd(.6,1.4)};m.position.set(x,0,z);officers.push(f);return f}
function removeOfficer(f){f.m.visible=false;dropMesh(f.m);officers.splice(officers.indexOf(f),1)}
function downOfficer(f){f.st='down';f.timer=10;f.m.userData.aim=false;f.m.rotation.x=-Math.PI/2;f.m.position.y=(onWalk(f.x,f.z)?.3:0)+.12;dropGun('pistol',f.x+.8,f.z)}
function officersTick(dt,pp){
 for(const f of officers.slice()){const gy=onWalk(f.x,f.z)?.3:0;
  if(f.st==='down'){if((f.timer-=dt)<=0)removeOfficer(f);continue}
  const dx=pp.x-f.x,dz=pp.z-f.z,d=Math.hypot(dx,dz);let spd=0;f.fireT-=dt;
  if(d>90){removeOfficer(f);continue}                                    // left far behind
  f.h=turn(f.h,Math.atan2(dx,dz),Math.min(1,dt*8));
  const see=!P.inside&&d<26&&los(f.x,f.z,pp.x,pp.z),shoot=wanted>=2&&see;
  f.m.userData.aim=shoot;
  if(shoot&&d<16){if(f.fireT<=0){f.fireT=rnd(.8,1.2);                    // stand still and fire
    const ox=f.x+Math.sin(f.h)*.75+Math.cos(f.h)*.25,oz=f.z+Math.cos(f.h)*.75-Math.sin(f.h)*.25,oy=gy+1.4;
    sfx.shot('pistol',clamp(1-d/50,.25,.8));flash(ox,oy,oz,.18);
    const ok=rand()<(P.mode==='car'?.55:.35)*(d<7?1.4:1),mx=ok?0:rnd(-2,2),mz=ok?0:rnd(-2,2);
    tracer(ox,oy,oz,pp.x+mx,(onWalk(pp.x,pp.z)?.3:0)+(P.mode==='car'?.9:1.2),pp.z+mz);if(ok)hurtPlayer(8);
    if(rand()<.15)say(f.m,pick(['Drop the weapon!','Get down!','Stop resisting!']))}}
  else if(!P.inside&&d>1.4){spd=wanted>=2?6.5:6;                        // run after you (around walls if needed)
   for(const o of[0,.7,-.7,1.4,-1.4]){const a=f.h+o,nx=f.x+Math.sin(a)*spd*dt,nz=f.z+Math.cos(a)*spd*dt;if(!hit(nx,nz,.35)&&nx<SHORE+3){f.x=nx;f.z=nz;break}}}
  const run=animate(f.m,spd,dt);
  f.m.position.set(f.x,gy+(spd?Math.abs(Math.sin(f.m.userData.ph))*(.025+run*.05):0),f.z);f.m.rotation.set(run*.2,f.h,0)}}
// ---- every frame ----
function combatTick(dt){fxTick(dt);P.fireT-=dt;if(P.aimT>0)P.aimT-=dt;
 if(hurtA>0){hurtA-=dt*1.4;$('hurt').style.opacity=Math.max(0,hurtA)}
 if(P.reloadT>0&&(P.reloadT-=dt)<=0&&P.gun){const g=P.guns[P.gun],n=Math.min(GUNS[P.gun].mag-g.mag,g.ammo);g.mag+=n;g.ammo-=n}
 if(!wanted&&P.hp<100)P.hp=Math.min(100,P.hp+dt*2);                     // slowly heal when nobody is after you
 if(P.food&&!P.gun&&keys.KeyF&&!P.fWas)eat();P.fWas=keys.KeyF;if(P.eatT>0)P.eatT-=dt;
 const can=P.gun&&P.mode==='foot'&&!P.inside,trig=keys.KeyF||keys.Mouse;
 P.target=can?aimAt(GUNS[P.gun].range):null;
 if(can&&trig){if(Math.abs(camYaw)>.05){P.h+=camYaw;camYaw=0}fire()}
 P.m.userData.aim=!!(can&&(trig||P.aimT>0))}
const av=new THREE.Vector3();
function gunHud(){const g=P.gun&&P.guns[P.gun];
 $('gun').innerHTML=g?`${GUNS[P.gun].name} ${P.reloadT>0?'<small>reloading…</small>':`${g.mag}<small> / ${g.ammo}</small>`}`:Object.keys(P.guns).length?'Fists <small>(C to switch)</small>':'';
 $('life').firstChild.style.width=Math.max(0,P.hp)+'%';$('life').lastChild.style.width=P.armor*2+'%';
 const el=$('aim'),t=state==='play'&&P.target;if(t){av.set(t.x,(onWalk(t.x,t.z)?.3:0)+t.y,t.z).project(camera);el.style.left=(av.x+1)/2*VW+'px';el.style.top=(1-av.y)/2*VH+'px'}el.hidden=!t||av.z>1}

// ---------- jobs from the phone, combos, garage, businesses and street events: see play/extras.ts ----------
const EX=setupExtras({P,stats,cars,peds,scene,fx:fxp,toast,banner,sfx,speak,say,unlock,save,fade,spot,farFrom,marker,makeCar,makeAI,removeCar,pedMesh,dropMesh,knockDown,heat,ppos,onWalk,addXP,get VS(){return VS},get others(){return others},enterCar,myName:()=>myName(),leave,
 get cash(){return cash},set cash(v){cash=v},get clock(){return clock},get state(){return state},set state(v){state=v},
 hideMission(){mPick.visible=mDrop.visible=false},showMission(){if(VS.on)return;mPick.visible=job.stage===1&&(job.kind==='deliver'||job.kind==='race');mDrop.visible=job.stage===2}});
// ---------- playing against each other: delivery battle, superpowers, bumping, stealing cars. See play/versus.ts ----------
const others=new Map();   // the other players (and bots) in town
const VS=setupVersus({THREE,tex,P,stats,cars,scene,fx:fxp,toast,banner,sfx,speak,say,unlock,farFrom,marker,makeCar,removeCar,enterCar,exitCar,launch,hit,ppos,addXP,keys,
 get others(){return others},get bots(){return bots},get EX(){return EX},myName:()=>myName(),hurt:n=>hurtPlayer(n),ko,ouch,shake:v=>{shake=Math.max(shake,v)},
 botReset(b,walk){b.ride='foot';b.modeT=rnd(12,25);if(walk)[b.x,b.z]=botPt(b.i,b.j,b.d,b.off());else botPlace(b);if(!walk)b.fresh=true},
 get cash(){return cash},set cash(v){cash=v},get clock(){return clock},get state(){return state},
 hideMission(){mPick.visible=mDrop.visible=false},showMission(){EX.showMission()}});
// ---------- weather: mostly sunny, now and then a shower rolls in. The roads get wet, shiny and slippery ----------
let rain=0,rainTo=0,wxT=rnd(80,170),boltT=9,bolt=0,fillT=2;
function weatherTick(dt){if((wxT-=dt)<=0){if(rainTo){rainTo=0;wxT=rnd(150,280)}else{rainTo=rnd(.6,1);wxT=rnd(50,95);toast('Rain is coming in. Careful, the roads get slippery')}}
 rain+=clamp(rainTo-rain,-dt*.09,dt*.09);U.wet.value=clamp(U.wet.value+(rain>.15?dt*.07*rain:-dt*.018),0,1);A.rainV=P.inside?rain*.25:rain;
 if(rain>.75&&(boltT-=dt)<=0){boltT=rnd(8,20);bolt=1;setTimeout(()=>sfx.thunder(),rnd(300,1800))}}

// ---------- update ----------
function update(dt){
 clock+=dt;wcool-=dt;bubTick(dt);coinTick(dt);combatTick(dt);if(P.boost>0)P.boost-=dt;if(P.ice>0&&(P.ice-=dt)<=0)dress();dayT=(dayT+dt/480)%1;
 let fw=(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0),tr=(keys.KeyA||keys.ArrowLeft?1:0)-(keys.KeyD||keys.ArrowRight?1:0);
 if(P.koT>0){fw=tr=0;if((P.koT-=dt)<=0)revive()}P.thr=fw;lookTick(dt,fw);
 altTick(dt);
 if(P.inside&&P.inside.home&&(tvT-=dt)<=0){tvT=.1;tvDraw(clock)}
 if(P.mode==='foot'&&P.climb)climbTick(dt);
 else if(P.mode==='foot'&&P.rest)restTick(dt);
 else if(P.mode==='foot'){if(!P.roof&&!P.alt)P.y=0;
  if(keys.Space&&!P.spWas&&!(P.flyT>0)&&!(P.jy>0)&&!(P.koT>0)&&P.alt<.3){P.jv=6.6;P.jy=.01;sfx.jump();EX.did('hop')}P.spWas=keys.Space;   // Space: jump
  if(P.jy>0){P.jy+=P.jv*dt;P.jv-=19*dt;if(P.jy<=0){P.jy=0;P.jv=0;sfx.land()}}const air=P.alt>1,RB=P.roof&&P.roof.b,H=RB?(x,z,r)=>x<RB.x0+r||x>RB.x1-r||z<RB.z0+r||z>RB.z1-r:P.inside?hitIn:air?(x,z,r)=>hitAt(x,z,r,P.alt):(x,z,r)=>hit(x,z,r)||!inCar(P.x,P.z,r)&&inCar(x,z,r),run=keys.ShiftLeft||keys.ShiftRight;P.h+=tr*2.8*dt;
  const wade=P.inside||P.roof||air?0:seaDepth(P.x),sp=fw*(fw<0?3:P.flyT>0?17:run?11*(P.boost>0?P.boostK:1):6)*(P.inside?1:VS.speed())*(1-.6*wade),nx=P.x+Math.sin(P.h)*sp*dt,nz=P.z+Math.cos(P.h)*sp*dt;   // jog 6 m/s, hold Shift to sprint 11 m/s
  let bp=null;if(!H(nx,P.z,.4)&&(air||!(bp=body(nx,P.z))))P.x=nx;if(!H(P.x,nz,.4)){const b2=!air&&body(P.x,nz);if(!b2)P.z=nz;else bp=b2}
  if(!P.inside&&!P.roof)softEdge(P,dt);if(wade>.02&&sp&&(P.wadeT=(P.wadeT||0)-dt)<=0){P.wadeT=.34;sfx.wade();for(const e of[-1,1])fxp.spray(P.x,P.z,Math.cos(P.h)*e,-Math.sin(P.h)*e,0,0,.4);fxp.foam(P.x,P.z,.8)}
  if(bp&&sp)bump(bp);                                    // you can't walk through people any more
  const r=animate(P.m,Math.abs(sp),dt),rp=!P.inside&&!P.roof&&!(P.alt>.3)&&rampY(P);
  if(P.eatT>0){const u=P.m.userData,k=Math.sin(Math.min(1,P.eatT/.75)*Math.PI);u.limbs[3].rotation.x=-.25-k*.75;u.elbows[1].rotation.x=-.3-k*1.9}   // hand to mouth
  {const u=P.m.userData;if(u.foodG)u.foodG.rotation.x=-(u.limbs[3].rotation.x+u.elbows[1].rotation.x)}
  if(P.jy>0){const u=P.m.userData;u.limbs[0].rotation.x=-.7;u.limbs[1].rotation.x=-.2;u.knees[0].rotation.x=1.2;u.knees[1].rotation.x=.6;u.limbs[2].rotation.x=u.limbs[3].rotation.x=-.9}   // in the air: knees up, arms out
  P.m.position.set(P.x,Math.max(P.roof?P.y:P.alt>.3?P.alt:P.inside?0:footY(P.x,P.z),rp?rp.y:-9)+(P.jy||0)+(sp&&!(P.jy>0)?Math.abs(Math.sin(P.m.userData.ph))*(.03+r*.06):0),P.z);P.m.rotation.set(P.flyT>0&&sp>0?1.05:sp>0?.04+r*.2:0,P.h,0);if(P.koT>0){P.m.rotation.x=-Math.PI/2;P.m.position.y+=.12}}
 else if(P.car.air)airTick(P.car,dt);
 else{const c=P.car,vt=VT[c.t],tn=EX.tune(),wetR=U.wet.value/tn.grip;let v=c.v;const sky=P.alt>1,gnd=c.gnd=sky?'road':onPark(c.x,c.z)?'grass':groundAt(c.x,c.z),dep=sky?0:seaDepth(c.x),F=FEEL[gnd],HB=keys.Space&&!sky&&!(P.flyT>0),pace=VS.speed();
  const nos=c.nosOn=(keys.ShiftLeft||keys.ShiftRight)&&!vt.pedal&&P.nos>1&&fw>0&&!EX.frozen&&!(P.koT>0);if(P.koT>0)v-=v*Math.min(1,dt*3);if(nos)P.nos=Math.max(0,P.nos-26*dt/tn.nos);
  const top=Math.max(Math.min(vt.max,5),vt.max*tn.max*pace*(nos?1.28:1)*(P.boost>0&&vt.pedal?1.3:1)*(F.top-(gnd==='sea'?.24*dep:0))),acc=vt.acc*tn.acc*(nos?2:1)*F.acc,brake=35*(1-wetR*.25);
  c.braking=fw<0&&v>1||!!HB&&Math.abs(v)>2;
  if(CINE.on&&v>14)v-=(v-14)*Math.min(1,dt*4);   // you are watching the film, so your own car eases off
  if(EX.frozen)v=0;else if(fw>0)v+=(v<0?35:acc*Math.max(.12,1-(v/top)**2*.8))*dt;else if(fw<0)v-=(v>0?brake:vt.acc*.75)*dt;else v-=v*Math.min(1,.5*dt);   // the faster you go, the harder it is to go faster
  if(v>top)v-=(v-top)*Math.min(1,dt*(1.6+2.4*dep));   // sand, grass and water slow you down little by little
  v=Math.max(v,-Math.min(14,vt.max*.35));
  if(HB)v-=v*Math.min(1,(tr&&!vt.two?.55:2.2)*dt);
  c.h+=tr*dt*(HB?vt.turn*1.45:vt.turn)*tn.grip*F.grip*clamp(v/8,-1,1)*(1-.3*clamp((Math.abs(v)-22)/40,0,1));
  // drifting: with the handbrake on in a corner the back steps out, so the car points further into the bend than it travels
  const want=vt.two?0:(HB&&v>9?tr*.62:tr*wetR*.16*clamp((v-14)/20,0,1));c.slip+=(want-c.slip)*Math.min(1,dt*(HB?3.4:2.5*tn.grip));
  const mh=c.h-c.slip,ox=c.x,oz=c.z;c.x+=Math.sin(mh)*v*dt;c.z+=Math.cos(mh)*v*dt;{const[ex,ez]=overEdge(c.x,c.z),e=softEdge(c,dt);if(e){v-=v*Math.min(1,dt*Math.min(1.2,e*.06));const d=ang2(Math.atan2(-ex,-ez)+(v<0?Math.PI:0),c.h);c.h+=clamp(Math.abs(d)>2.9?2:d,-1,1)*Math.min(1,Math.abs(v)/6)*dt*1.3}}   // and the car swings round towards town by itself
  if(c.toss){const T=c.toss;v-=v*Math.min(1,dt*2);c.x+=T.vx*dt;c.z+=T.vz*dt;T.rx+=T.sx*dt;T.rz+=T.sz*dt;if(!(P.alt>0)||(T.t-=dt)<0){c.toss=null;shake=.5;sfx.crash(.6);fxp.sparks(c.x,.4,c.z,14)}}   // flung by another player: you fly with it and drive on when you land
  {const sk=!vt.two&&!c.onRamp&&!sky&&gnd==='road'?Math.max(Math.abs(c.slip)*1.5-.12,c.braking&&v>12&&!HB?.22:0,fw>0&&v>0&&v<5?.12:0)*(1-U.wet.value*.8):0,gy=vehY(c.x,c.z),s=Math.sin(c.h),k=Math.cos(c.h),sv=Math.abs(v),go=!sky&&!c.onRamp&&sv>2.5?gnd:'',bz=vt.two?-.55:c.t==='bus'?-3.6:c.t==='truck'?-2.6:-1.38,bxx=vt.wid*.84;
   A.skidV=Math.abs(v)>4?clamp(sk*1.6,0,1):0;for(const e of[-1,1]){const x=c.x+s*bz+k*bxx*e,z=c.z+k*bz-s*bxx*e;fxp.skid('p'+e,x,gy,z,go==='sand'?.2:go==='grass'?.26:sv>1?sk:0);
    if(go==='sand'||go==='grass'){if(rand()<dt*(vt.two?28:55)*Math.min(1,sv/9))fxp[go](x,gy,z,s*v,k*v,clamp(sv/15,.5,1))}   // sand or grass flies up behind the wheels
    else if(go==='sea'){const f=vt.len*.55,w=vt.wid;if(rand()<dt*62*Math.min(1,sv/6))fxp.spray(c.x+s*f+k*w*e,c.z+k*f-s*w*e,k*e,-s*e,s*v,k*v,clamp(sv/11,.55,1.1)*(vt.two?.6:1));if(rand()<dt*28)fxp.foam(x,z)}   // a bow wave on both sides, foam behind
    if(sk>.14&&Math.abs(v)>4&&rand()<dt*40)fxp.smoke(x,gy,z,Math.min(1,sk*2));}
   if(gnd==='sea'&&c.was_!=='sea'&&sv>5){fxp.splash(c.x+s*vt.len,c.z+k*vt.len,clamp(sv/22,.4,1.3));sfx.splash(clamp(sv/24,.35,1));shake=Math.max(shake,.15)}c.was_=gnd;c.rough=sky?0:F.bump*clamp(sv/12,0,1)
   if(nos)for(const e of[-.5,.5])fxp.nitro(c.x+s*-(vt.len+.12)+k*e*vt.wid,gy+.3,c.z+k*-(vt.len+.12)-s*e*vt.wid,-s*4+s*v*.9,-k*4+k*v*.9)}
  // touching things (play/collide.ts): brushing past slides you along, only a real hit in the middle stops you
  const dir=v<0?-1:1,sp0=Math.abs(v),fs=Math.sin(c.h),fk=Math.cos(c.h);let crash=0,other=null,touch=false;c.ghostT=(c.ghostT||0)-dt;
  const wl=outOfWalls(c,vt,solids,sky?P.alt:0);
  if(wl){touch=true;const mx=Math.sin(mh)*dir,mz=Math.cos(mh)*dir,into=-(mx*wl.nx+mz*wl.nz),fresh=!((c.wallT||-9)>clock-.25);c.wallT=clock;
   if(into>.72){crash=sp0*into;v*=crash>6?-.2:-.05}
   else if(into>0){if(fresh){v*=1-into*.3;if(sp0*into>3){fxp.sparks(c.x-wl.nx*vt.wid,.6,c.z-wl.nz*vt.wid,7);sfx.crash(.18)}}v-=v*Math.min(1,into*1.4*dt);
    c.h+=ang2(Math.atan2(mx+wl.nx*into,mz+wl.nz*into),Math.atan2(mx,mz))*Math.min(1,dt*6)}}   // the wall turns you along itself
  if(!sky&&c.ghostT<=0){const t=touchPosts(c,vt,nearPosts(c.x,c.z),dir);
   if(t){touch=true;const st=Math.sign(t.side)*Math.min(Math.abs(t.side),dt*(t.head?2.6:7));
    if(t.head){c.x+=fs*t.back;c.z+=fk*t.back;if(sp0>=4){crash=Math.max(crash,sp0*.9);v*=-.2}else v*=.3}else v-=v*Math.min(1,.3*dt);
    if(fw||sp0>.5){c.x+=fk*st;c.z-=fs*st}}   // sideways round the pole, so you never have to back out
   let hc=null,o1=null;for(const o of cars){if(o===c||o.fly||(o.x-c.x)**2+(o.z-c.z)**2>(vt.len+VT[o.t].len+1)**2)continue;const q=touchCar(c,vt,o,VT[o.t],dir);if(q&&(!hc||q.head&&!hc.head)){hc=q;o1=o}}
   if(hc){touch=true;const T=VT[o1.t],free=(x,z)=>!inSolid(x,z,T.wid),imp=Math.max(sp0*.75,sp0-dir*(o1.v||0)*Math.cos(o1.h-c.h)),fresh=!((o1.touchT||-9)>clock-.4);o1.touchT=clock;
    if(hc.head&&imp>(vt.heavy?8:12)&&o1.kind!=='wreck'&&!o1.van&&T.r<=vt.r*1.2&&!vt.two){if(imp>10)EX.crash();launch(o1,c,imp);v*=.7;c.hp-=imp*.3*tn.hurt}   // a hard hit sends the other car flying; you plough on
    else if(hc.head){if(fresh){crash=Math.max(crash,imp);other=o1;v*=.45}else v-=v*Math.min(1,dt*5);const x=o1.x+hc.nx*hc.pen,z=o1.z+hc.nz*hc.pen;
     if(!vt.two&&free(x,z)){o1.x=x;o1.z=z}else{c.x-=hc.nx*hc.pen;c.z-=hc.nz*hc.pen;if(sp0<4)v*=.3}if(o1.kind==='traffic')o1.v*=.5}   // you shove it along
    else{const st=Math.min(hc.pen,dt*8)*.5,x=o1.x+hc.nx*st,z=o1.z+hc.nz*st;if(free(x,z)){o1.x=x;o1.z=z}c.x-=hc.nx*st;c.z-=hc.nz*st;v-=v*Math.min(1,.4*dt);if(fresh&&sp0>12){sfx.crash(.16);fxp.sparks(c.x+hc.nx*vt.wid,.6,c.z+hc.nz*vt.wid,6)}}}}   // side by side: you slide past each other
  {const into=VS.ram(c,v,ox,oz);if(into!==null){v=into;crash=0}}
  // pushing the pedal and going nowhere? For a moment poles and cars let you through
  if(!c.anc||!fw||Math.hypot(c.x-c.anc[0],c.z-c.anc[1])>1.6)c.anc=[c.x,c.z,clock,0];else{if(touch)c.anc[3]+=dt;if(clock-c.anc[2]>.9&&c.anc[3]>.2){c.anc=null;c.ghostT=1.5}}
  if(crash>10)EX.crash();
  if(vt.two&&crash>14){c.x=ox;c.z=oz;c.v=0;sfx.crash(.8);shake=.5;exitCar();hurtPlayer(15);banner('OUCH!');toast('You came off the '+NAMES[c.t]+'!');return}   // on a bike, a hard crash throws YOU off
  if(crash>6&&!(c.bangT>clock)){c.bangT=clock+.6;c.hp-=crash*.55*tn.hurt;fxp.sparks(c.x+fs*vt.len*dir,.6,c.z+fk*vt.len*dir,16);if(crash>14)fxp.debris(c.x+fs*vt.len*dir,.6,c.z+fk*vt.len*dir,0,0,10);sfx.crash(Math.min(1,crash/35));shake=Math.min(.5,crash/55);
   if(other&&other.kind==='police')addWanted(1);if(other&&other.van){other.hp-=crash*2.4;if(other.hp<=0)wreck(other)}}   // two or three good hits crack the money van open; one crash per bump, not one every frame
  c.v=v;
  if(vt.two){const lean=-tr*.32*clamp(Math.abs(v)/10,0,1);seatRider(P.m,c,lean);ridePose(P.m,(P.m.userData.ph+=v*dt*1.1),vt.pedal);c.m.rotation.z=lean*.8}
  if(!sky&&Math.abs(v)>(vt.pedal?9:5))for(const p of peds)if(p.st!=='down'&&p.st!=='in'&&(p.x-c.x)**2+(p.z-c.z)**2<(vt.r+.6)**2){if(p.kid){const d=Math.hypot(p.x-c.x,p.z-c.z)||1,k=(vt.r+.7)/d,nx=c.x+(p.x-c.x)*k,nz=c.z+(p.z-c.z)*k;if(!hit(nx,nz,.3)){p.x=nx;p.z=nz}scare(p,c.x,c.z);continue}p.st='down';p.timer=12;p.m.rotation.x=-Math.PI/2;p.m.position.y=(onWalk(p.x,p.z)?.3:0)+.12;addWanted(1)}
  if(!sky&&Math.abs(v)>(vt.pedal?9:5))for(const f of officers)if(f.st!=='down'&&(f.x-c.x)**2+(f.z-c.z)**2<(vt.r+.6)**2){downOfficer(f);addWanted(2)}
  if(P.car!==c)return;if(c.hp<=0)wreck(c);else if(!P.alt&&!(P.flyT>0))rampTick(c,v)}
 const pp=ppos();if((fillT-=dt)<=0){fillT=2;const n=cars.reduce((a,c)=>a+(c.kind==='traffic'?1:0),0);   // keep the streets busy: new traffic arrives out of sight
  if(n<TRAFFIC.length)for(let t=0;t<12;t++){const i=Math.floor(rnd(0,N+1)),j=Math.floor(rnd(0,N+1));if(Math.hypot(i*C-pp.x,j*C-pp.z)>150){makeAI('traffic',i,j,anyType());break}}
  const old=cars.filter(c=>c.kind==='parked'&&!c.mine&&Math.hypot(c.x-pp.x,c.z-pp.z)>160);if(cars.filter(c=>c.kind==='parked').length>PARKED.length+6&&old.length)removeCar(old[0])}
 for(const c of cars.slice()){
  if(c.burn>0&&(c.burn-=dt)>0&&rand()<dt*22){fxp.fire(c.x+rnd(-.8,.8),1+rnd(0,.5),c.z+rnd(-.8,.8));if(rand()<.4)fxp.smoke(c.x,1.6,c.z,.9)}
  if(c.fly){flyTick(c,dt);continue}
  if(c.kind==='wreck'&&c!==P.car&&(c.gone-=dt)<=0&&Math.hypot(c.x-pp.x,c.z-pp.z)>40){removeCar(c);continue}   // the tow truck came
  if(c.kind==='traffic'){const ox=c.x,oz=c.z;c.ghost-=dt;if(c.ghost<=0&&blocked(c)){c.v=Math.max(0,c.v-30*dt);c.wait+=dt;if(c.wait>2.5){c.ghost=1.5;c.wait=0}}else{c.wait=0;road(c,dt,VT[c.t].ai,false)}
   if((c.x!==ox||c.z!==oz)&&far2d(c,pp)<900){const L=people();if(touches(c,c.x,c.z,L)){const d=(x,z)=>Math.min(...L.map(q=>Math.hypot(q.x-x,q.z-z)));if(!touches(c,ox,oz,L)||d(c.x,c.z)<d(ox,oz)+.01){c.x=ox;c.z=oz;c.v=0}}}}   // may slip past other cars when stuck, but never through a person, and never pushing one along
  else if(c.kind==='police'&&c.stay>0){c.stay-=dt;c.v=0;c.lights.forEach((l,k)=>l.visible=((clock*7|0)+k)%2===0)}   // stopped to let officers out
  else if(c.kind==='police'){const ox=c.x,oz=c.z,d=Math.hypot(pp.x-c.x,pp.z-c.z),sp=Math.min(36,20+wanted*3.5);c.cool-=dt;
   if(!c.dropped&&d<24&&!P.inside&&officers.length<Math.min(6,wanted*2)){c.dropped=true;c.stay=3;c.v=0;for(const s of[1,-1]){const f=makeOfficer(c.x+Math.cos(c.h)*1.8*s,c.z-Math.sin(c.h)*1.8*s);if(s>0)say(f.m,pick(['Freeze!','Hands up!','Police! Drop it!']))}}
   if(!c.direct&&c.cool<=0&&d<28)c.direct=true;
   if(c.direct){c.h=turn(c.h,Math.atan2(pp.x-c.x,pp.z-c.z),Math.min(1,dt*4));c.v+=(sp-c.v)*Math.min(1,dt*2);const nx=c.x+Math.sin(c.h)*c.v*dt,nz=c.z+Math.cos(c.h)*c.v*dt;
    if(hit(nx,nz,1.6)||nx>SHORE||d>40){c.direct=false;c.cool=2;c.v*=.3;c.ni=clamp(Math.round(c.x/C),0,N);c.nj=clamp(Math.round(c.z/C),0,N)}else{c.x=nx;c.z=nz}}
   else road(c,dt,sp,true);
   for(const o of cars)if(o!==c&&o.kind==='police'){const dx=c.x-o.x,dz=c.z-o.z,q=Math.hypot(dx,dz);if(q>.01&&q<4.2){const m=(4.2-q)*.5,nx=c.x+dx/q*m,nz=c.z+dz/q*m;if(!hit(nx,nz,1.2)){c.x=nx;c.z=nz}}}   // police cars don't drive through each other
   if(Math.hypot(pp.x-c.x,pp.z-c.z)<(P.mode==='car'?3.6:2.6)){c.x=ox;c.z=oz;c.v*=.3;if(P.mode==='car')P.car.v*=.85}
   c.lights.forEach((l,k)=>l.visible=((clock*7|0)+k)%2===0)}
  {const wet=c.x>SHORE?seaDepth(c.x):0,gy=vehY(c.x,c.z)+(wet?Math.sin(clock*1.7+c.z)*.07*wet:0);c.gy=c.gy===undefined?gy:c.gy+(gy-c.gy)*Math.min(1,dt*13);   // the springs smooth out the kerb
   if(!(c===P.car&&c.air)){c.m.position.set(c.x,c.gy+(c.rx?1.6:0)+(c.py||0),c.z);c.m.rotation.y=c.h}
   const far2=(c.x-pp.x)**2+(c.z-pp.z)**2;c.m.visible=far2<48400*Q.far*Q.far;
   if(c.kind!=='wreck'&&!c.fly&&far2<10000){const pv=c._v??c.v,ph=c._h??c.h,dv=(c.v-pv)/Math.max(dt,.004),dh=Math.atan2(Math.sin(c.h-ph),Math.cos(c.h-ph))/Math.max(dt,.004),k=Math.min(1,dt*6),wh=c.m.userData.wheels;c._v=c.v;c._h=c.h;
    // the body leans back when speeding up, dives when braking and rolls in corners; wheels turn and steer
    c.pt+=(clamp(-dv*.0022,-.04,.045)-(c.onRamp?.245:0)-c.pt)*k;c.rl+=(clamp(dh*c.v*.0021,-.05,.05)-c.rl)*k;
    if(!VT[c.t].two&&!(c===P.car&&c.air)){const q=c===P.car&&c.rough||0;c.m.rotation.x=c.pt+(c.toss?c.toss.rx:0)+q*.016*Math.sin(clock*13)+(wet?Math.sin(clock*1.3)*.03*wet:0);c.m.rotation.z=c.rl+(c.toss?c.toss.rz:0)+q*.018*Math.sin(clock*9.3+1)+(wet?Math.sin(clock*1.1+2)*.035*wet:0)}   // rocking over sand and grass, bobbing in the water
    if(wh){wh.spin=(wh.spin+c.v*dt/.35)%6.2832;const st=c===P.car?tr*.5*(1-clamp(Math.abs(c.v)/70,0,.7))-c.slip*.8:clamp(dh*.35,-.5,.5);wh.steer+=(st-wh.steer)*Math.min(1,dt*9)}
    const tl=c.m.userData.tail;if(tl){const b=c===P.car?c.braking:dv<-5||c.v<.4&&c.kind!=='parked';tl.material=b&&c.kind!=='parked'?brakeM:tailM}}}
  if(c.rider&&c.rider.visible){seatRider(c.rider,c,0);if(VT[c.t].pedal)ridePose(c.rider,clock*c.v*1.1,true)}}
 // pedestrians
 for(const p of peds){let spd=0;
  if(p.st==='down'){p.timer-=dt;if(p.timer<=0){p.m.rotation.x=0;backToLoop(p)}continue}
  if(p.st!=='flee'&&p.st!=='in'&&shotAt>clock-.2&&(p.x-shotX)**2+(p.z-shotZ)**2<500)scare(p,shotX,shotZ);   // gunshots nearby: run
  if(p.st==='in'){p.timer-=dt;if(p.timer>0)continue;const d=p.door;p.m.visible=true;p.x=d.x+d.nx*.35;p.z=d.z+d.nz*.35;p.t=d.t;goTo(p,d.px,d.pz,'walk')}   // come back out
  if(p.st!=='flee')for(const c of cars)if(Math.abs(c.v)>8&&(c.x-p.x)**2+(c.z-p.z)**2<110){p.st='flee';p.timer=rnd(1.5,2.5);p.fh=Math.atan2(p.x-c.x,p.z-c.z);if(rand()<.3)say(p.m,pick(['Aaah!','Watch out!','Hey, slow down!']));break}
  p.dcool=(p.dcool||0)-dt;
  if(p.st!=='flee'&&p.next!=='back'&&p.dcool<=0&&P.mode==='foot'&&!P.inside&&!P.roof&&(p.x-P.x)**2+(p.z-P.z)**2<2.9){dodge(p);if(rand()<.5)say(p.m,pick(SORRY))}   // you come close: they step aside by themselves
  if(p.st==='flee'){p.timer-=dt;spd=p.kid?4.6:p.m.userData.age==='elder'?2.1:6.2;let moved=false;                       // run away from the car, around walls if needed
   for(const o of[0,.8,-.8,1.6,-1.6]){const a=p.fh+o,nx=p.x+Math.sin(a)*spd*dt,nz=p.z+Math.cos(a)*spd*dt;if(!hit(nx,nz,.35)){p.x=nx;p.z=nz;p.h=a;moved=true;break}}
   if(!moved)spd=0;if(p.timer<=0)backToLoop(p)}
  else if(p.st==='go'){const dx=p.tx-p.x,dz=p.tz-p.z,L=Math.hypot(dx,dz);spd=p.v;
   if(L<.15){spd=0;if(p.next==='in'){p.st='in';p.m.visible=false;p.timer=rnd(5,15)}else if(p.next==='back')backToLoop(p);else p.st='walk'}
   else{const s=Math.min(L,spd*dt);p.x+=dx/L*s;p.z+=dz/L*s;p.h=Math.atan2(dx,dz)}}
  else{spd=p.v;const L=p.lead;if(L&&L.st==='walk'){const per=4*S4;let d=(L.t-.35*L.dir)-p.t;d=((d%per)+per*1.5)%per-per/2;p.dir=L.dir;spd=clamp(L.v+d*L.dir*1.5,0,L.v*1.8)}   // a child keeps up with their parent
   p.t+=spd*p.dir*dt;const[x,z,seg]=perPt(p,p.t);p.x=x;p.z=z;p.h=[Math.PI/2,0,-Math.PI/2,Math.PI][seg]+(p.dir<0?Math.PI:0);
   if(L){const[ox,oz]=[[0,1],[-1,0],[0,-1],[1,0]][seg];p.x+=ox*.6;p.z+=oz*.6}   // walking on the inside, next to them
   p.cool-=dt;if(p.cool<=0&&!L&&!p.hasKid)for(const d of doorsBy[p.blk]||[])if((d.px-x)**2+(d.pz-z)**2<.6){p.cool=6;if(rand()<.5){p.door=d;goTo(p,d.x+d.nx*.35,d.z+d.nz*.35,'in')}break}}   // (a parent doesn't leave their child outside)
  const far=(p.x-pp.x)**2+(p.z-pp.z)**2>22500*Q.far*Q.far;p.m.visible=!far&&p.st!=='in';if(far)continue;   // people far away (hidden in the haze anyway) are not drawn or animated
  const run=animate(p.m,spd,dt);
  p.m.position.set(p.x,(onWalk(p.x,p.z)?.3:0)+(spd?Math.abs(Math.sin(p.m.userData.ph))*(.025+run*.05)*p.m.userData.bounce:0),p.z);p.m.rotation.set(run*.2,p.h,0)}
 if(P.inside){for(const s of shop){let spd=0;                                  // shoppers stroll the aisles
   if(s.wait>0)s.wait-=dt;else{const dx=IX+s.pts[s.k][0]-s.m.position.x,dz=IZ+s.pts[s.k][1]-s.m.position.z,L=Math.hypot(dx,dz);
    if(L<.1){s.k=(s.k+1)%s.pts.length;if(rand()<.5)s.wait=rnd(1,3)}else{spd=s.v;const st=Math.min(L,spd*dt);s.m.position.x+=dx/L*st;s.m.position.z+=dz/L*st;s.m.rotation.y=Math.atan2(dx,dz)}}
   animate(s.m,spd,dt)}
  clerk.rotation.y=Math.atan2(P.x-clerk.position.x,P.z-clerk.position.z)}
 officersTick(dt,ppos());pickupsTick(dt);netTick(dt);shellsTick();if((saveT-=dt)<=0){saveT=20;save()}
 // jobs and cash
 EX.tick(dt);VS.tick(dt);if(!EX.active&&!VS.on)missionTick(dt,pp);weatherTick(dt);
 for(const b of bucks){if(Math.hypot(pp.x-b.x,pp.z-b.z)<2.8){cash+=50;toast('+$50');sfx.coin();Object.assign(b,spot())}b.m.position.set(b.x,1.2+Math.sin(clock*3+b.x)*.25,b.z);b.m.rotation.y=clock*2}
 // heat
 const cops=cars.filter(c=>c.kind==='police');
 // hiding indoors: the police search the street for a while, then give up. More stars = a longer search
 if((P.inside||P.roof)&&wanted>0){hideT+=dt*(P.roof?.7:1);if(hideT>=hideNeed()){hideT=0;wanted=0;evade=0;clearCops();escaped();sfx.coin();banner('THEY GAVE UP');toast('The police stopped searching. You can go out.')}}else hideT=0;
 if(wanted>0){copT-=dt;if(cops.length<wanted&&copT<=0){copT=2.5;for(let t=0;t<40;t++){const i=Math.floor(rnd(0,N+1)),j=Math.floor(rnd(0,N+1)),d=Math.hypot(i*C-pp.x,j*C-pp.z);if(d>60&&d<140){makeAI('police',i,j);sfx.whoop();break}}}
  const near=[...cops,...officers.filter(f=>f.st!=='down')].reduce((m,c)=>Math.min(m,Math.hypot(c.x-pp.x,c.z-pp.z)),1e9);
  if(!copSaid&&near<35&&!P.inside){copSaid=true;sfx.whoop();speak(pick(['Police! Stop right there!','Freeze! Police!']))}   // the cops arrive
  evade=(near>90||P.inside&&near>25)&&cops.length?evade+dt*(P.inside?1.5:1):0;   // hiding inside a shop helps lose them
  if(evade>6+wanted*2){wanted--;evade=0;if(!wanted){clearCops();toast('You lost them.');escaped()}else if(cops.length){removeCar(cops.reduce((a,c)=>Math.hypot(c.x-pp.x,c.z-pp.z)>Math.hypot(a.x-pp.x,a.z-pp.z)?c:a))}}
  const close=(wanted<2||P.mode==='car')&&cops.some(c=>Math.hypot(c.x-pp.x,c.z-pp.z)<5)||P.mode==='foot'&&!P.roof&&officers.some(f=>f.st!=='down'&&Math.hypot(f.x-P.x,f.z-P.z)<2);bustT=close&&!P.inside&&!(P.alt>2)&&(P.mode==='foot'||Math.abs(P.car.v)<3)?bustT+dt:Math.max(0,bustT-dt);if(bustT>1.6)busted()}
 else{copSaid=false;if(cops.length||officers.length)clearCops()}
 if((toastT-=dt)<=0)toastEl.style.opacity=0;if((bannerT-=dt)<=0)bannerEl.style.opacity=0;
}

// ---------- look ----------
const cDay=new THREE.Color(0xffd9b3),cSet=new THREE.Color(0xff8a6b),cNight=new THREE.Color(0x141a2c),tmp=new THREE.Color();
const camT=new THREE.Vector3(),look=new THREE.Vector3();
// [overhead, horizon, sunlight] colours for day, sunset and night
const skyC=[[0x2a68bd,0xb7cfe6,0xfff0da],[0x33508c,0xf2a070,0xffa566],[0x050914,0x131a2e,0x9fb2ff]].map(r=>r.map(h=>new THREE.Color(h))),sunDir=new THREE.Vector3(),cA=new THREE.Color(),cB=new THREE.Color(),cW=new THREE.Color(1,1,1),lx=new THREE.Vector3(),ly=new THREE.Vector3();
const mix3=(k,out,n)=>n<.5?out.copy(skyC[0][k]).lerp(skyC[1][k],n*2):out.copy(skyC[1][k]).lerp(skyC[2][k],(n-.5)*2);
function skyTick(n,dt){mix3(0,skyU.top.value,n);mix3(1,skyU.hor.value,n);mix3(2,cA,n);bolt=Math.max(0,bolt-dt*3.5);{const g=skyU.hor.value,l=(g.r+g.g+g.b)/3;cB.setRGB(l*.62,l*.67,l*.74);g.lerp(cB,rain*.85);skyU.top.value.lerp(cB,rain*.8)}   // rain clouds take the colour out of the sky
 skyU.cover.value=rain;scene.fog.color.copy(skyU.hor.value);scene.fog.near=(170-rain*130)*Q.far;scene.fog.far=(640-rain*330)*Math.max(Q.far,rain*.75);camera.far=scene.fog.far*1.06;   // nothing behind the haze is drawn

 const night=clamp((n-.55)*3,0,1);sunDir.set(.55,Math.max(.1,.95-Math.min(n,.6)*1.4)*(1-night)+.6*night,.35).normalize();skyU.sunD.value.copy(sunDir);   // the sun sinks; at night the light is the moon
 skyU.night.value=night;skyU.sunC.value.copy(cA).multiplyScalar(1-night);skyU.time.value+=dt;skyU.cloud.value.copy(skyU.hor.value).lerp(cW,.6*(1-night)).multiplyScalar(1-night*.8);
 sun.color.copy(cA);sun.intensity=(2.95-1.85*Math.min(1,n*1.6))*(1-night)+.35*night;sun.intensity*=1-rain*.82;hemi.color.copy(skyU.top.value).lerp(cB.setRGB(1,.93,.84),.8*(1-night)+.4*night);hemi.intensity=.52-.32*night;   // light bounced off sunny walls warms the shade
 
 PS.exposure=(.92-.02*night)*(P.inside?.6:1)+bolt*.9*(P.inside?0:1);U.night.value=clamp((n-.35)*2.2,0,1);U.day.value=Math.max(0,1-n*1.5)*(1-rain*.45);U.time.value+=dt;
 Object.assign(PS,{wet:U.wet.value,night,indoors:!!P.inside,time:skyU.time.value});PS.sunDir.copy(sunDir);PS.sunCol.copy(cA);if(Math.abs(rain-envRain)>.2){envRain=rain;envDirty=true}updateEnv(Math.round(n*25)/25);envTick()}
let envRain=0;
// your own headlights really light up the road at night
const headL=new THREE.SpotLight(0xffeccb,0,70,.52,.75,1.1);scene.add(headL,headL.target);
// Trees, lamps, benches and so on: only the ones near you or in front of the camera are sent to the graphics card
let cullL=null;const cd=new THREE.Vector3(),cullAt={x:1e9,z:0,fx:0,fz:0,w:0,far:0};
function cullTick(){if(!cullL){cullL=[];scene.traverse(o=>{if(o.isInstancedMesh&&o.instanceMatrix.usage!==THREE.DynamicDrawUsage&&o.count>12){cullL.push({o,all:o.instanceMatrix.array.slice(),n:o.count});o.instanceMatrix.setUsage(THREE.DynamicDrawUsage)}})}
 camera.getWorldDirection(cd);const l=Math.hypot(cd.x,cd.z)||1,fx=cd.x/l,fz=cd.z/l,cx=camera.position.x,cz=camera.position.z,w=Math.tan(camera.fov*Math.PI/360)*Math.max(1,camera.aspect)*1.15;
 // the lists are only made again when the camera has really moved or turned (there is some room to spare at the sides)
 const cf=camera.far;if(Math.abs(cx-cullAt.x)+Math.abs(cz-cullAt.z)<3&&fx*cullAt.fx+fz*cullAt.fz>.9985&&Math.abs(w-cullAt.w)<.06&&cf===cullAt.far)return;Object.assign(cullAt,{x:cx,z:cz,fx,fz,w,far:cf});const ff=(lowGPU?cf*.62:cf)**2,near=(Q.reach*1.15)**2;
 for(const o of smalls)o.visible=Math.hypot(o.position.x-cx,o.position.z-cz)-o.geometry.boundingSphere.radius<240*Q.far;
 for(const{o,all,n}of cullL){const a=o.instanceMatrix.array;let k=0;for(let i=0;i<n;i++){const j=i*16,dx=all[j+12]-cx,dz=all[j+14]-cz,f=dx*fx+dz*fz,d2=dx*dx+dz*dz;
   if(d2<near||(f>-4&&d2<ff&&Math.abs(dx*fz-dz*fx)<Math.max(0,f)*w+12)){for(let q=0;q<16;q++)a[k*16+q]=all[j+q];k++}}
  o.count=k;o.visible=k>0;o.instanceMatrix.updateRange.count=k*16;if(k)o.instanceMatrix.needsUpdate=true}}
const camN={on:false,p:new THREE.Vector3(),f:60};   // where the normal camera is while the film shot is on
function view(dt,gd=dt){if(camN.on){camera.position.copy(camN.p);camera.fov=camN.f}const n=.5-.5*Math.cos(dayT*Math.PI*2);
 skyTick(n,dt);
 const glow=clamp((n-.35)*2,0,1);glowM.forEach(m=>m.emissiveIntensity=glow);if(lampGlow)lampGlow.material.opacity=glow*.4;lampM.emissiveIntensity=.35+glow*4.5;tailM.emissiveIntensity=.5+glow*1.2;
 const ph=clock%20,zGo=ph<10;for(const[ax,go]of[['z',zGo],['x',!zGo]]){const t=ph%10,s=go?(t<8?2:1):0;TL[ax].forEach((m,k)=>m.emissiveIntensity=k===s?4:.08)}   // traffic lights take turns
 seaU.uT.value=shoreU.t.value=skyU.time.value;shoreU.light.value=.3+sun.intensity*.27;   // waves move with the clock; the shore gets darker at night
 const car=P.mode==='car',t=car?P.car:P,d=car?VT[P.car.t].cam:P.inside?3.6:4.1,h=car?VT[P.car.t].camH:P.inside?2.4:2.35;
 // the shadow picture only moves in whole-pixel steps, so shadow edges don't shimmer while you move
 {const px=2*Q.reach/sun.shadow.mapSize.x,ah=car?P.car.h:P.h,fwd=(car?18:10)*Q.reach/60,sx0=t.x+Math.sin(ah)*fwd,sz0=t.z+Math.cos(ah)*fwd;lx.set(sunDir.z,0,-sunDir.x).normalize();ly.crossVectors(sunDir,lx);
  const a=Math.round((sx0*lx.x+sz0*lx.z)/px)*px-(sx0*lx.x+sz0*lx.z),b=Math.round((sx0*ly.x+sz0*ly.z)/px)*px-(sx0*ly.x+sz0*ly.z),cx=sx0+lx.x*a+ly.x*b,cy=ly.y*b,cz=sz0+lx.z*a+ly.z*b;
  sun.position.set(cx+sunDir.x*200,cy+sunDir.y*200,cz+sunDir.z*200);sun.target.position.set(cx,cy,cz)}
 headL.intensity=car&&!VT[P.car.t].pedal?U.night.value*2.6:0;if(headL.intensity){const q=P.car,s=Math.sin(q.h),k=Math.cos(q.h),L=VT[q.t].len+.1;headL.position.set(q.x+s*L,.9+(q.gy||0),q.z+k*L);headL.target.position.set(q.x+s*(L+14),0,q.z+k*(L+14))}
 // the camera sits on a ball around you: the mouse (or a finger) turns it round you and tilts it,
 // so you can look behind, to the sides, down at the street or right up into the sky
 const yw=t.h+camYaw-(car?(P.car.slip||0)*.6:0),R=Math.hypot(d,h-1),el=clamp(Math.atan2(h-1,d)-camPitch*.8,.03,1.3),by=P.mode==='foot'?(P.y||0):P.alt||0;
 camT.set(t.x-Math.sin(yw)*R*Math.cos(el),by+1+R*Math.sin(el),t.z-Math.cos(yw)*R*Math.cos(el));
 if(P.inside){const q=room();camT.x=clamp(camT.x,q.x-9.4,q.x+9.4);camT.z=clamp(camT.z,q.z-6.5,q.z+6.5);camT.y=Math.min(camT.y,P.inside.home?3.1:4.1)}
 else if(P.roof&&P.mode==='foot'||P.alt>3){}   // keep the camera inside the room
 else for(let k=1;k<=12;k++){const f=k/12;if(inSolid(t.x+(camT.x-t.x)*f,t.z+(camT.z-t.z)*f,.3)){const b=Math.max(.15,(k-1)/12);camT.x=t.x+(camT.x-t.x)*b;camT.z=t.z+(camT.z-t.z)*b;break}}   // never put the camera inside a building
 if(snap){camera.position.copy(camT);snap=false}else camera.position.lerp(camT,1-Math.exp(-dt*5));
 if(shake>0){camera.position.x+=rnd(-1,1)*shake;camera.position.y+=rnd(-1,1)*shake;shake=Math.max(0,shake-dt*1.5)}
 look.set(t.x+Math.sin(yw)*3,by+(car?1.6:1.2)+Math.max(0,camPitch)*7,t.z+Math.cos(yw)*3);camera.lookAt(look);
 {const v=car?Math.abs(P.car.v):0,nb=car&&P.car.nosOn;camera.fov+=(60+v*.34+(nb?9:0)-camera.fov)*Math.min(1,dt*4);PS.speed+=((car&&!P.car.air?clamp((v-20)/26,0,1)+(nb?.6:0):0)-PS.speed)*Math.min(1,dt*4)}
 if(camN.on=CINE.on){camN.p.copy(camera.position);camN.f=camera.fov;CINE.aim(camera,state==='play'?dt:0);camera.position.y+=shake*rnd(-.3,.3);PS.speed=0}camera.updateProjectionMatrix();
 mPick.rotation.y+=dt;mDrop.rotation.y+=dt;lifeTick(dt);cullTick();sky.position.copy(camera.position);wheelsTick(scene,camera.position);
 fxp.tick(gd,camera,renderer.domElement.height,clamp(.12+sun.intensity*.34,.1,1),rain,!!P.inside)}
const mapC=$('map'),mx=mapC.getContext('2d'),MS=W+110,ms=360/MS,base=document.createElement('canvas');base.width=base.height=360;
const X=x=>(W+90-x)*ms,Y=z=>(W+55-z)*ms;
{const g=base.getContext('2d');g.fillStyle='#86c47a';g.fillRect(0,0,360,360);g.fillStyle='#1fb5a8';g.fillRect(0,0,X(W+70),360);g.fillStyle='#f3d29b';g.fillRect(X(W+70),0,X(W+R/2)-X(W+70),360);
 g.fillStyle='#4a4954';g.fillRect(X(W+R/2),Y(W+R/2),(W+R)*ms,(W+R)*ms);g.fillStyle='#e3d6c6';
 for(let i=0;i<N;i++)for(let j=0;j<N;j++)g.fillRect(X(i*C+R/2+B),Y(j*C+R/2+B),B*ms,B*ms);
 g.fillStyle='#8fd18a';for(const[x,z]of parks)g.fillRect(X(x+B),Y(z+B),B*ms,B*ms);
 g.fillStyle='#b9a99a';for(const s of solids)g.fillRect(X(s.x1),Y(s.z1),(s.x1-s.x0)*ms,(s.z1-s.z0)*ms)}
function dot(x,z,r,c){mx.fillStyle=c;mx.beginPath();mx.arc(X(x),Y(z),r,0,7);mx.fill()}
// the HUD only touches the page when something actually changed: rewriting text every frame makes the browser redo its layout
const txt=(id,v)=>{const e=$(id);if(e._t!==v){e._t=v;e.textContent=v}};let hudN=0,hst=null;
// ---------- coins on the street: grab them for cash; grab several quickly for a combo (up to x5) ----------
const COINS=[],NC=14,coinIM=new THREE.InstancedMesh(new THREE.CylinderGeometry(.42,.42,.09,20).rotateX(Math.PI/2),new THREE.MeshStandardMaterial({color:0xffc928,metalness:.8,roughness:.25,emissive:0x8a5c00,emissiveIntensity:.7}),NC),cM=new THREE.Object3D();
coinIM.castShadow=true;coinIM.frustumCulled=false;scene.add(coinIM);let coinN=0,coinT=0,coinTip=true;
function coinSpot(){const pp=ppos();for(let t=0;t<20;t++){const a=rnd(0,7),d=rnd(25,120),x=pp.x+Math.sin(a)*d,z=pp.z+Math.cos(a)*d;if(x>-4&&x<W+4&&z>-4&&z<W+4&&!hit(x,z,1.2))return{x,z}}return null}
function coinTick(dt){coinIM.visible=!P.inside;if(P.inside||state!=='play')return;const pp=ppos(),r=P.mode==='car'?3.4:1.7,up=P.mode==='car'?P.alt||0:P.roof||P.climb?P.y:0;
 if(COINS.length<NC){const s=coinSpot();if(s)COINS.push(s)}
 if(coinN&&(coinT-=dt)<=0)coinN=0;
 for(let k=COINS.length;k--;){const c=COINS[k],d=Math.hypot(c.x-pp.x,c.z-pp.z);
  if(d<r&&up<3){COINS.splice(k,1);coinN++;coinT=5;const x=Math.min(coinN,5),pay=10*x;cash+=pay;sfx.cash();fxp.sparks(c.x,1.1,c.z,8);EX.did('coin');EX.did('coinx',x);
   if(x>=2)banner(`COMBO x${x}  +$${pay}`);else if(coinTip){coinTip=false;toast(`+$${pay}. Grab the next coin within 5 s for a combo!`)}}
  else if(d>180)COINS.splice(k,1)}
 for(let k=0;k<NC;k++){const c=COINS[k];if(c){cM.position.set(c.x,1.05+Math.sin(clock*3+k)*.15,c.z);cM.rotation.set(0,clock*2.6+k,0);cM.scale.setScalar(1)}else cM.scale.setScalar(0);cM.updateMatrix();coinIM.setMatrixAt(k,cM.matrix)}coinIM.instanceMatrix.needsUpdate=true}
let dailyT=0;
function dailyHud(){if((dailyT-=1/60)>0)return;dailyT=.5;const el=$('daily');if(!EX.today)return;const html='<b>TODAY</b>'+EX.today.map(c=>{const[n,ok]=EX.chal(c);return`<div class="${ok?'ok':''}">${ok?'✓':'○'} ${c.text} ${ok?'':`<small>${Math.min(n,c.goal)|0}/${c.goal}</small>`}</div>`}).join('');if(el._h!==html){el._h=html;el.innerHTML=html}}
function hud(){bubDraw();dailyHud();gunHud();progressHud();netHud();txt('cash','$'+cash.toLocaleString());
 [...$('stars').children].forEach((b,i)=>b.classList.toggle('on',i<wanted));$('stars').classList.toggle('blink',evade>0&&wanted>0);
 const pp=ppos(),jb=$('job');jb.classList.toggle('drop',VS.on?!!VS.carry:job.kind==='deliver'&&job.stage===2);
 txt('job',EX.active?EX.text():VS.on?VS.text():missionText(pp));{const e=EX.event();$('event').hidden=!e;if(e)txt('event',e)}
 $('spd').hidden=P.mode!=='car';if(P.car){$('spd').querySelector('.n').textContent=Math.round(Math.abs(P.car.v)*3.6);$('hp').firstChild.style.width=clamp(P.car.hp/VT[P.car.t].hp*100,0,100)+'%';$('nos').firstChild.style.width=P.nos+'%'}
 const free=P.mode==='foot'&&!P.inside&&!P.roof,nd=free&&nearDoor(),nc=free&&nearCar(),nl=free&&nearLadder();
 txt('hint',P.climb?'Climbing · hold W to go faster · S to go back':P.food&&!P.inside&&!nd&&!nc?`F  ${FOOD[P.food.id].s==='gulp'||FOOD[P.food.id].k==='cup'?'drink':'eat'} your ${I[P.food.id].n.toLowerCase()} (${P.food.left} left)`:(P.inside||P.roof)&&wanted>0?`Hiding… the police give up in ${Math.ceil(hideNeed()-hideT)} s`:P.inside?(Math.hypot(P.x-exitPt().x,P.z-exitPt().z)<2.6?'E  go back outside':P.inside.home?(P.rest?(P.rest.k==='bed'?'E  sleep till morning (saves your game) · W get up':`${TV[tvCh%4]} · Q next channel · W get up`):nearBed()?'E  lie down on the bed':nearSofa()?'E  sit down and watch TV':'Your place · bed, sofa and TV'):(hst=station())?(STOCK[P.inside.name][hst]?`E  buy at ${PLACE[hst]}`:`Nothing for sale at ${PLACE[hst]}`):`Inside ${P.inside.name} · walk to the green EXIT sign`):P.roof?(Math.hypot(P.x-P.roof.tx,P.z-P.roof.tz)<2?'E  climb down the ladder':'On the roof'):nd?(nd.home?'E  go into the house':`E  go into ${nd.name}`):nl?'E  climb the ladder to the roof':nc?(nc.kind==='traffic'?`E  steal this ${NAMES[nc.t]}${copsOn?' (raises heat)':''}`:VT[nc.t].two?`E  get on the ${NAMES[nc.t]}`:`E  get in the ${NAMES[nc.t]}`):free&&VS.victim()?`E  steal ${VS.victim().name}'s ride`:P.mode==='car'&&Math.abs(P.car.v)<2&&!(P.alt>1)?'E  get out':'');
 if(hudN++%3)return;   // the map is redrawn 20 times a second, not 60
 mx.drawImage(base,0,0);if(mPick.visible)dot(mPick.position.x,mPick.position.z,9,'#ffd23f');if(mDrop.visible)dot(mDrop.position.x,mDrop.position.z,9,'#2fe6d3');
 for(const b of bucks)dot(b.x,b.z,3.5,'#2f9e44');for(const g of gunPicks)if(g.m.visible)dot(g.x,g.z,4,'#2a2522');for(const k of kits)if(k.m.visible)dot(k.x,k.z,4,'#ff4f5e');
 for(const f of officers)if(f.st!=='down')dot(f.x,f.z,3.5,'#2266ff');netDots();EX.dots(dot);if(!P.inside)VS.dots(dot);
 for(const c of cars)if(c.kind==='police')dot(c.x,c.z,6,(clock*6|0)%2?'#ff2244':'#2266ff');
 mx.save();mx.translate(clamp(X(pp.x),14,346),clamp(Y(pp.z),14,346));mx.rotate(-pp.h);mx.fillStyle='#ff6b5b';mx.strokeStyle='#fff';mx.lineWidth=3;mx.beginPath();mx.moveTo(0,-13);mx.lineTo(9,10);mx.lineTo(0,5);mx.lineTo(-9,10);mx.closePath();mx.stroke();mx.fill();mx.restore()}

// ---------- looking around with the mouse or a finger ----------
let camYaw=0,camPitch=0,lookT=-9;
function lookBy(dx,dy){if(state!=='play')return;camYaw-=dx*.0055;camPitch=clamp(camPitch-dy*.0045,-.6,1.1);lookT=clock+4}
function lookTick(dt,fw){
 if(P.mode==='foot'&&fw>0&&!P.inside){const k=Math.min(1,dt*7),dh=Math.atan2(Math.sin(camYaw),Math.cos(camYaw))*k;P.h+=dh;camYaw-=dh}   // walking goes where you look
 if(clock>lookT&&(P.mode==='car'&&Math.abs(P.car.v)>3||P.inside)){const k=Math.min(1,dt*2);camYaw=Math.atan2(Math.sin(camYaw),Math.cos(camYaw))*(1-k);camPitch*=1-k}}   // driving: the view drifts back behind the car
{const cv=renderer.domElement;let tid=null,tx=0,ty=0;
 cv.addEventListener('mousedown',e=>{if(!phone&&state==='play'&&e.button===0&&document.pointerLockElement!==cv&&cv.requestPointerLock)try{cv.requestPointerLock()}catch(_){}});
 addEventListener('mousemove',e=>{if(document.pointerLockElement===cv)lookBy(e.movementX,e.movementY);else if(e.buttons&3&&e.target===cv)lookBy(e.movementX*1.6,e.movementY*1.6)});   // locked mouse, or just hold a button and drag
 cv.addEventListener('pointerdown',e=>{if(e.pointerType!=='mouse'&&tid===null){tid=e.pointerId;tx=e.clientX;ty=e.clientY}});
 addEventListener('pointermove',e=>{if(e.pointerId!==tid)return;let dx=e.clientX-tx,dy=e.clientY-ty;tx=e.clientX;ty=e.clientY;
  if(document.documentElement.classList.contains('rot'))[dx,dy]=[dy,-dx];lookBy(dx*1.8,dy*1.8)});   // the page may be turned sideways on a phone
 for(const ev of['pointerup','pointercancel'])addEventListener(ev,e=>{if(e.pointerId===tid)tid=null})}
// ---------- playing together: everyone who has the game open at the same time is in the same town ----------
// Each player sends where they are about 10 times a second ("presence"); we draw everyone else from that.
// What other players send is just data: numbers are clamped, names are shown as plain text, never as code.
let net=null,netT=0,lastSay=null;const CHAT=['Hi! 👋','Follow me!','Race you!','Help, cops!','Nice ride!','Bye!'];let chatK=0;
const myName=()=>{const n=($('nick')&&$('nick').value||'').trim().slice(0,14);return n||HEROES[P.who].name.split(' ')[0]};
function num(v,a,b,d=0){v=+v;return Number.isFinite(v)?clamp(v,a,b):d}
function chat(text){if(state!=='play')return;text=text||CHAT[chatK++%CHAT.length];say(P.mode==='car'?P.car.m:P.m,text,true);lastSay={s:text,at:Date.now()};if(net)net.presence({say:lastSay}).catch(()=>{})}
function seePeer(p){const q=p.presence||{},who=HEROES[q.who]?q.who:'maya';let o=others.get(p.peer);
 if(!o||o.who!==who){if(o)dropPeer(p.peer);const h=HEROES[who];o={who,m:pedMesh(h.shirt,h.gender,{...h.look,size:1}),veh:null,vt:'',x:0,z:0,h:0,tx:0,tz:0,th:0,seen:false,tag:document.createElement('div'),said:0,bot:!!p.bot};
  o.tag.className='tag';document.body.appendChild(o.tag);others.set(p.peer,o)}
 o.tx=num(q.x,-1500,1500);o.tz=num(q.z,-1500,1500);o.th=num(q.h,-50,50);o.y=num(q.y,0,80);o.mode=['foot','car','in'].includes(q.m)?q.m:'foot';o.id=p.peer;
 o.vc=q.vc===1;o.mic=q.mic===1;o.name=String(q.n||'Player').slice(0,14);o.lv=num(q.lv,1,9,1)|0;o.rk=String(RANKS[num(q.rk,0,RANKS.length-1)|0][1]);o.w=num(q.w,0,5)|0;
 const t=VT[q.t]?q.t:'car';if(o.mode==='car'&&(o.vt!==t||!o.veh)){if(o.veh)scene.remove(o.veh);o.veh=vehMesh(t,(num(q.c,0,0xffffff,0xffffff))|0);o.vt=t}
 if(o.mode!=='car'&&o.veh){scene.remove(o.veh);o.veh=null;o.vt=''}
 if(!o.seen){o.x=o.tx;o.z=o.tz;o.h=o.th;o.seen=true}
 o.tag.textContent=`${voice&&voice.talking(o.id)?'🔊 ':o.mic?'🎤 ':''}${VS.carries(o)?'📦 ':''}${o.pw==='s'?'🛡️ ':o.pw==='t'?'⚡ ':''}${o.name} · ${o.rk}${o.w?' '+'★'.repeat(o.w):''}`;
 if(q.say&&typeof q.say.s==='string'&&q.say.at!==o.said){o.said=q.say.at;say(o.veh||o.m,q.say.s.slice(0,40))}
 VS.peer(o,q);EX.peer(o,q.ra);peerGun(o,q.gn)}
// another player's gun: shown in their hand, raised when they aim, with a flash and a bullet line for every shot
function peerGun(o,s){const m=typeof s==='string'&&/^(pistol|smg|shotgun)\.(\d{1,3})\.([01])$/.exec(s),id=m&&o.mode==='foot'?m[1]:'',u=o.m.userData;
 if(id!==o.gun){if(o.gunM){o.gunM.parent&&o.gunM.parent.remove(o.gunM);o.gunM=null}o.gun=id;if(id){o.gunM=gunMesh(id);o.gunM.position.set(0,-.27,.02);u.elbows[1].add(o.gunM)}}
 u.aim=!!(id&&+m[3]);if(!id){o.shots=undefined;return}
 const n=+m[2];if(o.shots===undefined){o.shots=n;return}let k=(n-o.shots+1000)%1000;o.shots=n;if(!k||k>30)return;
 const pp=ppos(),me=Math.hypot(pp.x-o.x,pp.z-o.z),toMe=me<GUNS[id].range&&ang(Math.atan2(pp.x-o.x,pp.z-o.z),o.h)<.25,y0=(o.y||0)+(onWalk(o.x,o.z)?.3:0)+1.4;
 if(me<90)sfx.shot(id);
 for(let i=0;i<Math.min(k,3);i++){const a=o.h+rnd(-.04,.04),x0=o.x+Math.sin(o.h)*.75+Math.cos(o.h)*.25,z0=o.z+Math.cos(o.h)*.75-Math.sin(o.h)*.25;flash(x0,y0,z0);
  const L=toMe?me:GUNS[id].range*.8;let end=L;for(let q=1;q<L;q++)if(hit(o.x+Math.sin(a)*q,o.z+Math.cos(a)*q,0)){end=q;break}
  tracer(x0,y0,z0,o.x+Math.sin(toMe?Math.atan2(pp.x-o.x,pp.z-o.z):a)*end,toMe?(P.mode==='car'?1:1.3):y0-.2,o.z+Math.cos(toMe?Math.atan2(pp.x-o.x,pp.z-o.z):a)*end)}
 if(toMe&&k){shake=Math.max(shake,.12)}}
function dropPeer(id){const o=others.get(id);if(!o)return;scene.remove(o.m);if(o.veh)scene.remove(o.veh);o.tag.remove();others.delete(id)}
function netTick(dt){botsTick(dt);voiceTick(dt);
 for(const o of others.values()){const k=Math.min(1,dt*10),ox=o.x,oz=o.z;o.x+=(o.tx-o.x)*k;o.z+=(o.tz-o.z)*k;o.h=turn(o.h,o.th,k);const sp=Math.hypot(o.x-ox,o.z-oz)/Math.max(dt,1e-3);o.sp=(o.sp||0)+(Math.min(sp,60)-(o.sp||0))*Math.min(1,dt*4);
  const two=o.veh&&VT[o.vt].two;o.m.visible=!o.ghost&&(o.mode==='foot'||!!two);if(o.veh){o.veh.visible=!o.ghost;o.veh.position.set(o.x,o.y>.5?o.y:vehY(o.x,o.z),o.z);o.veh.rotation.y=o.h}
  if(o.mode==='foot'){const r=animate(o.m,Math.min(sp,12),dt);o.m.position.set(o.x,(o.y||0)+(o.y?0:footY(o.x,o.z)),o.z);o.m.rotation.set(r*.2,o.h,0)}
  else if(two){seatRider(o.m,{x:o.x,z:o.z,h:o.h,t:o.vt},0);ridePose(o.m,clock*sp*1.1,VT[o.vt].pedal)}}
 if(!net||((netT-=dt)>0&&!VS.urgent&&!EX.urgent))return;netT=net.every||.1;const c=P.car;
 net.presence({x:+P.x.toFixed(2),z:+P.z.toFixed(2),h:+(P.mode==='car'?c.h:P.h).toFixed(3),y:+(P.roof||P.climb?P.y:P.alt||0).toFixed(2),...VS.data(),...(voice&&voice.supported?{vc:1,mic:voice.on?1:0}:{}),...EX.data(),...(P.gun&&P.mode==='foot'&&!P.inside?{gn:`${P.gun}.${P.shots||0}.${P.m.userData.aim?1:0}`}:{}),...(P.mode==='car'?{x:+c.x.toFixed(2),z:+c.z.toFixed(2),t:c.t,c:c.col||0xffffff}:{}),
  m:P.inside?'in':P.mode,who:P.who,n:myName(),lv:Math.min(level+1,9),rk:rankOf(xp),w:wanted}).catch(()=>{})}
let listT=0;function netHud(){if(!net&&!bots.length&&!netState)return;const box=$('online');box.hidden=false;const L=[...others.values()],real=L.filter(o=>!o.bot).length;
 if(clock-listT>1||clock<listT){listT=clock;const bt=VS.board();box.firstChild.textContent=bt?`Delivery Battle · ${VS.clock()}`+(net&&real?` · ${real+1} players`:''):(netState||(net?(real?`Online now: ${real+1} players`:'Online: just you. Share the link to play together!'):'Offline'))+(bots.length?` · ${bots.length} bots (B hides)`:'');
 const ul=box.lastChild;ul.textContent='';if(bt)for(const[k,q]of bt.slice(0,8).entries()){const li=document.createElement('div');li.textContent=`${k+1}. ${q.name}${q.carry?' 📦':''}  ${q.sc}`;if(q.me)li.className='me';ul.appendChild(li)}else for(const o of[{name:myName()+' (you)',lv:Math.min(level+1,9),rk:RANKS[rankOf(xp)][1]},...L]){const li=document.createElement('div');li.textContent=`${o.name} · L${o.lv} · ${o.rk}`;ul.appendChild(li)}}
 for(const o of L){const v=o.veh||o.m;bv.set(o.x,(o.y||0)+(o.veh?(VT[o.vt].two?2.3:o.vt==='car'?2.2:3.6):2.4),o.z);const far=bv.distanceTo(camera.position)>90;bv.project(camera);const off=far||bv.z>1||!v.visible||o.ghost||P.inside;
  o.tag.style.display=off?'none':'';o.tag.style.setProperty('--hp',(o.hp??100)+'%');if(!off){o.tag.style.left=(bv.x+1)/2*VW+'px';o.tag.style.top=(1-bv.y)/2*VH+'px'}}}
// other players on the map: a coloured circle with the first letter of their name
function netDots(){mx.font='bold 17px Rubik,system-ui,sans-serif';mx.textAlign='center';mx.textBaseline='middle';
 for(const o of others.values())if(o.mode!=='in'&&!o.ghost){const r=o.bot?10:13;dot(o.x,o.z,r+2,'#fff');dot(o.x,o.z,r,VS.carries(o)?'#ff8c1a':o.bot?'#8a76b0':'#9b5de5');
  mx.fillStyle='#fff';mx.fillText(([...o.name.replace(/^🤖\s*/,'')][0]||'?').toUpperCase(),X(o.x),Y(o.z)+1)}}
// On claude.ai the page's own "room" links players. Everywhere else (GitHub Pages, a file on your computer) players meet
// through a free public message server (MQTT): each player posts where they are to neon-by-the-bay/v1/<room>/<their id>,
// and listens to everyone else in the same room. Add ?room=myfriends to the link for a private-ish town of your own.
let netState='';
let voice=null,voiceT=0;
// voice chat (net/voice.ts): the 🎤 button or Y turns your microphone on and off
async function toggleMic(){const b=$('micBtn');if(!voice||!voice.supported){toast(net?'Voice chat works on the GitHub link, not inside claude.ai':'Not connected to other players yet');return}
 const was=voice.on;if(!await voice.toggle()){toast('The browser did not allow the microphone. Allow it in the address bar and try again');return}
 b.setAttribute('aria-pressed',String(voice.on));toast(voice.on?(voice.links?`Mic on: ${voice.links} player${voice.links>1?'s':''} can hear you`:'Mic on: anyone who joins your room can hear you'):'Mic off');if(!was)sfx.click()}
function voiceTick(dt){if(!voice||(voiceT-=dt)>0)return;voiceT=1;voice.tick([...others.entries()].filter(([,o])=>!o.bot&&o.vc).map(([id])=>id))}
const joinNet=r=>{if(!r)return;net=r;voice=setupVoice(r,()=>A.ctx);net.onPeers(ch=>{for(const p of ch.left)dropPeer(p.peer);for(const p of[...ch.joined,...ch.updated])if(!p.sameTab&&p.kind==='viewer'&&!p.isMe)seePeer(p)},
 ()=>{for(const id of[...others.keys()])if(!others.get(id).bot)dropPeer(id);net=null})};
if(window.claude&&window.claude.use)window.claude.use('room').then(joinNet).catch(()=>{});
else if(location.protocol.startsWith('http')){const srv=gameServerUrl(),status=t=>{netState=t},viaMqtt=()=>mqttRoom(status);   // our own server if there is one, else the free public one
 (srv?serverRoom(srv,status).catch(viaMqtt):viaMqtt()).then(joinNet).catch(()=>{netState='Offline (could not reach the multiplayer server)'})}
// ---------- bots: computer players who drive and walk around town, so you can see what playing together looks like ----------
// They show up exactly like real players (name tag, purple dot on the map, chat bubbles) but have 🤖 in their name. B hides them.
const bots=[];let botsOn=(()=>{try{return localStorage.getItem('neon-bay-bots')!=='off'}catch(_){return true}})(),botT=0;
const BOT_NAMES=['🤖 Priya','🤖 Arjun','🤖 Max'],BOT_SAY=['Hi! 👋','Race you!','Nice ride!','Follow me!','This town is fun!','Anyone up for a race?','Watch out, cops!','Beach time 🏖️'],BOT_RIDE=['car','car','truck','bus','moto','bike','foot','foot'];
const BOT_SPD={foot:3.4,bike:7,moto:14,car:13,truck:10,bus:9};
const botPt=(i,j,d,off)=>{const h=d*Math.PI/2;return[i*C-Math.cos(h)*off,j*C+Math.sin(h)*off]};
function botNext(b){const ds=[0,1,2,3].filter(d=>d!==(b.d+2)%4&&b.i+DX[d]>=0&&b.i+DX[d]<=N&&b.j+DZ[d]>=0&&b.j+DZ[d]<=N);b.d=pick(ds.length?ds:[(b.d+2)%4])}
function botPlace(b){const me=ppos();b.i=clamp(Math.round(me.x/C)+Math.floor(rnd(-1,2)),0,N);b.j=clamp(Math.round(me.z/C)+Math.floor(rnd(-1,2)),0,N);b.d=Math.floor(rnd(0,4));botNext(b);
 [b.x,b.z]=botPt(b.i,b.j,b.d,b.off());b.fresh=true}
function botMode(b){b.ride=pick(BOT_RIDE);b.col=pick([0xd7263d,0x1fb5a8,0xffd23f,0x2b2d42,0xf4f4f0,0x3a86ff,0xff8c42]);b.modeT=rnd(25,50)}
function botsSpawn(){const ids=Object.keys(HEROES);for(let k=0;k<BOT_NAMES.length;k++){const b={id:'bot'+k,name:BOT_NAMES[k],who:ids[(k*2+1)%ids.length],lv:1+k,rk:k,say:null,sayT:rnd(4,12)+k*5,
  off(){return this.ride==='foot'?7.6:3.5}};botMode(b);botPlace(b);bots.push(b)}}
function botsOff(){for(const b of bots)dropPeer(b.id);bots.length=0}
function toggleBots(){botsOn=!botsOn;try{localStorage.setItem('neon-bay-bots',botsOn?'on':'off')}catch(_){}if(!botsOn)botsOff();toast(botsOn?'Bots on: 3 computer players join you':'Bots off')}
function botsTick(dt){if(!botsOn||state!=='play'){return}if(!bots.length)botsSpawn();const me=ppos(),meL=P.inside||P.alt>2||P.roof||P.climb?[]:[{x:me.x,z:me.z,r:P.mode==='car'?VT[P.car.t].wid+.4:.5}];
 for(const b of bots){if((b.modeT-=dt)<=0){botMode(b);[b.x,b.z]=botPt(b.i,b.j,b.d,b.off())}
  if(Math.hypot(b.x-me.x,b.z-me.z)>170)botPlace(b);   // wandered too far: come back near you
  const[tx,tz]=botPt(b.i+DX[b.d],b.j+DZ[b.d],b.d,b.off()),dx=tx-b.x,dz=tz-b.z,dist=Math.hypot(dx,dz),step=BOT_SPD[b.ride]*dt;
  if(b.ride!=='foot'&&meL.length){const h=Math.atan2(dx,dz),ahead=Math.min(dist,step+.6);   // a bot's car waits for you instead of pushing you along
   if(touches({h,t:b.ride},b.x+dx/dist*ahead,b.z+dz/dist*ahead,meL)){if(((b.stopT=(b.stopT||0)+dt)%6)<dt){const o=others.get(b.id);if(o&&o.veh)say(o.veh,pick(['Move, please!','Coming through…','Hello? I need to pass']))}continue}b.stopT=0}
  if(dist<=step){b.i+=DX[b.d];b.j+=DZ[b.d];b.x=tx;b.z=tz;botNext(b)}else{b.x+=dx/dist*step;b.z+=dz/dist*step}
  b.h=Math.atan2(dx,dz);
  if((b.sayT-=dt)<=0){b.sayT=rnd(14,35);b.say={s:pick(BOT_SAY),at:Date.now()}}}
 if((botT-=dt)>0)return;botT=.1;
 for(const b of bots){const foot=b.ride==='foot';seePeer({peer:b.id,bot:true,presence:{x:b.x,z:b.z,h:b.h,y:0,m:foot?'foot':'car',t:foot?undefined:b.ride,c:b.col,who:b.who,n:b.name,lv:b.lv,rk:b.rk,w:0,say:b.say}});
  if(b.fresh){const o=others.get(b.id);if(o){o.x=o.tx;o.z=o.tz}b.fresh=false}}}

// while developing (npm run dev) the game's state can be looked at from the browser console as window.__g
if(import.meta.env.DEV)window.__g={smalls,pedMesh,swing,animate,camera,ladders,COINS,act,ramps,get voice(){return voice},get wanted(){return wanted},get copsOn(){return copsOn},addWanted,heat,job,startMission,setLevel(l,m){level=l;mno=m},VS,floorAt,netTick,get P(){return P},others,bots,get net(){return net},get netState(){return netState},get state(){return state},get cash(){return cash},I,STOCK,LEVELS,sfx,A,buy,openShop,get cur(){return cur},doors,enter,EX,CINE,launch,solids,postG,hit,fxp,ppos,cars,peds,PS,renderer,scene,camera,keys,U,makeCar,useCar,view,draw,set day(v){dayT=v},set rain(v){rain=rainTo=v;U.wet.value=v;wxT=999},set wanted(v){wanted=v},set cash(v){cash=v},get QL(){return QL},get Q(){return Q},get toast(){return toastEl.textContent},update,hud,look(y,p){camYaw=y;camPitch=p;lookT=clock+99}};
// ---------- loop & input ----------
let last=performance.now();
let idle=0;
function frame(now){if(state==='play'&&!document.hidden&&!CINE.on)QL.tick(Math.min(.25,(now-last)/1000));const dt=Math.min(.05,(now-last)/1000);last=now;const gd=state==='play'?dt*CINE.scale(dt):dt;if(state==='play'){update(gd);audioTick()}else if(A.loops)A.loops(0,0,0);if(state==='title')view(dt*.2);else view(dt,gd);hud();if(state!=='pause'||idle++%8===0)draw();requestAnimationFrame(frame)}
const setPause=p=>{if(state==='title')return;if(p){trophies();save()}state=p?'pause':'play';$('pause').hidden=!p;if(A.ctx)p?A.ctx.suspend():A.ctx.resume()};
addEventListener('keydown',e=>{if(e.target&&e.target.tagName==='INPUT')return;if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();if(e.repeat)return;
 if(CINE.on&&state==='play'&&['Space','Enter','KeyE'].includes(e.code)){CINE.end();return}   // skip the slow motion
 if(e.code==='Tab'){e.preventDefault();if(state==='phone')EX.closePhone();else EX.openPhone();return}
 if(state==='phone'){if(e.code==='Escape')EX.closePhone();return}
 if(state==='shop'){const n=+e.key;if(n>=1&&n<=cur.length)buy(n-1);if(e.code==='KeyE'||e.code==='Escape')closeShop();return}
 if(e.code==='KeyE')act();if(e.code==='KeyX')VS.usePower();
 if(state==='play'){
  if(e.code==='KeyQ'){if(P.rest&&P.rest.k==='tv'){tvCh++;tvDraw(clock);sfx.click()}else radioNext()}
  if(e.code==='KeyR')reload();
  if(e.code==='KeyC')switchGun();
  if(e.code==='KeyF'&&P.mode==='foot'&&(!P.gun||P.inside))toast(P.inside?'No shooting in here':'No gun yet: walk over a spinning gun to pick one up');
  if(e.code==='KeyN')toggleMusic();
  if(e.code==='KeyH')sfx.horn(P.mode==='car'?P.car.t:'car');
  {const n=+e.key;if(n>=1&&n<=CHAT.length)chat(CHAT[n-1])}
  if(e.code==='KeyB')toggleBots();if(e.code==='KeyK')toggleCops();
  if(e.code==='KeyY')toggleMic();
  if(e.code==='KeyV'&&!lowGPU){gfxMode=(gfxMode+1)%4;if(gfxMode===3){QL.auto=true;toast('Graphics: automatic')}else{QL.set([4,2,0][gfxMode]);toast(['Graphics: fast','Graphics: balanced','Graphics: cinematic'][gfxMode])}}
  if(e.code==='KeyT')talk();
  if(e.code==='KeyG'&&P.mode==='foot'){const ids=Object.keys(HEROES);makePlayer(ids[(ids.indexOf(P.who)+1)%ids.length]);toast('Playing as '+HEROES[P.who].name)}
  if(e.code==='KeyM'){A.on=!A.on;if(!A.on&&window.speechSynthesis)speechSynthesis.cancel();toast(A.on?'Sound on':'Sound muted')}}
 if(e.code==='KeyP'||e.code==='Escape')setPause(state==='play');keys[e.code]=true});
addEventListener('keyup',e=>{keys[e.code]=false});
addEventListener('blur',()=>{for(const k in keys)keys[k]=false;if(state==='play')setPause(true)});
// when you switch tabs or minimise the window, the game pauses and ALL sound stops
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){for(const k in keys)keys[k]=false;if(state==='play')setPause(true);if(A.ctx)A.ctx.suspend();if(window.speechSynthesis)speechSynthesis.cancel()}
 else if(A.ctx&&state==='shop')A.ctx.resume()});
for(const b of document.querySelectorAll('.who button'))b.onclick=()=>{for(const o of document.querySelectorAll('.who button'))o.setAttribute('aria-pressed',o===b);makePlayer(b.dataset.h)};
renderer.domElement.addEventListener('mousedown',e=>{if(e.button===0)keys.Mouse=true});addEventListener('mouseup',e=>{if(e.button===0)keys.Mouse=false});
$('shopClose').onclick=closeShop;
$('start').onclick=()=>{audioInit();if(phone){$('touch').hidden=false;const d=document.documentElement;(d.requestFullscreen?d.requestFullscreen({navigationUI:'hide'}):Promise.reject()).then(()=>screen.orientation.lock('landscape')).catch(()=>{})}$('title').hidden=true;state='play';const sv=loadSave();applySave(sv);if(P.who==='sam'){giveGun('pistol',true);P.armor=Math.max(P.armor,50)}dailyBonus();if(sv)setTimeout(()=>toast(`Welcome back! ${RANKS[rankOf(xp)][1]}, level ${Math.min(level+1,LEVELS.length)}`),3000);tuneLabel();setTimeout(()=>state==='play'&&toast('Press Tab for your phone: races, taxi, garage, businesses, daily challenges'),9000);say(P.m,`Hi, I'm ${HEROES[P.who].name.split(' ')[0]}!`,true);toast('Find a car and press E')};
$('resume').onclick=()=>setPause(false);
try{$('nick').value=localStorage.getItem('neon-bay-nick')||''}catch(_){}$('nick').addEventListener('change',()=>{try{localStorage.setItem('neon-bay-nick',$('nick').value.trim().slice(0,14))}catch(_){}});
{const sv=loadSave();if(sv&&HEROES[sv.who]&&sv.who!=='maya'){for(const o of document.querySelectorAll('.who button'))o.setAttribute('aria-pressed',o.dataset.h===sv.who);makePlayer(sv.who)}   // carry on as the person you played last time
 if(sv){$('start').textContent=`Continue · $${(sv.cash||0).toLocaleString()} · ${RANKS[rankOf(sv.xp||0)][1]}`;$('newgame').hidden=false}
 $('newgame').onclick=()=>{if(confirm('Delete your saved progress and start over?')){try{localStorage.removeItem(SAVE)}catch(_){}$('start').textContent='Start';$('newgame').hidden=true}}}
if(phone){
 addEventListener('contextmenu',e=>e.preventDefault());                        // no long-press menu or text selection
 for(const b of $('touch').querySelectorAll('button')){const k=b.dataset.k;
  // the button keeps the finger until it lifts (pointer capture), even if the thumb slides a little
  b.addEventListener('pointerdown',e=>{e.preventDefault();try{b.setPointerCapture(e.pointerId)}catch(_){}b.classList.add('on');if(k==='KeyE')act();else if(k==='Chat')chat();else if(k==='KeyQ')radioNext();else if(k==='KeyR')reload();else keys[k]=true});
  for(const ev of['pointerup','pointercancel','lostpointercapture'])b.addEventListener(ev,()=>{keys[k]=false;b.classList.remove('on')})}}
camera.position.set(START.x-30,40,START.z-40);
requestAnimationFrame(frame);
}
