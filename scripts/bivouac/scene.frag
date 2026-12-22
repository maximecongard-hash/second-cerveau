#version 300 es
precision highp float;
out vec4 O;
uniform vec2 R; uniform vec2 J; uniform float W; uniform int SC; uniform float SEED,WIDE,TT; uniform vec2 OFF; uniform int FL;
// W: 1 belle semaine, 0 mauvaise. SC 0 : lac au crépuscule ; SC 1 : nuit étoilée en altitude
#define PI 3.14159265
float h1(vec2 p){uvec2 q=uvec2(ivec2(floor(p*8.+.5)))*uvec2(1597334673u,3812015801u);uint n=(q.x^q.y)*1597334673u;n^=n>>15;n*=2246822519u;n^=n>>13;return float(n>>8)/16777216.;}
float h3(vec3 p){uvec3 q=uvec3(ivec3(floor(p+.5)))*uvec3(1597334673u,3812015801u,2798796415u);uint n=(q.x^q.y^q.z)*1597334673u;n^=n>>15;n*=2246822519u;n^=n>>13;return float(n>>8)/16777216.;}
vec3 nd(vec2 x){vec2 i=floor(x),f=fract(x),u=f*f*f*(f*(f*6.-15.)+10.),du=30.*f*f*(f*(f-2.)+1.);
 float a=h1(i),b=h1(i+vec2(1,0)),c=h1(i+vec2(0,1)),d=h1(i+1.);
 return vec3(a+(b-a)*u.x+(c-a)*u.y+(a-b-c+d)*u.x*u.y,du*(vec2(b-a,c-a)+(a-b-c+d)*u.yx));}
