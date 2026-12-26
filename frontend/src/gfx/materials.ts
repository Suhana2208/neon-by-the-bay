// Extra realism for the standard materials: small bits of shader code slipped into three.js's own programs.

import * as THREE from 'three';

/** Values every special material shares; the game changes them, all materials follow. */
export const U = {
  /** 0 = dry, 1 = soaked */
  wet: { value: 0 },
  /** 0 = day, 1 = night */
  night: { value: 0 },
  /** brightness of daylight reaching into rooms */
  day: { value: 1 },
  time: { value: 0 },
};

/** Phones: leave out the finest details of the asphalt (nobody sees them on a small screen, and they cost a lot). */
export const LITE = { on: false };

const NOISE = `
float nbH(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float nbN(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(nbH(i),nbH(i+vec2(1.,0.)),f.x),mix(nbH(i+vec2(0.,1.)),nbH(i+vec2(1.,1.)),f.x),f.y);}
`;
/** Street lamps stand at the same places round every block, so their pools of light can be worked out from the position alone. */
const LAMPS = `
vec3 nbLamp(vec3 w){if(uNight<.02||w.x<-8.||w.x>440.||w.z<-8.||w.z>440.)return vec3(0.);vec2 q=abs(mod(w.xz,54.)-27.);float s=0.;
 for(int i=0;i<2;i++){float o=float(i)*12.;vec2 a=q-vec2(o,20.65),b=q-vec2(20.65,o);s+=exp(-dot(a,a)*.05)+exp(-dot(b,b)*.05);}
 return vec3(1.,.74,.44)*s*uNight*.85*clamp(1.25-w.y*.2,0.,1.);}
`;
/** Gives a material the world position (vWp) and world direction (vWn) of every pixel. */
function world(sh: any, extra = ''): void {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp,vWn;')
    .replace('#include <fog_vertex>', `#include <fog_vertex>
#ifdef USE_INSTANCING
vWp=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;vWn=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*objectNormal);
#else
vWp=(modelMatrix*vec4(transformed,1.)).xyz;vWn=normalize(mat3(modelMatrix)*objectNormal);
#endif`);
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWp,vWn;uniform float uWet,uNight,uDay,uTime;${NOISE}${LAMPS}${extra}`);
  Object.assign(sh.uniforms, { uWet: U.wet, uNight: U.night, uDay: U.day, uTime: U.time });
}

/** Where a pixel is on the streets: ac = metres from the middle of the road (signed), al = metres along it,
 *  sd = which road it is. In a crossroads (or off the road) ac is 99. Roads are 14 m wide, every 54 m. */
const STREET = `vec2 q=mod(vWp.xz+27.,54.)-27.;float onX=step(abs(q.x),7.),onZ=step(abs(q.y),7.),rX=onX*(1.-onZ),rZ=onZ*(1.-onX);
  float ac=rX>.5?q.x:rZ>.5?q.y:99.,al=rX>.5?vWp.z:vWp.x,across=abs(ac),sd=rX>.5?floor((vWp.x+27.)/54.):floor((vWp.z+27.)/54.);
  float tr=exp(-pow(abs(across-2.6)*2.6,2.))+exp(-pow(abs(across-4.3)*2.6,2.));`;
/**
 * Asphalt that has been driven on, worked out for every spot so nothing repeats: darker, smoother tyre tracks in every lane
 * with an oily strip between them, shiny black "tar snakes" where cracks were filled, a few patched squares and areas of
 * fine cracks, dust by the kerb, small stones up close, and a concrete gutter along the kerb with joints and drain gratings.
 */
const ROAD = `
 {${STREET}
  vec3 base=diffuseColor.rgb,col=base;float gr=nbH(floor(vWp.xz*38.));col*=.94+gr*.12;nbR=.7;
  float fd=1.-smoothstep(10.,45.,distance(vWp,cameraPosition));
  if(fd>0.)col*=1.+step(.9,nbH(floor(vWp.xz*85.)))*fd*.4;                                     // small pale stones, only up close
  if(across<7.05){                                                                              // (the rest only on the roads, not in the crossroads)
   tr*=.75+.5*nbN(vWp.xz*.08);
   float oil=exp(-pow((across-3.45)*2.4,2.))*smoothstep(.35,.8,nbN(vec2(al*.35,across*2.)+sd*7.));
   float ck=(1.-smoothstep(0.,.03,abs(nbN(vWp.xz*.35)-.5)))*smoothstep(.6,.78,nbN(vWp.xz*.05+7.));
   vec2 pc=floor(vWp.xz/3.3),pf=abs(fract(vWp.xz/3.3)-.5);float pt=step(.93,nbH(pc))*step(.35,nbN(vWp.xz*.03))*step(across,6.3);
   float pe=pt*smoothstep(.465,.485,max(pf.x,pf.y));
   col*=(1.-tr*.14)*(1.-oil*.16)*(1.-ck*.4)*(1.-pt*.13)*(1.-pe*.45)*(1.+smoothstep(5.4,6.5,across)*.1*nbN(vWp.xz*.7));
   float cl=floor(al/6.),h=nbH(vec2(cl,sd+3.)),ts=0.;
   if(h>.5){float a0=(cl+.2+.6*nbH(vec2(cl+.5,sd)))*6.,lo=-7.+nbH(vec2(sd,cl))*7.,hi=lo+5.+nbH(vec2(cl,sd*1.7))*9.;
    float wob=(nbN(vec2(ac*.8,cl*3.1))-.5)*1.1+(nbN(vec2(ac*5.,cl))-.5)*.12;
    ts=(1.-smoothstep(.03,.06,abs(al-a0-wob)))*smoothstep(lo,lo+.3,ac)*(1.-smoothstep(hi-.3,hi,ac));}
   if(across<.6)ts=max(ts,(1.-smoothstep(.025,.05,abs(across-.32-(nbN(vec2(al*.6,sd))-.5)*.2)))*smoothstep(.45,.6,nbN(vec2(al*.04,sd*3.))));
   col=mix(col,base*.28,ts*.9);nbR=.7-tr*.2-oil*.14+ck*.1-ts*.38;
   if(across>6.6){float s=abs(mod(al+27.,54.)-27.);
    float jt=1.-smoothstep(.006,.014,abs(fract(al*.5+.5)-.5)*2.),wl=exp(-pow((across-6.86)*14.,2.))*smoothstep(.3,.7,nbN(vec2(al*.3,sd)));
    col=base*vec3(2.5,2.45,2.3)*(.88+.24*nbN(vWp.xz*2.5))*(1.-jt*.55)*(1.-wl*.3)*(.94+gr*.12);nbR=.82;
    if(across>6.66&&across<6.96&&((s>12.&&s<12.9)||(s>26.5&&s<27.4))){col=base*mix(.12,1.1,step(.45,fract(al*14.)));nbR=.42;}}}
  diffuseColor.rgb=col;}`;
const ROAD_LITE = `
 {${STREET}
  float gr=nbH(floor(vWp.xz*38.));diffuseColor.rgb*=.94+gr*.12;nbR=.7;
  if(across<7.05){diffuseColor.rgb*=(1.-tr*.12);nbR=.7-tr*.18;
   if(across>6.6){diffuseColor.rgb*=vec3(2.4,2.35,2.2);nbR=.82;}}}`;
/** Painted lines wear off: patchy, and most where tyres run over them (the asphalt shows through). */
const PAINT = `
 {${STREET}
  float w=nbN(vWp.xz*9.)*.45+nbN(vWp.xz*31.)*.3+nbN(vWp.xz*2.2)*.25;
  diffuseColor.a*=1.-smoothstep(.64,.78,w+tr*.2)*.8;nbR=.6;}`;
/** Roads and pavements: big soft stains so the texture never looks like repeating tiles; rain darkens them and fills puddles.
 *  road: the asphalt itself; paint: lines painted on it (the material must be transparent, so worn spots show the road). */
export function groundLook<T extends THREE.MeshStandardMaterial>(m: T, stain = 0.35, road = false, paint = false): T {
  m.onBeforeCompile = (sh) => {
    world(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
 float nbA=nbN(vWp.xz*.045)*.6+nbN(vWp.xz*.19)*.4,nbB=nbN(vWp.xz*1.3);diffuseColor.rgb*=1.+(nbA-.5)*${stain.toFixed(2)}+(nbB-.5)*${(stain * 0.35).toFixed(2)};
 float nbR=.7;${road ? (LITE.on ? ROAD_LITE : ROAD) : ''}${paint ? PAINT : ''}
 float nbP=smoothstep(.42,.62,nbN(vWp.xz*.16)*.7+nbN(vWp.xz*.5)*.3)*uWet;diffuseColor.rgb*=1.-uWet*.42-nbP*.2;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor=mix(roughnessFactor*nbR/.7,mix(.42,.06,nbP),uWet);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal=normalize(mix(normal,geometryNormal,nbP*.92));')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance+=diffuseColor.rgb*nbLamp(vWp);');
  };
  m.customProgramCacheKey = () => 'ground' + stain + road + paint;
  return m;
}

/**
 * Beach sand: wind ripples, drier and damper patches, footprint-like dimples, bits of shell and pebbles.
 * All worked out from the position, so the sand never repeats like a tiled picture.
 */
export function sandLook<T extends THREE.MeshStandardMaterial>(m: T): T {
  m.onBeforeCompile = (sh) => {
    world(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
 {vec2 p=vWp.xz;float big=nbN(p*.018)*.6+nbN(p*.07)*.4;                                   // large drier / darker patches
  float ph=p.y*2.3+p.x*.35+nbN(p*.22)*5.+nbN(p*.9)*.8,rip=sin(ph);                      // wind ripples running along the beach
  float fade=1.-smoothstep(25.,90.,distance(vWp,cameraPosition));
  float dim=smoothstep(.62,.8,nbN(p*1.7+3.))*.5;                                           // dimples where people walked
  vec2 q1=p*22.,q2=p*13.+7.;float bit=step(.975,nbH(floor(q1)))*step(length(fract(q1)-.5),.22),peb=step(.985,nbH(floor(q2)))*step(length(fract(q2)-.5),.2);   // tiny round shell bits and dark pebbles
  vec3 c=diffuseColor.rgb*mix(vec3(1.06,1.03,.98),vec3(.9,.84,.76),big);
  c*=1.+rip*.07*fade-dim*.08*fade;c=mix(c,vec3(.96,.93,.88),bit*fade*.8);c=mix(c,vec3(.42,.36,.3),peb*fade);
  diffuseColor.rgb=c;}`);
  };
  m.customProgramCacheKey = () => 'sand';
  return m;
}

