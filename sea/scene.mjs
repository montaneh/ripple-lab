import * as THREE from './three.module.js';

// Sound made visible as an instrument in space. World coordinates in metres.
// Camera looks along -Z. The two silk surfaces, water, and dust are different
// distances from the listener, so they pass one another as the listener moves.
const common = `
uniform sampler2D salt;
uniform float time,beat,throb,flow,sway,aspect,px,playersHere,crest;
uniform vec3 sun,players[6];
uniform vec4 rings[6];
uniform float hues[6];
const float PI=3.14159265,TAU=6.2831853;
float sat(float x){return clamp(x,0.,1.);}
float dust(vec2 p){return texture2D(salt,p/256.).r;}
float spectral(vec2 p){
 return .48*dust(p)+.27*dust(p*2.08)+.16*dust(p*4.33)+.09*dust(p*9.01);
}
float halo(float d,float w){return w*w/(w*w+d*d);}
`;
const wallVert = `
varying vec3 pos;
void main(){pos=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}
`;
const skyFrag = `
varying vec3 pos;
void main(){
 vec3 ray=normalize(pos-cameraPosition);
 vec3 dir=normalize(sun-cameraPosition);
 vec2 uv=ray.xy;
 float elevation=uv.y;
 vec3 sky=mix(vec3(.028,.102,.173),vec3(.004,.019,.065),smoothstep(.03,.48,elevation));
 vec2 a=vec2(uv.x*2.9,elevation*4.6)-vec2(time*.012,.0);
 float n=spectral(a+vec2(61.,27.));
 float density=spectral(a*3.9+3.2*n+vec2(8.,7.));
 sky+=vec3(.027,.119,.16)*(density-.4)+vec3(.022,.08,.126)*(n-.4);
 float cloud=pow(sat((n*.55+.47*density-.27)*2.),2.6);
 sky+=mix(vec3(.07,.18,.22),vec3(.185,.1,.19),smoothstep(-.35,.4,uv.x))*cloud;
 float nebula=elevation-.11-.109*sin(uv.x*4.4+1.85+n*2.4)-.26*abs(uv.x);
 sky+=vec3(.033,.118,.136)*halo(nebula,.072)*(.42+1.3*cloud);
 // Remote, layered ridges below the band of mist.
 for(int i=0;i<3;i++){
  float j=float(i);
  float ridge= .012+abs(uv.x)*(.095+.05*j)*(.9+.56*sin(uv.x*12.+j*6.76+1.))+.032*spectral(vec2(uv.x*55.,3.1+j*12.77));
  sky=mix(sky,mix(vec3(.07,.19,.25),vec3(.02,.085,.16),j/2.),(1.-smoothstep(-.001,.002,elevation-ridge))*.68);
 }
 float d=length(ray-dir);
 float haze=exp(-15.*abs(elevation-.01));
 sky+=vec3(.052,.165,.20)*haze;
 sky+=vec3(.25,.092,.023)*halo(d,.157)+vec3(.56,.222,.06)*halo(elevation,.024)*halo(uv.x,.20);
 sky+=vec3(.122,.061,.05)*halo(d,.344)*spectral(a*2.);
 vec2 gp=gl_FragCoord.xy;
 sky+=(fract(52.982*fract(gp.x*.06711+gp.y*.005837))-.5)*.014;
 sky=mix(sky,vec3(.059,.21,.27)+vec3(.6,.32,.09)*halo(ray.x,.138),1.-smoothstep(-.013,.035,elevation));
 gl_FragColor=vec4(sky*(1.-.19*crest),1.);
}
`;
const waterVert = `
varying vec3 pos;
void main(){
 pos=position;
 pos.y=.019*sin(pos.z*3.8+time*2.+sin(pos.x*2.34))+.009*cos(pos.z*7.8-time*1.7+pos.x*2.2);
 pos.y+=(.015+.035*throb)*sin(pos.z*1.4+pos.x*.42+time*1.6);
 gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
}
`;
const waterFrag = `
varying vec3 pos;
void main(){
 vec3 ray=normalize(pos-cameraPosition);
 vec2 wp=pos.xz;
 float distanceToEye=length(pos-cameraPosition);
 vec2 p=wp*vec2(1.,3.6);
 float v=dust(p*.52+time*vec2(.09,-.52));
 float w=dust(p*1.42+time*vec2(-.09,.82)+vec2(v,2.*v));
 float z=dust(p*vec2(5.42,4.12)+vec2(w,v)*2.+time*vec2(.54,1.97));
 float slopes=(v-.5)*.052+(w-.5)*.083+(z-.5)*.036;
 vec3 normal=normalize(vec3((w-.5)*.048+(z-.5)*.043,1.,slopes));
 vec3 ref=reflect(ray,normal);
 vec3 goal=normalize(vec3(sun.x,-sun.y,sun.z)-cameraPosition);
 float horizontal=ray.x-goal.x;
 float depth=abs(ray.y-goal.y);
 float sunpath=abs(horizontal+.8*normal.x+slopes*.4);
 float smoothNoise=smoothstep(.23,.84,w*.7+z*.3);
 vec3 water=mix(vec3(.009,.047,.091),vec3(.024,.18,.23),.28+.54*smoothNoise+.12*v);
 water+=vec3(.047,.16,.19)*pow(sat(1.+ray.y*2.8),3.);
 vec3 tint=mix(vec3(.05,.74,.78),vec3(.93,.38,.292),smoothstep(-.4,.49,horizontal));
 float coast=halo(abs(horizontal)-.38,.159)*halo(ray.y+.23,.17);
 water+=tint*coast*(.046+.17*pow(smoothNoise,2.));
 water+=tint*(.16+.48*coast)*smoothstep(.7,.94,.44*w+.56*z)*pow(v,.56);
 // Directional, broken path of the resonant disc on the water.
 float gloss=pow(sat(.62*w+z*.48+.13),4.);
 float fan=halo(sunpath,.071+depth*.034)*halo(ray.y-goal.y,.155);
 float streak=pow(sat(dot(ref,normalize(sun-pos))),48.);
 water+=vec3(.79,.318,.085)*(fan*(.36+gloss*.97)+streak*.48);
 water+=vec3(.93,.69,.32)*pow(sat(fan),.58)*smoothstep(.41,.82,gloss)*(.66+.42*throb);
 water+=vec3(.93,.5,.16)*halo(sunpath,.023)*halo(depth,.21)*(.55+.73*smoothNoise);
 // Footfalls are independent expanding fronts in the XZ plane.
 for(int i=0;i<6;i++){
  vec4 h=rings[i];if(h.w<=0.)continue;
  float d=length(wp-h.xy)-h.z+slopes*.21;
  float intensity=halo(d,.026+h.z*.003)+.31*halo(d+.23,.036)+.09*halo(d,.26);
  water+=players[int(hues[i])]*intensity*h.w;
 }
 float fog=smoothstep(29.,140.,distanceToEye);
 water=mix(water,vec3(.059,.21,.27)+vec3(.6,.32,.09)*halo(ray.x,.138),fog);
 water*=.66+.34*smoothstep(-.49,-.08,ray.y);
 gl_FragColor=vec4(water*(1.-.27*crest),1.);
}
`;
const lensVert = `
varying vec2 q;
void main(){q=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
`;
const lensFrag = `
varying vec2 q;
void main(){
 float r=length(q),a=atan(q.y,q.x);
 float theta=a/TAU+.5;
 float R=1.+.012*throb+.028*sway;
 float d=r-R;
 float aa=max(.003,fwidth(r));
 float mist=spectral(q*4.5+vec2(time*.016,-time*.06));
 float fire=spectral(q*10.+vec2(mist*4.+time*.09,-time*.12));
 float text=mix(mist,fire,.54);
 vec3 gold=vec3(1.,.537,.17),honey=vec3(1.,.893,.575);
 vec3 col=gold*(.28*halo(d,.24)+.28*halo(d,.054)+.24*halo(d,.014));
 float shell=1.-smoothstep(-aa,aa,d);
 float band=cos(q.y*58.+2.3*text+.45*time);
 vec3 ember=mix(vec3(.99,.39,.093),vec3(1.,.84,.59),sat(q.y*.5+.67+text-.54));
 // Dark negative space inside a glowing crescent, cut with thin bands.
 float umbra=smoothstep(-.085,.047,length(q+vec2(.13,-.116))-.922);
 vec3 sunColor=ember*(.12+.88*umbra)*(.87+.18*fire);
 sunColor+=.42*gold*pow(abs(band),12.)*shell*(.7+.3*text)*(.34+.66*umbra);
 sunColor+=honey*pow(sat(dot(q,normalize(vec2(.42,-.91)))),1.3)*.49;
 col+=sunColor*shell+honey*halo(d,aa*.73);
 // Oscilloscope orbit, two independent phases and a lightly modulated spectrum.
 float fx=(.5+.5*cos(9.*a+time*.43))*(.52+.48*cos(a*3.+time*.219));
 float freq=(.027+.079*fx+.062*throb+.08*sway);
 float ring=1.215+sin(a*8.+time*.65)*freq*.49+sin(a*3.-time*.77)*.064;
 col+=gold*(.73*halo(r-ring,aa*.55)+.082*halo(r-ring,.043));
 col+=honey*.42*halo(r-1.115,aa*.46);
 col+=gold*(.26*halo(r-1.46,aa*.52)+.16*halo(r-1.53,aa*.42));
 float bars=abs(fract(theta*168.)-.5);
 float f=1.46+(.048+.092*throb+.17*sway)*(.29+.71*fx)*(1.+sin(67.*a+time*1.57)*.8);
 float strip=(1.-smoothstep(.055,.25,bars))*smoothstep(1.45,1.464,r)*(1.-smoothstep(f,f+.015,r));
 col+=honey*strip*.62;
 // Each musician lights one point in the outer orbit.
 for(int i=0;i<6;i++){
  if(float(i)>=playersHere)break;
  float t=TAU*float(i)/playersHere+.18*time;
  float dist=length(q-1.46*vec2(cos(t),sin(t)));
  col+=players[i]*(halo(dist,.038)+.41*halo(dist,.101))*(1.+.5*throb);
  col+=honey*halo(dist,.015)*1.82;
 }
 col+=honey*.61*halo(length(q+1.113*vec2(cos(.257*time),sin(.257*time))),.022);
 col*=1.-smoothstep(1.91,2.09,r);
 gl_FragColor=vec4(col*(1.-.42*crest),1.);
}
`;

