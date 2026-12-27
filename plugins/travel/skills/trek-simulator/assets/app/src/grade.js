import { Effect, BlendFunction } from 'postprocessing';
import { Uniform } from 'three';
/** Exposure, AgX tone curve, a restrained "clear summer day" look; in the dark the eye loses colour. */
export class GradeEffect extends Effect {
  constructor() {
    super(
      'Grade',
      /* glsl */ `
        uniform float exposure, contrast, sat, vig, night, white;
        uniform vec3 tint;
        vec3 curve(vec3 x) {
          vec3 a=x*x, b=a*a;
          return 15.5*b*a-40.14*b*x+31.96*b-6.868*a*x+.4298*a+.1191*x-.00232;
        }
        vec3 agx(vec3 c) {
          const mat3 I=mat3(.856627153315983,.137318972929847,.11189821299995,.0951212405381588,.761241990602591,.0767994186031903,.0482516061458583,.101439036467562,.811302368396859);
          const mat3 O=mat3(1.1271005818144368,-.1413297634984383,-.14132976349843826,-.11060664309660323,1.157823702216272,-.11060664309660294,-.016493938717834573,-.016493938717834257,1.2519364065950405);
          const mat3 S=mat3(.6274,.0691,.0164,.3293,.9195,.0880,.0433,.0113,.8956), R=mat3(1.6605,-.1246,-.0182,-.5876,1.1329,-.1006,-.0728,-.0083,1.1187);
          c=I*(S*c);
          c=clamp((log2(max(c,1e-10))+12.47393)/16.5,0.,1.);
          c=curve(c);
          float l=dot(c,vec3(.2126,.7152,.0722));
          c=pow(max(c,0.),vec3(contrast))*tint;
          c=l+(c-l)*mix(sat,.62,night*(1.-smoothstep(.10,.42,l)));
          c*=white;
          c=R*pow(max(O*c,0.),vec3(2.2));
          return clamp(c,0.,1.);
        }
        void mainImage(const in vec4 i, const in vec2 uv, out vec4 o) {
          vec3 c=agx(i.rgb*exposure);
          vec2 q=uv-.5;
          c*=1.-vig*dot(q,q)*1.6;
          o=vec4(c,i.a);
        }
      `,
      {
        blendFunction: BlendFunction.NORMAL,
        uniforms: new Map([
          ['exposure', new Uniform(8)],
          ['contrast', new Uniform(1.38)],
          ['sat', new Uniform(1.3)],
          ['vig', new Uniform(0.28)],
          ['night', new Uniform(0)],
          ['white', new Uniform(1.22)],
          ['tint', new Uniform([1, 1, 1])],
        ]),
      },
    );
  }
  set(k, v) {
    this.uniforms.get(k).value = v;
  }
}
