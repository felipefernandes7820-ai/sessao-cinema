import { initTheme } from './theme.js';
initTheme();

import { supabase, configured, localMode, tmdbFetch, readRemote, pushRemote, reconcile, snapshotBackup, fingerprint } from './cloud.js';
'use strict';
import {retroData,retroImage} from './retro.js';
const $=(s,el=document)=>el.querySelector(s), $$=(s,el=document)=>[...el.querySelectorAll(s)];
const app=$('#app'), dlg=$('#dlg'), ask=$('#ask');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,9);
const today=()=>{const d=new Date();return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10)};
const MES=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const fdate=s=>{const[y,m,d]=s.split('-');return`${+d} ${MES[m-1].slice(0,3)} ${y}`};
const fnum=n=>n.toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1});
const stars=n=>n?`<span class="stars" title="${fnum(n)} de 5">${'★'.repeat(Math.floor(n))}${n%1?'½':''}</span>`:'';
const norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const plural=(n,a,b)=>`${n} ${n===1?a:b}`;
const GENRES=['Ação','Animação','Aventura','Biografia','Comédia','Crime','Documentário','Drama','Fantasia','Faroeste','Ficção científica','Guerra','História','Musical','Mistério','Romance','Suspense','Terror'];

/* ---------- Banco de dados ---------- */
const STORES=['movies','covers','sessions','lists'];
let db, S={movies:new Map(),sessions:[],lists:[],byMovie:new Map()};
const urls=new Map();
const req=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
function openDB(userId){
  const r=indexedDB.open('sessao-cinema-'+userId,2);
  r.onupgradeneeded=()=>{
    for(const n of [...STORES,'meta'])if(!r.result.objectStoreNames.contains(n))r.result.createObjectStore(n,{keyPath:'id'});
  };
  return req(r);
}
/* Executa várias gravações numa única transação: ou grava tudo, ou nada. */
function write(fn){
  return new Promise((ok,no)=>{
    const t=db.transaction(STORES,'readwrite');
    t.oncomplete=()=>ok();t.onerror=t.onabort=()=>no(t.error||new Error('Falha ao gravar'));
    try{fn(n=>t.objectStore(n))}catch(e){t.abort();no(e)}
  });
}
async function load(){
  const t=db.transaction(STORES,'readonly');
  const [m,c,s,l]=await Promise.all(STORES.map(n=>req(t.objectStore(n).getAll())));
  urls.forEach(u=>URL.revokeObjectURL(u));urls.clear();
  c.forEach(x=>urls.set(x.id,URL.createObjectURL(new Blob([x.data],{type:x.type}))));
  S.movies=new Map(m.map(x=>[x.id,x]));
  S.sessions=s.sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt-a.createdAt);
  S.byMovie=new Map();S.sessions.forEach(x=>{if(!S.byMovie.has(x.movieId))S.byMovie.set(x.movieId,[]);S.byMovie.get(x.movieId).push(x)});
  S.lists=l.sort((a,b)=>b.createdAt-a.createdAt);
}
async function commit(fn,msg){
  try{await exclusive(()=>write(fn))}
  catch(e){console.error(e);toast(e&&e.name==='QuotaExceededError'?'Sem espaço no navegador. Nada foi gravado.':'Não foi possível salvar. Nada foi alterado.',true);return false}
  try{await load();render();if(msg)toast(msg)}
  catch(e){console.error(e);toast('Dados gravados, mas a tela não atualizou. Recarregue o aplicativo.',true)}
  scheduleSync();
  return true;
}

/* ---------- Consultas ---------- */
const sessionsOf=id=>S.byMovie.get(id)||[];
const ratingOf=id=>sessionsOf(id).find(s=>s.rating)?.rating||0; // nota da sessão avaliada mais recente
const movies=()=>[...S.movies.values()].sort((a,b)=>a.title.localeCompare(b.title,'pt-BR'));
const watchedIds=()=>new Set([...S.byMovie.keys(),...[...S.movies.values()].filter(m=>m.watchedUndated).map(m=>m.id)]);
const isWatched=id=>!!S.movies.get(id)?.watchedUndated||S.byMovie.has(id);
const undatedOnly=()=>[...S.movies.values()].filter(m=>m.watchedUndated&&!S.byMovie.has(m.id));
const metadata=m=>[m.year||'',m.duration?m.duration+' min':'',m.genres.join(', ')].filter(Boolean).join(' · ');
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;

/* ---------- Componentes ---------- */
const poster=m=>urls.has(m.id)?`<span class="poster"><img src="${urls.get(m.id)}" alt="Capa de ${esc(m.title)}" loading="lazy"></span>`:`<span class="poster no">${esc(m.title)}</span>`;
/* Data da sessão mais recente; quem foi marcado sem data não mostra nada. */
const seenOn=id=>{const d=sessionsOf(id)[0]?.date;return d?`<span class="seen-on" title="Assistido em ${fdate(d)}">${d.split('-').reverse().join('/')}</span>`:''};
const card=(m,sub)=>`<a class="card" href="#/filme/${esc(m.id)}" aria-label="${esc(m.title)}${m.year?' ('+m.year+')':''}">${poster(m)}<span class="badges">${m.favorite?'<span class="favmark" title="Favorito" aria-label="Favorito">♥</span>':''}${isWatched(m.id)?'<span class="seenmark" title="Assistido" aria-label="Assistido">✓</span>':m.watchlist?'<span class="wantmark" title="Quero assistir" aria-label="Quero assistir">+</span>':''}</span><span class="t">${esc(m.title)}</span><span class="m">${sub??([m.year||'Ano não informado',stars(ratingOf(m.id))].filter(Boolean).join(' · ')+seenOn(m.id))}</span></a>`;
const empty=(title,text,btns='')=>`<div class="empty"><h3>${title}</h3><p>${text}</p><div class="row">${btns}</div></div>`;
const sec=(title,body,link='')=>`<section><div class="sh"><h2>${title}</h2>${link}</div>${body}</section>`;
function sessionRow(s,{showFilm=true}={}){
  const m=S.movies.get(s.movieId);if(!m)return'';
  const [y,mo,d]=s.date.split('-');
  return`<div class="li">
  <div class="day"><b>${+d}</b><span>${MES[mo-1].slice(0,3)}${showFilm?'':' '+y}</span></div>
  ${showFilm?`<a class="th" href="#/filme/${esc(m.id)}">${poster(m)}</a>`:''}
  <div class="in">${showFilm?`<h3><a href="#/filme/${esc(m.id)}">${esc(m.title)}</a> <span class="mu sm">${m.year}</span></h3>`:''}
  <div class="row">${stars(s.rating)||'<span class="mu sm">Sem nota</span>'}${s.rewatch?'<span class="tag">↻ Reassistido</span>':''}</div>
  ${s.review?`<p class="review">${esc(s.review)}</p>`:''}</div>
  <button class="ib" data-a="editSession" data-id="${esc(s.id)}" aria-label="Editar sessão" title="Editar">✎</button>
  <button class="ib" data-a="delSession" data-id="${esc(s.id)}" aria-label="Excluir sessão" title="Excluir">✕</button></div>`;
}
const bars=rows=>{const max=Math.max(...rows.map(r=>r[1]),1);return rows.length?rows.map(([k,v])=>`<div class="hb"><span title="${esc(k)}">${esc(k)}</span><span><i style="width:${v/max*100}%"></i></span><span>${v}</span></div>`).join(''):'<p class="mu sm">Sem dados neste período.</p>'};
const cols=rows=>{const max=Math.max(...rows.map(r=>r[1]),1);return`<div class="cols">${rows.map(([k,v])=>`<div title="${k}: ${v}"><span>${v||''}</span><i style="height:${v/max*78}%"></i><span>${k}</span></div>`).join('')}</div>`};

/* ---------- Páginas ---------- */
const UI={tab:'all',view:'grid',q:'',genre:'',year:'',min:'',sort:'title',dy:'',dm:'',dq:'',sy:''};
try{UI.view=localStorage.getItem('sessao-view')||'grid';UI.sort=localStorage.getItem('sessao-sort')||'title'}catch{}

function home(){
  const dated=[...new Set(S.sessions.map(s=>s.movieId))];
  const favs=movies().filter(m=>m.favorite), queue=movies().filter(m=>m.watchlist&&!isWatched(m.id)), featured=queue[0];
  let last=0;try{last=+localStorage.getItem('sessao-backup')||0}catch{}
  const rail=items=>`<div class="strip">${items.slice(0,14).map(m=>card(m)).join('')}</div>`;
  return`<div class="findline"><button class="btn" data-a="finder"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg> Buscar filmes <kbd>Ctrl K</kbd></button></div>
  ${retroBanner()}
  ${featured?`<div class="next">${poster(featured)}<div><p class="mu">Próximo da sua fila</p><h1>${esc(featured.title)}</h1><p class="mu">${esc(metadata(featured))}</p><div class="row"><a class="btn p" href="#/filme/${esc(featured.id)}">Ver filme</a><button class="btn" data-a="pick">Sortear filme</button></div></div></div>`:''}
  ${goalHTML()}
  ${queue.length>1?sec('Quero assistir',rail(queue),'<a href="#/colecao" data-a="goWant">Ver fila</a>'):''}
  ${dated.length?sec('Vistos por último',`<div class="strip">${dated.slice(0,12).map(id=>{const x=sessionsOf(id)[0];return card(S.movies.get(id),fdate(x.date)+' '+stars(x.rating))}).join('')}</div>`,'<a href="#/diario">Ver diário</a>'):''}
  <div id="franchises">${franchisesHTML()}</div>
  ${catalogHTML()}
  ${favs.length?sec('Favoritos',rail(favs),'<a href="#/colecao" data-a="goFav">Ver todos</a>'):''}
  ${S.movies.size&&Date.now()-last>30*864e5?'<div class="notice">Guarde uma cópia da coleção.<a href="#/backup">Fazer backup</a></div>':''}`;
}

function filtered(){
  const q=norm(UI.q.trim()), watched=watchedIds();
  const list=movies().filter(m=>(UI.tab==='all'||(UI.tab==='seen'&&watched.has(m.id))||(UI.tab==='want'&&m.watchlist)||(UI.tab==='fav'&&m.favorite)||(UI.tab==='unseen'&&!watched.has(m.id)))
    &&(!q||[...titlesOf(m),norm(m.director),norm(m.cast),...m.genres.map(norm)].some(t=>t.includes(q)))&&(!UI.genre||m.genres.includes(UI.genre))&&(!UI.year||m.year===+UI.year)&&(!UI.min||ratingOf(m.id)>=+UI.min));
  const sorters={added:(a,b)=>b.createdAt-a.createdAt,year:(a,b)=>b.year-a.year,rating:(a,b)=>ratingOf(b.id)-ratingOf(a.id),watched:(a,b)=>(sessionsOf(b.id)[0]?.date||'').localeCompare(sessionsOf(a.id)[0]?.date||'')};
  return sorters[UI.sort]?list.sort(sorters[UI.sort]):list;
}
function results(){
  const l=filtered();
  if(!l.length)return empty('Nada por aqui',S.movies.size?'Nenhum filme corresponde aos filtros selecionados.':'Sua coleção está vazia.',S.movies.size?'<button class="btn" data-a="clear">Limpar filtros</button>':'<button class="btn p" data-a="newMovie">Cadastrar filme</button><button class="btn" data-a="batch">Importar vários</button>');
  const count=`<div class="results-count"><p class="mu sm">${plural(l.length,'filme','filmes')}</p><button class="btn ghost sm" data-a="clear">Limpar filtros</button></div>`;
  if(UI.view==='grid')return count+`<div class="grid">${l.map(m=>card(m)).join('')}</div>`;
  return count+`<div class="list">${l.map(m=>`<div class="li"><a class="th" href="#/filme/${esc(m.id)}">${poster(m)}</a><div class="in"><h3><a href="#/filme/${esc(m.id)}">${esc(m.title)}</a> <span class="mu sm">${m.year||''}</span></h3><div class="mu sm">${[m.director,m.genres.join(', '),m.duration?m.duration+' min':''].filter(Boolean).map(esc).join(' · ')}</div><div class="mu sm">${isWatched(m.id)?'✓ Assistido':m.watchlist?'Quero assistir':''}${m.watchedUndated&&!sessionsOf(m.id).length?' sem data':''}</div></div>${stars(ratingOf(m.id))}${m.favorite?'<span title="Favorito" style="color:var(--ac)">♥</span>':''}</div>`).join('')}</div>`;
}
function collection(){
  const all=movies(), watched=watchedIds(), genres=[...new Set(all.flatMap(m=>m.genres))].sort((a,b)=>a.localeCompare(b)), years=[...new Set(all.map(m=>m.year).filter(Boolean))].sort((a,b)=>b-a);
  if(!genres.includes(UI.genre))UI.genre='';if(!years.includes(+UI.year))UI.year='';
  const opt=(v,t,cur)=>`<option value="${esc(v)}"${String(v)===String(cur)?' selected':''}>${esc(t)}</option>`;
  const tabs=[['all','Todos',all.length],['seen','Assistidos',watched.size],['want','Quero assistir',all.filter(m=>m.watchlist).length],['fav','Favoritos',all.filter(m=>m.favorite).length],['unseen','Não assistidos',all.length-watched.size]];
  return`<div class="head"><div><h1>Minha coleção</h1><p class="sub">${plural(all.length,'filme','filmes')} na biblioteca</p></div><div class="row"><button class="btn p" data-a="batch">Importar vários</button><button class="btn${UI.view==='grid'?' on':''}" data-a="view" data-id="grid" aria-label="Visualizar em grade" title="Grade">▦</button><button class="btn${UI.view==='list'?' on':''}" data-a="view" data-id="list" aria-label="Visualizar em lista" title="Lista">☰</button></div></div>
  <div class="tabs">${tabs.map(([k,t,n])=>`<button class="${UI.tab===k?'on':''}" data-a="tab" data-id="${k}" aria-pressed="${UI.tab===k}">${t}<span class="tabnum">${n}</span></button>`).join('')}</div>
  <div class="filters"><input type="search" data-f="q" placeholder="Título, direção, elenco ou gênero" aria-label="Buscar na coleção" value="${esc(UI.q)}">
  <select data-f="genre" aria-label="Gênero">${opt('','Gênero',UI.genre)}${genres.map(g=>opt(g,g,UI.genre)).join('')}</select>
  <select data-f="year" aria-label="Ano">${opt('','Ano',UI.year)}${years.map(y=>opt(y,y,UI.year)).join('')}</select>
  <select data-f="min" aria-label="Nota mínima">${opt('','Nota mínima',UI.min)}${[5,4.5,4,3.5,3,2.5,2,1.5,1,.5].map(n=>opt(n,'★ '+fnum(n)+(n<5?' ou mais':''),UI.min)).join('')}</select>
  <select data-f="sort" aria-label="Ordenar">${[['title','Título A–Z'],['added','Últimos adicionados'],['year','Lançamento'],['rating','Melhor nota'],['watched','Vistos recentemente']].map(([v,t])=>opt(v,t,UI.sort)).join('')}</select></div>
  <div id="results">${results()}</div>`;
}

function diary(){
  if(UI.calendar)return calendarPage();
  const years=[...new Set(S.sessions.map(s=>s.date.slice(0,4)))];
  if(!years.includes(UI.dy))UI.dy='';
  return`<div class="head"><h1>Diário</h1><div class="row"><button class="btn" data-a="calendar">Calendário</button>
  <select data-f="dm" aria-label="Mês" style="width:auto"><option value="">Todos os meses</option>${MES.map((m,i)=>{const v=String(i+1).padStart(2,'0');return`<option value="${v}"${UI.dm===v?' selected':''}>${m}</option>`}).join('')}</select>
  <select data-f="dy" aria-label="Ano" style="width:auto"><option value="">Todos os anos</option>${years.map(y=>`<option${UI.dy===y?' selected':''}>${y}</option>`).join('')}</select></div></div>
  <input class="diary-q" type="search" data-f="dq" placeholder="Procurar no diário" aria-label="Procurar no diário" value="${esc(UI.dq)}">
  <div id="diary-body">${diaryBody()}</div>`;
}
function diaryBody(){
  const match=id=>{const m=S.movies.get(id);return!UI.dq||[m?.title,m?.originalTitle].some(v=>norm(v).includes(norm(UI.dq.trim())))};
  const l=S.sessions.filter(s=>match(s.movieId)&&(!UI.dy||s.date.startsWith(UI.dy))&&(!UI.dm||s.date.slice(5,7)===UI.dm));
  const groups={};l.forEach(s=>(groups[s.date.slice(0,7)]??=[]).push(s));
  const unknown=undatedOnly().filter(m=>match(m.id));
  return`${l.length?Object.entries(groups).map(([k,v])=>sec(`${MES[k.slice(5)-1]} ${k.slice(0,4)}`,`<div class="list">${v.map(s=>sessionRow(s)).join('')}</div>`,`<span class="mu sm">${plural(v.length,'sessão','sessões')}</span>`)).join(''):empty(S.sessions.length?'Nenhuma sessão encontrada':'Nenhuma sessão com data',S.sessions.length?'Mude o nome, o mês ou o ano.':'Cada vez que você assistir a um filme, registre a data e a nota.','<button class="btn p" data-a="log">Registrar sessão</button>')}
  ${unknown.length?sec('Assistidos sem data',`<p class="mu sm" style="margin-bottom:12px">${plural(unknown.length,'filme','filmes')} sem sessão datada. Não aparecem nos totais por mês ou ano.</p><div class="list">${unknown.map(m=>`<div class="li"><a class="th" href="#/filme/${esc(m.id)}">${poster(m)}</a><div class="in"><h3><a href="#/filme/${esc(m.id)}">${esc(m.title)}</a></h3><span class="mu sm">${m.year||''}</span></div><button class="btn" data-a="log" data-id="${esc(m.id)}">Dar data</button></div>`).join('')}</div>`):''}`;
}

