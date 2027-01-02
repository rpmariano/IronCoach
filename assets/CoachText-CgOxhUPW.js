import{i as e,n as t}from"./rolldown-runtime-8BhlS34s.js";import{i as n,t as r}from"./react-vendor-CCUcxe01.js";function i({children:e}){if(!e)return null;let t=String(e);t=t.replace(/^##\s+(.*)/gm,`
**$1**
`);let n=RegExp(`^[-*]\\s+(Pequeno-almoço:|Almoço:|Lanche pré-treino:|Lanche pós-treino:|Lanche da manhã:|Lanche da tarde:|Lanche:|Jantar:|Ceia:)`,`gim`);t=t.replace(n,`$1`),t=t.replace(s,e=>`
`+e),t=t.replace(/([.!?])\s+(?=[A-ZÀ-ÖØ-Þ])/g,`$1

`);let r=t.split(`
`);return(0,o.jsx)(`div`,{className:`coach-text space-y-1`,children:r.map((e,t)=>{let n=e.trim();if(n===``)return(0,o.jsx)(`div`,{className:`h-1.5`},t);let r=n.split(/(\*\*.*?\*\*)/g).map((e,t)=>e.startsWith(`**`)&&e.endsWith(`**`)?(0,o.jsx)(`strong`,{className:`font-bold`,children:e.slice(2,-2)},t):(0,o.jsx)(a.Fragment,{children:e},t));return n.startsWith(`- `)||n.startsWith(`* `)?(0,o.jsx)(`li`,{className:`ml-4 list-disc my-1 marker:text-[var(--ok)]`,children:r},t):(0,o.jsx)(`p`,{className:`my-1.5 leading-relaxed`,children:r},t)})})}var a,o,s,c=t((()=>{a=e(n()),o=r(),s=/(Pequeno-almoço:|Almoço:|Lanche pré-treino:|Lanche pós-treino:|Lanche da manhã:|Lanche da tarde:|Lanche:|Jantar:|Ceia:)/gi}));export{c as n,i as t};