const e=e=>e*.8,t=e=>{let t=Math.min(1,Math.max(0,e));return t*t*t*(t*(t*6-15)+10)};function n(e,n){let r=e/11-n,i=Math.floor(r),a=r-i,o=t((a-.34)/.22)*(1-t((a-.66)/.3));return i&1?-o:o}function r(e,n){if(!(e>=0)||e>=1.6||!(n>0))return{front:0,amp:0};let r=e/1.6;return{front:.1+1.15*(1-(1-r)*(1-r)*(1-r)),amp:Math.min(1,n)*(1-t(r))}}function i(e,t,n){if(!(n>0))return 0;let r=e-t;return n*Math.exp(-r*r*36)}const a=[.29,.9,.91],o=[.46,.55,.64];function s(e,t,n=!1){if(!e.drift||n||!(e.depth>0))return[...e.base];let r=e.depth*(.5-.5*Math.cos(t/36*Math.PI*2));return e.base.map((t,n)=>t+(e.drift[n]-t)*r)}function c(e,t=a){let n=Math.max(0,Math.min(1,e));return{tint:t.map((e,t)=>e+(o[t]-e)*n),glow:1-.42*n,energyCap:1-.55*n}}const l=(t,r)=>n(e(t),r),u=(t,n,r,i,a,o,s)=>function(e,t,n,r,i,a,o,s){let c=Math.abs(i);if(c<1e-4)return e.x=t,e.y=n,e.z=r,e;let l=Math.sin(t*4.1+s*.21+a)*1.7+Math.cos(n*3.3-s*.17)*1.7,u=Math.cos(l),d=Math.sin(l);if(i>0){let i=1+.44*c*(.6+.4*o),s=Math.cos(.38*c),f=Math.sin(.38*c);e.x=(t*s-n*f)*i+u*.13*c,e.y=(t*f+n*s)*i+d*.13*c,e.z=r*i+Math.sin(l*1.3+a)*.1*c}else{let i=1-.58*c*(.55+.45*o),a=Math.cos(-1.05*c),s=Math.sin(-1.05*c);e.x=(t*a-n*s)*i+u*.035*c,e.y=(t*s+n*a)*i+d*.035*c,e.z=r*i}return e}(t,n,r,i,a,o*6.2831853,o,e(s)),d=`
struct U{time:f32,energy:f32,aspect:f32,scale:f32,tint:vec4f,clip:vec4f,feather:vec4f,mode:vec4f,pulse:vec4f};
@group(0)@binding(0)var<uniform>u:U;

fn sm(t:f32)->f32{let x=clamp(t,0.,1.);return x*x*x*(x*(x*6.-15.)+10.);}
fn cb(t:f32,g:f32)->f32{let c=t*0.8/11.-g;let i=floor(c);let h=c-i;let s=sm((h-.34)/.22)*(1.-sm((h-.66)/.3));return select(-s,s,fract(i*.5)<.25);}
fn bp(p:vec3f,b:f32,e:f32,t0:f32)->vec3f{let s=abs(b);if(s<.0001){return p;}let t=t0*0.8;let w=sin(p.x*4.1+t*.21+e*6.2831853)*1.7+cos(p.y*3.3-t*.17)*1.7;let f=vec2f(cos(w),sin(w));let o=b>0.;let k=select(1.-.58*s*(.55+.45*e),1.+.44*s*(.6+.4*e),o);let a=select(-1.05,.38,o)*s;let c=cos(a);let n=sin(a);return vec3f(vec2f(p.x*c-p.y*n,p.x*n+p.y*c)*k+f*select(.035,.13,o)*s,p.z*k+select(0.,sin(w*1.3+e*6.2831853)*.1*s,o));}
fn cz(t:f32)->f32{return 1.+.1*cb(t,-.03)+.018*sin(t*0.8*6.2831853/(11./3.));}

struct Out{@builtin(position)position:vec4f,@location(0)local:vec2f,@location(1)glow:f32,@location(2)white:f32};
fn hash(n:f32)->f32{return fract(sin(n*12.9898)*43758.5453);}
fn rotY(p:vec3f,a:f32)->vec3f{let c=cos(a);let s=sin(a);return vec3f(c*p.x+s*p.z,p.y,-s*p.x+c*p.z);}
fn rotX(p:vec3f,a:f32)->vec3f{let c=cos(a);let s=sin(a);return vec3f(p.x,c*p.y-s*p.z,s*p.y+c*p.z);}
fn rotZ(p:vec3f,a:f32)->vec3f{let c=cos(a);let s=sin(a);return vec3f(c*p.x-s*p.y,s*p.x+c*p.y,p.z);}
@vertex
fn vs(@builtin(vertex_index)vertex:u32,@builtin(instance_index)instance:u32)->Out{
let i=f32(instance);
let e0=hash(i);
var p:vec3f;
var br=1.;
var white=0.;
var sb=1.;
var g=0.;
if(instance<5200u){
let ct=f32(5200);
let y=1.-(i/(ct-1.))*2.;
let ring=sqrt(max(0.,1.-y*y));
let th=2.39996323*i;
let wave=sin(u.time*.6+u.mode.x*1.4+e0*6.2831+y*4.);
var rd=.62+.05*wave*(.4+u.energy)+.05*(e0-.5)*u.energy;
let an=u.time*.08+u.mode.x*.22+u.mode.z*.35*sin(y*3.+u.time*.5);
let q=rotY(vec3f(cos(th)*ring,y,sin(th)*ring),an);
let hear=sin((1.-q.z)*8.+u.time*6.);
let say=sin(abs(y)*9.-u.time*8.)*(1.-y*y);
rd+=.075*u.mode.y*hear*smoothstep(-.4,.9,q.z)+.09*u.mode.w*say;
let veil=.5+.5*sin(q.x*2.1+q.y*3.2+u.time*.33+1.7*sin(q.y*2.6-q.z*1.9+u.time*.21));
let arm=pow(.5+.5*sin((th+an)*3.+y*7.-u.time*2.2),3.);
br=mix(.6+.85*veil*veil,.3+2.1*arm,u.mode.z)*(1.+.7*u.mode.y*hear*max(q.z,0.)+.8*u.mode.w*say);
rd+=.07*u.mode.z*(arm-.3);
let star=step(.985,e0)*pow(.5+.5*sin(u.time*1.3+e0*900.),6.);
p=q*rd;
br+=2.4*star;
white=max(.9*star,.35*u.mode.z*arm);
sb=1.+.7*star;
g=.04+(1.-y)*.07;
}else if(instance<7000u){
let k=i-f32(5200);
let sd=k>=f32(900);
let j=select(k,k-f32(900),sd);
let a=j/f32(900)*6.2831853;
let dir=select(1.,-1.,sd);
let sp=dir*(u.time*.12+u.mode.x*.35);
let rd=select(.88,.97,sd)+.012*(e0-.5);
p=vec3f(cos(a+sp)*rd,.006*(e0-.5),sin(a+sp)*rd);
p=rotX(p,select(.22,-.3,sd));
p=rotZ(p,select(.38,-.5,sd));
let da=fract(a*select(9.,14.,sd)/6.2831853-u.time*.15*dir);
let co=pow(fract(dir*a/6.2831853-u.time*.045-u.mode.x*.1),22.);
br=select(.25,1.7,da<select(.55,.35,sd))*(.6+.4*u.energy)+3.*co;
white=.4+.6*co;
sb=1.1+.9*co;
g=.17+j/f32(900)*.1;
}else{
let k=i-f32(7000);
let y=1.-(k/f32(499))*2.;
let ring=sqrt(max(0.,1.-y*y));
let th=2.39996323*k;
let pu=(1.+.18*sin(u.time*1.2+u.mode.x*2.4+e0*3.)*(.3+u.energy))*(1.+.3*u.mode.y+.55*u.mode.w-.22*u.mode.z);
p=rotY(vec3f(cos(th)*ring,y,sin(th)*ring)*(.14+.1*e0)*pu,-u.time*.4);
white=.7;
br=.8+.6*u.energy;
sb=1.3;
}
let b=u.tint.w*cb(u.time,e0*.16+g);
p=bp(p,b,hash(i+3.),u.time)*mix(1.,cz(u.time),u.tint.w);
br*=1.-.26*abs(b);
let pr=length(p)-u.pulse.x;
let wv=u.pulse.y*exp(-pr*pr*36.);
p*=1.+.09*wv;
p=rotX(p,.35);
let dp=1./(2.2-p.z);
let cs=array<vec2f,4>(vec2f(-1.,-1.),vec2f(1.,-1.),vec2f(-1.,1.),vec2f(1.,1.));
let cn=cs[vertex];
let c=vec2f(p.x*dp/u.aspect,p.y*dp)*${.95.toFixed(3)}*u.scale;
let ed=min(c-u.clip.xy,u.clip.zw-c)/u.feather.xy;
let fd=(1.-smoothstep(.56,.97,length(c*vec2f(u.aspect,1.))))*smoothstep(0.,1.,min(ed.x,ed.y));
let size=(.0035+.006*hash(i+7.))*(1.+u.energy*.6)*u.scale*sb*${.5.toFixed(3)}*(.35+.65*fd);
var out:Out;
out.position=select(vec4f(c+cn*vec2f(size/u.aspect,size),0.,1.),vec4f(0.,0.,2.,1.),fd<.002);
out.local=cn;
out.glow=(.35+.65*(p.z*.5+.5))*(.55+.45*u.energy)*br*fd*u.pulse.w*(1.+1.4*wv);
out.white=white;
return out;
}
@fragment
fn fs(ip:Out)->@location(0)vec4f{
let d=dot(ip.local,ip.local);
if(d>1.){discard;}
let fo=(1.-smoothstep(.2,.55,d))*.85+exp(-d*5.)*.35;
let co=mix(u.tint.rgb,vec3f(.92,1.,1.),ip.white);
return vec4f(co*fo*ip.glow,fo*ip.glow);
}
`;async function f(e){let t=navigator.gpu;if(!t)return null;let n=await t.requestAdapter({powerPreference:`low-power`}).catch(()=>null);if(!n)return null;let r=await n.requestDevice().catch(()=>null);if(!r)return null;let i=e.getContext(`webgpu`);if(!i)return null;let a=t.getPreferredCanvasFormat();i.configure({device:r,format:a,alphaMode:`premultiplied`});let o=r.createShaderModule({code:d}),s=r.createRenderPipeline({layout:`auto`,vertex:{module:o,entryPoint:`vs`},fragment:{module:o,entryPoint:`fs`,targets:[{format:a,blend:{color:{srcFactor:`one`,dstFactor:`one`,operation:`add`},alpha:{srcFactor:`one`,dstFactor:`one-minus-src-alpha`,operation:`add`}}}]},primitive:{topology:`triangle-strip`}}),c=r.createBuffer({size:96,usage:72}),l=r.createBindGroup({layout:s.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:c}}]}),u=/* @__PURE__ */ new Float32Array(24),f=1,p=!1;return r.lost.then(()=>{p=!0}),{resize:(e,t)=>{f=e/Math.max(1,t)},frame:(e,t,n,a,o,d)=>{if(p)return;let{tint:m}=o;u.set([e,t,f,Math.min(1,f<1?f*1.25:1),m[0],m[1],m[2],n,...a.rect,...a.feather,0,0,d.phase,d.listen,d.think,d.speak,o.front,o.amp,0,o.glow]),r.queue.writeBuffer(c,0,u);let h=r.createCommandEncoder(),g=h.beginRenderPass({colorAttachments:[{view:i.getCurrentTexture().createView(),loadOp:`clear`,storeOp:`store`,clearValue:{r:0,g:0,b:0,a:0}}]});g.setPipeline(s),g.setBindGroup(0,l),g.draw(4,7500),g.end(),r.queue.submit([h.finish()])},destroy:()=>{c.destroy(),r.destroy()}}}function p(t,o,d,p,m,h=null){let g=()=>performance.timeOrigin+performance.now(),_=null,v={at:-1/0,strength:0},y=0,b=0,x=0,S={base:[...a],drift:null,depth:0},C=[...a],w={front:0,amp:0,tint:c(0).tint,glow:1},T=`webgpu`,E=!1,D=0,O=d,k=d,A={phase:0,listen:0,think:0,speak:0},j=`idle`,M=0,N=0,P=p,F=!0,I={rect:[-1,-1,1,1],feather:[.08,.08]},L={width:1,height:1,dpr:1},R=1,z=!1,B=!1,V=!1,H=0,U=()=>{let e=B?1.25:T===`canvas`||L.touch?2:3,n=Math.max(Math.min(L.dpr,e)*R,L.dpr>1?1:.7),r=L.touch?25e5:8294400;L.width*L.height*n*n>r&&(n=Math.sqrt(r/Math.max(1,L.width*L.height)));let i=Math.max(1,Math.round(L.width*n)),a=Math.max(1,Math.round(L.height*n));t.width!==i&&(t.width=i),t.height!==a&&(t.height=a),_?.resize(t.width,t.height),m({type:`info`,quality:R.toFixed(2)})},W=0,G=[],K=0,q=[],J=e=>{if(K&&q.length<4e4&&q.push(e-K),K=e,W&&e-W<250&&G.push(e-W),W=e,G.length<60)return;let t=G.reduce((e,t)=>e+t,0)/G.length,n=G.sort((e,t)=>e-t)[6];G.length=0;let r=function(e,t,n){let{quality:r,throttle:i}=e;return t>Math.max(Math.min(n,17)*1.2,5)?r>.5?{quality:Math.max(.5,r*.8),throttle:i}:{quality:r,throttle:i||t>25}:t>17.6?e:i?{quality:r,throttle:!1}:{quality:Math.min(1,r*1.08),throttle:i}}({quality:R,throttle:z},t,n),i=r.quality>R||z&&!r.throttle;H=i?H+1:0,i&&H<6||(H=0,z=r.throttle,Math.abs(r.quality-R)>.01&&(R=r.quality,U()))},Y=0,X=()=>P||h!==null,Z=!1,Q=e=>{if(E||!_)return;J(e);let t=g(),n=x?Math.min(.25,(t-x)/1e3):0,i=X()||!x?1:1-Math.exp(-n*3.5);x=t,b+=(y-b)*i;let a=e=>X()?1:1-Math.exp(-n*e);O+=(k-O)*a(2.6);let l=h??(P?0:(t-o)/1e3);A.phase=X()?l*O:A.phase+n*O;let u=.22+.78*M;A.listen+=((j===`listening`?u:0)-A.listen)*a(9),A.speak+=((j===`speaking`?u:0)-A.speak)*a(9),A.think+=((j===`thinking`?1:j===`responding`?.6:0)-A.think)*a(2.2),N+=((j===`idle`||j===`error`?0:1)-N)*a(2.4);let d=s(S,l,X());for(let e=0;e<3;e+=1)C[e]+=(d[e]-C[e])*i;let f=c(b,C),p=P?0:Math.min(1,Math.max(0,(l-1.2)/3)),T=p*p*(3-2*p)*(1-.86*N),L=X()?{front:0,amp:0}:r((t-v.at)/1e3,v.strength);w.front=L.front,w.amp=L.amp,w.tint=f.tint,w.glow=f.glow,Y+=1,(!z&&!V||Y%2!=1||X())&&_.frame(l,Math.min(O,f.energyCap),T,I,w,A),h!==null&&!Z&&(Z=!0,m({type:`info`,qa:`ready`})),!X()&&F&&(D=requestAnimationFrame(Q))},$=()=>{cancelAnimationFrame(D),W=0,K=0,F&&(D=requestAnimationFrame(Q))};return(async()=>{_=await f(t).catch(()=>null),_||=(T=`canvas`,function(t,r){let a=t.getContext(`2d`);if(!a)return null;let o=1,s=1,c={x:0,y:0,z:0},d=(e,t,n)=>{let r=Math.min(1,Math.max(0,(n-e)/(t-e)));return r*r*(3-2*r)};return{resize:(e,t)=>{o=e,s=t},frame:(t,f,p,m,h,g)=>{let _=`rgb(${h.tint.map(e=>Math.round(e*255)).join(` `)})`;a.clearRect(0,0,o,s),a.fillStyle=_,a.globalCompositeOperation=`lighter`;let v=1+((t=>{var r=e(t);return 1+.1*n(r,-.03)+.018*Math.sin(r*Math.PI*2/(11/3))})(t)-1)*p,y=Math.min(o,s)/2,b=y*.6/2*v,x=r(),[S,C,w,T]=m.rect,E=m.feather[0]*o/2,D=m.feather[1]*s/2,O=(e,t)=>(1-d(.56,.97,Math.hypot(e-o/2,t-s/2)/y))*d(0,1,Math.min((e-(S+1)*o/2)/E,((w+1)*o/2-e)/E,(t-(1-T)*s/2)/D,((1-C)*s/2-t)/D)),k=t*.08+g.phase*.22;for(let e=0;e<1600;e+=1){let n=1-e/1599*2,r=Math.sqrt(1-n*n),d=2.39996323*e+k,m=e*.7548776662%1,_=p*l(t,m*.16+.04+(1-n)*.07),v=u(c,Math.cos(d)*r,n,Math.sin(d)*r,_,m,t),y=h.amp>0?i(Math.hypot(v.x,v.y,v.z)*.62,h.front,h.amp):0;if(y>0){let e=1+.09*y;v.x*=e,v.y*=e,v.z*=e}let S=g.listen*Math.sin((1-v.z)*8+t*6)*Math.max(0,v.z),C=g.speak*Math.sin(Math.abs(n)*9-t*8)*(1-n*n),w=1+.06*Math.sin(t*.6+g.phase*1.4+e+n*4)*(.4+f)+.12*S+.14*C,T=g.think>.01?1+g.think*(1.4*(.5+.5*Math.sin(d*3+n*7-t*2.2))**3-.6):1,E=1/(2.2-v.z),D=Math.min(1,Math.max(0,v.z*.5+.5)),A=o/2+v.x*b*w*E*1.7,j=s/2+v.y*b*w*E*1.7,M=O(A,j);if(M<.002)continue;let N=(1.2+2.4*D)*x*(.8+.4*f)*(.35+.65*M),P=h.glow*(1+1.4*y);a.globalAlpha=Math.min(1,(.35+.65*D)*(.6+.4*f)*(1-.26*Math.abs(_))*M*P*T*(1+.6*(S+C))),a.fillRect(A-N/2,j-N/2,N,N)}a.strokeStyle=_,a.lineWidth=Math.max(1,x*1.2);for(let[e,[n,r,i]]of[[1.42,.42,9],[1.56,-.55,14]].entries()){let c=e?-1:1,l=Math.PI*2*b*n;a.globalAlpha=(.35+.35*f)*h.glow,a.setLineDash([l/i*.5,l/i*.5]),a.lineDashOffset=-c*40*(t*.3+g.phase),a.beginPath(),a.ellipse(o/2,s/2,b*n,b*n*.34,r,0,Math.PI*2),a.stroke()}a.setLineDash([]),a.globalAlpha=1},destroy:()=>{}}}(t,()=>L.dpr)),E||!_?_?.destroy():(m({type:`info`,backend:T}),U(),$())})(),{send(e){switch(e.type){case`size`:L=e,U(),X()&&$();break;case`clip`:I=e.clip,X()&&$();break;case`energy`:k=e.target,X()&&(O=k,$());break;case`mode`:j=e.state,M=Math.min(1,Math.max(0,e.level)),X()&&$();break;case`reduced`:P=e.reduced,$();break;case`visible`:F=e.visible,$();break;case`pulse`:if(!X()){let t=r((g()-v.at)/1e3,v.strength).amp;e.strength>=t&&(v.at=g(),v.strength=Math.max(0,Math.min(1,e.strength)))}break;case`power`:B=e.saver,V=B&&e.rest===!0,U();break;case`mood`:y=+!!e.offline,X()&&$();break;case`palette`:S=e.palette,X()&&$();break;case`stats`:m({type:`stats`,intervals:q.splice(0)})}},destroy(){E=!0,cancelAnimationFrame(D),_?.destroy()}}}const m=self;let h=null;typeof document<`u`?self.nxsCoreEngine=p:m.onmessage=e=>{let t=e.data;t.type===`init`?h=p(t.canvas,t.startedAt,t.energy,t.reduced,e=>m.postMessage(e),t.still):h?.send(t)},typeof document>`u`&&m.postMessage({type:`loaded`});