function film(id){
  const m=S.movies.get(id);
  if(!m)return empty('Filme não encontrado','Ele pode ter sido excluído.','<a class="btn" href="#/colecao">Ir para a coleção</a>');
  const ss=sessionsOf(id), inLists=S.lists.filter(l=>l.movieIds.includes(id)), r=ratingOf(id);
  return`<div class="head"><a href="#/colecao" class="btn ghost">‹ Coleção</a></div><div class="film">${poster(m)}<div>
  <h1>${esc(m.title)}</h1>${m.originalTitle&&m.originalTitle!==m.title?`<p class="mu">${esc(m.originalTitle)}</p>`:''}<p class="mu">${esc(metadata(m)||'Dados técnicos não informados')}</p>
  <div class="movie-status">${ss.length?'<span class="statuspill">✓ Assistido · '+plural(ss.length,'sessão','sessões')+'</span>':m.watchedUndated?'<span class="statuspill">✓ Assistido sem data</span>':'<span class="statuspill neutral">Não assistido</span>'}${m.watchlist?'<span class="statuspill neutral">Quero assistir</span>':''}</div>
  ${r?`<p style="font-size:20px;margin-top:6px">${stars(r)}</p>`:''}
  <p class="syn">${esc(m.synopsis||'Sinopse não disponível. Você pode adicionar em Editar.')}</p>
  <dl><dt>Direção</dt><dd>${esc(m.director||'Não informado')}</dd>${m.cast?`<dt>Elenco</dt><dd>${esc(m.cast)}</dd>`:''}${inLists.length?`<dt>Listas</dt><dd>${inLists.map(l=>`<a href="#/lista/${esc(l.id)}" style="text-decoration:underline">${esc(l.name)}</a>`).join(', ')}</dd>`:''}</dl>
  <div class="row"><button class="btn p" data-a="log" data-id="${esc(id)}">Registrar sessão</button>
  ${!ss.length?`<button class="btn${m.watchedUndated?' on':''}" data-a="markSeen" data-id="${esc(id)}" aria-pressed="${!!m.watchedUndated}">${m.watchedUndated?'Desmarcar assistido':'✓ Marcar assistido (sem data)'}</button>`: ''}
  <button class="btn${m.favorite?' on':''}" data-a="fav" data-id="${esc(id)}" aria-pressed="${!!m.favorite}">♥ ${m.favorite?'Favorito':'Favoritar'}</button>
  <button class="btn${m.watchlist?' on':''}" data-a="want" data-id="${esc(id)}" aria-pressed="${!!m.watchlist}">${m.watchlist?'✓ Na fila':'+ Quero assistir'}</button>
  <button class="btn" data-a="toLists" data-id="${esc(id)}">Listas</button>
  <button class="btn" data-a="editMovie" data-id="${esc(id)}">Editar</button>
  <button class="btn d" data-a="delMovie" data-id="${esc(id)}">Excluir</button></div></div></div>
  ${m.tmdbId?`<div id="saga" data-tid="${Number(m.tmdbId)}">${sagaHTML(sagaCache.get(Number(m.tmdbId))||[])}</div>`:''}
  ${sec('Suas sessões',ss.length?`<div class="list">${ss.map(s=>sessionRow(s,{showFilm:false})).join('')}</div>`:'<p class="mu sm">Você ainda não registrou nenhuma sessão deste filme.</p>',ss.length?`<span class="mu sm">${plural(ss.length,'sessão','sessões')}</span>`:'')}`;
}

function lists(){
  return`<div class="head"><h1>Listas</h1><button class="btn p" data-a="newList">Nova lista</button></div>
  ${S.lists.length?`<div class="folders">${S.lists.map(l=>`<a class="folder" href="#/lista/${esc(l.id)}"><div class="fan">${[0,1,2,3].map(i=>{const m=S.movies.get(l.movieIds[i]);return m?poster(m):'<span class="poster"></span>'}).join('')}</div><h3>${esc(l.name)}</h3><span class="mu sm">${plural(l.movieIds.length,'filme','filmes')}</span></a>`).join('')}</div>`
  :empty('Nenhuma lista criada','Organize seus filmes do seu jeito. Sugestões de nome:',['Melhores filmes que já assisti','Filmes de ação','Favoritos de todos os tempos','Filmes que quero assistir'].map(n=>`<button class="btn" data-a="newList" data-id="${n}">${n}</button>`).join(''))}`;
}
function listPage(id){
  const l=S.lists.find(x=>x.id===id);
  if(!l)return empty('Lista não encontrada','Ela pode ter sido excluída.','<a class="btn" href="#/listas">Ver listas</a>');
  const ms=l.movieIds.map(i=>S.movies.get(i)).filter(Boolean);
  return`<div class="head"><div><h1>${esc(l.name)}</h1><p class="mu">${l.description?esc(l.description)+' · ':''}${plural(ms.length,'filme','filmes')}</p></div><div class="row"><button class="btn p" data-a="addToList" data-id="${esc(id)}">Adicionar filmes</button><button class="btn" data-a="editList" data-id="${esc(id)}">Editar</button><button class="btn d" data-a="delList" data-id="${esc(id)}">Excluir</button></div></div>
  ${ms.length?`<div class="grid">${ms.map(m=>`<div style="min-width:0">${card(m)}<button class="btn sm" style="width:100%;margin-top:6px;min-height:32px" data-a="removeFromList" data-id="${esc(id)}" data-movie="${esc(m.id)}">Remover</button></div>`).join('')}</div>`:empty('Lista vazia',S.movies.size?'Adicione filmes da sua coleção.':'Cadastre filmes primeiro.',S.movies.size?'':'<button class="btn" data-a="newMovie">Cadastrar filme</button>')}`;
}

function statsPage(){
  const unknown=undatedOnly(), total=watchedIds().size;
  if(!S.sessions.length)return`<div class="head"><h1>Estatísticas</h1></div>${goalHTML()}<div class="stats"><div class="stat"><b>${total}</b><span>Filmes assistidos</span></div><div class="stat"><b>${unknown.length}</b><span>Sem data</span></div><div class="stat"><b>0</b><span>Sessões datadas</span></div><div class="stat"><b>–</b><span>Média das notas</span></div></div><div style="margin-top:22px">${empty('Ainda não há sessões datadas','Os gráficos por mês, ano, notas e tempo de tela consideram apenas sessões registradas com data.','<button class="btn p" data-a="log">Registrar sessão</button>')}</div>`;
  const years=[...new Set(S.sessions.map(s=>s.date.slice(0,4)))];
  if(!years.includes(UI.sy))UI.sy='';
  const l=S.sessions.filter(s=>!UI.sy||s.date.startsWith(UI.sy));
  const count=f=>{const c=Object.create(null);l.forEach(s=>[].concat(f(S.movies.get(s.movieId))).filter(Boolean).forEach(k=>c[k]=(c[k]||0)+1));return Object.entries(c).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,8)};
  const rated=l.filter(s=>s.rating), by={};rated.forEach(s=>(by[s.movieId]??=[]).push(s.rating));
  const top=Object.entries(by).map(([id,v])=>[S.movies.get(id),avg(v)]).sort((a,b)=>b[1]-a[1]||a[0].title.localeCompare(b[0].title)).slice(0,6);
  const month=UI.sy||years[0];
  const perMonth=MES.map((m,i)=>[m.slice(0,3),S.sessions.filter(s=>s.date.startsWith(`${month}-${String(i+1).padStart(2,'0')}`)).length]);
  const perYear=[...years].reverse().map(y=>[y,S.sessions.filter(s=>s.date.startsWith(y)).length]);
  const mins=l.reduce((t,s)=>t+S.movies.get(s.movieId).duration,0), missingDuration=l.filter(s=>!S.movies.get(s.movieId).duration).length;
  return`<div class="head"><h1>Estatísticas</h1><select data-f="sy" aria-label="Período" style="width:auto"><option value="">Todo o período</option>${years.map(y=>`<option${UI.sy===y?' selected':''}>${y}</option>`).join('')}</select></div>
  <a class="retro-banner" href="#/retro/${UI.sy||retroYear()}"><b>Retrospectiva do ano</b><span>Seus melhores filmes e uma imagem para compartilhar</span></a>
  ${goalHTML()}
  <div class="stats"><div class="stat"><b>${new Set(l.map(s=>s.movieId)).size}</b><span>Filmes com data</span></div><div class="stat"><b>${l.length}</b><span>sessões (${plural(l.filter(s=>s.rewatch).length,'reassistida','reassistidas')})</span></div><div class="stat"><b>${rated.length?fnum(avg(rated.map(s=>s.rating))):'–'}</b><span>média das notas</span></div><div class="stat"><b>${Math.round(mins/60)}h</b><span>de tela</span></div></div>
  ${!UI.sy&&unknown.length?`<div class="notice"><span>${total} filmes assistidos no total, incluindo ${unknown.length} sem data. Os gráficos abaixo usam somente sessões datadas.</span><a href="#/diario">Ver diário</a></div>`:''}
  ${missingDuration?`<p class="mu sm" style="margin-top:9px">Tempo de tela parcial: ${plural(missingDuration,'sessão sem duração informada','sessões sem duração informada')}.</p>`: ''}
  ${sec(`Sessões por mês em ${month}`,cols(perMonth))}
  ${sec('Sessões por ano',bars(perYear.reverse()))}
  <div class="two">${sec('Gêneros mais assistidos',bars(count(m=>m.genres)))}${sec('Diretores mais assistidos',bars(count(m=>m.director)))}
  ${sec('Atores mais vistos',bars(count(m=>m.cast?m.cast.split(', ').slice(0,4):[])))}
  ${sec('Décadas',bars(count(m=>m.year?'Anos '+Math.floor(m.year/10)*10:'')))}
  ${sec('Distribuição das notas',cols([.5,1,1.5,2,2.5,3,3.5,4,4.5,5].map(n=>[String(n).replace('.',','),rated.filter(s=>s.rating===n).length])))}
  ${sec('Mais bem avaliados',top.length?`<div class="list">${top.map(([m,v])=>`<div class="li"><a class="th" href="#/filme/${esc(m.id)}">${poster(m)}</a><div class="in"><h3><a href="#/filme/${esc(m.id)}">${esc(m.title)}</a></h3><span class="stars">★ ${fnum(v)}</span></div></div>`).join('')}</div>`:'<p class="mu sm">Sem notas neste período.</p>')}</div>
  ${sec('Histórico de atividade',`<div class="list">${l.slice(0,15).map(s=>{const m=S.movies.get(s.movieId);return`<div class="li"><span class="mu sm" style="width:92px;flex:none">${fdate(s.date)}</span><div class="in"><a href="#/filme/${esc(m.id)}">${esc(m.title)}</a></div>${stars(s.rating)}</div>`}).join('')}</div>`,'<a href="#/diario">Diário completo</a>')}`;
}

function backupPage(){
  return`<div class="head"><h1>Backup</h1></div>
  <p class="mu" style="max-width:620px">O Sessão mantém uma cópia neste navegador. Confira a sincronização em Conta antes de limpar os dados do site. Exporte um backup com frequência e guarde-o em um lugar seguro.</p>
  ${sec('Exportar',`<p class="sm mu" style="margin-bottom:12px">${plural(S.movies.size,'filme','filmes')}, ${plural(S.sessions.length,'sessão','sessões')} e ${plural(S.lists.length,'lista','listas')}, com as capas.</p><button class="btn p" data-a="export">Exportar backup</button>`)}
  ${sec('Importar',`<p class="sm mu" style="margin-bottom:12px">Restaure um arquivo exportado pelo Sessão ou leve seus filmes, sessões, listas e capas para outro dispositivo. A importação aceita backups da versão anterior. Após entrar na mesma conta, os dados sincronizam automaticamente entre dispositivos.</p><label class="btn">Escolher arquivo<input type="file" id="imp" accept=".json,application/json" hidden></label>`)}
  ${sec('Recuperação',`<p class="sm mu" style="margin-bottom:12px">Quando houver conflito de sincronização, uma cópia dos dois lados fica neste dispositivo.</p><div class="row"><button class="btn" data-a="recoverLocal">Exportar cópia local</button><button class="btn" data-a="recoverCloud">Exportar cópia da nuvem</button></div>`)}`;
}

/* ---------- Retrospectiva do ano ---------- */
// em janeiro ainda interessa o ano que acabou
const retroYear=()=>{const t=today(),y=+t.slice(0,4);return String(t.slice(5,7)==='01'?y-1:y)};
const retroYears=()=>[...new Set(S.sessions.map(s=>s.date.slice(0,4)))].sort().reverse();
function retroBanner(){
  const y=retroYear();
  if(!['12','01'].includes(today().slice(5,7))||!retroYears().includes(y))return'';
  return`<a class="retro-banner" href="#/retro/${y}"><b>Seu ${y} no cinema</b><span>Ver a retrospectiva</span></a>`;
}
function retroPage(id){
  const years=retroYears(), year=years.includes(id)?id:years.includes(retroYear())?retroYear():years[0];
  const d=year&&retroData(year,S.sessions,S.movies);
  if(!d)return`<div class="head"><h1>Retrospectiva</h1></div>${empty('Ainda não há sessões com data','Registre o que assistiu para montar o seu ano.','<button class="btn p" data-a="log">Registrar sessão</button>')}`;
  const max=Math.max(...d.meses.map(m=>m[1]));
  const fact=(label,value,extra='')=>value?`<div class="retro-fact"><span>${label}</span><b>${esc(value)}</b>${extra?`<small>${extra}</small>`:''}</div>`:'';
  const times=r=>r&&plural(r[1],'sessão','sessões');
  return`<div class="head"><h1>Retrospectiva</h1><div class="row">${years.map(y=>`<a class="btn${y===year?' p':''}" href="#/retro/${y}">${y}</a>`).join('')}</div></div>
  <div class="retro-hero"><div class="retro-wall" aria-hidden="true">${d.films.filter(f=>urls.has(f.m.id)).slice(0,24).map(f=>`<img src="${urls.get(f.m.id)}" alt="">`).join('')}</div>
    <div class="retro-title"><p>Seu ano no cinema</p><strong>${year}</strong></div></div>
  <div class="stats"><div class="stat"><b>${d.films.length}</b><span>${d.films.length===1?'filme':'filmes'}</span></div><div class="stat"><b>${d.hours}h</b><span>de tela</span></div><div class="stat"><b>${d.average?fnum(d.average):'–'}</b><span>média das notas</span></div><div class="stat"><b>${d.rewatches}</b><span>${d.rewatches===1?'reassistida':'reassistidas'}</span></div></div>
  <div class="row retro-actions"><button class="btn p" data-a="retroShare" data-id="${year}">Compartilhar imagem</button></div>
  ${d.top.length?sec('Os melhores do ano',`<ol class="retro-top">${d.top.map(f=>`<li>${card(f.m,'★ '+fnum(f.nota))}</li>`).join('')}</ol>`):''}
  <div class="retro-facts">${fact('Gênero do ano',d.genre?.[0],times(d.genre))}${fact('Direção mais vista',d.director?.[0],times(d.director))}${fact('Quem mais apareceu',d.actor?.[0],times(d.actor))}${fact('Mês mais cinéfilo',d.bestMonth[0],plural(d.bestMonth[1],'sessão','sessões'))}${fact('Primeiro do ano',d.first.title,fdate(d.firstDate))}${fact('Último registrado',d.last.title,fdate(d.lastDate))}${fact('Mais longo',d.longest?.title,d.longest?d.longest.duration+' min':'')}</div>
  ${sec('Mês a mês',cols(d.meses.map(([m,n])=>[m.slice(0,3),n])))}
  <p class="mu sm">Contam só as sessões com data registrada em ${year}.</p>`;
}
async function retroShare(year){
  try{
    const blob=await retroImage(retroData(year,S.sessions,S.movies),id=>urls.get(id));
    const file=new File([blob],`sessao-${year}.png`,{type:'image/png'});
    if(matchMedia('(pointer:coarse)').matches&&navigator.canShare?.({files:[file]})){await navigator.share({files:[file]});return}
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    toast('Imagem salva.');
  }catch(e){if(e.name!=='AbortError')toast('Não foi possível criar a imagem.',true)}
}

