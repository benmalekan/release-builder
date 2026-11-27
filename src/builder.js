(()=>{
'use strict';
const S=JSON.parse(document.getElementById('state').textContent);
const RO=!!S.readonly;
const root=document.getElementById('root');
const note=document.getElementById('note'), nk=note.querySelector('.nk'), nb=note.querySelector('.nb');
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const TERM=/\[\[(.+?)\|(\w+)\]\]/g;
const TOKEN=/\{(ref|num):(\w+)\}|\{(\w+)\}/g;
const SYS={participant_name:'Participant name',notes_version:'Notes version',library_version:'Library version'};
const clone=o=>JSON.parse(JSON.stringify(o));
let detOpen=false, editing=false, dirty=false, unlocked=false, snapshot=RO?null:clone(S), saveHandle=null, exportPanel=null;
const P=()=>RO?null:S.participant;

/* ---------- assembly ---------- */
function fmtDate(v){ if(!/^\d{4}-\d{2}-\d{2}$/.test(v||'')) return v; const [y,m,d]=v.split('-').map(Number);
  return new Date(y,m-1,d).toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'}); }
function included(c,p){ if(c.kind==='standard') return true; if(!p) return true;
  if(c.kind==='optional') return !!p.include?.[c.id]; if(c.kind==='minor') return !!p.minor; if(c.kind==='alt') return !p.include?.[c.instead]; return false; }
function pick(v,inc){ if(v&&typeof v==='object'){ for(const k of Object.keys(v)) if(k!=='_'&&inc.has(k)) return v[k]; return v._??''; } return v??''; }
function assemble(p){
  const lib=!p, inc=new Set(), nums={}, errors=[], needed=new Set(), custom=[];
  const cls=S.clauses.filter(c=>included(c,p)); cls.forEach(c=>inc.add(c.id));
  let n=0; cls.forEach(c=>{ if(c.numbered!==false) nums[c.id]=String(++n); });
  const vals={participant_name:p?.name||'',notes_version:S.meta.notesVersion,library_version:S.meta.libraryVersion,...(p?.values||{})};
  const r=(str,track)=>String(str??'').replace(TOKEN,(m,kind,id,f)=>{
    if(kind){ if(!nums[id]){ if(track) errors.push(`A reference points to a section that isn't in this release (${id}).`); return kind==='ref'?'[missing section]':'?'; } return kind==='ref'?'Section '+nums[id]:nums[id]; }
    const label=(S.fields[f]?.label)||SYS[f]||f; if(track) needed.add(f);
    const v=vals[f]; if(lib||!v) return '['+label+']'; return S.fields[f]?.type==='date'?fmtDate(v):v; });
  const clauses=cls.map(c=>{ const ov=p?.overrides?.[c.id]; if(ov!=null) custom.push(c);
    return {id:c.id,n:nums[c.id]||'',title:c.title,kind:c.kind,added:!!c.added,custom:ov!=null,label:c.label,
      text:r(ov!=null?ov:c.text,true),plain:r(c.plain,false),raw:ov!=null?ov:c.text}; });
  const used=new Set(); clauses.forEach(c=>{ for(const m of c.raw.matchAll(TERM)) used.add(m[2]); });
  const pinc=lib?new Set(S.clauses.filter(c=>c.kind==='standard').map(c=>c.id)):inc;
  const notes={}; used.forEach(k=>notes[k]=r(pick(S.notes[k],pinc),false));
  const summary=S.summary.filter(s=>(!s.when||inc.has(s.when))&&(!s.unless||!inc.has(s.unless))||lib)
    .map(s=>({i:S.summary.indexOf(s),h:s.h,b:r(lib?s.b:pick({_:s.b,...(s.alt||{})},inc),false),s:r(s.s,false),when:s.when,alt:s.alt}));
  const missing=S.missing.filter(m=>lib||!m.unless||!inc.has(m.unless)).map(m=>({i:S.missing.indexOf(m),t:r(lib?m.t:pick({_:m.t,...(m.alt||{})},inc),false),unless:m.unless}));
  const missingFields=p?[...needed].filter(f=>!vals[f]):[];
  const warnings=cls.filter(c=>c.warning&&p).map(c=>({title:c.title,w:c.warning}));
  return {clauses,notes,summary,missing,errors:[...new Set(errors)],missingFields,warnings,custom,inc};
}
function contractChanges(){
  const b=S.baseline||{texts:{}}, ids=new Set([...Object.keys(b.texts),...S.clauses.map(c=>c.id)]);
  return [...ids].filter(id=>{ const c=S.clauses.find(x=>x.id===id); return !c||c.text!==b.texts[id]; });
}

/* ---------- rendering ---------- */
function renderText(t){ let out='',last=0;
  t.replace(TERM,(m,ph,k,i)=>{ out+=esc(t.slice(last,i)).replace(/\n/g,'<br>')+`<span class="term" role="button" tabindex="0" data-k="${esc(k)}" aria-expanded="false">${esc(ph)}</span>`; last=i+m.length; return m; });
  return out+esc(t.slice(last)).replace(/\n/g,'<br>'); }
function chip(m,kind,id,f){ if(kind){ const c=S.clauses.find(x=>x.id===id); return `<span class="tok ref" contenteditable="false" data-tok="${esc(m)}">${kind==='ref'?'Section':'§'} [${esc(c?c.title:id)}]</span>`; }
  return `<span class="tok fld" contenteditable="false" data-tok="${esc(m)}">${esc((S.fields[f]?.label)||SYS[f]||f)}</span>`; }
function renderEditable(t){ // raw text with terms + chips
  const parts=[]; let last=0;
  t.replace(TERM,(m,ph,k,i)=>{ parts.push([t.slice(last,i),null]); parts.push([ph,k]); last=i+m.length; return m; }); parts.push([t.slice(last),null]);
  const tok=s=>{ let o='',l=0; s.replace(TOKEN,(m,kind,id,f,i)=>{ o+=esc(s.slice(l,i)).replace(/\n/g,'<br>')+chip(m,kind,id,f); l=i+m.length; return m; }); return o+esc(s.slice(l)).replace(/\n/g,'<br>'); };
  return parts.map(([s,k])=>k?`<span class="term" data-k="${esc(k)}" aria-expanded="false">${tok(s)}</span>`:tok(s)).join('');
}
function serialize(el){ let s='';
  el.childNodes.forEach(n=>{
    if(n.nodeType===3) s+=n.nodeValue;
    else if(n.nodeName==='BR') s+='\n';
    else if(n.dataset&&n.dataset.tok) s+=n.dataset.tok;
    else if(n.classList&&n.classList.contains('term')) s+=`[[${serialize(n)}|${n.dataset.k}]]`;
    else if(n.nodeName==='DIV'||n.nodeName==='P'){ if(s&&!s.endsWith('\n')) s+='\n'; s+=serialize(n); }
    else s+=serialize(n); });
  return s; }
const txt=el=>el?el.textContent.replace(/\s+/g,' ').trim():'';

function viewModel(){ return RO?S.view:assemble(P()); }

function render(){ hide(); applyBrand(); root.innerHTML=buildHTML(); if(exportPanel) showExport(exportPanel); route(); }
function refreshPreview(){ const t=document.createElement('div'); t.innerHTML=buildHTML();
  ['v-summary','doc','status','cover'].forEach(id=>{ const a=document.getElementById(id), b=t.querySelector('#'+id); if(a&&b) a.innerHTML=b.innerHTML; }); route(); }
let prevT=null; const schedulePreview=()=>{ clearTimeout(prevT); prevT=setTimeout(refreshPreview,250); };
const DEFAULT_WELCOME='Thank you for considering taking part in {picture}. Before you sign anything, we want you to understand exactly what you would be agreeing to, and why these terms are there.\n\nA documentary can\u2019t be insured or distributed without signed releases from the people who appear in it. Insurers require these releases before they will cover a film, and distributors require them before they will release it. A major streamer will not license a film if a participant could withdraw after the deal is signed. These standard terms are necessary for the film to get wide distribution.\n\nThis copy walks through each term in plain English, so you know exactly what it means before you decide. The key terms are likely not negotiable for the reasons above, but I\u2019m happy to talk through any of it with you, and you\u2019re welcome to have your own lawyer review the release.';
const OLD_WELCOMES=['Thank you for considering taking part in {picture}. Before you sign anything, we want you to understand exactly what you would be agreeing to, and why these terms are there.\n\nA documentary can\u2019t be insured or distributed without signed releases from the people who appear in it. Insurers require these releases before they will cover a film, and distributors require them before they will release it. A major streamer will not license a film if a participant could withdraw after the deal is signed. These standard terms are necessary for the film to get wide distribution.\n\nThis copy walks through each term in plain English, so you know exactly what it means before you decide. The key terms are likely not negotiable for the reasons above, but I\u2019m happy to talk through any of it with you.','Thank you for considering taking part in {picture}. Before you sign anything, we want you to understand exactly what you would be agreeing to. This copy walks through the release in plain English. Read it at your own pace, and ask us about anything that is unclear.'];
function welcomeParas(p){ const m=S.meta; let t=(m.welcome||DEFAULT_WELCOME).replace(/\{picture\}/g,'\u201C'+(m.picture||'the film')+'\u201D');
  const d=p?.include?.withdrawal&&p?.values?.withdrawal_date?fmtDate(p.values.withdrawal_date):'';
  const ad=p?.include?.anonymity&&p?.values?.anon_date?fmtDate(p.values.anon_date):'';
  const extra=[d?`Your release does let you withdraw until ${d}; after that date, it can\u2019t be undone.`:'',
    ad?`You can also choose to appear anonymously, with your face blurred and your voice disguised, if you tell us in writing by ${ad}.`:''].filter(Boolean).join(' ');
  if(extra){ const re=/(A major streamer will not license[^.]*\.)/; t=re.test(t)?t.replace(re,'$1 '+extra):t+'\n\n'+extra; }
  return t.split(/\n\s*\n/).map(x=>x.replace(/\s*\n\s*/g,' ').trim()).filter(Boolean); }
function coverHTML(name,ret){ const m=S.meta, paras=RO?(S.welcomeParas||[]):welcomeParas(P());
  const contact=m.contactName||m.contactEmail?`<p class="cover-line">Questions? Contact ${esc(m.contactName||'us')}${m.contactEmail?' at <span class="nowrap">'+esc(m.contactEmail)+'</span>':''}.</p>`:'';
  return `<div class="cover" id="cover">${logoHTML()}<p class="prepared">Prepared for <span>${esc(name||'[Participant name]')}</span></p>
    ${paras.map(x=>`<p class="welcome">${esc(x)}</p>`).join('')}${contact}${ret?`<p class="cover-line">Please return your signed release by <b>${esc(ret)}</b>.</p>`:''}</div>`; }
function buildHTML(){
  const V=viewModel(), p=P(), m=S.meta;
  const canEditText=editing&&unlocked, ed=editing&&!RO;
  const ce=on=>on?' contenteditable="true" spellcheck="true"':'';
  const appbar=RO?'':`<header class="appbar" role="region" aria-label="Release tools"><div class="appbar-in">
    <span class="appname">Release master${p&&p.name?' <span class="who">'+esc(p.name)+'</span>':''}</span>
    <span class="edbtns">
      ${editing?`<button type="button" class="btn" data-act="doneedit">Done editing</button>`:`<button type="button" class="btn" data-act="edit">Edit text</button>`}
      ${!editing?`<button type="button" class="btn" data-act="export">Export packet</button>`:''}
      <button type="button" class="btn primary" data-act="save"${dirty?'':' disabled'}>Save</button>
      ${!editing?`<span class="more"><label class="btn link filebtn">Load from another copy<input type="file" id="loadfile" accept=".html,text/html" hidden></label></span>`:''}
    </span>
    <span class="edstate" id="edstate" role="status">${dirty?'Unsaved changes.':(p&&p.name?'All changes saved.':'Blank release. Fill in the participant details, then save it under a new name.')}</span></div></header>`;
  const setup=(!RO&&p)?setupHTML(p,V):'';
  const ret=RO?S.returnBy:(p?.returnBy?fmtDate(p.returnBy):'');
  const terms=V.summary.map(s=>`<div class="card" data-i="${s.i}"><dt data-f="h"${ce(ed)}>${esc(s.h)}</dt><dd><span data-f="b"${ce(ed)}>${esc(ed?S.summary[s.i].b:s.b)}</span>
     ${ed&&s.alt?Object.entries(s.alt).map(([k,v])=>`<span class="alt"><span class="lab">If ${esc(S.clauses.find(c=>c.id===k)?.title||k)} is included:</span> <span data-alt="${esc(k)}"${ce(true)}>${esc(v)}</span></span>`).join(''):''}
     <span class="sec">&sect;&nbsp;${esc(s.s)}</span>${ed?` <button type="button" class="mini danger" data-act="delcard" data-i="${s.i}">Remove</button>`:''}</dd></div>`).join('');
  const miss=V.missing.map(x=>`<li data-i="${x.i}"><span data-f="m"${ce(ed)}>${esc(ed?S.missing[x.i].t:x.t)}</span>${ed?` <button type="button" class="mini danger" data-act="delmiss" data-i="${x.i}">Remove</button>`:''}</li>`).join('');
  const clauses=V.clauses.map(c=>{ const src=RO?c:S.clauses.find(x=>x.id===c.id);
    const badge=RO?'':(c.kind==='optional'?`<span class="flag">optional</span>`:c.kind==='minor'?`<span class="flag">minors only</span>`:c.kind==='alt'?`<span class="flag">if no ${esc(S.clauses.find(x=>x.id===c.instead)?.title||c.instead)}</span>`:'');
    const body=canEditText?`<span class="ltext" data-f="text"${ce(true)}>${renderEditable(src.text)}</span>`:`<span class="ltext">${renderText(c.text)}</span>`;
    const tools=canEditText?`<div class="etools"><button type="button" class="mini" data-act="addnote" data-id="${c.id}">Add note to selected words</button><button type="button" class="mini" data-act="addclause" data-id="${c.id}">Add clause below</button><button type="button" class="mini danger" data-act="delclause" data-id="${c.id}">Delete clause</button></div>`:'';
    return `<div class="clause${c.n?'':' unnum'}" data-id="${c.id}"><span class="num" aria-hidden="${c.n?'false':'true'}">${c.n?'&sect;&nbsp;'+esc(c.n):''}</span><div class="legal"><span class="ct"${canEditText?` data-f="title"${ce(true)}`:''}>${esc(c.title)}</span><span class="ct">.</span>${badge} ${body}${tools}</div>
      <div class="plain"><span class="lab">In plain English</span><span data-f="plain"${ce(ed)}>${esc(ed?src.plain:c.plain)}</span></div></div>`; }).join('');
  return `${appbar}<div class="desk">${setup}<div id="exportpanel"></div>
  <article class="sheet">
    ${coverHTML(RO?S.prepared:p?.name,ret)}
    <h1>Your Appearance Release, Explained</h1>
    <p class="lede">${esc(m.title)} for “${esc(m.picture)}”, produced by ${esc(m.producer)}. The contract wording is exactly what you will sign. The notes beside it explain what it means. Hover over, tap, or tab to an underlined phrase to read its note.</p>
    <nav class="tabs" aria-label="Views"><a href="#summary" data-v="summary">Key terms</a><a href="#read" data-v="read">The release with notes</a><a href="#compare" data-v="compare">Side by side</a></nav>
    <section id="v-summary"><dl class="terms">${terms}</dl>${ed?'<p><button type="button" class="mini" data-act="addcard">Add key term</button></p>':''}
      ${V.missing.length||ed?`<h2>Not covered by this release</h2><p class="hint">These are common requests. If any of them matter to you, ask for them to be added in writing before you sign.</p>
      <ul class="missing">${miss}</ul>`:''}${ed?'<p><button type="button" class="mini" data-act="addmiss">Add item</button></p>':''}</section>
    <section id="v-doc">${editing?`<p class="hint">${canEditText?'Edit the contract wording directly. Grey chips are blanks and section references; they fill in automatically. To add a note, select words and choose “Add note to selected words.”':'Contract wording is locked. You can edit notes (click an underlined phrase), the plain-English text, and the key terms. To change contract wording, use “Unlock contract text” under Release details.'}</p>`:''}
      <div class="doc" id="doc"><div class="head"><h3>${esc(m.title)}</h3><p>${esc(m.producer)} &middot; “${esc(m.picture)}”</p></div>${clauses}</div></section>
    <footer class="sheet-foot">${RO?`Prepared for ${esc(S.prepared)} &middot; Release ${esc(m.libraryVersion)} &middot; Notes ${esc(m.notesVersion)} &middot; Issued ${esc(S.exported)}<br>`:''}Draft for review; not legal advice. These notes explain the release but are not part of it. Only the contract wording is binding (see the Explanatory Notes clause).</footer>
  </article></div>`;
}
const nextVersion=v=>{ const m=/(\d+)(?!.*\d)/.exec(v||''); return m?v.slice(0,m.index)+(+m[1]+1)+v.slice(m.index+m[1].length):(v?v+'.1':'v1.1'); };
const needsBump=()=>contractChanges().length>0&&S.meta.libraryVersion===(S.baseline?.version);
const bumpBtn=()=>`<button type="button" class="mini" data-act="bump">Mark as ${esc(nextVersion(S.meta.libraryVersion))}</button>`;
function changesNotice(){ const ch=contractChanges(); if(!ch.length) return '';
  const same=S.meta.libraryVersion===(S.baseline?.version);
  return `<p class="alert">Contract wording has changed in ${ch.length} clause${ch.length>1?'s':''} since library ${esc(S.baseline?.version||'')}. ${same?`Mark it as a new version before exporting, and have counsel review the new wording. ${bumpBtn()}`:'The new version will be recorded when you save.'}</p>`; }
function setupHTML(p,V){
  const m=S.meta;
  const opt=S.clauses.filter(c=>c.kind==='optional').map(c=>`<label class="chk"><input type="checkbox" data-inc="${c.id}"${p.include?.[c.id]?' checked':''}> ${esc(c.label||c.title)}</label>`).join('');
  const need=new Set(); V.clauses.forEach(c=>{ for(const x of c.raw.matchAll(TOKEN)) if(x[3]&&S.fields[x[3]]) need.add(x[3]); });
  const flds=[...need].map(f=>{const d=S.fields[f]; return `<label>${esc(d.label)}<input data-val="${f}" type="${d.type==='date'?'date':d.type==='email'?'email':'text'}" value="${esc(p.values?.[f]||'')}"${d.hint?` placeholder="${esc(d.hint)}"`:''}></label>`;}).join('');
  return `<section class="tools" id="setup" aria-label="Participant details"><h2>Participant details</h2>
    <div class="meta-grid"><label>Participant's full name<input id="p-name" value="${esc(p.name)}"></label>${flds}
      <label><span>Return by <span class="opt">(optional)</span></span><input type="date" id="p-return" value="${esc(p.returnBy||'')}"></label></div>
    <label class="chk"><input type="checkbox" id="p-minor"${p.minor?' checked':''}> Participant is under 18 (adds a parent or guardian signature)</label>
    <h3>Optional clauses</h3>${opt||'<p class="hint">There are no optional clauses yet.</p>'}
    <details id="det"${editing||detOpen?' open':''}><summary>Release details, branding, contact, and versions</summary>
      <div class="meta-grid">
        <label>Release title<input id="m-title" value="${esc(m.title)}"></label>
        <label>Picture<input id="m-picture" value="${esc(m.picture)}"></label>
        <label>Producer<input id="m-producer" value="${esc(m.producer)}"></label>
        <label>Contact name<input id="m-contact" value="${esc(m.contactName||'')}" placeholder="Who participants can ask"></label>
        <label>Contact email or phone<input id="m-contactEmail" value="${esc(m.contactEmail||'')}"></label>
        </div>${brandHTML()}<div class="meta-grid">
        <label>Release library version<input id="m-lib" value="${esc(m.libraryVersion)}"></label>
        <label>Notes version<input id="m-notes" value="${esc(m.notesVersion)}"></label>
      </div>
      <label class="wide">Welcome message on the participant copy<textarea id="m-welcome" rows="7">${esc(m.welcome||DEFAULT_WELCOME)}</textarea><span class="hint">{picture} fills in the film's title. Leave a blank line between paragraphs. If the withdrawal clause is included, a sentence with the participant's deadline is added automatically.</span></label>
      ${editing?`<p>${unlocked?'<b>Contract text is unlocked.</b> <button type="button" class="mini" data-act="lock">Lock contract text</button>':'Contract text is locked to prevent accidental changes. <button type="button" class="mini" data-act="unlock">Unlock contract text</button>'}</p>`:''}
      ${changesNotice()}</details>
    <div id="status">${statusHTML(V)}</div></section>`; }
function statusHTML(V){ const probs=problems(V);
  return probs.length?`<p class="alert">Before exporting: ${probs.map(esc).join(' ')}${needsBump()?' '+bumpBtn():''}</p>`:`<p class="ok">Ready to export.</p>`; }
function problems(V){ const p=P(), out=[]; if(!p) return out;
  if(!p.name.trim()) out.push("Enter the participant's name.");
  V.missingFields.filter(f=>f!=='participant_name').forEach(f=>out.push(`Fill in "${S.fields[f]?.label||f}".`));
  out.push(...V.errors);
  if(contractChanges().length&&S.meta.libraryVersion===(S.baseline?.version)) out.push(`The contract wording was changed, so this release needs a new version number (now ${S.meta.libraryVersion}).`);
  return out; }
function refreshStatus(){ const st=document.getElementById('status'); if(st) st.innerHTML=statusHTML(viewModel()); }

/* ---------- organization branding (logo + font) ---------- */
const FONT_PRESETS={garamond:{label:'Garamond (default)',css:'"EB Garamond","Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif',pdf:'Times',word:'Garamond'},
  serif:{label:'Times-style serif',css:'"Times New Roman",Times,serif',pdf:'Times',word:'Times New Roman'},
  sans:{label:'Helvetica-style sans-serif',css:'Arial,"Helvetica Neue",Helvetica,sans-serif',pdf:'Helvetica',word:'Arial'}};
const B=()=>{ S.meta.brand=S.meta.brand||{logo:'',logoW:0,logoH:0,font:'garamond',fontName:'',fontData:'',fontBold:''}; return S.meta.brand; };
const customFont=()=>{ const b=B(); return b.font==='custom'&&b.fontData; };
function applyBrand(){ const b=B(); let st=document.getElementById('brandfont'); if(!st){ st=document.createElement('style'); st.id='brandfont'; document.head.appendChild(st); }
  if(customFont()){ st.textContent=`@font-face{font-family:"OrgFont";src:url(data:font/ttf;base64,${b.fontData});font-weight:400}`+(b.fontBold?`@font-face{font-family:"OrgFont";src:url(data:font/ttf;base64,${b.fontBold});font-weight:600 700}`:'');
    document.documentElement.style.setProperty('--f-legal','"OrgFont",Georgia,serif'); }
  else { st.textContent=''; document.documentElement.style.setProperty('--f-legal',(FONT_PRESETS[b.font]||FONT_PRESETS.garamond).css); } }
const pdfLegal=()=>customFont()?'Org':(FONT_PRESETS[B().font]||FONT_PRESETS.garamond).pdf;
const wordLegal=()=>customFont()?(B().fontName||'OrgFont'):(FONT_PRESETS[B().font]||FONT_PRESETS.garamond).word;
const logoHTML=()=>{ const b=B(); return b.logo?`<img class="orglogo" src="${b.logo}" alt="${esc(S.meta.producer||'Organization')} logo">`:''; };
const pdfLogo=(fitW,fitH,align)=>{ const b=B(); return b.logo?[{image:b.logo,fit:[fitW,fitH],alignment:align||'left',margin:[0,0,0,10]}]:[]; };
function b64bytes(b64){ const s=atob(b64), u=new Uint8Array(s.length); for(let i=0;i<s.length;i++) u[i]=s.charCodeAt(i); return u; }
function brandHTML(){ const b=B();
  const fontOpts=Object.entries(FONT_PRESETS).map(([k,v])=>`<option value="${k}"${b.font===k?' selected':''}>${esc(v.label)}</option>`).join('')+`<option value="custom"${b.font==='custom'?' selected':''}>Your own font file…</option>`;
  return `<div class="brand"><h3>Organization branding</h3>
    <div class="meta-grid">
      <label><span>Logo <span class="opt">(PNG or JPG)</span></span><input type="file" id="b-logo" accept="image/png,image/jpeg"></label>
      <label><span>Font for the release and headings</span><select id="b-font">${fontOpts}</select></label>
    </div>
    ${b.logo?`<p class="logo-prev">${logoHTML()} <button type="button" class="mini danger" data-act="rmlogo">Remove logo</button></p>`:''}
    ${b.font==='custom'?`<div class="meta-grid"><label><span>Font file, regular <span class="opt">(.ttf)</span></span><input type="file" id="b-font-r" accept=".ttf,font/ttf"></label>
      <label><span>Font file, bold <span class="opt">(optional .ttf)</span></span><input type="file" id="b-font-b" accept=".ttf,font/ttf"></label></div>
      <p class="hint">${b.fontData?`Using <b>${esc(b.fontName)}</b>${b.fontBold?' (regular and bold)':' (regular; bold is simulated)'}.`:'Choose a .ttf file. Until then, Garamond is used.'} The font is built into the files you export, so make sure your font license allows embedding.</p></div>`:''}
    <p class="hint" id="b-msg" role="status"></p></div>`; }
function readFile(f,as){ return new Promise((res,rej)=>{ const r=new FileReader(); r.onload=()=>res(r.result); r.onerror=rej; as==='url'?r.readAsDataURL(f):r.readAsArrayBuffer(f); }); }
async function onBrandFile(t){ const b=B(), f=t.files&&t.files[0], msg=t2=>{ const e=document.getElementById('b-msg'); if(e) e.textContent=t2; }; if(!f) return;
  if(t.id==='b-logo'){ if(!/^image\/(png|jpeg)$/.test(f.type)) return msg('Use a PNG or JPG image.'); if(f.size>1.5e6) return msg('That image is over 1.5 MB. Use a smaller version.');
    const url=await readFile(f,'url'); const img=new Image(); img.onload=()=>{ b.logo=url; b.logoW=img.naturalWidth; b.logoH=img.naturalHeight; setDirty(); render(); }; img.onerror=()=>msg('That image could not be read.'); img.src=url; return; }
  if(!/\.ttf$/i.test(f.name)) return msg('Use a .ttf font file.'); if(f.size>3e6) return msg('That font file is over 3 MB.');
  const buf=new Uint8Array(await readFile(f,'buf')); let bin=''; for(let i=0;i<buf.length;i+=8192) bin+=String.fromCharCode.apply(null,buf.subarray(i,i+8192)); const b64=btoa(bin);
  if(t.id==='b-font-r'){ b.fontData=b64; b.fontName=f.name.replace(/\.ttf$/i,'').replace(/[-_](Regular|Roman|Book)$/i,'').replace(/[^\w ]+/g,' ').trim()||'OrgFont'; } else b.fontBold=b64;
  setDirty(); render(); }
/* ---------- reading DOM edits ---------- */
function collectMeta(){ const g=id=>document.getElementById(id); if(!g('m-title')) return;
  S.meta.title=g('m-title').value.trim(); S.meta.picture=g('m-picture').value.trim(); S.meta.producer=g('m-producer').value.trim(); S.meta.libraryVersion=g('m-lib').value.trim(); S.meta.notesVersion=g('m-notes').value.trim();
  S.meta.contactName=g('m-contact').value.trim(); S.meta.contactEmail=g('m-contactEmail').value.trim(); { const w=g('m-welcome').value.replace(/\r/g,'').trim(); S.meta.welcome=(w===DEFAULT_WELCOME)?'':w; } }
function collect(){
  if(RO) return;
  const g=id=>document.getElementById(id);
  collectMeta();
  if(!editing) return;
  root.querySelectorAll('.clause').forEach(el=>{ const c=S.clauses.find(x=>x.id===el.dataset.id); if(!c) return;
    const t=el.querySelector('[data-f=text]'); if(t) c.text=serialize(t).replace(/ /g,' ').replace(/[ \t]+\n/g,'\n').trim();
    const ti=el.querySelector('[data-f=title]'); if(ti) c.title=txt(ti);
    const pl=el.querySelector('[data-f=plain]'); if(pl) c.plain=txt(pl); });
  root.querySelectorAll('.card').forEach(el=>{ const s=S.summary[+el.dataset.i]; if(!s) return;
    s.h=txt(el.querySelector('[data-f=h]')); s.b=txt(el.querySelector('[data-f=b]'));
    el.querySelectorAll('[data-alt]').forEach(a=>{ s.alt[a.dataset.alt]=txt(a); }); });
  root.querySelectorAll('.missing li').forEach(el=>{ const m=S.missing[+el.dataset.i]; if(m) m.t=txt(el.querySelector('[data-f=m]')); });
}
function setDirty(){ dirty=true; if(exportPanel){ exportPanel=null; const ep=document.getElementById('exportpanel'); if(ep) ep.innerHTML=''; } const e=document.getElementById('edstate'); if(e) e.textContent='Unsaved changes.'; const b=root.querySelector('[data-act=save]'); if(b) b.disabled=false; }

/* ---------- note popover ---------- */
let cur=null,pinned=false,hideT=null;
const sheet=()=>matchMedia('(hover:none),(max-width:600px)').matches;
function place(t){ if(sheet()){note.style.left='';note.style.top='';return;}
  const r=t.getBoundingClientRect(),w=note.offsetWidth,h=note.offsetHeight;
  note.style.left=Math.min(Math.max(8,r.left+scrollX),scrollX+document.documentElement.clientWidth-w-8)+'px';
  note.style.top=((r.bottom+h+16>innerHeight&&r.top>h+16)?r.top+scrollY-h-8:r.bottom+scrollY+8)+'px'; }
function show(t,pin){ clearTimeout(hideT); if(cur&&cur!==t) cur.setAttribute('aria-expanded','false');
  cur=t; pinned=!!pin; t.setAttribute('aria-expanded','true'); t.setAttribute('aria-describedby','note');
  const k=t.dataset.k, V=viewModel(); note.classList.toggle('editing',editing); nk.textContent=t.textContent;
  if(editing){ const v=S.notes[k], obj=v&&typeof v==='object'?v:{_:v||''};
    nb.innerHTML=Object.entries(obj).map(([vk,val])=>`<label class="lab" for="ne-${vk}">${vk==='_'?'Note':'If '+esc(S.clauses.find(c=>c.id===vk)?.title||vk)+' is included'}</label><textarea id="ne-${vk}" data-v="${esc(vk)}" rows="4">${esc(val)}</textarea>`).join('')
      +`<span class="nbtns"><button type="button" class="mini danger" data-act="rmnote">Remove note</button><button type="button" class="mini" data-act="donenote">Done</button></span>`;
    note.setAttribute('role','dialog');
    nb.querySelectorAll('textarea').forEach(ta=>ta.addEventListener('input',()=>{ const cv=S.notes[k];
      if(cv&&typeof cv==='object') cv[ta.dataset.v]=ta.value; else S.notes[k]=ta.value; setDirty(); }));
  } else { nb.textContent=V.notes[k]||''; note.setAttribute('role','tooltip'); }
  note.hidden=false; place(t); if(editing) nb.querySelector('textarea')?.focus(); }
function hide(){ if(cur){cur.setAttribute('aria-expanded','false');cur.removeAttribute('aria-describedby');} cur=null;pinned=false;note.hidden=true; }

function addNote(id){
  const s=getSelection(), box=root.querySelector(`.clause[data-id="${id}"] [data-f=text]`), tools=root.querySelector(`.clause[data-id="${id}"] .etools`);
  const msg=t=>{ let m=tools.querySelector('.msg2'); if(!m){m=document.createElement('span');m.className='msg msg2';m.setAttribute('role','status');tools.appendChild(m);} m.textContent=t; };
  if(!box||!s.rangeCount||s.isCollapsed||!box.contains(s.anchorNode)||!box.contains(s.focusNode)) return msg('Select some words in this clause first.');
  const r=s.getRangeAt(0); const inT=n=>{ for(;n&&n!==box;n=n.parentNode) if(n.classList&&(n.classList.contains('term')||n.classList.contains('tok'))) return true; return false; };
  if(inT(r.startContainer)||inT(r.endContainer)||r.cloneContents().querySelector('.term,.tok,br,div')) return msg('Choose plain words within one line that don\u2019t already have a note.');
  const k='n'+Date.now().toString(36), sp=document.createElement('span'); sp.className='term'; sp.dataset.k=k; sp.textContent=r.toString();
  r.deleteContents(); r.insertNode(sp); s.removeAllRanges(); S.notes[k]=''; setDirty(); show(sp,true); }

/* ---------- saving the master file ---------- */
function docShell(title,body){ return '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>'+document.getElementById('skel-reset').innerHTML+'</style></head><body>'
  +`<title>${esc(title)}</title><meta name="claude:viewport-fit-sides" content="cover">`+document.getElementById('fonts').outerHTML+`<style id="css">${document.getElementById('css').textContent}</style>`
  +'<div id="root"></div><div id="note" role="tooltip" hidden><button type="button" class="x" aria-label="Close explanation">Close</button><span class="nk"></span><span class="nb"></span></div>'
  +body+`<template id="skel-reset">${document.getElementById('skel-reset').innerHTML}</template><script id="main">${document.getElementById('main').textContent}<\/script></body></html>`; }
const stateTag=o=>`<script type="application/json" id="state">${JSON.stringify(o).replace(/</g,'\\u003c')}<\/script>`;
function masterHTML(){ const lib=document.getElementById('pdflib'), dl=document.getElementById('docxlib'); return docShell(S.participant?.name?`Release Master - ${S.participant.name}`:'Release Master',stateTag(S)+(lib?`<script id="pdflib">${lib.textContent}<\/script>`:'')+(dl?`<script id="docxlib">${dl.textContent}<\/script>`:'')); }
function download(name,blob){ const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),4000); }
async function saveMaster(){
  collect();
  const ch=contractChanges(); if(ch.length&&S.meta.libraryVersion!==(S.baseline?.version)) S.baseline={version:S.meta.libraryVersion,texts:Object.fromEntries(S.clauses.map(c=>[c.id,c.text]))};
  const blob=new Blob([masterHTML()],{type:'text/html'}), st=document.getElementById('edstate');
  try{
    if(window.showSaveFilePicker){ if(!saveHandle) saveHandle=await showSaveFilePicker({suggestedName:masterName(),types:[{description:'HTML file',accept:{'text/html':['.html']}}]});
      const w=await saveHandle.createWritable(); await w.write(blob); await w.close(); }
    else download(masterName(),blob);
  }catch(e){ if(e&&e.name==='AbortError'){ st.textContent='Save cancelled. Your changes are still unsaved.'; return; } download(masterName(),blob); }
  dirty=false; snapshot=clone(S); render();
  document.getElementById('edstate').textContent=window.showSaveFilePicker?'Saved.':'Saved a new copy to your Downloads folder. Open that copy next time.'; }

const masterName=()=>(S.participant?.name?slug(S.participant.name)+'_Release_Master.html':'Release_Master.html');
/* ---------- export ---------- */
const slug=s=>String(s||'').trim().replace(/[^\w.\- ]+/g,'').replace(/\s+/g,'_')||'Participant';
const plainTerms=t=>t.replace(TERM,'$1');
function participantHTML(p,V){ const today=new Date().toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'});
  const view={clauses:V.clauses.map(c=>({...c,raw:c.text})),notes:V.notes,summary:V.summary.map(({h,b,s})=>({h,b,s})),missing:V.missing.map(({t})=>({t})),errors:[],missingFields:[],warnings:[],custom:[]};
  return docShell('Your Appearance Release',stateTag({readonly:true,meta:S.meta,prepared:p.name,exported:today,returnBy:p.returnBy?fmtDate(p.returnBy):'',welcomeParas:welcomeParas(p),view})); }
function pdfFonts(){ const b=B(); if(customFont()){ pdfMake.vfs=Object.assign(pdfMake.vfs||{},{'org-r.ttf':b.fontData,'org-b.ttf':b.fontBold||b.fontData}); }
  pdfMake.fonts={Org:{normal:'org-r.ttf',bold:'org-b.ttf',italics:'org-r.ttf',bolditalics:'org-b.ttf'},Times:{normal:'Times-Roman',bold:'Times-Bold',italics:'Times-Italic',bolditalics:'Times-BoldItalic'},Helvetica:{normal:'Helvetica',bold:'Helvetica-Bold',italics:'Helvetica-Oblique',bolditalics:'Helvetica-BoldOblique'}}; }
const pdfBlob=dd=>new Promise((res,rej)=>{ try{ pdfFonts(); pdfMake.createPdf(dd).getBlob(res); }catch(e){ rej(e); } });
const footer=label=>(cp,pc)=>({text:`${label}  \u00B7  Page ${cp} of ${pc}`,alignment:'center',fontSize:7.5,color:'#5b6965',margin:[0,14,0,0],font:'Helvetica'});
function signingDD(p,V){ const m=S.meta, LF=pdfLegal(), content=[...pdfLogo(150,44,'center'),
  {text:m.title.toUpperCase(),style:'t'},{text:`${m.producer}  \u00B7  \u201C${m.picture}\u201D`,style:'sub'},{text:`Participant: ${p.name}`,style:'sub',margin:[0,0,0,16]}];
  V.clauses.forEach(c=>{ const lines=plainTerms(c.text).split('\n'); lines.forEach((ln,i)=>content.push({text:i===0?[{text:(c.n?c.n+'. ':''),bold:true},{text:c.title+'. ',bold:true},ln]:ln,
    alignment:c.numbered===false||c.id==='signatures'||c.id==='guardian'?'left':'justify',margin:[0,0,0,i===lines.length-1?9:3]})); });
  return {pageSize:'LETTER',pageMargins:[66,60,66,58],content,defaultStyle:{font:LF,fontSize:10.5,lineHeight:1.22},
    styles:{t:{fontSize:14,bold:true,alignment:'center',margin:[0,0,0,4]},sub:{fontSize:9.5,color:'#5b6965',alignment:'center'}},
    footer:footer(`Release library ${m.libraryVersion}  \u00B7  Explanatory Notes ${m.notesVersion}  \u00B7  Prepared for ${p.name}`),info:{title:`${m.title} - ${p.name}`}}; }
function annotatedDD(p,V){ const LF=pdfLegal(), m=S.meta, ACC='#0e5a55', MUT='#5b6965';
  const cover=[...pdfLogo(160,48,'left'),{text:'PREPARED FOR',fontSize:7.5,color:MUT,characterSpacing:1},{text:p.name,font:LF,fontSize:19,margin:[0,1,0,8]},
    ...welcomeParas(p).map(x=>({text:x,font:LF,fontSize:11.5,lineHeight:1.35,margin:[0,0,0,6]}))];
  if(m.contactName||m.contactEmail) cover.push({text:`Questions? Contact ${m.contactName||'us'}${m.contactEmail?' at '+m.contactEmail:''}.`,color:MUT,margin:[0,0,0,2]});
  if(p.returnBy) cover.push({text:['Please return your signed release by ',{text:fmtDate(p.returnBy),bold:true},'.'],color:MUT});
  cover.push({canvas:[{type:'line',x1:0,y1:0,x2:516,y2:0,lineWidth:.5,lineColor:'#d3dcd9'}],margin:[0,14,0,16]});
  const content=[...cover,{text:'Your Appearance Release, Explained',font:LF,fontSize:17,bold:true},{text:m.title,font:LF,fontSize:10.5,italics:true,margin:[0,1,0,0]},
    {text:`${m.producer}  \u00B7  \u201C${m.picture}\u201D  \u00B7  Prepared for ${p.name}  \u00B7  Notes ${m.notesVersion}`,color:MUT,fontSize:8.5,margin:[0,2,0,10]},
    {table:{widths:['*'],body:[[{text:[{text:'Not part of the agreement. ',bold:true,color:ACC},'The contract text in the left column is the same as the release you are asked to sign. The right column explains it. Only the contract text is binding (see the Explanatory Notes clause).'],fillColor:'#eef3f1',margin:[8,6,8,6]}]]},layout:'noBorders',margin:[0,0,0,12]},
    {text:'Key terms at a glance',style:'h'},
    {table:{widths:[110,'*',50],body:V.summary.map(s=>[{text:s.h,bold:true},s.b,{text:'\u00A7 '+s.s,alignment:'right',color:MUT,fontSize:8}])},layout:{hLineWidth:()=>.5,vLineWidth:()=>0,hLineColor:()=>'#d3dcd9',paddingTop:()=>4,paddingBottom:()=>4}},
    ...(V.missing.length?[{text:'Not covered by this release',style:'h'},{text:'These are common requests. If any matter to you, ask for them to be added in writing before you sign.',margin:[0,0,0,4]},
    {ul:V.missing.map(x=>x.t)}]:[]),{text:'The release, clause by clause',style:'h',pageBreak:'before'}];
  let fn=0; const body=[[{text:'CONTRACT TEXT',style:'colh'},{text:'IN PLAIN ENGLISH',style:'colh'}]];
  V.clauses.forEach(c=>{ const notes=[]; const lines=c.text.split('\n').map((ln,li)=>{ const segs=[]; let last=0;
      ln.replace(TERM,(mm,ph,k,i)=>{ if(i>last) segs.push(ln.slice(last,i)); fn++; notes.push({n:fn,ph,t:V.notes[k]||''}); segs.push({text:ph,background:'#f3e7be'},{text:String(fn),sup:true,color:ACC,fontSize:8.5}); last=i+mm.length; return mm; });
      if(last<ln.length) segs.push(ln.slice(last)); return {text:li===0?[{text:(c.n?'\u00A7 '+c.n+'  ':''),color:ACC,bold:true,font:'Helvetica',fontSize:8.5},{text:c.title+'. ',bold:true},...segs]:segs,margin:[0,0,0,2]}; });
    body.push([{stack:lines,font:LF,fontSize:9.8,lineHeight:1.45,margin:[0,4,10,4]},
      {stack:[{text:c.plain,fontSize:8.8,margin:[0,0,0,notes.length?5:0]},...notes.map(x=>({text:[{text:x.n+'. ',bold:true,color:ACC},{text:x.ph+': ',bold:true},x.t],fontSize:7.6,color:'#36423f',margin:[0,0,0,3]}))],fillColor:'#eef3f1',margin:[6,4,6,4]}]); });
  content.push({table:{headerRows:1,widths:['57%','43%'],body},layout:{hLineWidth:(i)=>i===1?1:.5,vLineWidth:()=>0,hLineColor:(i)=>i===1?ACC:'#d3dcd9',paddingLeft:()=>0,paddingRight:()=>0}});
  return {pageSize:'LETTER',pageMargins:[48,48,48,54],content,defaultStyle:{font:'Helvetica',fontSize:8.8,lineHeight:1.2,color:'#1b2422'},
    styles:{h:{font:LF,fontSize:12.5,bold:true,margin:[0,14,0,6]},colh:{fontSize:7,bold:true,color:MUT,characterSpacing:.6,margin:[0,0,0,3]}},
    footer:footer(`Explanatory Notes ${m.notesVersion}  \u00B7  Prepared for ${p.name}  \u00B7  Not part of the agreement`),info:{title:`${m.title} (annotated) - ${p.name}`}}; }
/* ---------- Word export ---------- */
function wordBlob(kind,p,V){
  const D=window.docx; if(!D) throw new Error('The Word library is missing from this file.');
  const {Document,Packer,Paragraph,TextRun,Table,TableRow,TableCell,WidthType,ShadingType,BorderStyle,AlignmentType,PageBreak,LevelFormat,Footer,PageNumber,HeadingLevel,ImageRun,CharacterSet,SimpleField,BookmarkStart,BookmarkEnd}=D;
  // Note numbers are Word fields: the marker in the contract text is an automatic counter (SEQ), wrapped in a bookmark;
  // the number beside each note is a cross-reference (REF) to that bookmark, so numbers renumber when notes are added or removed.
  const fieldRun=(instr,text,fmt)=>{ const f=new SimpleField(instr); f.root.push(new TextRun({text,...fmt})); return f; };
  const noteMark=n=>[new BookmarkStart('ReleaseNote'+n,n),fieldRun('SEQ ReleaseNote \\* ARABIC',String(n),{font:UI,size:22,superScript:true,color:ACC}),new BookmarkEnd(n)];
  const noteRef=n=>fieldRun('REF ReleaseNote'+n+' \\h',String(n),{bold:true,color:ACC,size:15});
  const bb=B(), logoPara=align=>{ if(!bb.logo) return []; const sc=Math.min(160/bb.logoW,48/bb.logoH,1), type=bb.logo.startsWith('data:image/png')?'png':'jpg';
    return [new Paragraph({alignment:align,spacing:{after:160},children:[new ImageRun({type,data:b64bytes(bb.logo.split(',')[1]),transformation:{width:Math.round(bb.logoW*sc),height:Math.round(bb.logoH*sc)}})]})]; };
  const fontsOpt=customFont()?{fonts:[{name:wordLegal(),data:b64bytes(bb.fontData),characterSet:CharacterSet.ANSI}]}:{};
  const m=S.meta, LEGAL=wordLegal(), UI='Arial', INK='1B2422', MUTED='5B6965', ACC='0E5A55', RULE='D3DCD9', SOFT='EEF3F1', MARK='F3E7BE', NOTE='36423F';
  const W=10080, none={style:BorderStyle.NONE,size:0,color:'FFFFFF'}, top={top:{style:BorderStyle.SINGLE,size:4,color:RULE},bottom:none,left:none,right:none};
  const page={size:{width:12240,height:15840},margin:{top:1080,bottom:1080,left:1080,right:1080}};
  const footer=label=>({default:new Footer({children:[new Paragraph({alignment:AlignmentType.CENTER,children:[
    new TextRun({text:label+'  ·  Page ',size:15,color:MUTED,font:UI}),new TextRun({children:[PageNumber.CURRENT],size:15,color:MUTED,font:UI}),
    new TextRun({text:' of ',size:15,color:MUTED,font:UI}),new TextRun({children:[PageNumber.TOTAL_PAGES],size:15,color:MUTED,font:UI})]})]})});
  const styles={default:{document:{run:{font:UI,size:20,color:INK}}},paragraphStyles:[
    {id:'Title',name:'Title',basedOn:'Normal',next:'Normal',run:{font:LEGAL,size:34,bold:true,color:INK},paragraph:{spacing:{before:0,after:60},keepNext:true}},
    {id:'Heading1',name:'Heading 1',basedOn:'Normal',next:'Normal',quickFormat:true,run:{font:LEGAL,size:25,bold:true,color:INK},paragraph:{spacing:{before:280,after:120},keepNext:true,outlineLevel:0}}]};
  const runsOf=(line,fn)=>{ const out=[]; let last=0; line.replace(TERM,(mm,ph,k,i)=>{ if(i>last) out.push(new TextRun({text:line.slice(last,i),font:LEGAL,size:23}));
      out.push(...fn(ph,k)); last=i+mm.length; return mm; }); if(last<line.length) out.push(new TextRun({text:line.slice(last),font:LEGAL,size:23})); return out; };
  const head=c=>[...(c.n?[new TextRun({text:c.n+'.  ',font:LEGAL,size:23,bold:true})]:[]),new TextRun({text:c.title+'. ',font:LEGAL,size:23,bold:true,smallCaps:true})];

  if(kind==='sign'){
    const kids=[...logoPara(AlignmentType.CENTER),new Paragraph({alignment:AlignmentType.CENTER,spacing:{after:60},children:[new TextRun({text:m.title.toUpperCase(),font:LEGAL,size:28,bold:true})]}),
      new Paragraph({alignment:AlignmentType.CENTER,spacing:{after:40},children:[new TextRun({text:`${m.producer}  ·  “${m.picture}”`,font:LEGAL,size:21,color:MUTED})]}),
      new Paragraph({alignment:AlignmentType.CENTER,spacing:{after:300},children:[new TextRun({text:`Participant: ${p.name}`,font:LEGAL,size:21,color:MUTED})]})];
    V.clauses.forEach(c=>{ const lines=c.text.split('\n'), sig=c.id==='signatures'||c.id==='guardian';
      lines.forEach((ln,i)=>kids.push(new Paragraph({alignment:sig?AlignmentType.LEFT:AlignmentType.JUSTIFIED,spacing:{after:i===lines.length-1?200:80,line:300},
        children:[...(i===0?head(c):[]),...runsOf(ln,ph=>[new TextRun({text:ph,font:LEGAL,size:23})])]}))); });
    return Packer.toBlob(new Document({...fontsOpt,creator:m.producer,title:`${m.title} - ${p.name}`,styles,
      sections:[{properties:{page},footers:footer(`Release library ${m.libraryVersion}  ·  Explanatory Notes ${m.notesVersion}  ·  Prepared for ${p.name}`),children:kids}]}));
  }

  // annotated copy
  let fn=0;
  const kids=[...logoPara(AlignmentType.LEFT),new Paragraph({spacing:{after:0},children:[new TextRun({text:'PREPARED FOR',size:15,color:MUTED,characterSpacing:30})]}),
    new Paragraph({spacing:{after:160},children:[new TextRun({text:p.name,font:LEGAL,size:40})]}),
    ...welcomeParas(p).map(x=>new Paragraph({spacing:{after:120,line:320},children:[new TextRun({text:x,font:LEGAL,size:24})]}))];
  if(m.contactName||m.contactEmail) kids.push(new Paragraph({spacing:{after:40},children:[new TextRun({text:`Questions? Contact ${m.contactName||'us'}${m.contactEmail?' at '+m.contactEmail:''}.`,color:MUTED})]}));
  if(p.returnBy) kids.push(new Paragraph({spacing:{after:40},children:[new TextRun({text:'Please return your signed release by ',color:MUTED}),new TextRun({text:fmtDate(p.returnBy),bold:true,color:MUTED}),new TextRun({text:'.',color:MUTED})]}));
  kids.push(new Paragraph({spacing:{before:200,after:300},border:{bottom:{style:BorderStyle.SINGLE,size:4,color:RULE,space:1}},children:[]}),
    new Paragraph({heading:HeadingLevel.TITLE,children:[new TextRun('Your Appearance Release, Explained')]}),
    new Paragraph({spacing:{after:200},children:[new TextRun({text:`${m.title}  ·  ${m.producer}  ·  “${m.picture}”  ·  Notes ${m.notesVersion}`,color:MUTED,size:18})]}),
    new Paragraph({spacing:{after:120},shading:{type:ShadingType.CLEAR,color:'auto',fill:SOFT},children:[new TextRun({text:'Not part of the agreement. ',bold:true,color:ACC}),
      new TextRun('The contract text in the left column is the same as the release you are asked to sign. The right column explains it. Only the contract text is binding (see the Explanatory Notes clause).')]}),
    new Paragraph({heading:HeadingLevel.HEADING_1,children:[new TextRun('Key terms at a glance')]}));
  const c3=[2300,6780,1000];
  kids.push(new Table({width:{size:W,type:WidthType.DXA},columnWidths:c3,rows:V.summary.map(s=>new TableRow({cantSplit:true,children:[
    new TableCell({width:{size:c3[0],type:WidthType.DXA},borders:top,margins:{top:80,bottom:80,right:120},children:[new Paragraph({children:[new TextRun({text:s.h,bold:true})]})]}),
    new TableCell({width:{size:c3[1],type:WidthType.DXA},borders:top,margins:{top:80,bottom:80,right:120},children:[new Paragraph({children:[new TextRun(s.b)]})]}),
    new TableCell({width:{size:c3[2],type:WidthType.DXA},borders:top,margins:{top:80,bottom:80},children:[new Paragraph({alignment:AlignmentType.RIGHT,children:[new TextRun({text:'§ '+s.s,color:MUTED,size:17})]})]})]}))}));
  if(V.missing.length) kids.push(new Paragraph({heading:HeadingLevel.HEADING_1,children:[new TextRun('Not covered by this release')]}),
    new Paragraph({spacing:{after:80},children:[new TextRun('These are common requests. If any of them matter to you, ask for them to be added in writing before you sign.')]}));
  V.missing.forEach(x=>kids.push(new Paragraph({numbering:{reference:'bul',level:0},spacing:{after:40},children:[new TextRun(x.t)]})));
  kids.push(new Paragraph({children:[new PageBreak()]}),new Paragraph({heading:HeadingLevel.HEADING_1,children:[new TextRun('The release, clause by clause')]}));
  const L=5880, R=W-L, hb={top:none,left:none,right:none,bottom:{style:BorderStyle.SINGLE,size:8,color:ACC}};
  const rows=[new TableRow({tableHeader:true,children:[
    new TableCell({width:{size:L,type:WidthType.DXA},borders:hb,margins:{bottom:60,right:200},children:[new Paragraph({children:[new TextRun({text:'CONTRACT TEXT',size:15,bold:true,color:MUTED,characterSpacing:20})]})]}),
    new TableCell({width:{size:R,type:WidthType.DXA},borders:hb,margins:{bottom:60,left:160},children:[new Paragraph({children:[new TextRun({text:'IN PLAIN ENGLISH',size:15,bold:true,color:MUTED,characterSpacing:20})]})]})]})];
  V.clauses.forEach(c=>{ const lines=c.text.split('\n'), notes=[];
    const ahead=[...(c.n?[new TextRun({text:'\u00A7 '+c.n+'  ',font:UI,size:17,bold:true,color:ACC})]:[]),new TextRun({text:c.title+'. ',font:LEGAL,size:21,bold:true})];
    const left=lines.map((ln,i)=>{ const runs=[]; let last=0;
      ln.replace(TERM,(mm,ph,k,j)=>{ if(j>last) runs.push(new TextRun({text:ln.slice(last,j),font:LEGAL,size:21})); const id=++fn; notes.push({id,ph,t:V.notes[k]||''});
        runs.push(new TextRun({text:ph,font:LEGAL,size:21,shading:{type:ShadingType.CLEAR,color:'auto',fill:MARK}}),...noteMark(id)); last=j+mm.length; return mm; });
      if(last<ln.length) runs.push(new TextRun({text:ln.slice(last),font:LEGAL,size:21}));
      return new Paragraph({spacing:{after:i===lines.length-1?0:40,line:276},children:[...(i===0?ahead:[]),...runs]}); });
    const right=[new Paragraph({spacing:{after:notes.length?100:0,line:240},children:[new TextRun({text:c.plain,size:18})]}),
      ...notes.map(x=>new Paragraph({spacing:{after:50,line:228},children:[noteRef(x.id),new TextRun({text:'. ',bold:true,color:ACC,size:15}),new TextRun({text:x.ph+': ',bold:true,size:15,color:NOTE}),new TextRun({text:x.t,size:15,color:NOTE})]}))];
    rows.push(new TableRow({children:[
      new TableCell({width:{size:L,type:WidthType.DXA},borders:top,margins:{top:100,bottom:100,right:200},children:left}),
      new TableCell({width:{size:R,type:WidthType.DXA},borders:top,shading:{type:ShadingType.CLEAR,color:'auto',fill:SOFT},margins:{top:100,bottom:100,left:140,right:140},children:right})]})); });
  kids.push(new Table({width:{size:W,type:WidthType.DXA},columnWidths:[L,R],rows}));
  return Packer.toBlob(new Document({...fontsOpt,creator:m.producer,title:`${m.title} (annotated) - ${p.name}`,styles,
    numbering:{config:[{reference:'bul',levels:[{level:0,format:LevelFormat.BULLET,text:'•',alignment:AlignmentType.LEFT,style:{paragraph:{indent:{left:360,hanging:240}}}}]}]},
    sections:[{properties:{page},footers:footer(`Explanatory Notes ${m.notesVersion}  ·  Prepared for ${p.name}  ·  Not part of the agreement`),children:kids}]}));
}
let fmts={pdf:true,word:true};
function files(p,V){ const n=slug(p.name), lv=slug(S.meta.libraryVersion), nv=slug(S.meta.notesVersion);
  return [{fmt:'pdf',name:`${n}_Release_for_signature_${lv}.pdf`,label:'Signing copy (PDF)',make:()=>pdfBlob(signingDD(p,V))},
          {fmt:'word',name:`${n}_Release_for_signature_${lv}.docx`,label:'Signing copy (Word)',make:()=>wordBlob('sign',p,V)},
          {fmt:'pdf',name:`${n}_Release_annotated_${nv}.pdf`,label:'Annotated copy (PDF)',make:()=>pdfBlob(annotatedDD(p,V))},
          {fmt:'word',name:`${n}_Release_annotated_${nv}.docx`,label:'Annotated copy (Word)',make:()=>wordBlob('annot',p,V)},
          {fmt:'html',name:`${n}_Release_notes_${nv}.html`,label:'Interactive participant copy (HTML)',make:async()=>new Blob([participantHTML(p,V)],{type:'text/html'})}]; }
function showExport(state){ exportPanel=state; const el=document.getElementById('exportpanel'); if(!el) return;
  const p=P(); if(!p){ exportPanel=null; el.innerHTML=''; return; } const V=viewModel(), probs=problems(V);
  let h=`<div class="export"><h2>Export packet for ${esc(p.name||'this participant')}</h2>`;
  if(editing) h+=`<p class="alert">Finish editing and save the master file before exporting.</p>`;
  else if(dirty) h+=`<p class="alert">Save the master file first, so this participant's setup is kept with the release you send.</p>`;
  else if(probs.length) h+=`<p class="alert">${probs.map(esc).join(' ')}${needsBump()?' '+bumpBtn():''}</p>`;
  else { const fs=files(p,V);
    if(V.custom.length) h+=`<p class="alert">This release uses custom wording in: ${V.custom.map(c=>esc(c.title)).join(', ')}. Check it before sending.</p>`;
    h+=`<p class="fmts"><span>Formats for the signing and annotated copies:</span> <label class="chk inline"><input type="checkbox" id="fmt-pdf"${fmts.pdf?' checked':''}> PDF</label> <label class="chk inline"><input type="checkbox" id="fmt-word"${fmts.word?' checked':''}> Word</label></p>`;
    const shown=fs.map((f,i)=>({...f,i})).filter(f=>f.fmt==='html'||fmts[f.fmt]);
    h+=`<ul class="flist">${shown.map(f=>`<li><span>${esc(f.label)}<br><code>${esc(f.name)}</code></span><button type="button" class="mini" data-act="dl" data-i="${f.i}">Download</button></li>`).join('')}</ul>`;
    const nWord=['','one','two','three','four','five'][shown.length]||shown.length;
    h+=window.showDirectoryPicker?`<p><button type="button" class="btn primary" data-act="tofolder">Save all ${nWord} to a folder…</button> <span class="hint">Creates a folder named for the participant inside the folder you choose.</span></p>`:`<p class="hint">Your browser can't save into a folder, so download each file above.</p>`;
    if(state.msg) h+=`<p class="ok" role="status">${esc(state.msg)}</p>`; }
  el.innerHTML=h+`<p><button type="button" class="mini" data-act="closeexport">Close</button></p></div>`; }
async function exportTo(kind,i){ if(editing||dirty){ showExport({}); return; } const p=P(), V=viewModel(), fs=files(p,V);
  try{ if(kind==='dl'){ const f=fs[i]; download(f.name,await f.make()); return; }
    const dir=await showDirectoryPicker({mode:'readwrite'}); const sub=await dir.getDirectoryHandle(p.name.trim().replace(/[\\/:*?"<>|]/g,''),{create:true});
    const sel=fs.filter(f=>f.fmt==='html'||fmts[f.fmt]);
    for(const f of sel){ const fh=await sub.getFileHandle(f.name,{create:true}); const w=await fh.createWritable(); await w.write(await f.make()); await w.close(); }
    showExport({msg:`Saved ${sel.length} files to the folder "${sub.name}".`});
  }catch(e){ if(e&&e.name==='AbortError') return; showExport({msg:'Something went wrong while saving ('+(e&&e.message||e)+'). Try downloading the files one at a time.'}); } }

function upgradeFrom(d){ const N=clone(S), base=d.baseline?.texts||{}, kept=[];
  N.participant=clone(d.participant||{}); N.participant.include={...(N.participant.include||{})};
  const oldPay=(d.clauses||[]).find(c=>c.id==='payment'); if(oldPay&&oldPay.kind!=='optional') N.participant.include.payment=true; ['title','picture','producer','contactName','contactEmail','brand'].forEach(k=>{ if(d.meta?.[k]!=null) N.meta[k]=d.meta[k]; });
  const w=(d.meta?.welcome||'').trim(); N.meta.welcome=(!w||OLD_WELCOMES.includes(w)||w===DEFAULT_WELCOME)?'':w;
  const dIds=new Set(d.clauses.map(c=>c.id));
  N.clauses=N.clauses.filter(c=>!(base[c.id]!=null&&!dIds.has(c.id)));   // clauses the old file deliberately deleted
  d.clauses.forEach((dc,i)=>{ const nc=N.clauses.find(c=>c.id===dc.id);
    if(nc){ if(base[dc.id]!=null&&dc.text!==base[dc.id]){ nc.text=dc.text; kept.push(nc.title); } return; }
    if(base[dc.id]==null){ const prev=d.clauses[i-1]?.id, at=N.clauses.findIndex(c=>c.id===prev); N.clauses.splice(at+1,0,clone(dc)); kept.push(dc.title); } });
  Object.entries(d.notes||{}).forEach(([k,v])=>{ if(!(k in N.notes)) N.notes[k]=v; });
  return {S:N,kept}; }
/* ---------- events ---------- */
document.addEventListener('click',e=>{
  const a=e.target.closest('[data-act]');
  if(a){ const act=a.dataset.act, id=a.dataset.id, i=+a.dataset.i;
    const p=P();
    switch(act){
      case 'edit': collect(); editing=true; exportPanel=null; render(); return;
      case 'doneedit': collect(); editing=false; unlocked=false; render(); return;
      case 'unlock': collect(); unlocked=true; render(); return;
      case 'lock': collect(); unlocked=false; render(); return;
      case 'save': hide(); saveMaster(); return;
      case 'export': collect(); clearTimeout(prevT); refreshPreview(); showExport({}); document.getElementById('exportpanel').scrollIntoView({behavior:'smooth',block:'nearest'}); return;
      case 'closeexport': exportPanel=null; document.getElementById('exportpanel').innerHTML=''; return;
      case 'dl': exportTo('dl',i); return;
      case 'tofolder': exportTo('folder'); return;
      case 'bump': collect(); S.meta.libraryVersion=nextVersion(S.meta.libraryVersion); exportPanel=null; setDirty(); render();
        document.getElementById('edstate').textContent=`Marked as ${S.meta.libraryVersion}. Save to record it, then export.`; return;
      case 'rmlogo': collect(); Object.assign(B(),{logo:'',logoW:0,logoH:0}); setDirty(); render(); return;
      case 'fresh': if(a.dataset.confirm!=='1'){ a.dataset.confirm='1'; a.textContent='Click again to clear the participant details'; return; }
        collect(); S.participant={name:'',minor:false,include:{...S.participant.include},values:{}}; saveHandle=null; exportPanel=null; setDirty(); render();
        document.getElementById('edstate').textContent='Participant details cleared. The clauses and notes are kept. Saving will ask for a new file name, so the original file stays as it was.'; document.getElementById('p-name')?.focus(); return;
      case 'rmnote': if(cur){ const t=cur; hide(); delete S.notes[t.dataset.k]; t.replaceWith(...t.childNodes); setDirty(); } return;
      case 'donenote': { const t=cur; hide(); t&&t.focus?.(); } return;
      case 'addnote': addNote(id); return;
    }
    collect();
    if(act==='addclause'){ const at=S.clauses.findIndex(c=>c.id===id); S.clauses.splice(at+1,0,{id:'c'+Date.now().toString(36),kind:'standard',numbered:true,title:'New clause',text:'Clause text.',plain:'Plain-English summary.'}); }
    if(act==='delclause'){ if(a.dataset.confirm!=='1'){ a.dataset.confirm='1'; a.textContent='Click again to delete'; return; } S.clauses=S.clauses.filter(c=>c.id!==id); }
    if(act==='addcard') S.summary.push({h:'Heading',b:'Plain-English explanation.',s:''});
    if(act==='delcard') S.summary.splice(i,1);
    if(act==='addmiss') S.missing.push({t:'New item'});
    if(act==='delmiss') S.missing.splice(i,1);
    setDirty(); render(); return; }
  const t=e.target.closest('.term');
  if(t){ if(editing){ e.preventDefault(); show(t,true); return; } (cur===t&&pinned)?hide():show(t,true); return; }
  if(e.target.closest('.x')||!e.target.closest('#note')) hide();
});
document.addEventListener('change',e=>{ if(RO) return;
  if(['b-logo','b-font-r','b-font-b'].includes(e.target.id)){ collect(); onBrandFile(e.target); return; }
  if(e.target.id==='b-font'){ collect(); B().font=e.target.value; setDirty(); render(); return; }
  if(e.target.id==='fmt-pdf'||e.target.id==='fmt-word'){ fmts[e.target.id.slice(4)]=e.target.checked; if(!fmts.pdf&&!fmts.word) fmts[e.target.id==='fmt-pdf'?'word':'pdf']=true; showExport({}); return; }
  if(e.target.id==='loadfile'&&e.target.files[0]){ const fr=new FileReader(); fr.onload=()=>{ const st=document.getElementById('edstate');
      const m=/<script type="application\/json" id="state">([\s\S]*?)<\/script>/.exec(fr.result);
      let d=null; try{ d=m&&JSON.parse(m[1]); }catch(_){}
      if(d&&!d.participant&&Array.isArray(d.participants)){ const op=d.participants[0]||{name:'',minor:false,include:{},values:{}}; Object.entries(op.overrides||{}).forEach(([id,t])=>{ const c=d.clauses.find(x=>x.id===id); if(c) c.text=t; }); d.participant={name:op.name||'',minor:!!op.minor,include:op.include||{},values:op.values||{}}; delete d.participants; }
      if(!d||d.readonly||!Array.isArray(d.clauses)||!d.participant){ st.textContent='That file isn\u2019t a Release Builder master file, so nothing was loaded.'; return; }
      const fname=e.target.files?.[0]?.name||'that file'; let msg;
      if((d.baseline?.version||'')===(S.baseline?.version||'')){ Object.keys(S).forEach(k=>delete S[k]); Object.assign(S,d); msg=`Loaded the release from ${fname}. Save to keep it in this copy.`; }
      else { const r=upgradeFrom(d); Object.keys(S).forEach(k=>delete S[k]); Object.assign(S,r.S);
        msg=`Brought ${S.participant.name||'the participant'}'s details from ${fname} into release library ${S.meta.libraryVersion}.`+(r.kept.length?` Kept their custom wording in: ${r.kept.join(', ')}.`:'')+' Check the preview, then save.'; }
      editing=false; unlocked=false; exportPanel=null; setDirty(); render(); document.getElementById('edstate').textContent=msg; };
    fr.readAsText(e.target.files[0]); return; }
  const p=P();
  if(p&&e.target.dataset.inc){ p.include=p.include||{}; p.include[e.target.dataset.inc]=e.target.checked; setDirty(); render(); return; }
  if(p&&e.target.id==='p-minor'){ p.minor=e.target.checked; setDirty(); render(); return; } });
document.addEventListener('input',e=>{ if(RO) return; const p=P(), t=e.target;
  if(p&&t.id==='p-name'){ p.name=t.value; setDirty(); schedulePreview(); return; }
  if(p&&t.dataset.val){ p.values=p.values||{}; p.values[t.dataset.val]=t.value; setDirty(); schedulePreview(); return; }
  if(t.id&&t.id.startsWith('m-')){ setDirty(); collectMeta(); schedulePreview(); return; }
  if(p&&t.id==='p-return'){ p.returnBy=t.value; setDirty(); schedulePreview(); return; }
  if(editing&&t.closest('[contenteditable]')) setDirty(); });
document.addEventListener('mouseover',e=>{ if(editing) return; const t=e.target.closest('.term'); if(t&&!sheet()&&!pinned) show(t,false); if(e.target.closest('#note')) clearTimeout(hideT); });
document.addEventListener('mouseout',e=>{ if(editing) return; if(!pinned&&(e.target.closest('.term')||e.target.closest('#note'))){clearTimeout(hideT);hideT=setTimeout(hide,180);} });
document.addEventListener('focusin',e=>{ if(editing) return; const t=e.target.closest('.term'); if(t) show(t,false); });
document.addEventListener('keydown',e=>{ const t=e.target.closest&&e.target.closest('.term');
  if(t&&!editing&&(e.key==='Enter'||e.key===' ')){ e.preventDefault(); (cur===t&&pinned)?hide():show(t,true); return; }
  if(e.key==='Escape'&&cur){ const c=cur; hide(); c.focus?.(); } });
document.addEventListener('paste',e=>{ if(!editing||!e.target.closest('[contenteditable]')) return; e.preventDefault(); document.execCommand('insertText',false,(e.clipboardData||window.clipboardData).getData('text/plain')); });
addEventListener('beforeunload',e=>{ if(dirty){ e.preventDefault(); e.returnValue=''; } });
addEventListener('resize',()=>{ if(cur) place(cur); });
document.addEventListener('toggle',e=>{ if(e.target.id==='det') detOpen=e.target.open; },true);
function route(){ const v=['summary','read','compare'].includes(location.hash.slice(1))?location.hash.slice(1):'summary';
  root.querySelectorAll('nav.tabs a').forEach(a=>{ if(a.dataset.v===v) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current'); });
  document.getElementById('v-summary').hidden=v!=='summary'; document.getElementById('v-doc').hidden=v==='summary'; document.getElementById('doc').classList.toggle('compare',v==='compare'); }
addEventListener('hashchange',()=>{ if(editing) collect(); hide(); route(); });
render();
})();
