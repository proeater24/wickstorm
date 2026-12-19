(() => {
  const ios = /iPhone|iPod/.test(navigator.userAgent);
  if (!ios && !(navigator.maxTouchPoints > 0 && Math.min(screen.width,screen.height) < 600)) return;
  const root = document.documentElement;
  root.classList.add('handset');
  if (ios) root.classList.add('iphone');
  if (Math.max(screen.width,screen.height) < 740) root.classList.add('compact');
  const orientation = screen.orientation;

  if (ios && window === top) {
    function fit() {
      const angle = typeof window.orientation === 'number' ? window.orientation : orientation?.angle;
      const sideways = Math.abs(angle)%180 === 90 && innerWidth > innerHeight;
      const turn = sideways ? (angle===90 ? -90 : 90) : 0;
      root.dataset.turn = String(turn);
      root.classList.toggle('sideways',sideways);
      root.style.setProperty('--turn',turn+'deg');
      if (sideways) {
        const scale = Math.min(1,innerHeight/320);
        root.style.setProperty('--pw',innerHeight/scale+'px');
        root.style.setProperty('--ph',innerWidth/scale+'px');
        root.style.setProperty('--fit',String(scale));
      }
    }
    function update(){fit();requestAnimationFrame(fit);}
    addEventListener('resize',update);
    addEventListener('orientationchange',update);
    orientation?.addEventListener?.('change',update);
    window.visualViewport?.addEventListener('resize',update);
    addEventListener('pageshow',update);
    fit();
  }
  function lock() {
    try { orientation?.lock?.('portrait-primary')?.catch(()=>{}); } catch { /* No native lock. */ }
  }
  document.addEventListener('fullscreenchange',lock);
  addEventListener('pageshow',lock);
  document.addEventListener('pointerdown',lock,{once:true,passive:true});
})();
