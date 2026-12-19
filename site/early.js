// Runs before the page shows. People with the app on their home screen, accounts on the move and the old link all belong in the trading app.
if (location.hash.startsWith('#move=') || location.hostname === 'trade-the-bots.vercel.app' || navigator.standalone || matchMedia('(display-mode: standalone)').matches) {
  location.replace(`/app/${location.hash}`);
}
