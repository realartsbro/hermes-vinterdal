"""The drawing hand: a sheet of cells and the few gestures everything is made of.

A cell never stores a colour. It stores
  a   tone 0..14 when the light comes from the left
  b   tone 0..14 when the light comes from the right
  w   warm light 0..8 that belongs to the cabin
  m   what it is made of (see MAT)
  r   relief 0..1: how willingly the cell takes a light that is not its own.
      It replaces every dither pattern: light climbs along ridges and twigs.
"""
import math
import numpy as np
from scipy.ndimage import label as _label, binary_dilation, binary_fill_holes, distance_transform_edt

W, H = 960, 420
SNOW, NEEDLE, WOOD, STONE, FUR, RED, GLOW, ICE, SKY = range(9)


class Sheet:
    def __init__(self, w=W, h=H):
        self.wide, self.high = w, h
        self.a = np.zeros((h, w), np.int16); self.b = np.zeros((h, w), np.int16)
        self.w = np.zeros((h, w), np.float32); self.m = np.full((h, w), SKY, np.uint8)
        self.r = np.zeros((h, w), np.float32)
        self.who = np.zeros((h, w), np.int16)          # whose crown a cell belongs to; 0 is nobody's
        self.v = np.zeros((h, w), np.uint8); self.hue = 0; self.t = np.zeros((h, w), np.uint8); self.p = np.zeros((h, w), np.uint8); self.sway = None; self.arm = 0; self.beat = 0; self.quiet = self.floor = None      # how the wind takes a cell: how far up its tree * 16 + how far out on its bough; and the bough's own beat

    def put(self, x, y, a, b=None, m=None, r=None, w=None):
        x, y = int(math.floor(x + .5)), int(math.floor(y + .5))
        if not (0 <= x < self.wide and 0 <= y < self.high) or (self.floor and y > self.floor): return          # floor: where a tree goes into the snow
        self.a[y, x] = max(0, min(14, round(a))); self.b[y, x] = max(0, min(14, round(a if b is None else b)))
        if m is not None: self.m[y, x] = m; self.t[y, x] = self.sway(y) * 16 + self.arm if self.sway else 0; self.p[y, x] = self.beat
        if r is not None: self.r[y, x] = r
        self.who[y, x] = 0
        self.v[y, x] = self.hue                    # the cast of a piece: 1 weathered grey, 2 ochre, 3 moss, 4 mauve
        self.w[y, x] = 0 if w is None else w

    def darken(self, x, y, by):
        x, y = int(math.floor(x + .5)), int(math.floor(y + .5))
        if 0 <= x < self.wide and 0 <= y < self.high and self.m[y, x] != SKY:
            self.a[y, x] = max(0, self.a[y, x] - by); self.b[y, x] = max(0, self.b[y, x] - by)

    def at(self, x, y):
        return self.m[y, x] if 0 <= x < self.wide and 0 <= y < self.high else SKY


def wobble(rng, n, step):
    """A hand never draws a straight run of equal lengths."""
    k = max(2, int(n / step) + 2); p = rng.random(k); x = np.linspace(0, k - 1.001, n); i = x.astype(int); f = x - i; f = f * f * (3 - 2 * f)
    return p[i] * (1 - f) + p[np.minimum(i + 1, k - 1)] * f


def lost(cx, base, tall, half, pools, deep=0.):
    """Decides which edges of a tree one does not see. `pools` are the places where the light finds it (across -1..1, up 0..1, how far each
    reaches). A bough is asked as a whole: 0 it keeps its full drawing, 1 it sinks into the blue mass of the crown."""
    edge = wobble(np.random.default_rng(int(cx)), 420, 5) * .5 - .25                # the light ends ragged, not on an ellipse
    def ask(x, y):
        u, v = (x - cx) / half, (base - y) / tall
        if v > .90: return 0., deep
        near = min((math.hypot((u - pu) / ru, (v - pv) / rv) for pu, pv, ru, rv in pools), default=9.) + edge[int(max(0, min(419, y)))]
        return (0. if near < .85 else .55 if near < 1.15 else 1.), deep
    return ask


def hush(s, x, y, hi, lo, side, tone):
    """The same bough with its voice lowered: back and body one step apart, no rim, and the gap below it only here and there dark."""
    c, deep = s.quiet(x, y) if s.quiet else (0., 0.)
    if not c: return c, hi, lo, 2.3, 2, 2.4
    body = round(6.4 + tone * .9 - deep); return c, round(hi + (body + 1.6 - hi) * c), round(lo + (body - lo) * c), 2.3 - 1.3 * c, 1, 2.4 if s.beat % 5 == 0 else 2.4 + (body - 4.2) * c


