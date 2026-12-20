var e=e=>e.replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]);function t(t){return t.replace(/\r\n/g,`
`).split(/(```[^\n]*\n[\s\S]*?```)/g).map(t=>{let n=t.match(/^```([^\n]*)\n([\s\S]*?)```$/);return n?`<pre><code>${e(n[2].replace(/\n$/,``))}</code></pre>`:t.split(/\n{2,}/).map(e=>e.trim()).filter(Boolean).map(t=>{let n=t=>e(t).replace(/`([^`]+)`/g,`<code>$1</code>`).replace(/\*\*([^*]+)\*\*/g,`<strong>$1</strong>`),r=t.match(/^(#{1,3})\s+(.+)$/);if(r)return`<h${r[1].length+2}>${n(r[2])}</h${r[1].length+2}>`;let i=t.split(`
`);if(i.every(e=>/^\s*(?:[-*]|\d+\.)\s+/.test(e))){let e=/^\s*\d+\./.test(i[0]),t=i.map(e=>`<li>${n(e.replace(/^\s*(?:[-*]|\d+\.)\s+/,``))}</li>`).join(``);return e?`<ol>${t}</ol>`:`<ul>${t}</ul>`}return`<p>${i.map(n).join(`<br>`)}</p>`}).join(``)}).join(``)}var n=`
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
footer{color:var(--mist);font-size:12px;text-align:center;margin-top:40px}
@media (max-width:560px){main{padding:32px 14px 56px}article.user{margin-left:0}}
@media print{body{background:#fff;color:#111}article{background:none;border-color:#ccc}.who{color:#055}}
`;function r(r,i=new Date){let a=e(r.title||`Conversazione`);return`<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<meta name="referrer" content="no-referrer">
<title>${a} · NexusNXS</title>
<style>${n}</style>
</head>
<body>
<main>
<header><div class="core" aria-hidden="true"></div><div><h1>${a}</h1><div class="meta">Conversazione con NexusNXS · esportata il ${e(i.toLocaleString(`it-IT`,{dateStyle:`long`,timeStyle:`short`}))}</div></div></header>
${r.messages.filter(e=>e.content&&!e.error).map(e=>{let n=e.role===`user`;return`<article class="${n?`user`:`assistant`}"><div class="who">${n?`Tu`:`NexusNXS`}</div>${t(e.content)}</article>`}).join(`
`)}
<footer>Pagina creata da NexusNXS sul tuo dispositivo. Nessun dato è stato inviato in rete.</footer>
</main>
</body>
</html>
`}function i(e){let t=URL.createObjectURL(new Blob([r(e)],{type:`text/html;charset=utf-8`})),n=document.createElement(`a`);n.href=t,n.download=`${e.title.replace(/[^\p{L}\p{N} _-]+/gu,``).trim().slice(0,60)||`conversazione`}.html`,n.click(),window.setTimeout(()=>URL.revokeObjectURL(t),1e3)}function a(e){let t=e.messages.filter(e=>e.content&&!e.error).map(e=>`## ${e.role===`user`?`Tu`:`NexusNXS`}

${e.content}`).join(`

`),n=URL.createObjectURL(new Blob([`# ${e.title}

${t}
`],{type:`text/markdown;charset=utf-8`})),r=document.createElement(`a`);r.href=n,r.download=`${e.title.replace(/[^\p{L}\p{N} _-]+/gu,``).trim().slice(0,60)||`conversazione`}.md`,r.click(),window.setTimeout(()=>URL.revokeObjectURL(n),1e3)}export{a as exportConversationMarkdown,i as exportConversationPage};