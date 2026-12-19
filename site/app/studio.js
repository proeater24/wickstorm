(() => {
const $=id=>document.getElementById(id);
function el(tag,cls,...kids){
  const n=document.createElement(tag); n.className=cls;
  n.append(...kids.filter(x=>x!=null));return n;
}
const div=(...kids)=>el('div','',...kids);
const row=(...kids)=>el('div','flexline',...kids);
const hint=s=>el('p','subtle',s);
const me=()=> $('who').textContent;
const modal=el('dialog','studio');
const panel=el('div','studio-body'),notice=el('div','notice');
notice.setAttribute('role','status');
const msg=s=>notice.textContent=s;
function btn(label,fn,cls='chip'){
  const n=el('button',cls,label);n.type='button';
  n.onclick=async()=>{
    n.disabled=true;msg('');
    try{await fn(n);}catch(e){msg(e.message);}finally{n.disabled=false;}
  };return n;
}
function field(label,value='',max=100,multi=false){
  const f=el(multi?'textarea':'input','');f.value=value||'';f.placeholder=label;f.maxLength=max;f.setAttribute('aria-label',label);return f;
}
async function api(action,data={}){
  const r=await fetch('/api/community',{method:'POST',headers:{'Content-Type':'application/json','X-Wickstorm':'1'},body:JSON.stringify({action,me:me(),...data})});
  if(!r.ok)throw Error((await r.json().catch(()=>null))?.error||'Please try again.');
  return r.json();
}
let version=0,refresh,encoding,previewUrl,nextPage;
const mobile=matchMedia('(max-width:780px), (max-height:480px)');
const watching=new IntersectionObserver(entries=>{
  for(const item of entries){
    const v=item.target;
    if(!mobile.matches || !modal.open || item.intersectionRatio<.65 || !v.isConnected){
      v.pause();continue;
    }
    v.muted=true;
    if(!document.hidden)v.play().catch(()=>{});
  }
},{root:panel,threshold:[0,.65]});
function cleanup(){
  modal.querySelector('.discussion')?.remove();
  modal.querySelector('.finder')?.remove();
  modal.classList.remove('reading');
  encoding?.abort();encoding=null;
  if(previewUrl)URL.revokeObjectURL(previewUrl);
  previewUrl=null;watching.disconnect();nextPage?.disconnect();
  panel.querySelectorAll('video').forEach(v=>v.pause());
  panel.classList.remove('swipe');
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)panel.querySelectorAll('video').forEach(v=>v.pause());});

