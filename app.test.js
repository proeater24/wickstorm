// Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
require('./site/app/market.js');
require('./site/app/account.js');
const { World, TICK, OPENED, oldAsset } = globalThis.Market;
const A = globalThis.Account;

// A market with a fixed price, no spread and a 0.1% fee, so sums can be checked by hand.
function fixed(prices) {
  return id => ({ price: prices[id], fee: .001, fillPrice: () => prices[id] });
}
const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const setup = () => {
  const prices = { BTC: 100, ETH: 50 };
  return { prices, m: fixed(prices), of: id => prices[id], acc: A.create(0) };
};

test('buying and closing at the same price costs exactly the two fees', () => {
  const { m, of, acc } = setup();
  const e = A.open(acc, m, 'BTC', true, 1001, 1);
  near(e.qty, 10);
  near(A.equity(acc, of), 9999);
  const c = A.close(acc, m, 'BTC', 2);
  near(acc.cash, 9998);
  near(c.pnl, -2);
  assert.deepEqual(acc.positions, {});
});

test('a buy gains when the price rises, a short gains when it falls', () => {
  for (const [buying, to] of [[true, 110], [false, 90]]) {
    const { prices, m, acc } = setup();
    A.open(acc, m, 'BTC', buying, 1001, 1);
    prices.BTC = to;
    const c = A.close(acc, m, 'BTC', 2);
    near(c.pnl, 100 - 1 - to / 100);
    near(acc.cash, 10000 + c.pnl);
  }
});

test('adding to a position averages the price, closing half leaves half', () => {
  const { prices, m, acc } = setup();
  A.open(acc, m, 'BTC', true, 1001, 1);
  prices.BTC = 200;
  A.open(acc, m, 'BTC', true, 2002, 1);
  near(acc.positions.BTC.entry, 150);
  A.close(acc, m, 'BTC', 2, .5);
  near(acc.positions.BTC.qty, 10);
});

test('you can spend everything but never more, shorts included', () => {
  const { m, acc } = setup();
  A.open(acc, m, 'BTC', false, 6000, 1);
  assert.throws(() => A.open(acc, m, 'ETH', true, 4100, 1), /free to trade/);
  A.open(acc, m, 'ETH', true, A.power(acc), 1);
  assert.ok(A.power(acc) < 10);
});

test('refused orders change nothing', () => {
  const { m, acc } = setup();
  A.open(acc, m, 'BTC', true, 1000, 1);
  const before = structuredClone(acc);
  for (const bad of [
    () => A.open(acc, m, 'ETH', true, 20000, 1), () => A.open(acc, m, 'ETH', true, NaN, 1), () => A.open(acc, m, 'ETH', true, -5, 1),
    () => A.open(acc, m, 'BTC', false, 100, 1), () => A.open(acc, m, 'ETH', true, 100, 1, { stop: 120 }),
    () => A.open(acc, m, 'ETH', true, 100, 1, { stop: NaN }), () => A.close(acc, m, 'ETH', 1),
    () => A.placeLimit(acc, m, 'ETH', true, 100, 60, 1), () => A.placeLimit(acc, m, 'ETH', true, 99999, 40, 1),
    () => A.setExits(acc, m, 'BTC', 120, null),
  ]) assert.throws(bad, A.Problem);
  assert.deepEqual(acc, before);
});

test('stop loss and take profit close both kinds of trade on the right side', () => {
  for (const [buying, price, why] of [[true, 94, /Stop/], [true, 111, /Take/], [false, 106, /Stop/], [false, 89, /Take/]]) {
    const { prices, m, acc } = setup();
    A.open(acc, m, 'BTC', buying, 1000, 1, { stop: 5, target: 10 });
    assert.equal(A.onPrice(acc, m, 'BTC', 100, 1).length, 0);
    prices.BTC = price;
    const [e] = A.onPrice(acc, m, 'BTC', price, 2);
    assert.match(e.why, why);
    assert.deepEqual(acc.positions, {});
  }
});

test('a limit order waits for its price, then fills once with its stop', () => {
  const { prices, m, acc } = setup();
  A.placeLimit(acc, m, 'BTC', true, 1000, 95, 1, { stop: 5 });
  assert.equal(A.onPrice(acc, m, 'BTC', 96, 1).length, 0);
  prices.BTC = 94;
  assert.equal(A.onPrice(acc, m, 'BTC', 94, 2).length, 1);
  assert.equal(acc.orders.length, 0);
  near(acc.positions.BTC.stop, 94 * .95);
});

