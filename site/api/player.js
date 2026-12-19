const { neon } = require('@neondatabase/serverless');
const accounts = require('../lib/accounts');
let handle;
module.exports = async (req,res) => {
  if (!process.env.DATABASE_URL) return res.status(503).json({error:'Account service is not connected.'});
  handle ||= accounts(neon(process.env.DATABASE_URL));
  return handle(req,res);
};