const silkVert = `
uniform float flank,reflected;
varying float altitude;
varying vec2 coord;
varying float folding;
void main(){
 coord=uv;
 float i=uv.x-.5;
 float d=uv.y*43.+1.1;
 float k=d*.368-time*.29+flank*.83;
 float h=sin(k*.71+flank*1.2)+.28*cos(k*1.6+flank*.8+time*.27);
 float f=i*2.86+sin(k*.76+flank)*1.56+flank+.12*time;
 float x=1.53+.535*d+.131*d*sin(k*.81+1.)-.0093*d*d;
 x+=i*1.86+1.61*cos(f)+sway*.54*sin(k);
 float y=2.81+1.57*h+(1.49+.77*cos(k*.93)+sway*.55)*sin(f)+.52*i;
 y+=.4*sin(k*1.3+time*.23+2.*i)+.29*throb*cos(k);
 folding=cos(f);
 float portrait=1.-smoothstep(.48,1.,aspect);
 x+=portrait*smoothstep(10.,32.,d)*.15*d;
 altitude=y;
 vec3 w=vec3(flank*x*clamp(.82*aspect,.392,1.17),y,-d);
 if(reflected>.5)w.y=-w.y;
 gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
}
`;
const silkFrag = `
uniform float flank,reflected;
varying float altitude;
varying vec2 coord;
varying float folding;
void main(){
 float u=coord.x,z=coord.y;
 float k=z*20.-time*.417+flank;
 float fibre=30.*u;
 float d=abs(fract(fibre)-.5);
 float aa=max(.02,fwidth(fibre)*.56);
 float line=(1.-smoothstep(.0,.065+aa,d))*.074/(aa+.054);
 float peak=halo(u-.058,.045)+.8*halo(u-.84,.092);
 float stream=.5+.5*sin(k+u*11.+time*.15);
 float f=smoothstep(.03,.14,z)*(1.-smoothstep(.55,.98,z));
 float shine=pow(max(0.,cos(k*1.55+5.32*u+1.7*time)),20.);
 vec3 l=mix(vec3(.10,.37,.94),vec3(.14,1.,.77),u);
 vec3 r=mix(vec3(.56,.27,.84),vec3(1.,.495,.227),u);
 vec3 c=mix(l,r,.5+.5*flank);
 c=mix(c,vec3(1.,.96,.77),sat(.45*peak+.16*shine));
 float edge=halo(u-.016,.005)+halo(u-.974,.006);
 float a=(.035+.098*stream+.12*peak+line*(.7+.84*peak)+edge*.58);
 a*=f*(.67+.63*shine+.12*throb+.11*abs(folding));
 if(reflected>.5){
  float ripple=dust(vec2(gl_FragCoord.x*.028,gl_FragCoord.y*.51+time));
  a=(a*.31+.061*f)*smoothstep(.02,.32,altitude)*exp(-.48*altitude)*ripple;
 }else{
  a*=smoothstep(-.01,.33,altitude);
  a+=.23*f*halo(altitude,.092);
 }
 gl_FragColor=vec4(a*c*(1.-.54*crest),1.);
}
`;
const moteVert = `
attribute vec3 tint;
attribute float radius;
uniform float drifting;
varying vec3 dye;
void main(){
 vec3 p=position;
 float a=1.;
 if(drifting>.5){
  float f=position.x*61.275+position.z*1.85;
  p.y+=.24*sin(f+time*.27)+.11*throb;
  p.x+=.22*cos(f+time*.17);
  p.z=-.8-mod(-p.z-.8-flow,63.);
  a=smoothstep(1.,5.,-p.z+cameraPosition.z)*(.65+.35*sin(2.*time+f))*smoothstep(.05,1.,p.y);
 }
 vec4 q=viewMatrix*vec4(p,1.);
 gl_Position=projectionMatrix*q;
 float size=radius*px/max(1.,-q.z);
 gl_PointSize=clamp(size,1.6,px*.112);
 dye=tint*a*min(size*.62,1.);
}
`;
const moteFrag = `
varying vec3 dye;
void main(){
 vec2 p=gl_PointCoord-.5;
 float r=dot(p,p);
 gl_FragColor=vec4(dye*(.95*exp(-r*81.)+.28*exp(-r*14.)),1.);
}
`;
const palette = [
  [0.31, 1, 0.88],
  [1, 0.56, 0.28],
  [0.74, 0.55, 1],
  [0.29, 0.68, 1],
  [1, 0.41, 0.71],
  [0.8, 1, 0.33],
];
const twopi = Math.PI * 2;
// The score holds screen coordinates. Cast rays through those coordinates,
// anchoring the first ring on the water and lifting the later rings towards
// the audience. The coloured rails and every section of the water column
// share the same centreline, including on a replay or after a resize.
const sluiceVert = `
attribute vec4 edge;
attribute vec3 tint;
varying float distanceAcross;
varying vec3 dye;
void main(){
 vec4 viewPos=viewMatrix*vec4(position,1.);
 vec3 tangent=mat3(viewMatrix)*edge.xyz;
 vec2 perp=vec2(-tangent.y,tangent.x);
 vec2 axis=perp*inversesqrt(max(dot(perp,perp),.00000001));
 viewPos.xy+=axis*edge.w*max(-viewPos.z,.1);
 gl_Position=projectionMatrix*viewPos;
 distanceAcross=sign(edge.w);
 dye=tint;
}`;
const sluiceFrag = `
varying float distanceAcross;
varying vec3 dye;
void main(){
 float d=distanceAcross*distanceAcross;
 float core=1./(1.+d*82.);
 float mist=.18*(1.-d)/(1.+d*6.);
 gl_FragColor=vec4(dye*(core+mist),1.);
}`;

