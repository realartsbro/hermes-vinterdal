"""The lake, drawn cell by cell. The framing (cadrage.png) says where things stand; everything you see is drawn here."""
import math
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, uniform_filter, binary_dilation, binary_erosion, label

sys.path.insert(0, str(Path(__file__).parent))
from hand import *            # noqa: F401,F403
import hand

HAZE = 9
hand.NIGHT[HAZE] = np.concatenate([hand._ramp('#1f3560 #14264a #0c1a36', 9), hand._ramp('#24406b #3f5f8c #6f8fb5', 6)])
SHORE = 306                                                    # where the open lake ends, far away
BANK_TOP = [(326, 317), (350, 314), (372, 310), (398, 305), (436, 300), (470, 296), (520, 292), (600, 289), (760, 289), (840, 292), (960, 294)]
BANK_LOW = [(326, 317), (350, 319.5), (378, 323), (410, 326), (452, 329), (500, 331), (590, 333), (640, 336), (700, 338), (760, 341), (840, 345), (960, 352)]
LAMP = (642, 273)


def at(points, x):
    p = np.array(points, float); return np.interp(x, p[:, 0], p[:, 1])


# ───────────────────────── noise that stays put
def noise(u, v, seed):
    iu, iv = np.floor(u).astype(np.int64), np.floor(v).astype(np.int64); fu, fv = u - iu, v - iv
    fu = fu * fu * (3 - 2 * fu); fv = fv * fv * (3 - 2 * fv)
    def h(a, b):
        n = (a * 374761393 + b * 668265263 + seed * 1442695041) & 0xffffffff
        n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff
        return ((n ^ (n >> 16)) & 0xffff) / 65535.
    return (h(iu, iv) * (1 - fu) + h(iu + 1, iv) * fu) * (1 - fv) + (h(iu, iv + 1) * (1 - fu) + h(iu + 1, iv + 1) * fu) * fv


def even(v):
    """Spread values evenly over 0..1, so they work as a threshold."""
    o = np.empty_like(v, dtype=float); o[np.argsort(v, kind='stable')] = np.linspace(0, 1, len(v)); return o


def settle(q, mask, size=(3, 5), passes=2):
    """Lets each cell join the tone most of its neighbours have: flat shapes with grown edges."""
    q = np.where(mask, q, -1)
    for _ in range(passes):
        best, count = q.copy(), np.zeros(q.shape)
        for t in range(15):
            n = uniform_filter((q == t).astype(np.float32), size) + (q == t) * 1e-3
            take = n > count; best = np.where(take, t, best); count = np.where(take, n, count)
        q = np.where(mask, best, -1)
    return q


def polygon(points):
    im = Image.new('L', (W, H), 0); ImageDraw.Draw(im).polygon([tuple(p) for p in points], fill=255); return np.asarray(im) > 0


# ───────────────────────── far away
def far(s):
    """The other shore, laid out by hand from the back to the front: three ridges, the wood in closed masses, a village at the end
    of a bay, a farm by itself, and a spit of land that pushes in front of it all. Tones 0..8 are mist to dark, 9..14 snow.
    The low half of the relief byte (s.beat) says what the shader may do with a cell: 1..13 a window, 15 the open railway."""
    r = np.random.default_rng(4); K = HAZE

    def line(points, rough=0., step=9.):
        """A contour in whole cells. It holds its height for a few cells before it gives way, never for the same number twice."""
        want = at(points, np.arange(640)) + rough * (wobble(r, 640, step) * 2 - 1); out = np.zeros(640, int); y, held, hold = round(want[0]), 0, 3
        for i in range(640):
            d = want[i] - y; held += 1
            if abs(d) > 1.3 or (abs(d) > .5 and held >= hold): y += round(d) if abs(d) > 1 else int(np.sign(d)); held, hold = 0, int(r.integers(2, 8))
            out[i] = y
        return out

    def mass(top, low, tone, x0=0, x1=640):
        for i in range(max(0, x0), min(640, x1)):
            for y in range(top[i], (low[i] if hasattr(low, '__len__') else low) + 1): s.put(i, y, tone, tone, K, .3)

    def dab(x, y, n, tone):
        for d in range(n):
            if s.at(x + d, y) == K: s.put(x + d, y, tone, tone, K, .5)

    def fir(x, base, high, tone, lean=0, snow=None):
        """A tree of the other shore: a bare tip, then uneven tiers, one side heavier."""
        wide = (0, 0, 1, 1, 1, 2, 1, 2, 2, 3, 2, 3, 3, 4)
        for k in range(high):
            w = wide[min(k, 13)]; lo, hi = -w + (lean > 0 and w > 1), w - (lean < 0 and w > 1)
            for d in range(lo, hi + 1): s.put(x + d, base - high + 1 + k, tone, tone, K, .3)
            if snow is not None and w and k % 3 == 2 and k < high - 1: s.put(x + (lo if lean <= 0 else hi), base - high + 1 + k, snow, snow, K, .5)

    def stamp(x, base, art, key):
        rows = art.strip('\n').split('\n')
        for j, row in enumerate(rows):
            for i, ch in enumerate(row):
                if ch == '.' or ch == ' ': continue
                lamp = 'abcdefghijklm'.find(ch) + 1; s.beat = lamp; q = 8 if lamp else key[ch]; s.put(x + i, base - len(rows) + 1 + j, q, q, K, .5 if q > 8 else .2); s.beat = 0

    # three ridges: one nearly gone in the mist, one with an open flank, one long and low
    mass(line([(0, 279), (30, 277), (62, 272), (88, 269), (104, 264), (118, 261), (129, 260), (138, 262), (150, 266), (163, 265), (175, 264), (186, 266), (204, 271), (236, 274), (282, 277), (380, 282), (460, 286), (640, 290)], .6, 9), 300, 0)
    crest = line([(196, 292), (224, 287), (243, 281), (258, 277), (266, 273), (283, 271), (293, 270), (302, 267), (309, 265), (316, 262), (323, 261), (327, 264), (332, 269), (338, 271), (346, 270), (354, 271), (366, 276), (384, 279), (398, 284), (450, 289), (640, 293)], .4, 7); mass(crest, 300, 2)
    for y, runs in {262: ((317, 4),), 263: ((314, 6),), 264: ((312, 7),), 265: ((310, 5), (316, 3)), 266: ((307, 6), (315, 3)), 267: ((304, 8), (314, 4)), 268: ((301, 5), (308, 3), (314, 3)), 269: ((299, 4), (307, 4), (313, 2)), 270: ((296, 5), (306, 3), (312, 3)),
                    271: ((286, 11), (305, 3), (312, 1)), 272: ((284, 5), (290, 4), (298, 2), (304, 3), (311, 2)), 273: ((282, 3), (289, 3), (297, 3), (303, 2)), 274: ((281, 2), (288, 2), (296, 3), (302, 3), (341, 3)), 275: ((295, 2), (301, 2), (340, 2)), 276: ((294, 2),)}.items():
        for x, n in runs: dab(x, y, n, 0)      # snow on the flank, parted by gullies
    for x, y, n in ((342, 272, 6), (340, 273, 5), (346, 273, 2)): dab(x, y, n, 0)
    for k, (x, n) in enumerate(((322, 2), (321, 4), (321, 6), (320, 6), (320, 8), (319, 9), (318, 7), (318, 6), (317, 6), (316, 5), (316, 3), (315, 2))): dab(x, 263 + k, n, 3)
    mass(line([(0, 283), (28, 281), (74, 280), (118, 283), (164, 286), (206, 287), (262, 288), (330, 286), (376, 288), (430, 287), (520, 290), (640, 291)], .6, 13), 300, 3)

    # the wood stands in closed masses; only a few old trees look out of it, where they were wanted
    def stand(trees, line_, tone, snow=None):
        for x, high, lean, down in trees: fir(x, line_[x] + down, high, tone, lean, snow)
    wood_ = line([(0, 285), (10, 283), (24, 284), (33, 288), (47, 290), (60, 287), (70, 283), (86, 281), (99, 283), (107, 287), (124, 289), (133, 292), (152, 294), (166, 292), (180, 290), (197, 291), (210, 294), (236, 293), (268, 293), (279, 290), (290, 288), (303, 285), (322, 286), (331, 290), (341, 291), (350, 294), (384, 294), (391, 289), (402, 287), (424, 285), (446, 287), (500, 289), (640, 291)], .9, 6); mass(wood_, 300, 5)
    stand(((7, 5, 1, 2), (11, 8, 0, 3), (27, 6, 1, 3), (66, 5, -1, 2), (78, 8, -1, 3), (82, 6, 0, 2), (89, 11, 1, 4), (103, 6, 1, 3), (128, 6, 0, 3), (171, 5, -1, 2), (185, 8, 0, 4), (189, 6, 1, 3), (205, 5, 0, 2), (299, 6, -1, 2), (307, 10, 1, 4), (326, 7, 1, 3), (398, 7, -1, 3), (418, 6, 0, 2), (422, 10, 1, 4)), wood_, 5)
    stand(((14, 8, 0, 9), (20, 6, 1, 7), (74, 8, 0, 11), (85, 7, 1, 9), (93, 9, -1, 11), (97, 6, 1, 8), (176, 6, 0, 7), (192, 7, 1, 8), (302, 7, 0, 9), (313, 9, 1, 10), (318, 6, -1, 8), (406, 7, 0, 9), (413, 8, 1, 10)), wood_, 6)

    # from here on whatever is drawn stands in front of the railway
    for y in range(288, 298): s.p[y, :446] = np.where(s.m[y, :446] == K, 15, 0)

    # snow at the foot of the wood, then the frozen margin; its rim wanders, tongues of it lie further out on the ice
    foot = line([(0, 298), (110, 298), (121, 299), (136, 297), (147, 296), (158, 298), (170, 299), (183, 297), (197, 296), (209, 298), (222, 299), (240, 296), (290, 296), (300, 298), (346, 298), (352, 297), (386, 297), (394, 299), (420, 299), (640, 299)], .5, 11)
    land = line([(0, 302), (110, 301), (150, 300), (196, 299), (214, 301), (232, 303), (262, 302), (290, 303), (312, 304), (336, 302), (360, 303), (384, 302), (410, 304), (640, 303)], .8, 12)
    rim = np.maximum(306, line([(0, 310), (40, 311), (96, 309), (150, 310), (190, 309), (222, 307), (252, 309), (284, 306), (322, 309), (362, 307), (400, 309), (640, 308)], 1., 17)); swell = wobble(r, 640, 26), wobble(r, 640, 13), wobble(r, 640, 38)
    for i in range(640):
        for y in range(foot[i], rim[i] + 1):
            q = (12 if y < foot[i] + 1 + 1.6 * swell[0][i] and swell[1][i] > .35 else 11) if y < land[i] else 10 if y == land[i] and swell[1][i] < .7 else 9 if swell[1][(i + 9 * y) % 640] < .72 or y == rim[i] else 10
            s.put(i, y, q, q, K, .5)
    for x, y, n in ((219, 304, 5), (227, 304, 3), (246, 303, 6), (301, 305, 7), (338, 303, 5), (346, 304, 3), (388, 303, 4)): dab(x, y, n, 8)      # reed and stones where the land ends
    for x, y, n in ((52, 313, 25), (60, 314, 11), (131, 312, 30), (147, 313, 9), (226, 309, 19), (233, 310, 34), (249, 311, 12), (300, 310, 21), (292, 311, 17), (356, 309, 16)):
        for d in range(n): s.put(x + d, y, 9 + (3 < d < n * .6), 9 + (3 < d < n * .6), K, .5)

    # the near edge of the wood, darker, with gaps where one looks through at the line
    near = line([(0, 292), (16, 290), (27, 292), (38, 296), (50, 295), (58, 298), (61, 304), (71, 304), (74, 298), (82, 294), (97, 292), (106, 293), (113, 297), (120, 299), (123, 306), (290, 306), (291, 299), (294, 294), (299, 290), (304, 292), (311, 288), (319, 287), (325, 291), (332, 289), (337, 292), (343, 291), (347, 295), (350, 306), (391, 306), (393, 297), (398, 292), (409, 291), (414, 296), (417, 306), (640, 306)], .9, 5)
    hem = line([(0, 301), (60, 300), (110, 302), (290, 299), (296, 302), (306, 301), (314, 299), (322, 300), (329, 303), (338, 304), (345, 301), (349, 300), (391, 301), (404, 303), (418, 301), (640, 301)], .9, 7)
    for i in range(640):
        for y in range(near[i], hem[i] + 1): s.put(i, y, 7, 7, K, .2)
    stand(((12, 9, 1, 4), (19, 7, 0, 3), (46, 7, 1, 4), (79, 7, -1, 4), (92, 10, 0, 5), (101, 7, 1, 4), (293, 7, -1, 6), (300, 9, 0, 4), (307, 6, 1, 3), (312, 12, 1, 6), (317, 8, -1, 3), (331, 9, 0, 4), (335, 6, 1, 4), (342, 10, 1, 6), (397, 7, -1, 3), (404, 10, 0, 5)), near, 7)
    stand(((303, 7, 0, 9), (309, 8, 1, 12), (322, 9, -1, 11), (327, 6, 1, 10), (338, 7, 1, 10), (401, 6, 0, 8), (88, 7, 1, 9)), near, 8)

    # along the bay the wood comes down to the ice in a few places
    for x, base, high, lean in ((117, 301, 7, 0), (137, 300, 6, -1), (140, 301, 9, 0), (143, 300, 5, 1), (163, 300, 4, 0), (177, 300, 7, 1), (181, 301, 5, 0), (203, 299, 8, -1), (206, 300, 6, 1)): fir(x, base, high, 6, lean)
    for x, y, n in ((115, 300, 6), (134, 299, 12), (138, 300, 7), (152, 299, 7), (161, 300, 5), (174, 299, 11), (178, 300, 6), (200, 299, 9)): dab(x, y, n, 6)

    # the village: gables, one church, everybody close together. Letters are windows, in the order in which they go dark last
    key = dict(s=12, S=11, t=10, w=7, x=8, o=6)
    stamp(240, 299, """
.....s....
....sss...
...sswss..
..sswwwss.
...wwgww..
...wwwww..
...wjwdw..
...wwwww..""", key)
    stamp(251, 298, """
..x.........
..x.........
..x.........
.sx.........
.sx.........
.sxx........
.wxx........
.wxx........
.wkx.sssss..
.wxxsssssss.
.wxxSSSSSSSS
.wxxwwwwwww.
.wxxwbwhwbw.
.wxxwwwwwww.""", key)
    stamp(264, 300, """
..ssssss..
.ssssssss.
SSSSSSSSSS
.wwwwwwww.
.wcwwfwiw.
.wwwwwwww.""", key)
    stamp(275, 299, """
...s...
..sss..
.sswss.
sswwwss
.wwwww.
.wxwaw.
.wwwww.""", key)
    stamp(232, 301, """
..ssss..
.ssssss.
SSSSSSSS
.wwwlww.
.wwwwww.""", key)
    stamp(219, 303, """
.sssss..
sssssss.
SSSSSSSS
.wxxxxw.
.wxxxxw.""", key)
    for x, base, high, lean in ((230, 300, 6, 0), (250, 300, 5, 1), (274, 301, 6, 0), (284, 300, 8, -1), (287, 300, 5, 1), (289, 303, 6, 0), (351, 302, 5, 1), (354, 303, 3, 0)): fir(x, base, high, 7, lean, 10)
    # a farm that keeps to itself, in its own clearing
    stamp(361, 299, """
..sssss....
.sssssss...
SSSSSSSSS..
.wwwwwww...
.wxwwmww...
.wwwwwww...""", key)
    stamp(372, 300, """
.sssssssss.
sssssssssss
SSSSSSSSSSS
.wwwwwwwww.
.wwwxxwwww.""", key)
    fir(358, 300, 10, 7, 1, 10)

    # the spit of land: it lies before the bay, dark and wooded where it leaves the picture, bare at its tip
    top = line([(0, 303), (60, 303), (110, 302), (150, 303), (178, 304), (196, 305), (206, 306), (640, 306)], .5, 11); low = np.maximum(306, line([(0, 311), (30, 310), (70, 308), (120, 310), (160, 309), (190, 308), (209, 307), (640, 306)], .8, 14))
    for i in range(0, 211):
        for y in range(top[i], low[i] + 1): q = 12 if y == top[i] and swell[0][i] > .3 else 11 if y < top[i] + 2 + 1.6 * swell[1][i] else 10 if y < low[i] - 1.4 * swell[2][i] else 9; s.put(i, y, q, q, K, .5)
    shade = line([(0, 298), (14, 295), (27, 297), (35, 301), (48, 300), (58, 297), (72, 299), (90, 301), (112, 300), (128, 301), (137, 304), (640, 309)], .9, 5); skirt = line([(0, 305), (40, 304), (90, 306), (138, 304), (640, 304)], .9, 6)
    for i in range(0, 140):
        for y in range(shade[i], skirt[i] + 1): s.put(i, y, 8, 8, K, .2)
    stand(((9, 8, 1, 4), (23, 7, 0, 5), (30, 5, 1, 4), (54, 9, -1, 5), (61, 7, 1, 4), (76, 6, 0, 4), (104, 9, -1, 5), (110, 12, 1, 5), (116, 6, 0, 4), (127, 8, -1, 5)), shade, 8)
    stand(((14, 7, 0, 9), (18, 6, 1, 8), (59, 6, 0, 7), (64, 5, 1, 6)), shade, 7)
    for x, base, high, lean, snow in ((143, 306, 9, 1, 6), (147, 306, 5, 0, None), (166, 306, 7, -1, 6), (169, 307, 10, 0, 6), (188, 307, 4, 1, None)): fir(x, base, high, 8, lean, snow)
    for x, n in ((141, 7), (164, 8), (186, 4)): dab(x, 307, n, 9)


# ───────────────────────── the wood behind the cabin
# Three depths. The two slim ones and the one behind the leader are closed dark masses; the leader and the two in front carry the drawing.
PLACED = {510: dict(pools=[(-.3, .74, .9, .06)], deep=2.), 562: dict(pools=[], deep=2.4), 604: dict(pools=[(.3, .66, .9, .08)], deep=1.8),
          584: dict(pools=[(-.35, .62, .95, .18), (.55, .36, .4, .06)], deep=.9),
          470: dict(pools=[(-.25, .62, .9, .18), (.6, .30, .45, .07)]), 541: dict(pools=[(.1, .68, 1., .17), (-.6, .36, .45, .08)])}


def stand(s, r, cx, base, tall, half, tier=15., **k):
    """A tree that knows which of its edges are lost, with fewer and heavier tiers than the wood behind it. The dice of the others stay where they were."""
    spruce(Nothing(), r, cx, base, tall, half, **k); s.quiet = lost(cx, base, tall, half, **PLACED[cx]); s.floor = base + 3; spruce(s, np.random.default_rng(cx), cx, base, tall, half, tier=tall / tier, **k); s.quiet = s.floor = None


