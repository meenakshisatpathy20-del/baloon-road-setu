"""Ease the camera onto each highlighted element and draw the act card, frame by frame.

    python3 tools/demo-video/compose.py <outDir>

Reads outDir/frames.txt, scenes.json and spots.json (written by record-demo.mjs) and writes
outDir/framesz/*.jpg plus framesz.txt. build-video.mjs uses framesz.txt when it exists.
The zoom is a crop of the real screencast frame: nothing on the page is redrawn.
"""
import json, os, re, sys
import numpy as np
from multiprocessing import Pool
from PIL import Image, ImageDraw, ImageFont, ImageStat

D = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else 'demo-out')
W, H = 1920, 1080
ZMAX = 1.22         # a gentle push-in: the card or phone frame around the highlight stays in view
EASE_IN, EASE_OUT = 0.7, 0.6

def font(names, size):
    for n in names:
        for d in ('/usr/share/fonts/opentype/inter', '/usr/share/fonts/truetype/dejavu', '/usr/share/fonts/truetype/liberation'):
            p = os.path.join(d, n)
            if os.path.exists(p): return ImageFont.truetype(p, size)
    return ImageFont.load_default()

lines = open(os.path.join(D, 'frames.txt')).read().split('\n')
files, durs = [], []
for ln in lines:
    m = re.match(r"file '(.+)'", ln)
    if m: files.append(m.group(1))
    m = re.match(r'duration (.+)', ln)
    if m: durs.append(float(m.group(1)))
times, t = [], 0.0
for i in range(len(files)):
    times.append(t); t += durs[i] if i < len(durs) else 0
scenes = json.load(open(os.path.join(D, 'scenes.json')))
plan = json.load(open(os.path.join(D, 'spots.json')))
S = plan['scale']; acts = sorted(plan['acts'])
STORY = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'story.json')))
caps = sorted(plan.get('captions', []), key=lambda c: c['t'])
# Page-loading moments ("Loading…", "Connecting…"): show the first loaded frame instead.
covers = list(plan.get('covers', []))
if os.path.exists(os.path.join(D, 'covers.json')): covers += json.load(open(os.path.join(D, 'covers.json')))
MAXHOLD = 8.0  # a zoom stays on its card until the next action (or 8 s)

# Key frames of the camera: (time, zoom, centre x, centre y) in frame pixels.
def target(sp):
    x, y, w, h = sp['x'] * S, sp['y'] * S, sp['w'] * S, sp['h'] * S
    w, h = max(w, 1), max(h, 1)
    # the cab keeps its frame (gentle push-in); a dashboard card is brought close so it alone fills the screen
    sc = next((s for s in scenes if s['start'] - 0.05 <= sp['t'] <= s['end'] + 0.05), None)
    zmax = STORY['scenes'][sc['n'] - 1].get('zoom', ZMAX) if sc else ZMAX
    z = min(zmax, 0.9 * W / w, 0.88 * H / h)
    cx, cy = x + w / 2, y + h / 2
    if z < 1.05: return None  # wide views (the whole strip, a dashboard) stay full frame
    return z, cx, cy

HOME = (1.0, W / 2, H / 2)
# The cab before the trip is a phone-width column (vehicle picker, route check): a judge would see
# small text in a white frame, so the resting camera sits closer there.
CABVIEW = (ZMAX, W / 2, 400.0)
_open = next((sc['marks']['cab'] for sc in scenes if sc.get('marks', {}).get('cab') is not None), None)
_drive = next((sc['marks']['drive'] for sc in scenes if sc.get('marks', {}).get('drive') is not None), None)
CAB_WIN = (_open + 1.3, _drive) if _open is not None and _drive is not None else None
def base(t):
    return CABVIEW if CAB_WIN and CAB_WIN[0] <= t < CAB_WIN[1] else HOME