// Batch all of the moving strokes in one draw call. Widths are angular, so
// a distant section and a near section of a wave remain equally legible.
function waterDrawing(scene) {
  const limit = 25000;
  const geometry = new THREE.BufferGeometry();
  const buffer = (key, dim) => {
    const b = new THREE.BufferAttribute(new Float32Array(limit * 2 * dim), dim);
    b.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(key, b);
    return b;
  };
  const pos = buffer('position', 3),
    edge = buffer('edge', 4),
    tint = buffer('tint', 3);
  const ids = new Uint16Array(limit * 6);
  geometry.setIndex(new THREE.BufferAttribute(ids, 1).setUsage(THREE.DynamicDrawUsage));
  const shader = new THREE.ShaderMaterial({
    vertexShader: sluiceVert,
    fragmentShader: sluiceFrag,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(geometry, shader);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  scene.add(mesh);
  let k = 0,
    index = 0,
    start = 0;
  const sample = new THREE.Vector3();
  function begin() {
    start = k;
  }
  function push(x, y, z, r, color, b) {
    if (k >= 2 * limit) return;
    pos.setXYZ(k, x, y, z);
    pos.setXYZ(k + 1, x, y, z);
    for (let j = k; j < k + 2; j++) {
      tint.setXYZ(j, b * color[0], b * color[1], b * color[2]);
    }
    edge.setW(k, -r);
    edge.setW(k + 1, r);
    k += 2;
  }
  function end() {
    if (k - start < 4) return;
    for (let j = start; j < k; j += 2) {
      const a = Math.max(start, j - 2),
        b = Math.min(k - 2, j + 2);
      const dx = pos.getX(b) - pos.getX(a),
        dy = pos.getY(b) - pos.getY(a),
        dz = pos.getZ(b) - pos.getZ(a);
      edge.setXYZ(j, dx, dy, dz);
      edge.setXYZ(j + 1, dx, dy, dz);
      if (j > start) {
        ids[index++] = j - 2;
        ids[index++] = j - 1;
        ids[index++] = j;
        ids[index++] = j;
        ids[index++] = j - 1;
        ids[index++] = j + 1;
      }
    }
  }
  function flush() {
    mesh.visible = index > 0;
    geometry.setDrawRange(0, index);
    if (index) {
      for (const b of [edge, pos, tint, geometry.index]) {
        b.clearUpdateRanges();
        b.addUpdateRange(0, b === geometry.index ? index : k * b.itemSize);
        b.needsUpdate = true;
      }
    }
    k = index = start = 0;
  }
  const sat = (x) => Math.min(1, Math.max(0, x));
  function ease(t) {
    t = sat(t);
    return t * t * (3 - 2 * t);
  }
  function blend(a, b, u) {
    return a.map((v, i) => v + (b[i] - v) * u);
  }
  const honey = [1, 0.77, 0.29],
    pearl = [0.84, 0.97, 1];
  const vectors = Array.from({ length: 186 }, () => new THREE.Vector3());
  const ray = new THREE.Vector3(),
    tangent = new THREE.Vector3();
  function draw(camera, launch, ageInSeconds, reduced, point) {
    if (
      ageInSeconds < 0 ||
      ageInSeconds >= 3.5 ||
      !launch?.path?.length ||
      !launch.foot ||
      k >= limit * 2
    )
      return;
    const { foot, path, rule } = launch;
    // Synchronise the travelling wave with the phrase. A recalled gesture
    // carries its own duration, voice contour and turning direction.
    const delay = 0.27,
      arrive = 1.08,
      pace = rule?.pace || arrive;
    const t =
      ageInSeconds <= pace
        ? (ageInSeconds * arrive) / pace
        : arrive + ((ageInSeconds - pace) * (3.5 - arrive)) / (3.5 - pace);
    const tone = rule?.contour || [0.2, 0.6, 0.9, 0.7, 0.4];
    const harmony = rule?.harmony || 0;
    const times = [0, 0.235, 0.42, 0.71, 1];
    let step = 4;
    while (step > 0 && ageInSeconds < times[step] * pace) step--;
    const attack = Math.exp(-12 * Math.max(0, ageInSeconds - times[step] * pace));
    const loud = attack * (0.42 + tone[step] * 0.48) * (reduced ? 0 : 1);
    const power = launch.energy ?? 0.76,
      form = launch.form ?? 0.47,
      hue = launch.hue ?? 0.15;
    const cFoot = palette[launch.whoFoot] || palette[0];
    const cHand = palette[launch.whoHand] || palette[1];
    const accent = [0, 1, 2].map((j) => 0.57 + 0.43 * Math.cos(twopi * (hue - j / 3)));
    const pollen = blend(honey, accent, 0.42);
    const ribbon = blend(cHand, accent, launch.whoHand === launch.whoFoot ? 0.72 : 0.16);
    const petal = blend(cHand, accent, 0.53);
    const spray = blend(cFoot, pearl, 0.32);
    const focal = Math.tan((camera.fov * Math.PI) / 360) * 2;
    const scale = Math.min(1, 0.42 + 0.59 * camera.aspect) * (reduced ? 0.66 : 1);
    const brightness =
      (0.7 + 0.38 * power) * (reduced ? 0.6 : 1) * Math.min(1, 0.62 + 0.35 * camera.aspect);

    const steps = 184;
    const phase = twopi * hue + form;
    const turn = Math.abs(harmony) > 0.14 ? Math.sign(harmony) : form < 0.5 ? 1 : -1;
    const count = 4 + Math.round(5 * form);
    const first = path[0];
    function aim(x, y) {
      return ray
        .set(x * 2 - 1, 1 - 2 * y, 0.3)
        .unproject(camera)
        .sub(camera.position)
        .normalize();
    }
    aim(foot[0], Math.min(0.75, Math.max(0.64, foot[1])));
    const base = vectors[0];
    base
      .copy(ray)
      .multiplyScalar(-camera.position.y / Math.min(-0.08, ray.y))
      .add(camera.position);
    base.y = 0.035;
    // Bend up from the foot with an initially vertical tangent, then follow
    // the sampled hand path, including any reversals, hooks and loops.
    const anchor = vectors[steps + 1];
    for (let j = 1; j <= steps; j++) {
      const u = j / steps;
      if (j === 1) {
        aim(first[0], first[1]);
        anchor
          .copy(ray)
          .multiplyScalar(6.3 / Math.max(0.14, -ray.z))
          .add(camera.position);
      }
      const p = vectors[j];
      if (u < delay) {
        const f = u / delay;
        p.lerpVectors(base, anchor, ease(f));
        p.y = base.y + (anchor.y - base.y) * (0.73 * f + 0.27 * f * f);
        p.x += Math.sin(Math.PI * f) * (0.42 + 0.23 * form) * turn;
        p.z += Math.sin(Math.PI * f) * 0.71;
        continue;
      }
      const v = (u - delay) / (1 - delay);
      const q = v * (path.length - 1);
      const i = Math.min(path.length - 1, Math.floor(q));
      const a = path[Math.max(0, i - 1)],
        b = path[i];
      const c = path[Math.min(path.length - 1, i + 1)],
        d = path[Math.min(path.length - 1, i + 2)];
      const f = q - i,
        f2 = f * f,
        f3 = f2 * f;
      const w0 = f2 - 0.5 * f - 0.5 * f3,
        w1 = 1 - 2.5 * f2 + 1.5 * f3,
        w2 = 0.5 * f + 2 * f2 - 1.5 * f3,
        w3 = 0.5 * (f3 - f2);
      aim(
        a[0] * w0 + b[0] * w1 + c[0] * w2 + d[0] * w3,
        a[1] * w0 + b[1] * w1 + c[1] * w2 + d[1] * w3,
      );
      const depthToEye = 6.3 - v * 1.5 + 0.97 * Math.sin(twopi * v) * turn;
      p.copy(ray)
        .multiplyScalar(depthToEye / Math.max(0.14, -ray.z))
        .add(camera.position);
    }
    // Blend out sharp corners in the hand samples. Endpoints remain exact.
    for (let gap = 6; gap > 0; gap--) {
      for (let i = 1; i < steps; i++) {
        const p = vectors[i],
          h = Math.min(i, steps - i, gap);
        tangent.lerpVectors(vectors[i - h], vectors[i + h], 0.5);
        p.lerp(tangent, 0.47);
      }
    }
    function at(u) {
      const f = sat(u) * steps,
        j = Math.min(steps - 1, Math.floor(f));
      return sample.lerpVectors(vectors[j], vectors[j + 1], f - j);
    }
    const head = sat((t - 0.042) / (arrive - 0.042));
    const fade = 1 - ease((t - 1.36) / 1.05);
    const growth = ease(t / 0.14);
    const energy = brightness * growth * fade;
    const originDistance = camera.position.z - base.z;
    // Several fronts spread over the same point where the step sounded.
    if (t < 2.32)
      for (let j = 0; j < 3; j++) {
        const age = t - 0.076 * j;
        if (age <= 0) continue;
        const radius =
          (0.2 + Math.sqrt(age) * (0.88 + 0.68 * power)) *
          originDistance *
          focal *
          0.099 *
          scale *
          (1 - 0.214 * j);
        begin();
        for (let i = 0; i <= 116; i++) {
          const a = (i / 116) * twopi;
          const d = radius * (1 + 0.007 * Math.sin(a * 9 - t * 9) + 0.005 * Math.cos(a * 17 + t));
          push(
            base.x + d * Math.cos(a),
            0.063 + 0.028 * Math.sin(a * 7 + 4 * t),
            base.z + d * Math.sin(a),
            0.0088 - j * 0.0009,
            j === 1 ? spray : cFoot,
            brightness * (1 - ease(age / 2.23)) * (0.95 + 0.32 * Math.sin(a * 4 - age * 7)),
          );
        }
        end();
      }
    // Spray and reflected light at the point where the airborne stream forms.
    if (energy > 0.001) {
      const scale0 = originDistance * focal * scale;
      for (let i = 0; i < 245; i++) {
        const a = i * 2.39996 + phase;
        const r = 0.5 + 0.5 * Math.cos(56.12 * i);
        const u = (t * 1.7 + r) % 1;
        const d = scale0 * (0.007 + 0.063 * u) * (0.42 + 0.58 * r);
        const h = scale0 * (0.22 + 0.156 * r) * u * (1 - u);
        const x = base.x + Math.cos(a) * d,
          z = base.z + Math.sin(a) * d;
        point(
          x,
          h + 0.019,
          z,
          scale0 * (0.003 + 0.008 * r),
          i % 3 ? cFoot : spray,
          energy * (1 - u) * 1.08,
        );
      }
      point(base.x, 0.079, base.z, scale0 * 0.12, cFoot, energy * 0.55);
      // Two independent strands wind together. The ring profile follows
      // their intersection, with a shower of foam scattered on each crest.
      for (let j = 0; j < 14; j++) {
        const phaseShift = Math.PI * (j % 2) + Math.floor(j / 2) * 0.111;
        begin();
        for (let i = 0; i <= steps; i++) {
          const u = (head * i) / steps;
          const p = at(u),
            a = phaseShift + turn * (u * (8 + form * 6) - t * 3.8) + phase;
          const span = (camera.position.z - p.z) * focal * scale;
          const q = u * 4,
            k = Math.min(3, Math.floor(q));
          const width = tone[k] + (tone[k + 1] - tone[k]) * (q - k);
          const d =
            span *
            (0.011 + 0.0025 * j) *
            (0.44 + 0.58 * width + 0.31 * Math.sin(Math.PI * u) + 0.17 * Math.sin(13 * u + phase));
          const dx = d * Math.cos(a),
            dy = d * Math.sin(a);
          const w = j < 2 ? 0.012 : 0.0051;
          const b =
            (j < 2 ? 0.91 : 0.31) * energy * (0.85 + 0.15 * Math.cos(17 * u - t * 5 + phaseShift));
          push(p.x + dx, p.y + dy * ease(u / 0.33), p.z + dy, w, j % 2 ? ribbon : cFoot, b);
        }
        end();
      }
      // The leading ring opens out as it leaves the water. A fan of
      // progressively smaller ripples trails it along the drawn gesture.
      for (let j = -2; j < 10; j++) {
        const u = head - Math.max(0, j) * (0.077 + 0.014 * form);
        if (u < 0.003) break;
        const p = at(u),
          span = (camera.position.z - p.z) * focal * scale;
        const rot = turn * (u * 1.45 + phase * 0.085) * ease(u / 0.43);
        const c = Math.cos(rot),
          s = Math.sin(rot);
        const r =
          span *
          (0.073 + 0.012 * power + 0.013 * loud) *
          (0.62 + 0.38 * ease(t / 0.26)) *
          (j <= 0 ? 1 + j * 0.12 : 1 - j * 0.073);
        const lift = ease(u / 0.27);
        const strength =
          energy *
          (j === 0 ? 1.18 : 0.79) *
          (1 - Math.max(0, j) * 0.054) *
          (j <= 0 ? 1 - ease((t - arrive) / 0.37) : 1);
        const color = j === 0 ? pearl : j % 2 ? cFoot : ribbon;
        begin();
        for (let i = 0; i <= 82; i++) {
          const a = (i / 82) * twopi;
          const rr =
            r *
            (1 + 0.025 * Math.sin(5 * a + phase + u * 8 - t * 5) + 0.026 * Math.cos(3 * a + t * 3));
          const x = rr * Math.cos(a),
            y = rr * Math.sin(a) * (0.5 + 0.12 * Math.sin(u * 9)) * lift;
          const dz = rr * Math.sin(a);
          const foreshorten = (0.88 * lift * dz) / (camera.position.z - p.z);
          const xx = p.x + c * x - s * y + foreshorten * (camera.position.x - p.x);
          const yy = p.y + s * x + c * y + foreshorten * (camera.position.y - p.y),
            zz = p.z + dz;
          const b = 0.67 + 0.33 * Math.cos(3 * a + phase + t * 4 + j);
          push(xx, yy, zz, j === 0 ? 0.011 : 0.0061, color, strength * b);
          if (i % 6 === 0 && j >= 0)
            point(
              xx,
              yy,
              zz,
              span * (0.006 + 0.012 * b),
              j % 3 ? color : honey,
              b * strength * 1.42,
            );
        }
        end();
      }
      const now = at(head),
        diameter = (camera.position.z - now.z) * focal * scale;
      point(now.x, now.y, now.z, diameter * 0.157, pollen, loud * energy);
      point(now.x, now.y, now.z, diameter * 0.042, pearl, loud * energy * 1.67);
      // Foam along the entire path is carried up by the passing wave.
      for (let i = 0; i < 780; i++) {
        const u = (i / 780) * head,
          p = at(u);
        const span = (camera.position.z - p.z) * focal * scale;
        const k = 0.5 + 0.5 * Math.sin(i * 51.1897),
          a = phase + i * 2.39996 + t * (0.7 + k);
        const r = span * (0.017 + 0.047 * k * k) * (0.81 + 0.31 * Math.cos(i * 67.13 + t));
        const x = p.x + Math.cos(a) * r,
          z = p.z + Math.sin(a) * r;
        const y = p.y + Math.sin(a) * r * ease(u / 0.28) + span * 0.013 * k * t;
        point(
          x,
          y,
          z,
          span * (0.004 + 0.011 * k ** 4),
          i % 3 === 0 ? honey : i % 2 ? cFoot : petal,
          energy * (0.36 + 0.72 * k),
        );
      }
    }
    const age = t - arrive;
    if (age < -0.19) return;
    const endPoint = vectors[steps];
    const span = (camera.position.z - endPoint.z) * focal * scale;
    const open = ease((age + 0.18) / 0.61);
    const wilt = 1 - ease((age - 0.41) / 1.52);
    const flower = brightness * open * wilt;
    const [endX, endY] = path[path.length - 1];
    const free = Math.min(Math.min(endX, 1 - endX) * camera.aspect, endY, 1 - endY);
    const width = Math.min(0.126 + 0.039 * power, Math.max(0.079, (free * 0.82) / scale));
    const radius = span * width * (0.29 + 0.71 * open + 0.2 * age);
    if (flower > 0.004) {
      // A rosette made from intersecting three-dimensional petal arcs.
      for (let layer = 0; layer < 3; layer++) {
        for (let j = 0; j < count; j++) {
          const angle = ((j + 0.5 * layer) / count) * twopi + phase + age * turn * 0.31;
          const tx = Math.cos(angle),
            ty = Math.sin(angle);
          const color = layer === 0 ? petal : layer === 1 ? cFoot : pollen;
          begin();
          for (let i = 0; i <= 68; i++) {
            const u = i / 68,
              f = Math.sin(u * Math.PI);
            const along =
              radius *
              f *
              (1 - 0.236 * layer) *
              (0.95 + 0.05 * Math.sin(angle * 3 + phase + age * 2));
            const across = radius * Math.sin(twopi * u) * (0.22 + 0.064 * form) * f;
            const r =
              angle +
              turn * (0.15 + 0.24 * form + 0.15 * Math.abs(harmony)) * f +
              0.05 * Math.sin(angle + age * 2);
            const dz =
              along * (0.38 * Math.sin(angle * 3 + phase) + 0.23 * layer) +
              radius * 0.12 * Math.sin(twopi * u);
            const perspective = (0.88 * dz) / (camera.position.z - endPoint.z);
            const x =
              endPoint.x +
              along * Math.cos(r) -
              ty * across +
              perspective * (camera.position.x - endPoint.x);
            const y =
              endPoint.y +
              along * Math.sin(r) +
              tx * across +
              perspective * (camera.position.y - endPoint.y);
            const z = endPoint.z + dz;
            const a = f ** 0.91 * flower;
            push(x, y, z, 0.0045 + 0.003 * f, color, a * (0.68 + 0.14 * layer));
            if (i === 34) {
              point(x, y, z, span * 0.039, pollen, a * 0.79);
              point(x, y, z, span * 0.014, pearl, a * 1.6);
            }
          }
          end();
        }
      }
      point(endPoint.x, endPoint.y, endPoint.z, span * 0.165, pollen, flower * 0.82);
      point(endPoint.x, endPoint.y, endPoint.z, span * 0.044, pearl, flower * 1.61);
    }
    if (age > 0) {
      const gravity = reduced ? 0.065 : 0.185;
      const sparkle = brightness * (1 - ease((age - 0.62) / 1.68));
      for (let i = 0; i < 760; i++) {
        const k = 0.5 + 0.5 * Math.sin(127.173 * i + phase),
          a = i * 2.39996 + phase;
        const u = age - 0.29 * k;
        if (u < 0) continue;
        const d = span * (1 - Math.exp(-2.43 * u)) * (0.071 + 0.19 * k);
        const x = endPoint.x + d * Math.cos(a),
          y = endPoint.y + d * Math.sin(a) + span * u * (0.14 - gravity * u);
        const z = endPoint.z + d * Math.cos(7 * a + phase);
        point(
          x,
          y,
          z,
          span * (0.003 + 0.012 * k ** 6),
          i % 3 === 0 ? pollen : i % 2 ? cFoot : petal,
          sparkle * (0.58 + 0.4 * Math.cos(13 * a + u * 6)),
        );
      }
    }
  }
  return { draw, flush };
}

export function createWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: false,
    antialias: false,
    powerPreference: 'high-performance',
  });
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(55, 1, 0.05, 280);
  const uniforms = {};
  for (const k of 'time beat throb flow sway aspect px playersHere crest'.split(' '))
    uniforms[k] = { value: 0 };
  let seed = 7987132;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const noise = new THREE.DataTexture(
    Uint8Array.from({ length: 65536 }, () => random() * 256),
    256,
    256,
    THREE.RedFormat,
  );
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = noise.minFilter = THREE.LinearFilter;
  noise.needsUpdate = true;
  const rings = Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 0, 0)),
    hues = new Float32Array(6);
  const sun = new THREE.Vector3(0, 5.61, -34);
  Object.assign(uniforms, {
    sun: { value: sun },
    salt: { value: noise },
    rings: { value: rings },
    hues: { value: hues },
    players: { value: palette.map((c) => new THREE.Vector3(...c)) },
  });
  function material(vertex, fragment, transparent = true, extra = {}) {
    return new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...extra },
      vertexShader: common + vertex,
      fragmentShader: common + fragment,
      transparent,
      blending: transparent ? THREE.AdditiveBlending : THREE.NoBlending,
      depthWrite: !transparent,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
  }
  function add(g, m, order = 0, dots = false) {
    const mesh = dots ? new THREE.Points(g, m) : new THREE.Mesh(g, m);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  }
  add(new THREE.SphereGeometry(184, 32, 18), material(wallVert, skyFrag, false));
  add(
    new THREE.PlaneGeometry(250, 170, 132, 268).rotateX(-Math.PI / 2).translate(0, 0, -78),
    material(waterVert, waterFrag, false),
    1,
  );
  const lens = add(new THREE.PlaneGeometry(4.2, 4.2), material(lensVert, lensFrag), 2);
  lens.position.copy(sun);
  lens.scale.setScalar(4.15);
  for (const flank of [-1, 1]) {
    for (const reflected of [0, 1]) {
      const m = material(silkVert, silkFrag, true, {
        flank: { value: flank },
        reflected: { value: reflected },
      });
      // The reflected strip is projected below the moving surface.
      m.depthTest = !reflected;
      add(new THREE.PlaneGeometry(1, 1, reflected ? 14 : 42, reflected ? 92 : 184), m, 3);
    }
  }
  function sparks(count, wind) {
    const g = new THREE.BufferGeometry();
    for (const [key, d] of [
      ['position', 3],
      ['tint', 3],
      ['radius', 1],
    ]) {
      const attr = new THREE.BufferAttribute(new Float32Array(count * d), d);
      if (!wind) attr.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(key, attr);
    }
    return add(g, material(moteVert, moteFrag, true, { drifting: { value: wind } }), 4, true)
      .geometry;
  }
  const stars = sparks(7400, 1);
  for (let i = 0; i < 7400; i++) {
    const z = 1 + random() * 63,
      near = i < 1600;
    stars.attributes.position.setXYZ(
      i,
      (random() - 0.5) * (near ? 18 : 109),
      near ? 0.15 + random() * 5 : random() * 34,
      -z,
    );
    const c = near
      ? palette[~~(random() * 3)]
      : random() < 0.44
        ? [0.65, 0.83, 1]
        : [1, 0.84, 0.52];
    const br = 0.46 + 1.46 * random() ** 3;
    stars.attributes.tint.setXYZ(i, c[0] * br, c[1] * br, c[2] * br);
    stars.attributes.radius.setX(i, (near ? 0.046 : 0.163) * (0.34 + random() ** 3));
  }
  const sparksMax = 16600;
  const launch = waterDrawing(scene);
  const sparksG = sparks(sparksMax, 0),
    attr = sparksG.attributes;
  let width = 0,
    height = 0,
    lastT = -1,
    clock = 0,
    travel = 0,
    lookX = 0,
    lookY = 0,
    roll = 0,
    walk = 0,
    depth = 0;
  const v = new THREE.Vector3();
  const previous = Array.from({ length: 7 }, () => ({ p: new THREE.Vector3(), age: Infinity }));
  const honey = [1, 0.82, 0.38];
  function render(s) {
    const w = canvas.clientWidth || 1,
      h = canvas.clientHeight || 1;
    if (w !== width || h !== height) {
      width = w;
      height = h;
      camera.aspect = width / height;
      camera.fov = 55 + Math.max(0, 1 - camera.aspect) * 17;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75, Math.sqrt(2400000 / (w * h))));
      renderer.setSize(w, h, false);
      uniforms.aspect.value = camera.aspect;
      uniforms.px.value = canvas.height;
    }
    const dt = lastT < 0 ? 0 : Math.min(0.09, Math.max(0, s.t - lastT));
    lastT = s.t;
    const calm = s.reduce ? 0 : 1;
    const pulse = s.playing ? Math.exp(-4.2 * (s.beat % 1)) * calm : 0;
    clock += dt * calm;
    const a = 1 - Math.exp(-dt * 4.5);
    lookX += ((s.x - 0.5) * calm - lookX) * a;
    lookY += ((s.y - 0.5) * calm - lookY) * a;
    roll += (s.lean * calm - roll) * a;
    walk += (s.walk * calm - walk) * a;
    const events = s.events || [];
    let power = 0,
      feet = 0,
      crest = 0;
    for (const e of events) {
      if (e.launch) crest = Math.max(crest, Math.min(1, e.age / 0.38, (3.1 - e.age) / 1.4));
      if (e.age < 0 || e.age > 2) continue;
      if (e.type === 'body') power = Math.max(power, e.power * Math.exp(-e.age * 1.91));
      if (e.type === 'foot') feet = Math.max(feet, e.power * Math.exp(-e.age * 3.18));
    }
    depth += (walk * 3 + feet * calm * 0.94 - depth) * a;
    travel = (travel + dt * (0.24 + walk * 3.2 + feet * 1.9) * calm) % 63;
    camera.position.set(
      1.48 * lookX + 1.37 * roll + 0.15 * calm * Math.sin(clock * 0.31),
      2.39 - 0.46 * lookY + 0.085 * calm * Math.sin(clock * 0.53) + 0.13 * feet * calm,
      -depth,
    );
    camera.rotation.set(
      0.018 - 0.13 * lookY,
      -(0.175 * lookX + 0.046 * roll) * Math.min(1, camera.aspect),
      -0.052 * roll,
      'YXZ',
    );
    camera.updateMatrixWorld();
    uniforms.time.value = clock;
    uniforms.crest.value = crest * calm;
    uniforms.flow.value = travel;
    uniforms.throb.value = pulse;
    uniforms.sway.value = power * calm;
    uniforms.beat.value = s.beat;
    uniforms.playersHere.value = Math.min(6, Math.max(1, s.people || 1));
    for (const r of rings) r.w = 0;
    for (const h of previous) h.age = Infinity;
    let n = 0,
      l = 0;
    function point(x, y, z, r, c, b) {
      if (n >= sparksMax) return;
      attr.position.setXYZ(n, x, y, z);
      attr.radius.setX(n, r);
      attr.tint.setXYZ(n, c[0] * b, c[1] * b, c[2] * b);
      n++;
    }
    for (let i = events.length - 1; i >= 0 && n < sparksMax; i--) {
      const e = events[i],
        who = e.who || 0,
        c = palette[who],
        p = e.power,
        age = e.age;
      const foot = e.type === 'foot',
        body = e.type === 'body';
      if (age > 1.96 || age < 0) continue;
      if (e.pair && (e.launch || e.step != null)) continue;
      v.set(2 * e.x - 1, 1 - 2 * (foot ? Math.min(0.75, Math.max(0.64, e.y)) : e.y), 0.3)
        .unproject(camera)
        .sub(camera.position)
        .normalize();
      if (foot) {
        if (l >= 6) continue;
        v.multiplyScalar(-camera.position.y / Math.min(-0.08, v.y)).add(camera.position);
        rings[l].set(
          v.x,
          v.z,
          0.06 + Math.sqrt(age) * (1.15 + 1.94 * p) * (s.reduce ? 0.36 : 1),
          Math.exp(-1.7 * age) * (0.59 + p),
        );
        hues[l++] = who;
      } else {
        v.multiplyScalar((body ? 6.2 : 4.4) / Math.max(0.1, -v.z)).add(camera.position);
      }
      const opacity = Math.max(0, 1 - age / (body ? 1.78 : 1.31)) ** 2;
      if (!opacity) continue;
      const count = body ? 260 : foot ? 85 : 46;
      const radius =
        (s.reduce ? 0.39 : 1) *
        (body
          ? (age + 0.03) * (1.26 + 1.91 * p)
          : foot
            ? Math.sqrt(age) * (0.6 + p)
            : 0.034 + age * (0.25 + 0.43 * p));
      for (let j = 0; j < count; j++) {
        const theta = twopi * (j * 0.61803398) + age * (body ? 0.42 : 1.42);
        const unit = 0.5 + 0.5 * Math.sin(627.83 * j + 72.71 * e.x);
        const r = radius * (body ? 0.94 + unit * 0.09 : unit);
        const m = Math.sin(theta),
          k = Math.cos(theta),
          rise = foot
            ? 0.04 + Math.max(0, (0.22 + p) * age * 3.84 * unit - age * age * 4.2)
            : m * r;
        point(
          v.x + k * r,
          v.y + rise + (foot ? 0 : age * 0.14),
          v.z + (foot ? m * r : Math.cos(theta * 3) * r * 0.41),
          (0.015 + 0.061 * unit) * (body ? 1.35 : foot ? 1.85 : 1),
          c,
          opacity * (0.52 + p),
        );
      }
      if (!foot) point(v.x, v.y, v.z, (body ? 0.93 : 0.44) * (0.58 + p), c, 0.73 * opacity);
      if (body || foot) continue;
      // Connect successive hand samples; the duet phrase shares one golden trail.
      const h = previous[e.pair ? 6 : who];
      const gap = Math.abs(h.age - age),
        distance = h.p.distanceTo(v);
      if (gap < 0.26 && distance < (e.pair ? 4.8 : 2.7) && distance > 0.02) {
        const strokes = Math.ceil(Math.min(115, distance * 52));
        for (let j = 0; j < strokes; j++) {
          const u = j / strokes,
            bend = Math.sin(Math.PI * u);
          const x = v.x + u * (h.p.x - v.x);
          const y = v.y + u * (h.p.y - v.y) + bend * (e.pair ? 0.23 : 0.05);
          const z = v.z + u * (h.p.z - v.z);
          point(x, y, z, e.pair ? 0.074 : 0.055, e.pair ? honey : c, opacity * (0.57 + 0.3 * bend));
          if (e.pair) point(x, y - 0.31 * bend, z + 0.08 * bend, 0.056, c, 0.72 * opacity);
        }
      }
      if (e.pair) {
        for (let j = 0; j < 72; j++) {
          const f = (j * twopi) / 72 + age * 0.54;
          const d = (0.086 + 0.58 * age) * (1 + 0.12 * Math.sin(f * 6)) * (s.reduce ? 0.4 : 1);
          point(v.x + d * Math.cos(f), v.y + d * Math.sin(f), v.z, 0.055, honey, opacity);
        }
      }
      h.p.copy(v);
      h.age = age;
    }
    // Prioritise the most recent strokes if many people play together.
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i];
      if (e.launch) launch.draw(camera, e.launch, e.age, s.reduce, point);
    }
    launch.flush();
    sparksG.setDrawRange(0, n);
    if (n > 0) {
      for (const buf of Object.values(attr)) {
        buf.clearUpdateRanges();
        buf.addUpdateRange(0, n * buf.itemSize);
        buf.needsUpdate = true;
      }
    }
    renderer.render(scene, camera);
  }
  function dispose() {
    for (const m of scene.children) {
      m.geometry.dispose();
      m.material.dispose();
    }
    noise.dispose();
    renderer.dispose();
  }
  return { render, dispose };
}
