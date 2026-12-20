const e=.8,t=t=>t*e,n=e=>{let t=Math.min(1,Math.max(0,e));return t*t*t*(t*(t*6-15)+10)};function r(e,t){let r=e/11-t,i=Math.floor(r),a=r-i,o=n((a-.34)/.22)*(1-n((a-.66)/.3));return i&1?-o:o}function i(e,t,n,r,i,a,o,s){let c=Math.abs(i);if(c<1e-4)return e.x=t,e.y=n,e.z=r,e;let l=Math.sin(t*4.1+s*.21+a)*1.7+Math.cos(n*3.3-s*.17)*1.7,u=Math.cos(l),d=Math.sin(l);if(i>0){let i=1+.44*c*(.6+.4*o),s=Math.cos(.38*c),f=Math.sin(.38*c);e.x=(t*s-n*f)*i+u*.13*c,e.y=(t*f+n*s)*i+d*.13*c,e.z=r*i+Math.sin(l*1.3+a)*.1*c}else{let i=1-.58*c*(.55+.45*o),a=Math.cos(-1.05*c),s=Math.sin(-1.05*c);e.x=(t*a-n*s)*i+u*.035*c,e.y=(t*s+n*a)*i+d*.035*c,e.z=r*i}return e}function a(e,t){if(!(e>=0)||e>=1.6||!(t>0))return{front:0,amp:0};let r=e/1.6;return{front:.1+1.15*(1-(1-r)*(1-r)*(1-r)),amp:Math.min(1,t)*(1-n(r))}}function o(e,t,n){if(!(n>0))return 0;let r=e-t;return n*Math.exp(-r*r*36)}const s=[.29,.9,.91],c=[.46,.55,.64];function l(e,t,n=!1){if(!e.drift||n||!(e.depth>0))return[...e.base];let r=e.depth*(.5-.5*Math.cos(t/36*Math.PI*2));return e.base.map((t,n)=>t+(e.drift[n]-t)*r)}function u(e,t=s){let n=Math.max(0,Math.min(1,e));return{tint:t.map((e,t)=>e+(c[t]-e)*n),glow:1-.42*n,energyCap:1-.55*n}}const d=(e,n)=>r(t(e),n),f=(e,n,r,a,o,s,c)=>i(e,n,r,a,o,s*6.2831853,s,t(c)),p=e=>{var n=t(e);return 1+.1*r(n,-.03)+.018*Math.sin(n*Math.PI*2/(11/3))},m=`
fn sm(t:f32)->f32{let x=clamp(t,0.,1.);return x*x*x*(x*(x*6.-15.)+10.);}
fn cb(t:f32,g:f32)->f32{let c=t*${e}/11.-g;let i=floor(c);let h=c-i;let s=sm((h-.34)/.22)*(1.-sm((h-.66)/.3));return select(-s,s,fract(i*.5)<.25);}
fn bp(p:vec3f,b:f32,e:f32,t0:f32)->vec3f{let s=abs(b);if(s<.0001){return p;}let t=t0*${e};let w=sin(p.x*4.1+t*.21+e*6.2831853)*1.7+cos(p.y*3.3-t*.17)*1.7;let f=vec2f(cos(w),sin(w));let o=b>0.;let k=select(1.-.58*s*(.55+.45*e),1.+.44*s*(.6+.4*e),o);let a=select(-1.05,.38,o)*s;let c=cos(a);let n=sin(a);return vec3f(vec2f(p.x*c-p.y*n,p.x*n+p.y*c)*k+f*select(.035,.13,o)*s,p.z*k+select(0.,sin(w*1.3+e*6.2831853)*.1*s,o));}
fn cz(t:f32)->f32{return 1.+.1*cb(t,-.03)+.018*sin(t*${e}*6.2831853/(11./3.));}
`,h=5200,g=`
struct U{time:f32,energy:f32,aspect:f32,scale:f32,tint:vec4f,clip:vec4f,feather:vec4f,pulse:vec4f};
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
let wave=sin(u.time*(.6+u.energy*1.4)+e0*6.2831+y*4.);
let rd=.62+.05*wave*(.4+u.energy)+.12*(e0-.5)*u.energy;
p=rotY(vec3f(cos(th)*ring,y,sin(th)*ring)*rd,u.time*(.08+.22*u.energy));
g=.04+(1.-y)*.07;
}else if(instance<7000u){
let k=i-f32(${h});
let sd=k>=f32(900);
let j=select(k,k-f32(900),sd);
let a=j/f32(900)*6.2831853;
let dir=select(1.,-1.,sd);
let sp=u.time*dir*(.12+.35*u.energy);
let rd=select(.88,.97,sd)+.012*(e0-.5);
p=vec3f(cos(a+sp)*rd,.006*(e0-.5),sin(a+sp)*rd);
p=rotX(p,select(.22,-.3,sd));
p=rotZ(p,select(.38,-.5,sd));
let da=fract(a*select(9.,14.,sd)/6.2831853-u.time*.15*dir);
br=select(.25,1.7,da<select(.55,.35,sd))*(.6+.4*u.energy);
white=.4;
sb=1.1;
g=.17+j/f32(900)*.1;
}else{
let k=i-f32(7000);
let y=1.-(k/f32(499))*2.;
let ring=sqrt(max(0.,1.-y*y));
let th=2.39996323*k;
let pu=1.+.18*sin(u.time*(1.2+2.4*u.energy)+e0*3.)*(.3+u.energy);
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
`;async function _(e){let t=navigator.gpu;if(!t)return null;let n=await t.requestAdapter({powerPreference:`low-power`}).catch(()=>null);if(!n)return null;let r=await n.requestDevice().catch(()=>null);if(!r)return null;let i=e.getContext(`webgpu`);if(!i)return null;let a=t.getPreferredCanvasFormat();i.configure({device:r,format:a,alphaMode:`premultiplied`});let o=r.createShaderModule({code:g}),s=r.createRenderPipeline({layout:`auto`,vertex:{module:o,entryPoint:`vs`},fragment:{module:o,entryPoint:`fs`,targets:[{format:a,blend:{color:{srcFactor:`one`,dstFactor:`one`,operation:`add`},alpha:{srcFactor:`one`,dstFactor:`one-minus-src-alpha`,operation:`add`}}}]},primitive:{topology:`triangle-strip`}}),c=r.createBuffer({size:80,usage:72}),l=r.createBindGroup({layout:s.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:c}}]}),u=/* @__PURE__ */ new Float32Array(20),d=1,f=!1;return r.lost.then(()=>{f=!0}),{resize:(e,t)=>{d=e/Math.max(1,t)},frame:(e,t,n,a,o)=>{if(f)return;let{tint:p}=o;u.set([e,t,d,Math.min(1,d<1?d*1.25:1),p[0],p[1],p[2],n,...a.rect,...a.feather,0,0,o.front,o.amp,0,o.glow]),r.queue.writeBuffer(c,0,u);let m=r.createCommandEncoder(),h=m.beginRenderPass({colorAttachments:[{view:i.getCurrentTexture().createView(),loadOp:`clear`,storeOp:`store`,clearValue:{r:0,g:0,b:0,a:0}}]});h.setPipeline(s),h.setBindGroup(0,l),h.draw(4,7500),h.end(),r.queue.submit([m.finish()])},destroy:()=>{c.destroy(),r.destroy()}}}function v(e,t){let n=e.getContext(`2d`);if(!n)return null;let r=1,i=1,a={x:0,y:0,z:0},s=(e,t,n)=>{let r=Math.min(1,Math.max(0,(n-e)/(t-e)));return r*r*(3-2*r)};return{resize:(e,t)=>{r=e,i=t},frame:(e,c,l,u,m)=>{let h=`rgb(${m.tint.map(e=>Math.round(e*255)).join(` `)})`;n.clearRect(0,0,r,i),n.fillStyle=h,n.globalCompositeOperation=`lighter`;let g=1+(p(e)-1)*l,_=Math.min(r,i)/2,v=_*.6/2*g,y=t(),[b,x,S,C]=u.rect,w=u.feather[0]*r/2,T=u.feather[1]*i/2,E=(e,t)=>(1-s(.56,.97,Math.hypot(e-r/2,t-i/2)/_))*s(0,1,Math.min((e-(b+1)*r/2)/w,((S+1)*r/2-e)/w,(t-(1-C)*i/2)/T,((1-x)*i/2-t)/T)),D=e*(.08+.22*c);for(let t=0;t<1600;t+=1){let s=1-t/1599*2,u=Math.sqrt(1-s*s),p=2.39996323*t+D,h=t*.7548776662%1,g=l*d(e,h*.16+.04+(1-s)*.07),_=f(a,Math.cos(p)*u,s,Math.sin(p)*u,g,h,e),b=m.amp>0?o(Math.hypot(_.x,_.y,_.z)*.62,m.front,m.amp):0;if(b>0){let e=1+.09*b;_.x*=e,_.y*=e,_.z*=e}let x=1+.06*Math.sin(e*(.6+c*1.4)+t+s*4)*(.4+c),S=1/(2.2-_.z),C=Math.min(1,Math.max(0,_.z*.5+.5)),w=r/2+_.x*v*x*S*1.7,T=i/2+_.y*v*x*S*1.7,O=E(w,T);if(O<.002)continue;let k=(1.2+2.4*C)*y*(.8+.4*c)*(.35+.65*O),A=m.glow*(1+1.4*b);n.globalAlpha=Math.min(1,(.35+.65*C)*(.6+.4*c)*(1-.26*Math.abs(g))*O*A),n.fillRect(w-k/2,T-k/2,k,k)}n.strokeStyle=h,n.lineWidth=Math.max(1,y*1.2);for(let[t,[a,o,s]]of[[1.42,.42,9],[1.56,-.55,14]].entries()){let l=t?-1:1,u=Math.PI*2*v*a;n.globalAlpha=(.35+.35*c)*m.glow,n.setLineDash([u/s*.5,u/s*.5]),n.lineDashOffset=-l*e*40*(.3+c),n.beginPath(),n.ellipse(r/2,i/2,v*a,v*a*.34,o,0,Math.PI*2),n.stroke()}n.setLineDash([]),n.globalAlpha=1},destroy:()=>{}}}function y(e,t,n,r,i,o=null){let c=()=>performance.timeOrigin+performance.now(),d=null,f={at:-1/0,strength:0},p=0,m=0,h=0,g={base:[...s],drift:null,depth:0},y=[...s],b={front:0,amp:0,tint:u(0).tint,glow:1},x=`webgpu`,S=!1,C=0,w=n,T=n,E=r,D=!0,O={rect:[-1,-1,1,1],feather:[.08,.08]},k={width:1,height:1,dpr:1},A=1,j=!1,M=!1,N=()=>{let t=M?1.5:x===`canvas`||k.touch?2:3,n=Math.max(Math.min(k.dpr,t)*A,Math.min(k.dpr,1.5)),r=k.touch?25e5:8294400;k.width*k.height*n*n>r&&(n=Math.sqrt(r/Math.max(1,k.width*k.height)));let a=Math.max(1,Math.round(k.width*n)),o=Math.max(1,Math.round(k.height*n));e.width!==a&&(e.width=a),e.height!==o&&(e.height=o),d?.resize(e.width,e.height),i({type:`info`,quality:A.toFixed(2)})},P=0,F=0,I=0,L=0,R=[],z=e=>{if(L&&R.length<4e4&&R.push(e-L),L=e,P&&e-P<250&&(F+=e-P,I+=1),P=e,I<60)return;let t=F/I;if(F=0,I=0,t>24&&!j){j=!0;return}if(t<15&&j&&A>=1&&!M){j=!1;return}let n=t>30?Math.max(.6,A*.9):t<18.5&&A<1?Math.min(1,A*1.12):A;Math.abs(n-A)>.01&&(A=n,N())},B=0,V=()=>E||o!==null,H=!1,U=e=>{if(S||!d)return;z(e);let n=c(),r=V()||!h?1:1-Math.exp(-Math.min(.25,(n-h)/1e3)*3.5);h=n,m+=(p-m)*r,w=o===null?w+(T-w)*.04:T;let s=o??(E?0:(n-t)/1e3),_=l(g,s,V());for(let e=0;e<3;e+=1)y[e]+=(_[e]-y[e])*r;let v=u(m,y),x=E?0:Math.min(1,Math.max(0,(s-1.2)/3)),k=x*x*(3-2*x),A=V()?{front:0,amp:0}:a((n-f.at)/1e3,f.strength);b.front=A.front,b.amp=A.amp,b.tint=v.tint,b.glow=v.glow,B+=1,(!j||B%2!=1||V())&&d.frame(s,Math.min(w,v.energyCap),k,O,b),o!==null&&!H&&(H=!0,i({type:`info`,qa:`ready`})),!V()&&D&&(C=requestAnimationFrame(U))},W=()=>{cancelAnimationFrame(C),P=0,L=0,D&&(C=requestAnimationFrame(U))};return(async()=>{d=await _(e).catch(()=>null),d||=(x=`canvas`,v(e,()=>k.dpr)),S||!d?d?.destroy():(i({type:`info`,backend:x}),N(),W())})(),{send(e){switch(e.type){case`size`:k=e,N(),V()&&W();break;case`clip`:O=e.clip,V()&&W();break;case`energy`:T=e.target,V()&&(w=T,W());break;case`reduced`:E=e.reduced,W();break;case`visible`:D=e.visible,W();break;case`pulse`:if(!V()){let t=a((c()-f.at)/1e3,f.strength).amp;e.strength>=t&&(f.at=c(),f.strength=Math.max(0,Math.min(1,e.strength)))}break;case`power`:M=e.saver,j=M,N();break;case`mood`:p=+!!e.offline,V()&&W();break;case`palette`:g=e.palette,V()&&W();break;case`stats`:i({type:`stats`,intervals:R.splice(0)})}},destroy(){S=!0,cancelAnimationFrame(C),d?.destroy()}}}const b=self;let x=null;b.onmessage=e=>{let t=e.data;t.type===`init`?x=y(t.canvas,t.startedAt,t.energy,t.reduced,e=>b.postMessage(e),t.still):x?.send(t)},b.postMessage({type:`loaded`});