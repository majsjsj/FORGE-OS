import asyncio, base64, io, json, os, subprocess, sys, time, wave
from multiprocessing import Pool
import numpy as np
from PIL import Image
import edge_tts
from playwright.sync_api import sync_playwright

MODE = os.environ.get('MODE', 'stills')
W = '/tmp/work'; NM = '/tmp/n/node_modules'; OUT = os.path.join(os.getcwd(), 'out')
FPS = 30; SR = 48000; T0 = time.time()
os.makedirs(W + '/f', exist_ok=True); os.makedirs(OUT, exist_ok=True)
S = json.load(open('script.json'))

def log(*a): print('[%6.1f]' % (time.time() - T0), *a, flush=True)
def run(*a): return subprocess.run(a, check=True, capture_output=True)

async def tts(i, text):
    for attempt in range(7):
        try:
            words = []
            c = edge_tts.Communicate(text, S['voice'], rate=S['rate'], boundary='WordBoundary')
            with open(f'{W}/v{i}.mp3', 'wb') as f:
                async for ch in c.stream():
                    if ch['type'] == 'audio': f.write(ch['data'])
                    elif ch['type'] == 'WordBoundary':
                        words.append({'t': ch['offset'] / 1e7, 'd': ch['duration'] / 1e7, 'w': ch['text']})
            assert words
            return words
        except Exception as e:
            log('tts retry', i, repr(e)); await asyncio.sleep(3)
    sys.exit('TTS FAILED')

async def voices():
    import shutil
    os.makedirs('voice', exist_ok=True)
    out = []
    for i, t in enumerate(S['scenes']):
        if os.path.exists(f'voice/{i}.json'):
            shutil.copy(f'voice/{i}.mp3', f'{W}/v{i}.mp3'); out.append(json.load(open(f'voice/{i}.json')))
        else:
            out.append(await tts(i, t))
            shutil.copy(f'{W}/v{i}.mp3', f'voice/{i}.mp3'); json.dump(out[-1], open(f'voice/{i}.json', 'w'), ensure_ascii=False)
    return out

def pcm(path):
    raw = run('ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-').stdout
    return np.frombuffer(raw, dtype=np.float32).copy()

def build_site():
    words = asyncio.run(voices())
    scenes, t = [], 0.0
    for i, ws in enumerate(words):
        lead = 0.35
        speech = ws[-1]['t'] + ws[-1]['d']
        dur = lead + speech + (2.4 if i == len(words) - 1 else 0.55)
        dur = round(dur * FPS) / FPS
        for w in ws: w['t'] += lead
        scenes.append({'start': t, 'dur': dur, 'words': ws, 'speech': speech, 'lead': lead})
        t += dur
    fonts = []
    ar = 'U+0600-06FF, U+0750-077F, U+FB50-FDFF, U+FE70-FEFF, U+200C-200F'
    lat = 'U+0000-05FF, U+2000-206F, U+2070-2BFF'
    for wt in ('700', '900'):
        for sub, rng in (('arabic', ar), ('latin', lat)):
            d = open(f'{NM}/@fontsource/cairo/files/cairo-{sub}-{wt}-normal.woff2', 'rb').read()
            fonts.append({'w': wt, 'r': rng, 'd': base64.b64encode(d).decode()})
    land = open(f'{NM}/world-atlas/land-50m.json').read()
    ctry = open(f'{NM}/world-atlas/countries-50m.json').read()
    with open(W + '/data.js', 'w') as f:
        f.write('const TL=%s;const FONTS=%s;' % (json.dumps({'scenes': scenes, 'total': t}), json.dumps(fonts)))
        f.write('const _L=%s,_C=%s;' % (land, ctry))
        f.write("const LAND=topojson.feature(_L,_L.objects.land);const EGYPT=topojson.feature(_C,_C.objects.countries).features.find(q=>q.properties.name==='Egypt');")
    libs = ''.join('<script>%s</script>' % open(p).read() for p in (
        NM + '/d3-array/dist/d3-array.min.js', NM + '/d3-geo/dist/d3-geo.min.js', NM + '/topojson-client/dist/topojson-client.min.js'))
    open(W + '/index.html', 'w').write('<meta charset="utf-8"><body><canvas id="c" width="1920" height="1080"></canvas>' + libs +
        '<script src="data.js"></script><script src="film.js"></script>')
    open(W + '/film.js', 'w').write(open('film.js').read())
    return scenes, t

