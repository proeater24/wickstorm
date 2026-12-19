// What the download page can offer right now, read from the newest GitHub release. Anything missing there shows as "Coming soon".
const REPO = process.env.WICKSTORM_REPO || ''; // Public GitHub owner/name
const FILES = { windows: 'Wickstorm-Setup.exe', macArm: 'Wickstorm-Mac-arm64.dmg', macIntel: 'Wickstorm-Mac-x64.dmg', linux: 'Wickstorm-Linux.AppImage' };

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (!REPO) return res.json({ version: null, files: {} });
  try {
    const reply = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { 'User-Agent': 'wickstorm-site', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(8000) });
    if (reply.status === 404) return res.json({ version: null, files: {} }); // nothing released yet
    if (!reply.ok) throw new Error(`GitHub answered ${reply.status}`);
    const release = await reply.json();
    const files = {};
    for (const [key, name] of Object.entries(FILES)) {
      const found = release.assets.find(a => a.name === name && a.state === 'uploaded');
      if (found) files[key] = { url: found.browser_download_url, size: found.size };
    }
    // Vercel keeps this answer for 5 minutes, and the old one for a day if GitHub is down.
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600, stale-if-error=86400');
    res.json({ version: release.tag_name.replace(/^v/, ''), files });
  } catch {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: 'GitHub did not answer' });
  }
};