# The tall ones carry the picture, so each has its own outline, its own two or three masses of snow and its own misfortunes.
PAINTED = {
    584: dict(long=[(-1, .3, .1, 1.02, .46, 5, 1), (1, .345, .35, 1.0, .4, 4, 1), (1, .225, -.1, .95, .42, 5.5, 1), (-1, .185, -.05, .7, .36, 3, 0), (-1, .13, .25, 1.05, .34, 5, 1), (1, .09, .3, .9, .28, 3.5, 0)], dark=[(-.15, 1.2, .655, .56, .085)], seed=12, step=7., wide=3.8, left=[(0, .95), (.18, 1.), (.30, .72), (.42, 1.05), (.55, .95), (.63, .55), (.74, 1.05), (.86, .75), (1, .6)], right=[(0, 1.), (.2, .85), (.33, 1.1), (.46, .65), (.55, .8), (.68, 1.1), (.78, .6), (.9, 1.), (1, .6)],
              masses=[(-.25, .80, .75, .10, .05), (-.35, .50, .70, .15, .10), (.45, .33, .5, .07, .08)], bare=[(1, .60, .9), (-1, .665, .8)], stem=[(.655, 0, 5), (.40, -1, 4)]),
    541: dict(long=[(-1, .225, .0, 1.0, .46, 4.5, 1), (1, .29, .2, .95, .44, 3, 0), (1, .17, .1, 1.02, .42, 4.5, 1), (-1, .09, .15, .92, .3, 3.5, 1)], dark=[(.0, 1.2, .475, .385, .085)], seed=5, step=6.4, wide=3.4, left=[(0, 1.), (.14, .8), (.30, 1.12), (.44, .7), (.60, 1.), (.72, .62), (.85, 1.), (1, .6)], right=[(0, .9), (.2, 1.1), (.36, .7), (.50, 1.), (.64, .66), (.78, 1.), (.9, .7), (1, .6)],
              masses=[(-.20, .60, .8, .15, .10), (-.5, .33, .45, .07, .10), (.2, .86, .7, .05, .0)], bare=[(1, .44, 1.), (-1, .74, .9)], stem=[(.73, 0, 4), (.42, 0, 3)]),
    510: dict(long=[(1, .52, .0, .95, .44, 3, 1), (-1, .27, -.05, 1.0, .46, 4, 1), (1, .33, .1, 1.0, .42, 3.5, 1), (1, .16, .0, .9, .4, 3.5, 1), (-1, .12, .2, .9, .3, 3, 0)], seed=8, step=6., wide=3., night=.4, left=[(0, .9), (.25, 1.05), (.45, .7), (.62, 1.), (.8, .7), (1, .6)], right=[(0, 1.), (.2, .8), (.4, 1.1), (.58, .7), (.75, 1.), (1, .6)],
              masses=[(-.45, .66, .55, .10, .08), (-.4, .40, .4, .06, .08)], bare=[(1, .80, .8)], stem=[(.54, 0, 4), (.80, 0, 3)]),
    470: dict(long=[(1, .27, -.05, .98, .48, 3.5, 1), (-1, .2, .1, 1.0, .42, 4, 1), (1, .12, .15, 1.0, .36, 3.5, 1), (-1, .1, .0, .6, .3, 2.5, 0)], seed=3, step=6., wide=3.4, left=[(0, 1.05), (.2, .9), (.38, 1.1), (.55, .75), (.72, 1.), (1, .6)], right=[(0, .95), (.16, 1.1), (.34, .75), (.52, 1.05), (.68, .7), (.85, 1.), (1, .6)],
              masses=[(-.15, .50, .8, .19, .12), (.1, .82, .8, .07, .0)], bare=[(1, .60, 1.)], stem=[(.70, 0, 3)]),
    738: dict(dark=[(-.1, 1.2, .585, .49, .08)], seed=17, step=7.4, wide=4., left=[(0, 1.), (.2, .9), (.36, 1.1), (.5, .7), (.62, 1.05), (.76, .75), (.88, 1.), (1, .6)], right=[(0, .9), (.22, 1.1), (.40, .75), (.56, 1.1), (.68, .65), (.8, 1.), (1, .6)],
              masses=[(-.30, .70, .8, .13, .08), (-.2, .40, .6, .10, .12)], bare=[(1, .62, 1.)], stem=[(.55, 0, 4)]),
    604: dict(dark=[(-1.15, .1, .57, .64, .07)], seed=19, step=6.4, wide=3.4, left=[(0, 1.), (.3, .8), (.5, 1.), (.7, .7), (1, .6)], right=[(0, 1.), (.25, 1.1), (.45, .75), (.62, 1.1), (.78, .7), (.9, 1.), (1, .6)],
              masses=[(.15, .74, .8, .10, .08), (.5, .46, .5, .07, .10)], bare=[(1, .56, 1.)], stem=[(.60, 0, 3)]),
    626: dict(dark=[(.0, 1.2, .47, .39, .08)], seed=23, step=6., wide=3.2, left=[(0, 1.), (.3, .85), (.55, 1.1), (.75, .7), (1, .6)], right=[(0, 1.), (.2, .8), (.45, 1.1), (.66, .7), (.85, 1.), (1, .6)],
              masses=[(-.25, .62, .8, .16, .10)], bare=[(1, .72, 1.1)]),
    716: dict(seed=27, step=6.4, wide=3.4, left=[(0, 1.), (.2, 1.1), (.42, .75), (.6, 1.1), (.78, .7), (1, .6)], right=[(0, 1.), (.3, .8), (.5, 1.), (1, .6)],
              masses=[(-.35, .74, .8, .10, .08), (-.4, .42, .6, .10, .10)], bare=[(-1, .55, 1.)]),
    562: dict(seed=31, step=5.4, wide=2.8, night=.6, left=[(0, 1.), (.4, .8), (.6, 1.1), (1, .6)], right=[(0, 1.), (.3, 1.1), (.55, .75), (.75, 1.), (1, .6)],
              masses=[(-.2, .70, .7, .11, .05)], bare=[(1, .6, 1.)]),
    776: dict(long=[(-1, .41, .45, 1.0, .4, 4, 1), (-1, .285, .05, .98, .46, 6, 1), (-1, .2, -.1, .62, .4, 3.5, 0), (-1, .165, .3, 1.06, .36, 5.5, 1), (-1, .075, .0, .8, .3, 4.5, 1), (1, .3, .1, .9, .4, 5, 1), (1, .14, .2, 1.0, .36, 5, 1)], dark=[(-1.2, .1, .575, .645, .06)], seed=14, step=8., wide=4.4, blade=(6, 11), left=[(0, .95), (.15, 1.05), (.28, .78), (.42, 1.08), (.52, .9), (.60, .62), (.72, 1.08), (.82, .7), (.92, 1.), (1, .6)], right=[(0, 1.), (.2, .85), (.4, 1.1), (.55, .7), (.7, 1.), (.85, .7), (1, .6)],
              masses=[(-.45, .72, .8, .09, .10), (-.55, .43, .75, .14, .14), (.4, .86, .6, .05, .05)], bare=[(-1, .61, 1.2), (-1, .30, 1.)], stem=[(.60, -1, 6), (.80, 0, 4)]),
    812: dict(dark=[(.0, 1.2, .66, .57, .07)], seed=41, step=7., wide=3.8, night=.5, left=[(0, 1.), (.25, .85), (.45, 1.1), (.6, .7), (.75, 1.05), (.88, .7), (1, .6)], right=[(0, 1.), (.3, 1.1), (.5, .75), (.66, 1.), (.8, .7), (1, .6)],
              masses=[(-.3, .77, .8, .11, .08), (-.2, .50, .5, .08, .10)], bare=[(-1, .60, 1.)], stem=[(.64, 0, 4)]),
    868: dict(dark=[(-.1, 1.2, .5, .41, .075)], seed=43, step=7.4, wide=4., night=.4, left=[(0, 1.), (.3, 1.1), (.52, .8), (.66, 1.1), (.78, .65), (.9, 1.), (1, .6)], right=[(0, 1.), (.25, .85), (.5, 1.1), (.7, .75), (.85, 1.), (1, .6)],
              masses=[(-.4, .64, .7, .14, .10), (.1, .87, .8, .05, .0)], bare=[(1, .72, 1.)], stem=[(.79, 0, 4)]),
    848: dict(dark=[(-1.1, .1, .4, .46, .08)], seed=45, step=5.6, wide=3.2, left=[(0, 1.), (.4, .85), (.65, 1.1), (1, .6)], right=[(0, 1.), (.35, 1.1), (.6, .75), (.8, 1.), (1, .6)], masses=[(-.2, .62, .8, .17, .10)], bare=[(1, .55, 1.)]),
    922: dict(dark=[(-.1, 1.2, .64, .55, .07)], seed=47, step=7.6, wide=4.2, night=.2, left=[(0, 1.), (.2, .85), (.45, 1.1), (.58, .75), (.72, 1.1), (.86, .7), (1, .6)], right=[(0, 1.), (.3, 1.05), (.55, .8), (.68, 1.1), (.82, .7), (1, .6)],
              masses=[(-.3, .74, .8, .10, .10), (-.45, .48, .6, .11, .12)], bare=[(-1, .60, 1.1)], stem=[(.61, 0, 4)]),
    950: dict(dark=[(-1.1, .1, .46, .53, .07)], seed=49, step=6., wide=3.4, left=[(0, 1.), (.3, 1.1), (.55, .75), (.75, 1.), (1, .6)], right=[(0, 1.), (1, .7)], masses=[(-.3, .66, .8, .14, .08)], bare=[(-1, .48, 1.)]),
    816: dict(dark=[(-.05, 1.2, .53, .43, .08)], seed=51, step=6.6, wide=3.8, left=[(0, 1.), (.2, .85), (.38, 1.1), (.55, .7), (.7, 1.), (.85, .75), (1, .6)], right=[(0, 1.), (.25, 1.1), (.45, .7), (.62, 1.1), (.78, .7), (1, .6)],
              masses=[(-.2, .66, .85, .13, .08), (-.45, .37, .5, .08, .10)], bare=[(1, .54, 1.)], stem=[(.53, 0, 4)]),
    900: dict(dark=[(-1.15, .1, .29, .35, .08)], seed=53, step=6.2, wide=3.6, left=[(0, 1.), (.25, 1.1), (.48, .75), (.66, 1.05), (.82, .7), (1, .6)], right=[(0, 1.), (.2, .85), (.42, 1.1), (.6, .7), (.8, 1.), (1, .6)],
              masses=[(-.1, .52, .85, .18, .12)], bare=[(-1, .58, 1.)]),
    845: dict(seed=61, step=4., wide=2.2, blade=(3, 6), left=[(0, 1.), (.3, .7), (.5, 1.1), (.7, .6), (1, .6)], right=[(0, .7), (.25, 1.1), (.55, .6), (.75, 1.), (1, .5)], masses=[(-.3, .55, .8, .18, .08)], bare=[]),
    932: dict(seed=63, step=4.4, wide=2.4, blade=(3, 6), left=[(0, .6), (.4, .5), (.6, .8), (1, .5)], right=[(0, 1.2), (.3, 1.3), (.5, .8), (.7, 1.2), (1, .5)], masses=[(.3, .60, .8, .16, .10), (.2, .28, .6, .10, .10)], bare=[]),
}


def tall_one(s, r, cx, base, tall, half, **k):
    """One of the painted ones. The dice of the others fall as before, and its leader stays the one it always had."""
    top = base - tall; spruce(Nothing(), r, cx, base, tall, half, **k)
    s.floor = top + 9; spruce(s, np.random.default_rng(cx), cx, base, tall, half, tier=tall / 15., **k); s.floor = base + 3; painted(s, cx, base, tall, half, **PAINTED[cx]); s.floor = None
    box = np.s_[max(0, int(top)):int(top) + 16, max(0, int(cx) - 9):int(cx) + 10]; dark_ = s.m[box] == NEEDLE; s.m[box][dark_] = SNOW; s.a[box][dark_] = s.b[box][dark_] = 4      # up there no needle is seen alone


def wood(s):
    r = np.random.default_rng(11)
    # deep inside: only trunks and dusk
    back = [(600, 298, 158, 27), (628, 298, 118, 23), (656, 298, 86, 20), (678, 299, 98, 21), (702, 298, 146, 28), (748, 300, 186, 32), (764, 300, 146, 26), (792, 300, 210, 34),
            (838, 302, 222, 35), (862, 302, 184, 30), (886, 303, 232, 36), (914, 303, 198, 32), (942, 304, 236, 36), (962, 304, 206, 32), (552, 299, 112, 19), (530, 298, 84, 16), (497, 299, 82, 15), (484, 298, 60, 12)]
    for cx, base, tall, half in back: spruce(s, r, cx, base, tall, half, snow=.30, night=.6)
    # the last row stands in the mist: one pale tone, a few lighter boughs
    sel = np.zeros((H, W), bool); sel[40:305, 452:] = True; sel &= (s.m == NEEDLE) | (s.m == WOOD) | (s.m == SNOW); sel[:, :452] = False
    yy = np.mgrid[0:H, 0:W][0]; tone = np.where(s.m == SNOW, 4.2, 6.3) - np.clip((yy - 214) / 84., 0, 1) ** 1.4 * 3.4
    s.a[sel] = np.round(tone[sel]).astype(np.int16); s.b[sel] = np.round(tone[sel]).astype(np.int16); s.m[sel] = HAZE
    mid = [(510, 298, 122, 19, .42, .3), (562, 297, 96, 16, .8, .2), (604, 297, 158, 27, .5, .5), (584, 297, 226, 34, .46, .45), (626, 296, 112, 21, .7, .3),
           (716, 300, 132, 25, .9, .15), (738, 299, 206, 36, .40, .6), (812, 303, 232, 32, .36, .7), (776, 303, 258, 45, .46, .5), (868, 306, 246, 40, .40, .7), (848, 306, 120, 21, .8, .3), (922, 308, 262, 44, .44, .6), (950, 309, 150, 24, .8, .4)]
    for k, (cx, base, tall, half, snow, night) in enumerate(mid):
        heavy = (0, .22, -.30, .34, -.22, .12)[k % 6]
        if cx in PAINTED: tall_one(s, r, cx, base, tall, half, snow=max(snow, .7), heavy=heavy); continue
        if cx not in PLACED: spruce(s, r, cx, base, tall, half, snow=snow, night=night, heavy=heavy); continue
        stand(s, r, cx, base, tall, half, snow=max(snow, .7), night=0., heavy=heavy)
    front = [(541, 300, 172, 24, 1.0), (470, 306, 118, 22, 1.15), (816, 322, 158, 26, 1.1), (900, 326, 118, 24, 1.2)]
    for cx, base, tall, half, snow in front[2:]: spruce(Nothing(), r, cx, base, tall, half, snow=snow)
    return [(cx, base, half) for cx, base, tall, half in back] + [(c[0], c[1], c[3]) for c in mid + front]


# The small ones between them, each drawn by hand and used where it stands: # stem and dark, + needles, O o - snow from light to shade.
PAIR = """
......#..........
......#..........
.....o#..........
.....+#o.........
....oO#+.........
....oo#o.....#...
...++-#oo....#...
....oO#++...o#...
...oOo#o....+#o..
..ooo-#oo..oO#+..
..++--#-o+.oo#o..
....oO#o+.++-#oo.
..oOOo#oo..oO#++.
.ooooo#ooooOo#o..
.+---o#--+ooo#oo.
..++oO#oOo+--#--+
..oOOo#ooooOo#o..
.oooo-#-ooooo#oo.
.+---+#++---+#-++
......#......#..."""
SLIM = """
.....#...
....#....
....#o...
...+#....
...o#+...
....#o...
..oO#....
..+o#+...
....#oo..
...+#++..
.oOo#....
.+oo#+...
...+#oOo.
..o.#+oo.
.oOO#..+.
+oooo#oo.
.++o##ooo
..+-#+--.
.oOOo#.++
ooooo#oO.
+---o##oo
.++-##--+
...o#oo..
..ooo#oo.
.+---#--+
.....#..."""
BLOWN = """
............+#.
..........+##o.
.........+#oo..
........+#oOoo.
........#oOOoo+
.......##ooo++.
.......#+oOo...
......+#oOOOoo.
......#ooOOOooo
......#+-ooo++.
.....o##+++....
.....o#oOOo....
....+o#oOOOOoo.
.....+#ooOOOOoo
......#--ooo+++
.....o##+-+....
....oO#oOOo....
...ooo#oOOOOo..
....++#-ooOOooo
......#+--oo++.
......#..++....
......#........"""
HOODED = """
..#......
...#.....
...##....
...+#o...
....##o..
....oO#..
...oOo#+.
..oOoo#o.
.oOOooooo
.oooooo-o"""


