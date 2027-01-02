const e=e=>e*.8,t=e=>{let t=Math.min(1,Math.max(0,e));return t*t*t*(t*(t*6-15)+10)};function n(e,n){let r=e/11-n,i=Math.floor(r),a=r-i,o=t((a-.34)/.22)*(1-t((a-.66)/.3));return i&1?-o:o}function r(e,t,n,r,i,a,o,s){let c=Math.abs(i);if(c<1e-4)return e.x=t,e.y=n,e.z=r,e;let l=Math.sin(t*4.1+s*.21+a)*1.7+Math.cos(n*3.3-s*.17)*1.7,u=Math.cos(l),d=Math.sin(l);if(i>0){let i=1+.44*c*(.6+.4*o),s=Math.cos(.38*c),f=Math.sin(.38*c);e.x=(t*s-n*f)*i+u*.13*c,e.y=(t*f+n*s)*i+d*.13*c,e.z=r*i+Math.sin(l*1.3+a)*.1*c}else{let i=1-.58*c*(.55+.45*o),a=Math.cos(-1.05*c),s=Math.sin(-1.05*c);e.x=(t*a-n*s)*i+u*.035*c,e.y=(t*s+n*a)*i+d*.035*c,e.z=r*i}return e}const i=Math.PI*2,a=e=>e-Math.floor(e);function o(t,n,a,o,s){let{open:c,voice:l,out:u,spun:d}=s,{x:f,y:p,z:m}=n;if(n.kind===`dust`){let s=n.arm-a*.28;t.wave=Math.sin(n.far*10+a*7*(1-2*u))*l;let d=n.far*(1+.05*t.wave),h=.36*(1-c);f=Math.cos(s)*d,m=Math.sin(s)*d,p=n.high+.11*l*Math.sin(s*5+a*4.2)*Math.sin(s*2-a*1.7),r(t,f,p,m,o*.6,n.seed*i,n.seed,e(a)),f=t.x*Math.cos(h)-t.y*Math.sin(h),p=t.x*Math.sin(h)+t.y*Math.cos(h),m=t.z}else{let s=Math.sin(p*5.5+a*3.1)*Math.sin(f*4.5-a*2.3)*(1-u)+Math.sin((Math.abs(p)+.4*m)*8-a*7.5)*u;t.wave=s*l;let d=1+.018*Math.sin(a*1.3+p*3)+(.05+.11*s)*l;r(t,f,p,m,o,n.seed*i,n.seed,e(a));let h=n.arm-a*.7;f=t.x*d+(Math.cos(h)*n.far-t.x*d)*c,p=t.y*d+(n.high-t.y*d)*c,m=t.z*d+(Math.sin(h)*n.far-t.z*d)*c}let h=Math.cos(d),g=Math.sin(d),_=n.kind===`dust`?.86+.24*c:.38+.72*c,v=Math.cos(_),y=Math.sin(_),b=n.kind===`dust`?m:m*h-f*g;return n.kind!==`dust`&&(f=f*h+m*g),t.x=f,t.y=p*v-b*y,t.z=(p*y+b*v)*(n.kind===`dust`?.3:1),t}const s=[.3,.5,1],c=[.6,.42,1];function l(e,n){if(!(e>=0)||e>=1.6||!(n>0))return{front:0,amp:0};let r=e/1.6;return{front:.1+1.15*(1-(1-r)*(1-r)*(1-r)),amp:Math.min(1,n)*(1-t(r))}}function u(e,t,n){if(!(n>0))return 0;let r=e-t;return n*Math.exp(-r*r*36)}const d=[.29,.9,.91],f=[.46,.55,.64];function p(e,t,n=!1){if(!e.drift||n||!(e.depth>0))return[...e.base];let r=e.depth*(.5-.5*Math.cos(t/36*Math.PI*2));return e.base.map((t,n)=>t+(e.drift[n]-t)*r)}function m(e,t=d){let n=Math.max(0,Math.min(1,e)),r=t.map((e,t)=>e+(f[t]-e)*n),i=(1-n)*(1-Math.min(1,Math.max(0,(t[0]-t[2])*1.5)));return{tint:r,glow:1-.42*n,energyCap:1-.55*n,cool:i}}const h=(t,r)=>n(e(t),r),g={body:1100,dust:520,heart:90},_=`
struct U{time:f32,energy:f32,aspect:f32,scale:f32,tint:vec4f,clip:vec4f,feather:vec4f,mode:vec4f,pulse:vec4f,birth:vec4f};
@group(0)@binding(0)var<uniform>u:U;

fn sm(t:f32)->f32{let x=clamp(t,0.,1.);return x*x*x*(x*(x*6.-15.)+10.);}
fn cb(t:f32,g:f32)->f32{let c=t*0.8/11.-g;let i=floor(c);let h=c-i;let s=sm((h-.34)/.22)*(1.-sm((h-.66)/.3));return select(-s,s,fract(i*.5)<.25);}
fn bp(p:vec3f,b:f32,e:f32,t0:f32)->vec3f{let s=abs(b);if(s<.0001){return p;}let t=t0*0.8;let w=sin(p.x*4.1+t*.21+e*6.2831853)*1.7+cos(p.y*3.3-t*.17)*1.7;let f=vec2f(cos(w),sin(w));let o=b>0.;let k=select(1.-.58*s*(.55+.45*e),1.+.44*s*(.6+.4*e),o);let a=select(-1.05,.38,o)*s;let c=cos(a);let n=sin(a);return vec3f(vec2f(p.x*c-p.y*n,p.x*n+p.y*c)*k+f*select(.035,.13,o)*s,p.z*k+select(0.,sin(w*1.3+e*6.2831853)*.1*s,o));}
fn cz(t:f32)->f32{return 1.+.1*cb(t,-.03)+.018*sin(t*0.8*6.2831853/(11./3.));}

fn ps(k:u32,i:f32,n:f32,t:f32,br:f32,q:vec4f)->vec4f{
let e0=fract(i*.7548776662);let j1=i%251.;let j2=i%241.;let e1=fract(i*.569840291+j1*j1*.0618034);let e2=fract(i*.381966+j2*j2*.0437);
let o=q.x;let tl=select(.38+.72*o,.86+.24*o,k==1u);let up=cos(tl);let dn=sin(tl);var p:vec3f;var w:f32;
if(k==1u){
let v=i%6.<.5;let f=select(1.24+.42*e0+(e1-.5)*.24*(1.-.85*e0),1.2+.4*e1,v);
let a=select(floor(i%2.)*3.14159265+2.5*pow(e0,1.25)+(e2-.5)*.34,6.2831853*e0,v)-t*.28;
w=sin(f*10.+t*7.*(1.-2.*q.z))*q.y;
let r=f*(1.+.05*w);
p=bp(vec3f(cos(a)*r,(e2-.5)*.03+.11*q.y*sin(a*5.+t*4.2)*sin(a*2.-t*1.7),sin(a)*r),br*.6,e0,t);
let l=.36*(1.-o);p=vec3f(p.x*cos(l)-p.y*sin(l),p.x*sin(l)+p.y*cos(l),p.z);
}else{
let y=1.-2.*(i+.5)/n;let g=2.39996323*i;let h=k==2u;
let s=select(select(.95+.07*e1,.62+.3*e1,i%6.<.5),.02+.3*e1*e1,h);
let c=vec3f(vec2f(cos(g),sin(g))*sqrt(1.-y*y),y).xzy*s;
let f=select(.2+.95*pow(e1,.9),s,h);
let m=select(select(floor(i%2.)*3.14159265-2.2*log(f/.2)+(e0+e2-1.)*.8,6.2831853*e0,i%5.<.5),g,h)-t*.7;
let rp=sin(c.y*5.5+t*3.1)*sin(c.x*4.5-t*2.3)*(1.-q.z)+sin((abs(c.y)+.4*c.z)*8.-t*7.5)*q.z;
w=rp*q.y;
p=mix(bp(c,br,e0,t)*(1.+.018*sin(t*1.3+c.y*3.)+(.05+.11*rp)*q.y),vec3f(cos(m)*f,(e0-e2)*.1*(1.3-f),sin(m)*f),o);
let cs=cos(q.w);let sn=sin(q.w);p=vec3f(p.x*cs+p.z*sn,p.y,p.z*cs-p.x*sn);
}
return vec4f(p.x,p.y*up-p.z*dn,(p.y*dn+p.z*up)*select(1.,.3,k==1u),w);}

struct Out{@builtin(position)position:vec4f,@location(0)local:vec2f,@location(1)glow:f32,@location(2)color:vec3f};
@vertex
fn vs(@builtin(vertex_index)vertex:u32,@builtin(instance_index)instance:u32)->Out{
let k=select(select(2u,1u,instance<7400u),0u,instance<4700u);
let i=f32(instance)-select(select(7400.,4700.,k==1u),0.,k==0u);
let n=select(500.,4700.,k==0u);
let e0=fract(i*.7548776662);
let e1=fract(i*.569840291);
let y=1.-2.*(i+.5)/n;
let b=u.tint.w*cb(u.time,e0*.16+select(.04+(1.-y)*.07,.2,k==1u));
let q=ps(k,i,n,u.time,b,u.mode);
var p=q.xyz*0.62*mix(1.,cz(u.time),u.tint.w);
let v=.5+.5*sin(q.x*2.1+q.y*3.2+u.time*.33+1.7*sin(q.y*2.6-q.z*1.9+u.time*.21));
let star=step(.985,e0)*pow(.5+.5*sin(u.time*1.3+e0*900.),6.);
var br=mix(.55+.8*v*v,1.05,u.mode.x)+2.4*star;
var sb=1.+.7*star;
if(k==1u){br=.95+.9*v*v+.5*u.mode.y;sb=.9+.5*e1;}
if(k==2u){br=.7+.15*u.energy+.3*u.mode.y;sb=1.1;}
br*=(1.+1.5*q.w)*(1.-.26*abs(b));
let pr=length(p)-u.pulse.x;
let wv=u.pulse.y*exp(-pr*pr*36.);
p*=1.+.09*wv;
let dp=1./(2.2-p.z);
let cs=array<vec2f,4>(vec2f(-1.,-1.),vec2f(1.,-1.),vec2f(-1.,1.),vec2f(1.,1.));
let cn=cs[vertex];
let ow=fract(i*.6180339887+f32(k)*.37);
let asp=vec2f(u.aspect,1.);
let sk=mix(u.clip.xy,u.clip.zw,vec2f(fract(sin(i*12.9898)*4375.85),ow))*asp;
let tb=clamp((u.birth.x-.3*min(1.,length(sk)*.7)-.06*e1)/.64,0.,1.);
let lb=1.-(1.-tb*tb)*(1.-tb*tb);
let an=2.1*lb*(1.-lb);
let m=mix(sk,vec2f(p.x*dp,-p.y*dp)*${.95.toFixed(3)}*u.scale,lb);
let c=vec2f(m.x*cos(an)-m.y*sin(an),m.x*sin(an)+m.y*cos(an))/asp;
let ed=min(c-u.clip.xy,u.clip.zw-c)/u.feather.xy;
let fd=(1.-lb*smoothstep(.62,.97,length(c*asp)))*smoothstep(0.,1.,min(ed.x,ed.y));
let size=(.004+.0065*fract(i*.317))*(1.+u.energy*.5)*u.scale*sb*${.5.toFixed(3)}*(.35+.65*fd)*(.55+.45*lb);
let ro=fract(i*.1414213+.3);
let cool=mix(u.tint.rgb,select(vec3f(.6,.42,1.),vec3f(.3,.5,1.),ro<.92),.88*u.pulse.z);
var out:Out;
out.position=select(vec4f(c+cn*vec2f(size/u.aspect,size),0.,1.),vec4f(0.,0.,2.,1.),fd<.002);
out.local=cn;
out.glow=(.3+.7*clamp(p.z/0.62*.5+.5,0.,1.))*(.95+.15*u.energy)*max(br,0.)*fd*u.pulse.w*(1.+1.4*wv)*(.16+.84*lb)*min(1.,u.birth.x*12.);
out.color=mix(select(select(cool,u.tint.rgb,ro<.68),vec3f(.92,1.,1.),ro<.24),vec3f(.92,1.,1.),max(.4*f32(k==2u),.9*star));
return out;
}
@fragment
fn fs(ip:Out)->@location(0)vec4f{
let d=dot(ip.local,ip.local);
if(d>1.){discard;}
let fo=(1.-smoothstep(.2,.55,d))*.85+exp(-d*5.)*.35;
return vec4f(ip.color*fo*ip.glow,fo*ip.glow);
}
`;async function v(e){let t=navigator.gpu;if(!t)return null;let n=await t.requestAdapter({powerPreference:`low-power`}).catch(()=>null);if(!n||n.isFallbackAdapter||n.info?.isFallbackAdapter)return null;let r=await n.requestDevice().catch(()=>null);if(!r)return null;let i=e.getContext(`webgpu`);if(!i)return null;let a=t.getPreferredCanvasFormat();i.configure({device:r,format:a,alphaMode:`premultiplied`});let o=r.createShaderModule({code:_}),s=r.createRenderPipeline({layout:`auto`,vertex:{module:o,entryPoint:`vs`},fragment:{module:o,entryPoint:`fs`,targets:[{format:a,blend:{color:{srcFactor:`one`,dstFactor:`one`,operation:`add`},alpha:{srcFactor:`one`,dstFactor:`one-minus-src-alpha`,operation:`add`}}}]},primitive:{topology:`triangle-strip`}}),c=r.createBuffer({size:112,usage:72}),l=r.createBindGroup({layout:s.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:c}}]}),u=/* @__PURE__ */ new Float32Array(28),d=1,f=!1;return r.lost.then(()=>{f=!0}),{resize:(e,t)=>{d=e/Math.max(1,t)},frame:(e,t,n,a,o,p,m)=>{if(f)return;let{tint:h}=o;u.set([e,t,d,Math.min(1,d<1?d*1.25:1),h[0],h[1],h[2],n,...a.rect,...a.feather,0,0,p.open,p.voice,p.out,p.spun,o.front,o.amp,o.cool,o.glow,m]),r.queue.writeBuffer(c,0,u);let g=r.createCommandEncoder(),_=g.beginRenderPass({colorAttachments:[{view:i.getCurrentTexture().createView(),loadOp:`clear`,storeOp:`store`,clearValue:{r:0,g:0,b:0,a:0}}]});_.setPipeline(s),_.setBindGroup(0,l),_.draw(4,7900),_.end(),r.queue.submit([g.finish()])},destroy:()=>{c.destroy(),r.destroy()}}}function y(t,r,f,_,y,b=null){let x=()=>performance.timeOrigin+performance.now(),S=null,C={at:-1/0,strength:0},w=0,T=0,E=0,D={base:[...d],drift:null,depth:0},O=[...d],k={front:0,amp:0,tint:m(0).tint,cool:1,glow:1},A=`webgpu`,j=!1,M=0,N=f,P=f,F={open:0,voice:0,out:0,spun:0},I=`idle`,L=0,R=0,z=_,B=!0,V={rect:[-1,-1,1,1],feather:[.08,.08]},H={width:1,height:1,dpr:1},U=1,W=!1,ee=!1,te=!1,G=0,K=()=>{let e=A===`canvas`&&!H.touch,n=e?.8:ee?1.25:H.touch?2:3,r=Math.max(Math.min(H.dpr,n)*U,e?.5:H.dpr>1?1:.7),i=H.touch?25e5:8294400;H.width*H.height*r*r>i&&(r=Math.sqrt(i/Math.max(1,H.width*H.height)));let a=Math.max(1,Math.round(H.width*r)),o=Math.max(1,Math.round(H.height*r));t.width!==a&&(t.width=a),t.height!==o&&(t.height=o),S?.resize(t.width,t.height),y({type:`info`,quality:U.toFixed(2)})},q=0,J=[],Y=0,ne=[],re=e=>{if(Y&&ne.length<4e4&&ne.push(e-Y),Y=e,q&&e-q<250&&J.push(e-q),q=e,J.length<60)return;let t=J.reduce((e,t)=>e+t,0)/J.length,n=J.sort((e,t)=>e-t)[6];J.length=0;let r=function(e,t,n){let{quality:r,throttle:i}=e;return t>Math.max(Math.min(n,17)*1.2,5)?r>.5?{quality:Math.max(.5,r*.8),throttle:i}:{quality:r,throttle:i||t>25}:t>17.6?e:i?{quality:r,throttle:!1}:{quality:Math.min(1,r*1.08),throttle:i}}({quality:U,throttle:W},t,n),i=r.quality>U||W&&!r.throttle;G=i?G+1:0,i&&G<6||(G=0,W=r.throttle,Math.abs(r.quality-U)>.01&&(U=r.quality,K()))},ie=0,X=()=>z||b!==null,Z=function(e){let t=0,n=1,r=1,i=e,a=1,o=e=>Math.min(1,Math.max(0,(e-i)/a)),s=e=>{let s=o(e);return t+a*(n*s+(r-n)*s*s/2)+Math.max(0,e-i-a)*r},c=e=>n+(r-n)*o(e);return{time:s,pace:c,turn(e,o){let l=+!!e;l!==r&&([t,n,i,r,a]=[s(o),c(o),o,l,e?700:2400])},stopped:e=>r===0&&e-i>=a}}(r),Q=()=>X()||Z.stopped(x()),ae=!1,oe=0,se=e=>{if(j||!S)return;re(e);let t=x(),n=E?Math.min(.25,(t-E)/1e3):0,r=X()||!E?1:1-Math.exp(-n*3.5);E=t,T+=(w-T)*r;let i=e=>X()?1:1-Math.exp(-n*e);N+=(P-N)*i(2.6),oe=X()?1:Math.min(1,oe+Math.min(n,.034)/1.7);let a=b??(z?0:Z.time(t)/1e3),o=I===`speaking`||I===`responding`;F.spun=X()?a*.12:F.spun+n*Z.pace(t)*(.08+.22*N+.3*F.voice);let s=I===`listening`||I===`speaking`?.22+.78*L:I===`responding`?.3:0;F.voice+=(s-F.voice)*i(9),F.out+=(+!!o-F.out)*i(4),F.open+=(+(I===`thinking`)-F.open)*i(I===`thinking`?2.6:3.6),R+=((I===`idle`||I===`error`?0:1)-R)*i(2.4);let c=p(D,a,X());for(let e=0;e<3;e+=1)O[e]+=(c[e]-O[e])*r;let u=m(T,O),d=z?0:Math.min(1,Math.max(0,(a-1.2)/3)),f=d*d*(3-2*d)*(1-.86*R),h=X()?{front:0,amp:0}:l((t-C.at)/1e3,C.strength);k.front=h.front,k.amp=h.amp,k.tint=u.tint,k.cool=u.cool,k.glow=u.glow,ie+=1,(!W&&!te||ie%2!=1||X())&&S.frame(a,Math.min(N,u.energyCap),f,V,k,F,oe),b!==null&&!ae&&(ae=!0,y({type:`info`,qa:`ready`})),B&&!Q()&&(M=requestAnimationFrame(se))},$=()=>{cancelAnimationFrame(M),q=0,Y=0,B&&(M=requestAnimationFrame(se))};return(async()=>{S=await v(t).catch(()=>null),S||=(A=`canvas`,function(t,r){let l=t.getContext(`2d`);if(!l)return null;let d=1,f=1,p={x:0,y:0,z:0,wave:0},m=[`dust`,`body`,`heart`].flatMap(e=>Array.from({length:g[e]},(t,n)=>({star:function(e,t,n){let r=a(t*.7548776662),o=a(t*.569840291+(t%251)**2*.0618034),s=a(t*.381966+(t%241)**2*.0437),c=a(t*.1414213+.3),l=1-2*(t+.5)/n,u=Math.sqrt(1-l*l),d=2.39996323*t,f={kind:e,seed:r,tint:c<.24?0:c<.68?1:c<.92?2:3,x:0,y:0,z:0,far:0,arm:0,high:0};if(e===`dust`){let e=t%6==0;return f.far=e?1.2+.4*o:1.24+.42*r+(o-.5)*.24*(1-.85*r),f.arm=e?i*r:t%2*Math.PI+2.5*r**1.25+(s-.5)*.34,f.high=(s-.5)*.03,f}let p=e===`heart`?.02+.3*o*o:t%6==0?.62+.3*o:.95+.07*o;return f.x=Math.cos(d)*u*p,f.y=l*p,f.z=Math.sin(d)*u*p,f.far=e===`heart`?p:.2+.95*o**.9,f.arm=e===`heart`?d:t%5==0?i*r:t%2*Math.PI-2.2*Math.log(f.far/.2)+(r+s-1)*.8,f.high=(r-s)*.1*(1.3-f.far),f}(e,n,g[e]),grain:n*.317%1,rank:1-2*(n+.5)/g[e]}))).sort((e,t)=>e.star.tint-t.star.tint),_=(e,t,n)=>{let r=Math.min(1,Math.max(0,(n-e)/(t-e)));return r*r*(3-2*r)};return{resize:(e,t)=>{d=e,f=t},frame:(t,i,a,g,v,y,b)=>{let x=function(e,t){let n=n=>e.map((e,r)=>e+(n[r]-e)*.88*t);return[[.92,1,1],[...e],n(s),n(c)]}(v.tint,v.cool).map(e=>`rgb(${e.map(e=>Math.round(e*255)).join(` `)})`);l.clearRect(0,0,d,f),l.globalCompositeOperation=`lighter`;let S=1+((t=>{var r=e(t);return 1+.1*n(r,-.03)+.018*Math.sin(r*Math.PI*2/(11/3))})(t)-1)*a,C=Math.min(d,f)/2,w=C*.62*1.9/2*S,T=r(),[E,D,O,k]=g.rect,A=g.feather[0]*d/2,j=g.feather[1]*f/2,M=(e,t,n)=>(1-n*_(.62,.97,Math.hypot(e-d/2,t-f/2)/C))*_(0,1,Math.min((e-(E+1)*d/2)/A,((O+1)*d/2-e)/A,(t-(1-k)*f/2)/j,((1-D)*f/2-t)/j)),N=-1;for(let{star:e,grain:n,rank:r}of m){e.tint!==N&&(N=e.tint,l.fillStyle=x[N]);let s=a*h(t,e.seed*.16+(e.kind===`dust`?.2:.04+(1-r)*.07)),c=o(p,e,t,s,y),m=v.amp>0?u(Math.hypot(c.x,c.y,c.z)*.62,v.front,v.amp):0,g=(1+.09*m)/(2.2-c.z*.62),_=(n+e.seed*.618)%1,S=(E+(O-E)*(e.seed*4375.85%1))*d/2,A=-(D+(k-D)*_)*f/2,j=1-(1-Math.min(1,Math.max(0,(b-.3*Math.min(1,Math.hypot(S,A)/C*.7)-.06*n)/.64))**2)**2,P=2.1*j*(1-j),F=Math.cos(P),I=Math.sin(P),L=S+(c.x*w*g-S)*j,R=A+(c.y*w*g-A)*j,z=d/2+L*F+R*I,B=f/2-L*I+R*F,V=M(z,B,j);if(V<.002)continue;let H=Math.min(1,Math.max(0,c.z*.5+.5)),U=Math.max(1.1*(.35+.65*V),(.9+1.5*n+.7*H)*T*(T<1.5?1.5:1)*(.8+.4*i)*(.35+.65*V)),W=.5+.5*Math.sin(c.x*2.1+c.y*3.2+t*.33);l.globalAlpha=Math.min(1,Math.max(0,(.3+.7*H)*(.7+.4*i)*(.65+.6*W)*(1+1.5*c.wave)*(1-.26*Math.abs(s))*(1+1.4*m)*V*v.glow*(.16+.84*j)*Math.min(1,b*12))),l.fillRect(z-U/2,B-U/2,U,U)}l.globalAlpha=1},destroy:()=>{}}}(t,()=>t.width/Math.max(1,H.width))),j||!S?S?.destroy():(y({type:`info`,backend:A}),K(),$())})(),{send(e){switch(e.type){case`size`:H=e,K(),Q()&&$();break;case`clip`:V=e.clip,Q()&&$();break;case`energy`:P=e.target,X()&&(N=P,$());break;case`mode`:I=e.state,L=Math.min(1,Math.max(0,e.level)),X()&&$();break;case`reduced`:z=e.reduced,$();break;case`visible`:B=e.visible,$();break;case`pulse`:if(!X()){let t=l((x()-C.at)/1e3,C.strength).amp;e.strength>=t&&(C.at=x(),C.strength=Math.max(0,Math.min(1,e.strength)))}break;case`doze`:Z.turn(e.awake,e.at),$();break;case`power`:ee=e.saver,te=ee&&e.rest===!0,K();break;case`mood`:w=+!!e.offline,Q()&&$();break;case`palette`:D=e.palette,Q()&&$();break;case`stats`:y({type:`stats`,intervals:ne.splice(0)})}},destroy(){j=!0,cancelAnimationFrame(M),S?.destroy()}}}const b=self;let x=null;typeof document<`u`?self.nxsCoreEngine=y:b.onmessage=e=>{let t=e.data;t.type===`init`?x=y(t.canvas,t.startedAt,t.energy,t.reduced,e=>b.postMessage(e),t.still):x?.send(t)},typeof document>`u`&&b.postMessage({type:`loaded`});