const nav=row(btn('Explore',()=>feed()),btn('Following',()=>feed('',true)),btn('Profile',()=>feed(me())),btn('+ Post',()=>compose(),'mint'));
const title=el('strong','');
modal.append(row(title,btn('Close',()=>modal.close())),nav,notice,panel);
document.body.append(modal);
modal.onclose=()=>{cleanup();version++;panel.replaceChildren();};
function open(label='Trading feed'){
  cleanup();version++;title.textContent=label;nav.hidden=!['Trading feed','New post'].includes(label);msg('');
  panel.replaceChildren();panel.scrollTop=0;
  if(!modal.open)modal.showModal();
  return version;
}
function avatar(p){
  const icon=el('span','portrait',(p.display||p.username)[0].toUpperCase());
  icon.style.backgroundColor=p.accent||'#16d98a';
  if(p.avatar){const img=el('img','');img.alt='';img.src=p.avatar;icon.replaceChildren(img);}
  return icon;
}
function author(p){
  return btn(row(avatar(p),div(el('strong','',p.display||p.username),hint('@'+p.username))),()=>feed(p.username),'author');
}
function iconButton(name,path,fn){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  const shape=document.createElementNS(svg.namespaceURI,'path');
  shape.setAttribute('d',path);svg.append(shape);
  const b=btn(svg,fn,'action');
  b.setAttribute('aria-label',name);b.title=name;
  return b;
}
function card(p){
  const own=p.username===me();
  const post=el('article','story',row(author(p),hint(new Date(p.created).toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}))));
  const pid=p.pid;
  if(p.kind){
    const image=p.kind==='image/jpeg',media=el(image?'img':'video','visual');
    if(image){media.loading='lazy';media.alt=p.body.slice(0,120);}
    else{media.playsInline=media.controls=true;media.loop=media.muted=mobile.matches;watching.observe(media);media.preload='none';media.onplay=()=>panel.querySelectorAll('video').forEach(v=>{if(v!==media)v.pause()});}
    media.src='/api/community?media='+pid;post.append(media);
  }
  post.append(el('p','caption',p.body));
  const likes=el('span','',String(p.likes)),count=el('span','',String(p.comments));
  const heart=iconButton('Like','M12 21 3.6 13A5.7 5.7 0 0 1 12 5.2 5.7 5.7 0 0 1 20.4 13Z',async()=>{
    await api('like',{pid,on:!p.liked});
    p.liked=!p.liked;p.likes=Number(p.likes)+(p.liked?1:-1);
    likes.textContent=p.likes;heart.setAttribute('aria-pressed',p.liked);
  });
  heart.append(likes);heart.setAttribute('aria-pressed',p.liked);
  const talk=iconButton('Comments','M20 15a3 3 0 0 1-3 3h-6l-6 4v-4a3 3 0 0 1-2-3V6a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3Z',async()=>{
    const data=await api('comments',{pid});
    if(!post.isConnected)return;
    const input=field('Add a comment','',420),list=div();
    const send=btn('Send',async()=>{
      if(!input.value.trim())return;
      replies(await api('reply',{pid,body:input.value}));input.value='';
    },'mint');
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)send.click();};
    const drawer=el('section','discussion',row(el('h3','','Comments'),btn('Done',dismiss)),list,row(input,send));
    function dismiss(){drawer.remove();talk.focus({preventScroll:true});}
    function replies({replies:items}){
      count.textContent=items.length;
      list.replaceChildren(...items.map(c=>row(div(btn('@'+c.username,()=>feed(c.username),'author'),el('p','caption',c.body)),
        own||c.username===me()?btn('Delete',async()=>{if(confirm('Remove comment?'))replies(await api('erase',{pid,cid:c.cid}));},'bare'):btn('Block',()=>block(c.username),'bare'))));
      if(!items.length)list.append(hint('No comments yet. Ask about the setup.'));
    }
    replies(data);
    modal.querySelector('.discussion')?.remove();
    modal.append(drawer);drawer.querySelector('button').focus({preventScroll:true});
  });
  talk.append(count);
  const menu=btn(own?'Delete':'Report',async()=>{
    if(!confirm(own?'Delete your post?':'Report and hide this post?'))return;
    await api(own?'remove':'report',{pid});
    if(post.isConnected){post.remove();if(!panel.querySelector('article'))await refresh();}
  },'bare');
  const caption=post.querySelector('.caption');
  if(p.body.length>145){
    const more=btn('Read more',()=>{
      const expanded=more.textContent==='Read more';
      caption.firstChild.textContent=expanded?p.body:p.body.slice(0,145)+'…';
      more.textContent=expanded?'Show less':'Read more';
    },'expand-copy');
    caption.textContent=p.body.slice(0,145)+'…';caption.append(more);
  }
  post.append(el('footer','actions',heart,talk,menu));
  return post;
}
async function block(name){
  if(confirm('Hide posts and comments between you and @'+name+'?')){
    await api('connect',{name,kind:'block'});await feed();
  }
}
async function feed(name='',following=false){
  const id=open();modal.classList.add('reading');panel.classList.add('swipe');
  refresh=()=>feed(name,following);
  const find=field('Find a trader by username','',25);
  const search=()=>feed(find.value.trim().replace(/^@/,''));
  find.onkeydown=e=>{if(e.key==='Enter')search().catch(e=>msg(e.message));};
  nav.children[0].classList.toggle('selected',!name&&!following);
  nav.children[1].classList.toggle('selected',following);
  nav.children[2].classList.toggle('selected',name===me());
  const finder=el('div','finder',find,btn('Search',search));
  finder.hidden=true;nav.after(finder);
  const lookup=iconButton('Find trader','M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6',()=>{
    finder.hidden=!finder.hidden;if(!finder.hidden)find.focus();
  });
  nav.querySelector('.action')?.remove();
  nav.lastElementChild.before(lookup);
  const loading=hint('Loading…');panel.append(loading);
  async function load(before){
    const {profile:p,posts}=await api('feed',{name,following,before});
    if(id!==version)return;
    loading.remove();
    if(!before&&p){
      const self=p.username===me(),f=p.relation==='follow',blocked=p.relation==='block';
      const area=el('section','profile-box',row(avatar(p),div(el('h2','',p.display||p.username),hint('@'+p.username+' · '+p.followers+' followers'))));
      area.style.setProperty('--accent',p.accent||'#16d98a');
      if(!blocked)area.append(el('p','caption',p.bio||''),hint(p.style||''));
      area.append(self?btn('Edit profile',()=>edit(p)):row(btn(blocked?'Unblock':f?'Unfollow':'Follow',async()=>{
        await api('connect',{name:p.username,kind:f||blocked?'':'follow'});await refresh();
      },'mint'),blocked?null:btn('Block',()=>block(p.username))));
      panel.append(area);
    }
    if(!before&&!posts.length){
      const empty=el('section','empty-feed');
      if(following)empty.append(el('h2','','Your following feed'),hint('Follow traders from their profiles to see their latest posts here.'),btn('Explore traders',()=>feed()));
      else if(name&&name!==me())empty.append(hint('No posts to show.'));
      else{
        const snap=window.chartPost?.();
        if(snap)empty.append(hint('PRIVATE PREVIEW  /  '+snap.label),snap.canvas);
        empty.append(el('h2','','Share a setup'),hint('Explain your entry, where you would exit and what would change your mind.'),
          row(snap?btn('Use chart',()=>compose(snap),'mint'):null,btn('Write post',()=>compose())));
      }
      panel.append(empty);
    }
    panel.append(...posts.map(card));
    if(posts.length===10){
      const more=btn('More posts',async n=>{nextPage?.disconnect();await load(posts.at(-1).pid);n.remove();});
      panel.append(more);
      if(mobile.matches){
        nextPage=new IntersectionObserver(entries=>{
          if(id===version && entries.some(e=>e.isIntersecting))more.click();
        },{root:panel,rootMargin:'0px 0px 400px'});
        nextPage.observe(more);
      }
    }
  }
  try{await load();}catch(e){loading.remove();throw e;}
}
async function jpeg(file,limit){
  const img=await createImageBitmap(file);
  const c=document.createElement('canvas'),ratio=Math.min(1,limit/Math.max(img.width,img.height));
  c.width=Math.max(1,Math.round(img.width*ratio));c.height=Math.max(1,Math.round(img.height*ratio));
  c.getContext('2d').drawImage(img,0,0,c.width,c.height);img.close();return c.toDataURL('image/jpeg',.84);
}
function picker(accept){
  const f=el('input','');f.type='file';f.accept=accept;return f;
}
function edit(p){
  open();
  const display=field('Display name',p.display,32),bio=field('Bio',p.bio,240,true),style=field('Trading interests',p.style,42);
  const accent=field('Profile colour');accent.type='color';accent.value=p.accent||'#16d98a';
  const photo=picker('image/*'),icon=div(avatar(p));
  photo.onchange=async()=>{try{if(photo.files[0])p.avatar=await jpeg(photo.files[0],112);icon.replaceChildren(avatar(p));}catch{msg('Choose a readable photo.');}};
  panel.append(el('h2','','Edit profile'),row(icon,btn('Remove photo',()=>{p.avatar='';photo.value='';icon.replaceChildren(avatar(p));})),photo,'Display name',display,'About you',bio,'Markets or style',style,row('Accent colour',accent),hint('Other players can see these details. Keep personal information private.'),btn('Save profile',async()=>{
    await api('edit',{display:display.value,bio:bio.value,style:style.value,avatar:p.avatar,accent:accent.value});await feed(me());
  },'mint'));
}
function compose(snapshot){
  const id=open('New post');
  nav.querySelector('.action')?.remove();
  [...nav.children].forEach(n=>n.classList.remove('selected'));
  const caption=field('What was your setup? What would you change?','',1000,true),file=picker('image/*,video/*');
  const preview=div(),attach=btn('Attach current chart',()=>useChart(window.chartPost()));
  function useChart(snap){
    if(!snap)throw Error('Open the chart tab before attaching a chart.');
    snapshot=snap;file.value='';
    if(!caption.value)caption.value=snap.label+' · ';
    preview.replaceChildren(snap.canvas,hint('Check the preview for trade markers and price levels before sharing.'),btn('Remove chart',()=>{snapshot=null;preview.replaceChildren();}));
  }
  if(snapshot)useChart(snapshot);
  attach.hidden=!$('chart').clientWidth;
  file.onchange=()=>{
    snapshot=null;const f=file.files[0];preview.replaceChildren();msg('');
    if(previewUrl)URL.revokeObjectURL(previewUrl);
    if(!f)return;
    if(f.size>250000000){file.value='';msg('Choose a file under 250 MB.');return;}
    const v=el(f.type.startsWith('image/')?'img':'video','visual');v.controls=v.playsInline=true;v.src=previewUrl=URL.createObjectURL(f);
    preview.append(v);
  };
  panel.append(caption,attach,preview,hint('Add a photo or video up to 250 MB. Larger clips compress on this device to fit 3 MB. Keep them under 2 minutes.'),file,hint('Visible to all signed-in players. Only share your own content. Avoid personal details, promotions and claims of guaranteed returns.'),btn('Publish post',async n=>{
    if(!caption.value.trim())throw Error('Write a caption first.');
    const ctrl=encoding=new AbortController();
    attach.disabled=file.disabled=caption.disabled=true;preview.querySelector('video')?.pause();
    try{
    const f=file.files[0];let data=snapshot?.canvas.toDataURL('image/jpeg',.86);
    if(f){
      if(f.type.startsWith('image/'))data=await jpeg(f,1440);
      else{
        let clip=f;
        if(f.size>3000000||!['video/mp4','video/webm'].includes(f.type)){
          n.textContent='Preparing video…';
          const {compress}=await import('/app/compress.js');
          clip=await compress(f,p=>{n.textContent=p;},ctrl.signal);
        }
        data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(clip);});
      }
    }
    if(id!==version)return;
    n.textContent='Publishing…';
    await api('publish',{body:caption.value,file:data?.split(',')[1]});
    if(id===version)await feed();
    }catch(e){if(id===version)throw e;}
    finally{attach.disabled=file.disabled=caption.disabled=false;n.textContent='Publish post';}
  },'mint'));
}
function train(){
  open('Practice room');
  const game=window.practiceGame(),done=game.log.filter(x=>x.kind==='close');
  const count=done.length;
  const pnl=done.reduce((s,x)=>s+x.pnl,0),wins=done.filter(x=>x.pnl>0).length;
  const stats=el('section','profile-box',hint('YOUR TRADE REVIEW'),el('h2','',count?count+' closed trades':'Build your track record'),hint(count?
    Math.round(100*wins/count)+'% won · '+window.practiceMoney(pnl/count)+' average per close · '+Math.round(100*done.filter(x=>x.hadStop).length/count)+'% closed with stops set':'Close a practice trade to see results after costs.'));
  const key='journal',read=()=>JSON.parse(Wick.storage.getItem(key)||'{}');
  panel.append(stats);
  const replay=el('section','story'),sim=new Market.World();
  function round(){
    const a=sim.assets[Math.floor(Math.random()*sim.assets.length)];
    const t=Math.floor(Date.now()/15000-60-Math.random()*5000)*15;
    a.moveTo(t);
    const chart=el('canvas','visual');chart.width=920;chart.height=340;
    function draw(reveal){
      const bars=a.candles(15,reveal?53:33).slice(0,-1);
      const lo=Math.min(...bars.map(k=>k.l)),hi=Math.max(...bars.map(k=>k.h));
      const ctx=chart.getContext('2d'),y=n=>314-285*(n-lo)/(hi-lo||1);
      ctx.fillStyle='#070a0d';ctx.fillRect(0,0,920,340);
      ctx.fillStyle='#151e24';for(let i=0;i<5;i++)ctx.fillRect(0,40+i*65,920,1);
      ctx.fillStyle='#17252c';ctx.fillRect(560,0,2,340);
      ctx.font='22px Archivo, sans-serif';ctx.fillStyle='#9facb6';
      if(!reveal)ctx.fillText('Next 5 minutes →',624,169);
      bars.forEach((k,i)=>{
        const x=18+i*17;
        ctx.fillStyle=k.c>=k.o?'#16d98a':'#ff5470';
        ctx.fillRect(x,y(k.h),2,Math.max(1,y(k.l)-y(k.h)));
        ctx.fillRect(x-4,Math.min(y(k.o),y(k.c)),10,Math.max(2,Math.abs(y(k.c)-y(k.o))));
      });
    }
    const choice=row();
    function reveal(side){
      const book=Account.create(t),market=()=>a;
      if(side)Account.open(book,market,a.id,side==='Long',500,t,{stop:1,target:2,lev:1});
      for(let step=1;step<=1200;step++){
        a.moveTo(t+step/4);
        if(book.positions[a.id])Account.onPrice(book,market,a.id,a.price,a.now);
      }
      if(book.positions[a.id])Account.close(book,market,a.id,a.now,1,'Five minutes elapsed');
      draw(true);
      const exit=book.log.find(x=>x.kind==='close');
      const move=(a.price/a.priceAt(t)-1)*100;
      choice.replaceWith(el('h3',exit?.pnl<0?'down':'up',exit?side+' · '+window.practiceMoney(exit.pnl)+' after costs':'Sat out · No change'),
        hint((exit?exit.why+'. ':'')+'The market moved '+move.toFixed(2)+'% over five minutes. Would you take the same risk again?'),
        btn('Next chart',round,'mint'));
    }
    choice.append(btn('Long',()=>reveal('Long'),'mint'),btn('Short',()=>reveal('Short')),btn('Sit out',()=>reveal('')));
    replay.replaceChildren(hint('BLIND REPLAY  /  '+a.id+'  ·  15s'),el('h3','','What would you do next?'),chart,
      hint('Simulated history · '+window.practiceMoney(500)+' at 1× · 1% stop · 2% target. Your balance stays unchanged.'),choice);
    draw(false);
  }
  round();panel.append(replay);
  const quiz=el('section','story');panel.append(quiz);
  let i=0;
  function question(){
    const n=2+Math.floor(Math.random()*7),answers=[
      ['You put $100 into a '+n+'× long. Price falls 2%. Before costs, how much do you lose?', ['$2','$'+(2*n),'$'+(10*n)],1,'Exposure is $'+100*n+'. Multiply by 0.02 to estimate the loss.'],
      ['A stop is '+n+'% away. What position risks $'+n+' before costs?', ['$100','$'+n,'$1000'],0,'Risk equals position size times stop distance. A gap can make a fill worse.'],
      ['In ten trades, six earn $5 each and four lose $10 each. Your result before costs?', ['+$10','+$30','−$10'],2,'$30 − $40 = −$10. A high win rate can still lose money.'],
      ['You short a market. The price rises. What happens?', ['You gain','You lose','Nothing'],1,'A short is closed by buying back. A higher buyback price works against you.'],
      ['Which cost can put a new trade in the red immediately?', ['Chart interval','Bid–ask spread','Watchlist size'],1,'You buy at the ask and sell at the lower bid. Fees also reduce your result.']
    ];
    const [prompt,choices,correct,why]=answers[i];
    quiz.replaceChildren(hint('QUICK DRILL  /  '+(i+1)+' OF 5'),el('h3','',prompt));
    choices.forEach((v,j)=>quiz.append(btn(v,()=>{
      quiz.querySelectorAll('button').forEach((b,k)=>{b.disabled=true;if(k===correct)b.classList.add('selected');});
      quiz.append(el('p','caption',(correct===j?'Correct. ':'Try this reasoning. ')+why),btn(i===4?'Practise again':'Next question',()=>{i=(i+1)%5;question();},'mint'));
    })));
  }
  question();
  panel.append(el('h2','','Trade journal'),hint('Private notes stay on this device. Review your last 20 closes.'));
  for(const x of done.slice().sort((a,b)=>b.t-a.t).slice(0,20)){
    const k=x.id+'-'+x.t,box=el('details','story'),input=field('What did you plan? What happened?',read()[k],700,true);
    box.append(el('summary','',x.sym+' · '+(x.short?'Short':'Long')+' · '+window.practiceMoney(x.pnl)+' · '+new Date(x.t*1000).toLocaleDateString()),hint(x.why+' · '+x.lev+'× · '+(x.hadStop?'Stop set':'No stop')),input,btn('Save note',n=>{Wick.storage.setItem(key,JSON.stringify({...read(),[k]:input.value}));n.textContent='Saved';}));panel.append(box);
  }
}
$('community').onclick=$('feed-phone').onclick=()=>feed().catch(e=>msg(e.message));
$('practice').onclick=$('drills').onclick=train;
$('view-profile').onclick=()=>{$('profile').close();feed(me()).catch(e=>msg(e.message));};
})();
