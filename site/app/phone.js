(() => {
  const ios = /iPhone|iPod/.test(navigator.userAgent);
  if (!ios && !(navigator.maxTouchPoints > 0 && Math.min(screen.width,screen.height) < 600)) return;
  const root = document.documentElement;
  root.classList.add('handset');
  if (ios) root.classList.add('iphone');
  if (Math.max(screen.width,screen.height) < 740) root.classList.add('compact');
  const orientation = screen.orientation;

  if (window !== top) {
    // This is the live app. Keep its own portrait coordinates, including for canvas touches.
    const url = new URL(location.href);
    if (url.searchParams.has('_portrait')) {
      url.searchParams.delete('_portrait');
      history.replaceState(null, '', url);
    }
    document.addEventListener('click', e => {
      const a = e.target.closest('a[href]');
      if (a && !a.target && !a.download && a.origin === location.origin && a.pathname !== location.pathname) a.target = '_top';
    }, true);
    return;
  }

  if (ios && location.hostname !== 'trade-the-bots.vercel.app') {
    root.classList.add('portrait-host');
    const frame = document.createElement('iframe');
    frame.title = 'Wickstorm';
    frame.allow = 'fullscreen';
    frame.id = 'portrait-view';
    const url = new URL(location.href);
    url.searchParams.set('_portrait','1');
    frame.src = url.href;
    if (location.hash.startsWith('#move=')) history.replaceState(null,'',location.pathname+location.search);

    function fit() {
      // iOS may fire orientationchange before its viewport has finished resizing.
      const angle = typeof window.orientation === 'number' ? window.orientation : orientation?.angle;
      const landscape = Math.abs(angle) % 180 === 90 && innerWidth > innerHeight;
      const rotation = landscape ? (angle === 90 ? -90 : 90) : 0;
      const width = landscape ? innerHeight : innerWidth;
      const height = landscape ? innerWidth : innerHeight;
      const scale = Math.min(1,width/320);
      frame.style.width = Math.ceil(width/scale)+'px';
      frame.style.height = Math.ceil(height/scale)+'px';
      frame.style.transform = 'translate(-50%,-50%) rotate('+rotation+'deg) scale('+scale+')';
    }
    function update() {
      fit();
      requestAnimationFrame(fit);
    }
    addEventListener('resize',update);
    addEventListener('orientationchange',update);
    orientation?.addEventListener?.('change',update);
    window.visualViewport?.addEventListener('resize',update);
    addEventListener('pageshow',update);
    document.addEventListener('DOMContentLoaded',()=>{
      document.body.removeAttribute('class');
      document.body.removeAttribute('data-page');
      fit();
      document.body.replaceChildren(frame);
    },{once:true});
    return;
  }

  function lock() {
    try { orientation?.lock?.('portrait-primary')?.catch(() => {}); } catch { /* browser controls rotation */ }
  }
  document.addEventListener('fullscreenchange', lock);
  addEventListener('pageshow', lock);
  document.addEventListener('pointerdown', lock, { once:true, passive:true });
})();