test('a short that goes badly wrong is closed while money is left', () => {
  const { prices, m, of, acc } = setup();
  A.open(acc, m, 'BTC', false, 9990, 1);
  for (let p = 100; acc.positions.BTC; p++) {
    prices.BTC = p;
    A.onPrice(acc, m, 'BTC', p, p);
  }
  assert.ok(A.equity(acc, of) > 0);
});

test('10x leverage makes the gain ten times bigger and holds only the stake', () => {
  const { prices, m, acc } = setup();
  A.open(acc, m, 'BTC', true, 1001, 1, { lev: 10 });
  near(acc.positions.BTC.qty, 100);
  near(A.stake(acc.positions.BTC), 1001);
  near(A.power(acc), 8999);
  prices.BTC = 101;
  const c = A.close(acc, m, 'BTC', 2);
  near(c.pnl, 100 - 10 - 10.1);
  near(acc.cash, 10000 + c.pnl);
});

test('a trade with leverage closes itself and never loses more than you put in', () => {
  for (const [buying, safe, gone, jump] of [[true, 92, 90.9, 50], [false, 108, 109, 200]]) {
    for (const to of [gone, jump]) {
      const { prices, m, acc } = setup();
      A.open(acc, m, 'BTC', buying, 1000, 1, { lev: 10 });
      assert.equal(A.onPrice(acc, m, 'BTC', safe, 1).length, 0);
      prices.BTC = to;
      const [e] = A.onPrice(acc, m, 'BTC', to, 2);
      assert.match(e.why, /Out of money/);
      assert.ok(acc.cash >= 9000 - 1e-6 && acc.cash < 9150, `left ${acc.cash}`);
    }
  }
});

test('whatever you do, the account never goes below zero', () => {
  const rnd = repeatable(3);
  for (let run = 0; run < 200; run++) {
    const { prices, m, of, acc } = setup();
    for (let k = 0; k < 150; k++) {
      const id = rnd() < .5 ? 'BTC' : 'ETH';
      try {
        if (rnd() < .5) A.open(acc, m, id, rnd() < .5, A.power(acc) * rnd(), k, { lev: 1 + Math.floor(rnd() * 20) });
        else if (rnd() < .3) A.close(acc, m, id, k, rnd() < .5 ? .5 : 1);
      } catch (err) { assert.ok(err instanceof A.Problem); }
      prices[id] *= Math.exp((rnd() - .5) * .3);
      A.onPrice(acc, m, id, prices[id], k);
      assert.ok(A.power(acc) >= 0 && Number.isFinite(A.equity(acc, of)));
    }
    for (const id of Object.keys(acc.positions)) A.close(acc, m, id, 999);
    assert.ok(acc.cash >= -1e-6, `ended with ${acc.cash}`);
  }
});

