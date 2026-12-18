// «شارك صورة الرقم»: draws a 1080×1350 image (the number written the special way, its price, and the
// company logo + name) in the browser, then opens the phone's share sheet with it, or downloads it as a PNG.
// Nothing leaves the device until the visitor chooses where to share it.

interface ShareData { m: string; g: string; price: string; status: string }

const W = 1080, H = 1350;

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}

export async function draw(d: ShareData): Promise<Blob> {
  await Promise.all([
    document.fonts.load('700 120px "Rubik Digits"', '0123456789.'), document.fonts.load('700 76px "Thmanyah Sans"'), document.fonts.load('500 40px "Thmanyah Sans"'), document.fonts.load('700 60px "Thmanyah Serif Display"'),
  ]).catch(() => {});
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d')!;
  // background: deep space with a blue glow top-right and a warm one bottom-left
  c.fillStyle = '#F4F2F2'; c.fillRect(0, 0, W, H);
  let g = c.createRadialGradient(W * .85, H * .1, 0, W * .85, H * .1, W * .9); g.addColorStop(0, 'rgb(190 150 62 / .32)'); g.addColorStop(1, 'rgb(190 150 62 / 0)'); c.fillStyle = g; c.fillRect(0, 0, W, H);
  g = c.createRadialGradient(W * .1, H * .95, 0, W * .1, H * .95, W * .8); g.addColorStop(0, 'rgb(190 150 62 / .18)'); g.addColorStop(1, 'rgb(190 150 62 / 0)'); c.fillStyle = g; c.fillRect(0, 0, W, H);
  // gold frame
  const fg = c.createLinearGradient(0, 0, W, H); fg.addColorStop(0, '#EBD69E'); fg.addColorStop(.35, '#1A1815'); fg.addColorStop(.65, 'rgb(190 150 62 / .5)'); fg.addColorStop(1, '#2E2A24');
  roundRect(c, 40, 40, W - 80, H - 80, 48); c.lineWidth = 3; c.strokeStyle = fg; c.stroke();

  c.direction = 'rtl'; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
  // logo + name
  try { /* no logo on the new site */ } catch { /* the name still shows */ }
  c.fillStyle = '#131011'; c.font = '700 64px "Thmanyah Serif Display", "Thmanyah Sans"'; c.fillText('عالم الخطوط المميزة', W / 2, 440);
  c.fillStyle = '#1A1815'; c.font = '500 38px "Thmanyah Sans"'; c.fillText('أرقام آسياسيل المميزة', W / 2, 496);

  // the number, groups with gold dots, as wide as fits
  c.direction = 'ltr';
  const parts = d.g.split('.');
  let size = 132;
  const width = () => { c.font = `700 ${size}px "Rubik Digits", "Thmanyah Sans"`; return parts.reduce((a, p) => a + c.measureText(p).width, 0) + (parts.length - 1) * size * .32; };
  while (width() > W - 180 && size > 60) size -= 4;
  let x = (W - width()) / 2; const y = 790;
  c.textAlign = 'left';
  parts.forEach((p, i) => {
    if (i) { c.fillStyle = '#1A1815'; c.fillText('.', x + size * .04, y); x += size * .32; }
    c.fillStyle = '#F7F0DF'; c.fillText(p, x, y); x += c.measureText(p).width;
  });

  // price
  c.textAlign = 'center'; c.direction = 'rtl';
  c.strokeStyle = 'rgb(190 150 62 / .35)'; c.lineWidth = 2; c.beginPath(); c.moveTo(W / 2 - 220, 890); c.lineTo(W / 2 + 220, 890); c.stroke();
  c.fillStyle = '#2E2A24'; c.font = '700 76px "Thmanyah Sans"'; c.fillText(d.price, W / 2, 1000);
  c.fillStyle = '#4F4446'; c.font = '500 34px "Thmanyah Sans"'; c.fillText(d.status, W / 2, 1060);

  // where to get it
  c.fillStyle = '#7F6C6F'; c.font = '500 32px "Thmanyah Sans"'; c.fillText('اطلبه من موقع عالم الخطوط المميزة أو على واتساب', W / 2, 1230);
  return new Promise((ok) => cv.toBlob((b) => ok(b!), 'image/png'));
}

export function initShare() {
  document.querySelectorAll<HTMLButtonElement>('[data-share]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const d = JSON.parse(btn.dataset.share!) as ShareData;
      const label = btn.querySelector<HTMLElement>('[data-share-label]');
      const was = label?.textContent;
      btn.disabled = true; if (label) label.textContent = 'نجهّز الصورة…';
      try {
        const blob = await draw(d);
        const file = new File([blob], `numbers-world-${d.m}.png`, { type: 'image/png' });
        const nav = navigator as Navigator & { canShare?: (x: object) => boolean };
        if (nav.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file], title: `الرقم ${d.g}`, text: `رقم آسياسيل مميز ${d.g} من عالم الخطوط المميزة: ${location.href}` }).catch(() => {});
        } else {
          const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 4000);
          if (label) label.textContent = 'انحفظت الصورة';
          setTimeout(() => { if (label && was) label.textContent = was; }, 2200);
          return;
        }
      } finally {
        btn.disabled = false;
        if (label && label.textContent === 'نجهّز الصورة…' && was) label.textContent = was;
      }
    });
  });
}