def open_page(p):
    try: b = p.chromium.launch(channel='chrome')
    except Exception: b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1920, 'height': 1080})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('file://' + W + '/index.html')
    if errs: sys.exit('PAGE ERROR ' + ' | '.join(errs))
    pg.evaluate('window.ready.then(()=>1)')
    return b, pg

def data(url): return base64.b64decode(url.split(',')[1])

def worker(args):
    k, n, total = args
    with sync_playwright() as p:
        b, pg = open_page(p)
        for i in range(k, total, n):
            open(f'{W}/f/{i:05d}.jpg', 'wb').write(data(pg.evaluate('t=>window.frame(t)', i / FPS)))
            if k == 0 and i % (n * 150) == 0: log('frame', i, '/', total)
        b.close()

def sheet(images, path, cols=4, tw=640):
    th = tw * 9 // 16
    rows = (len(images) + cols - 1) // cols
    s = Image.new('RGB', (cols * tw, rows * th), 'white')
    for i, im in enumerate(images):
        s.paste(Image.open(im).convert('RGB').resize((tw, th), Image.LANCZOS), ((i % cols) * tw, (i // cols) * th))
    s.save(path, quality=86)

def sfx(kind, dur):
    r = np.random.default_rng(4)
    def tt(d): return np.arange(int(d * SR)) / SR
    def lp(x, k): return np.convolve(x, np.ones(k) / k, 'same')
    if kind == 'whoosh':
        t = tt(.6); n = r.standard_normal(len(t))
        mix = np.sin(np.pi * t / .6)
        return (lp(n, 60) * (1 - mix) + lp(n, 8) * mix) * mix ** 2 * .22
    if kind == 'pop':
        t = tt(.12); return np.sin(2 * np.pi * (420 + 2600 * t) * t) * np.exp(-t * 30) * .22
    if kind == 'tick':
        t = tt(.04); return np.sin(2 * np.pi * 2200 * t) * np.exp(-t * 140) * .12
    if kind == 'thud':
        t = tt(.5); return (np.sin(2 * np.pi * 62 * t) * np.exp(-t * 9) + lp(r.standard_normal(len(t)), 40) * np.exp(-t * 25)) * .4
    if kind == 'zap':
        t = tt(.25); return np.sign(np.sin(2 * np.pi * (300 - 700 * t) * t)) * np.exp(-t * 14) * .09
    if kind == 'splash':
        t = tt(1.1); return lp(r.standard_normal(len(t)), 14) * np.minimum(1, t * 12) * np.exp(-t * 3.5) * .45
    if kind == 'rise':
        t = tt(.8); return np.sin(2 * np.pi * (200 + 300 * t) * t) * (t / .8) ** 2 * np.minimum(1, (.8 - t) * 20) * .07
    if kind == 'morse':
        t = tt(1.4); gate = np.zeros(len(t))
        for a, d in ((0, .07), (.15, .07), (.3, .2), (.6, .07), (.75, .2), (1.05, .07)):
            gate[int(a * SR):int((a + d) * SR)] = 1
        return np.sin(2 * np.pi * 680 * t) * lp(gate, 200) * .08
    if kind == 'crash':
        t = tt(1.0); n = r.standard_normal(len(t))
        return (lp(n, 4) * np.exp(-t * 7) + np.sin(2 * np.pi * 48 * t) * np.exp(-t * 4)) * .5
    if kind == 'amb':
        t = tt(max(.5, dur)); n = lp(lp(r.standard_normal(len(t)), 220), 220)
        n /= np.abs(n).max() + 1e-9
        fade = np.clip(np.minimum(t, t[::-1]) / .8, 0, 1)
        return n * (0.75 + .25 * np.sin(t * 1.3)) * fade * .11
    return np.zeros(1)

def audio(scenes, total, cues):
    mix = np.zeros(int(total * SR) + SR, dtype=np.float64)
    def add(a, at, g=1.0):
        i = max(0, int(at * SR)); a = a[:len(mix) - i]; mix[i:i + len(a)] += a * g
    for i, s in enumerate(scenes):
        v = pcm(f'{W}/v{i}.mp3')[:int((s['speech'] + .25) * SR)]
        v *= .85 / (np.abs(v).max() + 1e-9)
        add(v, s['start'] + s['lead'])
    for c in cues: add(sfx(c['type'], c['dur']), c['t'], .7)
    mix = np.clip(mix[:int(total * SR)], -1, 1)
    with wave.open(W + '/a.wav', 'wb') as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(SR); f.writeframes((mix * 32767).astype(np.int16).tobytes())

def stamp(t): 
    ms = int(t * 1000); return '%02d:%02d:%02d,%03d' % (ms // 3600000, ms // 60000 % 60, ms // 1000 % 60, ms % 1000)

if __name__ == '__main__':
    scenes, total = build_site()
    log('voice ok, total %.1fs' % total, 'scene durs', [round(s['dur'], 1) for s in scenes])
    with sync_playwright() as p:
        b, pg = open_page(p)
        cues = pg.evaluate('window.cues()')
        open(OUT + '/thumbnail.jpg', 'wb').write(data(pg.evaluate('window.thumbnail()')))
        picks = []
        fr = (.3, .52, .72, .93) if MODE == 'stills' else (.5, .9)
        for i, s in enumerate(scenes):
            for j, u in enumerate(fr):
                path = f'{W}/s{i}_{j}.jpg'
                t0 = time.time()
                open(path, 'wb').write(data(pg.evaluate('t=>window.frame(t)', s['start'] + s['dur'] * u)))
                picks.append(path)
            log('scene', i, 'ok', round(time.time() - t0, 3))
        b.close()
    if MODE == 'stills':
        sheet(picks[:16], OUT + '/stills_a.jpg'); sheet(picks[16:], OUT + '/stills_b.jpg')
        log('STILLS DONE'); sys.exit(0)
    frames = int(round(total * FPS)); n = os.cpu_count() or 2
    log('rendering', frames, 'frames on', n, 'workers')
    with Pool(n) as pool: pool.map(worker, [(k, n, frames) for k in range(n)])
    log('frames done')
    audio(scenes, total, cues)
    run('ffmpeg', '-y', '-v', 'error', '-framerate', str(FPS), '-i', W + '/f/%05d.jpg', '-i', W + '/a.wav',
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '21', '-maxrate', '5M', '-bufsize', '10M', '-pix_fmt', 'yuv420p',
        '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', OUT + '/final.mp4')
    n_ = 0
    with open(OUT + '/captions.srt', 'w') as f:
        for s in scenes:
            g = []
            for j, w in enumerate(s['words']):
                g.append(w)
                if len(g) >= 6 or j == len(s['words']) - 1:
                    n_ += 1
                    f.write('%d\n%s --> %s\n%s\n\n' % (n_, stamp(s['start'] + g[0]['t']), stamp(s['start'] + w['t'] + w['d']), ' '.join(q['w'] for q in g)))
                    g = []
    sheet(picks, OUT + '/sheet.jpg')
    probe = run('ffprobe', '-v', 'error', '-show_entries', 'format=duration,size:stream=codec_name,width,height,r_frame_rate', '-of', 'json', OUT + '/final.mp4').stdout
    loud = subprocess.run(['ffmpeg', '-i', OUT + '/final.mp4', '-af', 'ebur128=peak=true', '-vn', '-f', 'null', '-'], capture_output=True, text=True).stderr[-500:]
    json.dump({'probe': json.loads(probe), 'loudness': loud, 'scene_starts': [s['start'] for s in scenes]}, open(OUT + '/report.json', 'w'), indent=1)
    log('FINAL', probe.decode().replace('\n', ''), loud.replace('\n', ' '))
