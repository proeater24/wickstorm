const {neon}=require('@neondatabase/serverless');
const {put,get,del}=require('@vercel/blob');
const {createHash,randomUUID}=require('node:crypto');
let ready;
async function init(sql){
  await sql`CREATE TABLE IF NOT EXISTS profiles(uid uuid PRIMARY KEY REFERENCES players ON DELETE CASCADE,display text,bio text,style text,avatar text,accent text)`;
  await sql`CREATE TABLE IF NOT EXISTS posts(pid serial PRIMARY KEY,uid uuid REFERENCES players ON DELETE CASCADE,body text,media text,kind text,created timestamptz DEFAULT now())`;
  await sql`CREATE TABLE IF NOT EXISTS replies(cid serial PRIMARY KEY,pid integer REFERENCES posts ON DELETE CASCADE,uid uuid REFERENCES players ON DELETE CASCADE,body text,created timestamptz DEFAULT now())`;
  await sql`CREATE TABLE IF NOT EXISTS hearts(pid integer REFERENCES posts ON DELETE CASCADE,uid uuid REFERENCES players ON DELETE CASCADE,PRIMARY KEY(pid,uid))`;
  await sql`CREATE TABLE IF NOT EXISTS connections(uid uuid REFERENCES players ON DELETE CASCADE,target uuid REFERENCES players ON DELETE CASCADE,kind text,PRIMARY KEY(uid,target))`;
  await sql`CREATE TABLE IF NOT EXISTS flags(uid uuid REFERENCES players ON DELETE CASCADE,pid integer REFERENCES posts ON DELETE CASCADE,PRIMARY KEY(uid,pid))`;
}
const str=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';
module.exports=async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  const fail=(s,error)=>res.status(s).json({error});
  const asset=req.method==='GET'&&req.query.media;
  if(!asset&&(req.method!=='POST'||req.headers.origin!=='https://'+req.headers.host||req.headers['x-wickstorm']!=='1'))return fail(403,'Open Wickstorm first.');
  try{
    const sql=neon(process.env.DATABASE_URL);
    const token=createHash('sha256').update(req.cookies?.['__Host-wickstorm']||'').digest('hex');
    const [me]=await sql`SELECT id,username FROM players JOIN sessions ON player=id WHERE token=${token} AND expires>now()`;
    if(!me)return fail(401,'Please sign in again.');
    const uid=me.id,b=req.body||{},action=b.action;
    if(!asset&&b.me!==me.username)return fail(401,'Account changed. Reload Wickstorm.');
    await (ready ||= init(sql).catch(e=>{ready=null;throw e}));
    const pid=Number(asset||b.pid)||0;
    if(asset||['reply','comments','like','remove','report','erase'].includes(action)){
      const [post]=await sql`SELECT * FROM posts p WHERE pid=${pid} AND NOT EXISTS(SELECT FROM connections c WHERE kind='block' AND ((c.uid=${uid} AND target=p.uid) OR (target=${uid} AND c.uid=p.uid)))`;
      if(!post)return fail(404,'Post unavailable.');
      if(asset){
        if(!post.media)return res.status(404).end();
        const blob=await get(post.media,{access:'private'});
        if(!blob)return res.status(404).end();
        const file=Buffer.from(await new Response(blob.stream).arrayBuffer());
        res.setHeader('Content-Type',post.kind);
        res.setHeader('X-Content-Type-Options','nosniff');
        res.setHeader('Accept-Ranges','bytes');
        const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'');
        if(!range)return res.end(file);
        const start=+range[1],end=Math.min(file.length-1,range[2]?+range[2]:file.length-1);
        if(start>end)return res.status(416).end();
        res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+file.length);
        return res.status(206).end(file.subarray(start,end+1));
      }
      if(action==='remove'&&post.uid===uid){
        if(post.media)await del(post.media);
        await sql`DELETE FROM posts WHERE pid=${pid} AND uid=${uid}`;
      }else if(action==='like'){
        if(b.on)await sql`INSERT INTO hearts VALUES(${pid},${uid}) ON CONFLICT DO NOTHING`;
        else await sql`DELETE FROM hearts WHERE uid=${uid} AND pid=${pid}`;
      }else if(action==='report'){
        await sql`INSERT INTO flags VALUES(${uid},${pid}) ON CONFLICT DO NOTHING`;
      }else if(['comments','reply','erase'].includes(action)){
        if(action==='reply'){
          const body=str(b.body,420);
          if(!body)return fail(400,'Write a comment first.');
          const rows=await sql`INSERT INTO replies(uid,pid,body) SELECT ${uid},${pid},${body} WHERE (SELECT count(*) FROM replies WHERE uid=${uid} AND created>now()-interval '1 minute')<8 RETURNING cid`;
          if(!rows.length)return fail(429,'Take a minute before commenting again.');
        }
        if(action==='erase')await sql`DELETE FROM replies WHERE cid=${b.cid} AND pid=${pid} AND (uid=${uid} OR ${post.uid}=${uid})`;
        const replies=await sql`SELECT cid,username,body FROM replies r JOIN players ON id=r.uid WHERE pid=${pid} AND NOT EXISTS(SELECT FROM connections c WHERE kind='block' AND ((c.uid=${uid} AND target=r.uid) OR (target=${uid} AND c.uid=r.uid))) ORDER BY cid DESC LIMIT 60`;
        return res.json({replies});
      }else return fail(403,'Only the author can remove this post.');
      return res.json({});
    }
    if(action==='edit'){
      const pic=str(b.avatar,24000);
      if(pic&&!/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(pic))return fail(400,'Choose another photo.');
      const color=/^#[0-9a-f]{6}$/i.test(b.accent)?b.accent:'#16d98a';
      await sql`INSERT INTO profiles VALUES(${uid},${str(b.display,32)},${str(b.bio,240)},${str(b.style,42)},${pic},${color})
        ON CONFLICT(uid) DO UPDATE SET display=excluded.display,bio=excluded.bio,style=excluded.style,avatar=excluded.avatar,accent=excluded.accent`;
      return res.json({});
    }
    if(action==='publish'){
      const body=str(b.body,1000);
      if(!body)return fail(400,'Write a caption first.');
      const [quota]=await sql`SELECT count(*) FILTER(WHERE created>now()-interval '1 day') AS today,count(media) AS files FROM posts WHERE uid=${uid}`;
      if(+quota.today>=15||b.file&&+quota.files>=15)return fail(429,'Limit of 15 posts per day and 15 media posts per account. Remove an older clip or photo to free space.');
      let path=null,kind=null;
      if(b.file){
        const data=Buffer.from(b.file,'base64');
        if(data.length>3000000)return fail(413,'Use a smaller photo or clip.');
        const sig=data.subarray(0,4).toString('hex');
        kind=sig.startsWith('ffd8ff')?'image/jpeg':sig==='1a45dfa3'?'video/webm':data.toString('ascii',4,8)==='ftyp'?'video/mp4':null;
        if(!kind)return fail(400,'Use a photo or an MP4 or WebM clip.');
        path=(await put('posts/'+randomUUID(),data,{access:'private',contentType:kind})).pathname;
      }
      try{await sql`INSERT INTO posts(uid,body,media,kind) VALUES(${uid},${body},${path},${kind})`;}
      catch(e){if(path)await del(path);throw e;}
      return res.json({});
    }
    if(action==='connect'){
      const [target]=await sql`SELECT id FROM players WHERE username=${str(b.name,24)} AND id<>${uid}`;
      if(!target)return fail(404,'Profile unavailable.');
      if(['follow','block'].includes(b.kind)){
        await sql`INSERT INTO connections VALUES(${uid},${target.id},${b.kind}) ON CONFLICT(uid,target) DO UPDATE SET kind=excluded.kind`;
        if(b.kind==='block')await sql`DELETE FROM connections WHERE target=${uid} AND uid=${target.id} AND kind='follow'`;
      }else await sql`DELETE FROM connections WHERE uid=${uid} AND target=${target.id}`;
      return res.json({});
    }
    if(action!=='feed')return fail(400,'Unknown action.');
    const name=str(b.name,24).toLowerCase();
    const [profile]=name?await sql`SELECT username,display,bio,style,avatar,accent,
      (SELECT count(*) FROM connections WHERE target=id AND kind='follow') followers,
      (SELECT kind FROM connections WHERE uid=${uid} AND target=id) relation
      FROM players LEFT JOIN profiles ON uid=id WHERE username=${name}
      AND (id=${uid} OR uid IS NOT NULL OR EXISTS(SELECT FROM posts WHERE posts.uid=id))
      AND NOT EXISTS(SELECT FROM connections WHERE target=${uid} AND uid=id AND kind='block')`:[];
    if(name&&!profile)return fail(404,'No community profile found.');
    const posts=await sql`SELECT pid,body,kind,created,username,display,avatar,accent,
      (SELECT count(*) FROM hearts h WHERE h.pid=p.pid) likes,
      EXISTS(SELECT FROM hearts h WHERE h.pid=p.pid AND h.uid=${uid}) liked,
      (SELECT count(*) FROM replies r WHERE r.pid=p.pid) comments
      FROM posts p JOIN players ON id=p.uid LEFT JOIN profiles f ON f.uid=p.uid
      WHERE (${name}='' OR username=${name}) AND pid<${Number(b.before)||2147483647}
      AND (NOT ${!!b.following} OR EXISTS(SELECT FROM connections WHERE uid=${uid} AND target=p.uid AND kind='follow'))
      AND NOT EXISTS(SELECT FROM connections c WHERE c.kind='block' AND ((c.uid=${uid} AND target=p.uid) OR (target=${uid} AND c.uid=p.uid)))
      AND NOT EXISTS(SELECT FROM flags WHERE uid=${uid} AND flags.pid=p.pid)
      AND ((SELECT count(*) FROM flags WHERE flags.pid=p.pid)<3 OR p.uid=${uid})
      ORDER BY pid DESC LIMIT 10`;
    return res.json({profile,posts});
  }catch(e){console.error('Community request failed',e.code||e.name);return fail(503,'Could not finish. Please retry in a moment.');}
};
