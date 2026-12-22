const e=.8,t=t=>t*e,n=e=>{let t=Math.min(1,Math.max(0,e));return t*t*t*(t*(t*6-15)+10)};function r(e,t){let r=e/11-t,i=Math.floor(r),a=r-i,o=n((a-.34)/.22)*(1-n((a-.66)/.3));return i&1?-o:o}function i(e,t,n,r,i,a,o,s){let c=Math.abs(i);if(c<1e-4)return e.x=t,e.y=n,e.z=r,e;let l=Math.sin(t*4.1+s*.21+a)*1.7+Math.cos(n*3.3-s*.17)*1.7,u=Math.cos(l),d=Math.sin(l);if(i>0){let i=1+.44*c*(.6+.4*o),s=Math.cos(.38*c),f=Math.sin(.38*c);e.x=(t*s-n*f)*i+u*.13*c,e.y=(t*f+n*s)*i+d*.13*c,e.z=r*i+Math.sin(l*1.3+a)*.1*c}else{let i=1-.58*c*(.55+.45*o),a=Math.cos(-1.05*c),s=Math.sin(-1.05*c);e.x=(t*a-n*s)*i+u*.035*c,e.y=(t*s+n*a)*i+d*.035*c,e.z=r*i}return e}function a(e,t){if(!(e>=0)||e>=1.6||!(t>0))return{front:0,amp:0};let r=e/1.6;return{front:.1+1.15*(1-(1-r)*(1-r)*(1-r)),amp:Math.min(1,t)*(1-n(r))}}function o(e,t,n){if(!(n>0))return 0;let r=e-t;return n*Math.exp(-r*r*36)}const s=[.29,.9,.91],c=[.46,.55,.64];function l(e,t,n=!1){if(!e.drift||n||!(e.depth>0))return[...e.base];let r=e.depth*(.5-.5*Math.cos(t/36*Math.PI*2));return e.base.map((t,n)=>t+(e.drift[n]-t)*r)}function u(e,t=s){let n=Math.max(0,Math.min(1,e));return{tint:t.map((e,t)=>e+(c[t]-e)*n),glow:1-.42*n,energyCap:1-.55*n}}const d=(e,n)=>r(t(e),n),f=(e,n,r,a,o,s,c)=>i(e,n,r,a,o,s*6.2831853,s,t(c)),p=e=>{var n=t(e);return 1+.1*r(n,-.03)+.018*Math.sin(n*Math.PI*2/(11/3))},m=`
fn sm(t:f32)->f32{let x=clamp(t,0.,1.);return x*x*x*(x*(x*6.-15.)+10.);}
fn cb(t:f32,g:f32)->f32{let c=t*${e}/11.-g;let i=floor(c);let h=c-i;let s=sm((h-.34)/.22)*(1.-sm((h-.66)/.3));return select(-s,s,fract(i*.5)<.25);}
fn bp(p:vec3f,b:f32,e:f32,t0:f32)->vec3f{let s=abs(b);if(s<.0001){return p;}let t=t0*${e};let w=sin(p.x*4.1+t*.21+e*6.2831853)*1.7+cos(p.y*3.3-t*.17)*1.7;let f=vec2f(cos(w),sin(w));let o=b>0.;let k=select(1.-.58*s*(.55+.45*e),1.+.44*s*(.6+.4*e),o);let a=select(-1.05,.38,o)*s;let c=cos(a);let n=sin(a);return vec3f(vec2f(p.x*c-p.y*n,p.x*n+p.y*c)*k+f*select(.035,.13,o)*s,p.z*k+select(0.,sin(w*1.3+e*6.2831853)*.1*s,o));}
fn cz(t:f32)->f32{return 1.+.1*cb(t,-.03)+.018*sin(t*${e}*6.2831853/(11./3.));}
`,h=5200,g=`
struct U{time:f32,energy:f32,aspect:f32,scale:f32,tint:vec4f,clip:vec4f,feather:vec4f,mode:vec4f,pulse:vec4f};
@group(0)@binding(0)var<uniform>u:U;
${m}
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
if(instance<${h}u){
let ct=f32(${h});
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
let k=i-f32(${h});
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
`;async function _(e){let t=navigator.gpu;if(!t)return null;let n=await t.requestAdapter({powerPreference:`low-power`}).catch(()=>null);if(!n)return null;let r=await n.requestDevice().catch(()=>null);if(!r)return null;let i=e.getContext(`webgpu`);if(!i)return null;let a=t.getPreferredCanvasFormat();i.configure({device:r,format:a,alphaMode:`premultiplied`});let o=r.createShaderModule({code:g}),s=r.createRenderPipeline({layout:`auto`,vertex:{module:o,entryPoint:`vs`},fragment:{module:o,entryPoint:`fs`,targets:[{format:a,blend:{color:{srcFactor:`one`,dstFactor:`one`,operation:`add`},alpha:{srcFactor:`one`,dstFactor:`one-minus-src-alpha`,operation:`add`}}}]},primitive:{topology:`triangle-strip`}}),c=r.createBuffer({size:96,usage:72}),l=r.createBindGroup({layout:s.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:c}}]}),u=/* @__PURE__ */ new Float32Array(24),d=1,f=!1;return r.lost.then(()=>{f=!0}),{resize:(e,t)=>{d=e/Math.max(1,t)},frame:(e,t,n,a,o,p)=>{if(f)return;let{tint:m}=o;u.set([e,t,d,Math.min(1,d<1?d*1.25:1),m[0],m[1],m[2],n,...a.rect,...a.feather,0,0,p.phase,p.listen,p.think,p.speak,o.front,o.amp,0,o.glow]),r.queue.writeBuffer(c,0,u);let h=r.createCommandEncoder(),g=h.beginRenderPass({colorAttachments:[{view:i.getCurrentTexture().createView(),loadOp:`clear`,storeOp:`store`,clearValue:{r:0,g:0,b:0,a:0}}]});g.setPipeline(s),g.setBindGroup(0,l),g.draw(4,7500),g.end(),r.queue.submit([h.finish()])},destroy:()=>{c.destroy(),r.destroy()}}}function v(e,t){let n=e.getContext(`2d`);if(!n)return null;let r=1,i=1,a={x:0,y:0,z:0},s=(e,t,n)=>{let r=Math.min(1,Math.max(0,(n-e)/(t-e)));return r*r*(3-2*r)};return{resize:(e,t)=>{r=e,i=t},frame:(e,c,l,u,m,h)=>{let g=`rgb(${m.tint.map(e=>Math.round(e*255)).join(` `)})`;n.clearRect(0,0,r,i),n.fillStyle=g,n.globalCompositeOperation=`lighter`;let _=1+(p(e)-1)*l,v=Math.min(r,i)/2,y=v*.6/2*_,b=t(),[x,S,C,w]=u.rect,T=u.feather[0]*r/2,E=u.feather[1]*i/2,D=(e,t)=>(1-s(.56,.97,Math.hypot(e-r/2,t-i/2)/v))*s(0,1,Math.min((e-(x+1)*r/2)/T,((C+1)*r/2-e)/T,(t-(1-w)*i/2)/E,((1-S)*i/2-t)/E)),O=e*.08+h.phase*.22;for(let t=0;t<1600;t+=1){let s=1-t/1599*2,u=Math.sqrt(1-s*s),p=2.39996323*t+O,g=t*.7548776662%1,_=l*d(e,g*.16+.04+(1-s)*.07),v=f(a,Math.cos(p)*u,s,Math.sin(p)*u,_,g,e),x=m.amp>0?o(Math.hypot(v.x,v.y,v.z)*.62,m.front,m.amp):0;if(x>0){let e=1+.09*x;v.x*=e,v.y*=e,v.z*=e}let S=h.listen*Math.sin((1-v.z)*8+e*6)*Math.max(0,v.z),C=h.speak*Math.sin(Math.abs(s)*9-e*8)*(1-s*s),w=1+.06*Math.sin(e*.6+h.phase*1.4+t+s*4)*(.4+c)+.12*S+.14*C,T=h.think>.01?1+h.think*(1.4*(.5+.5*Math.sin(p*3+s*7-e*2.2))**3-.6):1,E=1/(2.2-v.z),k=Math.min(1,Math.max(0,v.z*.5+.5)),A=r/2+v.x*y*w*E*1.7,j=i/2+v.y*y*w*E*1.7,M=D(A,j);if(M<.002)continue;let N=(1.2+2.4*k)*b*(.8+.4*c)*(.35+.65*M),P=m.glow*(1+1.4*x);n.globalAlpha=Math.min(1,(.35+.65*k)*(.6+.4*c)*(1-.26*Math.abs(_))*M*P*T*(1+.6*(S+C))),n.fillRect(A-N/2,j-N/2,N,N)}n.strokeStyle=g,n.lineWidth=Math.max(1,b*1.2);for(let[t,[a,o,s]]of[[1.42,.42,9],[1.56,-.55,14]].entries()){let l=t?-1:1,u=Math.PI*2*y*a;n.globalAlpha=(.35+.35*c)*m.glow,n.setLineDash([u/s*.5,u/s*.5]),n.lineDashOffset=-l*40*(e*.3+h.phase),n.beginPath(),n.ellipse(r/2,i/2,y*a,y*a*.34,o,0,Math.PI*2),n.stroke()}n.setLineDash([]),n.globalAlpha=1},destroy:()=>{}}}function y(e,t,n,r,i,o=null){let c=()=>performance.timeOrigin+performance.now(),d=null,f={at:-1/0,strength:0},p=0,m=0,h=0,g={base:[...s],drift:null,depth:0},y=[...s],b={front:0,amp:0,tint:u(0).tint,glow:1},x=`webgpu`,S=!1,C=0,w=n,T=n,E={phase:0,listen:0,think:0,speak:0},D=`idle`,O=0,k=0,A=r,j=!0,M={rect:[-1,-1,1,1],feather:[.08,.08]},N={width:1,height:1,dpr:1},P=1,F=!1,I=!1,L=()=>{let t=I?1.5:x===`canvas`||N.touch?2:3,n=Math.max(Math.min(N.dpr,t)*P,Math.min(N.dpr,1.5)),r=N.touch?25e5:8294400;N.width*N.height*n*n>r&&(n=Math.sqrt(r/Math.max(1,N.width*N.height)));let a=Math.max(1,Math.round(N.width*n)),o=Math.max(1,Math.round(N.height*n));e.width!==a&&(e.width=a),e.height!==o&&(e.height=o),d?.resize(e.width,e.height),i({type:`info`,quality:P.toFixed(2)})},R=0,z=0,B=0,V=0,H=[],U=e=>{if(V&&H.length<4e4&&H.push(e-V),V=e,R&&e-R<250&&(z+=e-R,B+=1),R=e,B<60)return;let t=z/B;if(z=0,B=0,t>24&&!F){F=!0;return}if(t<15&&F&&P>=1&&!I){F=!1;return}let n=t>30?Math.max(.6,P*.9):t<18.5&&P<1?Math.min(1,P*1.12):P;Math.abs(n-P)>.01&&(P=n,L())},W=0,G=()=>A||o!==null,K=!1,q=e=>{if(S||!d)return;U(e);let n=c(),r=h?Math.min(.25,(n-h)/1e3):0,s=G()||!h?1:1-Math.exp(-r*3.5);h=n,m+=(p-m)*s;let _=e=>G()?1:1-Math.exp(-r*e);w+=(T-w)*_(2.6);let v=o??(A?0:(n-t)/1e3);E.phase=G()?v*w:E.phase+r*w;let x=.22+.78*O;E.listen+=((D===`listening`?x:0)-E.listen)*_(9),E.speak+=((D===`speaking`?x:0)-E.speak)*_(9),E.think+=((D===`thinking`?1:D===`responding`?.6:0)-E.think)*_(2.2),k+=((D===`idle`||D===`error`?0:1)-k)*_(2.4);let N=l(g,v,G());for(let e=0;e<3;e+=1)y[e]+=(N[e]-y[e])*s;let P=u(m,y),I=A?0:Math.min(1,Math.max(0,(v-1.2)/3)),L=I*I*(3-2*I)*(1-.86*k),R=G()?{front:0,amp:0}:a((n-f.at)/1e3,f.strength);b.front=R.front,b.amp=R.amp,b.tint=P.tint,b.glow=P.glow,W+=1,(!F||W%2!=1||G())&&d.frame(v,Math.min(w,P.energyCap),L,M,b,E),o!==null&&!K&&(K=!0,i({type:`info`,qa:`ready`})),!G()&&j&&(C=requestAnimationFrame(q))},J=()=>{cancelAnimationFrame(C),R=0,V=0,j&&(C=requestAnimationFrame(q))};return(async()=>{d=await _(e).catch(()=>null),d||=(x=`canvas`,v(e,()=>N.dpr)),S||!d?d?.destroy():(i({type:`info`,backend:x}),L(),J())})(),{send(e){switch(e.type){case`size`:N=e,L(),G()&&J();break;case`clip`:M=e.clip,G()&&J();break;case`energy`:T=e.target,G()&&(w=T,J());break;case`mode`:D=e.state,O=Math.min(1,Math.max(0,e.level)),G()&&J();break;case`reduced`:A=e.reduced,J();break;case`visible`:j=e.visible,J();break;case`pulse`:if(!G()){let t=a((c()-f.at)/1e3,f.strength).amp;e.strength>=t&&(f.at=c(),f.strength=Math.max(0,Math.min(1,e.strength)))}break;case`power`:I=e.saver,F=I,L();break;case`mood`:p=+!!e.offline,G()&&J();break;case`palette`:g=e.palette,G()&&J();break;case`stats`:i({type:`stats`,intervals:H.splice(0)})}},destroy(){S=!0,cancelAnimationFrame(C),d?.destroy()}}}const b=self;let x=null;typeof document<`u`?self.nxsCoreEngine=y:b.onmessage=e=>{let t=e.data;t.type===`init`?x=y(t.canvas,t.startedAt,t.energy,t.reduced,e=>b.postMessage(e),t.still):x?.send(t)},typeof document>`u`&&b.postMessage({type:`loaded`});