/* ---------- Meta do ano (guardada neste aparelho) ---------- */
const goalKey=()=>'sessao-meta-'+today().slice(0,4);
const getGoal=()=>{try{return+localStorage.getItem(goalKey())||0}catch{return 0}};
function goalHTML(){
  const year=today().slice(0,4), goal=getGoal();
  const n=new Set(S.sessions.filter(x=>x.date.startsWith(year)).map(x=>x.movieId)).size;
  if(!goal)return`<div class="goal"><button type="button" class="btn" data-a="goal">Definir meta de filmes para ${year}</button></div>`;
  return`<div class="goal"><div class="goal-top"><span><b>${n}</b> de ${goal} filmes em ${year}${n>=goal?'. Meta batida!':''}</span><button type="button" data-a="goal">Alterar meta</button></div><progress max="${goal}" value="${Math.min(n,goal)}" aria-label="Meta de ${year}"></progress></div>`;
}
function goalForm(){
  openForm(`<h3>Meta de ${today().slice(0,4)}</h3><label style="margin-top:14px">Quantos filmes? (0 remove a meta)<input name="goal" type="number" inputmode="numeric" min="0" max="2000" value="${getGoal()||''}"></label>`,
  async f=>{
    const n=Number(f.elements.goal.value||0);
    if(!Number.isInteger(n)||n<0||n>2000)throw new Error('Informe um número de 0 a 2000.');
    localStorage.setItem(goalKey(),n);dlg.close();render();
  },true);
}

/* ---------- Catálogo da tela inicial ---------- */
/* Listas fixas; capas e IDs vêm da busca do TMDB e ficam em cache por 7 dias. */
const CATALOG=[
  ['pop','Grandes sucessos','Oppenheimer|2023;Barbie|2023;Duna: Parte Dois|2024;Vingadores: Ultimato|2019;Avatar|2009;Titanic|1997;Divertida Mente 2|2024;Coringa|2019;Top Gun: Maverick|2022;Homem-Aranha: Sem Volta para Casa|2021;Deadpool & Wolverine|2024;Jurassic Park|1993'],
  ['cla','Clássicos','O Poderoso Chefão|1972;Pulp Fiction|1994;Forrest Gump|1994;Um Sonho de Liberdade|1994;Clube da Luta|1999;Matrix|1999;De Volta para o Futuro|1985;O Iluminado|1980;Os Bons Companheiros|1990;Gladiador|2000;O Silêncio dos Inocentes|1991'],
  ['sci','Ficção e aventura','Interestelar|2014;A Origem|2010;Blade Runner 2049|2017;A Chegada|2016;Mad Max: Estrada da Fúria|2015;Alien, o Oitavo Passageiro|1979;O Senhor dos Anéis: A Sociedade do Anel|2001;Harry Potter e a Pedra Filosofal|2001;Star Wars|1977;O Exterminador do Futuro 2|1991'],
  ['ani','Animação','A Viagem de Chihiro|2001;Toy Story|1995;Shrek|2001;O Rei Leão|1994;Procurando Nemo|2003;Up: Altas Aventuras|2009;Viva: A Vida é uma Festa|2017;Homem-Aranha no Aranhaverso|2018;Ratatouille|2007;WALL·E|2008'],
  ['ter','Terror e suspense','Corra!|2017;Hereditário|2018;Um Lugar Silencioso|2018;Invocação do Mal|2013;It: A Coisa|2017;Pânico|1996;Se7en|1995;Parasita|2019;O Exorcista|1973;Ilha do Medo|2010'],
  ['aca','Ação','John Wick|2014;Batman: O Cavaleiro das Trevas|2008;Duro de Matar|1988;Missão: Impossível - Efeito Fallout|2018;Kill Bill: Volume 1|2003;Velozes e Furiosos 5|2011;Pantera Negra|2018;Logan|2017;Os Caçadores da Arca Perdida|1981;Matrix Reloaded|2003'],
  ['com','Comédia','Se Beber, Não Case!|2009;As Branquelas|2004;Superbad|2007;Gente Grande|2010;Esqueceram de Mim|1990;O Grande Lebowski|1998;Meninas Malvadas|2004;O Máskara|1994;Click|2006;Todo Poderoso|2003'],
  ['rom','Romance','La La Land|2016;Diário de uma Paixão|2004;Orgulho e Preconceito|2005;Antes do Amanhecer|1995;Como Eu Era Antes de Você|2016;A Culpa é das Estrelas|2014;Brilho Eterno de uma Mente sem Lembranças|2004;10 Coisas que Eu Odeio em Você|1999;Questão de Tempo|2013'],
  ['br','Do Brasil','Ainda Estou Aqui|2024;Cidade de Deus|2002;O Auto da Compadecida|2000;Tropa de Elite|2007;Central do Brasil|1998;Bacurau|2019;Que Horas Ela Volta?|2015;Carandiru|2003;Minha Mãe é uma Peça|2013;Lisbela e o Prisioneiro|2003'],
];
const CAT_KEY='sessao-catalogo-v1';
let catCache={}, catError='', hideSeen=false, catPick='';
try{hideSeen=localStorage.getItem('sessao-ocultar-vistos')==='1'}catch{}
try{catCache=JSON.parse(localStorage.getItem(CAT_KEY))||{}}catch{}
const catBusy=new Set(), catSaving=new Set(), tmdbItems=new Map();
let dlgRefresh=null; // redesenha cartões abertos no diálogo (busca ou detalhes)
const slim=r=>({popularity:r.popularity,id:Number(r.id),title:r.title,original_title:r.original_title,release_date:r.release_date,poster_path:r.poster_path,overview:r.overview});
const catFind=t=>findDup({tmdbId:t.id,title:t.title,originalTitle:t.original_title,year:+(t.release_date||'').slice(0,4)||0});
function catButtons(t){
  const m=catFind(t), seen=!!m&&isWatched(m.id), want=!!m&&!seen&&!!m.watchlist, busy=catSaving.has(t.id);
  const btn=(action,on,label,off)=>`<button type="button" data-a="${action}" data-id="${t.id}" aria-pressed="${on}"${off?' disabled':''}>${label}</button>`;
  return`<div class="cat-acts">${btn('catSeen',seen,seen?'✓ Visto':'✓ Vi',busy)}${btn('catWant',want,want?'✓ Na fila':'+ Quero',busy||seen)}</div>`;
}
const catImg=(t,size)=>{const src=tmdbImg(t.poster_path,size);return src?`<img src="${src}" alt="${esc(t.title)}" loading="lazy">`:`<span>${esc(t.title)}</span>`};
function catCard(t){
  tmdbItems.set(t.id,t);
  return`<div class="cat-card"><button type="button" class="cat-poster" data-a="catInfo" data-id="${t.id}" aria-label="Detalhes de ${esc(t.title)}">${catImg(t,'w342')}</button><span class="cat-t">${esc(t.title)}</span><span class="cat-y">${esc((t.release_date||'').slice(0,4))}</span>${catButtons(t)}</div>`;
}
async function catInfo(tid){
  const t=tmdbItems.get(tid);if(!t)return;
  panel(`<div id="cat-info" data-tid="${tid}"><div class="head"><h2>${esc(t.title)}</h2><button class="btn" data-a="close">Fechar</button></div>
  <div class="cat-detail"><div class="cat-poster">${catImg(t,'w342')}</div><div><p class="sm mu cat-meta">${esc((t.release_date||'').slice(0,4))}</p><p class="cat-syn">${esc(t.overview||'Carregando…')}</p><div class="cat-people sm mu"></div><div class="cat-slot"></div></div></div><div class="cat-more"></div></div>`);
  let related=[];
  const box=$('#cat-info');
  const paint=()=>{
    if(!box.isConnected)return;
    const m=catFind(t);
    $('.cat-slot',box).innerHTML=catButtons(t)+(m?`<button type="button" class="btn" data-a="toLists" data-id="${esc(m.id)}">Adicionar a uma lista</button><a class="btn" href="#/filme/${esc(m.id)}" data-a="close">Ver ficha</a>`:'');
    if(related.length){const el=$('.cat-more .cat-strip',box), x=el?.scrollLeft||0;$('.cat-more',box).innerHTML=sec('Da mesma franquia',`<div class="cat-strip">${related.map(catCard).join('')}</div>`);$('.cat-more .cat-strip',box).scrollLeft=x}
  };
  dlgRefresh=paint;paint();
  try{
    const raw=await api('/api/movie/'+tid), full=movieFromTMDB(raw,tid);
    if(!box.isConnected)return;
    $('.cat-meta',box).textContent=metadata(full);
    $('.cat-syn',box).textContent=full.synopsis||'Sem sinopse em português.';
    $('.cat-people',box).textContent=[full.director&&'Direção: '+full.director,full.cast&&'Elenco: '+full.cast].filter(Boolean).join(' · ');
    try{related=await sagaOf(tid,raw);paint()}catch{} // a franquia é um extra; os detalhes continuam na tela
  }catch(e){if(box.isConnected)$('.cat-syn',box).textContent=t.overview||e.message}
}
const sagaCache=new Map();
async function sagaOf(tid,raw){
  if(sagaCache.has(tid))return sagaCache.get(tid);
  const saga=Number((raw||await api('/api/movie/'+tid)).belongs_to_collection?.id);
  const parts=saga?(await api('/api/collection/'+saga)).parts||[]:[];
  const list=parts.filter(r=>r.title&&r.poster_path&&Number(r.id)!==tid).sort((a,b)=>String(a.release_date||'9').localeCompare(String(b.release_date||'9'))).map(slim);
  sagaCache.set(tid,list);return list;
}
const sagaHTML=list=>list.length?sec('Da mesma franquia',`<div class="cat-strip">${list.map(catCard).join('')}</div>`):'';
/* ---------- Complete as franquias ---------- */
/* Guarda em qual franquia cada filme visto está e quais filmes ela tem; o TMDB é consultado uma vez. */
const SAGA_KEY='sessao-franquias-v1', WEEK=7*864e5;
let sagas={of:{},parts:{}}, sagaBusy=false, sagaRetry=0;
try{const x=JSON.parse(localStorage.getItem(SAGA_KEY));if(x?.of&&x.parts)sagas=x}catch{}
const watchedTmdb=()=>movies().filter(m=>m.tmdbId&&isWatched(m.id)).map(m=>Number(m.tmdbId));
function franchisesHTML(){
  const byId=new Map();
  for(const tid of watchedTmdb()){const c=sagas.of[tid];if(c&&sagas.parts[c])byId.set(c,sagas.parts[c])}
  const list=[...byId.values()].map(c=>{
    const missing=c.items.filter(t=>{const m=catFind(t);return!m||!isWatched(m.id)});
    return{name:c.name,total:c.items.length,seen:c.items.length-missing.length,missing};
  }).filter(c=>c.total>1&&c.missing.length).sort((a,b)=>b.seen/b.total-a.seen/a.total||a.missing.length-b.missing.length).slice(0,6);
  if(!list.length)return'';
  return sec('Complete as franquias',list.map(c=>`<div class="saga"><p><b>${esc(c.name)}</b> <span class="mu sm">você viu ${c.seen} de ${c.total}</span></p><progress max="${c.total}" value="${c.seen}" aria-label="${esc(c.name)}"></progress><div class="cat-strip">${c.missing.map(catCard).join('')}</div></div>`).join(''));
}
function paintFranchises(){
  const box=$('#franchises');if(!box)return;
  const x=$$('.cat-strip',box).map(e=>e.scrollLeft);
  box.innerHTML=franchisesHTML();
  $$('.cat-strip',box).forEach((e,i)=>e.scrollLeft=x[i]||0);
}
async function loadFranchises(){
  if(sagaBusy||Date.now()<sagaRetry)return;
  const ids=watchedTmdb();
  const unknown=ids.filter(id=>sagas.of[id]===undefined);
  const stale=()=>[...new Set(ids.map(id=>sagas.of[id]).filter(Boolean))].filter(c=>!(Date.now()-sagas.parts[c]?.t<WEEK));
  if(!unknown.length&&!stale().length)return;
  sagaBusy=true;
  try{
    await parallelLimit(unknown,3,async id=>{
      try{sagas.of[id]=Number((await api('/api/movie/'+id)).belongs_to_collection?.id)||0}catch{sagaRetry=Date.now()+6e4}
    });
    await parallelLimit(stale(),3,async c=>{
      try{
        const d=await api('/api/collection/'+c), now=today();
        const items=(d.parts||[]).filter(r=>r.title&&r.poster_path&&r.release_date&&r.release_date<=now).sort((a,b)=>a.release_date.localeCompare(b.release_date)).map(slim);
        sagas.parts[c]={t:Date.now(),name:String(d.name||'Franquia').replace(/\s*[:-]?\s*(\(?Cole[çc][ãa]o\)?|Collection)\s*$/i,''),items};
      }catch{sagaRetry=Date.now()+6e4}
    });
    try{localStorage.setItem(SAGA_KEY,JSON.stringify(sagas))}catch{}
  }finally{sagaBusy=false}
  paintFranchises();
}

/* Na ficha do filme: preenche a seção quando o TMDB responder. */
async function sagaPaint(){
  const box=$('#saga');if(!box)return;
  const tid=Number(box.dataset.tid);
  try{
    const list=sagaCache.get(tid)||await sagaOf(tid);
    if(box.isConnected)box.innerHTML=sagaHTML(list);
  }catch(e){if(box.isConnected)box.innerHTML=`<p class="mu sm">Não foi possível buscar a franquia: ${esc(e.message)}</p>`}
}
function catScroll(key,dir){const el=$(`[data-row="${key}"]`);el?.scrollBy({left:dir*el.clientWidth*.85,behavior:'smooth'})}
const catBody=key=>{
  const items=catCache[key]?.items||[];
  if(!items.length)return`<p class="mu sm">${esc(catError||'Carregando…')}</p>`;
  const shown=hideSeen?items.filter(t=>{const m=catFind(t);return!m||!isWatched(m.id)}):items;
  return shown.length?shown.map(catCard).join(''):'<p class="mu sm">Você já viu todos desta fileira.</p>';
};
const catArrows=k=>`<div class="cat-nav"><button type="button" class="ib" data-a="catPrev" data-id="${k}" aria-label="Anterior">‹</button><button type="button" class="ib" data-a="catNext" data-id="${k}" aria-label="Próximo">›</button></div>`;
const catalogHTML=()=>{
  const chip=(k,t)=>`<button type="button" class="btn${catPick===k?' on':''}" data-a="catPick" data-id="${k}" aria-pressed="${catPick===k}">${t}</button>`;
  const rows=CATALOG.filter(([k])=>!catPick||k===catPick);
  return`<div class="cat-bar"><div class="cat-chips">${chip('','Tudo')}${CATALOG.map(([k,t])=>chip(k,t)).join('')}</div><button type="button" class="btn${hideSeen?' on':''}" data-a="hideSeen" aria-pressed="${hideSeen}">${hideSeen?'✓ ':''}Esconder os que já vi</button></div>`
    +rows.map(([k,title])=>sec(title,`<div class="${catPick?'cat-grid':'cat-strip'}" data-row="${k}">${catBody(k)}</div>`,catPick?'':catArrows(k))).join('');
};
function catPaint(key){
  const el=$(`[data-row="${key}"]`);if(!el)return;
  const x=el.scrollLeft;el.innerHTML=catBody(key);el.scrollLeft=x;
}
async function catLoad(){
  for(const [key,,list] of CATALOG){
    if(catBusy.has(key)||Date.now()-(catCache[key]?.t||0)<7*864e5)continue;
    catBusy.add(key);
    try{
      const found=await parallelLimit(list.split(';'),3,async line=>{
        const info=queryInfo(line);
        try{
          const rows=((await api('/api/search?q='+encodeURIComponent(info.q))).results||[]).filter(r=>r.poster_path&&r.title);
          return rows.find(r=>searchMatch(r,info))||rows.find(r=>+(r.release_date||'').slice(0,4)===info.year)||null;
        }catch(e){catError=e.message;return null}
      });
      const items=found.filter(Boolean).map(slim);
      if(items.length){
        catError='';
        catCache[key]={t:items.length>=found.length-2?Date.now():0,items};
        try{localStorage.setItem(CAT_KEY,JSON.stringify(catCache))}catch{}
      }
    }finally{catBusy.delete(key)}
    catPaint(key);
  }
}
async function catMark(tid,kind){
  const t=tmdbItems.get(tid);
  if(!t||catSaving.has(tid))return;
  const repaint=()=>{CATALOG.forEach(([k])=>catPaint(k));paintFranchises();paintSearch();dlgRefresh?.()};
  catSaving.add(tid);repaint();
  try{
    let old=catFind(t), movie=null, cover=null;
    if(!old){
      movie=movieFromTMDB(await api('/api/movie/'+tid),tid);
      cover=await posterFromTMDB(t.poster_path);
      old=catFind(t); // pode ter chegado pela sincronização durante a busca
      if(old)cover=null;
    }
    const m={...(old||movie)};
    let msg;
    if(kind==='seen'){
      if(old&&sessionsOf(old.id).length){toast('Esse filme tem sessões no diário. Para desmarcar, exclua as sessões na ficha.',true);return}
      m.watchedUndated=!(old&&old.watchedUndated);
      if(m.watchedUndated)m.watchlist=false;
      msg=m.watchedUndated?'Marcado como assistido.':'Desmarcado.';
    }else{
      m.watchlist=!m.watchlist;
      msg=m.watchlist?'Adicionado em Quero assistir.':'Removido da fila.';
    }
    const scroll=$$('.cat-strip').map(x=>x.scrollLeft);
    catSaving.delete(tid);
    const saved=await commit(s=>{s('movies').put(m);if(cover)s('covers').put({id:m.id,...cover})},msg);
    $$('.cat-strip').forEach((x,i)=>x.scrollLeft=scroll[i]||0);
    if(saved&&kind==='seen'&&m.watchedUndated)sessionForm(m.id); // nota e data; cancelar mantém como assistido
  }catch(e){toast(e.message,true)}
  finally{catSaving.delete(tid);repaint()}
}

