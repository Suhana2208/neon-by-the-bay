// The camera look. The town is first drawn into an off-screen picture with real light values (HDR), together
// with how far away every pixel is (depth). Then small shader programs work on that picture, like in a film studio:
//   1. ambient occlusion: soft dark contact shadows in corners, under cars, where walls meet the ground
//   2. wet road reflections: when it rains, the road mirrors the buildings, lights and cars above it
//   3. bloom: bright lights glow
//   4. sun rays: light streaming past buildings and palm trees
//   5. grading: film-like tone curve, motion blur at speed, haze, vignette, a little grain
// Quality levels: 0 = off (fast), 1 = bloom and grading, 2 = everything.

import * as THREE from 'three';

const VS = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const DEPTH = `uniform sampler2D tDepth;uniform mat4 invProj,camWorld;
vec3 viewPos(vec2 uv){float d=texture2D(tDepth,uv).x;vec4 p=invProj*vec4(uv*2.-1.,d*2.-1.,1.);return p.xyz/p.w;}
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}`;

export interface PostState {
  /** 0 = off, 1 = medium, 2 = high */
  quality: number;
  /** edge smoothing samples */
  samples: number;
  /** how wet the roads are, 0..1 */
  wet: number;
  /** how fast it feels (0..1): blurs the edges of the picture */
  speed: number;
  night: number;
  exposure: number;
  sunDir: THREE.Vector3;
  sunCol: THREE.Color;
  /** indoors: no sun rays or reflections */
  indoors: boolean;
  time: number;
}

