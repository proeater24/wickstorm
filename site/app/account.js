// Your practice money: buying, shorting, limit orders, stop losses and the score. No screen code in here.
(() => {
  'use strict';

  const START = 10000;
  const cents = n => Math.round(n * 100) / 100;

  class Problem extends Error {}

  // The account is always kept in dollars. These fixed rates only change how amounts are shown and typed,
  // so your balance never moves because of exchange rates. rate = dollars for one unit.
  const MONEY = {
    GBP: { sign: '£', word: 'pounds', rate: 1.277 },
    USD: { sign: '$', word: 'dollars', rate: 1 },
    EUR: { sign: '€', word: 'euros', rate: 1.0671 },
  };
  const toDollars = (n, code) => (n === null ? null : n * MONEY[code].rate);
  const fromDollars = (n, code) => n / MONEY[code].rate;

  function create(now) {
    return { v: 1, startedAt: now, cash: START, positions: {}, orders: [], log: [], curve: [[now, START]], peak: START, worstDrop: 0, nextId: 1, favourites: ['BTC', 'ETH', 'SOL', 'TSLA', 'GOLD'] };
  }

  // A short position has a negative amount: you sold first and have to buy it back later.
  const equity = (acc, priceOf) => Object.entries(acc.positions).reduce((sum, [id, p]) => sum + p.qty * priceOf(id), acc.cash);
  // The money you put into a trade. With leverage the trade itself is that many times bigger.
  const MAX_LEV = 20;
  const stake = p => Math.abs(p.qty * p.avg) / (p.lev ?? 1);
  // Free money: what you have without open profits, minus what your open trades hold. A trade can lose its stake and no more.
  const power = acc => Math.max(0, Object.values(acc.positions).reduce((sum, p) => sum + p.qty * p.avg - stake(p), acc.cash));
  // The price where 90% of the stake is gone and the trade closes by itself. A buy without leverage has none.
  const wipeout = p => (p.qty > 0 && (p.lev ?? 1) === 1 ? null : p.avg * (1 - Math.sign(p.qty) * .9 / (p.lev ?? 1)));
  // What one piece really brings when you close now: after spread, slippage and the closing fee.
  const exitPrice = (p, m) => m.fillPrice(p.qty < 0, Math.abs(p.qty) * m.price) * (1 - Math.sign(p.qty) * m.fee);
  // The market price where closing gives back exactly what you put in. Past it, you're in profit.
  const breakEven = (p, m) => p.avg * m.price / exitPrice(p, m);
  const profit = (p, price) => (price - p.avg) * p.qty;

  function checkExits(buying, price, stop, target) {
    const below = buying ? stop : target;
    const above = buying ? target : stop;
    if (below != null && !(below > 0 && below < price)) throw new Problem(buying ? 'The stop loss must be below the price.' : 'For a short, the take profit must be below the price.');
    if (above != null && !(above > price)) throw new Problem(buying ? 'The take profit must be above the price.' : 'For a short, the stop loss must be above the price.');
  }

  // Opens or adds to a position. stop and target are percentages away from the price, or null.
  function open(acc, market, id, buying, dollars, now, { stop = null, target = null, lev = 1, why = 'Your order' } = {}) {
    if (!Number.isFinite(dollars) || dollars < 1) throw new Problem('The smallest trade is $1.');
    if (!(lev >= 1 && lev <= MAX_LEV)) throw new Problem(`Leverage goes from 1 to ${MAX_LEV}.`);
    const held = acc.positions[id];
    if (held && held.qty > 0 !== buying) throw new Problem(`You already have a ${held.qty > 0 ? 'buy' : 'short'} open here. Close it first.`);
    for (const pct of [stop, target]) if (pct != null && !(pct > 0 && pct < 1000)) throw new Problem('Enter a percentage above zero.');
    if (buying && stop >= 100) throw new Problem('A stop loss has to be less than 100% away.');
    if (!buying && target >= 100) throw new Problem('A short can gain at most 100%.');
    const free = power(acc);
    if (dollars > free + .005) throw new Problem(`You have $${free.toFixed(2)} free to trade.`);
    const price = market(id).fillPrice(buying, dollars * lev);
    const rate = market(id).fee;
    const size = dollars * lev / (1 + rate) / price;
    const fee = size * price * rate;
    const qty = buying ? size : -size;
    const avg = price * (buying ? 1 + rate : 1 - rate);
    const total = (held?.qty ?? 0) + qty;
    const dir = buying ? 1 : -1;
    const heldCost = (held?.qty ?? 0) * (held?.avg ?? 0);
    acc.cash -= qty * price + fee;
    acc.positions[id] = {
      qty: total,
      avg: (heldCost + qty * avg) / total,
      lev: held ? Math.abs(heldCost + qty * avg) / (stake(held) + size * avg / lev) : lev,
      entry: ((held?.qty ?? 0) * (held?.entry ?? 0) + qty * price) / total,
      stop: stop != null ? price * (1 - dir * stop / 100) : held?.stop ?? null,
      target: target != null ? price * (1 + dir * target / 100) : held?.target ?? null,
      since: held?.since ?? now,
    };
    const entry = { id: acc.nextId++, t: now, kind: buying ? 'buy' : 'short', sym: id, qty: size, price, fee, dollars: size * price, lev, why };
    acc.log.unshift(entry);
    return entry;
  }

  function close(acc, market, id, now, share = 1, why = 'You closed it') {
    const p = acc.positions[id];
    if (!p) throw new Problem('You have nothing open here.');
    const qty = p.qty * share;
    const price = market(id).fillPrice(qty < 0, Math.abs(qty) * market(id).price);
    const fee = Math.abs(qty) * price * market(id).fee;
    const put = stake(p) * share;
    const raw = (price - p.avg) * qty - fee;
    const pnl = Math.max(raw, -put); // a sudden jump can't take more than you put in
    acc.cash += qty * price - fee + pnl - raw;
    if (share >= 1) delete acc.positions[id];
    else p.qty -= qty;
    const entry = { id: acc.nextId++, t: now, kind: 'close', sym: id, qty: Math.abs(qty), price, fee, dollars: Math.abs(qty) * price, pnl, pct: pnl / put * 100, lev: p.lev ?? 1, held: now - p.since, hadStop: p.stop != null, short: qty < 0, why };
    acc.log.unshift(entry);
    return entry;
  }

  function setExits(acc, market, id, stop, target) {
    const p = acc.positions[id];
    if (!p) throw new Problem('You have nothing open here.');
    checkExits(p.qty > 0, market(id).price, stop, target);
    p.stop = stop;
    p.target = target;
  }

  function placeLimit(acc, market, id, buying, dollars, limit, now, exits) {
    if (!(limit > 0)) throw new Problem('Enter the price you want.');
    const price = market(id).price;
    if (buying ? limit >= price : limit <= price) throw new Problem(`To ${buying ? 'buy' : 'short'} at a set price, pick one ${buying ? 'below' : 'above'} the current price.`);
    open(structuredClone(acc), market, id, buying, dollars, now, exits); // refuses an order that couldn't work, changes nothing
    const order = { id: acc.nextId++, t: now, sym: id, buying, dollars, limit, stop: exits?.stop ?? null, target: exits?.target ?? null, lev: exits?.lev ?? 1 };
    acc.orders.push(order);
    return order;
  }

  // Runs on every price. Returns what happened, so the screen can tell you.
  function onPrice(acc, market, id, price, now) {
    const events = [];
    for (const o of acc.orders) {
      if (o.sym !== id || !(o.buying ? price <= o.limit : price >= o.limit)) continue;
      o.done = true;
      try {
        events.push(open(acc, market, id, o.buying, o.dollars, now, { stop: o.stop, target: o.target, lev: o.lev, why: 'Limit order reached your price' }));
      } catch (err) {
        if (!(err instanceof Problem)) throw err;
        const entry = { id: acc.nextId++, t: now, kind: 'cancelled', sym: id, why: `Limit order cancelled. ${err.message}` };
        acc.log.unshift(entry);
        events.push(entry);
      }
    }
    if (events.length) acc.orders = acc.orders.filter(o => !o.done);
    const p = acc.positions[id];
    if (!p) return events;
    const long = p.qty > 0;
    if (p.stop != null && (long ? price <= p.stop : price >= p.stop)) events.push(close(acc, market, id, now, 1, 'Stop loss hit'));
    else if (p.target != null && (long ? price >= p.target : price <= p.target)) events.push(close(acc, market, id, now, 1, 'Take profit hit'));
    else {
      const end = wipeout(p);
      if (end != null && (long ? price <= end : price >= end)) events.push(close(acc, market, id, now, 1, 'Out of money: the trade lost almost all you put in'));
    }
    return events;
  }

  // Moves your trade and orders in one market to a new price level. What you gained or lost so far stays the same.
  // Is this really an account of ours? Files and links can hold anything, so every number the app calculates with is checked.
  function valid(acc, exists) {
    const num = (o, ...keys) => keys.every(k => Number.isFinite(o[k]));
    const maybe = (o, ...keys) => keys.every(k => o[k] == null || Number.isFinite(o[k]));
    const list = x => Array.isArray(x) && x.every(y => y && typeof y === 'object');
    try {
      return acc.v === 1 && num(acc, 'cash', 'startedAt', 'peak', 'worstDrop', 'nextId') && maybe(acc, 'seen', 'market')
        && !Array.isArray(acc.positions) && Object.entries(acc.positions).every(([id, p]) => exists(id) && num(p, 'qty', 'avg', 'entry', 'since') && p.qty !== 0 && p.avg > 0 && maybe(p, 'stop', 'target', 'lev') && (p.lev == null || (p.lev > 0 && p.lev < 21)))
        && list(acc.orders) && acc.orders.every(o => exists(o.sym) && typeof o.buying === 'boolean' && num(o, 'id', 't', 'dollars', 'limit') && maybe(o, 'stop', 'target', 'lev'))
        && list(acc.log) && acc.log.every(e => exists(e.sym) && ['buy', 'short', 'close', 'cancelled'].includes(e.kind) && num(e, 't') && maybe(e, 'price', 'dollars', 'fee', 'pnl', 'pct', 'lev') && typeof e.why === 'string')
        && Array.isArray(acc.curve) && acc.curve.every(c => Array.isArray(c) && c.length === 2 && c.every(Number.isFinite))
        && Array.isArray(acc.favourites) && acc.favourites.every(exists);
    } catch {
      return false;
    }
  }
  const validView = view => !!view && typeof view === 'object' && typeof view.sym === 'string' && Number.isFinite(view.size) && Number.isFinite(view.lev) && (view.list == null || Number.isFinite(view.list));

  // prices = how much higher prices are now. worth = the same for what closing pays, which differs when the fees changed too.
  function rebase(acc, id, prices, worth = prices) {
    const scale = (o, keys) => { for (const k of keys) if (o[k] != null) o[k] *= prices; };
    const p = acc.positions[id];
    if (p) {
      scale(p, ['entry', 'stop', 'target']);
      p.avg *= worth;
      p.qty /= worth;
    }
    for (const o of acc.orders) if (o.sym === id) scale(o, ['limit']);
  }

  function mark(acc, priceOf, now) {
    const value = equity(acc, priceOf);
    acc.peak = Math.max(acc.peak, value);
    acc.worstDrop = Math.max(acc.worstDrop, 1 - value / acc.peak);
    if (now - acc.curve.at(-1)[0] >= 30) {
      acc.curve.push([now, cents(value)]);
      // Keeps the whole story at a lower detail when it gets long.
      if (acc.curve.length > 2000) acc.curve = acc.curve.filter((_, i) => i % 2 === 0 || i > 1800);
    }
    return value;
  }

  function score(acc) {
    const done = acc.log.filter(e => e.kind === 'close');
    const wins = done.filter(e => e.pnl > 0);
    const losses = done.filter(e => e.pnl <= 0);
    const sum = list => list.reduce((s, e) => s + e.pnl, 0);
    return {
      closed: done.length,
      winRate: done.length ? wins.length / done.length : 0,
      avgWin: wins.length ? sum(wins) / wins.length : 0,
      avgLoss: losses.length ? sum(losses) / losses.length : 0,
      fees: acc.log.reduce((s, e) => s + (e.fee ?? 0), 0),
      withStop: done.length ? done.filter(e => e.hadStop).length / done.length : 0,
      worstDrop: acc.worstDrop,
    };
  }

  globalThis.Account = { valid, validView, START, MONEY, toDollars, fromDollars, Problem, create, equity, stake, wipeout, power, profit, exitPrice, breakEven, open, close, setExits, placeLimit, onPrice, rebase, mark, score };
})();