keys = [(0.0,) + HOME]
spots = sorted(plan['spots'], key=lambda s: s['t'])
scene_end = lambda t: min([s['end'] for s in scenes if s['start'] <= t] [-1:] or [1e9])
for i, sp in enumerate(spots):
    tg = target(sp)
    t0 = sp['t']
    nxt = min([a for a in acts if a > t0 + 0.05] + [spots[i + 1]['t'] if i + 1 < len(spots) else 1e9, scene_end(t0)])
    end = min(nxt - 0.15, t0 + EASE_IN + MAXHOLD)
    if keys[-1][0] > t0: keys = [k for k in keys if k[0] <= t0]
    if tg is None or end - t0 < 0.8:
        keys.append((t0,) + keys[-1][1:]); keys.append((t0 + EASE_OUT,) + base(t0 + EASE_OUT)); continue
    keys.append((t0,) + keys[-1][1:])
    keys.append((t0 + EASE_IN,) + tg)
    keys.append((end,) + tg)
    keys.append((end + EASE_OUT,) + base(end + EASE_OUT))
# Ease into and out of the cab view, unless a zoom is already moving the camera there.
if CAB_WIN:
    for tb, before, after in ((CAB_WIN[0], HOME, CABVIEW), (CAB_WIN[1], CABVIEW, HOME)):
        if not any(tb - 0.8 <= k[0] <= tb + 1.4 for k in keys[1:]):
            keys += [(tb,) + before, (tb + 0.6,) + after]
    keys.sort(key=lambda k: k[0])

def cam(t):
    if t <= keys[0][0]: return keys[0][1:]
    for a, b in zip(keys, keys[1:]):
        if a[0] <= t <= b[0]:
            u = 0 if b[0] == a[0] else (t - a[0]) / (b[0] - a[0])
            u = u * u * (3 - 2 * u)
            return tuple(a[j] + (b[j] - a[j]) * u for j in (1, 2, 3))
    return keys[-1][1:]

F_T = font(['Inter-ExtraBold.otf', 'DejaVuSans-Bold.ttf', 'LiberationSans-Bold.ttf'], 40)
F_N = font(['Inter-ExtraBold.otf', 'DejaVuSans-Bold.ttf', 'LiberationSans-Bold.ttf'], 30)
F_S = font(['Inter-SemiBold.otf', 'DejaVuSans.ttf', 'LiberationSans-Regular.ttf'], 25)
AMBER = (245, 158, 11)
F_C = font(['Inter-ExtraBold.otf', 'DejaVuSans-Bold.ttf', 'LiberationSans-Bold.ttf'], 46)

def scene_at(t):
    cur = 0
    for i, s in enumerate(scenes):
        if t >= s['start'] - 0.05: cur = i
    return cur

F_ACT = font(['Inter-ExtraBold.otf', 'DejaVuSans-Bold.ttf', 'LiberationSans-Bold.ttf'], 24)
F_HEAD = font(['Inter-ExtraBold.otf', 'DejaVuSans-Bold.ttf', 'LiberationSans-Bold.ttf'], 42)
F_TAKE = font(['Inter-SemiBold.otf', 'DejaVuSans.ttf', 'LiberationSans-Regular.ttf'], 28)
FULL = 0.0  # headline only: the narration carries the explanation

def act_start(act):
    return min(s['start'] for s in scenes if s.get('act') == act)

def card(im, t, act):
    """One story card, bottom-left: ACT n OF 5, the headline and (at first) the one-line takeaway."""
    head, take = STORY['acts'][act - 1]
    t0 = act_start(act); alpha = max(0.0, min(1.0, (t - t0) / 0.35))
    full = max(0.0, min(1.0, (t0 + FULL - t) / 0.4))
    last = scenes[-1]
    if t >= last['start']:
        # the closing card: the line, and where to try it
        head, take, full = STORY['end'][0], STORY['end'][1], 1.0
        alpha = max(0.0, min(1.0, (t - last['start']) / 0.35))
    if alpha <= 0: return im
    d0 = ImageDraw.Draw(im)
    label = 'ROADSETU · TEAM SYNTAXERROR25' if t >= scenes[-1]['start'] else f'ACT {act} OF 5'
    wh = d0.textlength(head, font=F_HEAD); wk = d0.textlength(take, font=F_TAKE) if full > 0 else 0
    bw = int(max(wh, wk, d0.textlength(label, font=F_ACT)) + 64)
    bh = int(108 + 48 * full)
    x0, y0 = 28, H - bh - 28
    ov = Image.new('RGBA', im.size, (0, 0, 0, 0)); d = ImageDraw.Draw(ov); a = int(255 * alpha)
    d.rounded_rectangle((x0, y0, x0 + bw, y0 + bh), 24, fill=(15, 23, 42, int(230 * alpha)), outline=(255, 255, 255, int(36 * alpha)), width=2)
    d.rounded_rectangle((x0, y0, x0 + 8, y0 + bh), 4, fill=AMBER + (a,))
    d.text((x0 + 32, y0 + 16), label, font=F_ACT, fill=AMBER + (a,))
    d.text((x0 + 32, y0 + 46), head, font=F_HEAD, fill=(255, 255, 255, a))
    if full > 0: d.text((x0 + 32, y0 + 104), take, font=F_TAKE, fill=(203, 213, 225, int(a * full)))
    return Image.alpha_composite(im.convert('RGBA'), ov).convert('RGB')

