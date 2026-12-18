"""Render the share images (og:image, 1200x630) into public/og/ with headless Chrome + Pillow.

Run from the project folder only when a title changes:  python scripts/og/render.py
Needs Google Chrome and Pillow (pip install pillow). The pages pick their image in src/lib/seo.ts.
"""
import os, subprocess, sys, tempfile, urllib.parse, pathlib
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[2]
TEMPLATE = ROOT / 'scripts' / 'og' / 'template.html'
OUT = ROOT / 'public' / 'og'
CHROME = os.environ.get('CHROME_PATH') or os.path.expandvars(r'%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe')

# key -> (title, subtitle). Professional Arabic, no prices, no counts (they change).
IMAGES = {
    'default':  ('أرقام آسياسيل المميزة', 'بأسعارها وحالتها الحقيقية، والطلب عبر واتساب'),
    'numbers':  ('الأرقام المميزة', 'مقسّمة حسب السعر، وكل رقم سعره واضح'),
    'about':    ('من نحن', 'شركة عراقية متخصصة بأرقام آسياسيل المميزة'),
    'contact':  ('تواصل معنا', 'واتساب · هاتف · بغداد'),
    'faq':      ('الأسئلة الشائعة', 'طريقة الشراء والاستلام والحالات'),
    'privacy':  ('سياسة الخصوصية', 'بلا حسابات وبلا ملفات تعريف تتبّع'),
}

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for key, (title, sub) in IMAGES.items():
            png = pathlib.Path(tmp) / f'{key}.png'
            url = TEMPLATE.as_uri() + '?' + urllib.parse.urlencode({'t': title, 's': sub})
            subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
                            '--window-size=1200,630', '--virtual-time-budget=3000', f'--screenshot={png}', url],
                           check=True, capture_output=True, timeout=60)
            Image.open(png).convert('RGB').save(OUT / f'{key}.jpg', 'JPEG', quality=86, optimize=True, progressive=True)
            print(f'{key}.jpg', (OUT / f'{key}.jpg').stat().st_size // 1024, 'KB')

if __name__ == '__main__':
    sys.exit(main())
