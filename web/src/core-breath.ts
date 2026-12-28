/**
 * @module web/core-breath
 * @description Respiro del nucleo in secondi reali, per il motore dell'app: adatta il modulo condiviso
 * `nexus-core` (tempo ambiente) e ne porta la traduzione WGSL esatta. Funzione pura del tempo: identica a
 * 30/60/120/144 Hz.
 */
import { ambientTime, coreBreath as breathShared, coreZoom as zoomShared, CORE_BREATH_PERIOD, CORE_BREATH_RATE } from './nexus-core.ts';

// Estensione esplicita: i test Node eseguono questo file direttamente (type stripping, nessun bundler).
export { CORE_BREATH_PERIOD, CORE_BREATH_RATE } from './nexus-core.ts';

/** Respiro a `time` secondi reali (vedi `coreBreath` del modulo condiviso). */
export const coreBreath = (time: number, stagger: number) => breathShared(ambientTime(time), stagger);

export const coreZoom = (time: number) => zoomShared(ambientTime(time));

/**
 * Traduzione WGSL di coreBreath (cb) / breatheCorePoint (bp) / coreZoom (cz), stesse costanti, tempo reale.
 * Scritta compatta di proposito: il testo dello shader non passa dal minificatore e conta nel budget d'avvio.
 */
export const CORE_BREATH_WGSL = /* wgsl */ `
fn sm(t:f32)->f32{let x=clamp(t,0.,1.);return x*x*x*(x*(x*6.-15.)+10.);}
fn cb(t:f32,g:f32)->f32{let c=t*${CORE_BREATH_RATE}/${CORE_BREATH_PERIOD}.-g;let i=floor(c);let h=c-i;let s=sm((h-.34)/.22)*(1.-sm((h-.66)/.3));return select(-s,s,fract(i*.5)<.25);}
fn bp(p:vec3f,b:f32,e:f32,t0:f32)->vec3f{let s=abs(b);if(s<.0001){return p;}let t=t0*${CORE_BREATH_RATE};let w=sin(p.x*4.1+t*.21+e*6.2831853)*1.7+cos(p.y*3.3-t*.17)*1.7;let f=vec2f(cos(w),sin(w));let o=b>0.;let k=select(1.-.58*s*(.55+.45*e),1.+.44*s*(.6+.4*e),o);let a=select(-1.05,.38,o)*s;let c=cos(a);let n=sin(a);return vec3f(vec2f(p.x*c-p.y*n,p.x*n+p.y*c)*k+f*select(.035,.13,o)*s,p.z*k+select(0.,sin(w*1.3+e*6.2831853)*.1*s,o));}
fn cz(t:f32)->f32{return 1.+.1*cb(t,-.03)+.018*sin(t*${CORE_BREATH_RATE}*6.2831853/(${CORE_BREATH_PERIOD}./3.));}
`;

/**
 * Traduzione WGSL di `coreStar` + `placeStar`: `k` 0 corpo, 1 polvere, 2 cuore; `q` = (galassia, voce, verso fuori, giro).
 * Torna la posizione e, in w, la luce della voce.
 */
export const CORE_STAR_WGSL = /* wgsl */ `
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
`;