float n2(vec2 p){return nd(p).x;}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<6;i++){s+=a*n2(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return s;}
const mat2 M=mat2(.8,-.6,.6,.8);
// Montagnes érodées
float terr(vec2 p,int o){vec2 q=p*.0042+vec2(3.1,7.4);float a=0.,b=1.;vec2 d=vec2(0);
 for(int i=0;i<o;i++){vec3 n=nd(q);d+=n.yz;a+=b*n.x/(1.+dot(d,d));b*=.5;q=M*q*2.;}
 return a;}
float mh(vec2 p,int o){
 float e=smoothstep(70.,430.,p.y);
 float pk=SC==0? 235.*exp(-pow((p.x-52.)/88.,2.))*exp(-pow((p.y-470.)/150.,2.))+95.*exp(-pow((p.x+120.)/90.,2.))*exp(-pow((p.y-420.)/130.,2.))
               : 250.*exp(-pow((p.x+48.)/80.,2.))*exp(-pow((p.y-480.)/150.,2.))+95.*exp(-pow((p.x-130.)/90.,2.))*exp(-pow((p.y-430.)/130.,2.));
 return e*(terr(p,o)*105.-32.)+pk*(.45+.75*terr(p*1.3+40.,o))-7.*(1.-e);}
// Sol proche
float gnd(vec2 p){
 float shore=SC==0? 11.5+3.*WIDE+1.6*sin(p.x*.35+1.)+1.2*n2(p*.5) : 60.;
 float g=.35*fbm(p*.45)+.07*fbm(p*2.6)+.018*n2(p*14.);
 g=mix(g,.17,WIDE*max(smoothstep(2.4,1.3,length(p-vec2(-4.94,6.9))),smoothstep(2.2,1.1,length(p-vec2(7.59,5.5)))));
 if(SC==0)return g-.12-smoothstep(shore-4.5,shore+2.5,p.y)*1.7;
 return g-.1+.5*smoothstep(7.,16.,p.y)*n2(p*.2)-pow(max(p.y-13.,0.),1.4)*.22;}
const float WL=-.62;
vec3 TP(){return SC==0?vec3(mix(-1.35,-4.94,WIDE),.08,6.9):mix(vec3(1.25,.1,7.4),vec3(-4.94,.08,6.9),WIDE);}
vec3 FP(){return SC==0?vec3(mix(1.12,7.59,WIDE),.12,5.5):mix(vec3(-1.05,.12,5.7),vec3(7.59,.12,5.5),WIDE);}
float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
float cap(vec3 p,vec3 a,vec3 b,float r){vec3 q=p-a,c=b-a;return length(q-c*clamp(dot(q,c)/dot(c,c),0.,1.))-r;}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
vec3 tl(vec3 p){p-=TP();p.xz=rot(SC==0||WIDE>.5?.55:-.5)*p.xz;return p;}
// Tente dôme : ellipsoïde à arceaux, toile tendue
float tentD(vec3 p){vec3 q=tl(p);
 float sag=(1.-smoothstep(.1,.35,W))*.38; q.y/=1.-sag*smoothstep(-.8,.9,q.x+.3*sin(q.z*3.));
 vec3 r=vec3(1.18,1.02,.98);
 float a=atan(q.z,q.x); float f=.045*pow(abs(sin(a*2.)),.8)*smoothstep(1.05,.2,q.y);
 float w=.012*sin(q.y*16.+3.*sin(a*3.))*(1.-W);
 float k0=length(q/(r-f)),k1=length(q/(r*r));
 return max(k0*(k0-1.)/k1+w,-q.y-.15)*.8;}
float poles(vec3 p){vec3 q=tl(p);if(W<.3)return 9.;vec3 r=vec3(1.18,1.02,.98)+.012;
 float s=(length(q/r)-1.)*.95;vec2 u=normalize(vec2(1.,.83));
 float a=abs(dot(q.xz,vec2(-u.y,u.x))),b=abs(dot(q.xz,vec2(u.y,u.x)));
 return max(length(vec2(s,min(a,b)))-.014,-q.y);}
float rocks(vec3 p){vec3 f=p-FP();float d=9.;float a=atan(f.z,f.x);float n=11.;float k=floor(a/(2.*PI)*n+.5);
 for(int j=-1;j<2;j++){float kk=mod(k+float(j),n);float g=kk/n*2.*PI;vec3 c=vec3(cos(g)*.5,-.02,sin(g)*.5);
 vec3 q=f-c;q.xz=rot(kk*2.3)*q.xz;float s=.85+.35*h1(vec2(kk,3.));vec3 r=vec3(.15,.105,.12)*s;float kq=length(q/r);d=min(d,(kq-1.)*.09);}
 d+=.012*n3(p*22.)+.02*n3(p*8.)-.015;return d*.85;}
float logs(vec3 p){vec3 f=p-FP();float d=cap(f,vec3(-.36,.02,-.1),vec3(.25,.2,.08),.052);
 d=min(d,cap(f,vec3(.36,.02,-.12),vec3(-.2,.22,.06),.047));d=min(d,cap(f,vec3(.05,.02,.36),vec3(-.02,.25,-.1),.05));
 d=min(d,cap(f,vec3(-.1,.03,-.36),vec3(.06,.2,.15),.043));
 return d+.007*n3(p*vec3(40.,40.,40.));}
// Bûche pour s'asseoir : cylindre scié, écorce rainurée. bark : x relief de l'écorce, y rayon, z distance au bout scié
vec3 bark(vec3 p){vec3 f=p-FP();vec3 a=SC==0?vec3(.1,.08,1.35):vec3(-1.1,.08,1.0),b=SC==0?vec3(1.5,.1,.75):vec3(.45,.08,1.45);
 vec3 q=f-a,u=normalize(b-a);float l=length(b-a),s=dot(q,u);vec3 v=q-u*s;float r=length(v),g=atan(v.y,dot(v,cross(u,vec3(0,1,0))));
 float w=g*7.+1.6*n2(vec2(s*3.,g*2.+9.));
 float k=.62*n2(vec2(w,s*2.6))+.38*n2(vec2(w*2.7+5.,s*8.));
 return vec3(smoothstep(.2,.75,k),r,abs(s-l*.5)-l*.5);}
float seat(vec3 p){vec3 f=p-FP();if(length(f-vec3(SC==0?.8:-.3,.1,1.1))>1.5)return length(f-vec3(SC==0?.8:-.3,.1,1.1))-1.1;
 vec3 k=bark(p);return max(k.y-.135-.03*k.x,k.z)*.7;}
// Sapins : cônes à branches dentelées
float pineD(vec3 p,float h,float s){float y=p.y/h;if(y>1.05)return (p.y-h)*.9;
 float r=length(p.xz),a=atan(p.z,p.x);
 float trunk=max(r-.02*h*max(1.-y*1.05,0.),abs(p.y-h*.4)-h*.5);
 float t=y*17.+.7*sin(a*3.+s)+.5*sin(a*7.+s*2.+y*20.);float l=fract(t);
 float br=.5+.5*sin(a*(9.+floor(mod(t*3.,4.)))+floor(t)*2.4+s);
 float R0=h*.21*pow(max(1.-y,0.),1.02)*smoothstep(.06,.2,y);
 float w=R0*(.32+.68*(1.-l))*(.55+.45*br)*(.82+.36*n2(vec2(a*2.+s,y*9.)));
 float fo=(r-w)*.42;fo=max(fo,-(y-.08)*h*.5);fo=max(fo,(p.y-h*.95)*.8);
 return min(trunk,fo+.02*h*.12*n3(p*26./h*4.));}
float pines(vec3 p){float d=1e3;
 for(int i=0;i<9;i++){float k=float(i);vec3 c;float h;
  if(SC==0){ if(i==0){c=vec3(-3.4,0,9.6);h=6.6;}else if(i==1){c=vec3(-4.7,0,8.7);h=7.9;}else if(i==2){c=vec3(-2.55,0,11.);h=4.3;}else if(i==3){c=vec3(4.,0,9.4);h=5.6;}else if(i==4){c=vec3(5.2,0,10.6);h=8.2;}else if(i==5){c=vec3(-6.3,0,11.);h=9.;}else if(i==6){c=vec3(3.2,0,11.3);h=3.;}else if(i==7){c=vec3(7.,0,12.);h=9.;}else {c=vec3(-8.,0,12.);h=8.5;}}
  else { if(i==0){c=vec3(3.6,0,9.8);h=6.3;}else if(i==1){c=vec3(4.9,0,9.);h=8.;}else if(i==2){c=vec3(-3.9,0,10.4);h=5.2;}else if(i==3){c=vec3(2.7,0,11.6);h=3.6;}else if(i==4){c=vec3(-5.,0,9.6);h=7.6;}else if(i==5){c=vec3(-2.9,0,12.);h=2.8;}else if(i==6){c=vec3(6.6,0,11.);h=9.;}else if(i==7){c=vec3(-6.8,0,11.4);h=8.6;}else {c=vec3(8.4,0,12.6);h=9.;}}
  c.x*=1.+.9*WIDE;c.y=gnd(c.xz)-.1;vec3 q=p-c;
  float bd=length(q.xz)-h*.24;if(bd>.6){d=min(d,bd*.8);continue;}
  d=min(d,pineD(q,h,k*1.7));}
 return d;}
vec2 map(vec3 p){vec2 r=vec2((p.y-gnd(p.xz))*.75,1.);
 float d;
 if(p.z<14.){d=tentD(p);if(d<r.x)r=vec2(d,2.);d=poles(p);if(d<r.x)r=vec2(d,7.);
 d=rocks(p);if(d<r.x)r=vec2(d,3.);d=logs(p);if(d<r.x)r=vec2(d,4.);d=seat(p);if(d<r.x)r=vec2(d,5.);}
 d=pines(p);if(d<r.x)r=vec2(d,6.);
 return r;}
vec3 nor(vec3 p,float e){vec2 k=vec2(1,-1);return normalize(k.xyy*map(p+k.xyy*e).x+k.yyx*map(p+k.yyx*e).x+k.yxy*map(p+k.yxy*e).x+k.xxx*map(p+k.xxx*e).x);}
float shadow(vec3 o,vec3 d,float mx){float t=.05,s=1.;for(int i=0;i<34;i++){float h=map(o+d*t).x;s=min(s,9.*h/t);t+=clamp(h,.03,.4);if(s<.01||t>mx)break;}return clamp(s,0.,1.);}
float ao(vec3 p,vec3 n){float a=0.,k=1.;for(int i=1;i<6;i++){float h=.05*float(i*i)*.5+.02;a+=(h-map(p+n*h).x)*k;k*=.7;}return clamp(1.-1.6*a,0.,1.);}
vec3 SD(){return normalize(SC==0?vec3(-.42,.075,1.):vec3(.7,.5,-.35));} // soleil couché derrière / lune
float fire1(){return smoothstep(.12,.9,W);}
// Ciel
vec3 sky(vec3 rd){float y=max(rd.y,0.);vec3 c;vec3 sd=SD();float s=max(dot(rd,sd),0.);
 if(SC==0){
  vec3 g=mix(vec3(1.1,.40,.13),vec3(.55,.19,.22),smoothstep(0.,.17,y));g=mix(g,vec3(.15,.10,.25),smoothstep(.1,.36,y));g=mix(g,vec3(.028,.042,.13),smoothstep(.28,.8,y));
  g+=vec3(1.3,.55,.18)*pow(s,10.)*.55+vec3(1.4,.8,.35)*pow(s,70.)*.6;
  vec3 b=mix(vec3(.12,.14,.17),vec3(.035,.042,.058),smoothstep(0.,.6,y));
  c=mix(b,g,smoothstep(.1,.85,W));
 } else {
  vec3 g=mix(vec3(.075,.115,.19),vec3(.014,.027,.066),smoothstep(0.,.35,y));g=mix(g,vec3(.005,.009,.03),smoothstep(.3,.9,y));
  g+=vec3(.32,.17,.08)*exp(-y*13.)*(.5+.5*exp(-pow((rd.x-.2)*2.,2.)));
  vec3 b=mix(vec3(.1,.115,.14),vec3(.03,.036,.05),smoothstep(0.,.6,y));
  c=mix(b,g,smoothstep(.1,.85,W));}
 float clr=smoothstep(.35,.95,W);
 // Etoiles
 float st=SC==0?.5*smoothstep(.38,.85,y):1.;
 vec2 u=vec2(atan(rd.x,rd.z),asin(clamp(rd.y,-1.,1.)));
 for(int L=0;L<4;L++){float sc=60.+float(L)*62.;vec2 g=u*sc,i=floor(g),f=fract(g)-.5;float r=h1(i+float(L)*17.);
  float th=L==0?.982:.93;if(r>th){vec2 o=(vec2(h1(i+3.),h1(i+7.))-.5)*.7;float m=pow((r-th)/(1.-th),5.)*1.5+.05;
  float d=length(f-o)/sc;float px=mix(1.25,.83,WIDE)/R.y;vec3 tc=mix(vec3(1.,.82,.65),vec3(.7,.83,1.),h1(i+11.));
  c+=tc*m*exp(-d*d/(px*px*(L==0?.75:.4)))*st*clr*(L==0?1.6:.85)*smoothstep(.02,.2,y);}}
 if(SC==1){ // Voie lactée
  vec3 ax=normalize(vec3(.86,-.34,.02));float b=dot(rd,ax);float al=dot(rd,normalize(cross(ax,vec3(0,0,1))));
  vec2 q=vec2(al*3.,b*5.);float wv=.16*(fbm(q*1.5)-.5);float bb=b+wv;
  float band=exp(-bb*bb*20.),core=exp(-bb*bb*85.);
  float cl=fbm(q*2.3+4.),du=smoothstep(.42,.72,fbm(vec2(al*5.,b*13.)+fbm(q*3.)*1.3+9.));
  float v=(band*.42*cl+core*.62*(.35+cl))*(1.-.93*du*exp(-bb*bb*60.));
  vec3 mc=mix(vec3(.36,.44,.76),vec3(1.,.77,.6),core*.85);
  c+=mc*v*.25*clr*smoothstep(.0,.3,y);
  vec2 sg=u*620.;float rr=h1(floor(sg));c+=vec3(.85,.9,1.)*step(1.-.05*band*(1.-.7*du),rr)*h1(floor(sg)+5.)*.35*clr*band;
 }
 // Nuages
 if(rd.y>.01){vec2 q=rd.xz/(rd.y+.13);
  float f=fbm(q*vec2(.55,1.15)+vec2(2.3,SC==0?1.1:5.)+.5*fbm(q*.9));
  float cov=mix(.24,SC==0?.47:.56,smoothstep(.05,.8,W))+(SC==1?.12*W:0.);
  float d=smoothstep(cov,cov+mix(.42,.3,W),f);float f2=fbm(q*vec2(.55,1.15)+vec2(2.3,SC==0?1.1:5.)+.5*fbm(q*.9)+sd.xz*vec2(-.1,.16));
  float lit=clamp(.5+2.6*(f-f2),0.,1.);
  vec3 bad=mix(vec3(.022,.026,.036),vec3(.15,.17,.205),lit*(1.-.55*smoothstep(.0,.6,y)));
  vec3 gd=SC==0?mix(vec3(.27,.13,.22),vec3(1.45,.56,.32),lit*.8+.5*pow(s,5.))*mix(1.,.45,smoothstep(.12,.6,y)):vec3(.035,.045,.075)+vec3(.05,.055,.07)*lit;
  c=mix(c,mix(bad,gd,smoothstep(.12,.8,W)),d*mix(.96,SC==0?.72:.5,W)*smoothstep(.01,.09,rd.y));}
 return c;}
vec3 amb(){return SC==0?mix(vec3(.055,.066,.088),vec3(.095,.085,.165),W):mix(vec3(.05,.06,.078),vec3(.035,.05,.095),W);}
vec3 fogc(vec3 rd){return SC==0?mix(vec3(.085,.10,.125),mix(vec3(.24,.145,.23),vec3(.72,.29,.15),pow(max(dot(rd,SD()),0.),6.)),smoothstep(.1,.85,W)):mix(vec3(.055,.068,.09),vec3(.055,.085,.15),smoothstep(.1,.85,W));}
bool mtn(vec3 ro,vec3 rd,out vec3 col){
 float t=60.,dt=1.;float pt=t;bool hit=false;
 for(int i=0;i<230;i++){vec3 p=ro+rd*t;float h=p.y-mh(p.xz,9);if(h<.0012*t){hit=true;break;}if(t>760.||p.y>380.)break;pt=t;t+=max(.34*h,.12+.0009*t);}
 if(!hit)return false;
 vec3 p=ro+rd*t;float e=.0011*t+.05;
 vec3 n=normalize(vec3(mh(p.xz-vec2(e,0),13)-mh(p.xz+vec2(e,0),13),2.*e,mh(p.xz-vec2(0,e),13)-mh(p.xz+vec2(0,e),13)));
 float r=fbm(p.xz*.12)+.4*n2(p.xz*.9);
 vec3 a=mix(vec3(.075,.068,.066),vec3(.15,.135,.125),r);
 float slo=smoothstep(.42,.72,n.y+.16*(fbm(p.xz*.09)-.5));
 float line=mix(18.,SC==0?46.:38.,W);
 float sn=slo*smoothstep(line,line+45.,p.y+30.*(fbm(p.xz*.03)-.5));
 float fo=smoothstep(34.,12.,p.y+14.*(r-.5))*smoothstep(.35,.6,n.y);
 a=mix(a,vec3(.022,.034,.026)*(0.6+.9*n2(p.xz*1.7)),fo);
 a=mix(a,vec3(.72,.76,.84),sn);
 vec3 L=SC==0?normalize(vec3(-.75,.3,-.45)):SD();
 float df=clamp(dot(n,L),0.,1.);float sh=1.;float st=4.;for(int i=0;i<26;i++){vec3 q=p+L*st;float h=q.y-mh(q.xz,6);sh=min(sh,10.*h/st+.35);st+=clamp(h,3.,22.);if(sh<0.)break;}sh=clamp(sh,0.,1.);
 vec3 lc=SC==0?vec3(2.5,.85,.48)*smoothstep(25.,120.,p.y)*W:vec3(.40,.5,.72)*(.25+.75*W);
 col=a*(amb()*2.1*(.55+.45*n.y)+lc*df*sh);
 float fg=1.-exp(-pow(t*mix(.0034,SC==0?.00135:.0014,smoothstep(0.,.8,W)),1.25));fg=max(fg,(1.-exp(-t*.006))*exp(-max(p.y,0.)*mix(.018,.05,W))*.9);
 col=mix(col,fogc(rd),clamp(fg,0.,1.));return true;}
// Rideau d'arbres sur la rive opposée
bool far(vec3 ro,vec3 rd,out vec3 col){bool h=false;float bd=0.;
 for(int k=0;k<4;k++){float z=SC==0?46.+float(k)*9.:36.+float(k)*13.;float t=(z-ro.z)/rd.z;vec3 p=ro+rd*t;float b=SC==0?WL+float(k)*.7:-4.4+float(k)*1.1+2.*n2(vec2(p.x*.08,float(k)));
  float w=1.25+.2*float(k);float m=-9.;for(int j=0;j<2;j++){float x=p.x/w+float(j)*.5+float(k)*.37;float i=floor(x),f=fract(x)-.5;float hh=(2.4+3.6*pow(h1(vec2(i,float(k*2+j))),1.3))*(.75+.5*n2(vec2(p.x*.07,float(k)+3.)));
   float y=(p.y-b)/hh;float pr=(1.-y)*.52*(.62+.38*fract(-y*8.+h1(vec2(i,9.))))*(.8+.4*n2(vec2(p.x*9.,p.y*9.)));m=max(m,step(abs(f+(h1(vec2(i,4.))-.5)*.2),pr)*step(y,1.));}
  if(m>.5||p.y<b+.5){vec3 a=vec3(.012,.019,.017)*(1.+n2(p.xy*4.));col=a+amb()*.05;float fg=mix(.42,.14,smoothstep(0.,.8,W))+float(k)*.075;fg+=.35*exp(-max(p.y-b,0.)*.7)*(SC==0?1.:.7);col=mix(col,fogc(rd)*mix(.9,.62,W),clamp(fg,0.,.93));return true;}}
 return false;}
vec3 bg(vec3 ro,vec3 rd){vec3 c;if(rd.z>.05&&far(ro,rd,c))return c;if(rd.z>.05&&mtn(ro,rd,c))return c;return sky(rd);}
vec3 shade(vec3 ro,vec3 rd,float t,float m){
 vec3 p=ro+rd*t;vec3 n=nor(p,.0012*t+.0008);vec3 a;float rough=1.;vec3 em=vec3(0);float ff=fire1();
 float nz=fbm(p.xz*3.);
 if(m<1.5){a=mix(vec3(.085,.062,.043),vec3(.15,.12,.09),nz);float gr=smoothstep(.42,.62,fbm(p.xz*.9+5.));
   a=mix(a,mix(vec3(.055,.07,.028),vec3(.13,.125,.05),n2(p.xz*31.)),gr*.85);
   float peb=smoothstep(.86,.93,n2(p.xz*9.))*.7;a=mix(a,vec3(.2,.19,.18)*(0.6+.6*n2(p.xz*60.)),peb*(1.-gr));
   n=normalize(n+.55*vec3(n2(p.xz*38.)-.5,0.,n2(p.xz*38.+9.)-.5)+.45*vec3(n2(p.xz*90.)-.5,0.,n2(p.xz*90.+4.)-.5));
   if(SC==1||W<.3){float s=smoothstep(.5,.62,fbm(p.xz*.7+2.)+(W<.3?.02:-.04))*smoothstep(5.5,8.,length(p-FP())+3.*(1.-W)+2.);a=mix(a,vec3(.55,.6,.68),s*.75);}
   a*=mix(1.,.25,ff*smoothstep(.55,.2,length(p.xz-FP().xz))); a=mix(a,vec3(.13),(1.-ff)*smoothstep(.45,.2,length(p.xz-FP().xz)));}
 else if(m<2.5){vec3 q=tl(p);float an=atan(q.z,q.x);a=mix(vec3(.26,.24,.22),vec3(.86,.33,.075),smoothstep(.1,.75,W));
   a=mix(a,a*.42,smoothstep(.2,.17,q.y));
   float dw=(SC==0?1.:-1.);vec3 dn=normalize(vec3(.0,0.,-1.));float dx=q.x/.52,dy=(q.y-.02)/.78;float door=q.z<0.?length(vec2(dx,dy)):9.;
   float zip=smoothstep(.035,.012,abs(door-1.));
   float gl=smoothstep(.42,.85,W);float lamp=.42+.75*exp(-3.2*dot(q-vec3(.1,.5,0.),q-vec3(.1,.5,0.))*.55);
   em=vec3(.80,.215,.03)*gl*lamp*(.8+.2*n2(vec2(an*5.,q.y*4.)));
   if(door<1.&&q.y>.0){float mesh=.86+.14*sin(q.x*260.)*sin(q.y*260.);vec3 inn=vec3(1.25,.56,.15)*(.42+.8*exp(-3.*length(q.xy-vec2(.06,.5))))*mesh;inn*=mix(1.,.45,smoothstep(.22,.12,q.y+.05*sin(q.x*9.)));em=mix(vec3(0),inn,gl);a*=.35;}
   em*=1.-.75*zip;a*=1.-.5*zip;float seam=smoothstep(.02,.0,abs(fract(an/(PI/2.)+.5)-.5)*.5);em*=1.-.35*seam;
   em*=smoothstep(-.02,.15,q.y);}
 else if(m<3.5){a=vec3(.2,.185,.175)*(.5+.8*n3(p*17.));}
 else if(m<4.5){float c=n3(p*30.);a=mix(vec3(.1,.06,.035),vec3(.015),.45+.55*c);vec3 f=p-FP();em=vec3(2.4,.55,.08)*pow(n3(p*19.+3.),3.)*2.2*ff*smoothstep(.42,.05,length(f-vec3(0,.12,0)));if(W<.3)a=mix(a,vec3(.2),.4*c);}
 else if(m<5.5){vec3 k=bark(p);a=mix(vec3(.018,.012,.009),vec3(.085,.056,.038),k.x)*(.7+.6*n3(p*70.));
   if(k.z>-.006&&k.y<.142)a=vec3(.13,.085,.05)*(.72+.28*sin(k.y*230.+2.*n3(p*20.)));}
 else if(m<6.5){a=mix(vec3(.018,.036,.02),vec3(.045,.07,.034),n3(p*9.));a=mix(a,vec3(.06,.042,.03),smoothstep(.14,.03,p.y/7.)*.4);if(SC==1||W<.35)a=mix(a,vec3(.5,.55,.62),smoothstep(.35,.8,n.y)*.55*n3(p*4.));}
 else {a=vec3(.12);}
 float oc=ao(p,n);vec3 c=em;
 c+=a*amb()*2.3*(.55+.45*n.y)*oc;
 vec3 sl=SC==0?normalize(vec3(-.42,.35,1.)):SD();vec3 sc=SC==0?vec3(.34,.16,.13)*W:vec3(.22,.29,.45)*(.2+.8*W);
 c+=a*sc*max(dot(n,sl),0.)*(SC==0?oc:shadow(p+n*.01,sl,9.));
 if(ff>0.){vec3 fl=FP()+vec3(0,.42,0);vec3 v=fl-p;float d2=dot(v,v),d=sqrt(d2);v/=d;
  float dl=max(dot(n,v),0.)*.85+.15*max(.5+.5*dot(n,v),0.);if(m>5.5)dl=.35+.65*dl;
  float s=1.;if(d>.55&&m!=4.)s=mix(.12,1.,shadow(p+n*.02,v,d-.4));
  c+=a*vec3(7.5,2.75,.72)*ff*dl*s/(d2+.22)*1.35;}
 if(W>.45){vec3 v=TP()+vec3(0,.55,0)-p;float d2=dot(v,v);if(m!=2.)c+=a*vec3(2.2,1.,.32)*smoothstep(.45,.9,W)*max(dot(n,normalize(v))*.6+.4,0.)/(d2+.5)*.8;}
 c=mix(c,fogc(rd),1.-exp(-t*mix(.014,.004,smoothstep(0.,.7,W))));
 return c;}
bool march(vec3 ro,vec3 rd,float mx,out float t,out float m){t=.6;m=0.;for(int i=0;i<230;i++){vec2 r=map(ro+rd*t);if(r.x<.0007*t){m=r.y;return true;}t+=r.x*.8;if(t>mx)break;}return false;}
// Flammes volumétriques
vec4 flames(vec3 ro,vec3 rd,float mx){float ff=fire1();if(ff<=0.)return vec4(0);vec3 f=FP();vec3 o=ro-f;float b=dot(o.xz,rd.xz)/dot(rd.xz,rd.xz);float tc=-b;
 vec3 q=o+rd*tc;if(length(q.xz)>.75||q.y<-.3||q.y>2.2)return vec4(0);
 vec3 c=vec3(0);float T=0.;float ds=1.3/44.;float H=.4+.8*ff;
 for(int i=0;i<44;i++){float t=tc-.65+ds*(float(i)+h1(gl_FragCoord.xy+SEED));if(t>mx)break;vec3 p=o+rd*t;float y=p.y/H;if(y<.0||y>1.35)continue;
  vec3 w=vec3(p.x*4.2,p.y*2.1-TT*2.6,p.z*4.2);float n=n3(w)*.6+n3(w*2.1+3.)*.3+n3(w*4.3)*.15;
  p.x+=(n-.5)*.42*y;p.z+=(n3(w+20.)-.5)*.35*y;
  float r=length(p.xz);float tong=.33*sqrt(clamp(y*5.+.25,0.,1.))*pow(max(1.-y*.80,0.),.95)*(.62+.8*n3(vec3(p.x*7.,p.y*1.2-TT*1.9,p.z*7.)));
  float d=smoothstep(0.,.10,tong-r)*smoothstep(.22,.55,n+.32*(1.-y));
  float ht=clamp((tong-r)*6.+.32-.30*y,0.,1.);
  c+=mix(vec3(1.5,.24,.02),mix(vec3(2.4,.92,.16),vec3(2.6,1.9,.85),smoothstep(.45,1.,ht)),smoothstep(.05,.55,ht))*d*ds*5.2*ff;T+=d*ds*3.;}
 return vec4(c,clamp(T,0.,1.));}
void main(){
 vec2 fc=gl_FragCoord.xy+OFF+J;vec2 uv=(fc-.5*R)/R.x*mix(1.,2.1,WIDE); // largeur = 1
 vec3 ro=vec3(0.,1.62,mix(-1.2,-4.5,WIDE)); /* en large, recul : la tente tient dans la marge */vec3 rd=normalize(vec3(uv.x*.86,uv.y*.86+.0,1.));
 // Horizon placé vers le bas : objectif décentré
 rd=normalize(vec3(uv.x*.86,(uv.y+mix(.36,.18,WIDE))*.86,1.));
 if(FL==1){vec4 q=flames(ro,rd,1e4);O=vec4(q.rgb,1.);return;}
 float t,m;vec3 c;bool h=march(ro,rd,26.,t,m);
 float tw=SC==0&&rd.y<0.?(WL-ro.y)/rd.y:1e5;
 if(h&&t<tw){c=shade(ro,rd,t,m);}
 else if(SC==0&&rd.y<0.&&tw<400.){vec3 p=ro+rd*tw;float k=mix(3.2,1.,W);
  vec2 q=p.xz*vec2(1.1,2.6);vec3 n=normalize(vec3((fbm(q+3.)-.5)*.055*k,1.,(fbm(q+11.)-.5)*.10*k));vec3 r=reflect(rd,n);r.y=abs(r.y)+.002;
  float fr=.04+.96*pow(1.-max(dot(-rd,n),0.),5.);vec3 rc;float t2,m2;if(march(p+vec3(0,.02,0),r,20.,t2,m2))rc=shade(p,r,t2,m2);else rc=bg(p,r);
  c=mix(vec3(.012,.022,.032),rc,clamp(fr*1.15+.12,0.,1.));c=mix(c,fogc(rd),(1.-exp(-tw*mix(.03,.0045,smoothstep(0.,.8,W))))*.8);t=tw;}
 else {c=bg(ro,rd);t=1e4;}
 // Halo du feu et de la tente
 float ff=fire1();vec3 fv=FP()+vec3(0,.45,0)-ro;float da=length(cross(rd,fv));c+=vec3(1.,.36,.08)*ff*(.055/(da*da+.12)*.34);
 vec3 tv=TP()+vec3(0,.5,0)-ro;da=length(cross(rd,tv));c+=vec3(1.,.5,.15)*smoothstep(.45,.9,W)*.03/(da*da+.5);
 // Braises
 if(false)for(int i=0;i<34;i++){float k=float(i);float a=h1(vec2(k,2.));vec3 e=FP()+vec3((h1(vec2(k,5.))-.5)*(.3+1.1*a)+.3*a*sin(a*9.+k),.5+a*2.6,(h1(vec2(k,8.))-.5)*.7);vec3 v=e-ro;float d=length(cross(rd,v));float s=.0055*(1.-.55*a);c+=vec3(2.6,.95,.2)*exp(-d*d/(s*s))*(1.-a*.7)*ff*1.3;}
 // Fumée froide
 if(ff<.35){vec3 q=ro+rd*((FP().z-ro.z)/rd.z);vec2 s=q.xy-FP().xy;s.x-=.22*s.y*s.y*.6+.12*sin(s.y*3.);float w=.08+.2*s.y;float d=exp(-s.x*s.x/(w*w))*smoothstep(0.,.3,s.y)*smoothstep(3.,.6,s.y)*fbm(vec2(s.x*3.,s.y*1.8-4.));c=mix(c,vec3(.16,.17,.19),clamp(d*.75,0.,.6)*(1.-ff*2.));}
 // Pluie
 if(false){float a=0.;for(int L=0;L<3;L++){float sc=26.+float(L)*20.;vec2 q=uv*rot(.16)*vec2(sc,sc*.085);q.y+=h1(vec2(floor(q.x),float(L)))*9.;vec2 i=floor(q);float r=h1(i+float(L)*7.);float x=abs(fract(q.x)-.2-.6*h1(i+2.));a+=step(.45,r)*smoothstep(.035,.0,x)*smoothstep(0.,.35,fract(q.y))*smoothstep(.62,.35,fract(q.y))*(.55-.13*float(L));}c+=vec3(.3,.33,.37)*a*.2*(1.-W/.4);}
 O=vec4(max(c,0.),1.);}
