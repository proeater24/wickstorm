const {initFlow,flowDelta}=require('./flow');
const { randomBytes, createHash, timingSafeEqual, scrypt } = require('node:crypto');
const derive = require('node:util').promisify(scrypt);
require('../app/market.js');
require('../app/account.js');
const symbols = new Set(Market.LIST.map(([s]) => s));
const random = () => randomBytes(32).toString('hex');
const hash = x => createHash('sha256').update(x).digest('hex');
const passwordHash = async (p, salt) => (await derive(p, salt, 32, { N:32768, r:8, p:3, maxmem:64*1024*1024 })).toString('hex');
const valid = a => Account.valid(a, s => symbols.has(s)) && a.curve.length > 0;
const cookie = '__Host-wickstorm';
const failure = 'Check your username and password.';
async function initialize(sql) {
  await sql`CREATE TABLE IF NOT EXISTS players (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), username text UNIQUE NOT NULL,
    salt text NOT NULL, verifier text NOT NULL, recovery text NOT NULL,
    game jsonb, revision integer NOT NULL DEFAULT 0)`;
  await initFlow(sql);
  await sql`CREATE TABLE IF NOT EXISTS sessions (
    token text PRIMARY KEY, player uuid REFERENCES players ON DELETE CASCADE,
    expires timestamptz NOT NULL DEFAULT now() + interval '30 days')`;
  await sql`CREATE TABLE IF NOT EXISTS attempts (bucket text PRIMARY KEY, hits integer, expires timestamptz)`;
}
module.exports = function accounts(sql) {
  let ready;
  return async function handle(req, res) {
    res.setHeader('Cache-Control','private, no-store');
    const fail = (status, error) => res.status(status).json({error});
    if (req.method !== 'POST' || req.headers['x-wickstorm'] !== '1' ||
        req.headers.origin !== 'https://' + req.headers.host ||
        req.headers['content-type']?.split(';')[0] !== 'application/json') return fail(403,'Use Wickstorm to sign in.');
    const b = req.body;
    if (!b || typeof b !== 'object' || Buffer.byteLength(JSON.stringify(b)) > 2000000) return fail(413,'Save too large. Export a backup file.');
    const token = hash(req.cookies?.[cookie] || '');
    const set = value => res.setHeader('Set-Cookie', cookie+'='+value+'; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age='+(value ? 2592000 : 0));
    try {
      await (ready ||= initialize(sql).catch(e => {ready=null; throw e;}));
      if (b.action === 'logout') {
        await sql`DELETE FROM sessions WHERE token=${token}`;
        set(''); return res.json({});
      }
      if (['signup','login','recover','delete'].includes(b.action)) {
        const name = b.action==='delete' ? 'delete_'+token.slice(0,16) : typeof b.name === 'string' ? b.name.trim().toLowerCase() : '';
        const p = b.password;
        if (!/^[a-z0-9_]{3,24}$/.test(name)) return fail(400,'Use 3–24 letters, numbers or underscores.');
        if (typeof p !== 'string' || p.length < 12 || p.length > 128) return fail(400,'Use 12–128 characters for your password.');
        const ip = req.headers['x-vercel-forwarded-for'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress;
        const slot = Math.floor(Date.now()/600000);
        const bucket = hash(slot+':'+ip);
        const target = hash(slot+':name:'+name);
        const limits = await sql`INSERT INTO attempts AS a VALUES
          (${bucket},1,now()+interval '10 minutes'),(${target},1,now()+interval '10 minutes')
          ON CONFLICT(bucket) DO UPDATE SET hits=a.hits+1 RETURNING hits`;
        if (limits.some(x => x.hits>20)) return fail(429,'Too many attempts. Try again in 10 minutes.');
        await sql`DELETE FROM attempts WHERE expires<now()`;
        await sql`DELETE FROM sessions WHERE expires<now()`;
        if (b.action !== 'delete') {
          const code = randomBytes(16).toString('hex');
          const salt = random();
          let user;
          if (b.action === 'signup') {
            if (b.game != null && !valid(b.game)) return fail(400,'This save needs a backup before import. Your original is still on this device.');
            const digest = await passwordHash(p,salt);
            [user] = await sql`INSERT INTO players(username,salt,verifier,recovery,game)
              VALUES (${name},${salt},${digest},${hash(code)},${b.game ? JSON.stringify(b.game) : null}::jsonb)
              ON CONFLICT DO NOTHING RETURNING id,username,game,revision,verifier`;
            if (!user) return fail(409,'That username is taken. Try another or sign in.');
          } else if (b.action === 'recover') {
            const digest = await passwordHash(p,salt);
            [user] = await sql`UPDATE players SET salt=${salt},verifier=${digest},recovery=${hash(code)}
              WHERE username=${name} AND recovery=${hash(String(b.code || '').trim().toLowerCase())}
              RETURNING id,username,game,revision,verifier`;
            if (!user) return fail(401,'Check the username and recovery code.');
            await sql`DELETE FROM sessions WHERE player=${user.id}`;
          } else {
            [user] = await sql`SELECT * FROM players WHERE username=${name}`;
            const check = await passwordHash(p,user?.salt || salt);
            if (!user || !timingSafeEqual(Buffer.from(user.verifier),Buffer.from(check))) return fail(401,failure);
          }
          const key = random();
          const issued = await sql`INSERT INTO sessions(token,player) SELECT ${hash(key)},id FROM players
            WHERE id=${user.id} AND verifier=${user.verifier} RETURNING player`;
          if (!issued.length) return fail(401,failure);
          set(key);
          return res.json({id:user.id, username:name, game:user.game, revision:user.revision, code:b.action==='login'?undefined:code});
        }
      }
      const [player] = await sql`SELECT id,username,game,revision FROM players JOIN sessions ON player=id WHERE token=${token} AND expires>now()`;
      if (b.action === 'session') return res.json(player || {});
      if (!player || b.id !== player.id) return fail(401,'Your session changed. Sign in again.');
      if (b.action === 'save') {
        if (!Number.isSafeInteger(b.revision) || !valid(b.game)) return fail(400,'Cannot sync this game. Save a backup file.');
        const net=b.importing?{}:flowDelta(player.game,b.game,Date.now()/1000);
        const [result] = await sql`WITH saved AS (
          UPDATE players SET game=${JSON.stringify(b.game)}::jsonb, revision=revision+1
          WHERE id=${player.id} AND revision=${b.revision} RETURNING id,revision
        ), writes AS (
          INSERT INTO paper_flow AS f(tick,symbol,actor,amount)
          SELECT floor(extract(epoch FROM now())),key,id,value::integer
          FROM saved CROSS JOIN jsonb_each_text(${JSON.stringify(net)}::jsonb)
          ON CONFLICT(tick,symbol,actor) DO UPDATE
          SET amount=greatest(-20000,least(20000,f.amount+excluded.amount))
          RETURNING symbol
        ), expired AS (
          DELETE FROM paper_flow WHERE tick<extract(epoch FROM now())-600
        )
        SELECT revision, (SELECT count(*)::int FROM writes) AS fills FROM saved`;
        return result ? res.json(result) : fail(409,'A newer save exists on another device.');
      }
      if (b.action === 'delete') {
        if (typeof b.password !== 'string' || b.password.length>128) return fail(400,failure);
        const [row] = await sql`SELECT salt,verifier FROM players WHERE id=${player.id}`;
        const check = await passwordHash(b.password,row.salt);
        if (!timingSafeEqual(Buffer.from(row.verifier),Buffer.from(check))) return fail(403,failure);
        const [checkPosts]=await sql`SELECT to_regclass('public.posts') AS posts`;
        if(checkPosts.posts){
          const files=await sql`SELECT media FROM posts WHERE uid=${player.id} AND media IS NOT NULL`;
          if(files.length)await require('@vercel/blob').del(files.map(x=>x.media));
        }
        await sql`DELETE FROM players WHERE id=${player.id} AND verifier=${check}`;
        set(''); return res.json({});
      }
      return fail(400,'Unknown action.');
    } catch { return fail(503,'Account service unavailable. Try again in a moment.'); }
  };
};
