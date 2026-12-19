(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const text = (id,value) => { $(id).textContent = value; };
  const known = new Set(Market.LIST.map(([s]) => s));
  const valid = a => Account.valid(a,s => known.has(s)) && a.curve.length > 0;
  const canonical = game => JSON.stringify(game, (_,v) => v && typeof v==='object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))) : v);
  const read = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
  function backup(game,view) {
    const link = document.createElement('a');
    link.download = 'Wickstorm backup.json';
    link.href = URL.createObjectURL(new Blob([JSON.stringify({app:'Wickstorm',saved:new Date().toISOString(),account:game,view})],{type:'application/json'}));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),60000);
  }

  // Handle the old domain before asking for credentials. Never forward login details.
  if (location.hostname === 'trade-the-bots.vercel.app' && !navigator.standalone && !matchMedia('(display-mode: standalone)').matches) {
    const account = read('paper-account');
    if (!account || valid(account)) {
      const move = account && !localStorage.getItem('paper-moved');
      if (move) localStorage.setItem('paper-moved','yes');
      location.replace('https://wickstorm.vercel.app/app/' + (move ? '#move='+encodeURIComponent(JSON.stringify({account,view:read('paper-view')})) : ''));
      return;
    }
  }
  if (location.hash.startsWith('#move=')) {
    const data = location.hash.slice(6);
    history.replaceState(null,'',location.pathname);
    try {
      const incoming = JSON.parse(decodeURIComponent(data));
      if (valid(incoming.account)) localStorage.setItem('wick-import',JSON.stringify(incoming));
    } catch { /* the old device retains its copy */ }
  }
  let legacy = read('wick-import') || {account:read('paper-account'),view:read('paper-view')};
  let user, mode, busy = false, paused = false, active = false, current, pending, sending;
  const prefix = () => 'wick:'+user.id+':';
  const storage = {
    getItem: k => { try{return localStorage.getItem(prefix()+k);}catch{return null;} },
    setItem: (k,v) => { try{localStorage.setItem(prefix()+k,v);}catch(err){if(user.id!=='guest')throw err;} }
  };
  const show = (id,on) => { $(id).hidden = !on; };
  const api = async (action,body={}) => {
    const r = await fetch('/api/player',{method:'POST',headers:{'Content-Type':'application/json','X-Wickstorm':'1'},
      body:JSON.stringify({action,...body}),cache:'no-store',signal:AbortSignal.timeout(20000)});
    const result = await r.json().catch(() => null);
    if (!r.ok || !result) throw Object.assign(new Error(result?.error || 'Please try again.'),{status:r.status});
    return result;
  };
  function switchTo(next) {
    mode = next;
    const signup = mode==='signup', recover = mode==='recover';
    text('access-title',signup?'Create your account':recover?'Reset your password':'Welcome back');
    text('intro',signup?'Trade with play money. Keep your progress across devices for free.':recover?'Use the private code you saved when you created your account.':'Sign in to pick up where you left off.');
    text('pass-label',recover?'New password':'Password');
    text('submit-access',signup?'Create free account':recover?'Reset password':'Sign in');
    text('switch-text',signup?'Already have an account?':recover?'Remembered it?':'New to Wickstorm?');
    text('switch-mode',signup||recover?'Sign in':'Create free account');
    $('secret').autocomplete = mode==='login'?'current-password':'new-password';
    $('secret').value = $('restore-code').value = '';
    $('secret').type = 'password';
    text('reveal','Show');
    $('restore-code').required = recover;
    show('code-label',recover);
    show('forgot',mode==='login');
    show('legacy',!!legacy.account && signup);
    if (legacy.account) {
      $('bring').disabled = !valid(legacy.account);
      $('bring').checked = !$('bring').disabled;
      text('summary',valid(legacy.account)?legacy.account.log.length+' history entries · '+Object.keys(legacy.account.positions).length+' open positions':'This save needs checking. Keep a backup before continuing.');
    }
    text('access-error','');
    show('loading',false);
    show('access',true);
  }
  $('switch-mode').onclick = () => !busy && switchTo(mode==='login'?'signup':'login');
  $('forgot').onclick = () => !busy && switchTo('recover');
  $('backup-old').onclick = () => backup(legacy.account,legacy.view);
  $('reveal').onclick = () => {
    const reveal = $('secret').type==='password';
    $('secret').type = reveal?'text':'password';
    text('reveal',reveal?'Hide':'Show');
  };
  $('access').onsubmit = async e => {
    e.preventDefault();
    if (busy) return;
    busy = $('submit-access').disabled = true;
    text('access-error','');
    try {
      const bring = mode==='signup' && legacy.account && $('bring').checked;
      user = await api(mode,{name:$('handle').value,password:$('secret').value,code:$('restore-code').value,game:bring?legacy.account:null});
      $('secret').value = $('restore-code').value = '';
      if (!(await api('session')).id) throw new Error('Allow cookies and sign in again. Your original game is still here.');
      if (bring) {
        if (Account.validView(legacy.view)) storage.setItem('paper-view',JSON.stringify(legacy.view));
        if (read('wick-import')) localStorage.removeItem('wick-import');
        else localStorage.removeItem('paper-account');
        legacy = {};
      }
      localStorage.setItem('wick-return','1');
      if (user.code) {
        text('new-code',user.code); text('new-name',user.username);
        delete user.code;
        show('access',false); show('key-card',true);
      } else enter();
    } catch (err) { text('access-error',err.message); }
    finally { busy = $('submit-access').disabled = false; }
  };
  $('copy-code').onclick = async () => {
    try { await navigator.clipboard.writeText($('new-code').textContent); text('copy-code','Copied'); }
    catch { text('copy-code','Select the code above to copy it'); }
  };
  $('enter').onclick = () => location.reload();
  function status(message,dirty=false) {
    text('sync-info',message);
    $('identity').title = message;
    $('identity').setAttribute('aria-busy',String(dirty));
  }
  function pause(reason) {
    paused = true;
    text('pause-reason',reason);
    if (!$('conflict').open) $('conflict').showModal();
  }
  $('keep-copy').onclick = () => backup(current,read(prefix()+'paper-view'));
  $('conflict').onclose = () => { localStorage.removeItem(prefix()+'pending'); location.reload(); };
  let imported;
  function flush() {
    if (sending) return sending;
    if (!pending || paused) return Promise.resolve(!paused);
    sending = (async () => {
      while (pending && !paused) {
        const game = pending;
        try {
          status('Saving…',true);
          const result = await api('save',{id:user.id,revision:user.revision,game,importing:game===imported});
          user.revision = result.revision;
          if(result.fills)window.Wick.onFill?.();
          if (pending===game) {
            pending = null;
            localStorage.removeItem(prefix()+'pending');
          } else localStorage.setItem(prefix()+'pending',JSON.stringify({game:pending,revision:user.revision}));
          status('Saved to your account.');
        } catch (err) {
          status('Not synced. Check your connection and tap Save now.',true);
          if ([401,409].includes(err.status)) pause(err.message);
          return false;
        }
      }
      return !paused;
    })().finally(() => { sending=null; });
    return sending;
  }
  function save(game,importing=false) {
    if (!active || paused) return;
    current = game;
    pending = structuredClone(game);
    if(importing)imported=pending;
    try { localStorage.setItem(prefix()+'pending',JSON.stringify({revision:user.revision,game})); }
    catch { status('Device storage is full. Saving online…',true); }
    flush();
  }
  function preview() {
    const signIn=()=>location.assign('/app/?signin=1');
    user={id:'guest'};
    document.body.classList.add('guest');
    text('who','Sign in');
    $('identity').setAttribute('aria-label','Sign in');
    $('identity').onclick=signIn;
    const protect=e=>{
      if(!e.target.closest('[data-quick],#trade,#go,#community,#feed-phone,#reset,[data-open-file],#save-file,#open button'))return;
      e.preventDefault();e.stopImmediatePropagation();signIn();
    };
    document.addEventListener('click',protect,true);
    $('ticket').addEventListener('submit',e=>{e.preventDefault();e.stopImmediatePropagation();signIn();},true);
    window.Wick={guest:true,signIn,storage,owner:prefix()+'paper-owner',track(){},save(){},paused:false};
    launch();
  }
  function launch(){
    show('gate',false);
    document.body.classList.remove('locked');
    const script=document.createElement('script');
    script.onerror=()=>{
      document.body.classList.add('locked');
      show('gate',true);show('loading',true);show('retry-access',true);
      text('loading','Could not load the chart. Check your connection and retry.');
    };
    script.src='/app/app.js?v=depth';document.head.append(script);
  }
  function enter() {
    if (!user.id) {
      if(!new URLSearchParams(location.search).has('signin'))return preview();
      return switchTo(localStorage.getItem('wick-return')?'login':'signup');
    }
    if(location.search)history.replaceState(null,'','/app/');
    current = user.game;
    const draft = read(prefix()+'pending');
    if (draft && valid(draft.game)) {
      if (draft.revision !== user.revision && canonical(draft.game)!==canonical(user.game)) {
        current = draft.game;
        return pause('An unsynced game is on this device. Reloading will open the cloud version.');
      }
      current = pending = draft.game;
    }
    if (current && !valid(current)) throw new Error('Unable to open this save safely.');
    text('who',user.username); text('profile-name','@'+user.username);
    status('Saved to your account.');
    $('identity').onclick = () => $('profile').showModal();
    $('profile-close').onclick = () => $('profile').close();
    $('profile').onclose = () => { $('confirm-password').value = ''; };
    $('sync-now').onclick = () => save(current);
    $('signout').onclick = async () => {
      try {
        if (!await flush()) throw new Error('Save your changes before signing out.');
        active = false;
        await api('logout');
        localStorage.setItem('wick-end',user.id+':'+Date.now());
        location.reload();
      } catch (err) { active = true; text('manage-error',err.message); }
    };
    $('manage').onsubmit = async e => {
      e.preventDefault();
      if (!$('confirm-password').value || !confirm('Delete @'+user.username+' and its saved game permanently?')) return;
      try {
        await api('delete',{id:user.id,password:$('confirm-password').value});
        active = false;
        for (const k of Object.keys(localStorage)) if (k.startsWith(prefix())) localStorage.removeItem(k);
        localStorage.setItem('wick-end',user.id+':'+Date.now());
        location.reload();
      } catch (err) { text('manage-error',err.message); }
    };
    addEventListener('storage',e => {
      if (e.key==='wick-end' && e.newValue?.startsWith(user.id+':')) { active=false; location.reload(); }
    });
    addEventListener('online',flush);
    setInterval(() => { if (active && pending && !paused && navigator.onLine) flush(); },30000);
    addEventListener('pageshow',e => {if(e.persisted) location.reload();});
    active = true;
    window.Wick = {storage, owner:prefix()+'paper-owner', game:current, save, flush,
      get paused(){return paused||!active;}, track(game){current=game;}, pending:!!pending};
    $('access').reset();
    launch();
  }
  $('retry-access').onclick = () => location.reload();
  (async () => {
    try {
      try { localStorage.setItem('wick-storage','1'); } catch { if(location.search)throw Error('Storage unavailable'); }
      user = await api('session').catch(e=>{ if(location.search)throw e; return {}; });
      enter();
    } catch {
      text('loading','Couldn’t open your account. Check your connection and allow cookies and local storage.');
      show('retry-access',true);
    }
  })();
})();