def limb(s, rng, x0, y0, reach, drop, thick, side, tone, night, load):
    """One laden bough, drawn as a mass and not as a line: a lit back, a blue body, a few fingers hanging from its rim.

    Tones are whole steps and hold over the length of the bough, so that neighbouring cells join into one shape.
    """
    d = 1 if reach > 0 else -1; n = max(2, int(round(abs(reach)))); lump, fing = wobble(rng, n + 1, 4.5), wobble(rng, n + 1, 1.5 + thick * .42)
    hi, lo = round(8.7 + tone * 1.6 - night * 1.4 - .5 * abs(side)), round(5.9 + tone * 1.2 - night * 1.1 - .5 * abs(side)); bare = load < .30; from_, to = rng.uniform(.18, .42), rng.uniform(.70, 1.)
    c, hi, lo, turn, step, gap = hush(s, x0 + reach * .6, y0 + drop * .4, hi, lo, side, tone); bare = bare and not c
    for i in range(n + 1):
        u = i / n; x = int(round(x0 + d * i)); y = y0 + drop * u ** 1.35 - .10 * abs(reach) * max(0, u - .72) * 2
        s.arm = int(round(15 * u ** 1.25 * min(1., .30 + abs(reach) / 30.)))
        belly = math.sin(math.pi * min(1., .30 + .70 * u)) ** .6 if u < 1 else .3; t = max(1., thick * belly * (.78 + .44 * lump[i])); hang = (fing[i] > .52) * (1 + thick * .22) + (fing[i] > .80) if not c else (lump[i] > .55) * (1 + thick * .15)
        top, low = int(round(y - t * .5)), int(round(y + t * .5 + hang))
        for yy in range(top, low + 1):
            v = (yy - top) / max(1, low - top + .6)
            if bare:
                if yy == top and from_ < u < to + .1: s.put(x, yy, lo - side * 1.2, lo + side * 1.2, SNOW, .6)
                else: q = 3.4 + tone * .5 - v * 1.2 - night; s.put(x, yy, q - side * .7, q + side * .7, NEEDLE, .22)
                continue
            q = hi + step * (c < 1) if (yy == top and from_ < u < to and tone > -.1 and t > 1.8) else hi if v < .46 else lo if v < .82 else lo - step
            s.put(x, yy, q - side * turn, q + side * turn, SNOW, (.92 - .55 * v) * (1 - .4 * c))
        for yy in range(low + 1, low + 2 + (thick > 3.4)):                          # what the bough keeps dark under itself
            if u < .93: s.put(x, yy, gap - night + getattr(s, 'soft', 0), gap - night + getattr(s, 'soft', 0), SNOW if gap > 3 else NEEDLE, .08)
    s.arm = 0


def pad(s, rng, x, y, half, high, side, tone, night, load):
    """A bough that points at us: one rounded cushion, its lower rim in fingers."""
    n = int(half) * 2 + 1; lump, fing = wobble(rng, n, 3.2), wobble(rng, n, 1.5 + high * .42); hi, lo = round(9.0 + tone * 1.6 - night * 1.4), round(6.2 + tone * 1.2 - night * 1.1); bare = load < .30
    c, hi, lo, bend, step, gap = hush(s, x, y, hi, lo, side, tone); bare = bare and not c; bend = bend * .78
    s.arm = int(round(min(9., 2 + half * .9)))
    for i in range(n):
        e = (i - int(half)) / (half + .6); dome = math.sqrt(max(0, 1 - e * e)); top = int(round(y - high * dome * (.62 + .25 * lump[i]) + abs(e) ** 1.8 * high * .5)); low = int(round(y + high * (.30 + .22 * dome) + abs(e) ** 1.8 * high * .55 + ((fing[i] > .50) * (1 + high * .22) + (fing[i] > .8) if not c else 0)))
        X = int(round(x)) + i - int(half); turn = e * .7 + side * .5
        for yy in range(top, low + 1):
            v = (yy - top) / max(1, low - top + .6)
            if bare: q = 3.4 + tone * .5 - v * 1.2 - night; s.put(X, yy, (lo if yy == top else q) - turn, (lo if yy == top else q) + turn, SNOW if yy == top else NEEDLE, .4 - .2 * v); continue
            q = hi + step * (c < 1) if (yy == top and abs(e + .1) < .55 and tone > -.1 and high > 2) else hi if v < .48 else lo if v < .84 else lo - step
            s.put(X, yy, q - turn * bend, q + turn * bend, SNOW, (.92 - .55 * v) * (1 - .4 * c))
        if abs(e) < .9: s.put(X, low + 1, gap - night + getattr(s, 'soft', 0), gap - night + getattr(s, 'soft', 0), SNOW if gap > 3 else NEEDLE, .08)
    s.arm = 0


