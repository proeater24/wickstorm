(() => {
  'use strict';

  const { World, TICK, slot, oldAsset } = window.Market;
  const A = window.Account;
  const LC = window.LightweightCharts;
  const $ = id => document.getElementById(id);
  const all = selector => [...document.querySelectorAll(selector)];
  // Everyone's market runs on the clock of the website, because a phone or PC can be minutes off.
  const SITE = 'https://wickstorm.vercel.app';

  let ahead = 0;
  const nowSec = () => Date.now() / 1000 + ahead;
  async function setClock() {
    try {
      const asked = Date.now();
      const reply = await fetch(`${SITE}/api/time`, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
      const { now } = await reply.json();
      if (now > 0) ahead = (now - (asked + Date.now()) / 2) / 1000;
      return now > 0;
    } catch { /* offline: the device's own clock is close enough */ }
  }

  if (!LC) {
    $('name').textContent = "The chart couldn't load. Check your internet connection, then reload the page.";
    return;
  }

  // ---- Small helpers ----

  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else if (key === 'class') node.className = value;
      else node.setAttribute(key, value);
    }
    node.append(...children.filter(c => c != null));
    return node;
  }
  // Only touches the page when something changed, because this runs several times a second.
  const put = (node, text, cls) => {
    if (node.textContent !== text) node.textContent = text;
    if (cls !== undefined && node.className !== cls) node.className = cls;
  };
  const currency = () => A.MONEY[view.money];
  const written = (sign, n, d) => `${n < 0 ? '−' : ''}${sign}${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
  // Everything inside the app is in dollars. These turn it into the currency you picked.
  const money = (dollars, d = 2) => written(currency().sign, A.fromDollars(dollars, view.money), d);
  const signed = n => (n < 0 ? '' : '+') + money(n);
  // Messages from the account are in dollars too.
  const inMoney = text => text.replace(/\$(\d[\d,]*(?:\.\d+)?)/g, (_, n) => money(Number(n.replace(/,/g, ''))));
  // Prices. The Currencies group stays in dollars, or the pound would always cost £1.
  const priceIn = a => (a.group === 'Currencies' ? 'USD' : view.money);
  const quoted = (a, dollars) => A.fromDollars(dollars, priceIn(a));
  const pct = n => `${n < 0 ? '−' : '+'}${Math.abs(n).toFixed(2)}%`;
  const tone = n => (n < 0 ? 'down' : 'up');
  const at = (a, n) => written(A.MONEY[priceIn(a)].sign, quoted(a, n), a.decimals);
  const roughly = (a, n) => written(A.MONEY[priceIn(a)].sign, quoted(a, n), quoted(a, n) >= 1000 ? 0 : a.decimals); // for sentences, where cents only distract
  const clock = t => new Date(t * 1000).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  // The same line decides the layout in style.css.
  const phone = matchMedia('(max-width: 780px), (max-height: 480px)');
  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const number = input => {
    const text = input.value.replace(/[$£€,%\s]/g, '');
    if (!text) return null;
    return /^\d*\.?\d+$|^\d+\.$/.test(text) ? Number(text) : NaN;
  };

  const times = lev => (lev > 1 ? ` ${+lev.toFixed(1)}×` : '');

  let toastTimer;
  function toast(text) {
    $('toast').textContent = text;
    $('toast').classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').classList.remove('show'), 5000);
  }

  // ---- Account state and the shared market ----

  if (!window.Wick) return;
  const store = Wick.storage;
  const me = Math.random().toString(36).slice(2);
  const world = new World();
  let acc;
  let running = false;
  const asset = id => world.byId[id];
  let flowStamp=0, refreshing=false, dirty=false;
  async function refreshFlow(fresh=false){
    if(refreshing){dirty ||= fresh;return;}
    refreshing=true;
    try{
      const url='/api/flow'+(fresh?'?after='+Date.now():'');
      const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(3500)});
      if(!r.ok)return;
      const data=await r.json();
      if(Array.isArray(data.rows)&&data.time>flowStamp){
        world.syncPlayers(data.rows);
        flowStamp=data.time;
      }
    }catch{ /* Keep the local market running during a network interruption. */ }
    finally{
      refreshing=false;
      if(dirty){dirty=false;refreshFlow(true);}
    }
  }
  function activate(a,t=world.now){
    if(!a.flow){a.startFlow(t);a.moveTo(t);}
  }
  function warmMarkets(){
    const next=world.assets.find(a=>!a.flow);
    if(!next||!running)return;
    activate(next);
    setTimeout(warmMarkets,30);
  }
  const known = id => asset(id)?.id === id;
  const priceOf = id => A.exitPrice(acc.positions[id], asset(id)); // what your open trade brings if you close it now

  function read(key) {
    const text = store.getItem(key);
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      store.setItem(`${key}-damaged`, text);
      return null;
    }
  }
  function saveAccount() {
    if (!running) return;
    acc.seen = world.now;
    try {
      Wick.track(acc);
    } catch {
      toast("Your browser isn't letting the app save. Your account will be lost when you close it.");
    }
  }
  // ---- What you're looking at ----

  const kept = read('paper-view');
  const view = { sym: 'BTC', size: 60, look: 'candles', averages: false, lev: 1, group: 'All', order: 'usual', tab: 'open', money: 'GBP', folded: false, ...kept };
  if (!A.MONEY[view.money]) view.money = 'GBP';
  if (!asset(view.sym)) view.sym = 'BTC';
  const remember = () => store.setItem('paper-view', JSON.stringify(view));
  let side = 'buy';
  let when = 'now';
  let adding = false; // the order form is folded away while you have a trade open here
  const press = (selector, key, value) => all(selector).forEach(b => b.setAttribute('aria-pressed', b.dataset[key] === String(value)));

  // ---- Chart ----

  const UP = css('--up');
  const DOWN = css('--down');
  const zone = -new Date().getTimezoneOffset() * 60;
  const shown = t => (view.size < 86400 ? t + zone : t); // days and weeks are dates, so they don't shift with the time zone
  const ROOM = 5; // empty candles on the right
  const chartLook = {
    autoSize: true,
    layout: { background: { color: 'transparent' }, textColor: css('--soft'), fontFamily: 'Archivo, system-ui, sans-serif', fontSize: 12, attributionLogo: false }, // the link to TradingView is under Chart style
   
    grid: { vertLines: { color: css('--grid') }, horzLines: { color: css('--grid') } },
    rightPriceScale: { borderVisible: false },
    timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: ROOM, minBarSpacing: .3 },
    crosshair: { mode: LC.CrosshairMode.Normal, vertLine: { color: '#5b6671', labelBackgroundColor: css('--on') }, horzLine: { color: '#5b6671', labelBackgroundColor: css('--on') } },
    handleScroll: { vertTouchDrag: false },
    handleScale: { pinch:false, axisPressedMouseMove: { time: true, price: false } }, // stretching by the prices is done below, so the chart keeps following the price
  };
  const chart = LC.createChart($('chart'), chartLook);
  const plain = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false };
  const volume = chart.addHistogramSeries({ ...plain, color: css('--volume'), priceScaleId: 'volume', priceFormat: { type: 'volume' } });
  chart.priceScale('volume').applyOptions({ scaleMargins: { top: .86, bottom: 0 } });
  chart.priceScale('right').applyOptions({ scaleMargins: { top: .08, bottom: .18 } });
  const candles = chart.addCandlestickSeries({
    upColor: css('--candle-up'), wickUpColor: css('--candle-up'), downColor: css('--candle-down'), wickDownColor: css('--candle-down'), borderVisible: false, priceLineWidth: 1,
  });
  const line = chart.addAreaSeries({ lineWidth: 2 });
  const fast = chart.addLineSeries({ ...plain, lineWidth: 1, color: css('--fast') });
  const slow = chart.addLineSeries({ ...plain, lineWidth: 1, color: css('--slow') });

  const SIZES = { 60: '1m', 300: '5m', 900: '15m', 3600: '1h', 86400: '1D' };
  if (!Object.hasOwn(SIZES, view.size)) view.size = ({ 1800: 900, 14400: 3600, 604800: 86400 })[view.size] ?? 60;
  const howMany = size => (phone.matches ? { 604800: 415 }[size] ?? 500 : { 86400: 2900, 604800: 415 }[size] ?? 1500); // days and weeks go back 8 years
  let list = [];
  const mean = (end, n) => {
    if (end < n - 1) return null;
    let sum = 0;
    for (let i = end - n + 1; i <= end; i++) sum += list[i].c;
    return sum / n;
  };
  const inView = v => (v == null ? v : quoted(asset(view.sym), v)); // the chart is drawn in your currency
  const bar = b => ({ ...dot(b, b.v), color: css(b.c < b.o ? '--volume-down' : '--volume-up') });
  const dot = (b, value) => (value == null ? { time: shown(b.t) } : { time: shown(b.t), value });
  const candle = b => ({ time: shown(b.t), open: inView(b.o), high: inView(b.h), low: inView(b.l), close: inView(b.c) });

  function drawChart() {
    const a = asset(view.sym);
    if (moved && list.length) thick = barWidth(); // a new market keeps the size you gave the bars
    lift = 0;
    list = a.candles(view.size, howMany(view.size));
    close = list.at(-1).c;
    const decimals = inView(a.price) >= 1000 ? 0 : a.decimals; // cents only fill up the side of the chart
    const { sign } = A.MONEY[priceIn(a)];
    const priceFormat = { type: 'custom', minMove: 10 ** -decimals, formatter: p => written(sign, p, decimals) };
    candles.applyOptions({ priceFormat });
    line.applyOptions({ priceFormat });
    candles.setData(list.map(candle));
    line.setData(list.map(b => dot(b, inView(b.c))));
    volume.setData(list.map(bar));
    fast.setData(list.map((b, i) => dot(b, inView(mean(i, 20)))));
    slow.setData(list.map((b, i) => dot(b, inView(mean(i, 50)))));
    chart.timeScale().applyOptions({ secondsVisible: view.size < 60, timeVisible: view.size < 86400 });
    drawLines();
    drawMarks();
    showNow();
  }

  let moved = false; // you scrolled or zoomed the chart yourself
  let thick = null; // pixels per candle, once you changed it
  let tall = 1; // how far you stretched the bars upwards
  let lift = 0; // how far you dragged a stretched chart up or down, in price
  const usual = () => (phone.matches ? 8 : 9);
  const barWidth = () => {
    const r=chart.timeScale().getVisibleLogicalRange();
    return r && r.to>r.from && chart.timeScale().width() ? chart.timeScale().width()/(r.to-r.from) : usual();
  };
  function showNow() {
    moved = false;
    const width = chart.timeScale().width() || $('chart').clientWidth;
    if(!width || !list.length)return;
    const fit = Math.max(12,Math.min(list.length,width/(thick || usual())));
    chart.priceScale('right').applyOptions({ autoScale: true });
    chart.timeScale().setVisibleLogicalRange({ from: list.length + ROOM - fit, to: list.length + ROOM });
    lineColor();
  }
  const refit = () => {
    chart.priceScale('right').applyOptions({ autoScale: true }); // makes the chart ask stretched() again
    offerReset();
  };
  function offerReset() {
    const range = chart.timeScale().getVisibleLogicalRange();
    $('to-now').hidden = !range || (range.to >= list.length - 1 && tall === 1 && Math.abs(barWidth() / usual() - 1) < .1);
  }
  function resetChart() {
    thick = null;
    tall = 1;
    lift = 0;
    showNow();
    refit();
  }
  function stretch(by) {
    moved = true;
    tall = Math.max(.25, Math.min(30, tall * by));
    if (Math.abs(tall - 1) < .02) tall = 1;
    if (tall <= 1) lift = 0;
    refit();
  }
  // Grows the bars from the newest price, so that one stays where it is. In older parts they grow from the middle.
  function stretched(info) {
    if (!info?.priceRange || (tall === 1 && !lift)) return info;
    const { minValue: min, maxValue: max } = info.priceRange;
    const atNow = chart.timeScale().getVisibleLogicalRange()?.to >= list.length - 1;
    const still = atNow ? Math.max(min, Math.min(max, inView(list.at(-1).c))) : (min + max) / 2;
    return { ...info, priceRange: { minValue: still - (still - min) / tall + lift, maxValue: still + (max - still) / tall + lift } };
  }
  // Drag the prices to stretch, or the chart itself to look higher or lower once it's stretched.
  function listenToChart() {
    const box = $('chart');
    const onPrices = e => {
      const b = box.getBoundingClientRect();
      return e.clientX - b.left > chart.timeScale().width() && e.clientY - b.top < b.height - chart.timeScale().height();
    };
    let drag = null;
    const fingers = new Set();
    let pinch=null,pan=null;
    // Work in chart-local CSS pixels, including after rotation or downscaling.
    function point(t){
      const b=box.getBoundingClientRect(), turn=Number(document.documentElement.dataset.turn);
      if(turn===-90)return {x:(b.bottom-t.clientY)*box.clientWidth/b.height,y:(t.clientX-b.left)*box.clientHeight/b.width};
      if(turn===90)return {x:(t.clientY-b.top)*box.clientWidth/b.height,y:(b.right-t.clientX)*box.clientHeight/b.width};
      return {x:t.clientX-b.left,y:t.clientY-b.top};
    }
    const measure=e=>{
      const a=point(e.touches[0]),b=point(e.touches[1]);
      const w=chart.timeScale().width();
      const center=(a.x+b.x)/(2*w);
      return {distance:Math.max(12,Math.hypot(a.x-b.x,a.y-b.y)),x:Math.max(0,Math.min(1,center))};
    };
    function gesture(e){
      if(document.documentElement.classList.contains('sideways')){
        // The chart library assumes horizontal screen X. Own touch scrolling here
        // so the chart does not also scroll along the unrotated screen axis.
        e.stopPropagation();
        if(e.cancelable)e.preventDefault();
        if(e.touches.length===1){
          pinch=null;
          const scale=chart.timeScale(), r=scale.getVisibleLogicalRange(), w=scale.width();
          if(!r||!w)return;
          const p=point(e.touches[0]);
          if(e.type==='touchstart'||!pan){
            pan={x:p.x,y:p.y,span:r.to-r.from,to:r.to,price:p.x>w};
            return;
          }
          if(pan.price){
            stretch(Math.exp((pan.y-p.y)/140));pan.y=p.y;return;
          }
          const to=Math.min(list.length+ROOM,Math.max(pan.span-1,pan.to+(pan.x-p.x)*pan.span/w));
          moved=true;
          scale.setVisibleLogicalRange({from:to-pan.span,to});
          return;
        }
      }
      pan=null;
      if(e.touches.length!==2){pinch=null;return;}
      if(e.cancelable)e.preventDefault();
      drag=null;
      const scale=chart.timeScale(),range=scale.getVisibleLogicalRange();
      if(!range||!scale.width())return;
      const {x,distance}=measure(e);
      if(!pinch){
        const span=range.to-range.from;
        pinch={span,distance,anchor:range.from+x*span,live:range.to>=list.length-1};
        return;
      }
      const span=Math.max(12,Math.min(list.length,pinch.span*pinch.distance/distance));
      const to=Math.min(list.length+ROOM,Math.max(pinch.live ? list.length+Math.min(ROOM,span*.15) : span-1,pinch.anchor+(1-x)*span));
      moved=true;
      scale.setVisibleLogicalRange({from:to-span,to});
    }
    for(const type of ['touchstart','touchmove'])box.addEventListener(type,gesture,{capture:true,passive:false});
    for(const type of ['touchend','touchcancel'])box.addEventListener(type,e=>{
      pinch=null;pan=null;drag=null;
      if(document.documentElement.classList.contains('sideways'))e.stopPropagation();
    },{capture:true});
    addEventListener('orientationchange',()=>{pinch=null;pan=null;drag=null;fingers.clear();});
    for(const type of ['gesturestart','gesturechange'])box.addEventListener(type,e=>e.preventDefault(),{passive:false});

    box.addEventListener('pointerdown', e => {
      if(e.pointerType==="touch"){drag=null;return;}
      fingers.add(e.pointerId);
      drag = fingers.size > 1 ? null : { y: e.clientY, prices: onPrices(e) }; // two fingers zoom
    });
    addEventListener('pointermove', e => {
      if (!drag) return;
      const down = e.clientY - drag.y;
      drag.y = e.clientY;
      if (!down) return;
      if (drag.prices) stretch(Math.exp(-down / 140));
      else if (tall > 1) {
        const series = view.look === 'line' ? line : candles;
        lift += series.coordinateToPrice(0) - series.coordinateToPrice(down);
        refit();
      }
    });
    for (const kind of ['pointerup', 'pointercancel']) addEventListener(kind, e => { fingers.delete(e.pointerId); drag = null; });
    box.addEventListener('wheel', e => {
      if (!onPrices(e)) return;
      e.preventDefault();
      e.stopPropagation();
      stretch(Math.exp(-Math.sign(e.deltaY) * .15));
    }, { capture: true, passive: false });
    box.addEventListener('dblclick', e => { if (onPrices(e)) resetChart(); });
  }
  // Keeps the right side where it is, so you zoom in on the newest candles you see.
  function zoom(by) {
    const range=chart.timeScale().getVisibleLogicalRange();
    if(!range)return;
    const span=Math.max(12,Math.min(list.length,(range.to-range.from)*by));
    const to=Math.min(list.length+ROOM,Math.max(span-1,range.to));
    moved=true;
    chart.timeScale().setVisibleLogicalRange({from:to-span,to});
  }
  // The line is green when the price rose over what you see, and red when it fell.
  let lineTone;
  function lineColor() {
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range || !list.length) return;
    const first = list[Math.max(0, Math.min(list.length - 1, Math.ceil(range.from)))];
    const last = list[Math.max(0, Math.min(list.length - 1, Math.floor(range.to)))];
    const color = css(last.c < first.c ? '--candle-down' : '--candle-up');
    if (color !== lineTone) line.applyOptions({ lineColor: color, priceLineColor: color, topColor: `${color}38`, bottomColor: `${color}00` });
    lineTone = color;
  }
  for (const kind of ['pointerdown', 'touchstart', 'wheel']) $('chart').addEventListener(kind, () => { moved = true; }, { passive: true });
  new ResizeObserver(() => requestAnimationFrame(() => { if (list.length && !moved) showNow(); })).observe($('chart'));
  chart.timeScale().subscribeVisibleLogicalRangeChange(range => { if (range && list.length) requestAnimationFrame(offerReset); lineColor(); }); // a frame later, when a resize has settled

  function growChart() {
    const a = asset(view.sym);
    const fresh = a.candles(view.size, 3);
    if (fresh[0].t > list.at(-1).t) return drawChart(); // away too long to add bars one by one
    for (const b of fresh) {
      const last = list.at(-1);
      if (b.t < last.t) continue;
      if (b.t === last.t) list[list.length - 1] = { ...b, h: Math.max(b.h, last.h), l: Math.min(b.l, last.l) };
      else list.push(b);
      const i = list.length - 1;
      if (b.t !== last.t) close = b.o;
      candles.update(candle(list[i]));
      line.update(dot(b, inView(b.c)));
      volume.update(bar(b));
      fast.update(dot(b, inView(mean(i, 20))));
      slow.update(dot(b, inView(mean(i, 50))));
    }
    if (!calm.matches) drawLast();
    lineColor();
    clearLabel();
  }

  // New prices come a few times a second. In between, the last candle glides to the new price instead of jumping.
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let close = 0;
  function drawLast() {
    const b = list.at(-1);
    candles.update(candle({ ...b, c: close }));
    line.update(dot(b, inView(close)));
  }
  function glide() {
    const b = list.at(-1);
    if (b && !calm.matches && Math.abs(b.c - close) > b.c * 2e-6) {
      close += (b.c - close) * .18;
      drawLast();
    }
    requestAnimationFrame(glide);
  }

  function applyLook() {
    const isLine = view.look === 'line';
    candles.applyOptions({ visible: !isLine });
    line.applyOptions({ visible: isLine });
    fast.applyOptions({ visible: view.averages });
    slow.applyOptions({ visible: view.averages });
    $('averages').setAttribute('aria-pressed', view.averages);
    press('[data-look]', 'look', view.look);
    press('[data-size]', 'size', view.size);
  }

  let hover = null;
  chart.subscribeCrosshairMove(p => { hover = p.time ?? null; readout(); });
  function readout() {
    const i = hover === null ? list.length - 1 : list.findIndex(b => shown(b.t) === hover);
    const b = list[i];
    if (!b) return;
    const a = asset(view.sym);
    const change = (b.c / (list[i - 1]?.c ?? b.o) - 1) * 100;
    const color = tone(b.c - b.o);
    const parts = [['Open', b.o], ['High', b.h], ['Low', b.l], ['Close', b.c]].map(([name, v]) => el('span', {}, phone.matches ? `${name[0]} ` : `${name} `, el('b', { class: color }, (phone.matches ? roughly : at)(a, v))));
    parts.push(el('b', { class: tone(change) }, pct(change)));
    if (view.averages) {
      for (const [n, color] of [[20, '--fast'], [50, '--slow']]) {
        const v = mean(i, n);
        if (v != null) parts.push(el('span', { class: 'key', style: `--key: var(${color})` }, `${n}-candle average ${at(a, v)}`));
      }
    }
    $('readout').replaceChildren(...parts);
  }

  // The line where you start to profit, your stop and target, and waiting orders.
  let drawn = [];
  let even = null;
  // Zooms out a little when that line is just off the screen, so you see how far you have to go. even is in the chart's currency.
  const keepEven = original => {
    const info = original();
    if (!info?.priceRange || even === null) return info;
    const { minValue: min, maxValue: max } = info.priceRange;
    const reach = (max - min) * .8;
    if (even > max + reach || even < min - reach) return info;
    return { ...info, priceRange: { minValue: Math.min(min, even), maxValue: Math.max(max, even) } };
  };
  for (const s of [candles, line]) s.applyOptions({ autoscaleInfoProvider: original => stretched(keepEven(original)) });
  function drawLines() {
    for (const [series, l] of drawn) series.removePriceLine(l);
    drawn = [];
    aside = false;
    const p = acc.positions[view.sym];
    const a = asset(view.sym);
    even = p ? inView(A.breakEven(p, a)) : null;
    const keys = [];
    // The names stand in the bar above the chart, next to the same color, so no text covers the candles.
    const add = (price, color, name, style = LC.LineStyle.Dashed) => {
      for (const s of [candles, line]) drawn.push([s, s.createPriceLine({ price: inView(price), color, title: '', lineWidth: 1, lineStyle: style, axisLabelVisible: true })]);
      keys.push(el('span', { class: 'key', style: `--key: ${color}` }, `${name} ${roughly(a, price)}`));
    };
    if (p) {
      add(A.breakEven(p, a), css('--entry'), p.qty > 0 ? 'Profit above' : 'Profit below', LC.LineStyle.Solid);
      if (p.stop != null) add(p.stop, DOWN, 'Stop loss');
      if (p.target != null) add(p.target, UP, 'Take profit');
      if (p.lev > 1) add(A.wipeout(p), '#ff9f43', 'Out of money', LC.LineStyle.Dotted);
    }
    for (const o of acc.orders) if (o.sym === view.sym) add(o.limit, '#f2c14b', o.buying ? 'Buy at' : 'Short at');
    $('pill-keys').replaceChildren(...keys);
    $('pill').hidden = !keys.length;
    for (const id of ['pill-size', 'pill-gain', 'pill-close']) $(id).hidden = !p;
  }

  // The price now matters most, so your blue label steps aside when the two would cover each other. Its line stays.
  let aside = false;
  function clearLabel() {
    const series = view.look === 'line' ? line : candles;
    const hide = even !== null && Math.abs(series.priceToCoordinate(even) - series.priceToCoordinate(inView(list.at(-1).c))) < 20;
    if (hide === aside) return;
    aside = hide;
    for (const [, l] of drawn.slice(0, 2)) l.applyOptions({ axisLabelVisible: !hide });
  }

  function drawMarks() {
    const from = list[0].t;
    const marks = acc.log
      .filter(e => e.sym === view.sym && e.kind !== 'cancelled' && e.t >= from)
      .slice(0, 2) // older ones only clutter the chart
      .map(e => {
        const up = e.kind === 'buy' || (e.kind === 'close' && e.short);
        return { time: shown(slot(e.t, view.size)), position: up ? 'belowBar' : 'aboveBar', shape: up ? 'arrowUp' : 'arrowDown', color: '#ffffff', text: { buy: 'Buy', short: 'Short', close: 'Close' }[e.kind] };
      })
      .reverse();
    candles.setMarkers(marks);
    line.setMarkers(marks);
  }

  // ---- Markets list ----

  const GROUPS = ['All', 'Favourites', 'Crypto', 'Stocks', 'Commodities', 'Currencies'];
  const rows = new Map();
  const disc = a => a.id.slice(0, a.id.length > 4 ? 1 : a.id.length > 3 ? 2 : 3);
  const dayMove = a => (a.price / a.priceAt(a.now - 86400) - 1) * 100;

  function spark(svgPath, a) {
    const values = Array.from({ length: 25 }, (_, i) => a.priceAt(a.now - (24 - i) * 3600));
    const min = Math.min(...values);
    const span = Math.max(...values) - min || 1;
    svgPath.setAttribute('d', values.map((v, i) => `${i ? 'L' : 'M'}${(i / (values.length - 1) * 44).toFixed(1)} ${(20 - (v - min) / span * 18).toFixed(1)}`).join(''));
  }

  function buildRows() {
    const ns = 'http://www.w3.org/2000/svg';
    for (const a of world.assets) {
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 44 22');
      svg.setAttribute('aria-hidden', 'true');
      const path = svg.appendChild(document.createElementNS(ns, 'path'));
      const last = el('span', { class: 'last' });
      const move = el('small');
      const button = el('button', { type: 'button', class: 'row', style: `--c: ${a.color}`, onclick: () => choose(a.id) },
        el('span', { class: 'disc', 'aria-hidden': 'true' }, disc(a)), el('span', {}, el('b', {}, a.id), el('small', {}, a.name)), svg, el('span', { class: 'num' }, last, move));
      const item = el('li', {}, button);
      rows.set(a.id, { item, button, last, move, svg, path, price: a.price });
      $('rows').append(item);
      spark(path, a);
    }
  }

  function filterRows() {
    const text = $('find').value.trim().toLowerCase();
    let shown = 0;
    for (const a of world.assets) {
      const hit = text ? `${a.id} ${a.name}`.toLowerCase().includes(text)
        : view.group === 'All' || (view.group === 'Favourites' ? acc.favourites.includes(a.id) || acc.positions[a.id] : a.group === view.group);
      const r = rows.get(a.id);
      r.item.hidden = !hit;
      r.button.setAttribute('aria-current', a.id === view.sym);
      if (hit) shown++;
    }
    $('no-rows').hidden = shown > 0;
    $('no-rows').textContent = text ? 'No market with that name. Try a coin or company.' : 'Tap the star next to a market to keep it here.';
    press('#groups button', 'group', text ? '' : view.group);
  }

  // Puts the list in the order you picked, based on the last 24 hours.
  function orderRows() {
    const dir = { best: -1, worst: 1 }[view.order];
    const moves = new Map(world.assets.map(a => [a, dayMove(a)]));
    const sorted = dir ? [...world.assets].sort((a, b) => dir * (moves.get(a) - moves.get(b))) : world.assets;
    $('rows').append(...sorted.map(a => rows.get(a.id).item));
  }

  // The strongest moves of the last two minutes, so you can spot a breakout while it runs.
  const LOOK_BACK = 120;
  const BIG_MOVE = 5; // percent
  const movers = Array.from({ length: 5 }, () => {
    const parts = { disc: el('span', { class: 'disc', 'aria-hidden': 'true' }), name: el('b'), move: el('strong') };
    const button = el('button', { type: 'button', class: 'mover', onclick: () => choose(button.dataset.sym) }, parts.disc, parts.name, parts.move);
    return { ...parts, button, item: el('li', { hidden: '' }, button) };
  });
  $('moving').append(...movers.map(m => m.item));
  function updateMoving() {
    const found = world.assets.map(a => ({ a, move: (a.price / a.priceAt(a.now - LOOK_BACK) - 1) * 100 }))
      .filter(x => Math.abs(x.move) >= BIG_MOVE).sort((x, y) => Math.abs(y.move) - Math.abs(x.move));
    movers.forEach((m, i) => {
      const hit = found[i];
      m.item.hidden = !hit;
      if (!hit) return;
      m.button.dataset.sym = hit.a.id;
      m.button.style.setProperty('--c', hit.a.color);
      put(m.disc, disc(hit.a));
      put(m.name, hit.a.name);
      put(m.move, `${pct(hit.move)} in 2 min`, tone(hit.move));
    });
    $('no-moving').hidden = found.length > 0;
    put($('nav-markets'), found.length ? `Markets (${found.length})` : 'Markets');
  }

  function updateRows() {
    for (const a of world.assets) {
      const r = rows.get(a.id);
      if (r.item.hidden) continue;
      const text = at(a, a.price);
      if (r.last.textContent !== text) {
        put(r.last, text, `last ${a.price >= r.price ? 'up' : 'down'}`);
        r.price = a.price;
      } else if (r.last.className !== 'last') r.last.className = 'last';
      const move = dayMove(a);
      put(r.move, pct(move), tone(move));
      r.svg.setAttribute('class', tone(move));
    }
  }

  // ---- Numbers that change all the time ----

  function updateNumbers() {
    const a = asset(view.sym);
    const move = dayMove(a);
    put($('price'), at(a, a.price));
    put($('change'), `${pct(move)} in 24 hours`, tone(move));
    document.title = `${at(a, a.price)} ${a.id}`;

    const value = A.equity(acc, priceOf);
    const gain = value - A.START;
    put($('equity'), money(value));
    put($('gain'), `${signed(gain)} (${pct(gain / A.START * 100)}) all time`);
    put($('free'), `${money(A.power(acc))} free to trade`);
    put($('top-equity'), money(value));
    put($('top-gain'), signed(gain), tone(gain));

    const p = acc.positions[a.id];
    const won = p ? A.profit(p, priceOf(a.id)) : 0;
    if (p) {
      $('mine').style.setProperty('--tone', won < 0 ? DOWN : UP);
      const stake = A.stake(p);
      put($('pill-size'), `${p.qty < 0 ? 'Short ' : ''}${money(stake, 0)}${times(p.lev)}`);
      put($('pill-gain'), `${signed(won)} (${pct(won / stake * 100)})`, tone(won));
      put($('mine-what'), `${p.qty < 0 ? 'Short' : 'Bought'} ${a.name}${times(p.lev)}`);
      put($('mine-gain'), signed(won));
      const need = A.breakEven(p, a);
      const go = need / a.price - 1;
      put($('mine-status'), won >= 0 ? `In profit. Close now and you get ${money(stake + won)} back.`
        : `Not in profit yet. The price must ${go > 0 ? 'rise' : 'fall'} ${Math.abs(go * 100).toFixed(2)}% to ${roughly(a, need)}.`);
      put($('mine-entry'), at(a, p.entry));
      const end = A.wipeout(p);
      put($('mine-end'), end === null ? 'Only at zero' : at(a, end));
      put($('mine-stake'), money(stake));
      put($('mine-worth'), money(Math.max(0, stake + won)));
    }
    for (const [id, cells] of openCells) {
      const q = acc.positions[id];
      if (!q) continue;
      const g = A.profit(q, priceOf(id));
      put(cells.now, at(asset(id), asset(id).price));
      put(cells.gain, `${signed(g)} (${pct(g / A.stake(q) * 100)})`, `n ${tone(g)}`);
    }
    updateSums();
  }

  function ticketValues() {
    return {
      dollars: A.toDollars(number($('amount')), view.money), stop: number($('stop')), target: number($('target')),
      limit: A.toDollars(number($('limit')), priceIn(asset(view.sym))),
    };
  }

  function updateSums() {
    const a = asset(view.sym);
    const buying = side === 'buy';
    const { dollars, stop, target, limit } = ticketValues();
    const free = A.power(acc);
    const { lev } = view;
    const held = acc.positions[a.id];
    let problem = '';
    if (held && held.qty > 0 !== buying) problem = `You already have a ${held.qty > 0 ? 'buy' : 'short'} open here. Close it first.`;
    else if (dollars === null) problem = 'Enter an amount.';
    else if ([dollars, stop, target].some(Number.isNaN)) problem = 'Use numbers only, like 500 or 2.5.';
    else if (dollars < 1) problem = `The smallest trade is ${money(1)}.`;
    else if (dollars > free + .005) problem = `You have ${money(free)} free to trade.`;
    else if (when === 'limit' && !(limit > 0)) problem = 'Enter the price you want to wait for.';
    const ok = dollars > 0 && !Number.isNaN(dollars);
    const price = when === 'limit' && limit > 0 ? limit : ok ? a.fillPrice(buying, dollars * lev) : a.price;
    const size = ok ? dollars * lev / (1 + a.fee) / price : 0;
    const risk = ok && stop > 0 ? Math.min(dollars, size * price * (stop / 100 + a.fee * 2 + a.spread)) : null;
    if (!problem && [stop,target].some(x=>x != null && !(x>0 && x<1000))) problem='Use percentages above 0 and below 1,000.';
    if (!problem && (buying ? stop : target) >= 100) problem='The lower exit must be less than 100% away.';
    if (!problem && when==='limit' && (buying ? limit>=a.price : limit<=a.price)) problem=buying?'Enter a limit below market.':'Enter a limit above market.';
    const direction=buying?1:-1;
    const trade={qty:size*direction,avg:price*(1+direction*a.fee),lev};
    const end=A.wipeout(trade);
    const exit=(x,sign)=>x>0?at(a,price*(1+sign*direction*x/100)):'Off';
    const action=buying?'Buy':'Sell short';
    const type=when==='limit'?'Limit':'Market';
    put($('sheet-title'),a.id+' · Paper order');
    put($('denom'),view.money);
    if(when==='limit')$('limit').placeholder='Price · '+priceIn(a);
    put($('available'),money(free)+' available');
    put($('ask'),at(a,a.fillPrice(true,ok?dollars*lev:0)));
    put($('bid'),at(a,a.fillPrice(false,ok?dollars*lev:0)));
    put($('extra-name'),'Stop loss / Take profit'+(stop>0||target>0?' · '+(stop||'—')+'% / '+(target||'—')+'%':''));
    const lines=[
      ['Est. quantity',size.toLocaleString('en-US',{maximumSignificantDigits:6})+' '+a.id],
      ['Exposure',money(size*price)],
      ['Entry fee',money(size*price*a.fee)],
      [risk===null?'Est. break-even':'Est. risk at stop',risk===null?(ok?at(a,A.breakEven(trade,a)):'—'):money(risk)]
    ];
    if ($('review').open && !pendingEntry) refreshExit?.();
    if ($('review').open && pendingEntry) {
      const stale=pendingEntry.sym!==a.id || pendingEntry.held!==held || pendingEntry.qty!==held?.qty;
      const warning=stale?'Position changed. Edit and review again.':problem;
      $('confirm-order').disabled=!!warning;
      showEstimate([[type+' · '+lev+'×',money(dollars)],[type==='Limit'?'Limit price':'Est. fill',at(a,price)],...lines,
        ['Stop loss',stop==null&&held?.stop?at(a,held.stop):exit(stop,-1)],
        ['Take profit',target==null&&held?.target?at(a,held.target):exit(target,1)],
        ...(stop>0 && target>0?[['Reward / risk before costs',(target/stop).toFixed(2)+' : 1']]:[]),
        ...(end==null||held?[]:[['Auto-close level',at(a,end)]])]);
      put($('disclosure'),warning||[type==='Limit'?'Triggers at your limit. Fill may differ.':'Prices move until confirmation.',held?'Estimates cover the addition. Exits apply to the whole position.':'',lev>1?'Leverage increases losses.':'',stop>0?'Gaps can increase risk.':''].join(' '));
    }
    const box = $('sums');
    if (!box.children.length) box.append(...lines.flatMap(() => [el('dt'), el('dd')]));
    lines.forEach(([name, text], i) => { put(box.children[i * 2], name); put(box.children[i * 2 + 1], text); });
    put($('problem'), problem);
    $('go').disabled = !!problem;
    $('go').dataset.sideColor = side;
    put($('go'), 'Review '+action.toLowerCase()+' · '+a.id);
  }

  function updateCrowd() {
    if(view.tab!=='crowd')return;
    const a = asset(view.sym);
    const c = a.crowd();
    const share = Math.round(c.buying * 100);
    put($('mood'), share > 58 ? `Mostly buying: ${share}% of the last minute's trades were buys.`
        : share < 42 ? `Mostly selling: ${100 - share}% of the last minute's trades were sells.`
          : `Evenly split: ${share}% of the last minute's trades were buys.`);
    $('balance').firstElementChild.style.width = `${share}%`;
    $('crowd-groups').replaceChildren(...c.groups.map(g => el('li', {}, g.label, el('span', {}, `${g.holding} of ${g.count} hold it`))));
    $('tape').replaceChildren(...c.tape.slice(big() === 'desk' ? -20 : -8).reverse().map(t => el('li', {},
      el('span', {}, t.name, ' ', el('small', {}, t.reason)),
      el('span', { class: t.buying ? 'up' : 'down' }, `${t.buying ? 'Buy' : 'Sell'} ${money(t.dollars, 0)} @ ${at(a,t.price)}`))));
    const players=(a.players||[]).filter(f=>f.t<=a.now && f.t>a.now-90);
    const book = a.book(big() === 'desk' ? 10 : 4,c.tape.concat(players));
    const impact=a.impactAt(a.now);
    put($('impact'), 'Price impact '+(impact>=0?'+':'')+((Math.exp(impact)-1)*100).toFixed(3)+'%');
    const recent=players.filter(f=>f.t>a.now-60);
    const value=recent.reduce((v,f)=>v+(f.buying?1:-1)*f.dollars,0);
    put($('player-flow'),nowSec()*1000-flowStamp>16000?'Player flow offline':'Players · 1m net '+(value===0?'—':signed(value)));
    const most = Math.max(...[...book.asks, ...book.bids].map(l => l.dollars));
    const level = cls => l => el('div', { class: cls, style: `--w: ${(l.dollars / most * 100).toFixed(0)}%` }, el('span', {}, at(a, l.price)), el('span', {}, money(l.dollars, 0)));
    $('book').replaceChildren(...book.asks.reverse().map(level('down')), el('p', {}, `Spread ${at(a, a.ask - a.bid)}`), ...book.bids.map(level('up')));
  }

  // ---- Parts that change when you do something ----

  function table(heads, body) {
    const cell = (tag, c) => (c instanceof Node && c.tagName === 'TD' ? c : el(tag, Array.isArray(c) ? { class: `n ${c[1] ?? ''}` } : {}, Array.isArray(c) ? c[0] : c));
    const named = (td, i) => { td.dataset.name = heads[i]; return td; }; // phones show each row as a card with these names
    return el('table', {}, el('thead', {}, el('tr', {}, ...heads.map(h => cell('th', h)))), el('tbody', {}, ...body.map(r => el('tr', {}, ...r.map((c, i) => named(cell('td', c), i))))));
  }
  const link = id => el('button', { type: 'button', class: 'link', onclick: () => choose(id) }, asset(id).name);
  const openCells = new Map();

  function renderOpen() {
    openCells.clear();
    const ids = Object.keys(acc.positions);
    const parts = [];
    if (ids.length) {
      parts.push(table(['Market', 'Type', ['Got in at'], ['Price now'], ['Stop loss'], ['Take profit'], ['Gain or loss'], ''], ids.map(id => {
        const p = acc.positions[id];
        const a = asset(id);
        const cells = { now: el('td', { class: 'n' }), gain: el('td', { class: 'n' }) };
        openCells.set(id, cells);
        return [link(id), (p.qty > 0 ? 'Buy' : 'Short') + times(p.lev), [at(a, p.entry)], cells.now, [p.stop == null ? 'Off' : at(a, p.stop)], [p.target == null ? 'Off' : at(a, p.target)], cells.gain,
          el('button', { type: 'button', class: 'quiet', onclick: () => closeTrade(id) }, 'Close')];
      })));
    } else {
      parts.push(el('div', { class: 'start' }, el('p', {}, 'No open trades.'),
        el('button', { type: 'button', class: 'quiet', onclick: () => attempt(() => { choose('BTC'); side='buy'; renderSide(); order(true); $('amount').focus(); }) }, 'Open Bitcoin ticket')));
    }
    if (acc.orders.length) {
      parts.push(el('h3', { class: 'gap' }, 'Waiting for a price'), table(['Market', 'Order', ['At price'], 'Placed', ''], acc.orders.map(o => [
        link(o.sym), `${o.buying ? 'Buy' : 'Short'} ${money(o.dollars)}${times(o.lev)}`, [at(asset(o.sym), o.limit)], clock(o.t),
        el('button', { type: 'button', class: 'quiet', onclick: () => { acc.orders = acc.orders.filter(x => x.id !== o.id); changed(); toast('Order cancelled.'); } }, 'Cancel'),
      ])));
    }
    $('open').replaceChildren(...parts);
    const count = ids.length + acc.orders.length;
    for (const id of ['tab-open', 'nav-mine']) put($(id), count ? `My trades (${count})` : 'My trades');
  }

  function renderHistory() {
    const names = { buy: 'Bought', short: 'Shorted', close: 'Closed', cancelled: 'Cancelled' };
    $('history').replaceChildren(acc.log.length
      ? table(['Time', 'What', 'Market', ['Amount'], ['Price'], ['Fee'], ['Gain or loss'], 'Why'], acc.log.slice(0, 150).map(e => [
        clock(e.t), names[e.kind] + times(e.lev), link(e.sym), [e.dollars ? money(e.dollars) : ''], [e.price ? at(asset(e.sym), e.price) : ''], [e.fee != null ? money(e.fee) : ''],
        e.pnl === undefined ? [''] : [`${signed(e.pnl)} (${pct(e.pct)})`, tone(e.pnl)], el('td', { class: 'why' }, inMoney(e.why))]))
      : el('p', { class: 'empty' }, 'Every trade you make is listed here, with its fee and result.'));
  }

  const curve = LC.createChart($('curve'), { ...chartLook, timeScale: { ...chartLook.timeScale, rightOffset: 2, minBarSpacing: .01 }, handleScroll: false, handleScale: false });
  const curveLine = curve.addBaselineSeries({
    lineWidth: 2, priceLineVisible: false, baseValue: { type: 'price', price: A.START },
    topLineColor: UP, topFillColor1: `${UP}30`, topFillColor2: `${UP}05`, bottomLineColor: DOWN, bottomFillColor1: `${DOWN}05`, bottomFillColor2: `${DOWN}30`,
  });
  new ResizeObserver(() => curve.timeScale().fitContent()).observe($('curve'));

  function renderScore() {
    const s = A.score(acc);
    const value = A.equity(acc, priceOf);
    put($('verdict'), s.closed < 5 ? `Close ${5 - s.closed} more ${s.closed === 4 ? 'trade' : 'trades'} to get a first verdict.`
      : s.avgWin < -s.avgLoss && s.winRate < .6 ? 'Your losses are bigger than your wins. Try a closer stop loss, and let winners run longer.'
        : s.withStop < .5 ? 'Most of your trades had no stop loss. Set one before you press the button.'
          : value > A.START ? `You're up after ${s.closed} closed trades. Keep going: a short good run can be luck.`
            : `You're down after ${s.closed} closed trades. Check the fees below, trading less often may help.`);
    const lines = [
      ['Closed trades', String(s.closed)], ['Trades won', s.closed ? `${Math.round(s.winRate * 100)}%` : 'None yet'],
      ['Average win', s.avgWin ? signed(s.avgWin) : 'None yet'], ['Average loss', s.avgLoss ? signed(s.avgLoss) : 'None yet'],
      ['Closed trades with a stop loss', s.closed ? `${Math.round(s.withStop * 100)}%` : 'None yet'],
      ['Biggest drop from your best', `${(s.worstDrop * 100).toFixed(1)}%`], ['Fees paid', money(s.fees)],
    ];
    $('score-list').replaceChildren(...lines.flatMap(([a, b]) => [el('dt', {}, a), el('dd', {}, b)]));
    const points = new Map([...acc.curve, [nowSec(), value]].map(([t, v]) => [Math.floor(t) + zone, A.fromDollars(v, view.money)]));
    curveLine.applyOptions({ baseValue: { type: 'price', price: A.fromDollars(A.START, view.money) } });
    curveLine.setData([...points].map(([time, v]) => ({ time, value: v })));
    curve.timeScale().fitContent();
  }

  function renderMine() {
    const p = acc.positions[view.sym];
    const a = asset(view.sym);
    if(p)for(const id of ['pill-close','close-all'])put($(id),p.qty>0?'Sell':'Buy to cover');
    $('mine').hidden = !p;
    $('ticket').hidden = !!p && !adding;
    document.body.classList.toggle('holding', !!p);
    $('add').setAttribute('aria-expanded', adding);
    put($('add'), adding ? 'Never mind' : 'Add to this trade');
    if (!p || $('exits').contains(document.activeElement)) return;
    for (const [id, price] of [['exit-stop', p.stop], ['exit-target', p.target]]) {
      $(id).value = price == null ? '' : quoted(a, price).toFixed(a.decimals);
      $(id).dataset.shown = $(id).value;
    }
  }

  function renderHead() {
    const a = asset(view.sym);
    put($('name'), a.name);
    $('disc').textContent = disc(a);
    $('disc').style.setProperty('--c', a.color);
    const on = acc.favourites.includes(a.id);
    $('star').textContent = on ? '★' : '☆';
    $('star').setAttribute('aria-pressed', on);
    $('star').setAttribute('aria-label', on ? 'Remove from favourites' : 'Add to favourites');
  }

  function renderSide() {
    press('[data-side]', 'side', side);
    press('[data-when]', 'when', when);
    press('[data-lev]', 'lev', view.lev);
    $('limit').hidden = when !== 'limit';
    $('limit').placeholder = side === 'buy' ? 'Below the price now' : 'Above the price now';
    updateSums();
  }

  // Names and amounts that stand still in the page.
  function renderMoney() {
    const { sign, word } = currency();
    $('money').value = view.money;
    all('[data-usd]').forEach(node => put(node, money(Number(node.dataset.usd), view.money === 'USD' ? 0 : 2)));
    all('.sign').forEach(node => put(node, sign));
    all('.money-word').forEach(node => put(node, word));
  }

  // Only changes how things are shown. What you typed is converted along, so it stays worth the same.
  function changeMoney(code) {
    const a = asset(view.sym);
    const { dollars, limit } = ticketValues();
    view.money = code;
    remember();
    if (dollars > 0) $('amount').value = String(+A.fromDollars(dollars, code).toFixed(2));
    if (limit > 0) $('limit').value = String(+quoted(a, limit).toFixed(a.decimals));
    renderMoney();
    changed();
    drawChart();
    updateRows();
    updateCrowd();
    readout();
  }

  // ---- Backup files ----

  function saveFile() {
    saveAccount();
    const text = JSON.stringify({ app: 'Wickstorm', saved: new Date().toISOString(), account: acc, view });
    const address = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    el('a', { href: address, download: `Wickstorm account ${new Date().toISOString().slice(0, 10)}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(address), 60000);
    toast('Saving your account file. Open it in Wickstorm on your other device.');
  }
  let waiting = null; // the account from the file, until you say yes
  async function openFile(file) {
    waiting = null;
    try {
      if (file.size > 5e6) throw new Error('too big');
      const found = JSON.parse(await file.text());
      if (!A.valid(found.account, known)) throw new Error('not an account');
      waiting = found;
    } catch {
      toast("That isn't a Wickstorm account file. Nothing changed.");
      return;
    }
    const { account, saved } = waiting;
    const open = Object.keys(account.positions).length;
    const when = new Date(saved);
    put($('file-what'), `${isNaN(when) ? 'This account' : `Saved ${clock(when / 1000)}. It`} has ${money(A.power(account))} free to trade, ${open} open ${open === 1 ? 'trade' : 'trades'} and ${account.log.length} ${account.log.length === 1 ? 'line' : 'lines'} of history.`);
    put($('file-warning'), acc.log.length ? 'It replaces your synced game on every device. To keep that one too, cancel and save it to a file first.' : 'It replaces the new, empty account here.');
    $('file-dialog').returnValue = '';
    $('file-dialog').showModal();
  }
  async function useFile() {
    if ($('file-dialog').returnValue !== 'use' || !waiting) return;
    running = false; // so leaving the page doesn't save the old account over the new one
    store.setItem('paper-account-before', JSON.stringify(acc));
    Wick.save(waiting.account,true);
    if (!await Wick.flush()) { toast('Import paused. Keep the backup and reload when connected.'); return; }
    if (A.validView(waiting.view)) store.setItem('paper-view', JSON.stringify(waiting.view));
    location.reload();
  }

  // After anything that changes the account.
  function changed(sync=true) {
    A.mark(acc, priceOf, nowSec());
    renderOpen();
    renderHistory();
    renderMine();
    if (view.tab === 'score') renderScore();
    drawLines();
    drawMarks();
    filterRows();
    updateNumbers();
    saveAccount();
    if (sync && running) Wick.save(acc);
  }

  // ---- Actions ----

  function attempt(work) {
    if (Wick.guest) return Wick.signIn();
    try {
      work();
    } catch (err) {
      if (!(err instanceof A.Problem)) throw err;
      toast(inMoney(err.message));
    }
  }
  function opened(e) {
    adding = false;
    order(false);
    changed();
    openTab('open');
    toast(`${e.kind === 'buy' ? 'Bought' : 'Shorted'} ${money(e.dollars)} of ${asset(e.sym).name} at ${at(asset(e.sym), e.price)}.`);
  }
  const closedText = e => `${e.why}: ${asset(e.sym).name}, ${signed(e.pnl)} (${pct(e.pct)}).`;
  let pendingEntry, refreshExit;
  function showEstimate(rows) {
    const box=$('estimate');
    if(box.childElementCount!==rows.length*2)box.replaceChildren(...rows.flatMap(()=>[el('dt'),el('dd')]));
    rows.flat().forEach((v,i)=>put(box.children[i],v));
  }
  function review(title,button,color,execute) {
    put($('review-title'),title);
    const confirm=$('confirm-order');
    confirm.disabled=false;
    confirm.dataset.sideColor=color;
    put(confirm,button);
    confirm.onclick=()=>{
      if(!$('review').open || confirm.disabled)return;
      $('review').close();
      attempt(execute);
    };
    $('edit-order').onclick=()=>$('review').close();
    $('reduce').hidden=!!pendingEntry;
    $('review').showModal();
  }
  const closeTrade = (id, share = 1) => attempt(() => {
    const p=acc.positions[id], original=p.qty, a=asset(id);
    const action=p.qty>0?'Sell':'Buy to cover';
    pendingEntry=null;
    refreshExit=preview;
    function preview() {
      if(acc.positions[id]!==p || p.qty!==original){
        $('confirm-order').disabled=true;
        put($('disclosure'),'Position changed. Close this review and try again.');
        return;
      }
      press('[data-reduce]','reduce',share);
      const copy={...acc,positions:{[id]:{...p}},log:[]};
      const e=A.close(copy,asset,id,nowSec(),share);
      showEstimate([['Position',p.qty>0?'Long':'Short'],['Close',share*100+'%'],['Quantity',e.qty.toPrecision(6)+' '+id],
        ['Est. fill',at(a,e.price)],['Exit fee',money(e.fee)],['Est. net P&L',signed(e.pnl)],['Est. cash returned',money(A.stake(p)*share+e.pnl)]]);
      put($('disclosure'),'Market estimate including fees. The fill price can change before confirmation.');
    }
    all('[data-reduce]').forEach(b=>b.onclick=()=>{
      if(acc.positions[id]!==p || p.qty!==original)return $('review').close();
      share=Number(b.dataset.reduce);
      preview();
    });
    review(action+' '+id,'Confirm '+action.toLowerCase(),p.qty>0?'short':'buy',()=>{
      if(acc.positions[id]!==p || p.qty!==original)throw new A.Problem('Position changed. Review again.');
      const e=A.close(acc,asset,id,nowSec(),share);
      adding=false;
      changed();
      toast('Closed '+share*100+'% of '+id+' · '+signed(e.pnl)+' ('+pct(e.pct)+')');
    });
    preview();
  });

  function choose(id) {
    activate(asset(id));
    view.sym = id;
    adding = false;
    if (big() === 'desk') goBig('');
    goPage('trade');
    remember();
    $('limit').value = '';
    $('markets').classList.remove('shown');
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    renderHead();
    drawChart();
    $('chart').classList.remove('draw');
    void $('chart').offsetWidth; // restarts the draw-in
    $('chart').classList.add('draw');
    filterRows();
    renderMine();
    updateNumbers();
    updateCrowd();
    readout();
  }

  // Phones show one page at a time, with the order form as a sheet from the bottom. Wider screens show everything at once.
  function goPage(name) {
    document.body.dataset.page = name;
    order(false);
    all('.pages button[data-page]').forEach(b => b.setAttribute('aria-current', b.dataset.page === name ? 'page' : 'false'));
    if (name === 'markets') { orderRows(); updateRows(); }
    if (name === 'mine') openTab('open');
    if (name === 'learn') openTab('learn');
  }
  function order(on) {
    document.body.classList.toggle('ordering', on);
    if (on) $('ticket').scrollTop=0;
    if (on && phone.matches) $('sheet-close').focus({ preventScroll: true });
  }

  // Grows one part of the page, then asks the browser for the whole screen. Messages still show on top this way.
  const big = () => document.body.dataset.big;
  function goBig(part) {
    $('expand-chart').setAttribute('aria-pressed',String(part==='stage'));
    $('expand-chart').setAttribute('aria-label',part==='stage'?'Restore chart':'Expand chart');
    if (part) document.body.dataset.big = part;
    else delete document.body.dataset.big;
    document.body.classList.remove('trading');
    $('trade').setAttribute('aria-pressed', 'false');
    all('button[data-big]').forEach(b => put(b, b.dataset.big === part ? 'Exit full screen' : 'Full screen'));
    if (part && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    if (!part && document.fullscreenElement) document.exitFullscreen();
  }

  const LIST = 272; // the normal width of the market list
  function widen(width) {
    view.list = Math.round(Math.max(220, Math.min(innerWidth * .4, width)));
    document.body.style.setProperty('--list', `${view.list}px`);
    $('edge').setAttribute('aria-valuenow', view.list);
  }

  function fold(on) {
    view.folded = on;
    remember();
    document.body.classList.toggle('folded', on);
    $('fold').setAttribute('aria-expanded', !on);
    put($('fold'), on ? 'Show' : 'Hide');
  }

  function openTab(name) {
    view.tab = name;
    remember();
    for (const t of all('[role=tab]')) {
      const on = t.getAttribute('aria-controls') === name;
      t.setAttribute('aria-selected', on);
      t.tabIndex = on ? 0 : -1;
      $(t.getAttribute('aria-controls')).hidden = !on;
    }
    if (name === 'score') renderScore();
    if (name === 'crowd') updateCrowd();
  }

  window.chartPost = () => !$('chart').clientWidth ? null : ({label:view.sym+' · '+SIZES[view.size],canvas:chart.takeScreenshot()});
  window.practiceGame = () => acc;
  window.practiceMoney = n => money(n);
  function listen() {
    for(const button of all('[data-budget]')) button.onclick=()=>{
      const {stop}=ticketValues(), a=asset(view.sym);
      if(!(stop>0 && stop<100)){ $('stop').focus();toast('Set a stop between 0 and 100% first.');return; }
      const risk=Math.max(0,A.equity(acc,priceOf))*Number(button.dataset.budget)/100;
      const factor=Math.min(1,view.lev*(stop/100+2*a.fee+a.spread)/(1+a.fee));
      const amount=Math.min(A.power(acc),risk/factor);
      $('amount').value=String(Math.floor(A.fromDollars(amount,view.money)*100)/100);
      updateSums();toast('Sized for about '+money(risk)+' risk or less. A gap can cause a larger loss.');
    };
    for (const [size, label] of Object.entries(SIZES)) {
      $('sizes').append(el('button', { type: 'button', 'data-size': size, onclick: () => { view.size = Number(size); remember(); applyLook(); drawChart(); } }, label));
    }
    for (const g of GROUPS) $('groups').append(el('button', { type: 'button', 'data-group': g, onclick: () => { view.group = g; $('find').value = ''; remember(); filterRows(); updateRows(); } }, g));
    all('[data-look]').forEach(b => b.addEventListener('click', () => { view.look = b.dataset.look; remember(); applyLook(); }));
    $('money').addEventListener('change', () => changeMoney($('money').value));
    $('averages').addEventListener('click', () => { view.averages = !view.averages; remember(); applyLook(); readout(); });
    all('[data-side]').forEach(b => b.addEventListener('click', () => { side = b.dataset.side; renderSide(); }));
    all('[data-lev]').forEach(b => b.addEventListener('click', () => { view.lev = Number(b.dataset.lev); remember(); renderSide(); }));
    all('[data-when]').forEach(b => b.addEventListener('click', () => {
      when = b.dataset.when;
      renderSide();
      if (when === 'limit') $('limit').focus();
    }));
    all('[data-quick]').forEach(b => b.addEventListener('click', () => {
      side = b.dataset.quick;
      renderSide();
      order(true);
    }));
    all('.pages button[data-page]').forEach(b => b.addEventListener('click', () => goPage(b.dataset.page)));
    for (const id of ['sheet-close', 'shade']) {
      $(id).addEventListener('click', () => {
        adding = false;
        order(false);
        renderMine();
      });
    }
    listenToChart();
    $('edge').addEventListener('pointerdown', e => {
      e.preventDefault();
      $('edge').setPointerCapture(e.pointerId);
    });
    $('edge').addEventListener('pointermove', e => { if ($('edge').hasPointerCapture(e.pointerId)) widen(e.clientX); });
    $('edge').addEventListener('lostpointercapture', remember);
    $('edge').addEventListener('dblclick', () => { widen(LIST); remember(); });
    $('edge').addEventListener('keydown', e => {
      const step = { ArrowRight: 20, ArrowLeft: -20 }[e.key];
      if (step) { widen(view.list + step); remember(); }
    });
    $('expand-chart').onclick=()=>goBig(big()==='stage'?'':'stage');
    $('to-now').addEventListener('click', resetChart);
    all('[data-zoom]').forEach(b => b.addEventListener('click', () => zoom(Number(b.dataset.zoom))));
    all('[data-stretch]').forEach(b => b.addEventListener('click', () => stretch(Number(b.dataset.stretch))));
    $('fold').addEventListener('click', () => fold(!view.folded));
    $('ticket').addEventListener('input', updateSums);
    $('parts').addEventListener('click', e => {
      const part = Number(e.target.dataset.part);
      if (!part) return;
      const value = A.power(acc)*part;
      $('amount').value = (Math.floor(A.fromDollars(value, view.money) * 100) / 100).toString();
      updateSums();
    });
    $('ticket').addEventListener('submit', e => {
      e.preventDefault();
      if(Wick.guest)return Wick.signIn();
      updateSums();
      if($('go').disabled || $('review').open)return;
      const held=acc.positions[view.sym],action=side==='buy'?'Buy':'Sell short';
      pendingEntry={sym:view.sym,held,qty:held?.qty};
      review(action+' '+view.sym,'Confirm '+action.toLowerCase(),side,() => {
        const { dollars, stop, target, limit } = ticketValues();
        const buying = side === 'buy';
        if (when === 'limit') {
          A.placeLimit(acc, asset, view.sym, buying, dollars, limit, nowSec(), { stop, target, lev: view.lev });
          $('limit').value = '';
          order(false);
          changed();
          openTab('open');
          toast(`Order placed. It waits for ${at(asset(view.sym), limit)}.`);
        } else opened(A.open(acc, asset, view.sym, buying, dollars, nowSec(), { stop, target, lev: view.lev }));
      });
      updateSums();
    });
    $('exits').addEventListener('submit', e => {
      e.preventDefault();
      attempt(() => {
        const p = acc.positions[view.sym];
        // A box you didn't touch keeps its exact price instead of the rounded one it shows.
        const [stop, target] = [['exit-stop', p.stop], ['exit-target', p.target]].map(([id, was]) => ($(id).value === $(id).dataset.shown ? was : A.toDollars(number($(id)), priceIn(asset(view.sym)))));
        A.setExits(acc, asset, view.sym, stop, target);
        document.activeElement.blur();
        changed();
        toast(stop == null && target == null ? 'Stop loss and take profit are off.' : 'Saved.');
      });
    });
    $('add').addEventListener('click', () => {
      adding = !adding;
      side = acc.positions[view.sym].qty > 0 ? 'buy' : 'short';
      renderSide();
      renderMine();
      order(adding);
    });
    $('pill-close').addEventListener('click', () => closeTrade(view.sym));
    $('close-all').addEventListener('click', () => closeTrade(view.sym));
    $('close-half').addEventListener('click', () => closeTrade(view.sym, .5));
    $('star').addEventListener('click', () => {
      const on = acc.favourites.includes(view.sym);
      acc.favourites = on ? acc.favourites.filter(x => x !== view.sym) : [...acc.favourites, view.sym];
      renderHead();
      filterRows();
      updateRows();
      saveAccount(); Wick.save(acc);
    });
    $('find').addEventListener('input', () => { filterRows(); updateRows(); });
    $('find').addEventListener('keydown', e => {
      if (e.key === 'Enter') $('rows').querySelector('li:not([hidden]) button')?.click();
    });
    $('order').value = view.order;
    $('order').addEventListener('change', () => { view.order = $('order').value; remember(); orderRows(); $('rows').scrollTop = 0; });
    $('open-markets').addEventListener('click', () => { $('markets').classList.add('shown'); orderRows(); updateRows(); });
    $('close-markets').addEventListener('click', () => $('markets').classList.remove('shown'));
    document.addEventListener('keydown', e => {
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') {
        $('markets').classList.remove('shown');
        if (document.body.classList.contains('ordering')) $('sheet-close').click();
        if (big()) goBig('');
      }
      if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest('input')) goBig(big() === 'stage' ? '' : 'stage');
    });
    all('button[data-big]').forEach(b => b.addEventListener('click', () => goBig(big() === b.dataset.big ? '' : b.dataset.big)));
    $('trade').addEventListener('click', () => $('trade').setAttribute('aria-pressed', document.body.classList.toggle('trading')));
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && big()) goBig(''); });
    document.addEventListener('click', e => {
      if (!$('options').contains(e.target)) $('options').open = false;
      if (!$('markets').contains(e.target) && e.target !== $('open-markets')) $('markets').classList.remove('shown');
    });
    const tabs = all('[role=tab]');
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => { fold(false); openTab(t.getAttribute('aria-controls')); });
      t.addEventListener('keydown', e => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!step) return;
        const next = tabs[(i + step + tabs.length) % tabs.length];
        openTab(next.getAttribute('aria-controls'));
        next.focus();
      });
    });
    $('save-file').addEventListener('click', saveFile);
    all('[data-open-file]').forEach(b => b.addEventListener('click', () => $('account-file').click()));
    $('account-file').addEventListener('change', () => {
      const [file] = $('account-file').files;
      if (file) openFile(file);
      $('account-file').value = ''; // so you can pick the same file again
    });
    $('file-dialog').addEventListener('close', useFile);
    $('reset').addEventListener('click', () => { $('reset-dialog').returnValue = ''; $('reset-dialog').showModal(); });
    $('reset-dialog').addEventListener('close', () => {
      if ($('reset-dialog').returnValue !== 'reset') return;
      acc = { ...A.create(nowSec()), favourites: acc.favourites, market: 2 };
      changed();
      renderScore();
      toast(`Fresh start: ${money(A.START)} in play money.`);
    });
    // Only one tab may run the market.
    addEventListener('storage', e => {
      if (e.key !== Wick.owner || e.newValue === me || !running) return;
      running = false;
      $('elsewhere').showModal();
    });
    $('elsewhere').addEventListener('close', () => location.reload());
    phone.addEventListener('change', drawChart);
    addEventListener('pagehide', saveAccount);
    document.addEventListener('visibilitychange', () => { if (document.hidden) saveAccount(); });
  }

  // ---- The clock ----

  function advance() {
    const events = [];
    const watched = world.assets.filter(a => acc.positions[a.id] || acc.orders.some(o => o.sym === a.id));
    world.moveTo(nowSec(), watched, (a, price, t) => events.push(...A.onPrice(acc, asset, a.id, price, t)));
    return events;
  }
  const tell = events => (events.length > 1 ? `${events.length} things happened while you were away. See History.`
    : events[0].kind === 'close' ? closedText(events[0])
      : events[0].kind === 'cancelled' ? inMoney(events[0].why) : `Limit order filled: ${events[0].kind === 'buy' ? 'bought' : 'shorted'} ${asset(events[0].sym).name} at ${at(asset(events[0].sym), events[0].price)}.`);

  let beats = 0;
  function beat() {
    if (!running || Wick.paused) return;
    const events = advance();
    if (events.length) {
      changed();
      toast(tell(events));
    }
    if (document.hidden) return;
    beats++;
    growChart();
    updateNumbers();
    if (hover === null) readout();
    if (beats % 2 === 0) updateRows();
    // Not while you point at it, or another market would slip under your finger.
    if (beats % 4 === 0 && !$('moving').matches(':hover')) updateMoving();
    if (beats % 3 === 0 && view.tab === 'crowd') updateCrowd();
    if (beats % 40 === 0) {
      A.mark(acc, priceOf, nowSec());
      if (view.tab === 'score') renderScore();
      saveAccount();
      if (beats % 1200 === 0) Wick.save(acc);
    }
    // Not while you point at the list, or a market would jump away under your finger.
    if (beats % 20 === 0 && view.order !== 'usual' && !$('rows').matches(':hover, :focus-within')) orderRows();
    if (beats % 1200 === 0) for (const a of world.assets) spark(rows.get(a.id).path, a);
  }

  async function start() {
    store.setItem('paper-owner', me);
    const saved = Wick.game;
    await Promise.all([setClock(),refreshFlow()]);
    acc = saved?.v === 1 ? saved : A.create(nowSec());
    world.moveTo(acc.market === 2 && Number.isFinite(acc.seen) ? acc.seen : nowSec());
    if (saved && acc.market !== 2) { // the market was rebuilt: your trades move along with what they had won or lost
      const prices = read('paper-prices');
      for (const id of new Set([...Object.keys(acc.positions), ...acc.orders.map(o => o.sym)])) {
        const a = asset(id);
        const p = acc.positions[id];
        const before = acc.seen ? oldAsset(id, acc.seen) : null;
        const ratio = a.price / (before?.price ?? prices?.[id] ?? p?.entry ?? acc.orders.find(o => o.sym === id).limit);
        A.rebase(acc, id, ratio, before && p ? A.exitPrice({ qty: p.qty / ratio }, a) / A.exitPrice(p, before) : ratio);
      }
      try { indexedDB.deleteDatabase('paper-market'); } catch { /* storage is blocked, so there is nothing to clear */ }
    }
    const upgraded = acc.market !== 2;
    acc.market = 2;
    const instant=Math.floor(nowSec()/TICK)*TICK;
    for(const a of world.assets)if(a.id===view.sym || acc.positions[a.id] || acc.orders.some(o=>o.sym===a.id))activate(a,instant);
    const events = advance();
    buildRows();
    listen();
    running = true;
    renderMoney();
    applyLook();
    renderSide();
    choose(view.sym);
    changed(!saved || upgraded || events.length > 0 || Wick.pending);
    orderRows();
    updateRows();
    updateMoving();
    fold(view.folded);
    widen(view.list ?? LIST);
    openTab($(view.tab) ? view.tab : 'crowd');
    put($('live'), `${world.bots.toLocaleString('en-US')} bots trading now`);
    if (events.length) toast(tell(events));
    if (!saved && !Wick.guest) {
      $('welcome-bots').textContent = world.bots.toLocaleString('en-US');
      $('welcome').showModal();
    }
    setTimeout(warmMarkets,50);
    Wick.onFill=()=>refreshFlow(true);
    setInterval(()=>{if(!document.hidden && !Wick.paused)refreshFlow();},4500);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshFlow();});
    setInterval(beat, TICK * 1000);
    requestAnimationFrame(glide);
  }
  start();
})();
