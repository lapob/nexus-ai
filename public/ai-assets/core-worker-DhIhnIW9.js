function e(e,t,n){let{quality:r,throttle:i}=e;return t>Math.max(Math.min(n,17)*1.2,5)?r>.5?{quality:Math.max(.5,r*.8),throttle:i}:{quality:r,throttle:i||t>25}:t>17.6?e:i?{quality:r,throttle:!1}:{quality:Math.min(1,r*1.08),throttle:i}}const t=.8,n=e=>e*t,r=e=>{let t=Math.min(1,Math.max(0,e));return t*t*t*(t*(t*6-15)+10)};function i(e,t){let n=e/11-t,i=Math.floor(n),a=n-i,o=r((a-.34)/.22)*(1-r((a-.66)/.3));return i&1?-o:o}function a(e,t,n,r,i,a,o,s){let c=Math.abs(i);if(c<1e-4)return e.x=t,e.y=n,e.z=r,e;let l=Math.sin(t*4.1+s*.21+a)*1.7+Math.cos(n*3.3-s*.17)*1.7,u=Math.cos(l),d=Math.sin(l);if(i>0){let i=1+.44*c*(.6+.4*o),s=Math.cos(.38*c),f=Math.sin(.38*c);e.x=(t*s-n*f)*i+u*.13*c,e.y=(t*f+n*s)*i+d*.13*c,e.z=r*i+Math.sin(l*1.3+a)*.1*c}else{let i=1-.58*c*(.55+.45*o),a=Math.cos(-1.05*c),s=Math.sin(-1.05*c);e.x=(t*a-n*s)*i+u*.035*c,e.y=(t*s+n*a)*i+d*.035*c,e.z=r*i}return e}function o(e,t){if(!(e>=0)||e>=1.6||!(t>0))return{front:0,amp:0};let n=e/1.6;return{front:.1+1.15*(1-(1-n)*(1-n)*(1-n)),amp:Math.min(1,t)*(1-r(n))}}function s(e,t,n){if(!(n>0))return 0;let r=e-t;return n*Math.exp(-r*r*36)}const c=[.29,.9,.91],l=[.46,.55,.64];function u(e,t,n=!1){if(!e.drift||n||!(e.depth>0))return[...e.base];let r=e.depth*(.5-.5*Math.cos(t/36*Math.PI*2));return e.base.map((t,n)=>t+(e.drift[n]-t)*r)}function d(e,t=c){let n=Math.max(0,Math.min(1,e));return{tint:t.map((e,t)=>e+(l[t]-e)*n),glow:1-.42*n,energyCap:1-.55*n}}const f=(e,t)=>i(n(e),t),p=(e,t,r,i,o,s,c)=>a(e,t,r,i,o,s*6.2831853,s,n(c)),m=e=>{var t=n(e);return 1+.1*i(t,-.03)+.018*Math.sin(t*Math.PI*2/(11/3))},h=`
fn sm(t:f32)->f32{let x=clamp(t,0.,1.);return x*x*x*(x*(x*6.-15.)+10.);}
fn cb(t:f32,g:f32)->f32{let c=t*${t}/11.-g;let i=floor(c);let h=c-i;let s=sm((h-.34)/.22)*(1.-sm((h-.66)/.3));return select(-s,s,fract(i*.5)<.25);}
fn bp(p:vec3f,b:f32,e:f32,t0:f32)->vec3f{let s=abs(b);if(s<.0001){return p;}let t=t0*${t};let w=sin(p.x*4.1+t*.21+e*6.2831853)*1.7+cos(p.y*3.3-t*.17)*1.7;let f=vec2f(cos(w),sin(w));let o=b>0.;let k=select(1.-.58*s*(.55+.45*e),1.+.44*s*(.6+.4*e),o);let a=select(-1.05,.38,o)*s;let c=cos(a);let n=sin(a);return vec3f(vec2f(p.x*c-p.y*n,p.x*n+p.y*c)*k+f*select(.035,.13,o)*s,p.z*k+select(0.,sin(w*1.3+e*6.2831853)*.1*s,o));}
fn cz(t:f32)->f32{return 1.+.1*cb(t,-.03)+.018*sin(t*${t}*6.2831853/(11./3.));}
`,g=5200,_=`
struct U{time:f32,energy:f32,aspect:f32,scale:f32,tint:vec4f,clip:vec4f,feather:vec4f,mode:vec4f,pulse:vec4f};
@group(0)@binding(0)var<uniform>u:U;
${h}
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
if(instance<${g}u){
let ct=f32(${g});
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
let k=i-f32(${g});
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
`;async function v(e){let t=navigator.gpu;if(!t)return null;let n=await t.requestAdapter({powerPreference:`low-power`}).catch(()=>null);if(!n)return null;let r=await n.requestDevice().catch(()=>null);if(!r)return null;let i=e.getContext(`webgpu`);if(!i)return null;let a=t.getPreferredCanvasFormat();i.configure({device:r,format:a,alphaMode:`premultiplied`});let o=r.createShaderModule({code:_}),s=r.createRenderPipeline({layout:`auto`,vertex:{module:o,entryPoint:`vs`},fragment:{module:o,entryPoint:`fs`,targets:[{format:a,blend:{color:{srcFactor:`one`,dstFactor:`one`,operation:`add`},alpha:{srcFactor:`one`,dstFactor:`one-minus-src-alpha`,operation:`add`}}}]},primitive:{topology:`triangle-strip`}}),c=r.createBuffer({size:96,usage:72}),l=r.createBindGroup({layout:s.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:c}}]}),u=/* @__PURE__ */ new Float32Array(24),d=1,f=!1;return r.lost.then(()=>{f=!0}),{resize:(e,t)=>{d=e/Math.max(1,t)},frame:(e,t,n,a,o,p)=>{if(f)return;let{tint:m}=o;u.set([e,t,d,Math.min(1,d<1?d*1.25:1),m[0],m[1],m[2],n,...a.rect,...a.feather,0,0,p.phase,p.listen,p.think,p.speak,o.front,o.amp,0,o.glow]),r.queue.writeBuffer(c,0,u);let h=r.createCommandEncoder(),g=h.beginRenderPass({colorAttachments:[{view:i.getCurrentTexture().createView(),loadOp:`clear`,storeOp:`store`,clearValue:{r:0,g:0,b:0,a:0}}]});g.setPipeline(s),g.setBindGroup(0,l),g.draw(4,7500),g.end(),r.queue.submit([h.finish()])},destroy:()=>{c.destroy(),r.destroy()}}}function y(e,t){let n=e.getContext(`2d`);if(!n)return null;let r=1,i=1,a={x:0,y:0,z:0},o=(e,t,n)=>{let r=Math.min(1,Math.max(0,(n-e)/(t-e)));return r*r*(3-2*r)};return{resize:(e,t)=>{r=e,i=t},frame:(e,c,l,u,d,h)=>{let g=`rgb(${d.tint.map(e=>Math.round(e*255)).join(` `)})`;n.clearRect(0,0,r,i),n.fillStyle=g,n.globalCompositeOperation=`lighter`;let _=1+(m(e)-1)*l,v=Math.min(r,i)/2,y=v*.6/2*_,b=t(),[x,S,C,w]=u.rect,T=u.feather[0]*r/2,E=u.feather[1]*i/2,D=(e,t)=>(1-o(.56,.97,Math.hypot(e-r/2,t-i/2)/v))*o(0,1,Math.min((e-(x+1)*r/2)/T,((C+1)*r/2-e)/T,(t-(1-w)*i/2)/E,((1-S)*i/2-t)/E)),O=e*.08+h.phase*.22;for(let t=0;t<1600;t+=1){let o=1-t/1599*2,u=Math.sqrt(1-o*o),m=2.39996323*t+O,g=t*.7548776662%1,_=l*f(e,g*.16+.04+(1-o)*.07),v=p(a,Math.cos(m)*u,o,Math.sin(m)*u,_,g,e),x=d.amp>0?s(Math.hypot(v.x,v.y,v.z)*.62,d.front,d.amp):0;if(x>0){let e=1+.09*x;v.x*=e,v.y*=e,v.z*=e}let S=h.listen*Math.sin((1-v.z)*8+e*6)*Math.max(0,v.z),C=h.speak*Math.sin(Math.abs(o)*9-e*8)*(1-o*o),w=1+.06*Math.sin(e*.6+h.phase*1.4+t+o*4)*(.4+c)+.12*S+.14*C,T=h.think>.01?1+h.think*(1.4*(.5+.5*Math.sin(m*3+o*7-e*2.2))**3-.6):1,E=1/(2.2-v.z),k=Math.min(1,Math.max(0,v.z*.5+.5)),A=r/2+v.x*y*w*E*1.7,j=i/2+v.y*y*w*E*1.7,M=D(A,j);if(M<.002)continue;let N=(1.2+2.4*k)*b*(.8+.4*c)*(.35+.65*M),P=d.glow*(1+1.4*x);n.globalAlpha=Math.min(1,(.35+.65*k)*(.6+.4*c)*(1-.26*Math.abs(_))*M*P*T*(1+.6*(S+C))),n.fillRect(A-N/2,j-N/2,N,N)}n.strokeStyle=g,n.lineWidth=Math.max(1,b*1.2);for(let[t,[a,o,s]]of[[1.42,.42,9],[1.56,-.55,14]].entries()){let l=t?-1:1,u=Math.PI*2*y*a;n.globalAlpha=(.35+.35*c)*d.glow,n.setLineDash([u/s*.5,u/s*.5]),n.lineDashOffset=-l*40*(e*.3+h.phase),n.beginPath(),n.ellipse(r/2,i/2,y*a,y*a*.34,o,0,Math.PI*2),n.stroke()}n.setLineDash([]),n.globalAlpha=1},destroy:()=>{}}}function b(t,n,r,i,a,s=null){let l=()=>performance.timeOrigin+performance.now(),f=null,p={at:-1/0,strength:0},m=0,h=0,g=0,_={base:[...c],drift:null,depth:0},b=[...c],x={front:0,amp:0,tint:d(0).tint,glow:1},S=`webgpu`,C=!1,w=0,T=r,E=r,D={phase:0,listen:0,think:0,speak:0},O=`idle`,k=0,A=0,j=i,M=!0,N={rect:[-1,-1,1,1],feather:[.08,.08]},P={width:1,height:1,dpr:1},F=1,I=!1,L=!1,R=!1,z=0,B=()=>{let e=L?1.25:S===`canvas`||P.touch?2:3,n=Math.max(Math.min(P.dpr,e)*F,P.dpr>1?1:.7),r=P.touch?25e5:8294400;P.width*P.height*n*n>r&&(n=Math.sqrt(r/Math.max(1,P.width*P.height)));let i=Math.max(1,Math.round(P.width*n)),o=Math.max(1,Math.round(P.height*n));t.width!==i&&(t.width=i),t.height!==o&&(t.height=o),f?.resize(t.width,t.height),a({type:`info`,quality:F.toFixed(2)})},V=0,H=[],U=0,W=[],G=t=>{if(U&&W.length<4e4&&W.push(t-U),U=t,V&&t-V<250&&H.push(t-V),V=t,H.length<60)return;let n=H.reduce((e,t)=>e+t,0)/H.length,r=H.sort((e,t)=>e-t)[6];H.length=0;let i=e({quality:F,throttle:I},n,r),a=i.quality>F||I&&!i.throttle;z=a?z+1:0,a&&z<6||(z=0,I=i.throttle,Math.abs(i.quality-F)>.01&&(F=i.quality,B()))},K=0,q=()=>j||s!==null,J=!1,Y=e=>{if(C||!f)return;G(e);let t=l(),r=g?Math.min(.25,(t-g)/1e3):0,i=q()||!g?1:1-Math.exp(-r*3.5);g=t,h+=(m-h)*i;let c=e=>q()?1:1-Math.exp(-r*e);T+=(E-T)*c(2.6);let v=s??(j?0:(t-n)/1e3);D.phase=q()?v*T:D.phase+r*T;let y=.22+.78*k;D.listen+=((O===`listening`?y:0)-D.listen)*c(9),D.speak+=((O===`speaking`?y:0)-D.speak)*c(9),D.think+=((O===`thinking`?1:O===`responding`?.6:0)-D.think)*c(2.2),A+=((O===`idle`||O===`error`?0:1)-A)*c(2.4);let S=u(_,v,q());for(let e=0;e<3;e+=1)b[e]+=(S[e]-b[e])*i;let P=d(h,b),F=j?0:Math.min(1,Math.max(0,(v-1.2)/3)),L=F*F*(3-2*F)*(1-.86*A),z=q()?{front:0,amp:0}:o((t-p.at)/1e3,p.strength);x.front=z.front,x.amp=z.amp,x.tint=P.tint,x.glow=P.glow,K+=1,(!I&&!R||K%2!=1||q())&&f.frame(v,Math.min(T,P.energyCap),L,N,x,D),s!==null&&!J&&(J=!0,a({type:`info`,qa:`ready`})),!q()&&M&&(w=requestAnimationFrame(Y))},X=()=>{cancelAnimationFrame(w),V=0,U=0,M&&(w=requestAnimationFrame(Y))};return(async()=>{f=await v(t).catch(()=>null),f||=(S=`canvas`,y(t,()=>P.dpr)),C||!f?f?.destroy():(a({type:`info`,backend:S}),B(),X())})(),{send(e){switch(e.type){case`size`:P=e,B(),q()&&X();break;case`clip`:N=e.clip,q()&&X();break;case`energy`:E=e.target,q()&&(T=E,X());break;case`mode`:O=e.state,k=Math.min(1,Math.max(0,e.level)),q()&&X();break;case`reduced`:j=e.reduced,X();break;case`visible`:M=e.visible,X();break;case`pulse`:if(!q()){let t=o((l()-p.at)/1e3,p.strength).amp;e.strength>=t&&(p.at=l(),p.strength=Math.max(0,Math.min(1,e.strength)))}break;case`power`:L=e.saver,R=L&&e.rest===!0,B();break;case`mood`:m=+!!e.offline,q()&&X();break;case`palette`:_=e.palette,q()&&X();break;case`stats`:a({type:`stats`,intervals:W.splice(0)})}},destroy(){C=!0,cancelAnimationFrame(w),f?.destroy()}}}const x=self;let S=null;typeof document<`u`?self.nxsCoreEngine=b:x.onmessage=e=>{let t=e.data;t.type===`init`?S=b(t.canvas,t.startedAt,t.energy,t.reduced,e=>x.postMessage(e),t.still):S?.send(t)},typeof document>`u`&&x.postMessage({type:`loaded`});