/* ---------- Navegação ---------- */
const ICON={backup:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',inicio:'M3 11l9-8 9 8v9H3z',colecao:'M4 4h6v16H4zM14 4h6v16h-6z',diario:'M5 4h14v17H5zM8 2v4M16 2v4M5 10h14',listas:'M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1',estatisticas:'M5 21V11M12 21V4M19 21v-7'};
ICON.conta='M20 21v-2a7 7 0 0 0-7-7h-2a7 7 0 0 0-7 7v2M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z';
const NAV=[['inicio','Início'],['colecao','Coleção'],['diario','Diário'],['listas','Listas'],['estatisticas','Estatísticas'],['backup','Backup'],['conta','Conta']];
const route=()=>location.hash.replace(/^#\/?/,'').split('/');
function render(){
  if(!db)return;
  const [p,id]=route();
  document.body.dataset.page=p||"inicio";
  const pages={busca:searchPage,inicio:home,colecao:collection,diario:diary,listas:lists,estatisticas:statsPage,backup:backupPage,conta:accountPage,filme:()=>film(id),lista:()=>listPage(id),retro:()=>retroPage(id)};
  const on={filme:'colecao',lista:'listas',retro:'estatisticas'}[p]||p||'inicio';
  $('#nav').innerHTML=NAV.map(([k,t])=>`<a href="#/${k}" class="${on===k?'on ':''}nav-${k}" ${on===k?'aria-current="page"':''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${ICON[k]}"/></svg>${t}</a>`).join('');
  app.innerHTML=(pages[p]||home)();
  if($('[data-row]'))catLoad();
  sagaPaint();
  if($('#franchises'))loadFranchises();
  const imp=$('#imp');if(imp)imp.onchange=()=>imp.files[0]&&importBackup(imp.files[0]);
}
addEventListener('hashchange',()=>{if(dlg.open)dlg.close();render();scrollTo(0,0);app.style.animation='none';app.offsetWidth;app.style.animation=''});

/* ---------- Diálogos e avisos ---------- */
function toast(msg,err){const d=document.createElement('div');d.textContent=msg;if(err)d.className='e';$('#toast').replaceChildren(d);setTimeout(()=>d.remove(),err?6000:3000)}
function choose(title,text,buttons){
  return new Promise(ok=>{
    ask.innerHTML=`<h3>${esc(title)}</h3><p class="mu" style="margin-top:8px">${esc(text)}</p><form method="dialog" class="acts"><button class="btn" value="">Cancelar</button>${buttons.map(([v,t,c])=>`<button class="btn ${c}" value="${v}">${t}</button>`).join('')}</form>`;
    ask.returnValue='';ask.onclose=()=>ok(ask.returnValue);ask.showModal();
  });
}
const confirmDel=(title,text)=>choose(title,text,[['yes','Excluir','d']]);
function openForm(html,onSubmit,small){
  dlg.className=small?'small':'';
  dlg.oncancel=null;dlg.onclose=null;dlg.onclick=null;dlg.onchange=null;
  dlg.innerHTML=`<form novalidate>${html}<p class="err" role="alert" hidden></p><div class="acts"><button type="button" class="btn" data-a="close">Cancelar</button><button type="submit" class="btn p">Salvar</button></div></form>`;
  const form=$('form',dlg), err=$('.err',dlg), btn=$('[type=submit]',dlg);
  form.onsubmit=async e=>{
    e.preventDefault();if(btn.disabled)return;btn.disabled=true;err.hidden=true;
    try{await onSubmit(form)}catch(x){err.textContent=x.message;err.hidden=false;err.scrollIntoView({block:'nearest'})}
    btn.disabled=false;
  };
  if(!dlg.open)dlg.showModal();
  dlg.scrollTop=0;return form;
}

/* ---------- Filme ---------- */
async function shrink(file){
  const url=URL.createObjectURL(file);
  try{
    const img=new Image();img.src=url;await img.decode();
    const k=Math.min(1,640/img.naturalWidth,960/img.naturalHeight), c=document.createElement('canvas');
    c.width=Math.round(img.naturalWidth*k);c.height=Math.round(img.naturalHeight*k);
    const x=c.getContext('2d');x.fillStyle='#000';x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0,c.width,c.height);
    const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',.82));
    if(!blob)throw 0;
    return{type:'image/jpeg',data:await blob.arrayBuffer()};
  }catch{throw new Error('Não consegui ler essa imagem. Use JPG, PNG ou WebP.')}
  finally{URL.revokeObjectURL(url)}
}
function movieForm(id,after,link,seed){
  const m=id?S.movies.get(id):{genres:[]};
  let cover=null, preview=null, tmdbId=link?.tmdbId||m.tmdbId||null, busy=false, uploading=false, seq=0;
  const all=[...new Set([...GENRES,...[...S.movies.values()].flatMap(x=>x.genres)])];
  const form=openForm(`<h3>${id?'Editar filme':'Novo filme'}</h3><div class="f">
  ${id?'':'<div class="w row"><button type="button" class="btn" data-a="batch">Importar vários filmes</button></div><div class="fd w" id="tm">Buscar no TMDB (título em português ou inglês)<input type="search" autocomplete="off" aria-label="Buscar no TMDB"><div class="tm-out" aria-live="polite"></div><p class="sm mu" style="margin-top:6px">Este produto usa a API do TMDB, mas não é endossado nem certificado pelo TMDB.</p></div>'}
  ${link?'<p class="w sm">Este filme já está na sua coleção. Salve para vinculá-lo ao TMDB; seus dados continuam como estão.</p>':''}
  <div class="fd w up"><span id="prev">${urls.has(id)?poster(m):'<span class="poster no">Sem capa</span>'}</span><label>Capa<input type="file" name="cover" accept="image/*"></label></div>
  <label class="w">Nome do filme *<input name="title" value="${esc(m.title)}" maxlength="200"></label>
  <label class="w">Título original<input name="original" value="${esc(m.originalTitle||link?.originalTitle)}" maxlength="200"></label>
  <label>Ano de lançamento<input name="year" type="number" inputmode="numeric" value="${esc(m.year||'')}"></label>
  <label>Duração em minutos<input name="duration" type="number" inputmode="numeric" value="${esc(m.duration||'')}"></label>
  <label class="w">Diretor<input name="director" value="${esc(m.director)}" list="dirs" maxlength="150"><datalist id="dirs">${[...new Set([...S.movies.values()].map(x=>x.director))].map(d=>`<option value="${esc(d)}">`).join('')}</datalist></label>
  <div class="fd w">Gênero<div class="chips">${all.map(g=>`<label><input type="checkbox" name="g" value="${esc(g)}"${m.genres.includes(g)?' checked':''}><span>${esc(g)}</span></label>`).join('')}</div><input name="other" placeholder="Outro gênero (opcional)" aria-label="Outro gênero" maxlength="40"></div>
  <label class="w">Sinopse<textarea name="synopsis" rows="4">${esc(m.synopsis)}</textarea></label>
  <label class="w">Elenco (opcional)<input name="cast" value="${esc(m.cast)}" placeholder="Separe os nomes por vírgula"></label>
  ${id?'':'<label class="ck w"><input type="checkbox" name="watchlist">Adicionar a “Quero assistir”</label><label class="ck w"><input type="checkbox" name="undated">Marcar como assistido sem data</label>'}</div>`,
  async f=>{
    const v=n=>f.elements[n].value.trim();
    const genres=[...new Set([...$$('[name=g]:checked',f).map(x=>x.value),...(v('other')?[v('other')]:[])])];
    const year=+v('year'), duration=+v('duration'), maxY=new Date().getFullYear()+5;
    if(busy||uploading)throw new Error('Aguarde a importação da imagem ou dos dados terminar.');
    if(!v('title'))throw new Error('Informe o nome do filme.');
    if(v('year')&&(!Number.isInteger(year)||year<1870||year>maxY))throw new Error(`Informe um ano entre 1870 e ${maxY}.`);
    if(v('duration')&&(!Number.isInteger(duration)||duration<1||duration>2000))throw new Error('Informe a duração em minutos.');
    const dup=findDup({tmdbId,year,title:v('title'),originalTitle:v('original')},id);
    if(dup)throw new Error('Esse filme já está cadastrado. Para registrar outra vez que o viu, use “Registrar sessão”.');
    const rec={...(id?m:{id:uid(),createdAt:Date.now(),favorite:false,watchlist:f.elements.watchlist.checked&&!f.elements.undated.checked,watchedUndated:f.elements.undated.checked}),title:v('title'),year,duration,director:v('director'),genres,synopsis:v('synopsis'),cast:v('cast'),originalTitle:v('original'),...(tmdbId?{tmdbId}:{})};
    if(await commit(s=>{s('movies').put(rec);if(cover)s('covers').put({id:rec.id,...cover})},id?'Filme atualizado.':'Filme cadastrado.')){
      dlg.close();if(preview)URL.revokeObjectURL(preview);
      if(after)after(rec.id);else if(!id)location.hash='#/filme/'+rec.id;
    }
  });
  const setCover=async file=>{
    const c=file?await shrink(file):null;
    cover=c;if(preview)URL.revokeObjectURL(preview);
    preview=c?URL.createObjectURL(new Blob([c.data],{type:c.type})):null;
    $('#prev',form).innerHTML=c?`<span class="poster"><img src="${preview}" alt="Prévia da capa"></span>`:'<span class="poster no">Sem capa</span>';
  };
  const goTo=mid=>{dlg.close();if(after)after(mid);else location.hash='#/filme/'+mid};
  if(!id)tmdbSearch($('#tm',form),async(tid,note)=>{
    const have=movies().find(x=>Number(x.tmdbId)===tid);if(have)return goTo(have.id);
    const n=++seq;busy=true;note('Importando dados…');
    try{
      const d=await api('/api/movie/'+tid);
      if(n!==seq||!form.isConnected)return;
      const year=+(d.release_date||'').slice(0,4)||'';
      const dup=findDup({tmdbId:tid,year,title:d.title,originalTitle:d.original_title});
      if(dup)return movieForm(dup.id,after||goTo,{tmdbId:tid,originalTitle:d.original_title});
      let file=null;
      if(tmdbImg(d.poster_path,'w780')){const r=await fetch(tmdbImg(d.poster_path,'w780')).catch(()=>null);if(r?.ok)file=await r.blob()}
      if(n!==seq||!form.isConnected)return;
      await setCover(file).catch(()=>setCover(null));
      tmdbId=tid;form.elements.cover.value='';
      const set=(k,v)=>form.elements[k].value=v||'';
      set('title',d.title);set('original',d.original_title);set('year',year);set('duration',d.runtime);set('synopsis',d.overview);
      set('director',(d.credits?.crew||[]).filter(p=>p.job==='Director').map(p=>p.name).join(', '));
      set('cast',(d.credits?.cast||[]).slice(0,10).map(p=>p.name).join(', '));
      const gs=(d.genres||[]).map(g=>GMAP[g.name]||g.name), boxes=$$('[name=g]',form);
      boxes.forEach(b=>b.checked=gs.includes(b.value));
      const extra=gs.filter(g=>!boxes.some(b=>b.value===g));
      const chips=$('.chips',form);
      extra.forEach(g=>chips.insertAdjacentHTML('beforeend',`<label><input type="checkbox" name="g" value="${esc(g)}" checked><span>${esc(g)}</span></label>`));
      $('.tm-out',form).innerHTML='';
      note(`Dados importados. Revise${file?'':' (sem pôster; você pode enviar um)'}${d.overview?'':' (sem sinopse em português)'} e salve.`);
    }catch(e){if(n===seq)note(e.message)}
    finally{if(n===seq)busy=false}
  });
  if(seed){const input=$("#tm input",form);input.value=seed;input.dispatchEvent(new Event("input"))}
  if(!id){const want=form.elements.watchlist,seen=form.elements.undated;want.onchange=()=>{if(want.checked)seen.checked=false};seen.onchange=()=>{if(seen.checked)want.checked=false}}
  form.elements.cover.onchange=async e=>{
    const file=e.target.files[0];if(!file)return;
    const err=$('.err',form);uploading=true;
    try{await setCover(file);err.hidden=true}
    catch(x){e.target.value='';err.textContent=x.message;err.hidden=false}
    finally{uploading=false}
  };
}

/* ---------- TMDB ---------- */
const tmdbCache=new Map();
async function api(url,signal){
  if(tmdbCache.has(url))return tmdbCache.get(url);
  const d=await tmdbFetch(url,signal);
  if(!d||d.error||d.success===false)throw new Error(d?.error||d?.status_message||'Falha ao consultar o TMDB.');
  if(tmdbCache.size>=300)tmdbCache.delete(tmdbCache.keys().next().value);tmdbCache.set(url,d);return d;
}
const tmdbImg=(p,size)=>typeof p==='string'&&/^\/[a-zA-Z0-9_.-]+$/.test(p)?`https://image.tmdb.org/t/p/${size}${p}`:'';
const titlesOf=m=>[m.title,m.originalTitle].filter(Boolean).map(norm);
/* Mesmo ID do TMDB, ou mesmo título (pt ou original) no mesmo ano. */
const findDup=(c,self)=>movies().find(x=>x.id!==self&&((c.tmdbId&&Number(x.tmdbId)===Number(c.tmdbId))||(!(c.tmdbId&&x.tmdbId)&&x.year===c.year&&titlesOf(x).some(t=>titlesOf(c).includes(t)))));
const GMAP={'Thriller':'Suspense'};

function tmdbSearch(box,pick){
  const input=$('input',box), out=$('.tm-out',box);
  let timer, ctl, found=[];
  const note=t=>out.innerHTML=`<p class="sm mu" style="margin-top:8px">${esc(t)}</p>`;
  const run=async()=>{
    const q=input.value.trim();
    ctl?.abort();
    if(q.length<2){out.innerHTML='';return}
    ctl=new AbortController();const c=ctl;
    note('Buscando…');
    try{
      const d=await api('/api/search?q='+encodeURIComponent(q),c.signal);
      if(c!==ctl)return;
      found=(d.results||[]).slice(0,12);
      if(!found.length)return note('Nenhum filme encontrado. Tente o título original ou preencha os campos abaixo.');
      out.innerHTML=`<div class="list checks">${found.map(r=>{
        const have=movies().some(m=>Number(m.tmdbId)===Number(r.id));
        return`<div class="li"><span class="th"><span class="poster">${r.poster_path?`<img src="${esc(tmdbImg(r.poster_path,'w185'))}" alt="" onerror="this.remove()">`:''}</span></span>
        <div class="in"><h3>${esc(r.title)} <span class="mu sm">${esc((r.release_date||'').slice(0,4))}</span></h3>
        <div class="sm mu">${esc(r.original_title)} · TMDB ${r.id}${have?' · na sua coleção':''}</div>
        <div class="sm mu" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(r.overview||'Sem sinopse em português.')}</div></div>
        <button type="button" class="btn" data-tm="${r.id}">${have?'Abrir':'Escolher'}</button></div>`}).join('')}</div>`;
    }catch(e){if(e.name!=='AbortError'&&c===ctl)note(e.message)}
  };
  input.oninput=()=>{clearTimeout(timer);timer=setTimeout(run,400)};
  input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();clearTimeout(timer);run()}};
  out.onclick=e=>{const id=e.target.dataset.tm;if(id){clearTimeout(timer);pick(+id,note)}};
}

