import { ROOT } from './shared.js';
import { TREELINE, URBAN, WORLD, f } from './config.js';
/** Ground shading: graded photo albedo, scanned near detail, footpaths, lakes with real reflections. */
export const GLSL_GROUND = /* glsl */ `
#define uSkyCube uSkyHz
  uniform sampler2D uOvC;
  uniform highp sampler2DArray uDetA, uDetN;
  const float SDFM=127./4.;
  float greenish(vec3 a){ return smoothstep(-.03,.10,(a.g-a.r)/(a.g+a.r+1e-4)); }
  float snowy(vec3 a, float veg){ return smoothstep(.40,.62,min(a.r,a.b))*(1.-smoothstep(.3,.7,veg)); }
  /** photographs from above are flat and brownish; bring grass, forest and rock back to what the eye sees. Dry grass, red rock and snow stay what they are */
  vec3 gradeAlbedo(vec3 a, float veg, float forest) {
    float l=dot(a,vec3(.27,.63,.10)), gr=greenish(a), sn=snowy(a,veg);
    vec3 rock=mix(vec3(l),a,.72)*vec3(.99,1.,.95);
    vec3 g=mix(mix(vec3(l),a,1.12),l*vec3(.70,1.20,.35),.62*gr), w=mix(a,l*vec3(.70,1.18,.42),.55*max(gr,.35))*.86;
    a=mix(rock,mix(g,w,forest),veg);
    l=dot(a,vec3(.27,.63,.10));
    a*=mix(.62,.58,veg)/(1.+max(0.,l-.22)*1.5);
    return mix(a,vec3(.60,.62,.65),sn);
  }
  /** one scanned material at two scales; xyz = colour ratio, w = height */
  vec4 det(vec2 u, float L, float far, out vec2 nn) {
    vec2 v=mat2(.8,.6,-.6,.8)*u*.171+.37;
    vec4 a=texture(uDetA,vec3(u,L)), b=texture(uDetA,vec3(v,L));
    vec2 na=texture(uDetN,vec3(u,L)).xy*2.-1., nb=texture(uDetN,vec3(v,L)).xy*2.-1.;
    nb=mat2(.8,-.6,.6,.8)*nb;
    nn=mix(na+nb*.5,nb,far);
    return vec4(mix(a.rgb*2.*mix(vec3(1.),b.rgb*2.,.5),b.rgb*2.,far),mix(a.a,b.a,mix(.25,1.,far)));
  }
  /** cliffs: rock scan projected from the side, its scale following the distance so there is always structure of the right size */
  void cliff(inout vec3 alb, inout vec3 gn, inout float ao, vec3 n, vec3 p, float d, float k) {
    float lv=log2(max(d,70.)/70.), l0=floor(lv), f=smoothstep(.15,.85,lv-l0), wx=smoothstep(.38,.62,abs(n.x)/(abs(n.x)+abs(n.z)+1e-4));
    vec4 g=vec4(0.);
    vec2 m=vec2(0.);
    vec2 X=vec2(p.z,p.y*1.1), Z=vec2(p.x,p.y*1.1);
    for(int i=0;i<2;i++) {
      float s=.095*exp2(-l0-float(i)), w=i==0?1.-f:f, o=(l0+float(i))*.37;
      if(w<.01) continue;
      if(wx>.01) {
        g+=texture(uDetA,vec3(X*s+o,2.))*w*wx;
        m+=(texture(uDetN,vec3(X*s+o,2.)).xy*2.-1.)*w*wx;
      }
      if(wx<.99) {
        g+=texture(uDetA,vec3(Z*s+o,2.))*w*(1.-wx);
        m+=(texture(uDetN,vec3(Z*s+o,2.)).xy*2.-1.)*w*(1.-wx);
      }
    }
    float l=dot(g.rgb,vec3(.27,.63,.10))*2.;
    alb*=mix(1.,clamp(l*l,.35,1.7)*mix(.62,1.18,smoothstep(.1,.75,g.a)),k);
    ao*=mix(1.,.55+.45*smoothstep(.05,.5,g.a),k);
    vec3 t=normalize(vec3(n.z,0.,-n.x)+1e-4);
    gn=normalize(gn+(t*m.x+vec3(0.,1.,0.)*m.y)*.95*k);
  }
  vec3 ripple(vec2 p, float d, vec3 V, out float rough, out float glint) {
    float w=.35+.65*smoothstep(.3,.75,vnoise(p*.011+uTime*.012)*.6+vnoise(p*.037-uTime*.02)*.4);
    vec2 g=vec2(0.);
    float lost=0., gl=0.;
    vec2 q=p+vec2(vnoise(p*.13+uTime*.08),vnoise(p*.13+9.-uTime*.07))*2.6;
    for(int i=0;i<9;i++) {
      float f=float(i), k=1.7*pow(1.52,f), a=f*2.399+.6*sin(f*1.7), amp=.030*pow(.90,f);
      vec2 dir=vec2(cos(a),sin(a));
      float vis=smoothstep(2.2,.6,k*d*.0017*(1.+abs(dot(dir,normalize(V.xz)))/max(V.y,.03)));
      float ph=dot(q,dir)*k+uTime*sqrt(9.8*k)*.55+f*1.3;
      g+=dir*cos(ph)*amp*vis;
      lost+=amp*amp*(1.-vis);
      gl+=amp*amp*(1.-smoothstep(2.4,.7,k*d*.0044));
    }
    rough=sqrt(lost)*w;
    glint=sqrt(mix(gl,lost,.25))*w;
    return normalize(vec3(-g.x*w,1.,-g.y*w));
  }
  /** what the lake mirrors: ridges ray-marched on the 8 m height field, otherwise the sky */
  vec3 mirror(vec3 p, vec3 r, float rough, float q0) {
    float t=6.;
    vec3 sky=textureLod(uSkyCube,r,rough*18.).rgb;
    if(max(abs(p.x),abs(p.z))>${f(ROOT * 0.977)}) return sky;
    float pt=0., gap=1., tm=0.;
    bool hit=false;
    for(int i=0;i<72;i++) {
      vec3 q=p+r*t;
      if(q.y>${f(WORLD.top)}) break;
      float h=texture(uOvH,(q.xz+${f(ROOT)})/${f(2 * ROOT)}).r;
      if(q.y<h) {
        hit=true;
        for(int k=0;k<5;k++) {
          float m=(pt+t)*.5;
          vec3 z=p+r*m;
          if(z.y<texture(uOvH,(z.xz+${f(ROOT)})/${f(2 * ROOT)}).r) t=m;
          else pt=m;
        }
        break;
      }
      float gp=(q.y-h)/t;
      if(gp<gap&&t>40.) {
        gap=gp;
        tm=t;
      }
      pt=t;
      t=t*(1.+.06*q0)+3.*q0;
      if(t>${f(ROOT * 0.85)}) break;
    }
    float part=hit?1.:1.-smoothstep(0.,.045+rough*1.2,gap);
    if(part<=0.) return sky;
    if(!hit) t=tm;
    vec3 q=p+r*t;
    vec2 u=(q.xz+${f(ROOT)})/${f(2 * ROOT)};
    float e=1./4096.;
    vec3 n=normalize(vec3(texture(uOvH,u-vec2(e,0.)).r-texture(uOvH,u+vec2(e,0.)).r,${f(ROOT / 1024)},texture(uOvH,u-vec2(0.,e)).r-texture(uOvH,u+vec2(0.,e)).r));
    vec3 a=texture(uOvC,u).rgb;
    float l=dot(a,vec3(.3,.6,.1));
    float g=smoothstep(-.01,.02,a.g-a.r*.98);
    a=gradeAlbedo(a,g,smoothstep(.09,.04,l)*g);
    vec3 c=a*(uSunE*max(dot(n,uSunDir),0.)*terrainSun(q)*cloudSun(q)+skyLight(n,.85));
    float fog=1.-exp(-t/26000.);
    return mix(sky,mix(c,textureLod(uSkyCube,normalize(vec3(r.x,.08,r.z)),3.).rgb,fog),part);
  }
  vec3 shadeGround(vec3 alb, vec3 wide_, vec4 aux, vec3 n, vec3 p, float sdf) {
    vec3 V=uEye-p;
    float d=length(V);
    V/=d;
    float ao=aux.g, veg=smoothstep(.465,.585,aux.r), canopy=aux.b*63.75, forest=smoothstep(2.5,7.,canopy)*veg;
    float wall=smoothstep(.68,.46,n.y);
    if(wall>0.) {
      vec3 q=abs(n);
      float t=q.x>q.z?p.z:p.x;
      veg*=1.-wall*smoothstep(.30,.52,vnoise(vec2(t*.045,p.y*.13))*.6+vnoise(vec2(t*.16+5.,p.y*.55))*.4);
    }
    // walls are gneiss, grass only holds on the ledges
    vec3 raw=alb;
    float snow=snowy(alb,veg);
    if(snow>0.) {
      alb=mix(alb,vec3(.20,.19,.18),snow*smoothstep(.62,.46,n.y));
      snow*=smoothstep(.46,.62,n.y);
    }
    // snow does not hold on a wall
    alb=gradeAlbedo(alb,veg,forest);
    vec3 gn=n;
    float path=sqrt(max(0.,-1.28*log(max(aux.a,.0035)))), sun1=1.;
    float sh=1.; // metres from the centre of a footpath
    float near=1.-smoothstep(500.,1100.,d);
    float pathK=0., crag=smoothstep(.76,.61,n.y)*smoothstep(45.,150.,d)*(1.-forest)*step(sdf,.0);
    crag*=1.-snow;
    near*=(1.-crag)*(1.-.92*snow);
    if(near>.001 && sdf<.4) {
      float far=smoothstep(14.,90.,d), slope=1.-n.y, nz=vnoise(p.xz*.23)*.6+vnoise(p.xz*1.7)*.4;
      float rockW=smoothstep(.16,.36,slope+(nz-.5)*.2)*(1.-veg*.75), bare=1.-veg;
      pathK=(1.-smoothstep(.40,.78,path+(nz-.5)*.36))*step(.02,aux.a)*(1.-smoothstep(160.,420.,d));
      vec2 n0,n1;
      vec4 a, b;
      vec3 an=abs(n);
      an.x+=(vnoise(p.xz*.7+p.y*.9)*.6+vnoise(p.zx*3.1-p.y*2.3)*.4-.5)*.55;
      bool steep=n.y+(nz-.5)*.16<.71;
      vec2 side=an.x>an.z?vec2(p.z,p.y*1.15):vec2(p.x,p.y*1.15);
      vec2 uv=(steep?side:p.xz)*.42;
      float w=max(rockW,bare);
      w=smoothstep(.0,1.,w);
      a=det(uv,forest>.5?3.:0.,far,n0);
      float mid=smoothstep(16.,80.,d);
      vec2 wide=steep?side:p.xz;
      if(forest<.5&&veg>.02&&mid>.01) {
        vec2 n4;
        vec4 g=det(wide*.062,9.,smoothstep(150.,600.,d),n4);
        a=mix(a,vec4(min(g.rgb*g.rgb,vec3(1.35)),g.a),mid*.75);
        n0=mix(n0,n4*1.3,mid*.75);
      }
      if(veg>.02&&slope>.12) {
        float tr=vnoise(vec2((an.x>an.z?p.z:p.x)*.16,p.y*1.15+vnoise(p.xz*.11)*2.2)), am=smoothstep(.12,.35,slope)*(1.-smoothstep(200.,700.,d));
        a.rgb*=1.+(tr-.5)*.75*am;
        n0.y+=(tr-.5)*1.1*am;
      }
      // trodden terraces that run along steep pasture
      float tk=veg*(1.-forest)*mix(.18,1.,smoothstep(${f(TREELINE - 720)},${f(TREELINE - 450)},p.y))*smoothstep(9.,38.,d)*(1.-smoothstep(300.,800.,d));
      if(tk>.01) {
        vec2 q0,q1;
        vec4 g0=det(wide*.21,9.,smoothstep(60.,200.,d),q0), g1=det(wide.yx*.047+.3,9.,smoothstep(250.,800.,d),q1);
        float l0=dot(g0.rgb,vec3(.27,.63,.10)), l1=dot(g1.rgb,vec3(.27,.63,.10)), t1=vnoise(p.xz*.13+9.);
        alb*=mix(1.,clamp(pow(l0*l1,1.7)*1.12,.38,1.55),tk*.85);
        alb=mix(alb,alb*vec3(1.13,1.,.74),tk*smoothstep(.45,.75,t1*.6+l1*.35)*.55);
        n0+=(q0*.8+q1*.6)*tk;
      }
      // tussocks and dry patches where single blades are no longer drawn
      float urb=(1.-smoothstep(${f(URBAN - 40)},${f(URBAN + 60)},p.y))*(1.-smoothstep(.1,.3,rockW));
      if(w>.01) {
        if(rockW>.35) {
          b=det((steep?side:p.xz)*.40,2.,smoothstep(26.,170.,d),n1);
          if(steep) {
            vec3 tx=an.x>an.z?vec3(0.,0.,1.):vec3(1.,0.,0.);
            gn=normalize(n+(tx*n1.x+vec3(0.,1.,0.)*n1.y)*.75*w*near);
            n1=vec2(0.);
          }
        } else {
          b=det(uv*.62,1.,smoothstep(26.,160.,d),n1);
          float mk=smoothstep(.40,.62,vnoise(p.xz*.055)*.55+vnoise(p.xz*.27+7.)*.45);
          if(urb<.5) {
            vec2 n5;
            vec4 g=det(p.xz*.075,8.,smoothstep(200.,900.,d),n5);
            float q=max(smoothstep(.35,.65,vnoise(p.xz*.041+3.)),mid);
            float gl=dot(g.rgb,vec3(.27,.63,.10));
            g.rgb=mix(vec3(gl),g.rgb,.45);
            b=mix(b,vec4(g.rgb*mix(1.,gl,.5),g.a),q*.85);
            n1=mix(n1,n5*1.4,q*.85);
            mk*=1.-q;
          }
          if(mk>.01&&d<900.) {
            vec2 n3;
            vec4 g=det(uv*.95,4.,smoothstep(20.,120.,d),n3);
            mk=smoothstep(.25,.75,mk+(g.a-b.a)*.5);
            b=mix(b,g,mk);
            n1=mix(n1,n3,mk);
          }
        }
        // rubble and gravel in patches
        b=mix(b,vec4(mix(vec3(1.),b.rgb,.22)*.62,.62),urb*(1.-veg));
        n1*=mix(1.,.12,urb); // tarmac and yards in the valley, not scree
        float k=smoothstep(-.12,.12,(w-.5)*1.3+(b.a-a.a)*.55);
        a=mix(a,b,k);
        n0=mix(n0,n1,k);
      }
      if(pathK>.01) {
        vec2 n2;
        vec4 c=det(uv*1.1,4.,far*.6,n2);
        float k=smoothstep(.2,.7,pathK+(c.a-.5)*.4);
        a=mix(a,c,k);
        n0=mix(n0,n2,k);
        float l=dot(alb,vec3(.27,.63,.10));
        alb=mix(alb,mix(vec3(l),vec3(.17,.145,.115),.62)*1.15,k*.85);
      }
      float amt=near*mix(1.,.55,far);
      alb*=mix(vec3(1.),a.rgb*mix(.72,1.12,smoothstep(.0,.7,a.a)),amt);
      gn=normalize(gn+vec3(n0.x,0.,-n0.y)*.62*amt*mix(1.,.6,veg*(1.-pathK)));
      ao*=mix(1.,.62+.38*smoothstep(.05,.55,a.a),amt*.8);
      alb*=mix(1.,.90+.2*vnoise(p.xz*.031),near);
    }
    if(crag>.01) cliff(alb,gn,ao,n,p,d,crag*mix(1.,.7,veg));
    float nl=dot(gn,uSunDir), wrap=veg*(1.-pathK)*.22, sun=max((nl+wrap)/(1.+wrap),0.);
    sun*=smoothstep(-.12,.10,dot(n,uSunDir));
    if(sun>0.) sun*=terrainSun(p);
    if(sun>0.) sun*=cloudSun(p);
    if(sun>0.) sun*=nearSun(p,n);
    vec3 land=alb*(uSunE*sun+skyLight(gn,mix(.32,1.,ao)));
    land+=alb*uSunE*sun*veg*.35*pow(max(dot(-V,uSunDir),0.),3.);
    if(uLampP.w>0.) {
      vec3 q=uLampP.xyz-p;
      float r=length(q.xz);
      land+=alb*vec3(1.,.52,.20)*uLampP.w*exp(-max(r-7.,0.)*.16)*(.45+.55*max(dot(gn,normalize(q)),0.));
    }
    // light from the hut windows
    float fw0=fwidth(sdf);
    if(sdf<-.6-fw0) return land;
    float jag=(vnoise(p.xz*1.3)-.5)*.5, dep=sdf+jag*.6, fw=clamp(fwidth(sdf)*.7,.08,40.), wet=smoothstep(-.6-fw,.05,dep), inW=smoothstep(-fw,fw,dep);
    land*=mix(1.,.55,wet);
    if(inW<=0.) return land;
    float rough, glint;
    vec3 wn=ripple(p.xz,d,V,rough,glint);
    float cv=max(dot(wn,V),.02), F=.02+.98*pow(1.-cv,5.);
    vec3 R=reflect(-V,wn);
    R.y=max(R.y,.012);
    R=normalize(R);
    float lt=1.-exp(-max(dep,0.)/3.2), dk=1.-exp(-max(dep,0.)/15.);
    float ws=terrainSun(p)*cloudSun(p);
    vec3 light=uSunE*max(uSunDir.y,0.)*ws+skyLight(vec3(0.,1.,0.),1.);
    vec3 seen=clamp((wide_-vec3(.008,.007,.006))*vec3(.62,.60,.56),vec3(.0030,.0085,.0100),vec3(.20)), bed=raw*.55*vec3(.75,.95,.88), body=mix(vec3(dot(seen,vec3(.3,.6,.1))),seen,.8)*mix(1.15,.92,dk); // what the picture shows minus the sky it mirrored
    vec3 col=mix(bed*exp(-max(dep,0.)*vec3(.55,.22,.25)),body,lt)*light;
    float a2=.0009+glint*glint*2.+.0000004*d;
    vec3 Hh=normalize(V+uSunDir);
    float nh=max(dot(wn,Hh),0.), D=a2/(3.1416*pow(nh*nh*(a2-1.)+1.,2.));
    float spec=D*.25/max(cv,.12)*(.02+.98*pow(1.-max(dot(Hh,V),0.),5.));
    vec3 mr=mirror(p,R,rough,1.);
    if(rough>.012) {
      for(int i=0;i<3;i++) mr+=mirror(p,normalize(vec3(R.x,max(.012,R.y+rough*(float(i)*.95-.75)*1.5),R.z)),rough,2.6);
      mr*=.25;
    }
    // waves too small to see smear the picture upwards
    col=mix(col,mr,F)+uSunE*min(spec*ws*max(uSunDir.y,0.)*.9,2.2);
    return mix(land,col,inW);
  }
`;
