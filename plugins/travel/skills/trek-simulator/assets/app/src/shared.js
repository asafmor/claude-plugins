import * as THREE from 'three';
import { WORLD, f } from './config.js';
export const FAR = WORLD.far,
  ROOT = WORLD.root;
const v = x => ({ value: x });
/** Uniforms shared by reference between every material in the scene. */
export const U = {
  uSunDir: v(new THREE.Vector3(0, 1, 0)),
  uSunE: v(new THREE.Vector3()),
  uSkyE: v(new THREE.Vector3()),
  uBounce: v(new THREE.Vector3()),
  uTime: v(0),
  uEye: v(new THREE.Vector3()),
  uCut: v(new THREE.Vector3()),
  uNight: v(0),
  uGlow: v(new THREE.Vector3()),
  uOvH: v(null),
  uOvC: v(null),
  uTS: v(null),
  uTSMix: v(0),
  uSkyCube: v(null),
  uCS: v(null),
  uCSM: v([new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()]),
  uCSOn: v(0),
  uCSTex: v(new THREE.Vector3(1, 1, 1)),
  uCloud: v(null),
  uCloudM: v([new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()]),
  uCloudOn: v(0),
  uCloudTop: v(0),
  uECEF: v(new THREE.Matrix4()),
  uSunECEF: v(new THREE.Vector3(0, 1, 0)),
  uDetA: v(null),
  uDetN: v(null),
  uHaze: v(1 / 25000),
  uLampP: v(new THREE.Vector4()),
  uSkyHz: v(null),
};
export const GLSL_LIGHT = /* glsl */ `
  uniform vec3 uSunDir, uSunE, uSkyE, uBounce, uEye;
  uniform vec4 uLampP;
  uniform float uTime, uNight, uTSMix, uCSOn;
  uniform vec3 uCSTex;
  uniform sampler2D uOvH, uTS;
  uniform highp sampler2DArray uCloud;
  uniform mat4 uCloudM[3], uECEF;
  uniform float uCloudOn, uCloudTop;
  uniform vec3 uSunECEF;
  uniform samplerCube uSkyHz;
  uniform float uHaze;
  uniform highp sampler2DShadow uCS;
  uniform mat4 uCSM[3];
  float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
  /** mountain-scale sun visibility from the swept shadow-height map */
  float terrainSun(vec3 p) {
    vec2 uv=(p.xz+${f(ROOT)})/${f(2 * ROOT)};
    if(any(lessThan(uv,vec2(.002)))||any(greaterThan(uv,vec2(.998)))) return 1.;
    vec4 t=texture(uTS,uv);
    vec2 s=mix(t.rg,t.ba,uTSMix);
    float over=max(p.y-texture(uOvH,uv).r,-30.);
    return 1.-smoothstep(-s.g,s.g,s.r-over);
  }
  float cascade(int i, vec3 p, float n) {
    vec4 q=uCSM[i]*vec4(p,1.);
    vec3 c=q.xyz*.5+.5;
    if(any(lessThan(c,vec3(.004)))||any(greaterThan(c,vec3(.996)))) return -1.;
    float a=n*6.2831, s=0., t=1./4096.;
    c.xy=(c.xy+vec2(i==1?1.:0.,i==2?1.:0.))*.5;
    mat2 R=mat2(cos(a),sin(a),-sin(a),cos(a));
    for(int k=0;k<8;k++) {
      float f=float(k)+.5, r=sqrt(f/8.)*1.9, g=f*2.39996;
      vec3 o=vec3(c.xy+R*vec2(cos(g),sin(g))*r*t,c.z);
      s+=texture(uCS,o);
    }
    return s/8.;
  }
  float nearSun(vec3 p, vec3 n) {
    if(uCSOn<.5) return 1.;
    float d=distance(p,uEye), j=ign(gl_FragCoord.xy);
    float nl=clamp(1.-dot(n,uSunDir),0.,1.);
    for(int i=0;i<3;i++) {
      float s=cascade(i,p+n*uCSTex[i]*(1.4+4.*nl),j);
      if(s>=0.) {
        if(i==2) {
          vec3 c=(uCSM[2]*vec4(p,1.)).xyz;
          float e=max(abs(c.x),abs(c.y));
          s=mix(s,1.,smoothstep(.75,.98,e));
        }
        return s;
      }
    }
    return 1.;
  }
  /** cumulus shadows, read from the volumetric clouds' own shadow map */
  float cloudSun(vec3 p) {
    if(uCloudOn<.5) return 1.;
    vec3 e=(uECEF*vec4(p,1.)).xyz;
    float b=dot(e,uSunECEF), t=-b+sqrt(max(0.,b*b-dot(e,e)+uCloudTop*uCloudTop));
    if(t<=0.) return 1.;
    for(int i=0;i<3;i++) {
      vec4 q=uCloudM[i]*vec4(p,1.);
      vec2 c=q.xy/q.w*.5+.5;
      if(any(lessThan(c,vec2(.01)))||any(greaterThan(c,vec2(.99)))) continue;
      vec2 px=1.2/vec2(textureSize(uCloud,0).xy);
      float s=0.;
      for(int k=0;k<4;k++) {
        vec4 d=texture(uCloud,vec3(c+px*vec2(k&1,k>>1)-px*.5,float(i)));
        s+=exp(-min(d.b,d.g*max(0.,t-d.r)));
      }
      return mix(.12,1.,s*.25);
    }
    return 1.;
  }
  float h21(vec2 p) {
    p=fract(p*vec2(.1031,.1030));
    p+=dot(p,p.yx+33.33);
    return fract((p.x+p.y)*p.x);
  }
  float vnoise(vec2 p) {
    vec2 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);
  }
#ifndef HMAX
#define HMAX 2.5
#endif
  /** summer haze on top of the physical air: whitens and blues the far ridges */
  vec3 haze(vec3 c, vec3 p) {
    vec3 v=p-uEye;
    float d=length(v), hb=clamp((max(p.y,500.)+max(uEye.y,500.))*.5,0.,9e3);
    float t=1.-exp(-d*exp(-(hb-900.)/2600.)*uHaze);
    vec3 r=normalize(vec3(v.x,max(v.y,0.)*.3+d*.035,v.z));
    vec3 a=textureLod(uSkyHz,r,2.5).rgb;
    a=mix(vec3(dot(a,vec3(.27,.63,.10))),a,.74);
    c=mix(c,a,t);
    return (floatBitsToUint(c.x+c.y+c.z)&0x7f800000u)==0x7f800000u?vec3(0.):clamp(c,0.,HMAX);
  }
  // thin blades extrapolate their colours at the edges; one invalid pixel would bloom over the whole frame. Tested on the bits: the D3D compiler drops isnan() and comparisons
  vec3 skyLight(vec3 n,float ao) {
    return mix(vec3(dot(uSkyE,vec3(.27,.63,.10))),uSkyE,.60)*5.4*(.55+.45*n.y)*ao + uBounce*1.3*(.62-.38*n.y)*(.35+.65*ao);
  }
`;
