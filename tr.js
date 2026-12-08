(() => {
  // opening motion: plays once, on the first page a visitor opens in a session
  const MODES = [['birth', '誕生'], ['scan', '断層'], ['dust', '星屑'], ['focus', '焦点'], ['name', '社名']];
  const q = new URLSearchParams(location.search);
  const mode = 'focus';
  const first = !sessionStorage.getItem('introSeen') || q.has('intro');
  sessionStorage.setItem('introSeen', '1');
  const H = document.documentElement;
  if (first) { window.__INTRO = mode; H.classList.add('intro-hold'); }

  if (first && mode === 'name') {
    const BG = '#06040d';
    const st = document.createElement('style');
    st.textContent = `.nm{position:fixed;inset:0;z-index:200;background:${BG};display:grid;place-items:center;clip-path:inset(0 0 0 0);transition:clip-path 1.1s cubic-bezier(.76,0,.24,1)}
.nm.go{clip-path:inset(0 0 100% 0)}
.nm-in{display:flex;flex-direction:column;align-items:center;gap:22px}
.nm-w{display:flex;align-items:center;gap:14px;font:500 clamp(26px,3.2vw,40px)/1 "Noto Sans JP",sans-serif;letter-spacing:.06em;color:#f1edff}
.nm-w img{width:.95em;height:.95em;opacity:0;transform:scale(.6) rotate(-30deg);transition:opacity .8s,transform 1s cubic-bezier(.22,1,.36,1)}
.nm-w .ch{display:inline-block;overflow:hidden;padding-bottom:.08em}.nm-w .ch i{display:inline-block;font-style:normal;transform:translateY(110%);transition:transform .9s cubic-bezier(.22,1,.36,1)}
.nm.on .nm-w img{opacity:1;transform:none}.nm.on .ch i{transform:none}
.nm.out .ch i{transform:translateY(-110%);transition-duration:.6s}.nm.out .nm-w img{opacity:0;transform:scale(.8)}
.nm-l{width:180px;height:1px;background:rgba(185,166,255,.18);overflow:hidden}.nm-l b{display:block;height:100%;background:#b9a6ff;transform:scaleX(0);transform-origin:left;transition:transform 1.4s cubic-bezier(.65,0,.35,1)}
.nm.on .nm-l b{transform:scaleX(1)}.nm.out .nm-l{opacity:0;transition:opacity .4s}`;
    document.head.appendChild(st);
    document.addEventListener('DOMContentLoaded', () => {
      const d = document.createElement('div'); d.className = 'nm'; d.setAttribute('aria-hidden', 'true');
      d.innerHTML = `<div class="nm-in"><div class="nm-w"><img src="assets/gyokuto-logo-mark.png" alt=""><span>${[...'Gyokuto'].map((c, i) => `<span class="ch"><i style="transition-delay:${120 + i * 55}ms">${c}</i></span>`).join('')}</span></div><div class="nm-l"><b></b></div></div>`;
      document.body.appendChild(d);
      requestAnimationFrame(() => requestAnimationFrame(() => d.classList.add('on')));
      setTimeout(() => d.classList.add('out'), 1900);
      setTimeout(() => { d.classList.add('go'); window.__INTRO = 'go'; dispatchEvent(new Event('introgo')); }, 2300);
      setTimeout(() => d.remove(), 3500);
    });
  }

})();