/* ---------- Importação e organização em lote ---------- */
/* Os atalhos são consultas ao TMDB, não registros fixos. O usuário revisa os resultados. */
const PRESETS={
  transformers:{name:'Transformers',queries:['The Transformers: The Movie | 1986','Transformers | 2007','Transformers: Revenge of the Fallen','Transformers: Dark of the Moon','Transformers: Age of Extinction','Transformers: The Last Knight','Bumblebee | 2018','Transformers: Rise of the Beasts','Transformers One']},
  xmen:{name:'X-Men',queries:['X-Men | 2000','X2 | 2003','X-Men: The Last Stand','X-Men Origins: Wolverine','X-Men: First Class','The Wolverine | 2013','X-Men: Days of Future Past','Deadpool | 2016','X-Men: Apocalypse','Logan | 2017','Deadpool 2','Dark Phoenix','The New Mutants','Deadpool & Wolverine']},
  fast:{name:'Velozes e Furiosos',queries:['The Fast and the Furious | 2001','2 Fast 2 Furious','The Fast and the Furious: Tokyo Drift','Fast & Furious | 2009','Fast Five','Fast & Furious 6','Furious 7','The Fate of the Furious','Fast & Furious Presents: Hobbs & Shaw','F9 | 2021','Fast X']}
};
const titleKey=v=>norm(v).replace(/[^a-z0-9]+/g,' ').trim();
function queryInfo(q){
  const m=q.match(/^(.*?)\s*(?:\|\s*(\d{4})|\((\d{4})\))\s*$/);
  return m?{q:m[1].trim(),year:+(m[2]||m[3])}:{q:q.trim(),year:0};
}
function searchMatch(row,info){
  const key=titleKey(info.q), y=Number((row.release_date||'').slice(0,4));
  const names=[row.title,row.original_title].map(titleKey);
  return (!info.year||y===info.year)&&(names.includes(key)||(info.year&&names.some(n=>n.startsWith(key+' '))));
}
async function parallelLimit(items,limit,fn){
  let cursor=0;const result=new Array(items.length);
  await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{
    while(cursor<items.length){const i=cursor++;result[i]=await fn(items[i],i)}
  }));
  return result;
}
function movieFromTMDB(d,tid){
  const title=String(d.title||d.original_title||'').trim();
  if(!title)throw new Error('O TMDB não retornou o título.');
  const year=Number((d.release_date||'').slice(0,4))||0;
  return {id:uid(),createdAt:Date.now(),title,originalTitle:d.original_title||'',year,duration:Number(d.runtime)||0,
    director:(d.credits?.crew||[]).filter(p=>p.job==='Director').map(p=>p.name).filter(Boolean).join(', '),
    cast:(d.credits?.cast||[]).slice(0,10).map(p=>p.name).filter(Boolean).join(', '),
    genres:[...new Set((d.genres||[]).map(g=>GMAP[g.name]||g.name).filter(Boolean))],synopsis:d.overview||'',tmdbId:tid,
    favorite:false,watchlist:false,watchedUndated:false};
}
async function posterFromTMDB(path,signal){
  if(!tmdbImg(path,'w780'))return null;
  try{const r=await fetch(tmdbImg(path,'w780'),{signal});if(r.ok)return await shrink(await r.blob())}
  catch(e){if(e.name==='AbortError')throw e}
  return null;
}
function batchForm(){
  if(dlg.open&&dlg.classList.contains('batch-dlg'))return;
  dlg.className='batch-dlg';
  const candidates=new Map(), selected=new Set();
  let controller=null, busy=false, saving=false, showSelected=false, active=true;
  dlg.innerHTML=`<div class="batch-top"><div><h3>Importar vários filmes</h3><p>Busque títulos no TMDB, selecione os filmes certos e salve de uma vez.</p></div><button type="button" class="ib" data-b="cancel" aria-label="Fechar">✕</button></div>
  <div class="batch-controls">
    <span class="batch-label">Buscar franquia completa no TMDB</span>
    <div class="batch-searchbar"><input id="franchise-query" type="search" placeholder="Nome da franquia" aria-label="Nome da franquia"><button class="btn" type="button" data-b="franchise">Buscar franquia</button></div>
    <div id="franchise-results" class="row" aria-live="polite"></div>
    <span class="batch-label">Atalhos de franquias</span>
    <div class="preset-row">${Object.entries(PRESETS).map(([k,p])=>`<button type="button" class="btn" data-preset="${k}">${esc(p.name)}</button>`).join('')}</div>
    <label class="batch-label" for="batch-query">Títulos — um por linha (use título | ano para distinguir)</label>
    <textarea id="batch-query" rows="4" placeholder="Transformers | 2007&#10;X-Men | 2000&#10;Fast Five" autocomplete="off" spellcheck="false"></textarea>
    <div class="batch-searchbar"><button class="btn p" type="button" data-b="search">Buscar no TMDB</button><button class="btn" type="button" data-b="local">Ver minha coleção</button><button class="btn ghost" type="button" data-b="reset">Limpar seleção</button></div>
    <p class="sm mu" style="margin-top:7px">As franquias são sugestões de busca; confira os resultados e adicione outros títulos se necessário.</p>
  </div>
  <div class="batch-progress" id="batch-progress" role="status" aria-live="polite"></div>
  <div class="batch-result"><div class="batch-tools"><strong id="batch-count" class="sm">0 selecionados</strong><div class="row"><button class="btn" type="button" data-b="all">Selecionar exibidos</button><button class="btn" type="button" data-b="none">Desmarcar todos</button><button class="btn" type="button" data-b="filter" aria-pressed="false">Só selecionados</button></div></div><div style="padding:8px 10px;border-bottom:1px solid var(--ln)"><input id="batch-find" type="search" placeholder="Filtrar os resultados" aria-label="Filtrar resultados"></div><div class="batch-items" id="batch-items"></div></div>
  <span class="batch-label">Como adicionar os filmes?</span>
  <div class="batch-mode">
    ${[['seen','Assistidos sem data','Não cria sessões nem datas fictícias.'],['collection','Só coleção','Sem alterar o status de assistido.'],['watchlist','Quero assistir','Adiciona à fila os que ainda não viu.'],['dated','Registrar com data','Cria uma sessão na data informada.']].map(([v,t,desc])=>`<label class="mode-option"><input type="radio" name="batch-mode" value="${v}"${v==='collection'?' checked':''}><span><strong>${t}</strong><small>${desc}</small></span></label>`).join('')}
  </div>
  <div class="batch-extra">
    <label class="batch-label full" id="batch-date-wrap" hidden>Data em que assistiu todos os selecionados<input type="date" id="batch-date" max="${today()}" min="1900-01-01"><small class="mu">Use apenas se realmente os assistiu no mesmo dia. Filmes já vistos ganham uma nova sessão, exceto se já tiverem uma nessa data.</small></label>
    <label class="batch-label full">Adicionar a uma lista (opcional)<input id="batch-list" maxlength="80" placeholder="Ex.: Transformers" list="batch-lists"><datalist id="batch-lists">${S.lists.map(l=>`<option value="${esc(l.name)}">`).join('')}</datalist><small class="mu">Se a lista já existir, os filmes serão acrescentados a ela.</small></label>
  </div>
  <p class="sm mu" style="margin-top:7px">Este produto usa a API do TMDB, mas não é endossado nem certificado pelo TMDB.</p>
  <div class="acts"><button class="btn" type="button" data-b="cancel">Fechar</button><button class="btn p" type="button" data-b="save" disabled>Adicionar 0 filmes</button></div>`;
  if(!dlg.open)dlg.showModal();dlg.scrollTop=0;
  const box=$('#batch-items',dlg), query=$('#batch-query',dlg), name=$('#batch-list',dlg), status=$('#batch-progress',dlg), save=$('[data-b=save]',dlg);
  function note(msg,done,total){
    if(!active)return;
    status.innerHTML=`<span>${esc(msg)}</span>${total?`<progress value="${done}" max="${total}" aria-label="Progresso"></progress>`:''}`;
  }
  function shown(){const q=norm($('#batch-find',dlg).value.trim());return [...candidates.values()].filter(r=>(!showSelected||selected.has(r.key))&&(!q||norm(r.title+' '+(r.original_title||'')+' '+(r.release_date||'')+' '+(S.movies.get(r.local)?.year||'')).includes(q)))}
  function refreshCount(){
    $('#batch-count',dlg).textContent=plural(selected.size,'selecionado','selecionados')+' · '+plural(candidates.size,'resultado','resultados');
    save.textContent='Adicionar '+plural(selected.size,'filme','filmes');save.disabled=busy||!selected.size;
  }
  function repaint(){
    const sc=box.scrollTop;
    box.innerHTML=shown().length?shown().map(r=>{
      const existing=r.local?S.movies.get(r.local):findDup({tmdbId:r.id,title:r.title,originalTitle:r.original_title,year:+(r.release_date||'').slice(0,4)||0});
      const thumb=existing&&urls.has(existing.id)?poster(existing):r.poster_path&&tmdbImg(r.poster_path,'w185')?`<span class="poster"><img src="${esc(tmdbImg(r.poster_path,'w185'))}" alt="" loading="lazy" onerror="this.remove()"></span>`:'<span class="poster no">—</span>';
      const year=r.local?existing?.year:(r.release_date||'').slice(0,4);
      return`<label class="batch-item"><input type="checkbox" data-key="${esc(r.key)}"${selected.has(r.key)?' checked':''}${busy?' disabled':''}><span class="batch-thumb">${thumb}</span><span class="in"><strong>${esc(r.title)} ${year?`<span class="mu sm">(${esc(year)})</span>`:''}</strong><span class="mu sm">${esc(r.original_title&&r.original_title!==r.title?r.original_title:'')}${r.original_title&&r.original_title!==r.title&&existing?' · ':''}${existing?'Na coleção'+(isWatched(existing.id)?' • Assistido':''):''}</span>${r.suggested?'<span class="tag">Correspondência de título</span>':''}</span></label>`;
    }).join(''):`<div class="batch-empty">${candidates.size?'Nenhum filme selecionado.':'Pesquise um título, escolha uma franquia ou selecione filmes já cadastrados.'}</div>`;
    box.scrollTop=sc;refreshCount();
  }
  function setBusy(val){
    busy=val;
    if(!active)return;
    $$('[data-b], [data-preset], #batch-query, #batch-list, #batch-date, #batch-find, [name=batch-mode]',dlg).forEach(el=>{if(el.dataset.b==='cancel')el.disabled=saving;else el.disabled=val});
    $$('[data-key]',box).forEach(el=>el.disabled=val);refreshCount();
  }
  function put(r,select=false){
    const key=r.key;
    if(!candidates.has(key))candidates.set(key,r);
    else if(r.suggested)candidates.get(key).suggested=true;
    if(select)selected.add(key);
  }
  async function search(){
    const inputs=[...new Set(query.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean))];
    if(!inputs.length)return note('Informe pelo menos um título.');
    if(inputs.length>35)return note('Pesquise até 35 títulos por vez. Você pode repetir a busca sem perder a seleção.');
    controller=new AbortController();const signal=controller.signal;
    let done=0;const unmatched=[], failed=[];
    const autoSelected=new Set(), priorKeys=new Set(candidates.keys());
    note('Pesquisando no TMDB…',0,inputs.length);setBusy(true);
    try{
      const results=await parallelLimit(inputs,3,async(raw)=>{
        if(signal.aborted)return null;
        const info=queryInfo(raw);
        try{
          const d=await api('/api/search?q='+encodeURIComponent(info.q),signal);
          const rows=(d.results||[]).filter(r=>Number.isInteger(Number(r.id))&&r.title);
          const exact=rows.filter(r=>searchMatch(r,info));
          if(!exact.length)unmatched.push(raw);
          const items=[...exact,...rows.filter(r=>!exact.includes(r))].slice(0,inputs.length===1?20:4);
          return {items,match:exact.length===1?exact[0].id:null};
        }catch(e){if(e.name!=='AbortError')failed.push({raw,msg:e.message});return null}
        finally{done++;note(`Pesquisando ${done} de ${inputs.length}…`,done,inputs.length)}
      });
      if(signal.aborted||!active)return;
      results.filter(Boolean).forEach(({items,match})=>items.forEach(r=>{
        const id=Number(r.id),key='tmdb:'+id;
        const suggested=Number(match)===id&&match!==null;
        const local=findDup({tmdbId:id,title:r.title,originalTitle:r.original_title,year:+(r.release_date||'').slice(0,4)||0});
        // Evite duas linhas para o mesmo filme local.
        const localKey=local?'local:'+local.id:'';
        const transfer=localKey&&selected.has(localKey);
        if(localKey){selected.delete(localKey);candidates.delete(localKey)}
        const newCandidate=!priorKeys.has(key);
        put({...r,id,key,suggested},!!transfer||(suggested&&newCandidate));
        if(suggested&&newCandidate)autoSelected.add(key);
      }));
      // Correspondências mais úteis primeiro; outros resultados continuam selecionáveis.
      const ordered=[...candidates.entries()].sort((a,b)=>Number(selected.has(b[0]))-Number(selected.has(a[0])));
      candidates.clear();ordered.forEach(([k,v])=>candidates.set(k,v));
      $('#batch-find',dlg).value='';showSelected=false;$('[data-b=filter]',dlg).setAttribute('aria-pressed','false');$('[data-b=filter]',dlg).classList.remove('on');
      let msg=`${plural(candidates.size,'resultado disponível','resultados disponíveis')}. ${autoSelected.size} correspondência(s) de título pré-selecionada(s); revise antes de salvar.`;
      if(unmatched.length)msg+=' Confira também: '+unmatched.join(', ')+'.';
      if(failed.length)msg+=' Falha em '+failed.length+' busca(s): '+failed[0].msg;
      note(msg);
    }finally{if(active){setBusy(false);repaint()}}
  }
  async function searchFranchises(){
    const q=$('#franchise-query',dlg).value.trim(), out=$('#franchise-results',dlg);
    if(!q)return note('Informe o nome da franquia.');
    setBusy(true);note('Buscando franquias…');out.innerHTML='';
    try{
      const d=await api('/api/collection-search?q='+encodeURIComponent(q));
      if(!active)return;
      out.innerHTML=(d.results||[]).slice(0,20).map(x=>`<button type="button" class="btn" data-b="collection" data-id="${Number(x.id)}">${esc(x.name)}</button>`).join('');
      note(d.results?.length?'Escolha a franquia nos resultados.':'Nenhuma franquia encontrada.');
    }catch(e){note(e.message)}finally{if(active)setBusy(false)}
  }
  async function loadFranchise(id){
    if(!/^\d+$/.test(id||''))return;
    setBusy(true);note('Carregando a franquia…');
    try{
      const d=await api('/api/collection/'+id);
      if(!active)return;
      const parts=(d.parts||[]).filter(x=>Number(x.id)>0&&x.title).sort((a,b)=>(a.release_date||'').localeCompare(b.release_date||''));
      for(const r of parts)put({...r,id:Number(r.id),key:'tmdb:'+Number(r.id),suggested:true},true);
      name.value=d.name||'';$('#batch-find',dlg).value='';showSelected=false;
      note(`${parts.length} filme(s) da franquia selecionados. Revise antes de adicionar.`);repaint();
    }catch(e){note(e.message)}finally{if(active){setBusy(false);repaint()}}
  }
  function addLocal(){
    movies().forEach(m=>{
      const existing=[...candidates.values()].some(r=>r.local===m.id||(!r.local&&findDup({tmdbId:r.id,title:r.title,originalTitle:r.original_title,year:+(r.release_date||'').slice(0,4)||0})?.id===m.id));
      if(!existing)put({key:'local:'+m.id,local:m.id,title:m.title,original_title:m.originalTitle});
    });
    showSelected=false;$('[data-b=filter]',dlg).setAttribute('aria-pressed','false');$('[data-b=filter]',dlg).classList.remove('on');note(S.movies.size?'Filmes da coleção disponíveis. Marque os que deseja organizar.':'Sua coleção ainda está vazia.');repaint();
  }
  async function addMany(){
    if(busy||!selected.size)return;
    const mode=$('[name=batch-mode]:checked',dlg).value, date=$('#batch-date',dlg).value, listName=name.value.trim();
    if(mode==='dated'&&(!/^\d{4}-\d\d-\d\d$/.test(date)||date<'1900-01-01'||date>today()))return note('Informe uma data válida, que não esteja no futuro.');
    const picks=[...candidates.values()].filter(r=>selected.has(r.key));
    if(picks.length>500)return note('Adicione até 500 filmes por operação.');
    controller=new AbortController();const signal=controller.signal;setBusy(true);let done=0;
    note('Preparando filmes…',0,picks.length);
    const failed=[];
    try{
      const prepared=await parallelLimit(picks,3,async(r)=>{
        if(signal.aborted)return null;
        try{
          const existing=r.local?S.movies.get(r.local):findDup({tmdbId:r.id,title:r.title,originalTitle:r.original_title,year:+(r.release_date||'').slice(0,4)||0});
          if(existing)return {r,existing,rec:existing,cover:null};
          if(r.local)throw new Error('Filme local não encontrado.');
          const details=await api('/api/movie/'+r.id,signal), rec=movieFromTMDB(details,r.id);
          const dup=findDup(rec);
          if(dup)return{r,existing:dup,rec:dup,cover:null};
          const cover=await posterFromTMDB(details.poster_path,signal);
          return{r,rec,cover};
        }catch(e){if(e.name!=='AbortError')failed.push({r,msg:e.message});return null}
        finally{done++;note(`Preparando ${done} de ${picks.length}…`,done,picks.length)}
      });
      if(signal.aborted||!active)return;
      const ready=prepared.filter(Boolean);
      if(!ready.length){note('Nenhum filme foi adicionado. '+(failed[0]?.msg||'Tente novamente.'));return}
      const entries=new Map(), coverWrites=[], sessionWrites=[], listIds=new Set();
      let newCount=0,existingCount=0,datedCount=0,seenCount=0,missingCovers=0;
      for(const item of ready){
        let {r,rec,cover,existing}=item;
        // Também deduplica os filmes que chegaram no mesmo lote.
        const internal=[...entries.values()].find(x=>Number(x.tmdbId)&&Number(x.tmdbId)===Number(rec.tmdbId)||(!x.tmdbId||!rec.tmdbId)&&x.year===rec.year&&titlesOf(x).some(t=>titlesOf(rec).includes(t)));
        if(internal){listIds.add(internal.id);continue}
        const m={...rec}; const hadDate=S.sessions.some(s=>s.movieId===m.id);
        if(existing){existingCount++;if(!m.tmdbId&&r.id)m.tmdbId=r.id}
        else{newCount++;if(cover)coverWrites.push({id:m.id,...cover});else missingCovers++}
        if(mode==='seen'){
          if(!hadDate&&!m.watchedUndated){m.watchedUndated=true;seenCount++}
          m.watchlist=false;
        }else if(mode==='watchlist'){
          if(!hadDate&&!m.watchedUndated)m.watchlist=true;
        }else if(mode==='dated'){
          if(!S.sessions.some(s=>s.movieId===m.id&&s.date===date)){
            sessionWrites.push({id:uid(),createdAt:Date.now(),movieId:m.id,date,rating:null,review:'',rewatch:S.sessions.some(s=>s.movieId===m.id&&s.date<=date)});
            datedCount++;
          }
          m.watchedUndated=false;m.watchlist=false;
        }
        entries.set(m.id,m);listIds.add(m.id);
      }
      const list=listName?(S.lists.find(l=>norm(l.name.trim())===norm(listName))||{id:uid(),name:listName,description:'',createdAt:Date.now(),movieIds:[]}):null;
      saving=true;setBusy(true);note('Salvando a coleção…');
      const ok=await commit(s=>{
        entries.forEach(m=>s('movies').put(m));coverWrites.forEach(c=>s('covers').put(c));sessionWrites.forEach(x=>s('sessions').put(x));
        if(list)s('lists').put({...list,movieIds:[...new Set([...list.movieIds,...listIds])]});
      });
      saving=false;if(!ok){note('Não foi possível salvar. Verifique o armazenamento e tente novamente.');return}
      ready.forEach(({r})=>selected.delete(r.key));
      let msg=`${newCount} novo(s), ${existingCount} já cadastrado(s)${mode==='seen'?'; '+seenCount+' marcado(s) como assistido(s) sem data':mode==='dated'?'; '+datedCount+' sessão(ões) criada(s)':''}.`;
      if(missingCovers)msg+=' '+missingCovers+' sem capa (podem ser editados depois).';
      if(failed.length){msg+=' '+failed.length+' falha(s). Os itens com falha continuam selecionados: '+failed[0].msg;note(msg);toast('Importação parcialmente concluída.')}
      else{dlg.close();toast(msg);Object.assign(UI,{tab:mode==='seen'||mode==='dated'?'seen':mode==='watchlist'?'want':'all',q:'',genre:'',year:'',min:'',sort:'added'});if(list) location.hash='#/lista/'+list.id;else if(location.hash==='#/colecao')render();else location.hash='#/colecao'}
    }finally{saving=false;if(active){setBusy(false);repaint()}}
  }
  dlg.oncancel=e=>{if(saving)e.preventDefault();else{active=false;controller?.abort()}};
  dlg.onclose=()=>{active=false;controller?.abort();dlg.onclose=null;dlg.oncancel=null;dlg.onclick=null;dlg.onchange=null};
  dlg.onclick=e=>{
    if(!active)return;
    const b=e.target.closest('[data-b],[data-preset]');if(!b)return;
    if(b.dataset.b==='cancel'){if(!saving){active=false;controller?.abort();dlg.close()}return}
    if(busy)return;
    if(b.dataset.preset){const p=PRESETS[b.dataset.preset];query.value=p.queries.join('\n');name.value=p.name;search();return}
    switch(b.dataset.b){
      case 'franchise':searchFranchises();break;
      case 'collection':loadFranchise(b.dataset.id);break;
      case 'search':search();break;
      case 'local':addLocal();break;
      case 'reset':candidates.clear();selected.clear();$('#batch-find',dlg).value='';showSelected=false;$('[data-b=filter]',dlg).setAttribute('aria-pressed','false');$('[data-b=filter]',dlg).classList.remove('on');note('Seleção limpa.');repaint();break;
      case 'all':shown().forEach(r=>selected.add(r.key));repaint();break;
      case 'none':selected.clear();repaint();break;
      case 'filter':showSelected=!showSelected;b.setAttribute('aria-pressed',String(showSelected));b.classList.toggle('on',showSelected);repaint();break;
      case 'save':addMany();break;
    }
  };
  $('#batch-find',dlg).oninput=()=>{if(!busy)repaint()};
  dlg.onchange=e=>{
    if(!active||busy)return;
    const k=e.target.dataset.key;if(k){if(e.target.checked)selected.add(k);else selected.delete(k);if(showSelected&&!e.target.checked)repaint();else refreshCount()}
    if(e.target.name==='batch-mode')$('#batch-date-wrap',dlg).hidden=e.target.value!=='dated';
  };
  repaint();
}


