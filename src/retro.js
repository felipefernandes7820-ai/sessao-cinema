// Retrospectiva do ano: calcula a partir do diário e desenha a imagem para compartilhar.
const MESES=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const media=a=>a.reduce((x,y)=>x+y,0)/a.length;
function ranking(values){
  const c=new Map();for(const v of values)if(v)c.set(v,(c.get(v)||0)+1);
  return [...c].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'pt-BR'));
}
export function retroData(year,sessions,movies){
  const l=sessions.filter(s=>s.date.startsWith(year)&&movies.has(s.movieId)).sort((a,b)=>a.date.localeCompare(b.date));
  if(!l.length)return null;
  const films=[...new Set(l.map(s=>s.movieId))].map(id=>{
    const notas=l.filter(s=>s.movieId===id&&s.rating).map(s=>s.rating);
    return {m:movies.get(id),nota:notas.length?media(notas):0,vezes:l.filter(s=>s.movieId===id).length};
  });
  const each=f=>l.flatMap(s=>[].concat(f(movies.get(s.movieId))));
  const meses=MESES.map((n,i)=>[n,l.filter(s=>+s.date.slice(5,7)===i+1).length]);
  const rated=l.filter(s=>s.rating);
  const comDuracao=films.map(f=>f.m).filter(m=>m.duration).sort((a,b)=>b.duration-a.duration);
  return {
    year,films,sessions:l.length,
    hours:Math.round(l.reduce((t,s)=>t+(movies.get(s.movieId).duration||0),0)/60),
    rewatches:l.filter(s=>s.rewatch).length,
    average:rated.length?media(rated.map(s=>s.rating)):0,
    top:[...films].filter(f=>f.nota).sort((a,b)=>b.nota-a.nota||b.vezes-a.vezes||a.m.title.localeCompare(b.m.title,'pt-BR')).slice(0,5),
    meses,bestMonth:[...meses].sort((a,b)=>b[1]-a[1])[0],
    genre:ranking(each(m=>m.genres))[0],
    director:ranking(each(m=>m.director?m.director.split(', '):[]))[0],
    actor:ranking(each(m=>m.cast?m.cast.split(', ').slice(0,4):[]))[0],
    first:movies.get(l[0].movieId),firstDate:l[0].date,
    last:movies.get(l.at(-1).movieId),lastDate:l.at(-1).date,
    longest:comDuracao[0]
  };
}
const loadImage=src=>new Promise(ok=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>ok(null);i.src=src});
export async function retroImage(d,posterURL){
  await Promise.all([document.fonts.load('700 80px "Barlow Condensed"'),document.fonts.load('600 40px "DM Sans Variable"')]).catch(()=>{});
  const c=document.createElement('canvas');c.width=1080;c.height=1920;
  const x=c.getContext('2d'), display='"Barlow Condensed","Arial Narrow",sans-serif', body='"DM Sans Variable",sans-serif';
  const text=(t,px,py,size,color='#f3f2ef',font=body,weight=600,max=920)=>{
    x.font=`${weight} ${size}px ${font}`;x.fillStyle=color;let s=String(t);
    while(x.measureText(s).width>max&&s.length>2)s=s.slice(0,-2)+'…';
    x.fillText(s,px,py);
  };
  x.fillStyle='#101216';x.fillRect(0,0,1080,1920);
  x.fillStyle='#f3ba67';x.fillRect(0,0,1080,18);
  text('Meu ano no cinema',80,150,66,'#a7adb8',display,700);
  text(d.year,72,370,250,'#f3ba67',display,700);
  [[d.films.length,d.films.length===1?'filme':'filmes'],[d.hours+'h','de tela'],[d.average?d.average.toFixed(1).replace('.',','):'–','nota média']].forEach(([v,t],i)=>{
    const px=80+i*320;text(v,px,520,110,'#f3f2ef',display,700,300);text(t,px,570,34,'#a7adb8',body,600,300);
  });
  const best=(d.top.length?d.top:d.films).slice(0,3);
  text(d.top.length?'Os melhores':'No diário',80,700,56,'#f3f2ef',display,700);
  for(const [i,f] of best.entries()){
    const px=80+i*315, url=posterURL(f.m.id), img=url&&await loadImage(url);
    x.fillStyle='#20242c';x.fillRect(px,740,290,435);
    if(img){const k=Math.max(290/img.width,435/img.height),w=290/k,h=435/k;x.drawImage(img,(img.width-w)/2,(img.height-h)/2,w,h,px,740,290,435)}
    text(f.m.title,px,1225,32,'#f3f2ef',body,600,290);
    if(f.nota)text('★ '+f.nota.toFixed(1).replace('.',','),px,1272,32,'#f3ba67');
  }
  [['Gênero do ano',d.genre?.[0]],['Direção mais vista',d.director?.[0]],['Quem mais apareceu',d.actor?.[0]],['Mês mais cinéfilo',d.bestMonth[0]]].filter(r=>r[1]).forEach(([t,v],i)=>{
    const py=1390+i*120;text(t,80,py,32,'#a7adb8');text(v,80,py+56,58,'#f3f2ef',display,700);
  });
  text('Sessão',80,1875,36,'#f3ba67',display,700);
  return new Promise(ok=>c.toBlob(ok,'image/png'));
}
