// Liquidity providers quote a common reference path. Live bot and player fills move the traded midpoint.
// Plain script, no modules, so index.html also works when opened straight from a folder.
(() => {
  'use strict';

  const TICK = .25; // seconds between price changes
  const OPENED = 1797638400; // 19 December 2026, when every market stood at its starting price
  // wild: how much normal-market time one real minute is worth, as a square root. uneven: how much wild and quiet spells differ.
  const RULES = {
    wild: 31, even: .4, far: 80, uneven: .5, trend: 2 ** 16, runs: true,
    spread: .2, push: .012, fees: { Crypto: .00005, Stocks: .0001, Commodities: .0001, Currencies: .00005 },
  };
  // The market before breakouts and lower fees. Only used once, to move trades that were open back then.
  const OLD_RULES = {
    wild: 12, even: .75, far: 180, uneven: .8, trend: 2 ** 18, runs: false,
    spread: 1, push: .04, fees: { Crypto: .001, Stocks: .0002, Commodities: .0002, Currencies: .00005 },
  };
  // Breakouts: in most half hours each market squeezes a big part of its movement into one run of a few minutes.
  const RUN = { every: 1800, chance: .9, squeeze: 1300, shortest: 200, longest: 480, steady: .75 };
  const BOTS_EACH = 150;
  const WEEK = 604800;
  const slot = (t, size) => (size === WEEK ? Math.floor((t - 345600) / WEEK) * WEEK + 345600 : Math.floor(t / size) * size); // weeks start on Monday

  // id, name, group, starting price (18 December 2026), typical daily move in %, decimals, spread in %, colour
  const LIST = [
    ['BTC', 'Bitcoin', 'Crypto', 45775, 3.1, 2, .01, '#f7931a'],
    ['ETH', 'Ethereum', 'Crypto', 1517.3, 3.2, 2, .01, '#8a92f0'],
    ['SOL', 'Solana', 'Crypto', 57.79, 3.5, 3, .02, '#a974ff'],
    ['XRP', 'XRP', 'Crypto', .7707, 3.3, 4, .02, '#9fb4c4'],
    ['BNB', 'BNB', 'Crypto', 442.8, 3.2, 2, .02, '#f0b90b'],
    ['DOGE', 'Dogecoin', 'Crypto', .04789, 4, 5, .03, '#d9b64a'],
    ['ADA', 'Cardano', 'Crypto', .13054, 3.9, 5, .03, '#4c8dff'],
    ['AVAX', 'Avalanche', 'Crypto', 6.053, 4.7, 3, .04, '#ff5a5f'],
    ['LINK', 'Chainlink', 'Crypto', 7.821, 3.8, 3, .03, '#4f7cff'],
    ['LTC', 'Litecoin', 'Crypto', 42.05, 3.9, 2, .03, '#8fa6c9'],
    ['DOT', 'Polkadot', 'Crypto', .5838, 4.6, 4, .04, '#ff4fa3'],
    ['SHIB', 'Shiba Inu', 'Crypto', .00000322, 5.5, 10, .06, '#ff8a3c'],
    ['PEPE', 'Pepe', 'Crypto', .00000392, 9, 10, .08, '#5bbf4a'],
    ['BONK', 'Bonk', 'Crypto', .00000196, 7.4, 10, .08, '#ffb03a'],
    ['TRX', 'TRON', 'Crypto', .2809, 1.8, 5, .02, '#ff4d4d'],
    ['TON', 'Toncoin', 'Crypto', .7482, 4, 4, .04, '#3aa8f0'],
    ['NEAR', 'NEAR Protocol', 'Crypto', 2.347, 6.3, 4, .05, '#6fe0b0'],
    ['ATOM', 'Cosmos', 'Crypto', .9551, 4.2, 4, .04, '#a3a9d6'],
    ['UNI', 'Uniswap', 'Crypto', 4.377, 5.4, 3, .04, '#ff5cc4'],
    ['AAVE', 'Aave', 'Crypto', 97.12, 4.6, 2, .04, '#9c8cff'],
    ['SUI', 'Sui', 'Crypto', .5892, 4.8, 4, .04, '#5fb7ff'],
    ['APT', 'Aptos', 'Crypto', .3627, 5.3, 4, .05, '#7fd8cf'],
    ['ARB', 'Arbitrum', 'Crypto', .10892, 4.8, 5, .05, '#53a6ee'],
    ['BCH', 'Bitcoin Cash', 'Crypto', 178.77, 4.8, 2, .04, '#59c27a'],
    ['XLM', 'Stellar', 'Crypto', .118, 3.8, 5, .04, '#b8c4cf'],
    ['HBAR', 'Hedera', 'Crypto', .04762, 5.2, 5, .05, '#a9b1ba'],
    ['FIL', 'Filecoin', 'Crypto', .4678, 5.4, 4, .05, '#3fb4ff'],
    ['INJ', 'Injective', 'Crypto', 4.884, 5.5, 3, .05, '#36c6f0'],
    ['RENDER', 'Render', 'Crypto', 1.059, 4.6, 4, .05, '#ff6a55'],
    ['HYPE', 'Hyperliquid', 'Crypto', 66.51, 3.7, 3, .04, '#86efd2'],
    ['AAPL', 'Apple', 'Stocks', 337.76, 1.4, 2, .01, '#c9d1d9'],
    ['MSFT', 'Microsoft', 'Stocks', 452.15, 2, 2, .01, '#57a9ff'],
    ['NVDA', 'NVIDIA', 'Stocks', 141.22, 4, 2, .01, '#83c926'],
    ['AMZN', 'Amazon', 'Stocks', 264.38, 2.2, 2, .01, '#ffa726'],
    ['GOOGL', 'Alphabet', 'Stocks', 282.49, 2.7, 2, .01, '#6ba4ff'],
    ['META', 'Meta', 'Stocks', 712.46, 2.8, 2, .01, '#4a90ff'],
    ['TSLA', 'Tesla', 'Stocks', 393.33, 3.5, 2, .01, '#ff4f5e'],
    ['AMD', 'AMD', 'Stocks', 512.84, 4.5, 2, .02, '#ff8552'],
    ['NFLX', 'Netflix', 'Stocks', 61.53, 2, 2, .02, '#f0444f'],
    ['COIN', 'Coinbase', 'Stocks', 93.67, 4.5, 2, .03, '#4b7dff'],
    ['HOOD', 'Robinhood', 'Stocks', 73.14, 4.2, 2, .03, '#b7e04a'],
    ['PLTR', 'Palantir', 'Stocks', 204.26, 3.5, 2, .02, '#b4bdc6'],
    ['RBLX', 'Roblox', 'Stocks', 71.85, 4.6, 2, .03, '#e3e8ed'],
    ['INTC', 'Intel', 'Stocks', 58.8, 4.5, 2, .02, '#3fa2ff'],
    ['DIS', 'Disney', 'Stocks', 129.12, 1.5, 2, .02, '#7c9cff'],
    ['NKE', 'Nike', 'Stocks', 31.75, 2.5, 2, .03, '#ff9a4d'],
    ['SBUX', 'Starbucks', 'Stocks', 104.88, 1.8, 2, .02, '#3fb37f'],
    ['MCD', "McDonald's", 'Stocks', 282.6, 1.6, 2, .02, '#ffc629'],
    ['KO', 'Coca-Cola', 'Stocks', 93.38, 1.1, 2, .02, '#ff5252'],
    ['WMT', 'Walmart', 'Stocks', 121.78, 1.5, 2, .02, '#4f9dff'],
    ['JPM', 'JPMorgan Chase', 'Stocks', 304.23, 1.6, 2, .02, '#c2a98a'],
    ['V', 'Visa', 'Stocks', 428.21, 1.5, 2, .02, '#7489ff'],
    ['UBER', 'Uber', 'Stocks', 59.83, 1.8, 2, .02, '#d3d9df'],
    ['SPOT', 'Spotify', 'Stocks', 598.79, 2.5, 2, .03, '#2fd566'],
    ['SPY', 'S&P 500 fund', 'Stocks', 727.39, 1.2, 2, .01, '#8fb7ff'],
    ['QQQ', 'Nasdaq 100 fund', 'Stocks', 677.9, 1.8, 2, .01, '#5fd0e6'],
    ['GOLD', 'Gold', 'Commodities', 3675.1, 1.6, 2, .02, '#f2c14b'],
    ['SILVER', 'Silver', 'Commodities', 43.1, 3, 3, .03, '#cfd6dc'],
    ['PLAT', 'Platinum', 'Commodities', 1321.1, 2.4, 2, .04, '#b3c7d6'],
    ['COPPER', 'Copper', 'Commodities', 5.466, 1.7, 4, .03, '#e08a5b'],
    ['OIL', 'Crude oil', 'Commodities', 81.05, 2.8, 2, .03, '#a08bd0'],
    ['GAS', 'Natural gas', 'Commodities', 3.571, 3.6, 3, .05, '#58c7e8'],
    ['EUR', 'Euro', 'Currencies', 1.0671, .4, 5, .008, '#6f95ff'],
    ['GBP', 'British pound', 'Currencies', 1.277, .4, 5, .008, '#ff7a8a'],
    ['CHF', 'Swiss franc', 'Currencies', 1.1504, .4, 5, .01, '#ff6b6b'],
    ['AUD', 'Australian dollar', 'Currencies', .6462, .5, 5, .01, '#ffd166'],
    ['NZD', 'New Zealand dollar', 'Currencies', .5355, .5, 5, .012, '#7fd1ae'],
    ['CAD', 'Canadian dollar', 'Currencies', .6933, .3, 5, .01, '#ff8c8c'],
  ];

  const KINDS = {
    chaser: 'Trend chasers',
    dipper: 'Dip buyers',
    bargain: 'Bargain hunters',
    gut: 'Attention traders',
    holder: 'Long-term holders',
  };
  const MIX = ['chaser', 'chaser', 'chaser', 'dipper', 'dipper', 'bargain', 'gut', 'gut', 'gut', 'holder'];
  const FIRST = 'ava ben cleo dan ella finn gia hugo iris jude kai lena milo nora omar pia quinn remy sam tess uma vik wren yara zane luca mina theo noor axel'.split(' ');
  const LAST = 'trades _fx .eth 88 _moon swing hodl cap 247 plays _jr dip charts .sol longs lab 77 scalps'.split(' ');


  // A number from 0 to 1 that looks random but is always the same for the same input, on every device.
  function dice(a, b, c, d) {
    let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b);
    for (const n of [b, c, d]) {
      h = Math.imul(h ^ n, 0xcc9e2d51);
      h ^= h >>> 15;
    }
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // A number spread like a bell curve around 0.
  function bell(a, b, c) {
    return Math.sqrt(-2 * Math.log(1 - dice(a, b, c, 1))) * Math.cos(2 * Math.PI * dice(a, b, c, 2));
  }

  // The price line is a sum of bumps: one that lasts 4 years, two of 2 years inside it, and so on down to a split second.
  // For the first day their heights follow a random walk, so outside a breakout the last move says nothing about the next one.
  const LENGTHS = Array.from({ length: 34 }, (_, k) => 2 ** (27 - k));
  // The market's own clock runs fast in wild spells and slow in quiet ones. Every piece of time is split unevenly in two, again and again.
  const SPLITS = Array.from({ length: 14 }, (_, k) => 2 ** (16 - k));

  class Asset {
    constructor([id, name, group, anchor, daily, decimals, spread, color], nr, rules = RULES) {
      Object.assign(this, { id, name, group, anchor, decimals, color, nr, rules });
      this.spread = spread / 100 * rules.spread;
      this.vol = 3 * (Math.max(1, daily) / 3) ** rules.even / 100 * rules.wild / Math.sqrt(1440); // typical move in one real minute, with calm markets livened up a little
      this.ticket = { Crypto: 900, Stocks: 1600, Commodities: 2400, Currencies: 5200 }[group]; // usual bot order in dollars
      this.fee = rules.fees[group]; // part of each trade
      this.far = this.vol * rules.far; // soft limit on how far the price gets from its start: about 6 times up or down for Bitcoin
      this.heights = LENGTHS.map(len => .5 * this.vol * Math.sqrt(Math.min(len, rules.trend) / 60));
      this.shift = Math.floor(dice(nr, 1, 2, 3) * 4e7); // so markets don't all turn at the same moment
      this.which = new Float64Array(LENGTHS.length).fill(-1);
      this.bump = new Float64Array(LENGTHS.length);
      this.piece = new Float64Array(SPLITS.length).fill(-1);
      this.share = new Float64Array(SPLITS.length);
      this.zero = 0;
      this.zero = this.path(OPENED);
      this.bots = Array.from({ length: BOTS_EACH }, (_, i) => this.bot(i));
      this.moveTo(OPENED);
    }

    // Neighbouring times share most splits and bumps, so both are kept until they change.
    ownTime(t) {
      const { piece, share } = this;
      let from = Math.floor(t / SPLITS[0]) * SPLITS[0];
      let amount = SPLITS[0];
      for (let k = 0; k < SPLITS.length; k++) {
        const x = t / SPLITS[k];
        const i = Math.floor(x);
        if (piece[k] !== i) {
          piece[k] = i;
          share[k] = 1 / (1 + Math.exp(bell(this.nr, 100 + k, i) * this.rules.uneven));
        }
        if (x - i < .5) amount *= share[k];
        else {
          from += amount * share[k];
          amount *= 1 - share[k];
        }
      }
      const half = SPLITS.at(-1) / 2;
      return from + amount * (t / half - Math.floor(t / half));
    }

    walk(time) {
      const { which, bump } = this;
      const t = this.ownTime(time);
      let sum = 0;
      for (let k = 0; k < LENGTHS.length; k++) {
        const x = t / LENGTHS[k];
        const i = Math.floor(x);
        if (which[k] !== i) {
          which[k] = i;
          bump[k] = this.heights[k] * bell(this.nr, k, i);
        }
        sum += bump[k] * (1 - Math.abs(2 * (x - i) - 1));
      }
      return sum;
    }

    // The breakout of one half hour: when it runs and from which level to which. Its size and direction are as random as all the rest.
    findRun(nr) {
      const roll = n => dice(this.nr, 500, nr, n);
      if (!this.rules.runs || roll(1) > RUN.chance) return { nr, from: RUN.every, last: 0, squeeze: 0, pace: 1 };
      const last = RUN.shortest + roll(2) * (RUN.longest - RUN.shortest);
      const from = roll(3) * (RUN.every - last);
      const squeeze = RUN.squeeze * (.6 + roll(4) * .4);
      const pace = (RUN.every - squeeze) / (RUN.every - last);
      const start = nr * RUN.every + from * pace;
      return { nr, from, last, squeeze, pace, start, low: this.walk(start), high: this.walk(start + squeeze) };
    }

    path(time) {
      const t = time + this.shift;
      const nr = Math.floor(t / RUN.every);
      if (this.run?.nr !== nr) this.run = this.findRun(nr);
      const { from, last, squeeze, pace, start, low, high } = this.run;
      const s = t - nr * RUN.every;
      if (s <= from) return this.walk(nr * RUN.every + s * pace) - this.zero;
      if (s >= from + last) return this.walk(start + squeeze + (s - from - last) * pace) - this.zero;
      const v = (s - from) / last;
      const done = v * v * (3 - 2 * v); // starts slowly, then speeds up, so you can see it coming
      return RUN.steady * (low + (high - low) * done) + (1 - RUN.steady) * this.walk(start + squeeze * done) - this.zero;
    }

    logAt(t) {
      return this.far * Math.tanh(this.path(t) / this.far);
    }

    // Each fill consumes liquidity. The same signed size has opposite effects
    // on the two sides. The book refills over 90 seconds and one burst is bounded.
    pressure(t,orders){
      let net=0;
      for(let i=orders.length-1;i>=0;i--){
        const f=orders[i],age=t-f.t;
        if(age>=90)break;
        if(age<0)continue;
        net+=(f.buying?1:-1)*Math.sqrt(f.dollars/this.ticket)*(1-age/90)**3;
      }
      return net;
    }

    impactAt(t){
      const bots=this.flow?this.pressure(t,this.flow.tape):0;
      const players=this.players?this.pressure(t,this.players):0;
      return .018*Math.tanh((bots+players)*Math.min(.00065,this.vol*.025)/.018);
    }

    priceAt(t) {
      return this.anchor * Math.exp(this.logAt(t)+this.impactAt(t));
    }

    // Resume only the bots with decisions due. Older bars use the reference
    // path, so opening a daily chart doesn't replay years of order books.
    startFlow(t){
      const start=t-360;
      this.flow={states:[],tape:[],time:start,next:start};
      for(const bot of this.bots){
        const cycle=Math.floor((start-bot.offset)/(bot.pace*bot.span));
        this.flow.states.push({bot,cycle,next:start});
      }
      this.advanceFlow(t);
    }

    advanceFlow(t){
      const f=this.flow;
      if(!f || t<f.time || t-f.time>360)return this.startFlow(t);
      f.time=t;
      if(t<f.next)return;
      f.next=Infinity;
      const length=f.tape.length;
      for(const state of f.states){
        if(state.next<=t){
          const {bot}=state;
          do{
            const result=this.session(bot,state.cycle,t,state);
            for(const fill of result.fills)if(fill.t>t-360)f.tape.push(fill);
            if(state.j===bot.span){
              state.cycle++;state.j=0;
              state.next=bot.offset+state.cycle*bot.pace*bot.span;
            }
          }while(state.next<=t);
        }
        f.next=Math.min(f.next,state.next);
      }
      if(length!==f.tape.length)f.tape.sort((a,b)=>a.t-b.t||a.id-b.id);
      while(f.tape.length && f.tape[0].t<=t-360)f.tape.shift();
    }

    moveTo(t) {
      if(this.flow && t>=this.flow.time)this.advanceFlow(t);
      this.now = t;
      this.price = this.priceAt(t);
    }

    get bid() {
      return this.price * (1 - this.spread / 2);
    }

    get ask() {
      return this.price * (1 + this.spread / 2);
    }

    // What you would really get: bigger orders push the price against you (slippage).
    fillPrice(buying, dollars) {
      // Charge half the expected book displacement in the average execution.
      // Buying and immediately unwinding against one's own print has a cost.
      const half=this.flow?.tape ? Math.min(.00065,this.vol*.025)*.5*Math.sqrt(Math.min(20000,dollars)/this.ticket) : 0;
      return this.execution(this.price*Math.exp(buying?half:-half),buying,dollars);
    }

    execution(mid,buying,dollars) {
      const push = this.vol * this.rules.push * Math.sqrt(dollars / (this.ticket * 200));
      return buying ? mid*(1+this.spread/2)*(1+push) : mid*(1-this.spread/2)*(1-push);
    }

    // The newest candles up to now. Each one starts where the one before ended.
    candles(size, count) {
      const step = Math.max(TICK, size / (size < 3600 ? 120 : 24));
      const out = [];
      let t = slot(this.now, size) - (count - 1) * size;
      let o = this.priceAt(t);
      for (; t <= this.now; t += size) {
        const end = Math.min(t + size, this.now);
        let h = o, l = o;
        for (let s = t + step; s < end; s += step) {
          const p = this.priceAt(s);
          if (p > h) h = p;
          else if (p < l) l = p;
        }
        const c = this.priceAt(end);
        h = Math.max(h, c);
        l = Math.min(l, c);
        const busy = .5 + (h / l - 1) / (this.vol * Math.sqrt(size / 60)) * .5; // big moves come with many trades
        out.push({ t, o, h, l, c, v: this.ticket * (end - t) * busy * (.7 + dice(this.nr, 77, t / 5, size) * .6) });
        o = c;
      }
      return out;
    }

    bot(i) {
      const roll = n => dice(this.nr, 1000 + i, n, 9);
      const kind = MIX[Math.floor(roll(1) * MIX.length)];
      return {
        i,
        kind,
        name: FIRST[Math.floor(roll(2) * FIRST.length)] + LAST[Math.floor(roll(3) * LAST.length)] + (i + 1),
        look: kind === 'bargain' ? 21600 : [15, 60, 300][Math.floor(roll(4) * 3)], // how far back they compare the price, in seconds
        pace: Math.round(({chaser:14,dipper:23,gut:18,bargain:95,holder:3600})[kind]*(.55+roll(5))),
        delay: .08 + roll(8)*.8,
        bias: roll(9), // tendency to bank small profits and give losers more room
        span: 18+Math.floor(roll(10)*25),
        offset: Math.floor(roll(11)*10000),
        nerve: .2 + roll(6) * .8, // how big a move must be before they react
        size: .3 + roll(7) ** 3 * 5,
      };
    }

    // Staggered sessions bound the replay cost. Each starts flat and exits on its
    // final decision, so opening the app halfway through gives the same inventory.
    session(bot, cycle, until=this.now, state={}) {
      const key=1000+bot.i, start=cycle*bot.span;
      const draw=(n,k)=>dice(this.nr,key,n,k);
      const capital=this.ticket*bot.size*(.5+draw(start,21));
      const risk=this.vol*Math.sqrt(bot.pace/60)*(.7+bot.nerve);
      const style=bot.kind, patient=style==='holder';
      let qty=0, avg=0, cash=capital, pending=0, cooldown=0;
      if(state.j)({qty,avg,cash,pending,cooldown}=state);
      const fills=[];
      let j=state.j||0;
      for(;j<bot.span;j++){
        const n=start+j, last=j===bot.span-1;
        const t=bot.offset+n*bot.pace+Math.floor(draw(n,22)*bot.pace*.85/TICK)*TICK;
        if(t>until){state.next=t;break;}
        if(!qty && (last || j<cooldown || draw(n,23)<.22))continue;
        const log=this.logAt(t), mid=this.anchor*Math.exp(log);
        const seen=t-Math.round(bot.delay*Math.min(12,bot.pace/3)/TICK)*TICK;
        const signal=(this.logAt(seen)-this.logAt(seen-bot.look))/(this.vol*Math.sqrt(bot.look/60));
        const change=qty?Math.log(mid/avg):0;
        let reason='', amount=0, sold=0;
        if(qty){
          const stop=risk*(1.3+bot.bias*2.6), take=risk*(2.6-bot.bias*1.7);
          if(last || change < -stop){
            reason=last?'Session close':'Stop';sold=qty;
          }else if(change>take && draw(n,24)<.35+.5*bot.bias){
            sold=draw(n,25)<.48?qty/2:qty;
            reason=sold===qty?'Take profit':'Trim';
          }else if(!patient && style==='chaser' && signal < -bot.nerve && draw(n,26)>.4){
            reason='Reversal';sold=qty;
          }else if(pending>0){
            reason='Split fill';amount=pending;
          }else if(style==='dipper' && signal < -bot.nerve && change<0 && cash>capital*.22){
            reason='Average down';amount=cash*.6;
          }
        }else{
          // Delay and hesitation differ across traders, even on the same move.
          const reaction=signal+(draw(n,27)-.5)*.35;
          if(style==='chaser' && reaction>bot.nerve)reason='Momentum';
          if(style==='dipper' && reaction< -bot.nerve)reason='Dip';
          if(style==='bargain' && reaction< -bot.nerve*.75)reason='Value';
          if(style==='gut' && draw(n,28)<Math.min(.85,.06+Math.abs(signal)*.28))reason='Attention';
          if(patient && draw(n,29)<.25)reason='Accumulate';
          if(reason){
            amount=cash*(.32+.66*draw(n,30));
            if(amount>this.ticket*.6 && draw(n,31)<.65){
              pending=amount*(.25+.4*draw(n,32));amount-=pending;
            }
          }
        }
        if(!reason)continue;
        const buying=amount>0;
        if(!buying || reason==='Split fill')pending=0;
        const dollars=buying?Math.min(amount,cash)/(1+this.fee):sold*mid;
        const price=this.execution(mid,buying,dollars);
        const units=buying?dollars/price:sold;
        if(buying){
          avg=(qty*avg+units*price*(1+this.fee))/(qty+units);
          qty+=units;cash-=units*price*(1+this.fee);
        }else{
          qty-=units;cash+=units*price*(1-this.fee);
          if(!qty)cooldown=j+2+Math.floor(draw(n,33)*3);
        }
        fills.push({t,id:bot.i,name:bot.name,kind:style,buying,price,units,dollars:price*units,qty,cash,reason});
      }
      Object.assign(state,{qty,avg,cash,pending,cooldown,j});
      return {qty,fills};
    }

    crowd() {
      const groups=Object.fromEntries(Object.entries(KINDS).map(([kind,label])=>[kind,{label,count:0,holding:0}]));
      const tape=[];
      for(const bot of this.bots){
        const cycle=t=>Math.floor((t-bot.offset)/(bot.pace*bot.span));
        const current=cycle(this.now);
        const group=groups[bot.kind];
        group.count++;
        if(this.flow && this.flow.time===this.now){
          if(this.flow.states[bot.i].qty>0)group.holding++;
          continue;
        }
        for(let k=cycle(this.now-120);k<=current;k++){
          const result=this.session(bot,k);
          if(k===current && result.qty>0)group.holding++;
          for(const fill of result.fills)if(fill.t>this.now-120)tape.push(fill);
        }
      }
      if(this.flow && this.flow.time===this.now)tape.push(...this.flow.tape.filter(f=>f.t>this.now-120));
      tape.sort((a,b)=>a.t-b.t || a.id-b.id);
      const recent=tape.filter(x=>x.t>this.now-60);
      return {groups:Object.values(groups),tape,buying:recent.length?recent.filter(x=>x.buying).length/recent.length:.5};
    }

    // Order book, thicker at round prices like in real markets.
    book(levels, tape=[]) {
      // Aggressive fills consume near-side depth. Liquidity replenishes over seconds.
      const consumed=dir=>tape.reduce((sum,f)=>sum+(f.buying===(dir>0)?f.dollars*Math.exp((f.t-this.now)/6):0),0);
      const pressure={1:consumed(1),'-1':consumed(-1)};
      const step = Math.max(10 ** -this.decimals, this.price * Math.max(this.spread, this.vol * .03));
      const side = dir => Array.from({ length: levels }, (_, i) => {
        const price = (dir > 0 ? this.ask : this.bid) + dir * step * i;
        const slot = Math.round(price / step);
        const wobble = Math.abs(Math.sin(slot * 12.9898 + Math.floor(this.now / 2) * .7) * 43758.5453) % 1;
        const depth=1/(1+pressure[dir]/(this.ticket*4*(i+1)**2));
        return { price, dollars: depth * this.ticket * (2 + i * .8) * (.5 + wobble * 1.5) * (slot % 10 === 0 ? 2.4 : 1) };
      });
      return { asks: side(1), bids: side(-1) };
    }
  }

  class World {
    constructor() {
      this.assets = LIST.map((row, nr) => new Asset(row, nr + 1));
      this.byId = Object.fromEntries(this.assets.map(a => [a.id, a]));
      this.now = OPENED;
    }

    syncPlayers(rows){
      const byId=new Map();
      for(const [id,t,net] of rows){
        if(!Number.isFinite(t)||!Number.isFinite(net)||!net)continue;
        if(!byId.has(id))byId.set(id,[]);
        byId.get(id).push({t,dollars:Math.abs(net),buying:net>0});
      }
      for(const a of this.assets)a.players=(byId.get(a.id)||[]).sort((a,b)=>a.t-b.t);
    }

    get bots() {
      return this.assets.length * BOTS_EACH;
    }

    // Moves the market to the given time. onPrice hears every price of the watched markets on the way there,
    // so stops and limits also work for the time the app was closed.
    moveTo(time, watched = [], onPrice = () => {}) {
      const end = Math.floor(time / TICK) * TICK;
      const step = Math.max(TICK, Math.ceil((end - this.now) / 2e5 / TICK) * TICK); // after a long time away, a price every few seconds
      if (watched.length) {
        for (let t = this.now + step; t < end; t += step) {
          for (const a of watched) {
            a.moveTo(t);
            onPrice(a, a.price, t);
          }
        }
      }
      this.now = end;
      for (const a of this.assets) a.moveTo(end);
      for (const a of watched) onPrice(a, a.price, end);
    }
  }

  // What a market cost under the old rules, for trades opened back then.
  const oldAsset = (id, t) => {
    const i = LIST.findIndex(row => row[0] === id);
    const a = new Asset(LIST[i], i + 1, OLD_RULES);
    a.moveTo(t);
    return a;
  };

  globalThis.Market = { World, KINDS, LIST, TICK, OPENED, slot, oldAsset };
})();
