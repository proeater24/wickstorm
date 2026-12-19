// The shared clock: every device asks this once, so all of them show the same moment of the market.
module.exports = (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  res.json({ now: Date.now() });
};