export function makePost(renderer: THREE.WebGLRenderer, canUse: boolean) {
  const S: PostState = {
    quality: canUse ? 2 : 0, samples: 4, wet: 0, speed: 0, night: 0, exposure: 1,
    sunDir: new THREE.Vector3(0, 1, 0), sunCol: new THREE.Color(1, 1, 1), indoors: false, time: 0,
  };
  if (!canUse) return { state: S, render: (scene: THREE.Scene, cam: THREE.Camera) => { renderer.toneMappingExposure = S.exposure; renderer.render(scene, cam); } };

  const hdr = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as any;
  const main = new (THREE as any).WebGLMultisampleRenderTarget(4, 4, hdr) as THREE.WebGLRenderTarget;
  (main as any).samples = 4;
  main.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
  const rt = (o: any = hdr) => new THREE.WebGLRenderTarget(4, 4, { ...o, depthBuffer: false });
  const aoA = rt({ minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }), aoB = rt({ minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const ssr = rt(), bA = rt(), bB = rt(), wA = rt(), wB = rt(), rays = rt();

  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), sc = new THREE.Scene(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  sc.add(quad);
  const mat = (uniforms: any, fragmentShader: string) => new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false });
  const dU = { tDepth: { value: main.depthTexture }, invProj: { value: new THREE.Matrix4() }, camWorld: { value: new THREE.Matrix4() }, proj: { value: new THREE.Matrix4() }, res: { value: new THREE.Vector2() } };

  const aoM = mat({ ...dU }, `${DEPTH}
uniform mat4 proj;uniform vec2 res;varying vec2 vUv;
void main(){
 float d0=texture2D(tDepth,vUv).x;if(d0>.99999){gl_FragColor=vec4(1.);return;}
 vec3 p=viewPos(vUv);vec2 px=1./res;
 vec3 r=viewPos(vUv+vec2(px.x,0.)),l=viewPos(vUv-vec2(px.x,0.)),u=viewPos(vUv+vec2(0.,px.y)),b=viewPos(vUv-vec2(0.,px.y));
 vec3 dx=abs(r.z-p.z)<abs(l.z-p.z)?r-p:p-l,dy=abs(u.z-p.z)<abs(b.z-p.z)?u-p:p-b;
 vec3 n=normalize(cross(dx,dy));
 float R=.9,scr=clamp(R*proj[1][1]/-p.z*.5,.004,.16),a0=ign(gl_FragCoord.xy)*6.2832,occ=0.;
 for(int i=0;i<12;i++){float f=(float(i)+.5)/12.,a=a0+float(i)*2.39996;vec2 o=vec2(cos(a),sin(a)*res.x/res.y)*scr*sqrt(f);
  vec3 v=viewPos(vUv+o)-p;float vv=dot(v,v),vn=dot(v,n)-.02-.0015*-p.z;occ+=max(0.,vn)/(vv+.03)*max(0.,1.-vv/(R*R))*sqrt(vv+.01);}
 float ao=clamp(1.-occ*.42,0.,1.);ao=mix(ao,1.,smoothstep(70.,130.,-p.z));
 gl_FragColor=vec4(ao,0.,0.,1.);}`);
  const aoBlur = mat({ t: { value: null }, dir: { value: new THREE.Vector2() }, ...dU }, `${DEPTH}
uniform sampler2D t;uniform vec2 dir;varying vec2 vUv;
void main(){float z=viewPos(vUv).z,s=0.,w=0.;for(int i=-3;i<=3;i++){vec2 q=vUv+dir*float(i);float k=exp(-abs(viewPos(q).z-z)*4./(1.+.05*-z))*(1.-abs(float(i))*.18);s+=texture2D(t,q).r*k;w+=k;}
 gl_FragColor=vec4(s/w,0.,0.,1.);}`);

  // reflections: from every wet, flat, low pixel a ray bounces up into the picture; where it meets something, that colour is mirrored
  const ssrM = mat({ t: { value: main.texture }, wet: { value: 0 }, time: { value: 0 }, ...dU }, `${DEPTH}
uniform sampler2D t;uniform mat4 proj;uniform float wet,time;varying vec2 vUv;
float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1.,0.)),f.x),mix(h2(i+vec2(0.,1.)),h2(i+vec2(1.,1.)),f.x),f.y);}
void main(){gl_FragColor=vec4(0.);float d0=texture2D(tDepth,vUv).x;if(d0>.99999)return;
 vec3 p=viewPos(vUv),w=(camWorld*vec4(p,1.)).xyz;if(w.y>.42||w.y<-.02)return;
 vec3 g=normalize(cross(dFdx(w),dFdy(w)));if(abs(g.y)<.9)return;
 float pud=smoothstep(.42,.62,vn(w.xz*.16)*.7+vn(w.xz*.5)*.3);
 vec2 rp=(vec2(vn(w.xz*7.+time*3.),vn(w.zx*7.-time*3.))-.5)*mix(.16,.025,pud);
 vec3 nW=normalize(vec3(rp.x,1.,rp.y)),n=normalize((vec4(nW,0.)*camWorld).xyz),v=normalize(p),r=reflect(v,n);
 float stepL=.25+.02*-p.z,j=ign(gl_FragCoord.xy);vec3 q=p+r*stepL*(j+.2);vec2 hit=vec2(-1.);float len=0.;
 for(int i=0;i<30;i++){vec4 c=proj*vec4(q,1.);vec2 uv=c.xy/c.w*.5+.5;if(uv.x<0.||uv.x>1.||uv.y<0.||uv.y>1.||c.w<0.)break;
  float sz=viewPos(uv).z,dz=sz-q.z;if(dz>0.&&dz<stepL*2.2+.25){hit=uv;break;}q+=r*stepL;len+=stepL;stepL*=1.13;}
 float fr=.04+.96*pow(1.-max(0.,dot(-v,n)),4.);
 if(hit.x<0.)return;vec2 e=smoothstep(vec2(0.),vec2(.12),hit)*(1.-smoothstep(vec2(.88),vec2(1.),hit));
 float a=wet*mix(.35,1.,pud)*clamp(fr*2.2,0.,.85)*e.x*e.y;
 gl_FragColor=vec4(min(texture2D(t,hit).rgb,vec3(6.)),a);}`);
  (ssrM as any).extensions = { derivatives: true };

  const bright = mat({ t: { value: null } }, 'uniform sampler2D t;varying vec2 vUv;void main(){vec3 c=min(texture2D(t,vUv).rgb,vec3(12.));float l=dot(c,vec3(.2126,.7152,.0722));gl_FragColor=vec4(c*smoothstep(1.1,2.6,l),1.);}');
  const copy = mat({ t: { value: null } }, 'uniform sampler2D t;varying vec2 vUv;void main(){gl_FragColor=texture2D(t,vUv);}');
  const blur = mat({ t: { value: null }, d: { value: new THREE.Vector2() } }, 'uniform sampler2D t;uniform vec2 d;varying vec2 vUv;void main(){vec4 c=texture2D(t,vUv)*.227;c+=(texture2D(t,vUv+d*1.385)+texture2D(t,vUv-d*1.385))*.316;c+=(texture2D(t,vUv+d*3.231)+texture2D(t,vUv-d*3.231))*.07;gl_FragColor=c;}');
  const raysM = mat({ t: { value: main.texture }, sun: { value: new THREE.Vector2() }, ...dU }, `${DEPTH}
uniform sampler2D t;uniform vec2 sun;varying vec2 vUv;
void main(){vec2 st=(sun-vUv)/28.*.9,uv=vUv+st*ign(gl_FragCoord.xy);float s=0.,w=1.;for(int i=0;i<28;i++){if(texture2D(tDepth,uv).x>.99999){vec2 q=uv-sun;s+=w*smoothstep(.5,0.,length(q));}uv+=st;w*=.955;}
 gl_FragColor=vec4(vec3(s/16.),1.);}`);

  const final = mat({
    t: { value: main.texture }, tAO: { value: aoA.texture }, tS: { value: ssr.texture }, tB: { value: bA.texture }, tW: { value: wA.texture }, tR: { value: rays.texture },
    aoK: { value: 0 }, ssrK: { value: 0 }, rayK: { value: 0 }, sunC: { value: new THREE.Color() }, bloom: { value: 0.3 }, speed: { value: 0 }, px: { value: new THREE.Vector2() }, expo: { value: 1 }, time: { value: 0 }, night: { value: 0 }, asp: { value: 1 },
  }, `uniform sampler2D t,tAO,tS,tB,tW,tR;uniform float aoK,ssrK,rayK,bloom,speed,expo,time,night,asp;uniform vec3 sunC;varying vec2 vUv;
vec3 fit(vec3 v){return(v*(v+.0245786)-.000090537)/(v*(.983729*v+.4329510)+.238081);}
vec3 aces(vec3 c){c=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*c;return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*fit(c),0.,1.);}
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
uniform vec2 px;
void main(){vec2 q=vUv-.5;vec3 c=texture2D(t,vUv).rgb;
 {vec3 n=texture2D(t,vUv+vec2(px.x,0.)).rgb+texture2D(t,vUv-vec2(px.x,0.)).rgb+texture2D(t,vUv+vec2(0.,px.y)).rgb+texture2D(t,vUv-vec2(0.,px.y)).rgb;c=max(c+(c-n*.25)*.32,c*.6);}   // a little sharpening: crisp edges like a real lens
 if(speed>.02){vec2 st=-q*speed*.024*smoothstep(.12,.62,length(q*vec2(1.,.85)));vec2 u=vUv+st*(ign(gl_FragCoord.xy)-.5);float n=1.;for(int i=1;i<6;i++){c+=texture2D(t,u+st*float(i)).rgb;n+=1.;}c/=n;}   // the edges streak past at speed
 if(aoK>0.){float ao=texture2D(tAO,vUv).r;ao=mix(1.,ao,aoK);c*=mix(vec3(ao),vec3(1.),clamp(dot(c,vec3(.25))-.35,0.,.6));}
 if(ssrK>0.){vec4 s=texture2D(tS,vUv);c=mix(c,s.rgb,clamp(s.a,0.,1.));}
 c+=texture2D(tB,vUv).rgb*bloom+texture2D(tW,vUv).rgb*bloom*.8;
 if(rayK>0.)c+=sunC*texture2D(tR,vUv).r*rayK;
 c=aces(c*expo/.6);
 float l=dot(c,vec3(.2126,.7152,.0722));
 c+=(vec3(1.02,1.,.965)-1.)*l*(1.-night)+vec3(-.012,-.002,.018)*(1.-l)*l*4.*.6;     // warm highlights, slightly cool shadows
 c=mix(vec3(l),c,1.1);c=mix(c,c*c*(3.-2.*c),.24);
 c*=1.-dot(q,q)*.55;
 c=mix(12.92*c,1.055*pow(max(c,vec3(.0031308)),vec3(1./2.4))-.055,step(.0031308,c));
 vec2 gp=fract((gl_FragCoord.xy+fract(time)*61.)*vec2(.1031,.1130));gp+=dot(gp,gp.yx+33.33);   // random, not a pattern: a pattern shows as lines when the picture is stretched
 c+=(fract((gp.x+gp.y)*gp.x*17.)-.5)*(.012+.012*night);                       // a little film grain (also hides colour bands in the sky)
 gl_FragColor=vec4(c,1.);}`);

  const pass = (m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) => {
    quad.material = m;
    renderer.setRenderTarget(to);
    renderer.render(sc, cam);
  };
  const sunV = new THREE.Vector3();
  let W = 0, H = 0;
  function size(w: number, h: number) {
    if (W === w && H === h && (main as any).samples === S.samples) return;
    W = w; H = h;
    if ((main as any).samples !== S.samples) { (main as any).samples = S.samples; main.dispose(); }
    main.setSize(w, h);
    const half = [w >> 1, h >> 1] as const, q = [w >> 2, h >> 2] as const, e = [w >> 4, h >> 4] as const;
    aoA.setSize(...half); aoB.setSize(...half); ssr.setSize(...half);
    bA.setSize(...q); bB.setSize(...q); rays.setSize(...q);
    wA.setSize(...e); wB.setSize(...e);
    dU.res.value.set(...half); final.uniforms.px.value.set(1 / w, 1 / h);
  }
  function blurPair(a: THREE.WebGLRenderTarget, b: THREE.WebGLRenderTarget, times: number) {
    for (let k = 0; k < times; k++) {
      blur.uniforms.t.value = a.texture; blur.uniforms.d.value.set(1 / a.width, 0); pass(blur, b);
      blur.uniforms.t.value = b.texture; blur.uniforms.d.value.set(0, 1 / a.height); pass(blur, a);
    }
  }
  function render(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const el = renderer.domElement;
    if (!S.quality) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = S.exposure;
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      return;
    }
    renderer.toneMapping = THREE.NoToneMapping; // light values stay "real" until the very last step
    size(el.width, el.height);
    renderer.setRenderTarget(main);
    renderer.render(scene, camera);
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    dU.invProj.value.copy(camera.projectionMatrixInverse);
    dU.camWorld.value.copy(camera.matrixWorld);
    dU.proj.value.copy(camera.projectionMatrix);
    const F = final.uniforms, hi = S.quality > 1;
    F.aoK.value = hi ? 0.95 : 0;
    if (hi) {
      pass(aoM, aoA);
      aoBlur.uniforms.t.value = aoA.texture; aoBlur.uniforms.dir.value.set(1 / aoA.width, 0); pass(aoBlur, aoB);
      aoBlur.uniforms.t.value = aoB.texture; aoBlur.uniforms.dir.value.set(0, 1 / aoA.height); pass(aoBlur, aoA);
    }
    const wet = hi && !S.indoors ? S.wet : 0;
    F.ssrK.value = wet > 0.03 ? 1 : 0;
    if (wet > 0.03) { ssrM.uniforms.wet.value = wet; ssrM.uniforms.time.value = S.time; pass(ssrM, ssr); }
    bright.uniforms.t.value = main.texture; pass(bright, bA);
    blurPair(bA, bB, 2);
    copy.uniforms.t.value = bA.texture; pass(copy, wA);
    blurPair(wA, wB, 2);
    // sun rays only when you are looking roughly towards the sun
    let ray = 0;
    if (hi && !S.indoors) {
      sunV.copy(S.sunDir).multiplyScalar(500).add(camera.position).project(camera);
      if (sunV.z < 1) {
        const x = sunV.x * 0.5 + 0.5, y = sunV.y * 0.5 + 0.5, off = Math.max(Math.abs(sunV.x), Math.abs(sunV.y));
        ray = Math.max(0, 1 - Math.max(0, off - 0.8) / 0.7) * 0.22 * (1 - S.night) * (1 - S.wet * 0.8);
        raysM.uniforms.sun.value.set(x, y);
      }
    }
    F.rayK.value = ray;
    if (ray > 0.005) pass(raysM, rays);
    F.sunC.value.copy(S.sunCol);
    F.bloom.value = 0.22 + S.night * 0.3;
    F.speed.value = S.speed;
    F.expo.value = S.exposure;
    F.time.value = S.time;
    F.night.value = S.night;
    pass(final, null);
    renderer.shadowMap.autoUpdate = auto;
  }
  return { state: S, render };
}