def sapling(s, art, x, y, flip=False):
    """Sets one of them down, its foot at (x, y)."""
    rows = [l[::-1] if flip else l for l in art.strip("\n").split("\n")]; foot = len(rows) - 1; stem = rows[-1].find('#') if '#' in rows[-1] else len(rows[0]) // 2
    s.sway = lambda yy: max(0, min(5, round(5 * (y - yy) / 24.))); own = (x * 5) % 16
    for j, row in enumerate(rows):
        s.beat = (own + j // 3) % 16
        for i, c in enumerate(row):
            if c == '.': continue
            if c == '#' and j % 5 > 1 and '.' not in row[max(0, i - 1):i + 2]: c = '-'      # snow lies across the stem too
            q, mat, rel = {'#': (3., NEEDLE, .15), '+': (4.6, NEEDLE, .2), 'O': (9.4, SNOW, .8), 'o': (7.4, SNOW, .6), '-': (5.4, SNOW, .3)}[c]; d = i - stem; s.arm = min(5, abs(d)); turn = .7 * (d > 0) - .7 * (d < 0) if mat == SNOW else 0
            s.put(x + d, y - foot + j, q - turn, q + turn, mat, rel)
    s.sway = None; s.arm = s.beat = 0


def drift(s, tops, deep, melt):
    """One long body of snow. `tops` is its outline over the bank, `melt` the stretch where it has no lower edge and simply becomes the ground."""
    xs, hs = [p[0] for p in tops], [p[1] for p in tops]; base_ = under(s, range(xs[0], xs[-1] + 1), lambda X: float(at(BANK_TOP, X)) + 8, 9); r = np.random.default_rng(xs[0]); lump = wobble(r, 200, 6) - .5
    for x in range(xs[0], xs[-1] + 1):
        i = max(0, min(len(xs) - 2, sum(p <= x for p in xs) - 1)); f = (x - xs[i]) / (xs[i + 1] - xs[i]); g = f * f * (3 - 2 * f); high = hs[i] + (hs[i + 1] - hs[i]) * g
        lean = (hs[i + 1] - hs[i]) / (xs[i + 1] - xs[i]) * 6 * f * (1 - f); bank = float(at(BANK_TOP, x)) + 7; top = bank - high - lump[(x - xs[0]) % 200] * .8; soft = melt[0] <= x <= melt[1]; low = bank + min(1.6, high * .3) - 1.4 * max(0., min(1., (x - melt[0]) / 5., (melt[1] - x) / 5.)) + 2.4
        for y in range(int(round(top)), int(round(low)) + 1):
            v = (y - top) / max(2., deep + 1.); q = 11.4 if y == int(round(top)) and high > 2 else 10. if v < .34 else 8.6 if v < .72 else 7.4
            if melt[0] <= x - (y - top) * 2.4 <= melt[1]: q = min(q, 9.4)
            turn = max(-1.8, min(1.8, lean * 2.4)); qa, qb = q + turn, q - turn
            k_ = min(1., max(0., (v - .42) / .5) + max(0., (2.4 - high) / 3.4))      # the foot and the thin ends take the tone of the ground: a drift with an edge all round hangs in the air
            if base_ and k_ > 0: qa, qb = qa + (base_[x - xs[0]][0] - qa) * k_, qb + (base_[x - xs[0]][1] - qb) * k_
            s.put(x, y, qa, qb, SNOW, max(.1, .9 - .7 * v))


def thicket(s):
    """Buried shrubs and saplings in groups, with quiet snow between them, so the wood does not end along a ruler."""
    mend(s)
    for x, art, flip in ((487, PAIR, False), (505, HOODED, False), (793, PAIR, True), (838, HOODED, True), (877, SLIM, True)): sapling(s, art, x, round(float(at(BANK_TOP, x))) + 4, flip)
    # what they stand in: long drifts of uneven height that run into each other and end in the ground (across, height over the bank)
    drift(s, ((475, -1), (482, 3), (489, 6.4), (495, 5.6), (499, 3.2), (506, 4.4), (513, 2.4), (522, 3.2), (529, 1), (536, -1)), 5, (510, 536))
    drift(s, ((540, -1), (546, 1.6), (553, 5.4), (560, 6.6), (567, 5), (574, 2.6), (581, 3.4), (587, 3), (594, .6), (601, -1)), 4, (570, 601))
    drift(s, ((722, -1), (730, 1.2), (739, 2.8), (747, 6), (755, 4.6), (761, 1.6), (766, 2.6), (775, 1), (784, 4), (793, 7.4), (801, 5), (812, -1)), 5, (752, 780))
    drift(s, ((826, -1), (833, 4), (839, 6), (846, 2.4), (858, 1.2), (868, 4.4), (877, 6.6), (885, 3), (896, -1)), 5, (844, 864))
    drift(s, ((908, -1), (918, 2.4), (927, 5.8), (938, 6.6), (946, 3.4), (959, 1)), 5, (908, 922))


def young(s):
    """Those that have already grown out of the snow: one the wind has shaped, and two that are nearly trees."""
    r = np.random.default_rng(23); sapling(s, BLOWN, 436, 306)
    for cx, base, tall, half in ((845, 330, 44, 11), (932, 336, 52, 13)): tall_one(s, r, cx, base, tall, half, snow=1.5)
    mend(s)


# ───────────────────────── snow on the ground
def ground(s, trees):
    x = np.arange(W); top, low = at(BANK_TOP, x), at(BANK_LOW, x)
    low = low + 1.3 * np.sin(x * .031) + .5 * np.sin(x * .11 + 1) - 5.2 * np.exp(-((x - 664) / 13.) ** 2)
    top = top + .8 * np.sin(x * .05 + 2) + .5 * np.sin(x * .17)
    yy, xx = np.mgrid[0:H, 0:W]
    mask = (yy >= np.round(top)) & (yy <= np.round(low)) & (xx >= 326)
    Y, X = yy[mask].astype(float), xx[mask].astype(float); yh = 281.
    # Drifts, one behind the other, the way one would lay them in with a brush: a bright lip, a lit back, a blue face, and
    # between them quiet ground in two or three tones. Which side is lit depends on where the light stands.
    rnd = np.random.default_rng(31); a, b = np.zeros((H, W)), np.zeros((H, W)); hump = np.zeros((H, W)); lipmap = np.zeros((H, W))
    k_ = (yy - yh) / 50.; plain = 9.0 + 2.1 * (noise((xx - 600) / (74 * np.maximum(k_, .3)), 3.1 * np.log(np.maximum(yy - yh, 1)), 3) - .5) * 1.6; a[mask] = plain[mask]; b[mask] = plain[mask]
    y = 299.
    while y < 341:
        k = (y - yh) / 50.; x = 330 + rnd.uniform(0, 70 * k)
        while x < W:
            wide = rnd.uniform(46, 130) * k; high = rnd.uniform(2.6, 5.6) * k; bend = rnd.uniform(-.055, .055); wob = wobble(rnd, int(wide) + 3, max(4., 13 * k)); peak = rnd.uniform(.3, .62)
            for i in range(int(wide) + 1):
                u = i / wide; X = int(x + i); 
                if not 0 <= X < W: continue
                swell = math.sin(math.pi * min(1, u / (2 * peak)) if u < peak else math.pi * (.5 + .5 * (u - peak) / (1 - peak))) ** 1.25; lip = y + bend * (i - wide / 2) - high * swell * (.8 + .4 * wob[i]); rise = (1 if u < peak else -1) * (1 - swell)
                face = 1 + high * 1.25 * swell
                for Y_ in range(int(round(lip)), int(round(lip + face)) + 1):
                    if not (0 <= Y_ < H and mask[Y_, X]): continue
                    v = (Y_ - lip) / max(1., face); q = (12.2 if Y_ == int(round(lip)) else 10.9 - 4.4 * v) if swell > .22 else 9.6; q = q * min(1., .55 + swell) + 9. * (1 - min(1., .55 + swell))
                    a[Y_, X] = q + 1.9 * rise; b[Y_, X] = q - 1.9 * rise; hump[Y_, X] = 1 - v; lipmap[Y_, X] = Y_ == int(round(lip))
                for Y_ in range(int(round(lip + face)) + 1, int(round(lip + face + 2.2 * k * swell)) + 1):          # its shadow, one tone, then nothing
                    if 0 <= Y_ < H and mask[Y_, X]: a[Y_, X] = 7.2 - .8 * rise; b[Y_, X] = 7.2 + .8 * rise; hump[Y_, X] = 0
            x += wide * rnd.uniform(.75, 1.55)
        y += rnd.uniform(3.4, 6.4) * k
    # moonlight throws the trees across the snow, to whichever side it does not come from
    dusk = np.zeros((H, W)); sa, sb = np.zeros((H, W)), np.zeros((H, W))
    for cx, base, half in trees:
        dusk = np.maximum(dusk, np.exp(-(((xx - cx) / (half * 1.05)) ** 2 + ((yy - base) / (2.2 + half * .16)) ** 2)))
        for arr, d in ((sa, 1), (sb, -1)):
            along = (xx - cx) * d; reach = half * 3.6
            across = (yy - base - along * .13) / (1.2 + half * .10 * (1 - np.clip(along / reach, 0, 1)) + .4)
            arr[:] = np.maximum(arr, np.clip(1.15 - np.abs(across), 0, 1) * ((along > 0) & (along < reach)) * (1 - .35 * np.clip(along / reach, 0, 1)))
    cab = np.exp(-np.clip(np.hypot(np.maximum(0, np.abs(xx - 666) - 58) / 10., np.maximum(0, np.abs(yy - 294) - 3) / 3.2), 0, 9) ** 2)
    for q, sh in ((a, sa), (b, sb)): q -= 3.6 * dusk + 3.0 * np.clip(sh, 0, 1) + 2.2 * cab
    # tones lie apart on purpose: flat shapes, no gradients
    out = []
    for q in (a, b):
        q = np.clip(np.round(q), 2, 14).astype(int)
        out.append(settle(q, mask, (3, 5), 2))
    crest = np.zeros((H, W)); g = gaussian_filter(np.random.default_rng(6).random((H, W)), (.5, 2.4)); g = (g - g[mask].mean()) / g[mask].std()
    crest[mask] = even(hump[mask] * 1.6 + lipmap[mask] * 1.3 + g[mask] * .45)
    s.a[mask], s.b[mask], s.m[mask], s.r[mask], s.w[mask], s.t[mask] = out[0][mask], out[1][mask], SNOW, crest[mask], 0, 0
    # the lip above the ice: a bright rim, a blue face, then nothing
    r = np.random.default_rng(8); lump = wobble(r, W, 7); lump2 = wobble(r, W, 2.6)
    for i in range(327, W):
        y0 = int(round(low[i])); near = .1 + 1.9 * max(0, min(1, (y0 - 317) / 26)); n = int(round(near * (.9 + 1.5 * lump[i] + .5 * lump2[i])))
        for j in range(-1, n + 1):
            v = (j + 1) / (n + 1); t = 12.6 - 6.2 * v
            s.put(i, y0 + j, t + (lump[i] - .5) * 2, t - (lump[i] - .5) * 2, SNOW, .8 - .5 * v)
    return mask


def under(s, xs, y, deep=8):
    """The tone of the ground beneath, smoothed along the way: read cell by cell it would hang in stripes. None where there is hardly any."""
    got = []
    for X in xs:
        q = next((q for q in range(max(0, int(y(X))), min(H, int(y(X)) + deep)) if s.at(X, q) == SNOW), None) if 0 <= X < W else None; got.append(None if q is None else (min(8.4, float(s.a[q, X])), min(8.4, float(s.b[q, X]))))      # never the bright lip of another drift
    if sum(g is not None for g in got) < len(got) * .6: return None
    full = [g or next((got[j] for d in range(1, len(got)) for j in (i - d, i + d) if 0 <= j < len(got) and got[j]), None) for i, g in enumerate(got)]
    return [tuple(float(np.median([full[j][c] for j in range(max(0, i - 7), min(len(full), i + 8))])) for c in (0, 1)) for i in range(len(full))]


def mound(s, x, y, rx, ry, tone=11., seed=1, foot=True):
    """A heap of snow: a long back to the wind, a shorter face in the lee. It starts from nothing on both sides and its foot takes the tone
    of the ground it lies on, or it would float there like a cloud."""
    r = np.random.default_rng(seed); n = int(rx) * 2 + 1; edge = wobble(r, n, max(2.5, rx * .5)); base_ = under(s, [int(math.floor(x + i - int(rx) + .5)) for i in range(n)], lambda X: int(round(y)) + 1) if foot else None
    for i in range(n):
        d = i - int(rx); e = d / (rx + .5); u_ = (e + .22) / (.78 if e < -.22 else 1.22); dome = math.cos(min(1., abs(u_)) * math.pi / 2) ** (.95 if e > -.22 else .75); top = y - ry * dome * (.97 + .34 * (edge[i] - .5) * dome)
        if ry * dome < .45: continue
        for yy in range(int(round(top)), int(round(y + (ry * .10 + .5) * dome)) + 1):
            v = max(0., min(1.2, (yy - top) / max(1., y - top + 1)))
            lit = tone + 2.4 * (1 - v) ** 2 - 3.6 * v ** 1.4; qa, qb = lit - e * 3.4 * (.4 + .6 * v), lit + e * 3.4 * (.4 + .6 * v); X_, k_ = int(math.floor(x + d + .5)), min(1., max(0., (v - .38) / .5) + max(0., .30 - dome) * 1.6)
            if base_ and k_ > 0: qa, qb = qa + (base_[i][0] - qa) * k_, qb + (base_[i][1] - qb) * k_
            s.put(X_, yy, qa, qb, SNOW, max(.05, .98 - v * .7 - .1 * edge[i]))


# ───────────────────────── the jetty, in proper perspective
VX, VY = 754., 299.                                            # where its boards run together
FL, FC, FE = 500., 520., 1.                                    # focal length, middle of the picture, eye above the boards
D = (.424, .906); P = (.906, -.424)
O3 = (-7.2 / 2.5, 11.26 / 2.5)                                 # a point on the near edge


def deck(t, across, up=0.):
    X = O3[0] + D[0] * t - P[0] * across; Z = O3[1] + D[1] * t - P[1] * across
    return FC + FL * X / Z, VY + FL * (FE - up) / Z, FL / Z    # x, y and how many cells one unit is there


WIDE = 1.42


def collar(s, axis, foot, w_, z, seed):
    """Where a post stands in the ice: a narrow uneven ring of ice frozen to it, a small drift to windward, thinning out in its lee."""
    r = np.random.default_rng(seed); c = axis(foot); ring = max(1., z * .020 * 1.3); lft = z * .15 * 1.4 * r.uniform(.8, 1.25); rgt = z * .045 * r.uniform(.7, 1.3); n = int(w_ + lft + rgt) + 6; edge, low_ = wobble(r, n + 1, 2.7), wobble(r, n + 1, 3.6)
    for k in range(n):
        X = int(round(c - w_ / 2 - lft - 2)) + k; d = X + .5 - c; e = d / (w_ / 2); front = w_ * .11 * math.sqrt(max(0., 1 - e * e)) if abs(e) < 1 else 0.
        if abs(e) < 1:                                         # the ring, seen from a little above: it runs round the front of the trunk
            t = foot + front + .5 - (edge[k] > .55) - (edge[k] > .86) * (z > 45); l = foot + front + ring * (.55 + .8 * low_[k])
            for y in range(int(round(t)), int(round(max(t, l))) + 1): q = 11.4 - 1.5 * (y - t) - 1.3 * (e > .35); s.put(X, y, q, q - .7 + e, SNOW, .6)
            if e < -.45: up = z * .030 * 1.4 * (-e - .3); [s.put(X, y, 12.2, 11.2, SNOW, .8) for y in range(int(round(foot - up)), int(round(t)) + 1)]
        else:
            u = max(0., 1 - (abs(d) - w_ / 2) / (lft if d < 0 else rgt)); h_ = (z * .060 * 1.4 if d < 0 else z * .018) * u ** 1.3
            if u <= .04: continue
            t, l = int(round(foot + .3 - h_ * (.7 + .6 * edge[k]))), int(round(foot + ring * .7 * u ** .5 + (low_[k] > .6)))
            for y in range(t, max(t, l) + 1): v = (y - t) / max(1, l - t); q = (12.4 if d < 0 else 9.6) - 2.4 * v - 1.2 * (1 - u); s.put(X, y, q, q - .6, SNOW, .7 - .4 * v)


def bared(feet):
    """The wind that heaps snow before a post sweeps the ice behind it clean. The drift before it runs out in a point, the next one begins in one."""
    m = np.zeros((H, W), bool)
    for axis, foot, w_, z, seed in feet:
        r = np.random.default_rng(seed + 1); up = int(z * .10); n = int(z * .42); e0, e1 = wobble(r, n + up + 1, 1.8), wobble(r, n + up + 1, 1.8); tip = z * r.uniform(.03, .07); c = axis(foot)
        for j in range(-up, n):
            y = int(round(foot)) + j; l = c if j < 0 else c - w_ * .5 - (1.8 + 4.4 * e0[j + up]) * max(0, j - 1); k = c + w_ * 1.1 + z * .10 + abs(j - tip) * (2.6 + 4.2 * e1[j + up]) * min(1.2, (z / 63.) ** 2)
            if 0 <= y < H: m[y, max(0, int(l)):max(0, int(k))] = True
    return m


def standing(s, water, feet):
    """The posts in the black ice: plumb below their ring, darker and shorter than themselves, a cell out of true from plate to plate."""
    for axis, foot, w_, z, seed in feet:
        r = np.random.default_rng(seed + 2); n = int(z * .34 * r.uniform(.9, 1.1)); cuts = sorted(r.choice(np.arange(max(2, n // 5), max(4, n - 2)), 2, replace=False)); jog = [0, int(r.choice((-1, 1))), 0]; ends = wobble(r, 40, 2.)
        for j in range(n):
            y = int(round(foot)) + 1 + j; plate = sum(j >= k for k in cuts); half = w_ / 2 * (1 - .10 * j / n); c = 2 * axis(foot) - axis(foot) + (axis(foot - j) - axis(foot)) + jog[plate]
            a_, b_ = int(round(c - half)), int(round(c + half))
            for X in range(a_, b_):
                if not (0 <= y < H and 0 <= X < W and water[y, X]) or j > n * (.72 + .28 * ends[(X - a_) % 40]): continue
                lit = X - a_ == (1 if w_ > 6 else 0); s.b[y, X] = 1; s.a[y, X] = 0 if j in cuts and X - a_ > w_ * .5 else 3 if lit and j < n * .8 else 1
        c = axis(foot)
        for d, l_, k in ((1, .55, 0), (-1, .42, 1)) if z > 45 else ((1, .5, 0),):
            x0 = c + d * w_ * .55; crack(s, water, ((x0, foot + 1), (x0 + d * z * l_ * .4, foot + z * (.035 + .02 * k)), (x0 + d * z * l_ * .7, foot + z * (.028 + .05 * k)), (x0 + d * z * l_, foot + z * (.075 + .04 * k))), seed + 3 + k, 6)


def jetty(s):
    r = np.random.default_rng(31); layer = np.zeros((H, W), bool)
    def put(x, y, *a, **k):
        s.put(x, y, *a, **k); xi, yi = int(math.floor(x + .5)), int(math.floor(y + .5))
        if 0 <= xi < W and 0 <= yi < H: layer[yi, xi] = True
    # outline on the raster: far edge and near edge of the boards per column
    ts = np.linspace(-2.6, 13.2, 6000)
    near = np.array([deck(t, 0) for t in ts]); farr = np.array([deck(t, WIDE) for t in ts])
    xs = np.arange(0, 616); yn = np.interp(xs, near[:, 0], near[:, 1]); yf = np.interp(xs, farr[:, 0], farr[:, 1]); size = np.interp(xs, near[:, 0], near[:, 2])
    tn = np.interp(xs, near[:, 0], ts)
    heap, heap2 = wobble(r, 616, 19), wobble(r, 616, 5); top_l, top_n = {}, {}
    long_ = wobble(np.random.default_rng(77), 616, 23)      # one heavy lip in long runs
    gb = np.random.default_rng(58); bd = [-2.7]
    while bd[-1] < 13.4: bd.append(bd[-1] + gb.uniform(.15, .33))
    board = [(gb.uniform(-1.2, 1.7) * (1 if gb.random() < .8 else 1.6), gb.uniform(-.9, .9), int(gb.choice((0, 1, 1, 2, 4))), gb.random() < .25) for _ in bd]; bd = np.array(bd); grow = np.abs(1 / np.maximum(1e-3, np.gradient(tn))); beam = wobble(gb, 616, 9)
    for x in xs:
        z = size[x]; snow = z * .085 * (.55 + .9 * heap[x]); over = z * .044 * (.10 + 1.25 * round(long_[x] * 4) / 4)
        y0 = yf[x] - snow * .8 + math.sin(x * .09) * .4; y1 = yn[x] - snow * .35; top_l[x], top_n[x] = y0, y1
        face = z * .205; k_ = int(np.searchsorted(bd, tn[x])); ext, tb, hb, rot = board[k_ % len(board)]; gap_ = min(abs(tn[x] - bd[max(0, k_ - 1)]), abs(tn[x] - bd[min(len(bd) - 1, k_)])) * grow[x] < .62
        # the ends of the boards, none sawn to the same length; under them, set back, the beam they rest on
        thick_ = face * .50 + ext * z / 46.
        for y in range(int(round(y1)), int(round(yn[x] + face * (.96 + .05 * beam[x]))) + 1):
            d = y - yn[x]
            if x > 603: break
            if d < thick_: t = .5 if gap_ else 5.4 + tb - 2.4 * max(0, d / thick_) - (rot and d > thick_ * .5) * 1.4 + ((x * 7 + y * 3) % 17 == 0) * 1.2; h_ = 0 if gap_ else hb
            else: t = .4 if d < thick_ + max(1, face * .10) else 2.3 - .9 * (beam[x] < .3) + .8 * (y == int(yn[x] + face * .74)); h_ = 0
            s.hue = h_; put(x, y, t - .3, t + .4, WOOD, .35 + .3 * (d < thick_ * .5) - .3 * gap_); s.hue = 0
        # snow along the near edge: bright shoulder, then blue where it hangs over
        lip = z * .040 + 1
        for y in range(int(round(y1)), int(round(y1 + lip + over)) + 1):
            v = (y - y1) / max(1, lip + over); put(x, y, 11.6 - 5.6 * v, 11.2 - 5.4 * v, SNOW, .85 - .6 * v)
    # icicles under the boards, a few and in company
    for x, n in ((96, 5), (99, 9), (101, 4), (187, 4), (190, 7), (266, 2), (268, 6), (334, 3), (335, 3), (423, 4), (489, 3), (545, 2)):
        long_ = int(n * size[x] / 95) + 1; y = int(round(yn[x]))
        while y < H - 1 and s.at(x, y) == SNOW: y += 1                                      # they hang from the snow that leans over the edge, not from the air
        for k in range(long_): put(x, y + k, 11 - 5. * k / max(1, long_), 10 - 5. * k / max(1, long_), SNOW, .8)
    # snow on top, in the perspective of the boards
    yy, xx = np.mgrid[0:H, 0:616]; tl = np.array([top_l[x] for x in xs]); tn_ = np.array([top_n[x] for x in xs])
    m = (yy >= np.round(tl)) & (yy <= np.round(tn_)); Y, X = yy[m].astype(float), xx[m].astype(float)
    Z = FL * FE / np.maximum(2, Y - VY); X3 = (X - FC) * Z / FL - O3[0]; Z3 = Z - O3[1]
    along = X3 * D[0] + Z3 * D[1]; acr = -(X3 * P[0] + Z3 * P[1]) / WIDE; e = .10
    def hg(da, dc):
        u, v = along + da, acr + dc
        n = .55 * noise(u * 2.3, v * 3.1, 41) + .30 * noise(u * 5.1 + 3, v * 6.7, 42) + .13 * noise(u * 11, v * 13, 43)
        walk = np.exp(-((v - .47 - .07 * np.sin(u * 1.1)) / .155) ** 2)                      # trodden in the middle
        return n * .8 - .42 * walk - .5 * np.exp(-((v + .02) / .07) ** 2) * .4
    h, du, dv = hg(0, 0), hg(e, 0) - hg(-e, 0), hg(0, e) - hg(0, -e)
    a = 10.6 + du * 7 - dv * 5.0 + (h - .35) * 2.6; b = 10.4 - du * 7 + dv * 3.4 + (h - .35) * 2.6
    full = np.zeros((H, 616), bool); full |= m
    qa, qb, rel = np.zeros((H, 616)), np.zeros((H, 616)), np.zeros((H, 616)); qa[m], qb[m], rel[m] = a, b, even((h * 3 + np.abs(du) * 3 - dv * 2) + np.random.default_rng(2).random(len(h)) * .5)
    qa = settle(np.clip(np.round(gaussian_filter(np.where(m, qa, 10), .55)), 4, 14).astype(int), m, (3, 5), 2); qb = settle(np.clip(np.round(gaussian_filter(np.where(m, qb, 10), .55)), 4, 14).astype(int), m, (3, 5), 2)
    ys_, xs_ = np.nonzero(m); s.a[ys_, xs_] = qa[m]; s.b[ys_, xs_] = qb[m]; s.m[ys_, xs_] = SNOW; s.r[ys_, xs_] = rel[m]; s.w[ys_, xs_] = 0; s.t[ys_, xs_] = 0; layer[ys_, xs_] = True
    # the far rim, one bright line with gaps
    for x in xs:
        if heap2[x] > .25: put(x, top_l[x], 13 - 2 * (heap[x] < .4), 13 - 2 * (heap[x] < .4), SNOW, .9)

    posts, ties, s.feet = [], [], []
    def post(t, across, tall=.40, wide=.118):
        """One spruce trunk, driven in by hand: it leans, it bends, its head was cut askew, bark is left on one side. A near one runs
        down outside the ends of the boards and stands in the ice; a far one goes down behind the snow of the far rim."""
        x, y, z = deck(t, across); g = np.random.default_rng(int(1000 + t * 100 + (across > 0) * 7)); w_ = max(2, round(z * wide * g.uniform(.92, 1.16))); hgt = z * tall * g.uniform(.90, 1.14); far_ = across > 0
        foot = y - 1 if far_ else y + z * (.262 if t > 0 else .19); lean = g.uniform(-.075, .075); bow = g.uniform(-1, 1) * w_ * .16; cut = g.uniform(-.55, .55); head = y - hgt; span = max(1., foot - head)
        rows = int(span if far_ else hgt + z * .27) + 14; bark, dry, nick = wobble(g, rows, max(3., z * .10)), wobble(g, rows, 2.6), wobble(g, rows, max(2., z * .05)); knot = head + span * g.uniform(.24, .46); crack0, crack1, cs = g.uniform(.02, .2), g.uniform(.45, .8), g.uniform(-.25, .25)
        side_ = 1 if g.random() < .5 else -1; axis = lambda yy: x + lean * (y - yy) + bow * math.sin(math.pi * min(1, max(0, (yy - head) / span)))
        h = np.random.default_rng(int(5000 + t * 100)); jj, ii = np.mgrid[0:rows, 0:40]; scale = noise(ii * .83 + t * 7, jj / max(2.5, z * .075) + ii * .37, int(60 + t * 10)); rime = wobble(h, rows, max(2.5, z * .07)); tide = wobble(h, 40, 2.2)
        beam_ = y + z * .205; wet = foot - max(2., z * .055); old_ = foot - max(1.5, z * .085)                     # lower edge of the beam; how far the water reached lately, and before that
        if not far_:                                                     # the snow of the deck leans against it from behind: a cushion to windward, a blue hollow in its lee
            c = axis(y); k = max(2, int(z * .13)); lump = wobble(h, 80, 4.)
            for i in range(-int(w_ / 2) - k, 1):
                X_ = int(round(c)) + i; u = max(0., 1 - max(0., -i - w_ / 2) / (k + .5)); t_ = int(round(y + .2 * -i - z * .020 - z * .045 * u ** 1.6 * (.6 + .6 * lump[i]))); l_ = int(round(y + .2 * -i - z * .012))
                for yy in range(t_, l_ + 1): q = 11.8 - (yy - t_ > 1) * 1.; s.put(X_, yy, q, q - .6, SNOW, .6)
            for j in range(max(1, round(z * .034))):
                for i in range(int(z * .11 * (.7 + .6 * lump[j * 5 + 1])) - j): X_ = int(round(c + w_ / 2 - 1)) + i; s.put(X_, y - z * .035 - .2 * i + j, 8. + (i > z * .06), 8. + (i > z * .06), SNOW, .3)
        for yy in range(int(math.floor(head - w_ * .3)), int(round(foot)) + 3):
            u = (yy - head) / span; n = int(max(0, min(rows - 1, yy - math.floor(head) + 6))); bulge = .9 * math.exp(-((yy - knot) / 1.6) ** 2) * (w_ > 4); wide_ = w_ * (.86 + .16 * max(0, u)) + bulge + (nick[n] - .5) * .9 * (w_ > 4); c = axis(yy)
            a_, b_ = int(round(c - wide_ / 2)), int(round(c + wide_ / 2)); under_ = 0. if far_ or yy < y + z * .03 else .3 if yy < beam_ else .7
            for X_ in range(a_, max(b_, a_ + 2)):
                e_ = (X_ + .5 - c) / (wide_ / 2); i = X_ - a_
                if yy < head + cut * e_ * w_ * .30: continue
                if far_ and yy > top_l.get(X_, y) - .5: continue          # behind the rim
                if yy > foot + w_ * .11 * math.sqrt(max(0., 1 - e_ * e_)): continue      # a round thing ends round
                peel = e_ * side_ > .30 - .9 * (bark[n] - .5) and w_ > 3; sc = scale[n, i % 40]; q = 5.6 - .8 * peel + (1.0 * (sc > .64) - 1.3 * (sc < .30)) * (w_ > 3) * (.5 if peel else 1.) - under_
                line = w_ > 4 and crack0 < u < crack1 and abs((X_ + .5 - c) - (cs * w_ + .9 * math.sin(yy * .33) + .5 * math.sin(yy * .9))) < .55
                eye = w_ > 5 and abs(yy - knot) < 1.3 and abs(X_ + .5 - c + side_ * w_ * .12) < 1.4
                if line: q = 1.8
                if eye: q = 1.6 if abs(yy - knot) < .6 and abs(X_ + .5 - c + side_ * w_ * .12) < .8 else 6.6
                edge_ = i == (1 if w_ > 6 else 0); last = X_ == b_ - 1
                if not far_ and yy >= wet + (tide[(i + 20) % 40] - .5) * z * .05: q -= .8                      # still wet
                s.hue = 1 if not peel else 0 if bark[n] > .4 else 4; put(X_, yy, q - e_ * 2.0 + (1.5 + .9 * (under_ > 0)) * edge_ - .8 * last, q + e_ * 2.0 + .6 * edge_ + .6 * last, WOOD, .55 - .3 * abs(e_)); s.hue = 0
                if not far_ and w_ > 5 and e_ < .45 and 0 <= yy - (old_ + w_ * .19 * math.sqrt(max(0., 1 - e_ * e_)) - .5) < 1 + (e_ < -.35) * (z > 45): q = 7.6 - 1.4 * (e_ > -.3) - 1.4 * (e_ > .1); put(X_, yy, q, q - .8 + e_, SNOW, .5)      # a thin sleeve of ice, left behind when the water sank
            if (yy < y - 1 if far_ else yy < wet) and w_ > 3 and not (far_ and yy > top_l.get(a_, y) - .5):                                    # driven snow, on the weather side, in patches
                for i in range(int(max(0, (rime[n] - .48 + .12 * (yy < y))) * w_ * .75 + .3)): put(a_ + i, yy, 9.8 - i * .9 - under_, 8.4 - i * .9 - under_, SNOW, .6)
        if far_: ties.append((int(round(axis(head + z * .035 + 2))), int(round(head + z * .035 + 2)), int(round(y))))
        if far_:                                                   # the cable runs along the far side, out of everybody's way, and goes twice round each post
            for k, yy in enumerate((int(head + z * .035) + 1, int(head + z * .035) + 3)):
                c = axis(yy)
                for X_ in range(int(round(c - w_ / 2)), int(round(c + w_ / 2)) + 1): put(X_, yy + ((X_ - int(c)) > w_ * .2), 7. if (X_ + k) % 3 == 0 else 3., 7. if (X_ + k) % 3 == 0 else 3., WOOD, .6); put(X_, yy + 1 + ((X_ - int(c)) > w_ * .2), 1.2, 1.2, WOOD, .1)
        # the cap: a heap with its own crest, sagging to one side
        cap = max(2, z * .075 * g.uniform(.75, 1.35)); cx = axis(head); n = w_ + 3 + (z > 60); crown_, rough = g.uniform(-.35, .35), wobble(g, n + 1, 2.6); droop = g.uniform(-.35, .35) * w_ * .34
        for i in range(n):
            e_ = (i + .5) / n * 2 - 1; dome = max(0, 1 - abs((e_ - crown_) / (1 + abs(crown_))) ** 2.1) ** .55; y0 = head - cap * dome * (.78 + .34 * rough[i]); y1_ = head + .8 + max(0, e_ * droop) + cut * e_ * w_ * .22 + (rough[i] > .7) * (z > 50); X_ = int(round(cx - n / 2)) + i
            for yy in range(int(round(y0)), int(round(y1_)) + 1): v = (yy - y0) / max(1, y1_ - y0 + .6); d_ = e_ - crown_ * .8; put(X_, yy, 13.4 - 5.2 * v - d_ * 2.6, 13.4 - 5.2 * v + d_ * 2.6, SNOW, .95 - .5 * v)
        lid = [(int(round(cx - n / 2)) + i, int(round(head - cap * max(0, 1 - abs(((i + .5) / n * 2 - 1 - crown_) / (1 + abs(crown_))) ** 2.1) ** .55 * (.78 + .34 * rough[i])))) for i in range(int(n))]; s.tops.append([int(lid[0][0]), [int(y_) for _, y_ in lid], int(np.clip(round(z * .06) + 1, 1, 6))])      # where more snow can lie
        posts.append((int(round(axis(head))), int(round(head - cap)), w_, int(round(y))))
        if far_:                                                         # the snow of the rim lies up against it, higher to windward; behind the trunk it has sunk
            c = axis(y - z * .06); k = max(1, int(round(z * .045)))
            for i in range(-int(w_ / 2) - k - 1, int(w_ / 2) + k + 2):
                X_ = int(round(c)) + i; t_ = int(round(top_l.get(X_, y))); on = abs(i) <= w_ / 2; up_ = int(round(z * .022 * max(0., 1 - abs(i + w_ * .35) / (w_ * .5 + k))))
                for yy in range(t_ - up_, t_ + 1): q = 12.4 - (yy - t_ + up_) * 1.1; s.put(X_, yy, q, q - .8, SNOW, .8)
                if 0 < i < w_ / 2 + k: s.put(X_, t_ + (not on), 7.2, 7.2, SNOW, .3); s.put(X_, t_ + 1 + (not on), 8.4, 8.4, SNOW, .4)
        elif t > 0: s.feet.append((axis, foot, w_ * 1.02, z, int(t * 100) + 300)); collar(s, *s.feet[-1])      # the last one stands on the bank, landing() lays the snow there
    for t in (11.2, 7.75, 4.55, 1.75, -.55): post(t, WIDE * .99, .36, .10)
    far_posts = list(posts); posts.clear()
    s.front = []
    for t in (12.55, 9.35, 6.45, 3.75, 1.28, -.95):
        seen_ = {}; plain = put
        def put(x, y, *a, **k): plain(x, y, *a, **k); xi, yi = int(math.floor(x + .5)), int(math.floor(y + .5)); seen_.setdefault(yi, []).append(xi)
        post(t, .0, .42); put = plain; s.front += [[yi, min(v), max(v)] for yi, v in sorted(seen_.items())]
    s.ties = ties
    return layer, posts, far_posts


# ───────────────────────── who lives here
def cabin(s, X=588, Y=226):
    """Built by hand from what the wood gave: butt and top ends laid alternately, a ridge that has settled, an eave that hangs
    a little between its posts. No two pieces are alike, and nothing here was drawn with a ruler."""
    r = np.random.default_rng(5); q_ = np.random.default_rng(1894)
    def P_(x, y, a, b=None, m=WOOD, rr=.4, w=None, h=0): s.hue = h; s.put(X + x, Y + y, a, b, m, rr, w); s.hue = 0
    lx, ly = LAMP[0] - X, LAMP[1] - Y; stand = (21, 48, 73, 101)
    warm = lambda x, y, k=1.: max(0., 7.4 * k / (1 + (math.hypot(x - lx, (y - ly) * 1.1) / 15.) ** 2) - .7)
    spill = lambda x, y: 2.6 * math.exp(-((x - 88) / 13.) ** 2 - ((y - 58) / 9.) ** 2) + 2.2 * math.exp(-((x - 41) / 9.) ** 2 - ((y - 59) / 8.) ** 2)
    def sag(x):
        for a, b in zip(stand, stand[1:]):
            if a <= x <= b: return 1.25 * math.sin(math.pi * (x - a) / (b - a))
        return .9 * min(1., (stand[0] - x) / 9.) if x < stand[0] else 0.
    eave = lambda x: round(43 - (x - 20) * .055 + sag(x) * .8)

    hem = lambda x: round(43.2 - (x - 20) * .055 + .9 * math.sin(math.pi * min(1., max(0., (x - 10) / 97.))))      # the last row of snow on the roof: one line, hanging a little

    # chimney: field stones as they came, set in lime, leaning a little since that one winter; a slab, snow, an open flue
    seeds = [(48.2 + 3.1 * i + (j % 2) * 1.3 + q_.uniform(-.7, .7), 6.6 + 2.7 * j + q_.uniform(-.6, .6), q_.uniform(3.4, 6.6), int(q_.choice((0, 1, 1, 4, 2)))) for j in range(5) for i in range(-1, 4)]
    seeds += [(48.2 + 3.1 * i + (j % 2) * 1.3, 6.6 + 2.7 * j, (4.2, 5.6, 3.6, 6.0, 4.8)[(i + j) % 5], (0, 1, 4, 1, 2)[(i * 2 + j) % 5]) for j in (5, 6) for i in range(-1, 4)]
    def shaft(y0, y1):
        for y in range(y0, y1):
            shift = round((18 - y) * .085)
            for x in range(48, 56):
                near = sorted((abs(x - a) * .82 + abs(y - b), c, h) for a, b, c, h in seeds); joint = near[1][0] - near[0][0] < .55; e = (x - 51.5) / 4; edge = x in (48, 55) and (y * 7) % 5 == 1
                if edge: continue
                v = 2.0 if joint else near[0][1]; P_(x + shift, y, v - e * 1.5, v + e * 1.5, STONE, .2 if joint else .55, None, 0 if joint else near[0][2])
    shaft(5, 20)
    for x in range(47, 59): P_(x, 5 + (x > 54), 7 - (x - 52) * .15, 7 + (x - 52) * .15, STONE, .6, None, 1)
    for x, n in ((47, 1), (48, 2), (49, 3), (50, 3), (51, 1), (54, 1), (55, 3), (56, 2), (57, 2), (58, 1)):
        for k in range(n): P_(x, 4 - k + (x > 54), 13 - (n - 1 - k) * 2 + (x < 51), 12 - (n - 1 - k) * 2 + (x > 54) * 1.5, SNOW, .85)
    P_(52, 4, 1, 1, STONE, .1, 2.2); P_(53, 4, 1, 1, STONE, .1, 1.6)

    # the long wall: six logs, each with a thick and a thin end
    thick = q_.uniform(.80, 1.26, 6); thick *= 25.2 / thick.sum(); edge_ = np.concatenate([[0], np.cumsum(thick)])
    def joint(i, x): return 41.8 + edge_[i] + (0 if i in (0, 6) else (-1) ** i * .95 * (x - 64) / 44 + .55 * math.sin(x * .052 + i * 1.9))
    logs = []
    for i in range(6):
        parts, x = [], 14.
        while x < 112: n = q_.uniform(8, 27); parts.append((x + n, q_.uniform(-.55, .55), int(q_.choice((0, 0, 1, 2, 4, 0))))); x += n
        logs.append((q_.uniform(-.5, .5), parts, wobble(q_, 100, 4.5), wobble(q_, 100, 7)))
    streak = [wobble(q_, 140, 5.5) for _ in range(80)]
    def timber(x, y, i, lo, hi, dark=0.):
        off, parts, moss, open_ = logs[i % 6]; v = (y + .5 - lo) / max(1., hi - lo); part = next(p for p in parts if x < p[0]) if x < parts[-1][0] else parts[-1]
        g = streak[y % 80][int(x) % 140]; grain = (.9 * (g > .80) - 1.0 * (g < .17)) * (.6 if 49 < x < 60 and y < 68 else 1); last = y + 1 > hi - .15
        if last:                                                                  # the joint: open, stuffed with moss, or closed because the logs touch
            k = int(x) % 100; return (4.2, 3, .35) if moss[k] > .80 else (3.0 + off, part[2], .3) if open_[k] > .72 else (.8, 0, .1)
        return ((5.3 if v < .22 else 4.5 if v < .50 else 3.4 if v < .74 else 2.4) + off + part[1] + grain - dark, part[2], .75 - .55 * v)
    knots = {(33, 1), (57, 3), (77, 4), (91, 0), (66, 5), (27, 4), (99, 2), (42, 5)}
    for x in range(20, 108):
        for y in range(eave(x), 67):
            i = max(k for k in range(6) if k == 0 or y + .5 >= joint(k, x)); lo, hi = joint(i, x), joint(i + 1, x); t, h, rel = timber(x, y, i, lo, hi)
            halo = math.hypot(x - lx, y - ly); behind = .60 if halo < 5.6 else .84 if halo < 9 else 1.; glow_ = warm(x, y, behind) + spill(x, y); full = min(1., max(0., glow_ - 2.8) / 2.6); v = (y + .5 - lo) / max(1., hi - lo)      # the star needs quieter wood behind it
            t = t - 1.6 * max(0, 1 - (y - eave(x)) / 5); t = max(t, 2.4 * full, 3.5 * min(1., max(0., (13 - halo) / 4.))); P_(x, y, t, t, WOOD, rel, glow_ * ((1.05 if v < .5 else .92 if v < .8 else .66) if t > 1.2 else .46 + .26 * full), h if full < .8 else 0)
    for x, i in knots:
        if 48 < x < 61: continue                                                  # quiet wood beside the door
        y = int(round((joint(i, x) + joint(i + 1, x)) / 2)) - 1; w_ = warm(x, y) + spill(x, y); P_(x, y, 1.4, 1.4, WOOD, .1, w_ * .5); P_(x - 1, y, 3, 3, WOOD, .3, w_ * .8); P_(x + 1, y, 5.6, 5.6, WOOD, .6, w_); P_(x, y - 1, 5.6, 5.6, WOOD, .7, w_)
    for x0, n, i, u in ((22, 9, 2, .45), (81, 12, 5, .4), (94, 8, 3, .55), (31, 6, 5, .5)):      # long cracks from drying
        for k in range(n):
            x = x0 + k; y = int(joint(i, x) + (joint(i + 1, x) - joint(i, x)) * u + (k > n * .6) * .6)
            if (x * 5) % 7: P_(x, y, 1.6, 1.6, WOOD, .15, (warm(x, y) + spill(x, y)) * .55)
    # where the walls cross: ends of different length on the left, the faces of the other wall's logs on the right
    for i in range(6):
        lo, hi = joint(i, 20), joint(i + 1, 20)
        for k in range((3, 1, 4, 2, 3, 2)[i]):
            for y in range(int(round(lo)) + (i == 0), int(round(hi)) - (k == (3, 1, 4, 2, 3, 2)[i] - 1)): t, h, rel = timber(19 - k, y, i, lo, hi); P_(19 - k, y, t + .9, t - .4, WOOD, rel, .3, h)
    for i in range(6):
        cy = (joint(i, 107) + joint(i + 1, 107)) / 2 + (.9 if i < 5 else -.4); cx = 107.2 + (-.6, .5, -.2, .7, -.5, .2)[i]; R = 1.55 + .30 * (i % 2)
        for y in range(int(cy - 3), int(cy + 4)):
            for x in range(103, 112):
                d = math.hypot(x - cx, (y - cy) * 1.06)
                if d > R + .75: continue
                t = 1.0 if d > R + .05 else 4.2 if d > R - .75 else 6.8; P_(x, y, t + .5 - (x - cx) * .4, t + (x - cx) * .5, WOOD, .5, .4 + spill(x, y) * .6, (0, 2, 1, 0, 2, 4)[i])
        P_(round(cx), round(cy), 3, 3, WOOD, .3, .3); P_(round(cx) + 1, round(cy), 4, 4, WOOD, .3, .3)
        if i % 2 == 0:
            for d in (0, 1): P_(round(cx) + d, round(cy - R) - 0, 10, 12, SNOW, .8)

    # under the eave: shadow
    for x in range(12, 109): P_(x, eave(x) - 1, 1, 1, WOOD, .1, 1 + warm(x, eave(x)) * .5); P_(x, eave(x), .6, .6, WOOD, .1, warm(x, eave(x)) * .5)

    def heap(x0, x1, y, high, seed, m0=0.):
        """Snow the way it lies on an edge: single heaps with a crest, thin in between, gone in places."""
        g = np.random.default_rng(seed); n = x1 - x0 + 1; prof = wobble(g, n, 5.) ** 1.5 * high; crest = wobble(g, n, 2.2) * .6
        for i in range(n):
            u = min(1., (i + .7) / 1.8, (n - i - .3) / 1.8); h_ = int(round((prof[i] + crest[i]) * u + .45)); slope = (prof[min(n - 1, i + 1)] - prof[max(0, i - 1)]) * 1.3; X_ = x0 + i; Y_ = y(X_) if callable(y) else y
            for k in range(h_):
                top = k == h_ - 1; v = (h_ - 1 - k) / max(1, h_); lit = (13 if top else 10.6 - 3.4 * v); P_(X_, Y_ - k, lit + slope, lit - slope, SNOW, .92 - .5 * v, (warm(X_, Y_) + spill(X_, Y_) * .7 + m0) * (.46 if top else .60))

    def window(x0, y0, x1, y1, bars, bright=0., half=True, seed=1, skew=0):
        g_ = np.random.default_rng(seed)
        for x in range(x0 - 2, x1 + 3):
            for y in range(y0 - 2, y1 + 3):
                out = x in (x0 - 2, x1 + 2) or y in (y0 - 2, y1 + 2); wear = (g_.random() < .12) * 1.6
                P_(x, y, 2.4 if out else 6 - wear, 2.4 if out else 6 - wear, WOOD, .3 if out else .6, 1.6 if out else 5.2 - wear)
        for x in range(x0 - 3, x1 + 4):                                                             # a lintel, hewn, not quite level
            y = y0 - 2 + (skew if x > (x0 + x1) // 2 else 0); P_(x, y, 5.4 - (x * 3 % 5 == 0), 5.4, WOOD, .6, 2.2 + warm(x, y) * .5, 1); P_(x, y - 1, 1.4, 1.4, WOOD, .1, 1)
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                u, v = (x - x0) / (x1 - x0), (y - y0) / (y1 - y0)
                g = 12.6 + bright - 3.4 * abs(u - .5) * 1.4 - 2.6 * max(0, .45 - v) - 1.6 * max(0, v - .75)
                side = min(x - x0, x1 - x); swag = (2.6 if x < (x0 + x1) / 2 else 2.0) - v * 1.5 if v < .8 else 1.3
                if side < swag: g = 7.6 - (x + y) % 2 * .9 - v * 1.2                              # curtains, gathered
                P_(x, y, g, g, GLOW, .5)
        for x in bars:
            for y in range(y0, y1 + 1): P_(x, y, 2, 2, WOOD, .2, 3.2)
        if half:
            my = y0 + round((y1 - y0) * .42)
            for x in range(x0, x1 + 1): P_(x, my, 2, 2, WOOD, .2, 3.2)
            for x in bars: P_(x + 1, my - 1, 11, 11, SNOW, .8, 5.5); P_(x + 2, my - 1, 9, 9, SNOW, .6, 5)
        for (cx, d) in ((x0, 1), (x1, -1)):                                                         # frost grows out of the lower corners
            for i in range(4):
                for j in range(3):
                    if i + j * 1.3 < 2.6 + (d > 0): P_(cx + d * i, y1 - j, 8.8 - (i + j) * .2, 8.8, SNOW, .5, 5.2)
        for x in range(x0 - 3, x1 + 4): P_(x, y1 + 4, 4.6, 4.6, WOOD, .5, 2.4, 1); P_(x, y1 + 5, 1.2, 1.2, WOOD, .1, 1)
        heap(x0 - 3, x1 + 3, y1 + 3, 2.6, seed + 40, 2.2)
    window(37, 45, 46, 54, (), half=False, seed=3, skew=0); window(80, 43, 94, 53, (87,), .5, seed=4, skew=0)
    # left window: a wooden arch with candles, as in every village of the Ore Mountains
    for i in range(10): P_(37 + i, 54, 1, 1, WOOD, .1, 2)
    for i, (dx, dy) in enumerate(((0, 0), (1, -2), (2, -3), (4, -4), (5, -4), (7, -3), (8, -2), (9, 0))):
        P_(37 + dx, 53 + dy, 2, 2, WOOD, .1, 3)
    for dx, dy in ((0, -1), (2, -4), (4, -5), (5, -5), (7, -4), (9, -1)): P_(37 + dx, 53 + dy, 14, 14, GLOW, 1)
    for dx, dy in ((3, 0), (4, -1), (5, -1), (6, 0), (4, 0), (5, 0)): P_(37 + dx, 53 + dy, 3, 3, WOOD, .1, 3)

    # the lamp: a paper star
    P_(lx, 42, 1, 1, WOOD, .1, 4); P_(lx, 43, 1, 1, WOOD, .1, 4)
    star = {(0, -3): 11, (0, 3): 11, (-3, 0): 11, (3, 0): 11, (-2, -2): 10, (2, -2): 10, (-2, 2): 10, (2, 2): 10, (0, -2): 13, (0, 2): 13, (-2, 0): 13, (2, 0): 13, (-1, -1): 13, (1, -1): 13, (-1, 1): 13, (1, 1): 13, (-1, 0): 14, (1, 0): 14, (0, -1): 14, (0, 1): 14, (0, 0): 14}
    for (dx, dy), g in star.items(): P_(lx + dx, ly + dy, g, g, GLOW, 1)

    # the door: one calm leaf in a pale frame, a small window, a wreath. Three tones, so it reads as a door from the far end of the jetty
    for x in range(59, 73):
        for y in range(43, 66):
            post, head = x in (60, 61, 71, 72), y == 44
            if x == 59: P_(x, y, 1.6, 1.6, WOOD, .2, 1.6)                          # its own shadow on the wall
            elif post or head:
                left = x < 66; inner = x in (61, 71); g_ = streak[(y if post else x) % 80][(x * 7 + (0 if post else 60)) % 140]; lit = min(4.6, (warm(x, y) + spill(x, y) * .5) * (.78 if left else .62)) + .9
                t = 5.6 - 1.5 * inner + 1.0 * (g_ > .74) - 1.3 * (g_ < .24) - 1.4 * (y == 45) - .5 * (y > 61); t -= 1.6 * ((x, y) in ((60, 53), (72, 57)))      # grain, one knot each, the inner edge turned from the light
                if head: t -= 1.0 + .5 * (x % 5 == 2)                                 # the lintel hangs in the shadow of the eave
                P_(x, y, t, t, WOOD, .5, lit * (.72 if inner else .62 if head else 1.), 1 if g_ > .4 else 0)
            elif x in (62, 70) or y == 45: P_(x, y, 1.4, 1.4, WOOD, .1, 1.4)       # the gap it closes into
            else: k = 3.2 if x == 67 and y > 51 or y == 62 else 4.6; P_(x, y, k, k, WOOD, .3, 2.6, 2)
    for x in range(64, 69):
        for y in range(47, 51): P_(x, y, 11 - (y == 47) * 1.6, 11 - (y == 47) * 1.6, GLOW, .5) if x != 66 else P_(x, y, 2, 2, WOOD, .2, 2.6)
    ring = [(-1, -2), (0, -2), (1, -2), (-2, -1), (2, -1), (-2, 0), (2, 0), (-2, 1), (2, 1), (-1, 2), (1, 2), (-1, -1), (1, -1), (-1, 1), (1, 1)]
    for dx, dy in ring: P_(66 + dx, 55 + dy, 4.4, 4.4, NEEDLE, .3, 1.2)
    for dx, dy in ((-1, -2), (0, -2), (-2, -1)): P_(66 + dx, 55 + dy, 10, 10, SNOW, .6, 2.4)
    for dx, dy, t in ((-1, 2, 7), (0, 2, 8.4), (1, 2, 7), (0, 3, 6)): P_(66 + dx, 55 + dy, t, t, RED, .6, 2.6)
    P_(63, 57, 8, 8, STONE, .6, 3); P_(63, 58, 2, 2, STONE, .2, 1)
    for x, n in ((69, 1), (70, 2), (71, 3)):
        for k in range(n): P_(x, 65 - k, 11, 11, SNOW, .7, 4.5)
    # a broom, because somebody sweeps the porch
    for k in range(13): P_(52.4 - k * .16, 63 - k, 6.6, 6.6, WOOD, .6, 3.4, 2)
    for k in range(4):
        for d in range(-1 - (k > 1), 2): P_(52.6 + d + k * .1, 62 + k, 7.6 - (d > 0) * 2, 7.6 - (d > 0) * 2, WOOD, .5, 3, 2)

    # posts that carry the eave: trunks with the bark off, each with its own bend, thicker at the foot, braced to the beam
    for n, x0 in enumerate(stand):
        e0 = eave(x0); bow = (.9, -.8, .7, -1.0)[n]; rub = wobble(q_, 40, 4)
        for y in range(e0, 66):
            u = (y - e0) / (66 - e0); cx = x0 + .5 + bow * math.sin(math.pi * u) * .9; w_ = 2 + (y > 61 - n % 2) + (n == 3 and 50 < y < 54); lit = warm(x0 + 1, y) + spill(x0, y); toward = 1 if x0 < lx else -1
            for k in range(w_):
                x = int(round(cx - w_ / 2)) + k; e = (k + .5) / w_ * 2 - 1; t = 4.6 + .8 * (rub[y - e0] > .7) - 1.2 * (rub[y - e0] < .18); P_(x, y, t - e * 1.6, t + e * 1.6, WOOD, .55, lit * (.80 + .28 * e * toward), 1 if rub[y - e0] > .45 else 0)
            if y - e0 in (7, 8): P_(int(round(cx - 1)), y, 1.8 + 5 * (y - e0 == 8), 1.8 + 5 * (y - e0 == 8), WOOD, .5, lit); P_(int(round(cx)), y, 1.8 + 5 * (y - e0 == 8), 1.8 + 5 * (y - e0 == 8), WOOD, .5, lit)
        for d in ((1,) if n in (0, 2) else (-1,)):                                # no braces towards the door
            for k in range(5):
                x = x0 + (1 if d > 0 else 0) + d * (k + 1); y = eave(x) + 5 - k - (k > 2 and n % 2); P_(x, y, 4.8, 4.8, WOOD, .6, warm(x, y) * .9, 1); P_(x, y + 1, 1.6, 1.6, WOOD, .2, warm(x, y) * .5)
        for k in range(4): P_(x0 - (bow > 0), 64 - k * 3 % 7, 10, 9, SNOW, .6, warm(x0, 62) * .5)
    # skis against the wall, one slid a little; the poles; a sledge with bent runners
    for k, x0 in enumerate((25.2, 28.4)):
        for y in range(44 + k * 2, 66):
            x = x0 + (65 - y) * (.085 - .05 * k); mid = 54 < y < 57; P_(x, y, 2.4 if mid else 9 - (y % 9 == 0) * 2, 2 if mid else 7, STONE if mid else RED, .8, 2.6)
        P_(x0 + 21 * (.085 - .05 * k) - 1, 43 + k * 2, 8, 6, RED, .8, 2)
    for y in range(47, 66): P_(31.6 + (65 - y) * .06, y, 6, 6, STONE, .5, 1.6); P_(33.4 + (65 - y) * .02, y, 5, 5, STONE, .4, 1.2)
    P_(31, 62, 5, 5, STONE, .4, 1); P_(33, 62, 5, 5, STONE, .4, 1)
    for y in range(47, 66):
        o = (65 - y) * .09; P_(96.6 + o, y, 7, 5, WOOD, .7, 2.2, 2); P_(99.6 + o, y, 5, 7, WOOD, .7, 1.7, 2)
        if (y - 47) % 4 == 1:
            for x in (97.6, 98.6): P_(x + o, y, 7.4, 7.4, WOOD, .7, 2, 4)
    P_(97.6, 46, 6, 5, WOOD, .5, 2, 2); P_(96.6, 46, 6, 5, WOOD, .5, 2, 2); P_(95.8, 47, 6, 5, WOOD, .5, 2, 2)

    def rail(x0, x1, y, seed, gap):
        """Rail of peeled branches: uprights as they grew, one of them missing, snow in heaps, and a place where someone leans."""
        g = np.random.default_rng(seed); n = x1 - x0; hang = lambda x: y + round(.9 * math.sin(math.pi * (x - x0) / n))
        for x in range(x0, x1 + 1):
            for k in range(1, 11): s.darken(X + x, Y + y + k, 1)
            for k in (8, 9, 10): v = (k - 8) / 3; P_(x, y + k, 11 - v * 4, 11 - v * 4, SNOW, .8 - .4 * v, (warm(x, y) + spill(x, y) * .6) * .5)
        x = x0; k = 0
        while x < x1:
            lean = g.uniform(-1.4, 1.4); fat = 2 if k % 3 == 0 else 1
            if k != 4:
                for q in range(8):
                    for d in range(fat): X_ = x + d + lean * (1 - q / 8); lit = warm(X_, y) + spill(X_, y) * .6; P_(X_, y + 1 + q, 4.4 - d * 1.5 - (q % 5 == 2), 4.4 - d * 1.2, WOOD, .55, lit * .85 + .3, (0, 1, 2)[k % 3])
            x += int(g.integers(4, 8)); k += 1
        for x in range(x0, x1 + 1):
            lit = warm(x, y) + spill(x, y) * .6; Y_ = hang(x); P_(x, Y_ + 1, 4.8 + (x % 9 == 0), 4.8, WOOD, .6, lit * .9 + .3, 1); P_(x, Y_ + 2, 1.8, 1.8, WOOD, .2, lit * .5)
            if (x * 3) % 13: P_(x, y + 5 + (x > (x0 + x1) // 2), 3.2, 3.2, WOOD, .5, lit * .7 + .3)
        heap(x0 - 1, gap[0], hang, 3.6, seed + 1, .0); heap(gap[1], x1 + 1, hang, 3.6, seed + 2, .0)
    rail(17, 47, 57, 11, (35, 39)); rail(73, 105, 56, 12, (92, 95))
    # steps, trodden hollow in the middle, their front edges showing
    for k in range(6):
        mid, half = 61.5 - k * .25, 8.4 + (k // 2) * 2.1
        for x in range(int(mid - half - 4), int(mid + half + 5)):
            u = (x - mid) / half; lit = max(0., 7.0 - k * .45 - 4.4 * u * u)
            if abs(u) > 1.: P_(x, 65 + k, 11 - k % 2 - 2.4 * (abs(u) - 1) * half / 4, 11 - k % 2, SNOW, .7, 0)                  # banks where the shovel threw it
            elif k % 2: P_(x, 65 + k, 3.4 + .8 * ((x * 5) % 7 == 0), 3.4, WOOD, .5, lit * .62, 1)                               # the riser, bare wood
            else: P_(x, 65 + k, 11.4 - 1.8 * math.exp(-(u / .5) ** 2), 11.4, SNOW, .7, lit)                                      # the tread

    # the gable: boards above, logs below, a hole for the owl, as barns have
    s_ = np.random.default_rng(77); bx, boards = 108, []
    while bx < 140: n = int(s_.choice((2, 3, 3, 4))); boards.append((bx, bx + n, s_.uniform(-.6, .7), 40.5 + s_.uniform(-1., 1.4), int(s_.choice((0, 1, 1, 4, 0))))); bx += n
    th = s_.uniform(.82, 1.24, 7); th *= 26.6 / th.sum(); eg = np.concatenate([[0], np.cumsum(th)])
    more = np.random.default_rng(78)
    while bx < 150: n = int(more.choice((2, 3, 3, 4))); boards.append((bx, bx + n, more.uniform(-.6, .7), 40.5 + more.uniform(-1., 1.4), int(more.choice((0, 1, 1, 4, 0))))); bx += n
    for x in range(108, 147):                                      # as wide on the far side of the ridge as the roof above it, less the overhang
        apex = 18 + abs(x - 130) * (1.06 if x < 130 else 1.52); board = next(b for b in boards if b[0] <= x < b[1])
        for y in range(int(max(apex, 18)), 68 - (x - 108) // 14):
            shade = max(0, 6 - (y - apex)) * .25; glow_ = 1.6 * math.exp(-((x - 121) / 7.) ** 2 - ((y - 50) / 8.) ** 2)
            if y < board[3]:
                seam = x == board[1] - 1 and streak[(x * 3) % 80][y + 10] > .15; g = streak[(x * 5) % 80][y + 30]; t = .8 if seam else 3.7 + board[2] + .9 * (g > .75) - .8 * (g < .2); P_(x, y, t - .1 - shade, t + 2.6 * (not seam) - shade, WOOD, .1 if seam else .45, glow_ * (not seam), board[4]); continue
            f = lambda i: 41.6 + eg[i] - (x - 108) * .035 + (0 if i in (0, 7) else (-1) ** i * .8 * (x - 123) / 15 + .4 * math.sin(x * .13 + i * 2.1)); i = max(k for k in range(7) if k == 0 or y + .5 >= f(k)); lo, hi = f(i), f(i + 1); t, h, rel = timber(x, y, i + 2, lo, hi)
            top = y == int(board[3]) + 1; t = t * .80 + .5 - shade; P_(x, y, t + .3, (t + 2.9 if t > 1.6 else t + .3) - 1.2 * top, WOOD, rel * .7, glow_ * (t > .9), h)
    for i in range(7):                                             # the far corner: log ends of different length, never one straight edge
        lo, hi = 41.6 + eg[i] - 1.3, 41.6 + eg[i + 1] - 1.3
        for k in range((2, 1, 3, 1, 2, 3, 1)[i]):
            for y in range(int(round(lo)) + (i == 0), min(65, int(round(hi)))): last = y >= int(round(hi)) - 1; P_(147 + k, y, 1.2 if last else 3.0 - k * .3, 1.6 if last else 5.4 - k * .3, WOOD, .15 if last else .5, None, (0, 1, 0, 4, 1, 0, 2)[i])
    for dx, dy, t in ((-1, 0, .3), (0, 0, .2), (1, 0, .3), (-1, 1, .3), (0, 1, .2), (1, 1, .3), (0, -1, .3), (-1, -1, 4), (1, -1, 5), (-2, 0, 3), (2, 0, 5), (-2, 1, 3), (2, 1, 5), (-1, 2, 4), (0, 2, 5), (1, 2, 5)): P_(130 + dx, 26 + dy, t, t + 1.6 * (t > 1), WOOD, .4)
    window(118, 45, 125, 53, (121, 122)[:1], -2.4, seed=9, skew=1)
    # its shutters: one hooked back, one hanging by the upper hinge
    for k in range(4):
        for y in range(43, 56): P_(112 + k, y, (3.4, 2.6, 3.4, 1.4)[k] - (y in (45, 53)) * 1.2, (6.4, 5.4, 6.2, 2)[k] - (y in (45, 53)) * 1.2, RED, .5, .6)
        for y in range(43, 56): P_(129 + k + (y - 43) * .10, y + round(k * .5), (2, 3.2, 2.6, 3)[k], (4, 6.4, 5.6, 6.6)[k] - (y in (46, 53)) * 1.4, RED, .5, .7)
    for dx, dy in ((0, 0), (1, 0), (0, 1)): P_(113 + dx, 48 + dy, .6, .6, WOOD, .1); P_(131 + dx, 49 + dy, .6, .6, WOOD, .1)
    # antlers over the window
    for dx, dy in ((0, 0), (1, 0), (2, -1), (3, -2), (3, -3), (4, -2), (5, -3), (2, -2), (5, -4)): P_(122 + dx, 41 + dy, 9, 11, STONE, .6, 1.2, 2); P_(121 - dx, 41 + dy, 8, 10, STONE, .6, 1.2, 2)

    # split wood under the gable: faces with rings, some split in halves, stacked by someone in a hurry
    pile = np.random.default_rng(41)
    for y in range(58, 68):
        for x in range(110, 137): P_(x, y, .5, .5, WOOD, .05)
    centers = []
    for row, y in enumerate((65.8, 61.6, 58.4)):
        x = 111.3 + (0, 1.9, .6)[row]
        while x < 135.5 - row * 1.4: R = (pile.uniform(1.6, 2.9), pile.uniform(1.4, 2.4), pile.uniform(1.2, 1.7))[row]; x += R; centers.append((x, y - R + 2.2 + pile.uniform(-.3, .3), R, pile.uniform(-1.2, 1.2) - row * .4, int(pile.choice((0, 2, 2, 4, 1))), pile.random() < .25, pile.uniform(-1, 1))); x += R + pile.uniform(.05, .55)
    for cx, cy, R, o, h, split, tilt in centers:
        for y in range(int(cy - 3), int(cy + 4)):
            for x in range(int(cx - 3), int(cx + 4)):
                d = math.hypot(x - cx, y - cy)
                if d > R + .1 or (split and (y - cy) < tilt * (x - cx) * .5 - .4): continue
                ring_ = d > R - .75; core = d < .55; t = (2.2 if ring_ else 6.8 if not core else 4.6) + o * (.4 if ring_ else 1) + (y < cy) * .8; t += 1.3 * (not ring_); P_(x, y, t - .5, t + .9, WOOD, .5, .5 if y < cy and not ring_ else 0, h if not ring_ else 1)
    heap(111, 134, 57, 3.2, 55, .3)
    for x, y0 in ((110, 55), (136, 56)):
        for y in range(y0, 68): P_(x, y, 2.6, 5, WOOD, .5, None, 1)

    # the roof: snow of two winters' weather. It has settled into the saddle, hangs over the eave in uneven weight, and round the chimney it has melted down to the shakes
    top = [(7, 41), (10, 36), (15, 32), (33, 18), (44, 16.4), (60, 15.6), (90, 13.6), (126, 11), (131, 13.4)]
    low = [(7, 42), (10, 44), (30, 43.4), (107, 38), (108, 37.4), (125, 18), (131, 15)]
    ra, rb = np.zeros((90, 140)), np.zeros((90, 140)); rm = np.zeros((90, 140), bool); rv = np.zeros((90, 140))
    lipn, lump = wobble(r, 140, 8), wobble(r, 140, 10); crest = []
    for x in range(7, 132):
        settle_ = 1.5 * math.sin(math.pi * min(1, max(0, (x - 33) / 93))) - (lump[x] - .5) * 1.9 * (12 < x < 126)
        a0, b0 = at(top, x) + settle_, hem(x) if 10 <= x < 108 else at(low, x); crest.append(a0)
        for y in range(int(round(a0)), int(round(b0)) + 1):
            t = (y - a0) / max(1, b0 - a0); u = x * .030 + y * .062
            d = noise(np.array([u * 1.6]), np.array([y * .085 - x * .010]), 77)[0] - .5
            d2 = noise(np.array([u * 1.6 + .25]), np.array([y * .085 - x * .010]), 77)[0] - noise(np.array([u * 1.6 - .25]), np.array([y * .085 - x * .010]), 77)[0]
            drift = 1.5 * math.sin(x * .16 + y * .42 + 2.2 * math.sin(x * .05)) * math.exp(-((t - .52) / .30) ** 2)      # wind has combed it across the slope
            q = 11.0 + 1.8 * d + drift - max(0, t - .72) * 13 - 2.0 * math.exp(-((x - 60) / 7.) ** 2 - ((y - 21) / 3.) ** 2)
            ra[y, x] = q + d2 * 6 + .5 - (x > 100) * .5; rb[y, x] = q - .9 - d2 * 6; rm[y, x] = True; rv[y, x] = t
    for arr in (ra, rb): arr[:] = settle(np.clip(np.round(gaussian_filter(np.where(rm, arr, 11), .6)), 3, 14).astype(int), rm, (3, 5), 2)
    for y, x in zip(*np.nonzero(rm)):
        t = rv[y, x]; P_(x, y, ra[y, x], rb[y, x], SNOW, .75 - .5 * t + .2 * ((x * 5 + y * 3) % 7 == 0), 4.8 * (y == hem(x) and 40 < x < 70))      # the lamp catches only the lowest edge, in one line of gold
    for x in range(12, 125): P_(x, crest[x - 7], 13.6 - (x > 60) * .8, 12.4 + (x > 60) * 1.2, SNOW, .95)     # the ridge catches the light
    shake = wobble(q_, 40, 3)
    for x in range(50, 65):                                                                                     # melted down to the shakes, only on the side away from the wind
        e = (x - 57) / 7.4; deep = int(round(4.6 * math.sqrt(max(0, 1 - e * e)) * (.72 + .5 * shake[x - 45])))
        for k in range(deep):
            y = 18 + k; row = (k + 1) // 2; joint_ = (x + row * 2 + (row * row) % 3) % 4 == 0; wet = (k + 1) % 2 == 0; t = 1.2 if joint_ else 4.4 - 1.7 * wet; P_(x, y, t + .6, t, WOOD, .4, None, (1, 1, 0, 4)[(x // 4 + row) % 4])
        if deep: P_(x, 18 + deep, 13, 13, SNOW, .9); P_(x, 19 + deep, 8, 7, SNOW, .4)
    shaft(14, 23)                                                                                               # it comes up through the snow and does not stand on it
    for x, n in ((44, 1), (45, 2), (46, 3), (47, 4)):                                                             # blown against its weather side
        for k in range(n): P_(x, 19 - k, 13 - (n - 1 - k) * .9, 11.4 - (n - 1 - k), SNOW, .85)
    for x, n in ((46, 1), (47, 2), (48, 3), (49, 3), (50, 3), (51, 2), (52, 3), (53, 3), (54, 2), (55, 2), (56, 1)):      # a short thick lip in front of the stones
        for k in range(n): P_(x, 23 - k, 13 - (n - 1 - k) * 1.6, 12.4 - (n - 1 - k) * 1.6, SNOW, .85)
    for x, y in ((71, 18.4), (72, 21), (77, 20.6), (78, 23.4), (91, 27), (92, 30), (97, 29.6), (99, 32.4)): P_(x, y, 7.0, 6.6, SNOW, .2); P_(x + 1, y, 7.8, 7.2, SNOW, .2); P_(x, y + 1, 13, 12.4, SNOW, .8)      # the cat was up there: pairs of paws, and a leap in between
    drape = wobble(q_, 60, 4)
    for x in range(108, 131):                                                                                    # its end, seen from the side, over a carved board; column by column, so nothing shows through
        y = int(round(38.0 - (x - 108) * 1.19)); n = 4 + (drape[x - 108] > .55) + (drape[x - 108] > .85)
        for k in range(4): P_(x, y + n + k, (4.6, 3.6, .8, .5)[k], (6.0, 4.6, 1.2, .6)[k], WOOD, .4, None, 1)
        for k in range(n): P_(x, y + k, (12.6, 11, 9, 7.4, 6, 5)[k], (13, 12.4, 11, 9.4, 8, 6.4)[k], SNOW, .85 - k * .11)
    for i in range(30):                                                                                          # the far slope
        if i > 20: break
        x = 130 + i; y = int(round(12.4 + i * 1.515)); n = 4 + (drape[i + 22] > .5) + (drape[i + 22] > .82) - (i > 18)
        for k in range(3): P_(x, y + n + k, (2.6, 1.2, .5)[k], (5, 2.2, .8)[k], WOOD, .4 - k * .12, None, 1)
        for k in range(n): P_(x, y + k, (10, 9, 7.6, 6, 5, 4)[k], (14, 13, 12, 10, 8, 7)[k], SNOW, .85 - k * .12)
    for k in range(4): P_(129 - k * .8, 11.4 - k, 4, 5, WOOD, .5, None, 1); P_(131 + k * .8, 11.4 - k, 4, 7, WOOD, .5, None, 1)      # the boards cross above the ridge
    P_(125.8, 7.4, 12, 11, SNOW, .8); P_(134.2, 7.4, 10, 13, SNOW, .8); P_(130, 11, 12, 12, SNOW, .8)
    s.eave = {X + x: Y + hem(x) + 1 for x in range(8, 110)}
    for x in range(10, 108): P_(x, hem(x) + 1, .8, .8, WOOD, .05)                                               # and one row of shadow under all of it
    # a few icicles, in uneven groups, none before the windows
    for x, n in ((14, 4), (16, 7), (33, 4), (99, 6), (101, 3)):
        for k in range(n): P_(x, hem(x) + k + 1, 11.4 - k * .9, 11.4 - k * .9, ICE, .6, 0)
    # a shovel left standing in the drift, and the block with the axe
    for k in range(14): P_(77 + k * .16, 70 - k, 7, 6, WOOD, .6, 2.8 - k * .1, 2)
    for d in (-1, 0, 1): P_(79.2 + d, 56, 5, 5, WOOD, .5, 1.8, 2)
    for d in range(-3, 4):
        for k in range(3 - abs(d) // 2): P_(77 + d, 71 - k, 12 - k * .6 + d * .5, 12 - k * .6 - d * .5, SNOW, .8, 1.6)
    for y in range(68, 74):
        for x in range(95, 103):
            e = (x - 98.5) / 4; t = 4.2 - e * 1.4 - ((x * 5 + y) % 7 == 0) * 1.4; P_(x, y, t, 4.2 + e * 1.4, WOOD, .4, 1.2, 1)
    for x in range(95, 103): P_(x, 67 + (x in (95, 102)), 7.4 - (x == 98) * 2, 7.4, WOOD, .6, 1.8, 2)
    for x, n in ((94, 1), (95, 1), (96, 2), (101, 2), (102, 2), (103, 1)):
        for k in range(n): P_(x, 67 - k + (x in (94, 103)), 12 - k, 12, SNOW, .8, 1.2)
    for k in range(8): P_(99 + k * .8, 66 - k * .72, 7.6, 7, WOOD, .7, 2, 2)
    for dx, dy, t in ((-1, 0, 8), (-2, 0, 9), (-1, 1, 5), (-2, 1, 10), (0, 0, 5)): P_(99 + dx, 65 + dy, t, t + 1, STONE, .8, 1.4)
    for x, n in ((99, 1), (100, 1), (101, 2), (102, 3), (103, 3), (104, 3), (105, 2), (106, 2), (107, 1)):      # snow blown against one side of the block
        for k in range(n): P_(x, 74 - k, 12 - (n - 1 - k) * 1.5, 11 - (n - 1 - k), SNOW, .8)


# ───────────────────────── the corner behind the gable
# One of the small ones that got room and light. Heavier to the lee, one bough broken short on the weather side.
GROWN = """
.........#.........
.........#.........
.........#o........
........O#.........
........+#o........
.......oO#++.......
.......+o#o........
........O#oo.......
......oOO#+++......
.....ooo-#oo.......
.....++-+#Ooo......
........O#oooo.....
......oOO#--oo+....
....oOOoo#+.++.....
...oOoo-+#oo.......
...++o-++#OOoo.....
.....+.oO#oOooo....
......oOO#--oooo...
....oOOOo#+--++o...
..oOOoo--#oo...+...
..+ooo-++#OOOo.....
...++-.+O#ooOOoo...
.......OO#o-ooOoo..
.....oOOo#+--oooo+.
...oOOOoo#++.-++...
..OOOoo--#Ooo......
.+oooo-++#oOOOoo...
..++--.oO#ooOOOooo.
.....oOOO#--oooOooo
...oOOOoo#++--ooo++
.oOOOoo--#++..-++..
+ooooo--+#oOo......
.+++--..+#ooooo-...
.........#..+++....
.........#........."""


def errand(s):
    """The way somebody walks for wood, from the stairs past the chopping block and over the back of the drift to the shed: single steps, left and right."""
    way = [(668, 304), (680, 305), (692, 304.4), (701, 303), (709, 301), (718, 299.6), (730, 299.4), (741, 300), (752, 299.6)]; g = np.random.default_rng(1911)
    def tread(x, y, by, low=3):
        if s.m[y, x] == SNOW: s.a[y, x], s.b[y, x] = (max(low, min(13, int(q[y, x]) + by)) for q in (s.a, s.b))
    x, side = 668., 1
    while x < 751:
        X_, Y_ = int(x), int(math.floor(float(at(way, x)) + side * 1.1 + .5)); bright = s.a[Y_, X_] > 8
        for i in range(3): tread(X_ + i, Y_, (-7, -8, -6)[i] if bright else -3, 4 if bright else 2)     # the hole
        for i in range(2): tread(X_ + i, Y_ + 1, 1 if bright else 2)              # and its near edge, which takes the light where the ground is dark
        x += g.uniform(4.4, 6.2); side = -side


def shed(s, X=739, Y=295):
    """A lean-to on the back wall, seen from its open end: the winter's wood under a sloping roof, stacked to the boards at the wall and
    taken down on the near side, where one reaches in."""
    g = np.random.default_rng(1912); lid = lambda x: 277 + (x - X) * .44; far_ = X + 17
    def put(x, y, a, b, m=WOOD, r=.4, w=None, h=0): s.hue = h; s.put(x, y, a, b, m, r, w); s.hue = 0
    for x in range(X - 2, far_):
        for y in range(int(lid(x)) + 2, Y + 1): put(x, y, 1. if (x - X) % 4 == 3 else 2.2, 1.2 if (x - X) % 4 == 3 else 2.6, WOOD, .1, None, 1)      # the back boards, seen where the wood is already gone
    whole, half, small, wedge = (".oO.", "oOOO", "oOOo", ".oo."), ("OOOO", "oOOo", ".oo."), ("oO.", "OOO", ".oo"), ("..O", ".OO", "OOo")
    for dx, up, art, o, h in ((0, 3, whole, .4, 2), (4, 3, whole, -.7, 0), (8, 2, half, .5, 2), (12, 2, small, -.4, 1),          # laid by hand; it steps down to where one reaches in
                              (1, 7, whole, -.5, 4), (5, 6, half, .7, 2), (9, 5, wedge, 0., 2), (0, 10, half, .2, 2), (5, 9, small, -.3, 0), (1, 13, small, -.2, 2)):
        for j, row in enumerate(art):
            for i, c in enumerate(row):
                if c != '.' and Y - up + j > lid(X + dx + i) + 2: q = (8.6 if c == 'O' else 5.4) + o - .4 * (up > 8); put(X + dx + i, Y - up + j, q - .3, q + .5, WOOD, .55, None, h if c == 'O' else 1)
    for y in range(int(lid(far_ - 2)) + 2, Y + 1):                                 # the post that carries it
        put(far_ - 2, y, 4.8 - (y % 5 == 2), 3.6, WOOD, .5, None, 1); put(far_ - 1, y, 2.6, 5.4 - (y % 5 == 2), WOOD, .5, None, 1)
    load = wobble(g, 30, 7)
    for i, x in enumerate(range(X - 1, far_ + 3)):                                 # the roof: one board, and what the winter has put on it
        y = int(math.floor(lid(x) + .5)); n = 3 + (load[i] > .4) + (load[i] > .75) - (i < 1) - (x > far_) - (x > far_ + 1)
        put(x, y + 1, 4.4, 5.6, WOOD, .4, None, 1); put(x, y + 2, 1, 1.2, WOOD, .1)
        for k in range(n): put(x, y - k, (8, 10, 11.6, 12.6, 13)[k + 5 - n], (9, 11, 12.4, 13.4, 13.6)[k + 5 - n], SNOW, .4 + .1 * (k + 5 - n))
    for x, n in ((far_ - 4, 3), (far_ + 1, 3)):
        for k in range(n): put(x, int(math.floor(lid(x) + .5)) + 2 + k, 11 - k, 11 - k, ICE, .6)


def feeder(s, x=764, y=299):
    """For the tits: a table on a post, four sticks and a roof, and the husks they have dropped under it."""
    def put(dx, dy, a, b, m=WOOD, r=.5, h=0): s.hue = h; s.put(x + dx, y - dy, a, b, m, r); s.hue = 0
    for k in range(0, 12): put(0, k, 6.4 - (k == 6) * 1.5, 3.4, h=1); put(1, k, 2.8, 6.2 - (k == 6) * 1.5, h=1)
    for d in range(-3, 5): put(d, 12, 5.6, 6, h=2); put(d, 13, 1.4, 1.4)
    for k in (14, 15, 16, 17, 18):
        for d in range(-2, 4): put(d, k, .8, .8, r=.1)
        put(-3, k, 5.6, 3.4, h=1); put(4, k, 3.4, 5.6, h=1)
    for d in (-1, 0, 2): put(d, 14, 7, 7, h=2)                                     # seeds
    for d in range(-4, 6): e = abs(d - .5); put(d, 19 - int(e * .62 + .2), 3, 3, h=1)
    for d in range(-4, 6):
        e = abs(d - .5); q = 19 - int(e * .62 + .2); turn = 1.2 * (d > 0) - .6
        for k in range(1, 3 + (e < 3.5)): put(d, q + k, 9.6 + k * 1.2 - turn * 1.4, 9.6 + k * 1.2 + turn * 1.4, SNOW, .6 + k * .1)


def nook(s):
    """Seen only at a second look: whoever lives here fetches wood behind the house and feeds the birds on the way."""
    for x0, wide, y0 in ((756, 9, 296), (766, 7, 299)):           # what they throw on the snow, to whichever side the light does not come from
        for arr, d in ((s.a, 1), (s.b, -1)):
            for i in range(wide):
                for q in range(-1, 2):
                    X_, Y_ = x0 + d * i - (3 if d < 0 else 0), int(y0 + i * .16) + q
                    if s.m[Y_, X_] == SNOW and abs(q) <= 1.6 - i / wide: arr[Y_, X_] = max(4, arr[Y_, X_] - 2)
    sapling(s, GROWN, 753, 291); shed(s); feeder(s)
    for x, y, rx, ry, seed in ((741, 297, 5, 1.8, 142), (757, 298, 6, 2.8, 141), (765, 301, 5, 2., 143)): mound(s, x, y, rx, ry, 11, seed)
    errand(s)


def warmth(s, bank):
    """Light on the snow has the shape of the opening it came through: the door, two windows with their bars, and the posts of
    the porch standing in it. Round all that a last breath of rose."""
    yy, xx = np.mgrid[0:H, 0:W].astype(float); wob = (noise(xx / 7., yy / 2.2, 71) - .5) * 9.; g = np.zeros((H, W))
    for xa, xb, y0, y1, grow, power, bar in ((645, 663, 295, 318, 15, 6.9, None), (625, 635, 302, 315, 6, 4.1, None), (668, 682, 302, 317, 9, 4.7, 675), (707, 713, 303, 311, 3, 2.6, 710)):
        t = np.clip((yy - y0) / (y1 - y0), 0, 1.3); mid = (xa + xb) / 2; half = (xb - xa) / 2 + grow * t; d = half - np.abs(xx + wob * (.25 + .75 * t) - mid - (mid - 654) * .30 * t)
        lit = power * (1 - .42 * t) * np.clip(d / 2.2 + .4, 0, 1) * np.clip((1.12 - t) * 5, 0, 1) * (yy >= y0)
        if bar: lit *= 1 - .62 * (np.abs(xx - bar - (bar - 654) * .30 * t * 1.6) < .8 + .6 * t) * (t < .85)
        g = np.maximum(g, lit)
    # The snow lies in low waves. Near the steps the light fills them; further out it only takes their crests, and one drift
    # in the middle keeps its near side in the blue. Feet have trodden a groove down to the jetty.
    far = np.clip((yy - 297) / 22., 0, 1); wave = noise(xx / 24. + yy * .07, yy / 3.4, 83) * .86 + noise(xx / 8., yy / 1.6, 84) * .14
    g *= np.clip((wave - (.02 + .38 * far ** .8)) * 4. + .5, .04, 1) * (1 - .42 * np.clip((yy - 309) / 5., 0, 1))
    bar = 301.4 + 1.7 * np.sin((xx - 634) / 7.5) + 1.4 * (noise(xx / 6., xx * 0, 88) - .5); under = yy - bar; reach_ = np.clip((664 - xx) / 5., 0, 1) * np.clip((xx - 626) / 5., 0, 1)
    g *= 1 - reach_ * np.where((under > 0) & (under < 2.4), .80, 0)
    ridge = 306.5 + 2.4 * np.sin((xx - 640) / 10.5) + 1.6 * (noise(xx / 9., xx * 0, 85) - .5); below = yy - ridge
    g *= np.where((below > 0) & (below < 4.6), .10 + .16 * below / 4.6, 1.); crest = (below > -1.6) & (below <= 0) & (np.abs(xx - 656) < 19); g = np.where(crest, np.maximum(g, 4.6 - np.abs(xx - 656) * .10), g)
    path = 652 - (yy - 298) * 1.15; g *= 1 - .55 * (np.abs(xx - path) < 2.2) * (noise(xx / 2.5, yy / 1.6, 86) > .38) * (yy > 299)
    for px, lean in ((637, -.36), (662, .95)): g *= 1 - .58 * (np.abs(xx - px - lean * (yy - 293)) < 1.1 + .05 * (yy - 293)) * (yy > 296) * (yy < 314)      # the posts
    glow = 1.7 / (1 + ((xx - 655) / 44.) ** 2 + (np.maximum(0, yy - 300) / 10.) ** 2) ** 1.2 * (yy > 294) - .55
    g = np.maximum(g, glow); sel = bank & (s.m == SNOW)
    s.w[sel] = np.maximum(s.w[sel], g[sel])
    # needles near the porch take a breath of it
    t = np.zeros((H, W)); t += 3.4 / (1 + (np.hypot(xx - 612, (yy - 284) * 1.0) / 13.) ** 2) * (xx < 607) + 1.5 / (1 + (np.hypot(xx - 640, yy - 262) / 16.) ** 2) * (yy < 262) * 0
    sel = (s.m == NEEDLE) | ((s.m == SNOW) & ~bank & (yy < 304) & (xx < 604)); s.w[sel] = np.maximum(s.w[sel], (t * (.25 + s.r))[sel])


def hearth(s, x=574, y=311):
    r = np.random.default_rng(3)
    for i in range(-15, 16):                                       # snow stamped flat around it
        for j in range(-3, 6):
            d = (i / 15.) ** 2 + ((j - 1) / 4.6) ** 2
            if d < 1: s.put(x + i, y + j, 8 + (d > .8) * 3 - (d < .3) * 2, 8 + (d > .8) * 3 - (d < .3) * 2, SNOW, .35 + .5 * r.random())
    # The page asks the sheet what stands before the flame (beat 1) and what glows (beat 2 the bed, 3 the charred side of a log).
    def lay(dx, dy, rows, mat, beat=0, rel=.6):
        for j, row in enumerate(rows):
            for i, c in enumerate(row):
                if c == ' ': continue
                q = int(c, 16); turn = (i / max(1, len(row) - 1) - .5) * 2.; s.beat = beat; s.put(x + dx + i, y + dy + j, q - turn, q + turn, SNOW if q > 9 else mat, rel)
        s.beat = 0
    lay(-7, -4, (' 65 ', '6543'), STONE); lay(-1, -5, (' 676 ', '65443'), STONE); lay(5, -4, ('765 ', '5443'), STONE)
    # the bed: ash at the rim, char, and embers in clumps
    bed = ('   4..o..4    ',
           ' 4.oo.ooo.o4  ',
           '4.ooo.oo.ooo.4',
           ' .oo.oooo.ooo4',
           '  4.oo.oo.oo4 ')
    for i in range(-8, 10):
        for j in range(-2, 5):
            if ((i - .5) / 9.4) ** 2 + ((j - 1) / 3.6) ** 2 < 1: s.put(x + i, y + j, 2, 2, STONE, .2)
    for j, row in enumerate(bed):
        for i, c in enumerate(row):
            if c != ' ': s.beat = 2 if c == 'o' else 0; s.put(x - 7 + i, y - 2 + j, 4 if c == '4' else .8, 4 if c == '4' else .8, STONE, .5 if c == '4' else .2)
    # three logs lean over it; only their near ends stand before the flame, the far ones are in it
    def log(x0, y0, x1, y1, thick, front, hue, seed):
        g = np.random.default_rng(seed); n = int(abs(x1 - x0)); nick, bark = wobble(g, n + 1, 3), wobble(g, n + 1, 2); d = 1 if x1 > x0 else -1
        for i in range(n + 1):
            u = i / n; c = y0 + (y1 - y0) * u + .35 * math.sin(u * 5 + seed); t = thick * (1 - .35 * u) + (nick[i] - .5) * .5; top, low = round(c - t / 2), round(c + t / 2)
            for yy in range(top, low + 1):
                v = (yy - top) / max(1, low - top); q = 5.8 - 4.2 * v + (bark[i] > .7) * 1.2 - 2.6 * u; s.hue = hue
                s.beat = 1 if u < front else 3 if yy == low else 0; s.put(x + x0 + d * i, y + yy, q, q, WOOD, .75 - .5 * v)
        s.hue = s.beat = 0
    log(8, -1, -4, -6, 2., .42, 1, 5); log(-7, -.5, 5, -5, 2.3, .46, 0, 9)
    lay(-8, -2, ('76 ', '586', '687', ' 5 '), WOOD, 1, .8); lay(8, -2, (' 6', '75', '64'), WOOD, 1, .8)      # sawn ends
    lay(1, -1, (' 55 ', '5786', '6857', ' 64 '), WOOD, 1, .9)                                                   # one points at us
    # stones, no two alike, with a dark gap from one to the next and snow left on those the heat does not reach; they hide the foot of the flame
    lay(-10, -1, (' cb ', '8761', '6541', ' 321'), STONE, 1, .8); lay(9, -1, (' cc ', '1876', '1654', '132 '), STONE, 1, .8)
    lay(-7, 2, (' 88  ', '87651', '65431', ' 321 '), STONE, 1, .9); lay(5, 2, ('  88 ', '18765', '16543', ' 132 '), STONE, 1, .9)
    lay(-2, 3, (' 87 ', '8765', '1543'), STONE, 1, .9); lay(2, 3, ('97 ', '7651', '431 '), STONE, 1, .9)
    for i, j, c in ((-11, 2, 'b'), (-10, 3, 'c'), (-9, 3, 'a'), (-6, 6, 'b'), (-5, 6, 'c'), (-4, 6, 'a'), (6, 6, 'b'), (7, 6, 'c'), (12, 2, 'c'), (11, 3, 'b'), (0, 6, 'b'), (1, 6, 'a')): s.put(x + i, y + j, int(c, 16), int(c, 16), SNOW, .8)      # drifted against them
    # a log to sit on: bark, the stump of a branch, rings at the sawn end, the snow brushed off where one sits
    g = np.random.default_rng(12); bark, up = wobble(g, 30, 2.4), wobble(g, 30, 5)
    for i in range(-13, 9):
        n = i + 13; top = y - 6.4 + .9 * (n / 21.) - .5 * up[n]; low = y - 1.6 + (n < 2) * -.6
        for yy in range(int(round(top)), int(round(low)) + 1):
            v = (yy - top) / (low - top); q = 6.2 - 4.4 * v + (bark[(n + yy * 3) % 30] > .72) * 1.5 - (bark[(n * 2 + yy) % 30] < .25) * 1.6; s.hue = 1 if bark[n] > .5 else 0; s.put(x - 39 + i, yy, q, q + .5, WOOD, .6 - .4 * v); s.hue = 0
        if n < 9 or n == 12:
            for q in range(1 + (up[n] > .45) + (up[n] > .8)): s.put(x - 39 + i, top - q, 11 + q, 11 + q, SNOW, .9)
    for k in range(3): s.put(x - 46 + k * .5, y - 8 - k, 4, 5.4, WOOD, .5)
    s.put(x - 45, y - 11, 12, 12, SNOW, .9)
    for dy in range(-3, 3):
        for dx in range(-2, 3):
            d = math.hypot(dx * 1.25, dy + .5)
            if d < 2.9: s.put(x - 29.4 + dx, y - 3.6 + dy, (6.8, 4.8, 7.4, 3.2)[min(3, int(d + .3))], (7.4, 5.2, 8, 3.4)[min(3, int(d + .3))], WOOD, .8)


def boat(s, x=690, y=331, n=51):
    """Pulled ashore in October and turned over on two logs, seen from the side: one quiet lens. The keel is a single flat arc, the stern
    is cut blunt, the planks follow the arc and meet at the bow, the gunwale is straight. Half of it lies under snow."""
    r = np.random.default_rng(21); rag, lump, wear = wobble(r, n + 1, 6.5), wobble(r, n + 1, 15), wobble(r, n + 1, 12)
    keel = lambda e: y - 11.6 * (1 - .24 * ((.42 - e) / .42) ** 2 if e < .42 else 1 - .90 * ((e - .42) / .58) ** 2.2)
    for i in range(1, n + 1):                                                               # the dark it keeps under itself, and its shadow on the snow
        for q in (1, 2): s.put(x + i, y + q, (3.6, 6.)[q - 1], (3.2, 5.6)[q - 1], SNOW, .1)
    for i in range(n + 1):
        e = i / n; top, foot = int(round(keel(e))) + (2, 1)[i] * 1 if i < 2 else int(round(keel(e))), y; laps = [int(round(keel(e) + (foot - keel(e)) * q)) for q in (.52, .77)]
        for yy in range(top, foot + 1):
            q = (6.0, 5.4, 4.7)[sum(yy > l for l in laps)] - .5 * (wear[i] < .35); m = RED
            if yy in laps and foot - top > 3: q -= 2.0                                      # each plank throws a thin shadow on the next
            if yy == top: q -= 1.6                                                          # the keel
            if i < 2: q = 3.4                                                               # the stern board, turned away
            if yy == foot: q, m = 7.6 - 1.4 * e, WOOD                                       # the gunwale: one straight pale line
            s.hue = 1 if m == WOOD else 0; s.put(x + i, yy, q - .6 * e, q + .8 * e, m, .45)
    for i in range(1, int(n * .80)):                                                        # the load: thick on the back, thin to both ends, its lower edge as it broke off
        e = i / n; end = min(1., (i + .6) / 5., (n * .80 - i) / 9.) ** .7; top = int(round(keel(e) - 1.7 * end)); low = int(round(keel(e) + (1.5 + 3.0 * rag[i] + 1.0 * lump[i]) * end))
        for yy in range(top, low + 1): v = (yy - top) / (low - top + 1.); q = 12.6 if v < .30 else 11. if v < .62 else 9.; q = 7.4 if yy == low and low - top > 3 else q; s.put(x + i, yy, q, q, SNOW, .9 - .5 * v)
    s.hue = 0; mound(s, x + 1, y + 3, 11, 3.4, 11, 3); mound(s, x + 20, y + 3, 12, 1.8, 11, 5); mound(s, x + 37, y + 3, 10, 2.6, 11, 9); mound(s, x + n + 2, y + 3, 9, 2.4, 11, 7)      # settled into the snow; on two logs it stood there like a car


# Where reed stands: x, foot, stalks, height, seed. Each clump has one foot, in a small drift of its own.
REED = ((345, 326, 7, 15, 2), (748, 344, 8, 22, 12), (854, 357, 8, 24, 3), (921, 397, 10, 46, 6), (24, 331, 7, 16, 8))


def tufts(s):
    """The drifts the reed stands in; they have to lie there before the ice looks at what it mirrors."""
    for x, y, n, tall, seed in REED: mound(s, x + 1, y + 2, 5 + n * 1.1 + tall * .10, 3.4 + tall * .05, 10.4, 400 + seed); mound(s, x - 7 - tall * .1, y + 2.6, 5 + tall * .08, 1.6, 10., 420 + seed)


def reeds(s, spots):
    """Dead reed at the edge of the ice; it carries the wind for the whole picture. A loose tuft that the wind has combed to one side: every
    stalk one cell wide and of its own height, one broken over to the lee, a few heads. The foot is lost in the drift."""
    out = []
    for x, y, n, tall, seed in spots:
        r = np.random.default_rng(seed); high = np.linspace(.34, 1.1, n)[r.permutation(n)] * tall; order = np.argsort(high)
        heads = set(order[[-1, -3] if n < 9 else [-1, -3, -4]].tolist()); mid = [k for k in range(n // 2, n) if k not in heads and high[k] > tall * .45]; broken = set(mid[-1:])
        at_ = np.cumsum(r.choice([2, 2, 3], n)).astype(float); at_ -= np.round(at_.mean())      # always air between two stalks
        for k in range(n):
            lean = .08 + .17 * k / n; out.append([int(round(x + at_[k])), int(y - 1 - (abs(at_[k]) < n * .7)), int(max(4, high[k])), round(float(lean), 2), int(k in heads), round(float(1.2 + k * .16), 2), int(k in broken)])
    return out


# ───────────────────────── the ice
def landing(s):
    """Where the jetty comes ashore: heads of the cross beams under its boards, one post in the shade, a flat stone under the last beam,
    and the bank's snow blown in below."""
    r = np.random.default_rng(9); lump, fine = wobble(r, 80, 8.), wobble(r, 80, 3.)
    under = lambda x: float(np.interp(x, (556, 564, 572, 580, 588, 596, 604, 612), (343.6, 341.8, 340., 338.3, 336.6, 335., 334., 333.4)))      # the lower edge of the boards
    for i in range(75):                                        # the bank runs on under the wood: in its shade first, then out into the light
        x = 561 + i; top = under(x) + 1; low = float(np.interp(x, (561, 568, 580, 592, 606, 620, 635), (343.5, 345.4, 346.2, 346., 344.4, 342., 339.))) + 1.5 * (lump[i] - .5) + (fine[i] > .7); out = min(1., max(0., (x - 596) / 12.))
        for y in range(int(round(top)), int(round(low)) + 1):
            if s.at(x, y) == SNOW and x > 604 or x < 566 and s.at(x, y) == WOOD: continue
            v = (y - top) / max(1., low - top); shade = (3.4 + 3.6 * min(1., v * 1.5)) * (1 - out) + (10.2 - 3. * v) * out; q = shade - 1.2 * (y == int(round(low))); s.put(x, y, q - .5, q + .5, SNOW, .4)
    for x in range(566, 602):                                  # the long beam they all lie on, a thin line of light on its back
        y = round(under(x)); s.hue = 0; s.put(x, y, .6, .6, WOOD, .1); s.put(x, y + 1, 3.6 + (fine[x - 560] > .6), 3., WOOD, .4); s.put(x, y + 2, 1.6, 1.4, WOOD, .2)
    for y in range(341, 348):                                  # the post, driven in where the ice begins
        for i in range(4): q = (3.8, 3., 2., 1.2)[i] - (y < 343) * 1.2; s.hue = 1; s.put(573 + i, y, q, q, WOOD, .3)
    s.hue = 0
    for i, q in enumerate((6, 8, 9, 9, 8, 7, 5)): s.put(571 + i, 346, q, q, SNOW, .5) if i in (2, 3) else None; s.put(571 + i, 347, q - (i in (2, 3)), q - (i in (2, 3)), SNOW, .5); s.put(571 + i, 348, q - 2, q - 2, SNOW, .3)
    for x, y, w_, hue in ((565, 341, 4, 0), (582, 338, 4, 2), (592, 336, 3, 1)):      # heads of the cross beams, sawn, each its own colour
        for j in range(4):
            for i in range(w_): q = 6.6 - j * 1.0 - (i == w_ - 1) * 1.6 + ((i, j) == (1, 1)) * -2.4; s.hue = hue; s.put(x + i, y + j, *( (.6, .6) if j == 3 else (q, q)), WOOD, .7 - .15 * j)
    s.hue = 0
    for j, row in enumerate((' 8766    ', '78766554 ', '466544332', ' 4433222 ')):
        for i, c in enumerate(row):
            if c != ' ': q = int(c, 16); s.put(589 + i, 339 + j, q, q, STONE, .6)
    for x, y, q in ((595, 339, 9), (596, 339, 10), (597, 340, 9), (587, 342, 7), (588, 342, 8), (598, 342, 8), (599, 342, 7)): s.put(x, y, q, q, SNOW, .6)
    mound(s, 609, 337, 10, 4., 10.6, 131)                     # and over the last board lies snow


def tongue(s, free, x0, x1, y, high, lean=0., seed=1, tone=8., peak=.22):
    """Drifted snow lying flat on the ice: two or three lobes, one over the other, heavy where the wind comes from, frayed in its lee."""
    r = np.random.default_rng(seed); n = int(x1 - x0); cover = np.zeros((H, W), bool); thin = np.zeros((H, W), bool)
    for a, b, up, big in ((0, .66, -.10, 1.), (.16, .86, .34, .80), (.40, 1., -.02, .52)):
        m = int(n * (b - a)); edge, edge2 = wobble(r, m + 1, max(4., m / 9.)), wobble(r, m + 1, max(3., m / 14.))
        for i in range(m + 1):
            u = i / m; body = math.sin(math.pi * .5 * min(1, u / peak)) ** .7 if u < peak else (1 - (u - peak) / (1 - peak)) ** .75; X = int(round(x0 + n * a + i)); mid = y + lean * (n * a + i) + up * high; h_ = high * big * body
            t, l = int(round(mid - h_ * (.34 + .30 * edge[i]))), int(round(mid + h_ * (.24 + .52 * edge2[i])))
            if 0 <= X < W and h_ > .5:
                cover[max(0, t):l + 1, X] = True; k = int(round(1 + high * .22 * edge[i])); thin[max(0, t - (edge2[i] > .5)):l + 1 + k, max(0, X - 2):X + 5] = True
    cover &= free; thin &= free & ~cover; r2 = wobble(r, W, 9.); r3 = wobble(r, W, 17.)
    for X in range(max(0, int(x0)), min(W, int(x1) + 8)):
        col = np.nonzero(cover[:, X])[0]; u = (X - x0) / n
        if len(col):
            t, l = col.min(), col.max(); d = max(1., l - t + 1.)
            for Y in col: v = (Y - t) / d; q = tone + (1.7 if Y == t and u < .7 and l > t else 0) - (1.3 if v > .30 + .35 * r2[X] else 0) - (1.3 if v > .72 + .2 * r3[X] else 0) - 1.3 * (u + .05 * (Y - t) + .22 * r2[X] > .84); s.put(X, Y, q, q, SNOW, .55 - .3 * v)
        for Y in np.nonzero(thin[:, X])[0]:
            if s.m[Y, X] == SKY: s.a[Y, X] = max(s.a[Y, X], 5 if r2[X] > .45 else 4)      # a breath of snow, the ice shows through


def crack(s, water, line, seed, tone):
    """A crack runs straight, kinks, and runs on. Clear ice has depth: near by a pale wall hangs below its edge."""
    r = np.random.default_rng(seed)
    for (x0, y0), (x1, y1) in zip(line, line[1:]):
        n = max(2, int(max(abs(x1 - x0), abs(y1 - y0)))); fade = wobble(r, n + 1, 19.)
        for i in range(n + 1):
            u = i / n; X, Y = int(round(x0 + (x1 - x0) * u)), int(round(y0 + (y1 - y0) * u)); near = (Y - 299) / 100.
            if not (0 <= X < W and 0 <= Y < H and water[Y, X]): continue
            s.a[Y, X] = max(s.a[Y, X], round(tone - 1.4 * (fade[i] < .30)))
            for d in range(1, 1 + int(near * 3.4 * fade[i])):
                if Y + d < H and water[Y + d, X] and s.a[Y + d, X] < 4: s.a[Y + d, X] = max(3, round(tone - 2.6 - d * .9))


def ice(s, layer):
    """Black ice, frozen without wind. Everything on it lies where it was put: drifts from the shore and the jetty, three long
    cracks, a few bubbles near by. The mirror in it is drawn too: wood and snow in three quiet tones, only light keeps its colour."""
    free = s.m == SKY; free[:SHORE + 1] = False; swept = free & bared(s.feet); was = free.copy(); free &= ~swept
    for x0, x1, y, high, seed in ((58, 176, 343, 2.4, 11), (214, 318, 332, 1.9, 12), (352, 432, 330, 2., 13)): tongue(s, free, x0, x1, y, high, 0., seed, 6.2)      # far out only thin ones
    for x0, x1, y, high, lean, seed in ((618, 676, 340, 4.5, .03, 1), (690, 806, 345, 5., .04, 2), (790, 940, 355, 7., .03, 3), (752, 846, 372, 5., .02, 4), (478, 578, 360, 4., .02, 5), (392, 540, 383, 8., .02, 6), (262, 470, 410, 14., .02, 7), (712, 930, 416, 13., -.01, 8)): tongue(s, free, x0, x1, y, high, lean, seed)
    spots, many = label(was & (s.m == SNOW)); size = np.bincount(spots.ravel())      # what the wind left of a drift is a drift or nothing
    for axis, foot, w_, z, _ in s.feet:
        l = max(0, int(axis(foot) - z * 2)); part = spots[:, l:int(axis(foot) + z * 2)]; gone = (part > 0) & (size[part] < 34); s.m[:, l:l + part.shape[1]][gone] = SKY; s.a[:, l:l + part.shape[1]][gone] = 0; s.b[:, l:l + part.shape[1]][gone] = 0
    free |= swept
    src = np.zeros((H, W), np.int32); water = free & (s.m == SKY); x = np.arange(W); low = at(BANK_LOW, x) + 2.2; brow = at(BANK_TOP, x)
    even = np.clip(np.minimum(x - 676, 756 - x) / 12., 0, 1); low = low * (1 - even) + low[690:742].mean() * even      # the boat lies level, so does its mirror
    foot = np.array([rows.max() if len(rows := np.nonzero(layer[:, i])[0]) else -1 for i in range(W)])
    for axis, low_, w_, z, _ in s.feet:                        # beside a post the boards end as they do left and right of it
        l, m = max(0, int(axis(low_) - w_ * .5) - 3), min(W - 1, int(axis(low_) + w_ * .5) + 3); foot[l:m + 1] = np.round(np.linspace(foot[l], foot[m], m - l + 1))
    for y, i in zip(*np.nonzero(water)):
        up = 2 * SHORE - y if i < 326 or y < brow[i] else int(2 * low[i] - y)
        if foot[i] > 0 and 0 < y - foot[i] < 4: src[y, i] = foot[i] - (y - foot[i]) // 2; continue      # right under the wood there is only its own dark
        if foot[i] > 0 and y > foot[i]:
            j = int(2 * (299 + (i - 754) * -.2004 * 1.155) - y + 1)
            if j >= 0 and layer[j, i]: src[y, i] = j; continue
            up -= int((y - foot[i]) * .10 * min(1, max(0, (596 - i) / 70)))      # towards the shore it becomes the shore's own mirror
        src[y, i] = max(0, up)
    for y, i in zip(*np.nonzero(water)):                       # hills, far wood and sky are mirrored at the far shore
        j = src[y, i]
        if s.m[j, i] in (HAZE, SKY) and not layer[j, i]:
            f = max(0, 2 * SHORE - y); src[y, i] = f if s.m[f, i] in (HAZE, SKY) else j
        while src[y, i] > 0 and water[src[y, i], i]: src[y, i] -= 1                                      # a mirror never shows itself
    # The ice froze in plates that do not lie quite level: along one plate the mirror is whole, at its edge it jumps by a cell or two.
    r = np.random.default_rng(23); shift = np.zeros((H, W), int); seam = np.zeros((H, W), bool); y = SHORE + 1
    while y < H:
        k = (y - 299) / 100.; n = 1 + int(k * 2.4 * r.random() + .35); run = wobble(r, W, 46 + 90 * k); skip = wobble(r, W, 30 + 60 * k); shift[y:y + n] = np.round((run - .5) * 7.5 * k * np.clip((x - 330) / 160., .0, 1)); seam[y] = (skip > .70) & (x > 330) & (k > .3); y += n
    X = np.clip(x[None] + shift, 0, W - 1); Y = np.arange(H)[:, None]; X = np.where(water[Y, X], X, x[None]); J = src[Y, X]; m_, w_ = s.m[J, X], s.w[J, X]; own = np.isin(m_, (HAZE, SKY)) & ~layer[J, X]
    red = water & (m_ == RED) & (X > 690) & (Y < 368); red = binary_dilation(binary_erosion(binary_dilation(red, np.ones((2, 4))), np.ones((2, 5))), np.ones((1, 4))) & water & (m_ == RED)
    glow_ = gaussian_filter(np.where(m_ == GLOW, 4. + s.a[J, X] * .45, np.where((w_ > 1.2) & np.isin(m_, (WOOD, STONE)), 1.6 + w_ * .45, 0.)) * water, (.9, 1.5)); lit = np.where(glow_ > 5.2, 7, np.where(glow_ > 2.7, 6, np.where(glow_ > 1.25, 5, 0))); lit = settle(lit, water & ~red, (3, 5), 2)
    spots, many = label(lit > 0); size = np.bincount(spots.ravel()); lit = np.where((size[spots] > 60) & (Y > 356), lit, 0); light = lit > 0
    tone = np.where(np.isin(m_, (SNOW,)), (s.a[J, X] + s.b[J, X]) / 2., 1.); solid = water & ~own; near = gaussian_filter(solid.astype(float), (1.1, 4.)); soft = gaussian_filter(np.where(solid, tone, 0.), (1.1, 4.)) / np.maximum(near, .02)
    q = np.where(soft < 3.4, 1, np.where(soft < 6.6, 2, 3)); q = settle(q, solid, (3, 11), 3)
    for k in (1, 2, 3):                                        # no crumbs: a patch too small to mean anything joins what lies round it
        spots, many = label((q == k) & solid); size = np.bincount(spots.ravel()); q[(spots > 0) & (size[spots] < 170)] = 2
    told = np.where(red, 0, np.where(light, lit, np.where(solid, q, 0))); told[seam & light] = np.maximum(1, told - 2)[seam & light]; told[seam & light & (told < 5)] = 1
    for axis, foot_, w_, z, _ in s.feet:                       # the posts get a mirror of their own (standing), so they are taken out of this one
        l, k = int(axis(foot_) - w_ * .8) - 3, int(axis(foot_) + w_ * .8) + 3
        for y in range(int(foot_), H):
            if 0 < l and k < W and 0 < told[y, l] < 4: row = told[y, l:k]; row[(row > 0) & (row < 4) & water[y, l:k]] = told[y, l]
    s.b[water] = told[water]; s.p[water] = (shift + 128)[water]; src = np.where(water, np.take_along_axis(src, X, 1), 0)
    standing(s, water, s.feet)
    for line, seed, tone_ in ((((452, 374), (505, 372), (548, 367), (590, 368), (648, 360), (700, 361), (742, 356), (800, 358)), 1, 7), (((648, 360), (664, 354), (700, 351)), 2, 6), (((590, 368), (612, 373), (640, 374)), 3, 6),
                              (((596, 420), (618, 408), (662, 404), (694, 393), (748, 391), (790, 382), (868, 379), (960, 372)), 4, 7), (((662, 404), (692, 408), (704, 420)), 5, 7), (((618, 408), (580, 403), (560, 395), (522, 394)), 6, 7), (((748, 391), (772, 397), (820, 399)), 7, 6),
                              (((60, 337), (128, 331), (170, 330), (232, 324), (300, 323)), 8, 5), (((170, 330), (196, 333), (250, 333)), 9, 4)): crack(s, water, line, seed, tone_)
    s.a[water & (told > 5)] = 0                                 # where a window stands in it, nothing else shows
    # bubbles, caught on their way up: flat pale coins, one below the other
    for bx, by, n in ((640, 414, 3), (651, 411, 2), (633, 409, 1), (662, 416, 3), (676, 408, 1), (560, 408, 2), (571, 412, 2), (549, 414, 1), (604, 396, 1), (668, 403, 1)):
        for k in range(n):
            wide = 4 - k - (by < 410); cx, cy = bx + (k % 2), by + k * 2
            for i in range(max(1, wide)):
                if cy < H and water[cy, cx + i]: s.a[cy, cx + i] = 9 - k if 0 < i < wide - 1 or wide < 3 else 7 - k
    s.m[water] = ICE
    return src


def build():
    s = Sheet(); far(s); trees = wood(s)
    small = [(436, 306, 9), (510, 311, 10), (845, 330, 12), (932, 336, 14)]
    front = [(816, 322, 26), (900, 326, 24), (470, 306, 22)]
    # trees that stand in the snow in front of the wood must be drawn after the snow
    bank = ground(s, [t for t in trees if t[1] > 295] + small)
    r = np.random.default_rng(29)
    for cx, base, tall, half, snow in ((470, 306, 118, 22, 1.15), (541, 300, 172, 24, 1.0)): tall_one(s, r, cx, base, tall, half, snow=snow)
    for k, (x, y, rx, ry) in enumerate(((455, 309, 27, 3.4), (489, 308, 11, 3), (536, 303, 22, 3.6), (404, 313, 15, 6), (388, 315, 8, 3), (741, 301, 22, 5))): mound(s, x, y, rx, ry, 11, 60 + k)
    thicket(s); cabin(s); s.tops = []
    run_ = []                                                                      # the rail of the porch and the woodpile: the upper edge of what already lies there
    for x in range(600, 716):
        y = next((y for y in range(282, 289) if s.m[y, x] == SNOW and s.m[y - 1, x] != SNOW), None)
        if run_ and (y is None or abs(y - run_[-1][1]) > 2): s.tops += [[run_[0][0], [q for _, q in run_], 2]] * (len(run_) > 4); run_ = []
        if y is not None: run_.append((x, y))
    for k, (x, y, rx, ry) in enumerate(((598, 301, 15, 5), (724, 303, 23, 5.5), (704, 305, 9, 2.4))): mound(s, x, y, rx, ry, 11, 80 + k)
    warmth(s, bank)
    nook(s)
    for cx, base, tall, half, snow in ((816, 322, 158, 26, 1.1), (900, 326, 118, 24, 1.2)): tall_one(s, r, cx, base, tall, half, snow=snow)
    young(s)
    for k, (x, y, rx, ry) in enumerate(((812, 325, 24, 3.6), (846, 331, 10, 3), (899, 330, 27, 5), (941, 337, 17, 4), (512, 314, 11, 2.4), (437, 309, 9, 2.4))): mound(s, x, y, rx, ry, 11, 90 + k)
    hearth(s); mound(s, 722, 326, 40, 8.5, 10.4, 97); old_ = s.m.copy(), s.a.copy(); boat(s)
    load = [(x, next((y for y in range(300, 332) if s.m[y, x] == SNOW and (old_[0][y, x] != SNOW or old_[1][y, x] != s.a[y, x])), None)) for x in range(692, 730)]; load = [q for q in load if q[1]]; s.tops.append([load[0][0], [y for _, y in load], 4])
    layer, posts, far_posts = jetty(s)
    lamps = (605, 626, 668, 687)                                                   # the porch cable (cords.js) runs behind the lip of the snow; only its small lamps look out below
    s.front += [[y, x, x] for x, low in s.eave.items() for y in range(low - 5, low + (1 if min(abs(x - l) for l in lamps) < 3 else 5))]
    for k, (x, y, rx, ry) in enumerate(((612, 334, 17, 5.2), (627, 337, 13, 3.2), (597, 332, 10, 2.6))): mound(s, x, y, rx, ry, 11, 120 + k)      # the drift where the jetty meets the bank
    landing(s); tufts(s)
    src = ice(s, layer)
    return s, src, posts, far_posts


# ───────────────────────── what the page needs to know
def prints():
    """Two feet, from the far end of the jetty to the door."""
    path = [deck(u, WIDE * (.47 + .07 * math.sin(u * 1.1))) for u in np.arange(-2.2, 12.9, .02)]
    path = [(x, y, z) for x, y, z in path] + [(612, 325, 30), (623, 319, 24), (634, 311, 19), (643, 304, 15), (648, 299, 13)]
    out, side, gone, prev = [], 1, 99., None
    for (x0, y0, z0), (x1, y1, z1) in zip(path, path[1:]):
        n = max(1, int(math.hypot(x1 - x0, y1 - y0)))
        for q in range(n):
            u = q / n; x, y, z = x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, z0 + (z1 - z0) * u
            if prev: gone += math.hypot(x - prev[0], (y - prev[1])) / max(6, z)
            prev = (x, y)
            if gone < .27 or y > H - 24: continue
            gone = 0; ln, hh = max(2, round(z * .085)), max(1, round(z * .036)); oy = side * z * .030; ox = side * z * .03; side = -side; cells = {}
            for j in range(hh):
                for i in range(ln):
                    if hh > 1 and ((j == 0 and i == ln - 1) or (j == hh - 1 and i == 0)) and ln > 2: continue
                    cells[(int(x + ox) + i, int(y + oy) + j)] = -6 if j == 0 else -4
            for i in range(ln): cells.setdefault((int(x + ox) + i, int(y + oy) + hh), 3)
            out.append([[a, b, v] for (a, b), v in cells.items()])
    return out


def pads():
    r = np.random.default_rng(77); out = []
    for cx, base, tall, half in ((470, 306, 118, 22), (541, 300, 172, 24), (632, 296, 219, 29), (684, 299, 186, 20), (710, 300, 171, 19), (776, 303, 258, 45), (816, 322, 158, 26), (900, 326, 118, 24)):
        for _ in range(3):
            u = r.uniform(.22, .72); side = r.choice([-1, 1]) * r.uniform(.45, .9); out.append([int(cx + side * half * (1 - u) ** .92), int(base - tall * u + half * .15), base + 2])
    return out


def export():
    import json
    here = Path(__file__).parent; s, src, posts, far_posts = build()
    sheet = np.zeros((H * 2, W, 3), np.uint8)
    sheet[:H, :, 0] = s.a * 17; sheet[:H, :, 1] = s.b * 17; sheet[:H, :, 2] = np.clip(np.round(s.w * 4) * 7, 0, 255)
    sheet[H:, :, 0] = s.m.astype(int) * 10 + s.v * ((s.m != ICE) & (s.m != SKY) & (s.m != GLOW)) + (src > 255) * 100; rel = np.round(np.clip(s.r, 0, 1) * 15) * 16 + s.p; rel[(s.m == ICE) | (s.m == SKY) | (s.m == GLOW)] = 0; rel[s.m == ICE] = s.p[s.m == ICE]; sheet[H:, :, 1] = rel; sheet[H:, :, 2] = np.where(s.m == ICE, src & 255, np.where((s.m == SKY) | (s.m == GLOW), 0, s.t))
    Image.fromarray(sheet).save(here / 'art.png', optimize=True)
    data = dict(prints=prints()[14:], posts=posts, pads=pads(), reeds=reeds(s, REED), den=[608, 315], log=[529, 303], boat=[712, 316], cat=[680, 279], ties=s.ties, front=s.front, tops=s.tops)
    dump = lambda v: json.dumps(v, separators=(',', ':'), default=lambda o: o.item() if hasattr(o, 'item') else o)
    (here / 'data.js').write_text('/* made by scene.py */\nconst PLACE = ' + dump(data) + '\n', encoding='utf-8')
    print('art.png', (here / 'art.png').stat().st_size // 1024, 'KB', len(data['prints']), 'prints', posts)
    return s, src


if __name__ == '__main__': export()
