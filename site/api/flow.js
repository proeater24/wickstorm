const {neon}=require('@neondatabase/serverless');
const {readFlow}=require('../lib/flow');
let sql;
module.exports=async(req,res)=>{
  if(req.method!=='GET')return res.status(405).end();
  try{
    sql ||= neon(process.env.DATABASE_URL);
    const rows=await readFlow(sql);
    res.setHeader('Cache-Control','public, max-age=0, s-maxage=2');
    res.json({time:Date.now(),rows});
  }catch{
    res.setHeader('Cache-Control','no-store');
    res.status(503).json({error:'Player flow unavailable'});
  }
};