/**
 * Building walls with real rooms behind the glass ("interior mapping"). For every window pixel we work out where your
 * line of sight would hit the back wall, side walls, floor or ceiling of a room 4 x 4 x 5 metres, and paint that.
 * No extra shapes are needed, yet the rooms move correctly as you walk past. At night some of them have the lights on.
 */
export function roomWindows<T extends THREE.MeshStandardMaterial>(m: T): T {
  m.emissiveMap = null;
  m.onBeforeCompile = (sh) => {
    world(sh, `
vec3 nbRoom(vec2 uv,vec3 n,vec3 V){
 vec2 c=uv*4.,id=floor(c);vec3 p=vec3(fract(c)*4.,0.),T=cross(vec3(0.,1.,0.),n);id+=floor(dot(vWp,n)*.31)*vec2(17.,5.)+floor(n.xz*2.)*31.;
 vec3 d=vec3(dot(V,T),V.y,max(.0001,-dot(V,n)));float r1=nbH(id+.37),r2=nbH(id*1.7+9.1),r3=nbH(id*2.3+4.7);float D=3.6+r2*2.5;
 vec3 t3=vec3(((d.x>0.?4.:0.)-p.x)/d.x,((d.y>0.?3.4:.0)-p.y)/d.y,D/d.z);if(p.y>3.4)t3.y=.0;float t=min(min(t3.x,t3.y),t3.z);vec3 h=p+d*max(t,0.);
 vec3 wall=mix(vec3(.72,.66,.58),mix(vec3(.45,.55,.6),vec3(.7,.5,.42),r3),r1*.8),k;
 if(t==t3.z){k=wall;float pic=step(abs(h.x-1.+-r3*1.5),.42)*step(abs(h.y-2.1),.3);k=mix(k,vec3(r1,r2,r3)*.7,pic);
  float sofa=step(h.y,.85+.35*step(.5,r2))*step(abs(h.x-2.-r1),1.05);k=mix(k,mix(vec3(.22,.17,.14),vec3(.2,.27,.34),r3),sofa);}
 else if(t==t3.x)k=wall*.78;else if(d.y>0.)k=vec3(.82)+step(abs(h.x-2.),.35)*step(abs(h.z-1.8),.35)*uNight*3.;else k=mix(vec3(.3,.2,.13),vec3(.42,.4,.38),step(.6,r1));
 float lit=step(.52,r2)*uNight,dayL=uDay*(.30*exp(-h.z*.42)+.035);
 vec3 warm=mix(vec3(1.,.72,.42),vec3(.95,.93,.85),step(.7,r3));
 return k*(dayL+lit*warm*(.55+.35*r1)*(1.-h.z*.06));}
`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <emissivemap_fragment>', `
 float nbG=1.-smoothstep(.07,.13,texture2D(roughnessMap,vUv).g);nbG*=step(abs(vWn.y),.5);
 float nbD=texture2D(roughnessMap,vUv).g;float nbBl=(1.-nbG)*(1.-step(.3,nbD))*step(abs(vWn.y),.5);          // drawn blinds glow softly
 float nbSt=nbN(vec2(vWp.x+vWp.z,vWp.y)*vec2(.9,.12))*.5+nbN(vec2(vWp.x+vWp.z,vWp.y)*.23)*.5;
 diffuseColor.rgb*=mix(.8+.32*nbSt,.05,nbG);diffuseColor.rgb*=mix(1.,.82,1.-smoothstep(0.,3.,vWp.y));                   // rain streaks and dirt on the wall
 totalEmissiveRadiance=nbG>.02?nbRoom(vUv,normalize(vWn),normalize(vWp-cameraPosition))*nbG:vec3(0.);
 totalEmissiveRadiance+=nbBl*vec3(1.,.66,.34)*.35*uNight*step(.66,nbH(floor(vUv*4.)+floor(vWp.xz*.02)*7.+3.3));
 totalEmissiveRadiance+=diffuseColor.rgb*nbLamp(vWp)*.8;`);
  };
  m.customProgramCacheKey = () => 'rooms';
  return m;
}

/** Shop windows: the shelves sit 1.6 m behind the glass and slide past as you walk. */
export function shopWindows<T extends THREE.MeshStandardMaterial>(m: T): T {
  m.emissiveMap = null;
  m.onBeforeCompile = (sh) => {
    world(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <emissivemap_fragment>', `
 float nbG=(1.-smoothstep(.04,.1,texture2D(roughnessMap,vUv).g))*step(abs(vWn.y),.5);
 if(nbG>.02){vec3 n=normalize(vWn),V=normalize(vWp-cameraPosition),T=cross(vec3(0.,1.,0.),n);float dz=max(.12,-dot(V,n));
  vec2 q=vUv+vec2(dot(V,T)/dz*1.6/8.,V.y/dz*1.6/3.8)*.8;vec2 f=vec2(fract(q.x*2.),q.y);
  float in1=step(.13,f.x)*step(f.x,.93)*step(.14,f.y)*step(f.y,.84);vec3 g=mapTexelToLinear(texture2D(map,vec2(q.x,clamp(q.y,.14,.84)))).rgb;
  vec3 room=mix(mix(vec3(.5,.42,.33),vec3(.16,.12,.1),1.-smoothstep(0.,.2,f.y)),g,in1);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.03),nbG);
  totalEmissiveRadiance=room*nbG*(uDay*.24+uNight*vec3(1.25,1.02,.74));}
 else totalEmissiveRadiance=diffuseColor.rgb*nbLamp(vWp);`);
  };
  m.customProgramCacheKey = () => 'shops';
  return m;
}

/** Clothes and skin: soft folds, a woven surface, and light catching the edges. Each part says what it is made of
 * (0 skin, 1 cotton, 2 trousers, 3 shoes, 4 hair), so skin glows a little warm, cotton has a soft sheen and creases,
 * trousers a diagonal twill weave, shoes a smooth shine and hair fine strands. */
export function clothLook<T extends THREE.MeshStandardMaterial>(m: T): T {
  m.onBeforeCompile = (sh) => {
    world(sh, `varying vec3 vOp;
float nbF(vec3 p){return nbN(vec2(p.x*16.+p.z*9.+p.y*4.,p.y*11.-p.x*5.))*.65+nbN(vec2(p.x*34.-p.z*21.,p.y*25.+p.z*8.))*.35;}`);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOp;attribute float fab;varying float vFab;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOp=position;vFab=fab;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFab;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
 {float nbK=step(vOp.y,1.56)*(1.0-smoothstep(5.0,14.0,length(vViewPosition)));float nbS=step(vFab,.5),nbD=step(1.5,vFab)*step(vFab,2.5),nbC=step(.5,vFab)*step(vFab,1.5),nbH4=step(3.5,vFab);
  float nbFold=nbN(vec2(vOp.y*26.+nbN(vOp.xz*9.)*3.,vOp.x*7.+vOp.z*7.));
  float nbV=nbC*(nbF(vOp)*.35+nbFold*.75)+nbD*(nbFold*.7+nbF(vOp)*.25)+nbH4*nbN(vec2(vOp.x*90.+vOp.z*70.,vOp.y*12.))*.6;   // only soft, large shapes bend the light
  vec3 nbX=dFdx(-vViewPosition),nbY=dFdy(-vViewPosition);
  vec3 nbR1=cross(nbY,normal),nbR2=cross(normal,nbX);float nbDt=dot(nbX,nbR1);vec3 nbGr=sign(nbDt)*(dFdx(nbV)*nbR1+dFdy(nbV)*nbR2);
  normal=normalize(abs(nbDt)*normal-nbGr*0.012*nbK);
  float nbT=sin((vOp.x+vOp.y*1.3+vOp.z)*260.);nbT*=clamp(1.-fwidth((vOp.x+vOp.y*1.3+vOp.z)*260.)*.6,0.,1.);   // twill lines, faded out before they flicker
  diffuseColor.rgb*=1.+nbK*(nbC*(nbF(vOp)-.5)*.16+nbD*(nbT*.05+(nbN(vOp.xy*40.)-.5)*.12)-nbFold*(nbC+nbD)*.1+nbH4*(nbV-.3)*.25);}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
 roughnessFactor=vFab<.5?.52:vFab<1.5?.94:vFab<2.5?.88:vFab<3.5?.36:.5;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
 {float nbE=pow(1.-abs(dot(normal,normalize(vViewPosition))),3.);
  totalEmissiveRadiance+=diffuseColor.rgb*nbLamp(vWp);
  totalEmissiveRadiance+=diffuseColor.rgb*nbE*(vFab>.5&&vFab<2.5?.32:0.)*(uDay*.9+.1);                 // cloth: soft sheen at the edges
  if(vFab<.5)totalEmissiveRadiance+=diffuseColor.rgb*vec3(.07,.025,.015)*(uDay*.7+.15)*(1.-nbE*.5);}`);   // skin: light glows warm through it
  };
  m.customProgramCacheKey = () => 'cloth2';
  return m;
}

/** Anything else that should catch the light of the street lamps (cars). */
export function lampLit<T extends THREE.MeshStandardMaterial>(m: T): T {
  m.onBeforeCompile = (sh) => {
    world(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance+=(diffuseColor.rgb+.03)*nbLamp(vWp);');
  };
  m.customProgramCacheKey = () => 'lamplit';
  return m;
}