/* ---------- Sessão ---------- */
function sessionForm(movieId,sid,initialDate=today()){
  if(!S.movies.size){toast('Cadastre o filme primeiro.');return movieForm(null,id=>sessionForm(id,null,initialDate))}
  const s=sid?S.sessions.find(x=>x.id===sid):{movieId:movieId||'',date:initialDate,rating:0,review:''};
  let rating=s.rating||0, rewTouched=!!sid;
  const form=openForm(`<h3>${sid?'Editar sessão':'Registrar sessão'}</h3><div class="f">
  <label class="w">Buscar na coleção<input type="search" name="movieSearch" placeholder="Digite título ou ano" autocomplete="off"></label>
  <label class="w">Filme *<select name="movie"><option value="">Escolha um filme</option>${movies().map(m=>`<option value="${esc(m.id)}"${m.id===s.movieId?' selected':''}>${esc(m.title)} (${m.year})</option>`).join('')}</select></label>
  ${sid?'':'<div class="w sm"><button type="button" id="nm" style="color:var(--ac)">+ Cadastrar um filme que não está na lista</button></div>'}
  <div><label>Data em que assisti *<input type="date" name="date" value="${esc(s.date)}" max="${today()}" min="1900-01-01"></label><div class="row"><button type="button" class="btn ghost" data-offset="0">Hoje</button><button type="button" class="btn ghost" data-offset="1">Ontem</button></div></div>
  <div class="fd">Nota (opcional)<div class="rate"><div class="rs">★★★★★<span class="fill">★★★★★</span><span class="hit">${Array.from({length:10},(_,i)=>`<button type="button" data-v="${(i+1)/2}" aria-label="${fnum((i+1)/2)} estrelas"></button>`).join('')}</span></div></div><div class="row" style="margin-top:7px"><select name="ratingSelect" aria-label="Nota exata" style="width:auto;flex:1"><option value="0">Sem nota</option>${Array.from({length:10},(_,i)=>(i+1)/2).map(v=>`<option value="${v}">${fnum(v)} ★</option>`).join('')}</select><button type="button" class="btn ghost" id="rc">Limpar</button></div></div>
  <label class="w">Comentário (opcional)<textarea name="review" rows="4">${esc(s.review)}</textarea></label>
  <label class="ck"><input type="checkbox" name="rewatch"${s.rewatch?' checked':''}>Foi uma reassistida</label>
  <label class="ck"><input type="checkbox" name="favorite">♥ Favorito</label></div>`,
  async f=>{
    const mid=f.elements.movie.value, date=f.elements.date.value;
    if(!S.movies.has(mid))throw new Error('Escolha o filme.');
    if(!/^\d{4}-\d\d-\d\d$/.test(date)||date<'1900-01-01')throw new Error('Informe uma data válida.');
    if(date>today())throw new Error('A data não pode estar no futuro.');
    const rec={id:sid||uid(),createdAt:s.createdAt||Date.now(),movieId:mid,date,rating:rating||null,review:f.elements.review.value.trim(),rewatch:f.elements.rewatch.checked};
    const m={...S.movies.get(mid),favorite:f.elements.favorite.checked};
    m.watchlist=false; m.watchedUndated=false;
    if(await commit(st=>{st('sessions').put(rec);st('movies').put(m)},sid?'Sessão atualizada.':'Sessão registrada no diário.'))dlg.close();
  });
  $$("[data-offset]",form).forEach(b=>b.onclick=()=>{const d=new Date(today()+"T12:00:00Z");d.setUTCDate(d.getUTCDate()-Number(b.dataset.offset));form.elements.date.value=d.toISOString().slice(0,10);form.elements.date.dispatchEvent(new Event("change"))});
  const paint=v=>{const b=$$('.hit button',form)[v*2-1];$('.fill',form).style.width=v?(b.offsetLeft+b.offsetWidth)+'px':'0';form.elements.ratingSelect.value=String(v);$$('.hit button',form).forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.v)===v)))};
  const hit=$('.hit',form);
  hit.onclick=e=>{const v=e.target.dataset.v;if(v){rating=+v;paint(rating)}};
  hit.onmouseover=e=>e.target.dataset.v&&paint(+e.target.dataset.v);
  hit.onmouseleave=()=>paint(rating);
  $('#rc').onclick=()=>{rating=0;paint(0)};form.elements.ratingSelect.onchange=()=>{rating=Number(form.elements.ratingSelect.value);paint(rating)};
  const sync=(e)=>{
    const id=form.elements.movie.value;
    if(e?.target!==form.elements.date)form.elements.favorite.checked=!!S.movies.get(id)?.favorite;
    if(!rewTouched)form.elements.rewatch.checked=S.sessions.some(x=>x.movieId===id&&x.date<=form.elements.date.value);
  };
  form.elements.movie.onchange=sync;form.elements.date.onchange=sync;
  form.elements.movieSearch.oninput=()=>{const sel=form.elements.movie,old=sel.value,q=norm(form.elements.movieSearch.value.trim());sel.innerHTML='<option value="">Escolha um filme</option>'+movies().filter(m=>!q||norm(m.title+' '+(m.originalTitle||'')+' '+m.year).includes(q)||m.id===old).map(m=>`<option value="${esc(m.id)}"${m.id===old?' selected':''}>${esc(m.title)} (${m.year||'s/ ano'})</option>`).join('')};
  form.elements.rewatch.onchange=()=>rewTouched=true;
  if($('#nm'))$('#nm').onclick=()=>movieForm(null,id=>sessionForm(id));
  sync();paint(rating);
}

/* ---------- Listas ---------- */
function listForm(id,name=''){
  const l=S.lists.find(x=>x.id===id);
  openForm(`<h3>${l?'Editar lista':'Nova lista'}</h3><div class="f"><label class="w">Nome *<input name="name" maxlength="80" value="${esc(l?.name??name)}"></label><label class="w">Descrição (opcional)<input name="desc" maxlength="200" value="${esc(l?.description)}"></label></div>`,
  async f=>{
    const n=f.elements.name.value.trim();if(!n)throw new Error('Dê um nome à lista.');
    const rec={...(l||{id:uid(),createdAt:Date.now(),movieIds:[]}),name:n,description:f.elements.desc.value.trim()};
    if(await commit(s=>s('lists').put(rec),l?'Lista atualizada.':'Lista criada.')){dlg.close();if(!l)location.hash='#/lista/'+rec.id}
  },true);
}
const checks=items=>`<div class="checks">${items.map(([id,label,on])=>`<label data-n="${esc(norm(label))}"><input type="checkbox" value="${esc(id)}"${on?' checked':''}>${esc(label)}</label>`).join('')}</div>`;
function addToList(id){
  const l=S.lists.find(x=>x.id===id);
  if(!S.movies.size)return movieForm();
  const form=openForm(`<h3>Filmes em “${esc(l.name)}”</h3><input type="search" id="pick" placeholder="Buscar" aria-label="Buscar" style="margin-top:12px">${checks(movies().map(m=>[m.id,`${m.title} (${m.year})`,l.movieIds.includes(m.id)]))}`,
  async f=>{
    const sel=$$('.checks input:checked',f).map(x=>x.value);
    const ids=[...l.movieIds.filter(x=>sel.includes(x)),...sel.filter(x=>!l.movieIds.includes(x))];
    if(await commit(s=>s('lists').put({...l,movieIds:ids}),'Lista atualizada.'))dlg.close();
  },true);
  $('#pick').oninput=e=>$$('.checks label',form).forEach(x=>x.style.display=x.dataset.n.includes(norm(e.target.value))?'':'none');
}
function toLists(mid){
  if(!S.lists.length){toast('Crie uma lista primeiro.');return listForm()}
  openForm(`<h3>Adicionar às listas</h3>${checks(S.lists.map(l=>[l.id,l.name,l.movieIds.includes(mid)]))}`,
  async f=>{
    const changed=$$('.checks input',f).map(c=>{const l=S.lists.find(x=>x.id===c.value);if(c.checked===l.movieIds.includes(mid))return null;return{...l,movieIds:c.checked?[...l.movieIds,mid]:l.movieIds.filter(x=>x!==mid)}}).filter(Boolean);
    if(await commit(s=>changed.forEach(l=>s('lists').put(l)),'Listas atualizadas.'))dlg.close();
  },true);
}

