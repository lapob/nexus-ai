import{t as e}from"./math-text-CkZkDBGq.js";var t=e=>e.replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]);function n(n){return n.split(/(`[^`]+`|\$\$[^$]+\$\$|\$[^$\s](?:[^$]*[^$\s])?\$(?!\d)|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/g).map(n=>/^(?:\$|\\[([])/.test(n)&&n.length>2?t(e(n.replace(/^(?:\$\$?|\\[([])|(?:\$\$?|\\[)\]])$/g,``).trim())):/^`[^`]+`$/.test(n)?`<code>${t(n.slice(1,-1))}</code>`:t(n).replace(/\[([^\]]+)\]\(((?:https?:|mailto:)[^)\s]+)\)/g,(e,t,n)=>t===n?n:`${t} (${n})`).replace(/\*\*([^*]+)\*\*/g,`<strong>$1</strong>`).replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=$|[\s).,;:!?])/g,`$1<em>$2</em>`)).join(``)}var r=/^\s*```/,i=/^(\s*)([-*+]|\d+[.)])\s+(.*)$/,a=/^(#{1,6})\s+(.+)$/,o=/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/,s=/^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$/,c=e=>e.trim().replace(/^\||\|$/g,``).split(/(?<!\\)\|/).map(e=>e.trim().replace(/\\\|/g,`|`));function l(e){let t=Math.min(...e.map(e=>e.match(i)?.[1].length??1/0)),r=[],a=!1,o=1;for(let n of e){let e=n.match(i);e&&e[1].length<t+2?(r.length||(a=/\d/.test(e[2]),o=Number.parseInt(e[2],10)||1),r.push({text:e[3],nested:[]})):r.length&&r[r.length-1].nested.push(n)}let s=r.map(({text:e,nested:t})=>{let r=t.filter(e=>e.trim()),a=e.match(/^\[([ xX])\]\s+(.*)$/),o=a?`${a[1]===` `?`☐`:`☑`} ${n(a[2])}`:n(e),s=r.findIndex(e=>i.test(e)),c=r.slice(0,s<0?void 0:s).map(e=>`<br>${n(e.trim())}`).join(``);return`<li${a?` class="task"`:``}>${o}${c}${s<0?``:l(r.slice(s))}</li>`}).join(``);return a?`<ol${o>1?` start="${o}"`:``}>${s}</ol>`:`<ul>${s}</ul>`}function u(e){let d=e.replace(/\r\n/g,`
`).split(`
`),f=[],p=0,m=e=>d[e].includes(`|`)&&e+1<d.length&&s.test(d[e+1]);for(;p<d.length;){let e=d[p];if(!e.trim()){p++;continue}if(r.test(e)){let e=p+1;for(;e<d.length&&!/^\s*```\s*$/.test(d[e]);)e++;f.push(`<pre><code>${t(d.slice(p+1,e).join(`
`))}</code></pre>`),p=e+1;continue}let s=e.match(a);if(s){let e=Math.min(6,s[1].length+2);f.push(`<h${e}>${n(s[2])}</h${e}>`),p++;continue}if(o.test(e)){f.push(`<hr>`),p++;continue}if(m(p)){let t=c(d[p+1]).map(e=>/^:-+:$/.test(e)?`center`:/-:$/.test(e)?`right`:``),r=(e,r)=>`<tr>${t.map((t,i)=>`<${r}${t?` class="${t}"`:``}>${n(e[i]??``)}</${r}>`).join(``)}</tr>`,i=r(c(e),`th`),a=[];for(p+=2;p<d.length&&d[p].includes(`|`)&&d[p].trim();p++)a.push(r(c(d[p]),`td`));f.push(`<table><thead>${i}</thead><tbody>${a.join(``)}</tbody></table>`);continue}if(/^\s*>/.test(e)){let e=[];for(;p<d.length&&/^\s*>/.test(d[p]);p++)e.push(d[p].replace(/^\s*>\s?/,``));f.push(`<blockquote>${u(e.join(`
`))}</blockquote>`);continue}if(i.test(e)){let e=[];for(;p<d.length;p++){let t=d[p];if(t.trim()?!i.test(t)&&!/^\s{2,}\S/.test(t):!(p+1<d.length&&(i.test(d[p+1])||/^\s{2,}\S/.test(d[p+1]))))break;e.push(t)}f.push(l(e));continue}let h=[];for(;p<d.length&&d[p].trim()&&!(h.length&&(r.test(d[p])||a.test(d[p])||o.test(d[p])||i.test(d[p])||/^\s*>/.test(d[p])||m(p)));p++)h.push(n(d[p].trim()));f.push(`<p>${h.join(`<br>`)}</p>`)}return f.join(``)}var d=`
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
`;function f(e){return e.filter(e=>e.content&&!e.error).map(e=>{let n=e.role===`user`,r=(e.sources??[]).filter(e=>e.url),i=r.length?`<div class="cited">Fonti<ol>${r.map(e=>`<li>${t(e.title||e.url||``)}${e.title?`<br>${t(e.url??``)}`:``}</li>`).join(``)}</ol></div>`:``;return`<article class="${n?`user`:`assistant`}"><div class="who">${n?`Tu`:`NexusNXS`}</div>${u(e.content)}${i}</article>`}).join(`
`)}function p(e,n=new Date){let r=t(e.title||`Conversazione`);return`<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<meta name="referrer" content="no-referrer">
<title>${r} · NexusNXS</title>
<style>${d}</style>
</head>
<body>
<main>
<header><div class="core" aria-hidden="true"></div><div><h1>${r}</h1><div class="meta">Conversazione con NexusNXS · esportata il ${t(n.toLocaleString(`it-IT`,{dateStyle:`long`,timeStyle:`short`}))}</div></div></header>
${f(e.messages)}
<footer>Pagina creata da NexusNXS sul tuo dispositivo. Nessun dato è stato inviato in rete.</footer>
</main>
</body>
</html>
`}var m=e=>e.replace(/[^\p{L}\p{N} _-]+/gu,``).trim().slice(0,60)||`conversazione`;function h(e){let t=URL.createObjectURL(new Blob([p(e)],{type:`text/html;charset=utf-8`})),n=document.createElement(`a`);n.href=t,n.download=`${m(e.title)}.html`,n.click(),window.setTimeout(()=>URL.revokeObjectURL(t),1e3)}function g(e){let t=e.messages.filter(e=>e.content&&!e.error).map(e=>`## ${e.role===`user`?`Tu`:`NexusNXS`}

${e.content}`).join(`

`),n=URL.createObjectURL(new Blob([`# ${e.title}

${t}
`],{type:`text/markdown;charset=utf-8`})),r=document.createElement(`a`);r.href=n,r.download=`${m(e.title)}.md`,r.click(),window.setTimeout(()=>URL.revokeObjectURL(n),1e3)}function _(e,n=new Date){let r=t(n.toLocaleString(`it-IT`,{dateStyle:`long`,timeStyle:`short`}));return`<header><i class="sheet-core"></i><div><h1>${t(e.title||`Conversazione`)}</h1><p>Conversazione con NexusNXS, ${r}</p></div></header>${f(e.messages)}`}async function v(e,t){if(!t&&typeof window.print!=`function`)return`unavailable`;document.querySelector(`.print-sheet`)?.remove();let n=document.createElement(`div`);n.className=`print-sheet`,n.setAttribute(`aria-hidden`,`true`),n.append(...new DOMParser().parseFromString(_(e),`text/html`).body.childNodes),document.body.append(n);let r=document.documentElement,i=document.title;r.dataset.printing=`true`;let a=()=>{n.remove(),delete r.dataset.printing,document.title=i};if(t)try{return(await t(m(e.title))).status===`saved`?`saved`:`cancelled`}finally{a()}return document.title=m(e.title),window.addEventListener(`afterprint`,a,{once:!0}),window.print(),`dialog`}export{g as exportConversationMarkdown,h as exportConversationPage,v as exportConversationPdf};