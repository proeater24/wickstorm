const test = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const accounts = require('../site/lib/accounts');

test('account lifecycle, two devices and lost updates', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const sql=async (parts,...args) => {
    const query = parts.reduce((q,c,i) => q+(i?'$'+i:'')+c,'');
    return (await db.query(query,args)).rows;
  };
  const handle=accounts(sql);
  const client = () => {
    let cookies = {};
    return async (action, data={}, expected=200, origin='https://example.test') => {
      let status=200, result;
      await handle({method:'POST',cookies,body:{action,...data},headers:{
        host:'example.test', origin, 'x-wickstorm':'1','content-type':'application/json','x-forwarded-for':'192.0.2.1'
      }},{
        setHeader(k,v) {
          if (k!=='Set-Cookie') return;
          for (const part of ['Secure','HttpOnly','SameSite=Lax','Path=/']) assert.ok(v.includes(part));
          const [name,key] = v.split(';')[0].split('=');
          cookies = {[name]:key};
        },
        status(n) {status=n;return this;},
        json(v) {result=v;}
      });
      assert.equal(status,expected,action);
      return result;
    };
  };
  const pc=client(), phone=client();
  const credentials={name:'Test_player',password:'example only 12345'};
  const game=Account.create(Date.now()/1000);
  game.cash=12345;game.market=2;
  await pc('signup',credentials,403,'https://different.test');
  await pc('signup',{...credentials,password:'short'},400);
  const user=await pc('signup',{...credentials,game});
  assert.equal(user.username,'test_player');
  assert.ok(user.code && !user.verifier);
  await phone('signup',credentials,409);
  await phone('login',{...credentials,password:'invalid example 12345'},401);
  const second=await phone('login',credentials);
  assert.equal(second.game.cash,12345);
  assert.ok(!second.code && !second.verifier);
  const save={id:user.id,game,revision:0};
  await pc('save',{...save,game:{}},400);
  assert.equal((await pc('save',save)).revision,1);
  await phone('save',save,409);
  const {readFlow}=require('../site/lib/flow');
  assert.deepEqual(await readFlow(sql),[]);
  const market=new Market.World(), now=Date.now()/1000;
  market.moveTo(now);
  const m=id=>market.byId[id];
  Account.open(game,m,'BTC',true,500,now);
  const filled=await pc('save',{...save,revision:1});
  assert.equal(filled.fills,1);
  const trades=await readFlow(sql);
  assert.equal(trades.length,1);
  assert.equal(trades[0][0],'BTC');
  assert.equal(trades[0][2],500);
  await phone('save',{...save,revision:1},409);
  await pc('save',{...save,revision:2});
  assert.deepEqual(await readFlow(sql),trades);
  Account.close(game,m,'BTC',now,.5);
  Account.open(game,m,'ETH',false,200,now);
  await pc('save',{...save,revision:3});
  const net=async id=>(await readFlow(sql)).reduce((s,[sym,t,n])=>s+(sym===id?n:0),0);
  assert.equal(await net('BTC'),250);
  assert.equal(await net('ETH'),-200);
  Account.close(game,m,'ETH',now);
  await pc('save',{...save,revision:4});
  assert.equal(await net('ETH'),0);
  Account.placeLimit(game,m,'SOL',true,100,m('SOL').price*.9,now,{});
  await pc('save',{...save,revision:5});
  assert.equal(await net('SOL'),0);
  await pc('logout');
  await pc('save',save,401);
  const reset={...credentials,password:'changed example 4567',code:user.code};
  const recovered=await pc('recover',reset);
  assert.notEqual(recovered.code,user.code);
  await phone('recover',reset,401);
  assert.deepEqual(await phone('session'),{});
  await pc('delete',{id:user.id,password:credentials.password},403);
  await pc('delete',{id:user.id,password:reset.password});
  assert.deepEqual(await pc('session'),{});
  await phone('login',reset,401);
});
