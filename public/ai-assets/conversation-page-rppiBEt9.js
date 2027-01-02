import{r as e,t}from"./index-DI-G1QrS.js";import{t as n}from"./math-text-BoXunmFZ.js";var r=e=>e.replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]);function i(e){return e.split(/(`[^`]+`|\$\$[^$]+\$\$|\$[^$\s](?:[^$]*[^$\s])?\$(?!\d)|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/g).map(e=>/^(?:\$|\\[([])/.test(e)&&e.length>2?r(n(e.replace(/^(?:\$\$?|\\[([])|(?:\$\$?|\\[)\]])$/g,``).trim())):/^`[^`]+`$/.test(e)?`<code>${r(e.slice(1,-1))}</code>`:r(e).replace(/\[([^\]]+)\]\(((?:https?:|mailto:)[^)\s]+)\)/g,(e,t,n)=>t===n?n:`${t} (${n})`).replace(/\*\*([^*]+)\*\*/g,`<strong>$1</strong>`).replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=$|[\s).,;:!?])/g,`$1<em>$2</em>`)).join(``)}var a=/^\s*```/,o=/^(\s*)([-*+]|\d+[.)])\s+(.*)$/,s=/^(#{1,6})\s+(.+)$/,c=/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/,l=/^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$/,u=e=>e.trim().replace(/^\||\|$/g,``).split(/(?<!\\)\|/).map(e=>e.trim().replace(/\\\|/g,`|`));function d(e){let t=Math.min(...e.map(e=>e.match(o)?.[1].length??1/0)),n=[],r=!1,a=1;for(let i of e){let e=i.match(o);e&&e[1].length<t+2?(n.length||(r=/\d/.test(e[2]),a=Number.parseInt(e[2],10)||1),n.push({text:e[3],nested:[]})):n.length&&n[n.length-1].nested.push(i)}let s=n.map(({text:e,nested:t})=>{let n=t.filter(e=>e.trim()),r=e.match(/^\[([ xX])\]\s+(.*)$/),a=r?`${r[1]===` `?`☐`:`☑`} ${i(r[2])}`:i(e),s=n.findIndex(e=>o.test(e)),c=n.slice(0,s<0?void 0:s).map(e=>`<br>${i(e.trim())}`).join(``);return`<li${r?` class="task"`:``}>${a}${c}${s<0?``:d(n.slice(s))}</li>`}).join(``);return r?`<ol${a>1?` start="${a}"`:``}>${s}</ol>`:`<ul>${s}</ul>`}function f(e){let t=e.replace(/\r\n/g,`
`).split(`
`),n=[],p=0,m=e=>t[e].includes(`|`)&&e+1<t.length&&l.test(t[e+1]);for(;p<t.length;){let e=t[p];if(!e.trim()){p++;continue}if(a.test(e)){let e=p+1;for(;e<t.length&&!/^\s*```\s*$/.test(t[e]);)e++;n.push(`<pre><code>${r(t.slice(p+1,e).join(`
`))}</code></pre>`),p=e+1;continue}let l=e.match(s);if(l){let e=Math.min(6,l[1].length+2);n.push(`<h${e}>${i(l[2])}</h${e}>`),p++;continue}if(c.test(e)){n.push(`<hr>`),p++;continue}if(m(p)){let r=u(t[p+1]).map(e=>/^:-+:$/.test(e)?`center`:/-:$/.test(e)?`right`:``),a=(e,t)=>`<tr>${r.map((n,r)=>`<${t}${n?` class="${n}"`:``}>${i(e[r]??``)}</${t}>`).join(``)}</tr>`,o=a(u(e),`th`),s=[];for(p+=2;p<t.length&&t[p].includes(`|`)&&t[p].trim();p++)s.push(a(u(t[p]),`td`));n.push(`<table><thead>${o}</thead><tbody>${s.join(``)}</tbody></table>`);continue}if(/^\s*>/.test(e)){let e=[];for(;p<t.length&&/^\s*>/.test(t[p]);p++)e.push(t[p].replace(/^\s*>\s?/,``));n.push(`<blockquote>${f(e.join(`
`))}</blockquote>`);continue}if(o.test(e)){let e=[];for(;p<t.length;p++){let n=t[p];if(n.trim()?!o.test(n)&&!/^\s{2,}\S/.test(n):!(p+1<t.length&&(o.test(t[p+1])||/^\s{2,}\S/.test(t[p+1]))))break;e.push(n)}n.push(d(e));continue}let h=[];for(;p<t.length&&t[p].trim()&&!(h.length&&(a.test(t[p])||s.test(t[p])||c.test(t[p])||o.test(t[p])||/^\s*>/.test(t[p])||m(p)));p++)h.push(i(t[p].trim()));n.push(`<p>${h.join(`<br>`)}</p>`)}return n.join(``)}var p=`
:root{color-scheme:dark;--ink:#05090b;--ice:#e6f4f4;--mist:#8fa9aa;--cyan:#6ddedb;--edge:rgba(109,222,219,.16)}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(120% 80% at 50% -10%,#0d2426 0%,#061012 45%,var(--ink) 100%) fixed;color:var(--ice);
font:16px/1.65 "Geist","Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:760px;margin:0 auto;padding:56px 22px 80px}
header{display:flex;align-items:center;gap:14px;margin-bottom:36px}
.core{width:34px;height:34px;border-radius:50%;flex:none;background:radial-gradient(circle,#c9fffd 0 18%,var(--cyan) 30%,rgba(109,222,219,.15) 62%,transparent 70%);box-shadow:0 0 28px rgba(109,222,219,.45)}
h1{font-size:24px;line-height:1.25;margin:0;font-weight:600;letter-spacing:-.01em}
.meta{color:var(--mist);font-size:13px;margin-top:2px}
article{margin:0 0 18px;padding:16px 20px;border:1px solid var(--edge);border-radius:20px;background:linear-gradient(180deg,rgba(18,40,42,.72),rgba(8,20,22,.72))}
article.user{background:linear-gradient(180deg,rgba(14,52,54,.6),rgba(7,30,32,.6));margin-left:12%}
.who{font-size:12px;color:var(--cyan);letter-spacing:.04em;margin-bottom:6px}
p,ul,ol{margin:.45em 0}h3,h4,h5{margin:.9em 0 .3em;font-weight:600}
code{font-family:"Geist Mono",ui-monospace,Consolas,monospace;font-size:.9em;background:rgba(109,222,219,.08);padding:.1em .35em;border-radius:6px}
pre{background:#030708;border:1px solid var(--edge);border-radius:14px;padding:14px 16px;overflow:auto}
pre code{background:none;padding:0}
table{border-collapse:collapse;width:100%;margin:.8em 0;font-size:14px}th,td{padding:8px 10px;text-align:left;vertical-align:top;border-bottom:1px solid var(--edge)}th{color:var(--cyan);font-weight:600}.right{text-align:right}.center{text-align:center}
blockquote{margin:.8em 0;padding:.1em 0 .1em 16px;border-left:2px solid var(--cyan);color:var(--mist)}hr{border:0;border-top:1px solid var(--edge);margin:1.4em 0}
.task{list-style:none;margin-left:-1.35em}
.cited{margin-top:12px;font-size:13px;color:var(--mist);overflow-wrap:anywhere}
footer{color:var(--mist);font-size:12px;text-align:center;margin-top:40px}
@media (max-width:560px){main{padding:32px 14px 56px}article.user{margin-left:0}}
@media print{body{background:#fff;color:#111}article{background:none;border-color:#ccc}.who{color:#055}}
`;function m(t){return t.filter(e=>e.content&&!e.error).map(t=>{let n=t.role===`user`,i=(t.sources??[]).filter(e=>e.url),a=i.length?`<div class="cited">${e(666,`Fonti`)}<ol>${i.map(e=>`<li>${r(e.title||e.url||``)}${e.title?`<br>${r(e.url??``)}`:``}</li>`).join(``)}</ol></div>`:``;return`<article class="${n?`user`:`assistant`}"><div class="who">${n?e(756,`Tu`):`NexusNXS`}</div>${f(t.content)}${a}</article>`}).join(`
`)}function h(n,i=new Date){let a=r(n.title||e(757,`Conversazione`)),o=r(i.toLocaleString(t,{dateStyle:`long`,timeStyle:`short`})),s=m(n.messages);return`<!DOCTYPE html>
<html lang="${t}" dir="auto">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<meta name="referrer" content="no-referrer">
<title>${a} · NexusNXS</title>
<style>${p}</style>
</head>
<body>
<main>
<header><div class="core" aria-hidden="true"></div><div><h1>${a}</h1><div class="meta">${e(943,`Conversazione con NexusNXS`)} · ${o}</div></div></header>
${s}
</main>
</body>
</html>
`}var g=e=>e.replace(/[^\p{L}\p{N} _-]+/gu,``).trim().slice(0,60)||`NexusNXS`;function _(e,t,n){let r=URL.createObjectURL(new Blob([e],{type:`text/${t};charset=utf-8`})),i=document.createElement(`a`);i.href=r,i.download=n,i.click(),window.setTimeout(()=>URL.revokeObjectURL(r),1e3)}function v(e){_(h(e),`html`,`${g(e.title)}.html`)}function y(t){let n=t.messages.filter(e=>e.content&&!e.error).map(t=>`## ${t.role===`user`?e(756,`Tu`):`NexusNXS`}

${t.content}`).join(`

`);_(`# ${t.title}

${n}
`,`markdown`,`${g(t.title)}.md`)}function b(n,i=new Date){let a=r(i.toLocaleString(t,{dateStyle:`long`,timeStyle:`short`}));return`<header><i class="sheet-core"></i><div><h1>${r(n.title||e(757,`Conversazione`))}</h1><p>${e(943,`Conversazione con NexusNXS`)}, ${a}</p></div></header>${m(n.messages)}`}async function x(e,t){if(!t&&typeof window.print!=`function`)return`unavailable`;document.querySelector(`.print-sheet`)?.remove();let n=document.createElement(`div`);n.className=`print-sheet`,n.setAttribute(`aria-hidden`,`true`),n.append(...new DOMParser().parseFromString(b(e),`text/html`).body.childNodes),document.body.append(n);let r=document.documentElement,i=document.title;r.dataset.printing=`true`;let a=()=>{n.remove(),delete r.dataset.printing,document.title=i};if(t)try{return(await t(g(e.title))).status===`saved`?`saved`:`cancelled`}finally{a()}return document.title=g(e.title),window.addEventListener(`afterprint`,a,{once:!0}),window.print(),`dialog`}export{y as exportConversationMarkdown,v as exportConversationPage,x as exportConversationPdf};