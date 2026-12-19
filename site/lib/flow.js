require('../app/market.js');
const lookup=new Map(Market.LIST.map((r,i)=>[r[0],i]));
let world;
async function initFlow(sql){
  await sql`CREATE TABLE IF NOT EXISTS paper_flow (
    tick bigint NOT NULL, symbol text NOT NULL, actor uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    amount integer NOT NULL, PRIMARY KEY(tick,symbol,actor))`;
}

// Only new, recent executions backed by changes in inventory can move the market.
// Replayed backups, unfilled orders, old offline stops and duplicate saves don't count.
function flowDelta(old,game,now){
  if(!old || game.startedAt!==old.startedAt || old.market!==2 || game.market!==2)return {};
  const n=game.log.length-old.log.length;
  if(n<=0 || n>40 || game.log[n]?.id!==old.log[0]?.id)return {};
  const totals={}, inventory={};
  for(const f of game.log.slice(0,n).reverse()){
    if(f.kind==='cancelled')continue;
    const id=f.sym;
    if(!lookup.has(id)||!Number.isSafeInteger(f.id)||f.id<old.nextId||f.id>=game.nextId||
      !Number.isFinite(f.qty)||f.qty<=0||!(f.price>0)||!(f.dollars>0)||
      Math.abs(f.price*f.qty-f.dollars)>.01)return {};
    const a=(world ||= new Market.World()).byId[id];
    const pos=inventory[id]??old.positions[id]?.qty??0;
    const closing=f.kind==='close';
    const sign=closing?-Math.sign(pos):f.kind==='buy'?1:-1;
    if(closing ? !pos||f.qty>Math.abs(pos)+1e-8 : (pos*sign<0 || ![1,2,5,10,20].includes(f.lev)))return {};
    inventory[id]=pos+sign*f.qty;
    if(Math.abs(now-f.t)>20)continue;
    const ref=a.priceAt(f.t);
    if(Math.abs(f.price/ref-1)>.08 || Math.abs(f.fee-f.dollars*a.fee)>.01 || !Number.isFinite(f.fee))return {};
    // Quantize before sharing and bound one account's influence.
    totals[id]=(totals[id]||0)+sign*f.dollars;
  }
  for(const [id,qty] of Object.entries(inventory)){
    if(Math.abs(qty-(game.positions[id]?.qty??0))>1e-7)return {};
  }
  return Object.fromEntries(Object.entries(totals).map(([id,v])=>[id,Math.max(-20000,Math.min(20000,Math.round(v)))]).filter(([,v])=>v));
}

async function readFlow(sql){
  const rows=await sql`SELECT symbol, tick::integer AS t, sum(amount)::float8 AS net
    FROM paper_flow WHERE tick>=extract(epoch FROM now())-360
    GROUP BY tick,symbol HAVING sum(amount)<>0 ORDER BY tick,symbol`;
  return rows.map(r=>[r.symbol,r.t,r.net]);
}
module.exports={initFlow,flowDelta,readFlow};