/* ---------- Backup ---------- */
const toB64=buf=>new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result.split(',')[1]);r.onerror=no;r.readAsDataURL(new Blob([buf]))});
const fromB64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer;
let pending=null;
async function exportBackup(){
  try{
    const covers=await req(db.transaction('covers').objectStore('covers').getAll());
    const out={app:'sessao',version:1,exportedAt:new Date().toISOString(),movies:[...S.movies.values()],sessions:S.sessions,lists:S.lists,
      covers:await Promise.all(covers.map(async c=>({id:c.id,type:c.type,b64:await toB64(c.data)})))};
    const file=new File([JSON.stringify(out)],`sessao-backup-${today()}.json`,{type:'application/json'});
    // No iPhone, a folha de compartilhamento permite salvar em Arquivos.
    if(matchMedia('(pointer:coarse)').matches&&navigator.canShare?.({files:[file]})){
      pending=file;
      const ok=await choose('Backup pronto','Toque em Salvar e escolha onde guardar o arquivo.',[['share','Salvar','p']]);
      if(ok!=='share')return;
      await navigator.share({files:[pending]});
    }else{
      const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=file.name;document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href),10000);
    }
    try{localStorage.setItem('sessao-backup',Date.now())}catch{}
    toast('Backup exportado.');
  }catch(e){if(e.name!=='AbortError'){console.error(e);toast('Não foi possível exportar o backup.',true)}}
}
function parseBackup(d){
  const str=v=>typeof v==='string', num=v=>Number.isFinite(v), arr=Array.isArray;
  const hasUnique=a=>new Set(a.map(x=>x.id)).size===a.length;
  const validDate=s=>str(s)&&/^\d{4}-(0[1-9]|1[0-2])-\d\d$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
  if(!d||d.app!=='sessao'||d.version!==1||![d.movies,d.sessions,d.lists,d.covers].every(arr))throw 0;
  const ok=d.movies.every(m=>m&&str(m.id)&&str(m.title)&&m.title.trim()&&str(m.director)&&str(m.synopsis)&&num(m.year)&&num(m.duration)&&num(m.createdAt)&&arr(m.genres)&&m.genres.every(str));
  const ids=new Set(d.movies.map(m=>m.id));
  if(!ok||![d.movies,d.sessions,d.lists,d.covers].every(hasUnique)
    ||!d.sessions.every(s=>s&&str(s.id)&&ids.has(s.movieId)&&validDate(s.date)&&num(s.createdAt)&&(s.rating===null||(num(s.rating)&&s.rating>=.5&&s.rating<=5&&Number.isInteger(s.rating*2))))
    ||!d.lists.every(l=>l&&str(l.id)&&str(l.name)&&num(l.createdAt)&&arr(l.movieIds)&&l.movieIds.every(x=>str(x)&&ids.has(x)))
    ||!d.covers.every(c=>c&&str(c.id)&&ids.has(c.id)&&str(c.b64)&&/^image\//.test(c.type)))throw 0;
  return{movies:d.movies,sessions:d.sessions,lists:d.lists,covers:d.covers.map(c=>({id:c.id,type:c.type,data:fromB64(c.b64)}))};
}
/* Dispositivos podem ter gerado IDs locais distintos para o mesmo filme.
   No modo mesclar, vincula o ID do backup ao existente, sem sobrescrever
   detalhes pessoais de um cadastro independente. */
function mergeBackup(data){
  const known=new Map(S.movies), remap=new Map(), changed=new Map(), independent=new Set();
  const covers=new Map(), sessions=new Map(), lists=new Map();
  const duplicate=(x,y)=>(x.tmdbId&&y.tmdbId&&Number(x.tmdbId)===Number(y.tmdbId))||
    (!(x.tmdbId&&y.tmdbId)&&x.year===y.year&&titlesOf(x).some(t=>titlesOf(y).includes(t)));
  for(const m of data.movies){
    const same=known.get(m.id);
    const dup=same?null:[...known.values()].find(x=>duplicate(x,m));
    if(dup){
      remap.set(m.id,dup.id);independent.add(m.id);
      const preserved={...dup,tmdbId:dup.tmdbId||m.tmdbId||undefined,favorite:!!(dup.favorite||m.favorite),watchedUndated:!!(dup.watchedUndated||m.watchedUndated),watchlist:!!(dup.watchlist||m.watchlist)};
      if(preserved.watchedUndated)preserved.watchlist=false;
      known.set(dup.id,preserved);changed.set(dup.id,preserved);
    }else{
      remap.set(m.id,m.id);known.set(m.id,m);changed.set(m.id,m);
    }
  }
  for(const c of data.covers){
    const id=remap.get(c.id);
    if(!id||independent.has(c.id)&&(urls.has(id)||covers.has(id)))continue;
    covers.set(id,{...c,id});
  }
  for(const x of data.sessions){const movieId=remap.get(x.movieId);if(movieId)sessions.set(x.id,{...x,movieId})}
  const dated=new Set([...S.sessions.map(s=>s.movieId),...[...sessions.values()].map(s=>s.movieId)]);
  for(const [id,m] of changed)if(dated.has(id)&&m.watchedUndated)changed.set(id,{...m,watchedUndated:false,watchlist:false});
  for(const l of data.lists){
    const before=S.lists.find(x=>x.id===l.id);
    lists.set(l.id,{...l,movieIds:[...new Set([...(before?.movieIds||[]),...l.movieIds.map(id=>remap.get(id)).filter(Boolean)])]});
  }
  return{movies:[...changed.values()],covers:[...covers.values()],sessions:[...sessions.values()],lists:[...lists.values()]};
}
async function importBackup(file){
  let data;
  try{data=parseBackup(JSON.parse(await file.text()))}
  catch{render();return toast('Arquivo inválido. Escolha um backup do Sessão.',true)}
  const how=S.movies.size||S.lists.length?await choose('Importar backup',`O arquivo tem ${plural(data.movies.length,'filme','filmes')} e ${plural(data.sessions.length,'sessão','sessões')}. “Mesclar” reúne dados, atualiza registros de mesmo ID pelo arquivo e preserva os detalhes de cadastros independentes duplicados. “Substituir” apaga tudo antes.`,[['merge','Mesclar','p'],['replace','Substituir','d']]):'merge';
  if(!how)return render();
  if(how==='merge')data=mergeBackup(data);
  await commit(s=>{if(how==='replace')STORES.forEach(n=>s(n).clear());STORES.forEach(n=>data[n].forEach(x=>s(n).put(x)))},'Backup importado.');
}

/* ---------- Ações ---------- */
const ACT={
  finder, pick:pickMovie, logDay:()=>sessionForm(null,null,UI.day),
  goSeen:()=>Object.assign(UI,{tab:'seen',q:'',genre:'',year:'',min:''}),
  calendar:()=>{UI.calendar=!UI.calendar; UI.month=today().slice(0,7); UI.day='';render()},
  moveMonth:step=>{const [y,m]=UI.month.split('-').map(Number);UI.month=new Date(Date.UTC(y,m-1+Number(step),1)).toISOString().slice(0,7);UI.day='';render()},
  day:d=>{UI.day=UI.day===d?'':d;render()},
  syncNow:()=>syncNow(true),
  signOut:()=>signOut(),
  recoverLocal:()=>exportRecovery('local'),
  recoverCloud:()=>exportRecovery('cloud'),
  close:()=>dlg.close(),
  newMovie:()=>movieForm(),
  batch:()=>batchForm(),
  catInfo:id=>catInfo(+id),
  goal:goalForm,
  retroShare,
  hitFilter:id=>{SEARCH.filter=id;paintSearch()},
  catPick:id=>{catPick=id||'';render()},
  hideSeen:()=>{hideSeen=!hideSeen;try{localStorage.setItem('sessao-ocultar-vistos',hideSeen?'1':'0')}catch{}render()},
  recent:id=>{SEARCH.q=id;$('#q').value=id;runSearch()},
  catPrev:id=>catScroll(id,-1),
  catNext:id=>catScroll(id,1),
  catSeen:id=>catMark(+id,'seen'),
  catWant:id=>catMark(+id,'want'),
  markSeen:id=>{const m=S.movies.get(id);if(!m||sessionsOf(id).length)return;const val=!m.watchedUndated;commit(s=>s('movies').put({...m,watchedUndated:val,watchlist:val?false:m.watchlist}),val?'Marcado como assistido, sem data.':'Marcação removida.');},
  editMovie:id=>movieForm(id),
  log:id=>sessionForm(id),
  editSession:id=>sessionForm(null,id),
  async delSession(id){
    if(await confirmDel('Excluir esta sessão?','O registro sai do diário. O filme continua na coleção.'))await commit(s=>s('sessions').delete(id),'Sessão excluída.');
  },
  async delMovie(id){
    const n=sessionsOf(id).length;
    if(!await confirmDel(`Excluir “${S.movies.get(id).title}”?`,`O filme, a capa e ${plural(n,'sessão','sessões')} do diário serão apagados. Não dá para desfazer.`))return;
    const ok=await commit(s=>{s('movies').delete(id);s('covers').delete(id);sessionsOf(id).forEach(x=>s('sessions').delete(x.id));S.lists.filter(l=>l.movieIds.includes(id)).forEach(l=>s('lists').put({...l,movieIds:l.movieIds.filter(x=>x!==id)}))},'Filme excluído.');
    if(ok)location.hash='#/colecao';
  },
  fav:id=>{const m=S.movies.get(id);commit(s=>s('movies').put({...m,favorite:!m.favorite}),m.favorite?'Removido dos favoritos.':'Adicionado aos favoritos.')},
  want:id=>{const m=S.movies.get(id);commit(s=>s('movies').put({...m,watchlist:!m.watchlist}),m.watchlist?'Removido de “Quero assistir”.':'Adicionado a “Quero assistir”.')},
  toLists,addToList,
  newList:name=>listForm(null,name),
  editList:id=>listForm(id),
  async delList(id){
    if(await confirmDel('Excluir esta lista?','Os filmes continuam na sua coleção.')&&await commit(s=>s('lists').delete(id),'Lista excluída.'))location.hash='#/listas';
  },
  removeFromList:(id,el)=>{const l=S.lists.find(x=>x.id===id);commit(s=>s('lists').put({...l,movieIds:l.movieIds.filter(x=>x!==el.dataset.movie)}),'Removido da lista.')},
  tab:id=>{UI.tab=id;render()},
  view:id=>{UI.view=id;try{localStorage.setItem('sessao-view',id)}catch{}render()},
  clear:()=>{Object.assign(UI,{q:'',genre:'',year:'',min:'',tab:'all',sort:'title'});render()},
  goFav:()=>{Object.assign(UI,{q:'',genre:'',year:'',min:'',tab:'fav'})},
  goWant:()=>{Object.assign(UI,{q:'',genre:'',year:'',min:'',tab:'want'})},
  goAll:()=>{Object.assign(UI,{q:'',genre:'',year:'',min:'',tab:'all'})},
  export:exportBackup
};
document.addEventListener('click',e=>{const el=e.target.closest('[data-a]');if(el&&db&&ACT[el.dataset.a])ACT[el.dataset.a](el.dataset.id,el)});
document.addEventListener('input',e=>{
  const k=e.target.dataset.f;if(!k)return;
  UI[k]=e.target.value;
  if(k==='sort')try{localStorage.setItem('sessao-sort',UI.sort)}catch{}
  if(k==='dq'){$('#diary-body').innerHTML=diaryBody();return}
  if($('#results'))$('#results').innerHTML=results();else render();
});

/* ---------- Conta e sincronização ---------- */
let currentUser=null, syncTimer=null, syncTask=null, syncState='Aguardando conexão.', fallbackLock=Promise.resolve();
function exclusive(fn){
  const name='sessao-write-'+(currentUser||'local');
  if(navigator.locks)return navigator.locks.request(name,fn);
  const task=fallbackLock.then(fn,fn);fallbackLock=task.catch(()=>{});return task;
}
function setSyncState(text){
  syncState=text;
  if($('#cloud-status'))$('#cloud-status').textContent=text;
  $$('[data-sync-label]').forEach(el=>el.textContent=text);
}
function accountPage(){
  return `<div class="head"><h1>Conta e sincronização</h1></div>
  <div class="account-panel">
  ${sec('Sincronização',`<p class="mu" data-sync-label>${esc(syncState)}</p><div class="row" style="margin-top:14px">
  ${localMode?'': '<button class="btn p" data-a="syncNow">Sincronizar agora</button>'}
  <a class="btn" href="#/backup">Backup e migração</a><a class="btn" href="#/estatisticas">Estatísticas</a></div>`)}
  ${localMode?'':sec('Sessão',`<p class="mu">${esc(currentUser||'')}</p><button class="btn" style="margin-top:12px" data-a="signOut">Sair desta conta</button>
  <p class="sm mu" style="margin-top:10px">O cache deste dispositivo permanece no navegador. Em aparelhos compartilhados, use um perfil privado.</p>`)}
  </div>`;
}
async function getMeta(id){
  return req(db.transaction('meta','readonly').objectStore('meta').get(id));
}
async function putMeta(value){
  return new Promise((ok,no)=>{
    const t=db.transaction('meta','readwrite');t.objectStore('meta').put(value);
    t.oncomplete=ok;t.onerror=t.onabort=()=>no(t.error);
  });
}
async function localSnapshot(){
  const t=db.transaction(STORES,'readonly');
  const rows=await Promise.all(STORES.map(n=>req(t.objectStore(n).getAll())));
  const out=new Map();
  for(let i=0;i<STORES.length;i++){
    const kind=STORES[i];
    for(const row of rows[i]){
      const value=kind==='covers'?{id:row.id,type:row.type,b64:await toB64(row.data)}:JSON.parse(JSON.stringify(row));
      out.set(JSON.stringify([kind,row.id]),value);
    }
  }
  return out;
}
async function applySnapshot(local,target,base){
  const changes=[];
  for(const key of new Set([...local.keys(),...target.keys()])){
    const before=local.get(key), after=target.get(key);
    // A comparação canônica ignora a ordem das propriedades recebidas do Postgres.
    if(await fingerprint(before)===await fingerprint(after))continue;
    const [kind,id]=JSON.parse(key);
    changes.push([kind,id,after]);
  }
  await new Promise((ok,no)=>{
    const t=db.transaction([...STORES,'meta'],'readwrite');
    t.oncomplete=ok;t.onerror=t.onabort=()=>no(t.error||new Error('Falha ao atualizar o cache.'));
    try{
      for(const [kind,id,value] of changes){
        const store=t.objectStore(kind);
        if(value==null)store.delete(id);
        else if(kind==='covers')store.put({id,type:value.type,data:fromB64(value.b64)});
        else store.put(value);
      }
      t.objectStore('meta').put({id:'base',entries:base});
    }catch(e){t.abort();no(e)}
  });
  return changes.length;
}
function scheduleSync(){
  if(!currentUser||localMode||!supabase)return;
  clearTimeout(syncTimer);syncTimer=setTimeout(()=>syncNow(false),800);
}
async function syncNow(manual=false){
  if(!currentUser||!supabase||!db||localMode||(!manual&&(dlg.open||ask.open)))return false;
  if(syncTask){
    const result=await syncTask;
    if(!manual||result)return result;
  }
  const owner=currentUser;
  syncTask=exclusive(async()=>{
    if(owner!==currentUser||!db)return false;
    try{
      if(!navigator.onLine){setSyncState('Offline. Alterações ficam neste dispositivo.');return false}
      setSyncState('Sincronizando…');
      const local=await localSnapshot(), remote=await readRemote();
      const base=(await getMeta('base'))?.entries||{};
      let plan=await reconcile(local,remote,base);
      if(plan.conflicts.length||plan.invalid){
        if(!manual){
          setSyncState('Conflito pendente. Abra Conta e sincronize para resolver.');return false;
        }
        // Guarda ambos os estados antes de qualquer escolha destrutiva.
        const cloud=new Map([...remote].filter(([,r])=>r.value!=null).map(([k,r])=>[k,r.value]));
        await putMeta({id:'recovery',createdAt:Date.now(),local:[...local],cloud:[...cloud]});
        const whole=plan.invalid;
        const pick=await choose('Conflito de sincronização',
          whole?'As alterações criariam referências inválidas entre filmes, sessões ou listas. Escolha qual coleção completa manter. Cópias dos dois lados foram guardadas em Backup.':
          `${plan.conflicts.length} registro(s) mudaram nos dois dispositivos. Escolha a versão desses registros. Cópias dos dois lados foram guardadas em Backup.`,
          [[whole?'localAll':'local','Manter local','p'],[whole?'cloudAll':'cloud','Manter nuvem','']]);
        if(!pick){setSyncState('Conflito aguardando decisão.');return false}
        plan=await reconcile(local,remote,base,pick);
      }
      if(plan.invalid)throw new Error('A coleção escolhida tem referências inválidas. Use o backup para recuperar os dados.');
      if(plan.changes.length>2000)throw new Error('Há mais de 2.000 alterações pendentes. Divida a importação em lotes menores.');
      if(!await pushRemote(plan.changes)){
        setSyncState('A nuvem mudou durante a sincronização. Tente novamente.');
        if(!manual)scheduleSync();return false;
      }
      const updated=new Map(remote);
      for(const c of plan.changes)updated.set(JSON.stringify([c.kind,c.id]),{version:c.expected_version+1,value:c.payload});
      const next={};
      for(const [key,r] of updated)next[key]={version:r.version,hash:await fingerprint(r.value)};
      if(await applySnapshot(local,plan.target,next)){await load();render()}
      setSyncState('Sincronizado às '+new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}));
      if(manual)toast('Sincronização concluída.');
      return true;
    }catch(e){
      console.error(e);setSyncState('Sincronização pendente. Verifique a conexão e tente novamente.');
      if(manual)toast(e.message||'Falha na sincronização.',true);
      return false;
    }
  });
  try{return await syncTask}finally{syncTask=null}
}
async function exportRecovery(side){
  try{
    const saved=await getMeta('recovery');
    if(!saved?.[side])return toast('Nenhuma cópia de recuperação neste dispositivo.',true);
    const file=new Blob([JSON.stringify(snapshotBackup(new Map(saved[side])))],{type:'application/json'});
    const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download='sessao-recuperacao-'+side+'-'+today()+'.json';
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  }catch(e){toast('Não foi possível exportar a recuperação.',true)}
}
async function signOut(){
  const synced=await syncNow(true);
  if(!synced&&!await choose('Sair com sincronização pendente',
    'As alterações locais continuam neste dispositivo. Entre novamente nesta conta para sincronizá-las.',
    [['yes','Sair','d']]))return;
  const {error}=await supabase.auth.signOut({scope:'local'});
  if(error)return toast('Não foi possível sair. Tente novamente.',true);
}
function showAuth(message=''){
  document.body.classList.add('locked');
  let shell=$('#auth-shell');
  if(!shell){shell=document.createElement('div');shell.id='auth-shell';shell.className='auth-shell';document.body.prepend(shell)}
  let signup=false;
  shell.innerHTML=`<div class="lobby"><strong>Sessão</strong><h2>Todo filme tem uma história sua.</h2></div>
  <div class="entry"><span class="kicker">Diário de cinema</span><h1>Entrar</h1><p class="mu" id="intro">Acesse sua coleção, notas e listas.</p>
    ${configured?'': '<p class="err">Configure VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY antes de publicar.</p>'}
    ${configured?`<form id="auth-form"><label>E-mail<input type="email" name="email" autocomplete="email" required></label>
    <div><label for="pass">Senha</label><span class="passline"><input id="pass" type="password" name="password" autocomplete="current-password" minlength="6" required><button type="button" id="reveal">Mostrar</button></span></div>
    <p id="auth-message" class="mu sm" role="status">${esc(message)}</p>
    <button class="btn p" type="submit">Entrar</button><button class="switch" type="button">Criar uma conta</button></form>`:''}</div>`;
  const form=$('#auth-form');
  if(form){
    $('#reveal').onclick=()=>{const f=$('#pass');f.type=f.type==='password'?'text':'password';$('#reveal').textContent=f.type==='password'?'Mostrar':'Ocultar'};
    $('.switch',form).onclick=()=>{
      signup=!signup;
      $('.entry h1').textContent=$('[type=submit]',form).textContent=signup?'Criar conta':'Entrar';
      $('#intro').textContent=signup?'Use seu e-mail e uma senha de pelo menos 6 caracteres.':'Acesse sua coleção, notas e listas.';
      $('.switch',form).textContent=signup?'Já tenho conta':'Criar uma conta';
      $('#pass').autocomplete=signup?'new-password':'current-password';$('#auth-message').textContent='';
    };
  }
  if(form)form.onsubmit=async e=>{
    e.preventDefault();const buttons=$$('button',form), msg=$('#auth-message');
    buttons.forEach(b=>b.disabled=true);msg.textContent='Aguarde…';
    try{
      const email=form.elements.email.value.trim(),password=form.elements.password.value;

      const {data,error}=signup?await supabase.auth.signUp({email,password,options:{emailRedirectTo:location.origin+location.pathname}}):
        await supabase.auth.signInWithPassword({email,password});
      if(error)throw error;
      msg.textContent=signup&&!data.session?'Confira seu e-mail para confirmar a conta.':'Entrando…';
    }catch(err){msg.textContent=({invalid_credentials:'Confira seu e-mail e sua senha.',email_not_confirmed:'Confirme seu e-mail antes de entrar.',weak_password:'Escolha uma senha mais forte.',over_email_send_rate_limit:'Aguarde alguns minutos antes de pedir outro e-mail.'})[err.code]||err.message||'Não foi possível entrar.'}
    finally{buttons.forEach(b=>b.disabled=false)}
  };
}
let activation=Promise.resolve();
function queueActivation(session){
  activation=activation.then(()=>activate(session)).catch(e=>{
    console.error(e);showAuth('Não foi possível abrir o armazenamento deste dispositivo.');
  });
}
async function activate(session){
  const id=localMode?'dev':session?.user?.id||null;
  if(id===currentUser&&db)return;
  clearTimeout(syncTimer);
  if(syncTask)await syncTask;
  if(db){db.close();db=null}
  urls.forEach(u=>URL.revokeObjectURL(u));urls.clear();
  S={movies:new Map(),sessions:[],lists:[],byMovie:new Map()};
  currentUser=id;
  if(!id){dlg.close();ask.close();app.textContent='';showAuth();return}
  db=await openDB(id);db.onversionchange=()=>db?.close();
  await load();
  $('#auth-shell')?.remove();document.body.classList.remove('locked');
  setSyncState(localMode?'Modo local de desenvolvimento.':'Dados locais carregados. Aguardando sincronização.');
  render();navigator.storage?.persist?.().catch(()=>{});
  if(!localMode)scheduleSync();
}
document.body.classList.add('locked');
if(localMode)queueActivation(null);
else if(!configured)showAuth();
else{
  showAuth();
  supabase.auth.onAuthStateChange((_event,session)=>{setTimeout(()=>queueActivation(session),0)});
  supabase.auth.getSession().then(({data})=>queueActivation(data.session)).catch(()=>showAuth('Sem conexão. Tente novamente.'));
  addEventListener('online',scheduleSync);
  addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')scheduleSync()});
  setInterval(()=>{if(document.visibilityState==='visible')scheduleSync()},60000);
}
function panel(html){
  dlg.className='';dlg.onclick=dlg.onchange=dlg.onclose=dlg.oncancel=null;
  dlg.innerHTML=html;
  dlg.showModal();dlg.scrollTop=0;
}
/* ---------- Busca (página inteira) ---------- */
const SEARCH={q:'',found:[],status:'',ctl:null,timer:0,filter:'all'};
const RECENT_KEY='sessao-buscas';
const recent=()=>{try{return JSON.parse(localStorage.getItem(RECENT_KEY))||[]}catch{return[]}};
function remember(q){try{localStorage.setItem(RECENT_KEY,JSON.stringify([q,...recent().filter(x=>norm(x)!==norm(q))].slice(0,6)))}catch{}}
function finder(){
  if(dlg.open)dlg.close();
  if(route()[0]!=='busca')location.hash='#/busca';
  setTimeout(()=>$('#q')?.focus(),60);
}
/* Título igual vem antes, depois título que começa com o texto, depois popularidade. Sem pôster vai para o fim. */
function rank(rows,q,year){
  const key=titleKey(q);
  const score=r=>{
    const names=[r.title,r.original_title].map(titleKey);
    return (names.includes(key)?4000:names.some(n=>n.startsWith(key))?2000:names.some(n=>n.includes(key))?1000:0)
      +(year&&(r.release_date||'').startsWith(year)?8000:0)+(r.poster_path?500:-5000)+Math.min(Number(r.popularity)||0,400)+Math.min(Number(r.vote_count)||0,5000)/10;
  };
  return rows.map(r=>[score(r),r]).sort((a,b)=>b[0]-a[0]).map(x=>x[1]);
}
function mineHTML(){
  const q=norm(SEARCH.q.trim());if(!q)return'';
  const l=movies().filter(m=>[m.title,m.originalTitle,m.director,m.cast].some(v=>norm(v).includes(q))).slice(0,12);
  return l.length?sec('Na sua coleção',`<div class="strip">${l.map(m=>card(m)).join('')}</div>`):'';
}
/* "Visto em 11 out 2026 ★★★★" para filmes que já estão no diário. */
function watchedNote(t){
  const m=catFind(t);if(!m||!isWatched(m.id))return'';
  const d=sessionsOf(m.id)[0]?.date;
  return`<p class="hit-seen">${d?'Visto em '+fdate(d):'Visto, sem data'} ${stars(ratingOf(m.id))}</p>`;
}
function hitRow(r){
  const t=slim(r);tmdbItems.set(t.id,t);
  const year=(t.release_date||'').slice(0,4), orig=t.original_title&&t.original_title!==t.title?t.original_title:'';
  return`<div class="hit"><button type="button" class="cat-poster" data-a="catInfo" data-id="${t.id}" aria-label="Detalhes de ${esc(t.title)}">${catImg(t,'w185')}</button>
  <div class="hit-in"><button type="button" class="hit-title" data-a="catInfo" data-id="${t.id}">${esc(t.title)} <span>${year}</span></button>${orig?`<p class="hit-orig">${esc(orig)}</p>`:''}${watchedNote(t)}<p class="hit-syn">${esc(t.overview||'')}</p>${catButtons(t)}</div></div>`;
}
function hitsHTML(){
  if(SEARCH.status)return`<p class="mu">${esc(SEARCH.status)}</p>`;
  if(SEARCH.found.length){
    const seen=r=>{const m=catFind(slim(r));return!!m&&isWatched(m.id)};
    const shown=SEARCH.filter==='all'?SEARCH.found:SEARCH.found.filter(r=>seen(r)===(SEARCH.filter==='seen'));
    return`<div class="chips">${[['all','Todos'],['unseen','Não vi'],['seen','Já vi']].map(([k,t])=>`<button type="button" class="btn${SEARCH.filter===k?' on':''}" data-a="hitFilter" data-id="${k}" aria-pressed="${SEARCH.filter===k}">${t}</button>`).join('')}</div>`
      +(shown.length?`<div class="hits">${shown.map(hitRow).join('')}</div>`:'<p class="mu">Nenhum resultado neste filtro.</p>');
  }
  const r=recent();
  return r.length?`<p class="mu sm">Buscas recentes</p><div class="chips">${r.map(x=>`<button type="button" class="btn" data-a="recent" data-id="${esc(x)}">${esc(x)}</button>`).join('')}</div>`:'<p class="mu">Digite o nome de um filme. Você pode juntar o ano, como “Duna 2021”.</p>';
}
function searchPage(){
  return`<div class="searchpage"><input id="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="Nome do filme" aria-label="Buscar filme" value="${esc(SEARCH.q)}">
  <div id="mine">${mineHTML()}</div><div id="hits" aria-live="polite">${hitsHTML()}</div>
  <p class="mu sm manual">Não achou? <button type="button" data-a="newMovie">Cadastre o filme à mão</button></p></div>`;
}
const paintSearch=()=>{const h=$('#hits');if(h){$('#mine').innerHTML=mineHTML();h.innerHTML=hitsHTML()}};
async function runSearch(){
  clearTimeout(SEARCH.timer);SEARCH.ctl?.abort();
  const text=SEARCH.q.trim();
  if(text.length<2){SEARCH.found=[];SEARCH.status='';paintSearch();return}
  const c=SEARCH.ctl=new AbortController();
  SEARCH.status='Buscando…';SEARCH.found=[];paintSearch();
  const m=text.match(/^(.+?)\s+\(?((?:19|20)\d\d)\)?$/), year=m?m[2]:'';
  const get=async q=>((await api('/api/search?q='+encodeURIComponent(q),c.signal)).results||[]).filter(r=>r.title);
  try{
    let q=m?m[1]:text, rows=await get(q);
    if(year&&!rows.some(r=>(r.release_date||'').startsWith(year)))rows=(await get(q=text)).concat(rows);
    while(!rows.length&&q.includes(' '))rows=await get(q=q.slice(0,q.lastIndexOf(' ')));
    if(c!==SEARCH.ctl)return;
    SEARCH.found=rank([...new Map(rows.map(r=>[r.id,r])).values()],q,year);
    SEARCH.status=rows.length?'':'Nenhum filme encontrado. Tente o título original.';
    if(rows.length)remember(text);
  }catch(e){if(c!==SEARCH.ctl||e.name==='AbortError')return;SEARCH.status=e.message}
  paintSearch();
}
document.addEventListener('input',e=>{
  if(e.target.id!=='q')return;
  SEARCH.q=e.target.value;$('#mine').innerHTML=mineHTML();
  clearTimeout(SEARCH.timer);SEARCH.timer=setTimeout(runSearch,350);
});
document.addEventListener('keydown',e=>{if(e.target.id==='q'&&e.key==='Enter'){e.preventDefault();e.target.blur();runSearch()}});
function pickMovie(){
  panel(`<div class="head"><h2>O que ver hoje?</h2><button class="btn" data-a="close">Fechar</button></div>
  <div class="two"><label>Escolher entre<select id="pool">${movies().some(m=>m.watchlist&&!isWatched(m.id))?'<option value="queue">Minha fila</option>':''}<option value="unseen">Não assistidos</option><option value="all" ${movies().every(m=>isWatched(m.id))?'selected':''}>Toda a coleção</option><option value="fav">Favoritos</option></select></label>
  <label>Tempo disponível<select id="minutes"><option value="0">Qualquer duração</option>${[90,120,150,180].map(n=>`<option value="${n}">Até ${n} min</option>`).join('')}</select></label></div>
  <div id="choice" aria-live="polite"></div><button id="again" class="btn">Sortear outro</button>`);
  let previous;
  function draw(){
    const mode=$('#pool').value, max=+$('#minutes').value;
    const items=movies().filter(m=>(!max||m.duration>0&&m.duration<=max)&&(mode==='all'||(mode==='fav'?m.favorite:!isWatched(m.id)&&(mode!=='queue'||m.watchlist))));
    const candidates=items.filter(m=>m.id!==previous);
    const m=candidates[Math.floor(Math.random()*candidates.length)]||items[0];
    previous=m?.id;$('#again').disabled=items.length<2;
    $('#choice').innerHTML=m?`<div class="pick">${poster(m)}<div><h2>${esc(m.title)}</h2><p class="mu">${esc(metadata(m))}</p><div class="row"><a class="btn p" href="#/filme/${esc(m.id)}">Ver filme</a><button data-a="log" data-id="${esc(m.id)}" class="btn">Registrar</button></div></div></div>`:'<p style="margin:22px 0">Nenhum filme com esses filtros. Experimente outra duração ou toda a coleção.</p>';
  }
  $('#again').onclick=$('#pool').onchange=$('#minutes').onchange=draw;draw();
}
function calendarPage(){
  const [year,month]=UI.month.split('-').map(Number);
  const days=new Date(year,month,0).getDate(), start=new Date(year,month-1,1).getDay();
  const entries=S.sessions.filter(s=>s.date.startsWith(UI.month)), list=entries.filter(s=>!UI.day||s.date===UI.day);
  return `<div class="head"><h1>Diário</h1><button class="btn" data-a="calendar">Ver em lista</button></div>
  <div class="calendar"><div class="row"><button class="btn" data-a="moveMonth" data-id="-1" aria-label="Mês anterior">‹</button><strong>${MES[month-1]} ${year}</strong><button class="btn" data-a="moveMonth" data-id="1" aria-label="Próximo mês">›</button></div>
  <div class="monthgrid">${['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map(d=>`<span class="mu">${d}</span>`).join('')}${'<span></span>'.repeat(start)}
  ${Array.from({length:days},(_,i)=>{
    const date=UI.month+'-'+String(i+1).padStart(2,'0'), n=entries.filter(s=>s.date===date).length;
    return `<button ${date===today()?'aria-current="date"':''} class="${n?'filled':''} ${date===UI.day?'selected':''}" aria-label="${fdate(date)}, ${plural(n,'sessão','sessões')}" aria-pressed="${date===UI.day}" data-a="day" data-id="${date}">${i+1}<i>${'•'.repeat(Math.min(n,3))}</i></button>`
  }).join('')}</div></div>
  ${UI.day&&UI.day<=today()?'<button class="btn p" data-a="logDay">Registrar neste dia</button>':''}
  ${sec(UI.day?fdate(UI.day):'Neste mês',list.length?list.map(s=>sessionRow(s)).join(''):'<p class="mu">Nenhuma sessão registrada nesse período.</p>',plural(list.length,'sessão','sessões'))}`;
}
document.addEventListener('keydown',e=>{
  if(!db||ask.open||dlg.open||e.altKey)return;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();finder()}
});


