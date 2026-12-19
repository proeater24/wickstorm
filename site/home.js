const picker=document.getElementById('picker');
// The download page: which device you have, what can be downloaded right now, installing on phones, and the live strip of candles.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const el = (tag, props, text) => Object.assign(document.createElement(tag), props, text ? { textContent: text } : {});

  // ---- Which device is this? ----

  function device(ua = navigator.userAgent, touch = navigator.maxTouchPoints) {
    if (/CrOS/.test(ua)) return 'chromebook';
    if (/Android/.test(ua)) return 'android';
    if (/iPhone|iPod/.test(ua)) return 'iphone';
    if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return 'ipad'; // iPads say they're Macs
    if (/Macintosh/.test(ua)) return 'mac';
    if (/Windows/.test(ua)) return 'windows';
    if (/Linux|X11/.test(ua)) return 'linux';
    return 'other';
  }
  const NAMES = { windows: 'Windows', mac: 'Mac', linux: 'Linux', chromebook: 'Chromebook', android: 'Android', iphone: 'iPhone', ipad: 'iPad' };
  const mine = device();

  // ---- Downloads ----

  const size = bytes => `${Math.round(bytes / 1e6)} MB`;
  const FOR = { windows: 'Windows 10 or 11', macArm: 'macOS 13 or newer', macIntel: 'macOS 13 or newer', linux: '64-bit Linux' };
  let ready = { version: null, files: {} };

  function showDownloads() {
    for (const spot of document.querySelectorAll('[data-file]')) {
      const key = spot.dataset.file;
      const file = ready.files[key];
      spot.replaceChildren(file ? el('a', { className: 'button', href: file.url, ariaLabel: `Download for ${spot.dataset.name}` }, 'Download') : el('span', { className: 'soon' }, 'Coming soon'));
      $(`about-${key}`).textContent = file ? `Version ${ready.version}, ${size(file.size)}` : 'Not ready yet';
    }
  }

  async function mainButton() {
    const spot = $('main'), note = $('main-note');
    const big = (props, text) => spot.replaceChildren(el('a', { className: 'button big', ...props }, text));
    if (mine === 'iphone' || mine === 'ipad') {
      big({ href: '#iphone' }, `Put it on your ${NAMES[mine]}`);
      note.textContent = 'Free. Takes a few taps in Safari, no App Store needed.';
    } else if (mine === 'android' || mine === 'chromebook') {
      spot.replaceChildren(installButton('big', `Install on ${mine === 'android' ? 'Android' : 'your Chromebook'}`));
      note.textContent = 'Free. Installs from your browser in a few seconds.';
    } else {
      let key = mine === 'mac' ? 'macArm' : mine;
      if (mine === 'mac') { // only Chrome and Edge can tell which chip a Mac has
        const { architecture } = await navigator.userAgentData?.getHighEntropyValues(['architecture']).catch(() => ({})) ?? {};
        if (architecture === 'x86') key = 'macIntel';
        else if (architecture !== 'arm' && (ready.files.macArm || ready.files.macIntel)) {
          big({ href: '#downloads' }, 'Download for Mac');
          note.textContent = 'Choose Apple chip or Intel below. Check your chip in the Apple menu under About This Mac.';
          return;
        }
      }
      const file = ready.files[key];
      if (file) {
        big({ href: file.url }, `Download for ${NAMES[mine]}`);
        const chip = { macArm: ', for Apple chips', macIntel: ', for Intel Macs' }[key] ?? '';
        note.replaceChildren(`Free. Version ${ready.version}, ${size(file.size)}, ${FOR[key]}${chip}. `, el('a', { href: '#downloads' }, mine === 'mac' ? 'Other Macs and devices' : 'Other devices'));
      } else {
        big({ href: '/app/' }, 'Use in browser');
        note.replaceChildren(NAMES[mine] ? `Free. The ${NAMES[mine]} app is coming soon. ` : 'Free. ', el('a', { href: '#downloads' }, 'All devices'));
      }
    }
  }

  async function load() {
    try {
      const reply = await fetch('/api/downloads', { signal: AbortSignal.timeout(6000) });
      const found = await reply.json();
      if (reply.ok && found.version && found.files) ready = found;
    } catch { /* then everything says Coming soon, and the browser version still works */ }
    showDownloads();
    if(picker.open)renderOptions();
    mainButton();
  }

  // ---- Installing from the browser, on Android and Chromebook ----

  let offer = null; // the browser's own install question, once it's ready to ask
  addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    offer = event;
  });
  addEventListener('appinstalled', () => { $('install-note').textContent = 'Installed. Look for the green Wickstorm icon with your other apps.'; });
  function installButton(look, text) {
    const b = el('button', { type: 'button', className: `button ${look}` }, text);
    b.addEventListener('click', async () => {
      if (offer) {
        const asking = offer;
        offer = null; // a browser only lets us ask once
        try {
          await asking.prompt();
          if ((await asking.userChoice).outcome === 'accepted') return;
        } catch {
          // An expired install offer can reject. Keep the manual steps available.
        }
      }
      $('android').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      $('install-note').textContent = "If your browser didn't ask, follow these steps.";
    });
    return b;
  }
  // On other devices the row keeps its link to the steps: installing there would put it on the wrong device.
  if (mine === 'android' || mine === 'chromebook') document.querySelector(`[data-device="${mine}"] [data-install]`).replaceChildren(installButton('', 'Install'));

  // ---- The strip of candles: the real Wickstorm market, right now ----

  function strip() {
    const canvas = $('strip');
    const world = new Market.World();
    const coin = world.byId.SOL;
    coin.startFlow(Math.floor(Date.now()/250)/4);
    async function refresh(){
      if(document.hidden || scrollY>=900)return;
      try{
        const r=await fetch('/api/flow',{signal:AbortSignal.timeout(4000)});
        if(r.ok)world.syncPlayers((await r.json()).rows);
      }catch{ /* Keep the simulated bot market visible offline. */ }
    }
    refresh();
    setInterval(refresh,6000);
    const draw = () => {
      const w = canvas.clientWidth, h = canvas.clientHeight, sharp = Math.min(devicePixelRatio, 2);
      if (w < 100) return; // not laid out yet, the observer below draws it later
      if (canvas.width !== Math.round(w * sharp)) {
        canvas.width = Math.round(w * sharp);
        canvas.height = Math.round(h * sharp);
      }
      const gap = w < 700 ? 9 : 13, body = gap - 4;
      world.moveTo(Date.now() / 1000);
      const bars = coin.candles(60, Math.floor(w / gap) - 1);
      const top = Math.max(...bars.map(b => b.h)), low = Math.min(...bars.map(b => b.l));
      const y = p => 6 + (top - p) / (top - low || 1) * (h - 12);
      const c = canvas.getContext('2d');
      c.setTransform(sharp, 0, 0, sharp, 0, 0);
      c.clearRect(0, 0, w, h);
      bars.forEach((b, i) => {
        const x = i * gap + 4;
        c.fillStyle = b.c >= b.o ? '#0fb57f' : '#f23b50';
        c.fillRect(x + body / 2 - .5, y(b.h), 1, y(b.l) - y(b.h));
        c.fillRect(x, Math.min(y(b.o), y(b.c)), body, Math.max(1, Math.abs(y(b.o) - y(b.c))));
      });
      const last = bars.at(-1), hour = bars.at(-61) ?? bars[0];
      const pct = (last.c / hour.o - 1) * 100;
      $('strip-now').textContent = `${pct < 0 ? '−' : '+'}${Math.abs(pct).toFixed(1)}%`;
      $('strip-now').className = pct < 0 ? 'down' : 'up';
      $('strip-time').textContent = bars.length > 60 ? 'in the last hour' : `in the last ${bars.length} minutes`;
    };
    new ResizeObserver(draw).observe(canvas);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setInterval(() => { if (!document.hidden && scrollY < 900) draw(); }, 1000);
  }

  load();
  strip();
  if (NAMES[mine]) document.querySelectorAll(`[data-device~="${mine}"]`).forEach(row => row.classList.add('mine'));
})();


function renderOptions(){
  const options=document.getElementById('options');options.replaceChildren();
  for(const item of document.querySelectorAll('#downloads [data-device]')){
    const link=document.createElement('button');
    const label=document.createElement('b'),sub=document.createElement('small');
    label.textContent=item.querySelector('h3').textContent;
    const action=item.querySelector('.get a,.get button');
    sub.textContent=action?item.querySelector('.about').textContent:item.querySelector('.get').textContent;
    link.append(label,sub);link.disabled=!action;
    link.onclick=()=>{picker.close();action.click()};options.append(link);
  }
}
document.querySelector('.device-toggle').onclick=()=>{renderOptions();picker.showModal();
};
picker.onclick=e=>{if(e.target===picker)picker.close()};