def blank(im):
    st = ImageStat.Stat(im.resize((96, 54)).convert('L'))
    return st.stddev[0] < 3.0

def work(args):
    i, last_good = args
    t = times[i]
    src = files[i] if last_good is None else files[last_good]
    im = Image.open(os.path.join(D, src)).convert('RGB')
    if im.size != (W, H): im = im.resize((W, H), Image.LANCZOS)
    z, cx, cy = cam(t)
    if z > 1.001:
        cw, ch = W / z, H / z
        x = min(max(cx - cw / 2, 0), W - cw); y = min(max(cy - ch / 2, 0), H - ch)
        im = im.resize((W, H), Image.LANCZOS, box=(x, y, x + cw, y + ch))
    n = scene_at(t)
    im = card(im, t, scenes[n].get('act', 1))
    im.save(os.path.join(D, 'framesz', os.path.basename(files[i])), quality=92)

if __name__ == '__main__':
    os.makedirs(os.path.join(D, 'framesz'), exist_ok=True)
    # A frame caught mid-navigation (an empty white page) is replaced by the last real frame.
    def ready_after(t):
        for j, tj in enumerate(times):
            if tj >= t: return j
        return len(times) - 1
    # Near each page change, a frame that is still loading ("Connecting…", "Loading…": almost no
    # ink below the header) shows the first loaded frame after it instead. The recorder's
    # timestamps only say roughly where to look.
    def ink(f):
        a = np.asarray(Image.open(os.path.join(D, f)).convert('L').resize((480, 270)))[60:, :]
        return float((a < 200).mean()) * 100
    loading = set()
    for a_, b_ in covers:
        idx = [j for j, tj in enumerate(times) if a_ - 1.5 <= tj <= b_ + 8]
        loading |= {j for j in idx if ink(files[j]) < 2.3}
    def loaded_after(i):
        j = i
        while j in loading and j + 1 < len(files): j += 1
        return j
    # Edits by hand (holds.json): [a, b, "prev"] shows the frame just before a over [a, b) - a result
    # held while the app switches screens; [a, b, "next"] shows the first frame at b.
    holds = json.load(open(os.path.join(D, 'holds.json'))) if os.path.exists(os.path.join(D, 'holds.json')) else []
    def held(i):
        for a_, b_, how in holds:
            if a_ <= times[i] < b_:
                j = ready_after(a_) - 1 if how == 'prev' else ready_after(b_)
                return max(0, j)
        return None
    jobs, last = [], None
    for i, f in enumerate(files):
        h_ = held(i)
        if h_ is not None: jobs.append((i, h_)); continue
        if i in loading: jobs.append((i, loaded_after(i))); continue
        im = Image.open(os.path.join(D, f))
        if blank(im) and last is not None: jobs.append((i, last))
        else: jobs.append((i, None)); last = i
    print('loading frames covered:', len(loading)); print('blank frames replaced:', sum(1 for j in jobs if j[1] is not None), 'zoom keys:', len(keys))
    with Pool(os.cpu_count()) as p: p.map(work, jobs, chunksize=40)
    open(os.path.join(D, 'framesz.txt'), 'w').write(open(os.path.join(D, 'frames.txt')).read().replace("file 'frames/", "file 'framesz/"))
    print('done', len(files))
