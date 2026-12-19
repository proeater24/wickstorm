// Measure the physical screen, not the keyboard-shortened visual viewport.
(() => {
  const ios = /iPhone|iPod/.test(navigator.userAgent);
  const phone = ios || (navigator.maxTouchPoints > 0 && Math.min(screen.width,screen.height) < 600);
  if (!phone) return;
  const root = document.documentElement;
  root.classList.add('handset');
  if (ios) root.classList.add('iphone');
  if (Math.max(screen.width,screen.height) < 740) root.classList.add('compact');
  const orientation = screen.orientation;
  function layout() {
    const angle = typeof window.orientation === 'number' ? window.orientation : orientation?.angle;
    const sideways = typeof angle === 'number' ? Math.abs(angle) % 180 === 90 : screen.width > screen.height;
    root.classList.toggle('turn-phone', sideways && innerWidth > innerHeight);
  }
  function lock() {
    layout();
    try { orientation?.lock?.('portrait-primary')?.catch(() => {}); } catch { /* browser controls rotation */ }
  }
  addEventListener('resize', layout);
  addEventListener('orientationchange', layout);
  orientation?.addEventListener?.('change', layout);
  document.addEventListener('fullscreenchange', lock);
  addEventListener('pageshow', lock);
  document.addEventListener('pointerdown', lock, { once:true, passive:true });
  layout();
})();