class Nothing:
    """A sheet that takes no paint: lets one tree be redrawn while the dice for all the others fall as before."""
    arm = beat = hue = soft = 0; quiet = None
    def put(self, *a, **k): pass


def spruce(s, rng, cx, base, tall, half, snow=1., lean=0., bare=.0, depth=0., night=0., crown=.92, tier=None, heavy=0., gapat=None):
    """A spruce under snow, tier by tier from the ground up, so every tier lies on the one below."""
    own = (cx * 7 + tall) % 16; s.sway = lambda y: max(0, min(15, round(15 * max(0., (base - y) / tall) ** 1.6 * min(1., tall / 150))))
    trunk = lambda y: cx + lean * (base - y) / tall
    tip_y = base - tall; y = base - tall * bare - 1
    rows = max(3, int(tall / 24) + 2); field = rng.random((rows, 3)); field = (field - field.mean()) / (field.std() + .01)      # light and load gather over several tiers
    def mood(x, yy):
        v = max(0., min(rows - 1.001, (base - yy) / tall * (rows - 1))); u = max(0., min(1.999, ((x - cx) / (half * 2.) + .5) * 2)); i, j = int(v), int(u); v -= i; u -= j
        return .95 * ((field[i, j] * (1 - u) + field[i, j + 1] * u) * (1 - v) + (field[i + 1, j] * (1 - u) + field[i + 1, j + 1] * u) * v) + .10
    mine = np.random.default_rng(int(cx * 31 + tall * 7)); hang_ = 1 if mine.random() < .5 else -1
    form = [wobble(rng, 64, 2.6), wobble(rng, 64, 2.6)]                             # each side swells and draws in by itself
    gapat = gapat or (rng.uniform(.30, .72) if tall > 110 and rng.random() < .55 else -1)
    def width(sgn, t, k): return max(0., 1 - t) ** crown * half * (.70 + .62 * form[(sgn + 1) // 2][k % 64]) * (1 + heavy * sgn) * (.34 if abs(t - gapat) < .020 else 1) + 1.1
    for yy in range(int(tip_y + tall * .06), int(base)):
        t = (base - yy) / tall; core = half * (1 - t) ** crown * .50
        if abs(t - gapat) < .014: core = 1.6
        c, deep = s.quiet(cx, yy) if s.quiet else (0., 0.)
        for d in range(-int(core * (1 - heavy)), int(core * (1 + heavy)) + 1): q = 2.6 - night * .8 + (1.6 - deep * .5) * c; s.put(trunk(yy) + d, yy, q, q, NEEDLE, .06)
    for yy in range(int(base - tall * max(bare, .02)), int(base) + 1):
        for d in (-1, 0, 1)[:3 if tall > 90 else 2]: s.put(cx + d, yy, 1 + (d < 0), 1 + (d > 0), WOOD, .3)
    k = 0; gap = tier or max(3., tall / 21)
    while y > tip_y + 5:
        t = (base - y) / tall; k += 1; mid = trunk(y); step = gap * (.62 + .62 * (1 - t)) * rng.uniform(.85, 1.2)
        for sgn in ((-1, 1) if rng.random() < .5 else (1, -1)):
            s.beat = int(own + k * 1.3 + (sgn > 0) * 6 + rng.integers(0, 3)) % 16      # neighbours follow each other, so a breath runs down the crown
            r_ = width(sgn, t, k); m = mood(mid + sgn * r_ * .7, y); load = snow * (.78 + .40 * m)
            thick = min(step * 1.05, 1.1 + r_ * .17) * (.70 + .45 * min(1.4, max(.2, load)))
            limb(s, rng, mid + sgn * r_ * .10, y + rng.uniform(-.8, .8), sgn * r_ * .92, r_ * rng.uniform(.26, .42) + .6, thick, sgn * .9, m, night + .15, load)
            if r_ > 11: q = r_ * rng.uniform(.52, .70); limb(s, rng, mid + sgn * r_ * .08, y + step * .35, sgn * q, q * rng.uniform(.42, .60), thick * .95, sgn * .5, m * .8, night, load)
        reach = (width(-1, t, k) + width(1, t, k)) / 2; count = 1 + 2 * int(reach / 15 + .35)
        if abs(t - gapat) > .022:
            for j in range(count):
                ux = ((j + .5 + rng.uniform(-.2, .2)) / count - .5) * 1.15 + (.10 if k % 2 else -.10) * (count > 1); m = mood(mid + ux * reach, y); load = max(.32, snow * (.78 + .40 * m)); hw = min(7.5, max(1.4, reach * rng.uniform(.22, .32)))
                s.beat = int(own + k * 1.3 + j * 3 + 2) % 16
                at_ = y + reach * .20 + step * .25 + abs(ux) * reach * .22 + rng.uniform(-.8, .8); high = min(step * 1.0, 1.2 + hw * .8) * (.75 + .35 * min(1.3, max(.2, load)))
                pad(s if count > 1 else Nothing(), rng, mid + ux * reach, at_, hw, high, ux * 1.1, m, night, load)
                if count == 1:                                                     # the narrow part: one cushion in the middle of every tier reads as a ladder
                    luck = mine.random()
                    if luck < .36: continue                                        # here one looks through to the dark stem
                    if luck > .84: hw, high = hw * 1.45, high * 1.35               # and here two tiers carry one load
                    off = hang_ * mine.uniform(.26, .62); hang_ = -hang_ if mine.random() < .70 else hang_
                    pad(s, mine, mid + off * reach, at_ + abs(off) * reach * .2, hw * .92, high, off * 1.4, m, night, load)
        y -= step
    n = int(max(5, min(13, tall * .07))); sn = snow > .3                      # the leader, with its first short twigs
    kink = mine.uniform(.8, 2.2) * hang_ if mine.random() < .55 else 0; poor = mine.random() < .34      # no two leaders alike: some bent, some nearly bare
    for k in range(n):
        yy = tip_y + k; x = trunk(yy) + kink * max(0., 1 - k / 5.) ** 1.3
        if not sn: s.put(x, yy, 4 - (k > 2), 4 - (k > 2), NEEDLE, .5)
        else:                                                                # the crown runs out into it in the same snow, lit on one side; a black pin would look stuck on
            s.put(x, yy, 8.4 - k * .22 - night * 2, 6.6 - k * .22 - night * 2, SNOW, .7)
            if k > 2: s.put(x + (1 if hang_ > 0 else -1), yy, 5.2 - night, 5.8 - night, SNOW, .4)
            if k > n * .6: s.put(x - (1 if hang_ > 0 else -1), yy, 6.6 - night * 2, 5.2 - night * 2, SNOW, .4)
        if k < 2: continue
        for side in (-1, 1):
            if mine.random() < (.60 if poor else .30): continue
            lit = sn and mine.random() < (.30 if poor else .62)
            for d in range(1, max(1, int(round(k * .34 * mine.uniform(.6, 1.6)))) + 1):
                s.put(x + side * d, yy + d // 2, (9 if side < 0 else 6) - night * 3 if lit else 4.6 if sn else 3, (6 if side < 0 else 9) - night * 3 if lit else 4.6 if sn else 3, SNOW if lit or sn else NEEDLE, .7 if lit else .2)
    s.sway = None; s.beat = 0


def painted(s, cx, base, tall, half, left, right, masses, bare, seed, droop=.42, step=7., blade=(5, 9), wide=3.6, calm=.30, night=0., stem=(), dark=(), long=None):
    """A crown painted as ONE form instead of tier upon tier. Every twig is a flat stroke of one tone; where it is bright is decided by a few
    `masses` of snow that run across many boughs (across -1..1, up 0..1, how far each reaches, how much it hangs), so edges get lost on the far side.
    `long` are the few boughs one can follow in the quiet part (side, up, from, to, sag, thickness, lit or not), `dark` the hollows under the snow (across from, to, up from, to, how deep).
    `left`/`right` are the outline (up, width), `bare` the boughs that lost their load (side, up, length), `stem` the gaps (up, offset, cells)."""
    sheet, s = s, Sheet(s.wide, s.high); s.floor = sheet.floor; g = np.random.default_rng(seed); own = (cx * 7 + tall) % 16; s.sway = lambda y: max(0, min(15, round(15 * max(0., (base - y) / tall) ** 1.6 * min(1., tall / 150))))
    top = base - tall
    L, R_ = np.array(left, float), np.array(right, float)
    env = lambda sgn, v: 1.2 + half * max(0., 1 - v) ** .86 * float(np.interp(v, *(L if sgn < 0 else R_).T))
    dusk = wobble(np.random.default_rng(seed + 90), 64, 3.5); rag = wobble(g, 500, 7) * .5 - .25; rag2 = wobble(g, 500, 9) * .5 - .25
    def snow(x, y):                          # how much the light finds here: big shapes laid across many tiers, their rim torn
        v = (base - y) / tall; u = (x - cx) / (half * max(.12, 1 - v) ** .86); best = -1.
        for mu, mv, ru, rv, tilt in masses:
            du, dv = u - mu, v - mv + abs(u) * tilt; best = max(best, 1 - math.hypot(du / ru, dv / rv) + rag[int(y) % 500] + rag2[int(x * 3) % 500] * .6)
        return best
    def shade(x, y):                         # the hollows, laid out by hand: they open under a mass and run out to the rim. 0 none, else how far down in it
        v = (base - y) / tall; u = (x - cx) / (half * max(.12, 1 - v) ** .86)
        for u0, u1, v0, v1, high in dark:
            f = (u - u0) / (u1 - u0)
            if 0 < f < 1:
                e = (v0 + (v1 - v0) * f ** 1.3 - v) / (high * math.sin(math.pi * f ** .75) ** .6 * (1 + rag[int(x * 2) % 500]) + 1e-6)
                if 0 < e < 1: return e
        return 0
    # the quiet inside
    for y in range(int(top + 9), int(base) + 1):
        v = (base - y) / tall
        for x in range(int(round(cx - env(-1, v) * (.40 + rag[y] * .5))), int(round(cx + env(1, v) * (.40 + rag2[y] * .5))) + 1): s.arm = 0; q = 3.4 - night * .6; s.put(x, y, q, q, SNOW, .15)
    # boughs: each side keeps its own count
    boughs = []
    for sgn in (-1, 1):
        y = base - 2. - (sgn > 0) * step * .5
        while y > top + 9:
            v = (base - y) / tall; gap = step * (.55 + .75 * (1 - v)) * g.uniform(.6, 1.5); boughs.append((y, sgn, g.uniform(.66, 1.0) if g.random() < .72 else g.uniform(1.05, 1.28), g.uniform(.7, 1.4), 0, g.uniform(-.34, .06))); y -= gap
    y = base - 4.
    while y > top + 14:                       # and those that point at us
        v = (base - y) / tall; boughs.append((y, g.choice((-1, 1)), g.uniform(.25, .66), g.uniform(1.0, 1.7), 1, g.uniform(-.55, .30))); y -= step * (.40 + .45 * (1 - v)) * g.uniform(.6, 1.4)
    for sgn, v, r_ in bare: boughs = [b for b in boughs if not (b[1] == sgn and not b[4] and abs((base - b[0]) / tall - v) < .022)]
    boughs.sort(key=lambda b: -b[0])
    for k, (y0, sgn, far, sag, front, root) in enumerate(boughs):
        v = (base - y0) / tall; reach = env(sgn, v) * (far - root * (not front)); s.beat = int(own + k * .7 + (sgn > 0) * 6 + g.integers(0, 3)) % 16; drop = reach * droop * sag; n = max(2, int(reach / 1.5)); lift = g.uniform(.0, .25) * reach * .4
        x0 = cx + sgn * root * env(sgn, v)
        pts = [(x0 + sgn * reach * i / n, y0 - lift * math.sin(math.pi * i / n) + drop * (i / n) ** 1.25) for i in range(n + 1)]
        slope = droop * sag
        for i in range(n, -1, -1):
            u = i / n; x, y = pts[i]
            m = snow(x, y); size = min(1., .38 + reach / 22.) * (1.12 - .35 * u); ln = g.uniform(*blade) * size; turn = g.uniform(.55, 1.15) + slope * .4 + (1 - u) * .35 * front
            dx, dy = sgn * math.cos(turn), math.sin(turn); side = (x - cx) / (env(sgn, v) + 1.)
            low = v < calm; j = g.uniform(-.55, .55)
            if m > .62: q, mat, rel = 10.4 + j * 1.6, SNOW, .9
            elif m > .34: q, mat, rel = 8.8 + j * 1.2, SNOW, .82
            elif m > .06: q, mat, rel = 7.0 + j, SNOW, .7
            elif m > -.22: q, mat, rel = 5.4 + j, SNOW, .5
            else: q, mat, rel = 4.2 + j, SNOW, .3
            e = shade(x, y)
            if e: q, mat, rel = 3.8 if e < .42 else 4.6, SNOW, .2      # as deep a blue as there is, never black: alone among all the snow, bare needles read as a crow
            if low and mat == SNOW: k_ = min(1., (calm - v) / .10); q = q * (1 - .75 * k_) + (5.7 + j * 1.4 + 1.3 * (dusk[(k * 3) % 64] > .62) - .9 * (dusk[(k * 3) % 64] < .2)) * .75 * k_; rel = rel * (1 - .3 * k_)
            q -= night; G = (1.9 if mat == SNOW else .5) * (1 - .4 * low); qa, qb = q - side * G - (side > .35) * .8, q + side * G - (side < -.35) * .8
            wd = max(1., wide * size)
            for t in range(int(math.ceil(ln)) + 1):
                f = t / max(1., ln); w_ = wd * (.75 + .5 * math.sin(math.pi * min(1., f * .9 + .1))) * (1 - .35 * f)
                px, py = x + dx * t, y + dy * t; s.arm = int(round(15 * min(1., abs(px - cx) / (reach + 3)) ** 1.25 * min(1., .30 + reach / 30.)))
                for d in range(int(max(1, round(w_)))): s.put(px, py + d - w_ * .3, qa, qb, mat, rel)
            if m > .30 and not low and u > .12 and g.random() < .65:          # snow lies on the back of the bough, in runs, not on every one
                for d in (0, 1, 2)[:2 + (reach > 16)]: s.put(x + d * -sgn, y - .8 - d * .2, min(qa + 1.4, 12), min(qb + 1.4, 12), SNOW, .95)
    for sgn, v, r_ in bare:                   # one that threw its load off, or died: it leaves the crown, dips, and turns up at its end
        y0 = base - v * tall; s.beat = int(own + v * 40) % 16; a = max(7., env(sgn, v) * r_ * .95); x0 = cx + sgn * env(sgn, v) * .42
        out = [(int(x0 + sgn * i), int(y0 + a * .5 * (i / a) ** .8)) for i in range(int(a) + 1)]
        if sum(0 <= X < s.wide and s.m[Y, X] == SKY and sheet.who[Y, X] > 0 for X, Y in out) > 2 or sum(0 <= X < s.wide and s.m[Y, X] == SKY for X, Y in out) < 5: continue      # it needs the sky behind it: across a crown it is only a line
        for i in range(int(a) + 1):
            u = i / a; x = x0 + sgn * i; y = y0 + a * (.50 * u ** .8 - .30 * max(0., u - .72)); s.arm = int(round(15 * u ** 1.25 * min(1., .30 + a / 30.)))
            for d in range(2 if u < .45 else 1): s.put(x, y + d, 3.4 - d * .8, 3.4 - d * .8, SNOW, .2)      # deep blue, never black: a dark stroke against the sky reads as a bird
            if u > .35 and i % 5 == 3:
                for d in range(1, 3 + (i % 2)): s.put(x + sgn * d * .5, y + d, 3.0, 3.0, SNOW, .2)
            if .5 < u < .8: s.put(x, y - 1, 7.6, 7.6, SNOW, .7)
    for v, off, n in stem:                    # the stem shows only where the boughs part
        for i in range(n): s.arm = 0; s.put(cx + off + (i > n * .5), base - v * tall + i, 3.4, 3.4, SNOW, .2); s.put(cx + off + 1, base - v * tall + i, 4.2, 4.2, SNOW, .2) if 0 < i < n - 1 else None
    # what the light does not reach is one quiet body: two or three flat tones, darker towards the ground, and a few long boughs in it
    h = np.random.default_rng(seed + 400); slow = wobble(h, 420, 26) - .5; field = {}
    for y in range(max(0, int(top + 12)), min(s.high, int(base) + 4)):
        v = (base - y) / tall
        for x in range(max(0, int(cx - half * 1.7)), min(s.wide, int(cx + half * 1.7))):
            if s.m[y, x] != SNOW: continue
            m = snow(x, y); e = env(1 if x > cx else -1, v); u = (x - cx) / e
            if shade(x, y) and s.a[y, x] < 5: continue
            if m > .10 and v > calm * .55: continue                      # here the snow lies
            r_ = v + .05 * slow[int(abs(u) * 60 + (x > cx) * 170) % 420] * 2 - abs(u) * .05
            q = 5.4 - (r_ < .27) - (r_ < .11) - night
            far_ = u + .62 * ((v * 6.3 + abs(u) * .9 + slow[int(v * 300) % 420]) % 1. - .5)              # the turn away from the light jumps from bough to bough, or it is a seam
            field[y, x] = (q + (m > -.12 and v > calm) - .9 * (far_ > .3) * (v > calm), q + (m > -.12 and v > calm) - .9 * (far_ < -.3) * (v > calm))
    if long is None:                                      # never two alike, never a pair at one height
        long = []; v = .07; sgn = 1 if seed % 2 else -1
        while v < .62: long.append((sgn, v, h.uniform(-.05, .42), h.uniform(.80, 1.02), h.uniform(.30, .52), h.uniform(2.6, 4.4) * max(.55, min(1.6, env(sgn, v) / 26.)), h.random() < .62)); v += h.uniform(.04, .10); sgn = -sgn if h.random() < .72 else sgn
    for sgn, v, a0, a1, sag, fat, up in long:
        y = base - v * tall; e = env(sgn, v); sag = sag * e; n = max(3, int((a1 - a0) * e)); tips = wobble(h, n + 1, 3.2); own_ = h.integers(16)
        for i in range(n + 1):
            f = i / n; u = a0 + (a1 - a0) * f; x = int(round(cx + sgn * u * e)); yy = y - tall * .035 + sag * max(0., u) ** 1.5; w_ = fat * math.sin(math.pi * min(1., .04 + f * .92)) ** .9 + (tips[i] > .55) * 2.2 * (f > .25)
            for d in range(int(round(w_))):
                k = (int(round(yy)) + d, x)
                if k in field and w_ >= 1: qa, qb = field[k]; lift_ = (1.8 if d < w_ * .42 and .12 < f < .9 else .9) if up else -1.1; field[k] = (qa + lift_, qb + lift_); s.p[k] = own_
    for (y, x), (qa, qb) in field.items(): s.a[y, x], s.b[y, x], s.r[y, x] = max(2, round(qa)), max(2, round(qb)), .3 if y > base - tall * calm else .45
    for low_, most in ((True, 14), (False, 7)):           # specks of tone go under in what lies round them
        for q in range(2, 14):
            isle, n_ = _label((s.m == SNOW) & (np.abs(s.a - q) < (1 if low_ else 2))); size = np.bincount(isle.ravel()); speck = (isle > 0) & (size[isle] < most)
            if low_: speck[:max(0, int(base - tall * .5))] = False
            if not speck.any(): continue
            to = distance_transform_edt(speck | (s.m != SNOW), return_distances=False, return_indices=True)
            for ch in (s.a, s.b, s.r): ch[speck] = ch[to[0][speck], to[1][speck]]
    void = binary_fill_holes(s.m != SKY) & (s.m == SKY)      # no sky through the middle of a crown
    if void.any():
        to = distance_transform_edt(s.m != SNOW, return_distances=False, return_indices=True)
        for ch in (s.a, s.b, s.m, s.r, s.t, s.p): ch[void] = ch[to[0][void], to[1][void]]
    # the brush, not the pencil: a cell that stands alone joins its neighbours, a pinhole closes
    for turn in range(3):
        tone = np.where(s.m == SKY, -9, s.a + s.b); out = tone.copy(); H_, W_ = tone.shape; box = (slice(max(1, int(top)), int(base) + 6), slice(max(1, int(cx - half * 2)), int(cx + half * 2)))
        ys, xs = np.nonzero(np.ones_like(tone[box]))
        for y, x in zip(ys + box[0].start, xs + box[1].start):
            if not (0 < y < H_ - 1 and 0 < x < W_ - 1): continue
            near = [(y, x - 1), (y, x + 1), (y - 1, x), (y + 1, x)]; far_ = [abs(tone[y, x] - tone[p]) for p in near]
            if sum(f < 3 for f in far_) == 0 or (tone[y, x] < 0 and sum(tone[p] > 0 for p in near) >= 3):
                full = [p for p in near + [(y - 1, x - 1), (y - 1, x + 1), (y + 1, x - 1), (y + 1, x + 1)] if tone[p] > 0]
                if len(full) < 3:
                    if tone[y, x] > 0: s.m[y, x] = SKY
                    continue
                p = sorted(full, key=lambda p: tone[p])[len(full) // 2]
                for ch in (s.a, s.b, s.m, s.r, s.t, s.p): ch[y, x] = ch[p]
    holes, n_ = _label((s.m == SNOW)); size = np.bincount(holes.ravel()); fill = (holes > 0) & (size[holes] < 40)      # and a hollow has no windows
    s.m[fill] = SNOW; s.a[fill] = s.b[fill] = 4; s.r[fill] = .2
    gloom = (s.m == NEEDLE) | (s.m == WOOD) & (s.a < 3); crumbs, n_ = _label(gloom); size = np.bincount(crumbs.ravel())
    for y, x in zip(*np.nonzero(gloom & (size[crumbs] < 9))):      # a crumb of dark in the snow is no gap between boughs
        if y < top + 16: continue
        full = [p for p in ((y - 1, x), (y, x - 1), (y - 1, x - 1), (y - 1, x + 1), (y - 2, x), (y, x - 2)) if s.at(p[1], p[0]) == SNOW]
        if full:
            for ch in (s.a, s.b, s.m, s.r, s.t, s.p): ch[y, x] = ch[full[0]]
    parts, n_ = _label(s.m != SKY, np.ones((3, 3))); got = parts == (1 + int(np.argmax(np.bincount(parts.ravel())[1:])))      # nothing floats
    for ch in ('a', 'b', 'm', 'r', 't', 'p', 'v', 'w'): getattr(sheet, ch)[got] = getattr(s, ch)[got]
    behind = np.roll(np.roll(got, 2, 0), -2, 1) & ~got & (sheet.who > 0) & (sheet.m == SNOW)      # where one crown stands before another, the one behind steps back
    behind |= np.roll(np.roll(got, 3, 0), 4, 1) & ~got & (sheet.who > 0) & (sheet.m == SNOW)
    sheet.a[behind] = np.maximum(2, sheet.a[behind] - 1); sheet.b[behind] = np.maximum(2, sheet.b[behind] - 1)
    sheet.who[got] = cx; sheet.who[:max(0, int(top) + 14)][got[:max(0, int(top) + 14)]] = 0


def mend(s, least=46):
    """One crown cuts into another and leaves rags of its dark. What is too small to be a hollow becomes the snow next to it; a dead bough may stay where it has the sky behind it."""
    dark = (s.who > 0) & ((s.m == NEEDLE) | (s.m == WOOD)); part, n = _label(dark, np.ones((3, 3))); size = np.bincount(part.ravel(), minlength=n + 1)
    sky = binary_dilation(s.m >= SKY, np.ones((3, 3))); free = np.bincount(part[sky], minlength=n + 1); wood = np.bincount(part[s.m == WOOD], minlength=n + 1)
    rag = dark & ((size < least) & ~((wood > size * .5) & (free > size * .45) & (size > 9)))[part]
    from_ = distance_transform_edt(~((s.who > 0) & (s.m == SNOW)), return_distances=False, return_indices=True)
    for ch in (s.a, s.b, s.m, s.r, s.t, s.p): ch[rag] = ch[from_[0][rag], from_[1][rag]]
    return int(rag.sum())


def haze(s, box, amount, tone=4.):
    x0, y0, x1, y1 = box
    sel = s.m[y0:y1, x0:x1] != SKY
    for ch in (s.a, s.b):
        v = ch[y0:y1, x0:x1]; v[sel] = np.round(v[sel] * (1 - amount) + tone * amount).astype(np.int16)


# ───────────────────────── a quick look, night only; the real colours are made in ramps.js
def _hex(h): return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float)


def _ramp(stops, n=15):
    p = np.stack([_hex(h) for h in stops.split()]); t = np.linspace(0, len(p) - 1.0001, n); i = t.astype(int); f = (t - i)[:, None]
    return p[i] * (1 - f) + p[i + 1] * f


NIGHT = {SNOW: _ramp('#070c1e #13244c #2c4879 #5f83b4 #a9c4de #e9f2f7'), NEEDLE: _ramp('#050917 #0c1c34 #17364f #2f5f74 #6d9cab #c2d8dc'),
         WOOD: _ramp('#08091a #1a1a30 #33304a #5b5470 #958da2 #cfc8d2'), STONE: _ramp('#080b1a #191f36 #353e5a #626c88 #9aa4b8 #d5dbe4'),
         FUR: _ramp('#140a14 #3a1c1e #6d3a26 #a8632f #d99a5a #f6dcae'), RED: _ramp('#12060f #3a1020 #6d1c28 #a83434 #d8685a #f4b8a0'),
         GLOW: _ramp('#1a0c10 #58230f #a8501a #e69038 #fbc665 #fff0be'), ICE: _ramp('#050916 #0d1a38 #1c3157 #3d5a86 #7f9dbf #cfe0ec')}
SKYTOP, SKYLOW = _hex('#070a1c'), _hex('#223a68')


WARM = {SNOW: _ramp('#3a3560 #6a4a7c #a8627e #d98268 #f2ab74 #fbcf92 #fee9c0', 9), WOOD: _ramp('#1c1020 #3c1a1e #6a2f1c #98501f #c9782c #eba548 #fdd384', 9)}


def look(s, side='a', scale=1, lamp=1.):
    from PIL import Image
    q = getattr(s, side); out = np.zeros((s.high, s.wide, 3)); y = np.linspace(0, 1, s.high)[:, None, None]
    out[:] = SKYTOP * (1 - y) + SKYLOW * y
    for m, ramp in NIGHT.items(): out = np.where((s.m == m)[..., None], ramp[q], out)
    if lamp:
        w = np.clip(np.floor(s.w * lamp + s.r * .95), 0, 8).astype(int); w[s.w < .12] = 0; k = np.clip(w / 5., 0, 1)[..., None] ** .8 * .95; tone = (q / 14.)[..., None]
        for m in (SNOW, WOOD, NEEDLE, STONE, RED, ICE, FUR):
            hot = WARM[SNOW if m in (SNOW, ICE) else WOOD][w] * ((.42 + .58 * tone) if m in (SNOW, ICE) else (.30 + 1.35 * tone)); lum = lambda c: c @ np.array([.3, .59, .11])
            mixed = out * (1 - k) + hot * k; out = np.where(((s.m == m) & (w > 0))[..., None], np.where((lum(mixed) > lum(out))[..., None], mixed, out * .75 + mixed * .25), out)
    im = Image.fromarray(out.clip(0, 255).astype(np.uint8))
    return im.resize((s.wide * scale, s.high * scale), Image.NEAREST) if scale > 1 else im