function repeatable(n) {
  return () => {
    n = (n + 0x6d2b79f5) | 0;
    let t = Math.imul(n ^ (n >>> 15), 1 | n);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOW = OPENED + 123456.75;
const marketAt = t => {
  const w = new World();
  w.moveTo(t);
  return w;
};

test('two devices see the same market, however they got there', () => {
  const one = marketAt(NOW);
  const two = marketAt(NOW - 5000);
  two.byId.BTC.candles(86400, 2900); // looking around must not change anything
  while (two.now < NOW) two.moveTo(two.now + TICK, [two.byId.ETH]);
  one.assets.forEach((a, i) => assert.equal(a.price, two.assets[i].price));
  for (const size of [5, 60, 3600, 604800]) assert.deepEqual(one.byId.SOL.candles(size, 50), two.byId.SOL.candles(size, 50));
  assert.deepEqual(one.byId.SOL.crowd(), two.byId.SOL.crowd());
});

test('every market started at its real price', () => {
  for (const a of marketAt(OPENED).assets) near(a.price / a.anchor, 1, 1e-9);
});

test('candles connect, highs and lows hold, and every size agrees on the price', () => {
  const w = marketAt(NOW);
  for (const a of w.assets) for (const [size, count] of [[5, 60], [60, 60], [14400, 60], [86400, 2900], [604800, 415]]) {
    const list = a.candles(size, count);
    assert.equal(list.length, count);
    assert.equal(list.at(-1).c, a.price);
    list.forEach((c, i) => {
      assert.ok(c.l > 0 && c.l <= Math.min(c.o, c.c) && c.h >= Math.max(c.o, c.c) && c.v >= 0);
      if (i) assert.ok(c.t - list[i - 1].t === size && c.o === list[i - 1].c);
    });
    if (size === 604800) assert.equal(new Date(list[0].t * 1000).getUTCDay(), 1);
    if (size >= 86400) assert.ok(list.every(c => c.l > a.anchor / 60 && c.h < a.anchor * 60), a.id);
  }
});

test('moves are big enough to matter and go both ways', () => {
  for (const a of marketAt(NOW).assets) {
    const moves = Array.from({ length: 2000 }, (_, k) => a.priceAt(OPENED + (k + 1) * 600) / a.priceAt(OPENED + k * 600) - 1);
    const sizes = moves.map(Math.abs).sort((x, y) => x - y);
    assert.ok(sizes[1000] > .004, `${a.id} moves ${sizes[1000]} in a typical 10 minutes`);
    const up = moves.filter(m => m > 0).length / moves.length;
    assert.ok(up > .44 && up < .56, `${a.id} rises ${up} of the time`);
  }
});

// How much the next move goes the same way as the last one, when that was a strong one.
function follow(gap, rounds = 1500) {
  let sum = 0, n = 0;
  for (const a of marketAt(NOW).assets) {
    let last = 0;
    for (let k = 0; k < rounds; k++) {
      const move = (a.logAt(OPENED + (k + 1) * gap) - a.logAt(OPENED + k * gap)) / (a.vol * Math.sqrt(gap / 60));
      if (Math.abs(last) > 1) { sum += Math.sign(last) * move; n++; }
      last = move;
    }
  }
  return sum / n;
}
test('outside a breakout the last move says little about the next one', () => {
  for (const gap of [15, 600, 3600]) assert.ok(Math.abs(follow(gap)) < .15, `${gap} seconds: ${follow(gap)} per trade`);
});

test('a breakout can be caught, but not every time, and as well with a short as with a buy', () => {
  const w = marketAt(OPENED);
  const won = { up: [], down: [] };
  for (let t = OPENED + 1000; t < OPENED + 1000 + 900 * 600; t += 600) {
    const moves = w.assets.map(a => [a, a.priceAt(t) / a.priceAt(t - 120) - 1]);
    const [a, move] = moves.reduce((x, y) => (Math.abs(y[1]) > Math.abs(x[1]) ? y : x));
    won[move > 0 ? 'up' : 'down'].push(Math.sign(move) * (a.priceAt(t + 120) / a.priceAt(t) - 1));
  }
  const rate = list => list.filter(x => x > .0004).length / list.length;
  for (const list of Object.values(won)) assert.ok(list.length > 300 && rate(list) > .55 && rate(list) < .8, String(rate(list)));
  assert.ok(Math.abs(rate(won.up) - rate(won.down)) < .1);
});

test('a $2,500 crypto trade starts less than $1 down', () => {
  const w = marketAt(NOW);
  const m = id => w.byId[id];
  for (const buying of [true, false]) {
    const acc = A.create(NOW);
    A.open(acc, m, 'BTC', buying, 2500, NOW);
    const { pnl } = A.close(acc, m, 'BTC', NOW);
    assert.ok(pnl < 0 && pnl > -1, String(pnl));
  }
});

test('pounds and euros only change how amounts look', () => {
  near(A.toDollars(2500, 'GBP'), 3192.5);
  near(A.toDollars(2500, 'EUR'), 2667.75);
  near(A.toDollars(2500, 'USD'), 2500);
  assert.equal(A.toDollars(null, 'GBP'), null);
  assert.ok(Number.isNaN(A.toDollars(NaN, 'GBP')));
  for (const code of Object.keys(A.MONEY)) near(A.toDollars(A.fromDollars(10000, code), code), 10000);
});

test('trades from before the market was rebuilt keep their gain', () => {
  const old = oldAsset('BTC', NOW);
  const now = marketAt(NOW + 60).byId.BTC;
  for (const buying of [true, false]) {
    const acc = A.create(NOW);
    A.open(acc, () => oldAsset('BTC', NOW - 600), 'BTC', buying, 1000, NOW - 600, { lev: 5 });
    const p = acc.positions.BTC;
    const before = [A.profit(p, A.exitPrice(p, old)), A.equity(acc, () => A.exitPrice(p, old))];
    const ratio = now.price / old.price;
    A.rebase(acc, 'BTC', ratio, A.exitPrice({ qty: p.qty / ratio }, now) / A.exitPrice(p, old));
    near(A.profit(p, A.exitPrice(p, now)), before[0], .05);
    near(A.equity(acc, () => A.exitPrice(p, now)), before[1], .05);
  }
});

test('a stop loss works for the time the app was closed', () => {
  const w = marketAt(OPENED);
  const acc = A.create(OPENED);
  const asset = id => w.byId[id];
  A.open(acc, asset, 'PEPE', true, 1000, OPENED, { stop: 2 });
  A.open(acc, asset, 'SOL', false, 1000, OPENED, { stop: 2 });
  const events = [];
  w.moveTo(OPENED + 5 * 86400, [asset('PEPE'), asset('SOL')], (a, price, t) => events.push(...A.onPrice(acc, asset, a.id, price, t)));
  assert.equal(events.length, 2);
  for (const e of events) assert.ok(e.why === 'Stop loss hit' && e.pct > -6 && e.t < OPENED + 5 * 86400, `${e.sym} ${e.pct}`);
});

test('moving an old trade to the shared market keeps its gain', () => {
  const { prices, m, of, acc } = setup();
  A.open(acc, m, 'BTC', true, 1000, 1, { lev: 5, stop: 5 });
  A.placeLimit(acc, m, 'BTC', true, 100, 90, 1);
  prices.BTC = 110;
  const [value, held] = [A.equity(acc, of), A.stake(acc.positions.BTC)];
  A.rebase(acc, 'BTC', 300 / 110);
  prices.BTC = 300;
  near(A.equity(acc, of), value);
  near(A.stake(acc.positions.BTC), held);
  near(acc.positions.BTC.stop, 95 * 300 / 110);
  near(acc.orders[0].limit, 90 * 300 / 110);
});

test('the gain on screen is what closing really pays, and the break-even line is exact', () => {
  for (const buying of [true, false]) {
    const w = marketAt(OPENED + 5000);
    const asset = id => w.byId[id];
    const acc = A.create(0);
    A.open(acc, asset, 'SOL', buying, 2000, 1, { lev: 5 });
    const p = acc.positions.SOL;
    const line = A.breakEven(p, asset('SOL'));
    assert.ok(buying ? line > asset('SOL').price : line < asset('SOL').price);
    const shown = A.profit(p, A.exitPrice(p, asset('SOL')));
    near(A.close(structuredClone(acc), asset, 'SOL', 2).pnl, shown);
    asset('SOL').price = line;
    near(A.profit(p, A.exitPrice(p, asset('SOL'))), 0, .05);
  }
});

test('account files and links are checked before they replace anything', () => {
  const w = marketAt(NOW);
  const m = id => w.byId[id];
  const known = id => w.byId[id]?.id === id;
  const acc = A.create(NOW);
  A.open(acc, m, 'BTC', true, 1000, NOW, { lev: 5, stop: 5 });
  A.open(acc, m, 'SOL', false, 500, NOW);
  A.placeLimit(acc, m, 'ETH', true, 100, m('ETH').price * .9, NOW);
  A.close(acc, m, 'SOL', NOW);
  const copy = () => JSON.parse(JSON.stringify(acc));
  assert.ok(A.valid(copy(), known) && A.valid(A.create(0), known));
  const broken = [
    a => { a.cash = '1000'; }, a => { a.cash = null; }, a => { a.v = 2; }, a => { a.positions.BTC.qty = 'x'; }, a => { a.positions.BTC.avg = -1; },
    a => { a.positions.NOPE = a.positions.BTC; }, a => { a.orders = {}; }, a => { a.log[0].kind = '<b>'; }, a => { a.log[0].why = {}; }, a => { a.curve = [[1]]; },
    a => { a.favourites = 'BTC'; }, a => { a.positions.BTC.lev = 500; }, a => { delete a.log; },
  ];
  for (const ruin of broken) {
    const a = copy();
    ruin(a);
    assert.equal(A.valid(a, known), false, String(ruin));
  }
  for (const other of [null, 5, 'text', [], {}, { v: 1 }]) assert.equal(A.valid(other, known), false);
  assert.equal(A.valid(JSON.parse(JSON.stringify(acc).replace('"BTC":{', '"__proto__":{')), known), false);
});

test('the installer, the Mac and Linux first screen and the website show the same terms', () => {
  const fs = require('node:fs');
  const words = s => s.replace(/<[^>]*>/g, ' ').replace(/-{2,}/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const page = words(fs.readFileSync(`${__dirname}/site/terms/index.html`, 'utf8').match(/<main[^>]*>([^]*)<\/main>/)[1]);
  const file = words(fs.readFileSync(`${__dirname}/desktop/pages/terms.txt`, 'utf8').replace('WICKSTORM TERMS', 'Terms'));
  assert.equal(file, page);
});

// Runs the real function with a pretend GitHub.
async function downloads(reply, repo = 'someone/wickstorm') {
  const code = require('node:fs').readFileSync(`${__dirname}/site/api/downloads.js`, 'utf8').replace(/const REPO = [^;]+/, `const REPO = '${repo}'`);
  const module = {}, out = { status: 200, headers: {} };
  new Function('module', 'fetch', code)(module, async () => { if (!reply) throw new Error('offline'); return reply; });
  const res = { setHeader: (k, v) => { out.headers[k] = v; }, status: n => { out.status = n; return res; }, json: body => { out.body = body; } };
  await module.exports({}, res);
  return out;
}
test('the download list only offers files that are really there', async () => {
  const asset = (name, state = 'uploaded') => ({ name, state, size: 5, browser_download_url: `https://github.com/${name}` });
  const ok = assets => ({ ok: true, status: 200, json: async () => ({ tag_name: 'v1.2.3', assets }) });
  const some = await downloads(ok([asset('Wickstorm-Setup.exe'), asset('Wickstorm-Linux.AppImage', 'starter'), asset('latest.yml')]));
  assert.deepEqual(some.body, { version: '1.2.3', files: { windows: { url: 'https://github.com/Wickstorm-Setup.exe', size: 5 } } });
  assert.deepEqual((await downloads({ ok: false, status: 404 })).body, { version: null, files: {} });
  assert.deepEqual((await downloads(null, '')).body, { version: null, files: {} });
  for (const trouble of [null, { ok: false, status: 403 }]) {
    const r = await downloads(trouble);
    assert.equal(r.status, 502);
    assert.equal(r.headers['Cache-Control'], 'no-store');
  }
});

test('bot positions replay consistently, including fills across session boundaries', () => {
  const a=new World().byId.BTC, b=new World().byId.BTC;
  a.moveTo(OPENED+7280);
  const first=a.crowd();
  a.moveTo(OPENED+7330);
  b.moveTo(a.now);
  const next=a.crowd();
  assert.deepEqual(next,b.crowd());
  assert.deepEqual(first.tape.filter(f=>f.t>a.now-120),next.tape.filter(f=>f.t<=a.now-50));
  assert.equal(next.groups.reduce((n,g)=>n+g.count,0),a.bots.length);
  const seen=new Set();
  for(const bot of a.bots){
    const cycle=Math.floor((a.now-bot.offset)/(bot.span*bot.pace));
    const {qty,fills}=a.session(bot,cycle-1);
    assert.equal(qty,0);
    let inventory=0;
    for(const f of fills){
      seen.add(f.reason);
      assert.ok(f.cash>=-1e-7 && f.qty>=0 && f.units>0 && f.t<=a.now);
      inventory+=f.buying?f.units:-f.units;
      near(inventory,f.qty);
    }
  }
  for(const reason of ['Split fill','Trim','Stop','Momentum','Attention','Dip'])assert.ok(seen.has(reason),reason);
  const base=a.book(2), after=a.book(2,[{buying:true,dollars:1000,t:a.now}]);
  assert.ok(after.asks[0].dollars<base.asks[0].dollars);
  assert.deepEqual(after.bids,base.bids);
});

test('live bot fills move quotes and replay across devices, player flow offsets and decays',()=>{
  const w=new World(), a=w.byId.BTC, b=new World().byId.BTC;
  a.startFlow(NOW-150);
  for(let t=NOW-150;t<=NOW;t+=TICK)a.moveTo(t);
  b.startFlow(NOW);b.moveTo(NOW);
  assert.deepEqual(a.crowd(),b.crowd());
  assert.equal(a.price,b.price);
  assert.ok(a.crowd().tape.length>0);
  assert.notEqual(a.price,a.anchor*Math.exp(a.logAt(NOW)));
  const botPrice=a.price;
  w.syncPlayers([['BTC',NOW,500]]);
  assert.ok(a.priceAt(NOW)>botPrice);
  const small=a.priceAt(NOW);
  w.syncPlayers([['BTC',NOW,3000]]);
  assert.ok(a.priceAt(NOW)>small);
  assert.equal(a.priceAt(NOW-1),b.priceAt(NOW-1));
  assert.equal(a.priceAt(NOW+90),b.priceAt(NOW+90));
  w.syncPlayers([['BTC',NOW,-3000]]);
  assert.ok(a.priceAt(NOW)<botPrice);
  a.moveTo(NOW);
  assert.equal(a.candles(60,2).at(-1).c,a.price);
  assert.ok(a.ask>a.price && a.bid<a.price);
  w.syncPlayers([]);
  assert.equal(a.priceAt(NOW),botPrice);
});
