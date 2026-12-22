/* ───────────────────────── what one cell looks like ───────────────────────── */
const SCENE_F = `#version 300 es
  precision highp float; precision highp int;
  uniform sampler2D uA, uB, uLut, uNoise, uSheet, uWind; uniform float uTop; uniform vec4 uBank[10], uSlot[10]; uniform ivec2 uGrid, uOrg;
  uniform float uTime, uSky, uLoad, uWork, uLamp, uFire, uDark, uDay, uBuild, uSide, uShine, uGloom, uCloud, uTrain, uPass, uVillage, uGust, uThick;
  uniform sampler2D uEasel; uniform int uEaselTop;      // the painting while it is made, and the height of its first row
  uniform float uHomes;      // how many windows of the village are lit
  uniform vec3 uAir[6], uAura, uGround; uniform vec4 uWords; uniform float uMist, uPale, uPace; uniform int uLit; uniform vec4 uLuna, uSun, uBulb[25], uGlow[25], uPuff[16];
  out vec4 o;
  const int SNOW = 0, NEEDLE = 1, WOOD = 2, STONE = 3, FUR = 4, RED = 5, GLOW = 6, ICE = 7, SKY = 8, HAZE = 9;
  // Late at night the house goes to bed, one light after another: the gable, the kitchen, the hall. The star on the porch stays,
  // and the big window burns for as long as Hermes is at work.
  uniform vec4 uRooms;      // how bright: kitchen, hall, big window, gable
  uniform vec4 uShade[2];      // what stands beside the fire, seen from it: how far along, how far up or down, half its height, whether it is there
  float burning(float x) { return x < 600. || x > 730. ? 1. : x < 636. ? uRooms.x : x < 648. ? 1. : x < 660. ? uRooms.y : x < 690. ? uRooms.z : uRooms.w; }
  float hash(vec2 p) { uvec2 v = uvec2(ivec2(floor(p * 16.) + 40000.)); uint n = v.x * 1597334677u ^ v.y * 3812015801u; n = (n ^ (n >> 15)) * 2246822519u; n = (n ^ (n >> 13)) * 3266489917u; return float((n ^ (n >> 16)) >> 8) / 16777216.; }
  float n1(vec2 p) { return textureLod(uNoise, p, 0.).r; }      // a fixed level: no derivatives, so loops need not be unrolled
  float n2(vec2 p) { return textureLod(uNoise, p, 0.).g; }
  vec3 paint(int mat, float q, float w) { return texelFetch(uLut, ivec2(clamp(int(q + .5), 0, 14) + 15 * clamp(int(w), 0, 8), mat), 0).rgb; }
  float lum(vec3 c) { return dot(c, vec3(.3, .59, .11)); }

  // Curtains hanging from a wandering hem, with rays that bunch where the cloth folds: the idea is
  // Adolanium's, from Borealis (MIT). Here every column is one stroke and there are six greens.
  float high(float y) { return 300. - (300. - y) * 300. / (300. - uTop); }      // a tall window has more sky, not an empty one

  // Curtains: one long wavering hem, bright and almost sharp. Above it the light thins out evenly, and only the threads of the
  // cloth, one or two cells wide, reach up by different amounts. Peaks would read as a mountain range.
  // The cloth stays where it is: its threads gather and let go in place, nothing wanders across the sky.
  float thread(float x, float k, float t) { float a = hash(vec2(floor(x / 3.4 + 1.6 * n1(vec2(x * .031, k * .3))), 41. + k)), b = n1(vec2(x * .060, .13 + k * .37 + t * .0050)), c = n1(vec2(x * .011, .37 + k * .21 - t * .0032)); return a * .16 + b * .44 + c * .40; }
  vec4 aurora(vec2 m) {
    float t = uSky, y = high(m.y); vec3 c = vec3(0.); float body = 0., most = 0.;
    for (int i = 0; i < 3; i++) {
      float k = float(i), strength = i == 0 ? mix(.62, 1., smoothstep(.04, .45, uLoad)) : smoothstep(.22 * k, .30 + .28 * k, uLoad) * (.84 - .16 * k); if (strength < .01) continue;
      float s0 = m.x * .0027 + k * .37, u = s0 + .30 * (n1(vec2(m.x * .00052 + k * .23, t * .0023 + k * .41)) - .5) + .09 * (n1(vec2(m.x * .0019, .5 - t * .0044 + k * .33)) - .5);      // the cloth is drawn together here and let go there
      float hem = 214. - 44. * k + 56. * (n1(vec2(u * .30, .13 + k * .31 + t * .0017)) - .5) + 17. * (n1(vec2(u * .95, .70 + k * .2 - t * .0041)) - .5), up = hem - y; if (up < -2.) continue;
      float slope = n1(vec2(u * .30 + .006, .13 + k * .31 + t * .0017)) - n1(vec2(u * .30 - .006, .13 + k * .31 + t * .0017)), fold = smoothstep(.010, .060, abs(slope));      // where the hem climbs, we look along the cloth
      float here = smoothstep(.22, .70, .5 * n1(vec2(s0 * .15 + t * .0010, .83 + k * .2 + t * .0013)) + .5 * n1(vec2(s0 * .19 - t * .0012, .19 + k * .27 + t * .0017)));                     // light and dark places cross each other, so neither direction wins
      float runs = 0.; for (int q = 0; q < 2; q++) { float T = 19. + 8. * float(q), n = t / T + k * .39 + float(q) * .5, id = floor(n), w = fract(n), at = 120. + 720. * hash(vec2(id, 7. + k + float(q))); runs += exp(-pow(abs((m.x - at) / mix(34., 74., w)), 2.)) * pow(abs(sin(3.14159 * w)), 2.); }      // now and then a place brightens, opens and fades where it is
      float x = m.x + 34. * (n1(vec2(m.x * .0030 + k * .2, t * .0016 + k * .3)) - .5), th = thread(x, k, t);      // folds close here and open there
      // Towards its end the cloth hangs lower and lets go thread by thread; cut off at one height all at once it would stand there like a wall.
      float end_ = smoothstep(.0, .80, here), strand = .6 * hash(vec2(floor(x / 3.), 57. + k)) + .4 * hash(vec2(floor(x / 11.), 23. + k)); here *= smoothstep(.0, .34, here - .30 * strand * (1. - end_));
      float tall = mix(30., 74., uLoad) * (.94 + .22 * fold + .30 * runs) * mix(.26, 1., end_); float glow = max(here, runs * .55) * (1. + .75 * runs) * strength;
      float a = smoothstep(-1.5, mix(2.5, 17., smoothstep(.42, .70, n1(vec2(m.x * .0042 + k * .31, .61 + t * .0019)))), up) * exp(-max(up, 0.) / tall * 1.9) * mix(.62, 1.05, fold) * (.80 + .40 * th) * glow; a += (th - .5) * .20 * smoothstep(3., 16., up) * smoothstep(.02, .16, a);
      // with the load single rays grow out of the cloth, and high up the thin air glows violet, now and then deep red
      float col = hash(vec2(floor(x / 2.), 71. + k)), ray = smoothstep(.54, .73, th + (col - .5) * .16) * smoothstep(.12, .66, uLoad) * smoothstep(.10, .55, glow), reach = mix(46., 128., uLoad) * (.55 + .75 * th + .25 * runs) * mix(.45, 1., end_), z = (up / reach + (col - .5) * .12) * mix(.40, 1., smoothstep(.08, .42, uLoad));
      a = max(max(a, 0.), ray * .52 * smoothstep(.10, .45, z) * (1. - smoothstep(.70, 1.06, z)));
      float push = smoothstep(.45, .95, uLoad) * smoothstep(.55, 1., glow);
      vec3 tint = mix(vec3(.16, .66, .50), vec3(.24, .90, .58), uLoad); if (z > .34) tint = vec3(.17, .56, .60); if (z > .46) tint = vec3(.34, .38, .74); if (z > .57) tint = vec3(.56, .30, .78); if (z > .82 && col > .66) tint = vec3(.70, .16, .36);
      if (up > -.6 && up < .7 + step(.62, col) && push > .22 + .62 * col) { tint = vec3(.86, .40, .62); a = max(a, .20 + .22 * push); }      // a strong surge has a rosy hem, one or two cells, broken where it weakens
      if (a > most) { most = a; c = tint; } body += a;
    }
    if (uMist > .01) { vec2 w = (m - vec2(uOrg) - uWords.xy) / uWords.zw; body *= 1. - .46 * uMist * (1. - smoothstep(.7, 2.1, length(w))); }      // behind the words the light keeps low, before it falls into steps
    if (body < .02) return vec4(0.);
    float s = clamp(floor(min(body * 11., 5.4 + body * 4.) + mix(.45, .04 + .92 * n1(vec2(m.x * .085, .41 + t * .009)), (1. - smoothstep(1.2, 3.2, body * 11.)))), 0., 9.); if (s > 3.) s = 3. + 2. * floor((s - 3.) * .5);      // six tones
    return vec4(c, s / 11.);
  }

  vec3 clouds(vec2 m) {                                     // how thick, and which way it faces
    vec3 all = vec3(0.); ivec2 g = ivec2(floor(m));
    for (int i = 0; i < 10; i++) {
      ivec2 q = g - ivec2(uBank[i].xy); vec4 s = uSlot[i]; if (uBank[i].z < .02 || q.x < 0 || q.y < 0 || q.x >= int(s.z) || q.y >= int(s.w)) continue;
      vec3 a = texelFetch(uSheet, ivec2(s.xy) + q, 0).rgb; float th = clamp((a.r - .62 * (1. - uBank[i].z)) * mix(1.5, 1.12, uBank[i].z), 0., 1.) * uBank[i].w; all.yz = mix(all.yz, a.gb * 2. - 1.004, th); all.x += th * (1. - all.x);
    }
    return all;
  }

  vec3 sky(ivec2 m, bool mirror) {
    vec2 p = vec2(m); float wave = (n1(vec2(p.x * .0016 + 3., p.y * .006)) - .5) * 1.7;
    float t = clamp((high(p.y) + 26.) / 330., 0., .99999) * 5., s = clamp(floor(t * 6. + wave) / 6., 0., 4.999); int i = int(s);
    vec3 c = mix(uAir[i], uAir[i + 1], s - float(i));
    float shut = smoothstep(.12, .80, uThick), open_ = 1. - shut;      // thick snow falls out of a closed sky: its blue goes, its steps draw together, the sun is only a paler place
    if (shut > 0.) { vec3 lid = mix(uAir[2], uAir[4], .45 + .25 * t / 5.); lid = mix(vec3(dot(lid, vec3(.2126, .7152, .0722))) * mix(vec3(.80, .95, 1.30), vec3(.965, 1., 1.045), uDay), lid, .30); c = mix(c, lid, floor(shut * mix(.45, .86, uDay) * 10. + .5) / 10.); }
    if (uSun.z > .01) {                                     // the hour gathers round the sun
      vec2 d = (p - uSun.xy) / vec2(230., 92.); float g = exp(-dot(d, d)) * uSun.z * mix(.22, 1., open_); c = mix(c, uAura, max(0., floor(g * 9. + .5 + wave * .7)) / 9. * mix(.74, .42, smoothstep(3., 11., uSun.w)));
      float r = length(p - uSun.xy); if (!mirror && r < 6.4 && uSun.w > -1.2) c = mix(c, mix(vec3(1., .82, .55), vec3(1., .97, .86), smoothstep(-1., 6., uSun.w)), floor(open_ * 5. + .5) / 5.);
    }
    vec3 cv = clouds(p); float cl = cv.x * mix(1., .28, shut), moonlit = uLuna.w * (.5 - .5 * cos(uLuna.z * 6.28318));
    if (uDark > .02) {
      vec4 a = aurora(p); float power = mix(.62, 1.05, smoothstep(0., .8, uLoad)) * uDark * (1. - .62 * min(1., uThick)); c += a.rgb * a.a * power * (1. - c * .8);
      if (!mirror) {
        float band = exp(-pow(abs((high(p.y) - 150. + (p.x - 330.) * .36 + (n1(p * .004) - .5) * 60.) / 46.), 2.)) * (1. - moonlit * .8);      // the Milky Way, if the moon lets it
        float dust = floor(band * (.4 + n1(p * vec2(.011, .016)) * 1.5) * 2.4 + .1) / 2.4; c += vec3(.030, .040, .062) * dust * uDark * open_;
        float h = hash(p + 3.), faint = mix(.9972, .9905, band), low = (1. - smoothstep(180., 296., p.y));
        if (h > faint && cl < .16 && uThick < .7) {
          float size = hash(p + 17.), mag = size > .93 ? 1. : size > .6 ? .55 : .26, tw = size > .80 ? .62 + .38 * sin(uTime * (.5 + h * 40. - 39.) + h * 9e3) : 1.;
          vec3 tint = fract(size * 57.) > .82 ? vec3(1., .84, .66) : fract(size * 57.) < .3 ? vec3(.66, .80, 1.) : vec3(.88, .93, 1.);
          c += tint * mag * uDark * low * (1. - uThick * 1.3) * floor(tw * 4. + .5) / 4. * (1. - moonlit * (mag < .3 ? .75 : .2));
        }
      }
    }
    if (uLuna.w > .01) {
      vec2 d = p - floor(uLuna.xy); float r = length(d), R = 9.6, turn_ = uLuna.z * 6.28318, full = .5 - .5 * cos(turn_);
      float dusk = 1. - smoothstep(.55, .98, uDark), ring = (exp(-r / 12.) * 1.35 + exp(-r / 44.) * .34) * full * uLuna.w * mix(.35, 1., uDark) * (1. - .5 * dusk); c += vec3(.42, .56, .74) * floor(ring * 40. + .5) / 40. * .34;      // true circles: a wavering last ring reads as a crack in the sky
      if (r < R) { vec3 N = vec3(d / R, sqrt(max(0., 1. - r * r / (R * R)))), L = vec3(sin(turn_) * .97, sin(turn_) * -.24, -cos(turn_));
        float lit = dot(N, L), sea = max(max(1. - length((d - vec2(-3.1, -3.0)) / vec2(3.7, 2.5)), 1. - length((d - vec2(2.5, -3.3)) / vec2(2.5, 1.9))), max(1. - length((d - vec2(-4.9, 1.6)) / vec2(2.1, 3.2)), max(1. - length((d - vec2(4.3, .4)) / vec2(1.8, 2.3)), 1. - length((d - vec2(-1.4, 4.6)) / vec2(1.7, 1.2)))));      // its seas, where they lie on the real one
        bool mare = sea > .02 && r < R - 1.4; vec3 face = mare ? sea > .42 ? vec3(.77, .79, .78) : vec3(.86, .87, .83) : r > R - 1.5 ? vec3(.88, .89, .85) : vec3(.98, .96, .89);
        // in the dusk it is no lamp but a thin pale thing behind the blue: seas a tone off the sky, and the limb away from the sun dissolves
        float side_ = dot(d / R, (sin(turn_) < 0. ? -1. : 1.) * vec2(.97, -.24)), thin_ = mix(.12, .45, smoothstep(-1.10, .75, side_)) * smoothstep(-.10, .30, lit) * (1. - .54 * smoothstep(-.46, .66, sea + .5 * (n1(d * .021 + .3) - .5)));
        vec3 haze = mix(c, vec3(.80, .79, .84), floor(thin_ * 18. + .5) / 18.);
        c = mix(c, lit > .10 ? face : lit > -.02 ? max(c, face * .72) : lit > -.12 ? max(c, face * .40) : c * .82 + .012, mare ? uLuna.w * mix(.86, 1., uLuna.w) : min(1., uLuna.w * 1.25)); c = mix(c, haze, dusk); }      // a pale moon lets the sky through its seas, or it is a button      // the terminator is soft, there are hills in it
    }
    float th = floor(cl * 6. + .5) / 6.;
    if (th > 0.) {                                          // six near tones: thin places let the light through, thick ones keep it
      bool sunny = uSun.z > .01; vec2 to = sunny ? uSun.xy : uLuna.xy, way = normalize(to - p + vec2(.01, -30.)); float near = exp(-length((p - to) / vec2(250., 120.))) * (sunny ? uSun.z : moonlit);
      float face = floor(dot(-cv.yz, way) * 3. + .5) / 3.;
      vec3 thin = sunny ? mix(mix(uAir[5], vec3(1.), .30), uAura, .55 * (1. - smoothstep(6., 12., uSun.w))) : mix(mix(c, uAir[4], .42) + .012, vec3(.50, .60, .76), .55 * near), core = sunny ? mix(mix(uAir[2], uAir[4], .45), vec3(.80, .84, .90), .55 * smoothstep(4., 12., uSun.w)) : mix(c * .94, vec3(.15, .21, .34), .30 + .30 * near);
      vec3 cc = mix(thin, core, smoothstep(.20, .95, th)); cc = mix(cc, sunny ? mix(uAura, vec3(1.), .35) : mix(uAir[4], vec3(.62, .72, .86), near), clamp(face, 0., 1.) * (.18 + .62 * near)); cc *= 1. - .10 * clamp(-face, 0., 1.);
      if (uDay < .5) cc = max(cc, c * 1.05 + vec3(.012, .012, .016));      // no cloud is a hole in the sky
      bool disc = uLuna.w > .01 && length(p - floor(uLuna.xy)) < 9.6; c = mix(c, cc, th * mix(.46 + .40 * near, .80, uDay) * (disc ? .62 : 1.));      // the moon still shows through
    }
    return c;
  }

  uniform float uWho, uStill;      // 0 with a cup, 1 with an armful of wood, 2 with somebody small behind; and whether they stand at the glass
  float someone(vec2 p, float q) {
    float way = uPace, dx = (p.x - floor(uPass)) * way, bob = step(.5, fract(uPass * .20)), y = p.y - 270. - bob;
    if (uStill > .5) {      // stands in the right half of the window, seen from the side: hair, nose and chin above the bar, shoulder and arm below it; the cup is in the other half, now and then it goes up
      int r = int(p.y) - 269; float x = p.x - 676.; bool sip = sin(uTime * .55) > .72; if (r < 0 || r > 10) return q;
      float lo[11] = float[11](1., 0., -1., 0., 1., 0., 0., 0., 0., 0., 0.), hi[11] = float[11](3., 4., 4., 3., 3., 3., 4., 4., 4., 4., 4.);
      if (x >= lo[r] && x <= hi[r]) return min(q, r < 2 || x > 2.5 && r < 4 ? 1.2 : r < 5 ? 2.8 : 2.);
      if (sip ? r >= 2 && r < 4 && x >= -3. && x <= -2. : r >= 6 && r < 8 && x >= -5. && x <= -4.) return min(q, 6.4);      // the cup
      if (sip ? r >= 4 && r < 7 && x >= -3. + float(r - 4) && x < 0. : r >= 7 && r < 9 && x >= -4. && x < 0. && !(r == 7 && x < -3.)) return min(q, 2.);      // the arm
      return q;
    }
    float half_ = y < 0. ? -1. : y < 1. ? 1.2 : y < 4. ? 2.2 : y < 5. ? 1.2 : y < 6. ? 2.2 : 3.2; bool body = abs(dx) <= half_;
    if (uWho < .5) body = body || (y >= 7. && y < 8. && dx > 0. && dx < 5.6) || (y >= 5. && y < 8. && dx > 4.4 && dx < 6.6);
    else if (uWho < 1.5) { body = body || (y >= 5. && y < 9. && dx > 1. && dx < 7.6); if (y >= 5. && y < 9. && dx > 2.5 && dx < 7.6) return min(q, mod(floor(y) + floor(dx * .5 + .5), 2.) < .5 ? 6.6 : 2.4); }      // the sawn ends are paler
    else { float sx = dx + 9., sy = p.y - 273. - step(.5, fract(uPass * .28)), sh_ = sy < 0. ? -1. : sy < 1. ? .6 : sy < 2. ? 1.2 : sy < 5. ? 2.2 : sy < 6. ? 1.2 : 2.2; if (abs(sx) <= sh_) return min(q, sy < 2. ? 1.6 : sy < 5. ? 2.8 : 2.); }      // a cap with a bobble
    return body ? min(q, y < 1. ? 1.4 : y < 4. ? 2.8 : 2.) : q;
  }

  vec3 plain(ivec2 m, bool mirror) {
    ivec2 k = clamp(m, ivec2(0), ivec2(959, 419)); vec3 A = texelFetch(uA, k, 0).rgb * 255., B = texelFetch(uB, k, 0).rgb * 255.; int mat = m.y < 0 ? SKY : int(mod(B.r + .5, 100.)) / 10;
    vec2 p = vec2(m);
    if (mat == SKY) return sky(m, mirror);
    if (mat == ICE) return paint(ICE, 1., 0.);
    float a = A.r / 17., b = A.g / 17., rel = floor(B.g / 16.) / 15., w = A.b / 28., beat = 1. + .030 * sin(uTime * 2.1) * sin(uTime * 1.3 + 1.) + .015 * sin(uTime * 5.3 + sin(uTime * 3.1)), lamp = uLamp * beat * mix(1., 1.08, uWork);
    if ((p.x > 604. || p.x > 570. && mat == SNOW) && p.y > 262.) { float x = p.y > 292. ? p.x + 7. * hash(vec2(floor(p.y * .5), 3.)) - 3.5 : p.x < 666.5 ? min(p.x, 660.) : p.x + 8.; vec4 r = vec4(.10, .34, .16, .10) + vec4(.90, .66, .84, .90) * uRooms; lamp *= mix(mix(r.x, r.y, clamp((x - 636.) / 8., 0., 1.)), mix(r.z, r.w, clamp((x - 693.) / 8., 0., 1.)), clamp((x - 663.) / 9., 0., 1.)); }      // and what each of them lays on the snow; their edges run into one another, row by row
    if (uLamp < .97) lamp *= smoothstep(0., .30, uLamp * 1.35 - .95 * min(1., length((p - vec2(642., 276.)) * vec2(1., 1.5)) / 120.));      // somebody lights the star first, and from there the light finds its way out
    if (mat == GLOW) {
      float q = a;
      if (uPass > 0. && p.y > 267. && (p.x > 621.5 && p.x < 638.5 || p.x > 649.5 && p.x < 658.5 && p.y < 276.5 || p.x > 666.5 && p.x < 687.5)) q = someone(p, q);      // somebody walks past inside
      float turn = p.x < 636. ? .20 : p.x < 648. ? .0 : p.x < 660. ? .10 : p.x < 690. ? .34 : .56, on = uLamp > .97 ? 1. : smoothstep(turn, turn + .14, uLamp);      // one window after the other
      if (mirror && p.y > 288. && p.x < 446.) q -= 2.6 * step(.52, hash(vec2(p.y, floor(p.x / 3.) + floor(uTime * 2.3 + p.y * .4))));      // the lights of a train shiver on the ice
      return paint(GLOW, q * mix(.14, 1., on * burning(p.x)) * (.985 + .5 * (beat - 1.)), 0.);
    }
    float flat_ = (a + b) * .5, dir = mix(a, b, uSide * .5 + .5), q = mix(flat_ * .84 + .7, dir, uShine) - uGloom * smoothstep(1., 6., flat_);
    if (mat == HAZE) {
      q = flat_;
      int mark = B.b < .5 ? int(mod(B.g + .5, 16.)) : 0;      // what the drawing says about this cell: 1..13 a window, 15 the open railway
      if (mark > 0 && mark < 14) { float k_ = float(mark), on = smoothstep(.062 * k_, .062 * k_ + .012, uHomes); if (on > 0.) return paint(GLOW, (6.8 + 3.4 * hash(vec2(k_, 12.)) + .5 * sin(uTime * .31 + k_ * 5.)) * mix(.6, 1., on) - (mirror ? 1.6 * step(.5, hash(vec2(p.y, floor(uTime * .8 + k_)))) : 0.), 0.); }
    }
    if (mat == SNOW && q > 6.) { float h = hash(p + 7.); if (h > .986) q += sin(uTime * (.25 + h * 30. - 29.) + h * 8e3 + uSide * 9.) > .90 ? (uDay > .5 ? 1. : 2.) : 0.; }      // crystals
    if (mat == SNOW && uDark > .1) q += 0.;

    // light from the cabin, and from the fire. The relief of a cell is its threshold: light climbs along ridges and twigs.
    float coat = mat == FUR ? w : 0.; if (mat == FUR) w = 0.;      // on fur this says which edge it is: 1 under the sky, 2 towards the fire
    float heat = w * lamp * (mat == SNOW ? (mirror ? .30 : 1.) * (1. - uDay) : 1.);
    // The fire lights things, not the air. On the ground its light follows the slope and the relief; in the wood each bough takes it as a
    // whole or not at all, its underside first. Distance alone would draw circles over the flat shade of the crowns: a bell.
    vec2 f = p - vec2(574., 306.); f.y *= mix(1.25, 2.6, smoothstep(286., 304., p.y)); float r2 = dot(f, f), R = 9. + 14. * uFire;      // a full fire is bright, not wide: the night round it stays blue
    float bough = mod(floor(B.g + .5), 16.), arm = mod(floor(B.b + .5), 16.) / 15.; bool snowy = mat == SNOW || mat == NEEDLE, crown = snowy && p.y < 294. && (B.b > .5 || bough > .5), eave = snowy && !crown && p.y < 284. && p.x > 596.;
    vec3 below = texelFetch(uB, min(k + ivec2(0, 2), ivec2(959, 419)), 0).rgb * 255.; bool under = int(mod(below.r + .5, 100.)) / 10 != mat || crown && mod(floor(below.g + .5), 16.) != bough;

    float flick = .97 + .030 * sin(uTime * 1.9 + (crown ? bough : 0.)) + .018 * sin(uTime * 3.1 + 1. + (crown ? bough * 2. : 0.)), fire = uFire * uLamp * flick * 9. / (1. + r2 / (R * R)) - .28; if (mat == FUR) fire *= .62;
    if (crown) { float R_ = 14. + 15. * uFire; fire = uFire * uLamp * mix(1., flick, .6) * 2.6 / (1. + r2 / (R_ * R_)) * (.42 + .72 * fract(bough * .618 + .2) + (under ? .13 : 0.) + .16 * arm); }
    else if (eave) fire *= under ? .7 : .12;      // the fire lies below the roof and does not see the snow on it
    else if (mat == SNOW) {
      float turned = f.x > 0. ? a - b : b - a; fire *= (.42 + .86 * rel) * clamp(1. + .16 * turned, .55, 1.5);
      for (int i = 0; i < 2; i++) { vec4 s = uShade[i]; float far_ = f.x / s.x; if (s.w > 0. && far_ > 1.) { float y_ = (p.y - 308.) / far_; if (abs(y_ - s.y) < s.z) fire *= mix(1. - .78 * s.w, 1., smoothstep(1.3, 2.6, far_)); } }      // the log and the fox keep it off the snow behind them
    }
    else if (mat == HAZE) fire = 0.;
    heat = max(heat, 0.) + max(fire, 0.) * (mat == SNOW ? 1. : .85);
    float lv = heat < .16 ? 0. : crown ? min(floor(heat + .22 * fract(bough * .618 + .2)), 3.) : floor(heat + rel * .96); if (mat == FUR) lv = min(lv, 2.);
    if (mat == FUR) { float near = uFire * uLamp * flick / (1. + r2 / 900.); lv = coat > 1.5 && near > .06 ? 2. : min(lv, 1.); q += coat > 1.5 && near > .06 ? 4. : coat > .5 ? 2. * uDay : 0.; if (q > 4. && q < 10. && coat < 1.5) q += uDark; }
    vec3 c = paint(mat, q, lv); if (coat > .5 && coat < 1.5) c = mix(c, paint(SNOW, 9., 0.), .46 * uDark);
    int stain = int(mod(B.r + .5, 10.));      // no two pieces of wood have the same colour
    if (stain > 0 && lv < 2.) { float l = lum(c); c = stain == 1 ? mix(c, vec3(l) * vec3(1.02, 1.06, 1.16), .58) : stain == 2 ? c * vec3(1.16, 1.02, .78) : stain == 3 ? mix(c, vec3(l) * vec3(.86, 1.20, .74), .60) : mix(c, vec3(l) * vec3(1.22, .86, 1.10), .42); }
    if (uDark > .1 && uLoad > .02 && mat == SNOW && lv < 1. && q > 8.) c = mix(c, c * vec3(.80, 1.10, 1.02), floor(uLoad * uDark * smoothstep(8., 13., q) * 3. + rel) / 4. * .8);      // snow takes on a little of the green

    // one lamp per helper: coloured tongues on the snow, a spark on the twigs
    vec3 hue = vec3(0.); float sum = 0., most = 0.;      // where two lights meet, each cell belongs to one of them
    for (int i = 0; i < uLit; i++) {
      vec4 u = uBulb[i]; if (u.z < .02) continue; vec4 g = uGlow[i]; float size = g.w;
      bool ground = mat == SNOW && size > .4; vec2 v = p - vec2(u.x + (ground ? floor((hash(vec2(p.y, 71. + float(i))) - .5) * 5.) : 0.), ground && p.y > u.w - 14. ? u.w : u.y); v.y *= ground ? 2.6 : 1.; float e = u.z * 3.1 * smoothstep(.0, .5, size) / (1. + dot(v, v) / (23. * size * size + 5.)) - .42 * u.z;
      if (e > 0.) { sum += e; float own = e * (.72 + .56 * hash(vec2(p.x * .5 + float(i) * 3., p.y))); if (own > most) { most = own; hue = g.rgb; } }
    }
    if (sum > .12) { float L = floor(min(sum * mix(1., .18, uDay), 3.2) + (mat == SNOW ? .30 + .28 * rel : rel * mix(.96, .72, uDay))); if (L > 0.) { 
      // warm light on blue snow does not turn grey on its way: its rim goes through rose, as it does round the house
      vec3 T = mat == SNOW ? mix(hue, vec3(1., .86, .66), .34) : hue; float bright = lum(c), warm = smoothstep(-.05, .30, T.r - T.b) * smoothstep(-.35, 0., T.r - T.g) * (1. - uDay); vec3 rim = mix(T, vec3(1., .70, .60), warm * .55), H = L < 1.5 ? rim : T;      // two clear tones in whole cells, no veil of colour
      c = mix(c, H * (.15 + bright * 1.02), (mat == SNOW ? (L < 1.5 ? .46 : .82) : L < 1.5 ? .30 : L < 2.5 ? .54 : .78) * (mat == FUR ? .28 : 1.)); } }
    return c;
  }

  // the small picture before this one has already worked out which cells the wind brings here (WIND_F)
  void bend(ivec2 m, bool mirror, out ivec2 from[3], out float share[3]) {
    from[0] = m; from[1] = m; from[2] = m; share[0] = 1.; share[1] = 0.; share[2] = 0.; ivec2 w = m - ivec2(405, 28);
    if (w.x >= 0 && w.x < 555 && w.y >= 0 && w.y < 311) {
      ivec4 d = ivec4(texelFetch(uWind, w, 0) * 255. + .5); from[0] = m - ivec2(d.r / 16 - 8, d.r % 16 - 8); if (mirror) return;
      from[1] = m - ivec2(d.g / 16 - 8, d.g % 16 - 8); from[2] = m - ivec2(d.b / 16 - 8, d.b % 16 - 8); share[1] = float(d.a % 5) / 4.; share[2] = float(d.a / 5) / 4.; share[0] = 1. - share[1] - share[2];
    }
  }

  // Ice does not move. scene.py drew what lies on it (iq), what the mirror makes of wood and snow (told), and how far its plates are out of true.
  float iq, told, deep, row; int src;
  void mirror_(ivec2 m, out ivec2 at) {
    ivec2 k = clamp(m, ivec2(0), ivec2(959, 419)); vec3 A = texelFetch(uA, k, 0).rgb * 255., B = texelFetch(uB, k, 0).rgb * 255.;
    iq = A.r / 17.; told = A.g / 17.; deep = (float(m.y) - 306.) / 86.; row = hash(vec2(float(m.y), 3.)); src = int(B.b + .5) + (B.r > 99. ? 256 : 0); at = ivec2(m.x + int(B.g + .5) - 128, src);
  }
  vec3 ice(ivec2 m, vec3 c) {
    vec2 p = vec2(m); float l = lum(c), ember = clamp((c.r - c.b) / max(c.r, .12) * 1.9 - .25, 0., 1.);
    if (told > 4.5) {      // the lit house: wall, light on wood, window. The plates cut it into slices, so it stays light and does not lie there like leaves
      float cut = hash(vec2(p.y, 61.)), slice = told < 5.5 ? 1. : cut < .30 + .22 * smoothstep(.86, 1.12, deep) ? 0. : cut < .62 ? .55 : 1.;
      c = mix(paint(ICE, told < 5.5 ? 1.5 : 2.5, 0.), paint(ICE, told < 5.5 ? 3. : told, told < 5.5 ? 1. : told * 2. - 9.), uLamp * (told < 5.5 ? .40 : .74 * slice) * (1. - uDay) * (p.x < 640. ? .12 + .88 * uRooms.x : p.x < 664. ? .25 + .75 * uRooms.y : p.x < 694. ? .12 + .88 * uRooms.z : .12 + .88 * uRooms.w));
    }
    else if (told > .5) c = paint(ICE, told < 1.5 ? 1. : told < 2.5 ? 3. : 4., 0.);
    else c = mix(c, l * vec3(.72, .98, 1.34), mix(.55, .25, uDay) * (1. - ember)) * mix(mix(vec3(.38, .43, .52), vec3(.70, .56, .50), ember), vec3(.62, .70, .74), uDay) + uAir[1] * mix(.22, .10, uDay);
    if (iq > .5) c = mix(c, paint(ICE, iq + (uShine - 1.) * .6, 0.), mix(.72, .56, uDay));
    c = mix(c, lum(c) * vec3(.82, 1.02, 1.14), .42 * uDay) * mix(1., .86, uDay);      // by day it is slate, not water

    // lamps, windows and fire stand in the ice as long broken columns
    float heat = 0.; vec4 S[5]; S[0] = vec4(643., 338., 6.2 * (.42 + .58 * uRooms.y), 58.); S[1] = vec4(675., 338., 4.7 * uRooms.z, 46.); S[2] = vec4(629., 338., 2.9 * uRooms.x, 34.); S[3] = vec4(709., 341., 2.2 * uRooms.w, 26.); S[4] = vec4(574., 344., uFire > .04 ? 3. + 5.5 * uFire : 0., 30. + 30. * uFire);
    for (int i = 0; i < 5; i++) {
      float y = p.y - S[i].y; if (y < 0. || m.x < 560 && p.y < 299. + (299. - 410.) * (p.x - 754.) / 554. * 1.16) continue;
      float u = y / S[i].w, wide = (i == 1 ? 5. : i == 4 ? 3.6 : 2.6) * (1. + .5 * u), jog = floor((hash(vec2(p.y, 11. + float(i))) - .5) * (1.6 + 4. * u) + .5), x = abs(p.x - S[i].x - jog) / wide;
      heat = max(heat, S[i].z * exp(-x * x) * (1. - smoothstep(.35, 1., u)) * mix(.55, 1., hash(vec2(floor(p.y / 2.), float(i)))) * (i == 4 ? .94 + .06 * sin(uTime * 2.3 + sin(uTime * 1.1)) : 1.));
    }
    heat *= uLamp * (1. - uDay); float lv = floor(heat + hash(vec2(p.y, 5.)) * .5 * (1. - uDay) + .1); if (lv > 0.) c = uPale > .5 ? mix(c, paint(GLOW, 8. + .5 * lv, 0.), min(.60, .14 + lv * .09)) : mix(c, paint(ICE, 9., lv), min(1., .35 + lv * .16));      // on the pale evening ice it stays the colour of the fire
    for (int i = 0; i < uLit; i++) {
      vec4 b = uBulb[i]; if (b.z < .02 || uGlow[i].w < .4) continue; float y0 = 299. + (b.w - 299.) * 1.155, y = 2. * y0 - b.y + 2., dy = p.y - y, s = uGlow[i].w;
      if (abs(dy) < 16. * s && p.y > y0) { float h = hash(vec2(p.y, float(i))), jog = floor((h - .5) * 3.4 + .5); if (abs(p.x - b.x - jog) < .6 + 1.3 * s * exp(-dy * dy / 40.) && h > .24 + abs(dy) / (22. * s)) c = mix(c, uGlow[i].rgb * 1.02, .62 * b.z * exp(-abs(dy) / (9. * s))); }
    }
    // the moon, or a low sun, lays a path across
    vec3 way = uSun.z > .2 ? uAura : vec3(.80, .88, .96); vec2 body = uSun.z > .2 ? uSun.xy : uLuna.xy; float pw = uSun.z > .2 ? uSun.z * (1. - smoothstep(3., 13., uSun.w)) : uLuna.w * (.5 - .5 * cos(uLuna.z * 6.28318)) * uDark;
    ivec2 up = ivec2(m.x, src); bool open_ = src < 1 || int(mod(texelFetch(uB, clamp(up, ivec2(0), ivec2(959, 419)), 0).r * 255. + .5, 100.)) / 10 == SKY;
    if (pw > .02 && open_) {
      float thick_ = 1. + step(.62, deep), line = floor(p.y / thick_), h = hash(vec2(line, 31.)), wide = (2.5 + 7. * deep) * (.45 + .9 * h), dx = abs(p.x - body.x - floor((hash(vec2(line, 37.)) - .5) * (2. + 7. * deep))) / wide;
      if (dx < 1. && h > .20) c = mix(c, way, pw * (1. - .45 * deep) * (dx < .5 ? .62 : .30) * (.94 + .06 * sin(uTime * .4 + line)));      // broken by the plates, but it stands still
    }
    return c;
  }

  // Steam: one plume of billows that melt into each other, every cell of it opaque. What left the chimney at one moment stays
  // together: it rises, is taken by the wind that blew since, and swells. Towards the top the billows dwindle one by one, and what
  // is left are ragged tufts. Five near tones, light from above; the last one lies next to the sky, every tuft goes through it.
  vec4 steam(vec2 p) {
    float h = (227. - p.y - .5) / 10.; int i = clamp(int(h), 0, 14); vec4 P = mix(uPuff[i], uPuff[i + 1], h - float(i));      // where its middle is, how wide, how old, how much
    float v = (p.x + .5 - P.x) / P.y; if (abs(v) > 2.8) return vec4(0.);
    float born = uTime - P.z, pace = 6.2 + 9. * exp(-h / 3.4), step_ = .62, own = floor(born / step_), age = clamp(P.z / 17., 0., 1.), all = 0., sum = 0., tone = 0.;
    vec2 rag = vec2(n1(vec2(v * .13 + .3, born * .150 + P.z * .006)), n2(vec2(v * .15 - P.z * .008, born * .170 + .6))) - .5;
    for (int j = -4; j <= 4; j++) {
      float id = own + float(j), a = hash(vec2(id, 11.)), b = hash(vec2(id, 23.)), k = clamp((P.z + (born - (id + .5) * step_)) / 17., 0., 1.);
      float r = (.74 + .56 * a) * (1. - smoothstep(.20, .62 + .42 * b, k * .80)) * (1. - smoothstep(.72, 1., k)) * min(1., uLamp * 1.2) * P.w; if (r < .08) continue;
      float side = (mod(id, 2.) < 1. ? -1. : 1.) * (.12 + .60 * b) * mix(.45, 1.25, k), tall = max(r * P.y, pace * step_ * 1.1 * (1. - smoothstep(.1, .5, k)));
      vec2 d = vec2((v - side) / r, (born - (id + .5 + .5 * (a - .5)) * step_) * pace / tall) + rag * mix(.7, 1.7, age); float q = max(0., 1. - dot(d, d) * .8);      // d.y > 0 is the lower side
      all += q; q *= q; sum += q; tone += q * (d.x * uSide * .45 - d.y * 1.25);
    }
    float body = all - .24 - .34 * age + (rag.x + rag.y) * .5 * age; if (body <= 0.) return vec4(0.);
    tone = tone / max(sum, .01) + min(body, 1.1) * .62 + rag.y * 1.5 - age * 1.0;
    float g = clamp(floor(tone * 2.1 + 1.75), 0., 4.) * .25;
    vec3 air = mix(uAir[3], uAir[4], .35), lit = paint(SNOW, mix(10., 14., uDay), 0.), foot = mix(air, paint(SNOW, 7., 0.), mix(.30, .58, uDay)), s = mix(foot, lit, g * mix(.56, .84, uDay));
    s += vec3(.30, .15, .06) * floor((1. - smoothstep(0., 16., 227. - p.y)) * 3. + .5) / 3. * uDark * .6;      // the hut lights it from below
    return vec4(s, 1.);
  }

  void main() {
    ivec2 g = ivec2(int(gl_FragCoord.x), uGrid.y - 1 - int(gl_FragCoord.y)), m = g + uOrg;
    vec2 p = vec2(m); bool wet = false; if (m.y >= 0) { float code = texelFetch(uB, clamp(m, ivec2(0), ivec2(959, 419)), 0).r * 255.; wet = int(mod(code + .5, 100.)) / 10 == ICE; }
    ivec2 spot = m; if (wet) mirror_(m, spot);
    vec3 c = vec3(0.);
    // every cell to look at goes into one short list first, and the loop runs to a length nobody can know beforehand. Written as two
    // loops of fixed length, the translator on Windows writes plain() out six times and needs ten seconds instead of one
    ivec2 list_[4]; float say[4]; int many = 1; ivec2 from[3]; float share[3];
    bend(spot, wet, from, share); for (int n = 0; n < 3; n++) { list_[n] = from[n]; say[n] = share[n]; } many = share[2] > 0. ? 3 : share[1] > 0. ? 2 : 1;
    for (int n = 0; n < many; n++) c += plain(list_[n], wet) * say[n];
    if (wet) c = ice(m, c);
    for (int i = 0; i < uLit; i++) {
      vec4 b = uBulb[i]; if (b.z < .03) continue; float s = uGlow[i].w, r = length(p + .5 - b.xy) / (1.4 + 3.1 * s); if (r > 2.2) continue;
      c = c + uGlow[i].rgb * b.z * (r < .62 ? .46 : r < 1.15 ? .20 : r < 1.75 ? .07 : 0.) * (1. - c * .75) * mix(1., .55, uDay);
    }
    if (p.y < 227. && p.y > 77. && p.x > 520. && p.x < 900. && uLamp > .05) { vec4 s = steam(p); if (s.a > 0.) c = s.rgb; }
    // thick snow takes the far shore away first, then the foot of the sky
    if (uThick > .02 && p.y > 170. && p.y < 350.) {
      int k = int(mod(texelFetch(uB, clamp(m, ivec2(0), ivec2(959, 419)), 0).r * 255. + .5, 100.)) / 10; float drift_ = p.y + (n1(vec2(p.x * .0034, p.y * .013 + .2)) - .5) * 58. + (n1(vec2(p.x * .015 + .4, p.y * .05)) - .5) * 14.;      // falling snow hangs in long tongues, it has no straight edges
      float gone = k == HAZE ? mix(.44, .90, smoothstep(240., 290., p.y + (drift_ - p.y) * .35)) : k == SKY ? smoothstep(170., 292., drift_) * .72 : k == ICE ? (1. - smoothstep(304., 346., p.y)) * .74 : 0.;
      if (k != HAZE && k != SKY && k != ICE && p.x < 431. && p.y < 297.) gone = k == GLOW ? .34 : .60;      // a train over there sinks into it too, its lamps last
      if (gone > 0.) c = mix(c, mix(uAir[3], uAir[4], .5) * mix(1.45, 1.02, uDay) + vec3(.016, .022, .034) * uDark, floor(gone * min(1., uThick * 1.15) * 9. + .5) / 9.);
    }
    // breath of mist over the far ice
    float fog = exp(-pow(abs((p.y - 303.) / 7.), 2.)) * (1. - smoothstep(380., 600., p.x)) * (n1(vec2(p.x * .0028 + uTime * .0011, .3 + p.y * .004)) * 1.4 + n2(vec2(p.x * .011 - uTime * .0007, p.y * .02)) * .5 - .95);
    if (fog > .02) c = mix(c, paint(HAZE, 11., 0.), fog > .20 ? .46 : fog > .09 ? .30 : .15);
    // a bank of mist between the trees, just where the words of an empty chat stand
    if (uMist > .01) {
      vec2 v = (vec2(g) + .5 - uWords.xy) / uWords.zw; v *= uPale < .5 ? vec2(.36, .52) : vec2(.74, .84);
      float rag = uPale > .5 ? 1. : .34, d = 1. - length(v) + ((n2(vec2(p.x * .0065 + uTime * .0016, p.y * .034)) - .5) * .50 + (n1(vec2(p.x * .0042 - uTime * .0010, p.y * .021)) - .5) * .5) * rag;
      if (uPale > .5) c = mix(c, mix(uAir[5], vec3(.94, .96, .98), .62), floor(clamp(d * 1.7, 0., 1.) * 5. + .35) / 5. * uMist * .92);
      else { float L = lum(c), to = min(L, .085 + .17 * L); vec3 deep = mix(uAir[0], uAir[1], .4) + .004; deep *= to / max(lum(deep), .001); c = mix(c, mix(c * to / max(L, .001), deep, .62), floor(smoothstep(-.05, .86, d) * 12. + .5) / 12. * uMist); }      // in the evening no cloud, only a deeper sky, so wide that nobody sees where it ends
    }
    // while somebody still paints: bare paper, a stroke of paint, or the picture itself
    if (uBuild < 1.) {
      vec4 e = texelFetch(uEasel, ivec2(clamp(m.x, 0, 959), max(m.y - uEaselTop, 0)), 0);
      if (e.a < .9) c = e.a < .1 ? uGround : e.rgb;
    }
    o = vec4(c, 1.);
  }`

/* ── which cells the wind brings where. A picture of its own, 555 by 311: for every cell of the wood up to three places it is
 * made of, and their shares. Kept apart because translating it inside the big shader took ten seconds. ── */
const WIND_F = `#version 300 es
  precision highp float; precision highp int;
  uniform sampler2D uB, uNoise; uniform float uTime, uBlow[10]; uniform int uReach; out vec4 o;
  const int GLOW = 6, ICE = 7, SKY = 8, HAZE = 9;
  float n1(vec2 p) { return textureLod(uNoise, p, 0.).r; }
  // The trunk gives a little, more towards its tip. Every bough swings about the place where it leaves the trunk, in its own
  // beat, so a breath runs down the crown. A gust comes in from the left and is seen crossing the wood. Cells stay whole; on its
  // way from one cell to the next a shape passes through one or two tones in between, the way it is animated by hand.
  float blow(float x) { float f = clamp((x - 400.) / 62., 0., 8.99); int i = int(f); return mix(uBlow[i], uBlow[i + 1], f - float(i)); }
  bool wooden(vec3 B) { int k = int(mod(B.r + .5, 100.)) / 10; return B.b > .5 && k != ICE && k != SKY && k != GLOW; }
  vec2 sway(ivec2 q, vec3 B) {
    int code = int(B.b + .5); float up = float(code / 16) / 15., arm = float(code % 16) / 15., x = float(q.x), y = float(q.y), t = uTime, ph = mod(floor(B.g + .5), 16.) * .3927, g = blow(x);
    float stir = smoothstep(.46, .66, n1(vec2(x * .0011 - t * .0085, y * .0016 + t * .0031)));                      // in still air a few boughs stir, now here, now there
    float lean = up * (g * (1.25 + .85 * sin(t * 1.7 - x * .021)) + .42 * stir * sin(t * .62 - x * .012)), a = arm * (.80 * stir + 1.15 * g);
    return vec2(lean + arm * g * .7 + a * (.62 * sin(t * 1.35 + ph) + .34 * g * sin(t * 3.7 + ph * 2.)), a * (.92 * sin(t * 1.12 + ph + 1.3) + .40 * g * sin(t * 3.1 + ph * 2. + .7)));
  }
  float part(float r) { return floor(smoothstep(.22, .50, r) * 2. + .5) / 4.; }                    // 0, a quarter, a half: no blur while a bough rests
  int kind(vec3 B) { return int(mod(B.r + .5, 100.)) / 10; }
  float pack(ivec2 d) { return float((clamp(d.x, -8, 7) + 8) * 16 + clamp(d.y, -8, 7) + 8) / 255.; }
  void main() {
    ivec2 m = ivec2(gl_FragCoord.xy) + ivec2(405, 28), z = ivec2(0); o = vec4(pack(z), pack(z), pack(z), 0.);
    vec3 B0 = texelFetch(uB, m, 0).rgb * 255.; bool tree = wooden(B0), air = kind(B0) == SKY || kind(B0) == HAZE; if (!tree && !air) return;
    int far = uReach, V = far > 1 ? 2 : 1, wide = far + 2, all = wide * (2 * V + 1); float best = 9.; ivec2 at = z; vec2 rest = vec2(0.);
    for (int n = 0; n < all; n++) {
      ivec2 d = ivec2(n % wide - 1, n / wide - V), q = m - d; vec3 B = texelFetch(uB, clamp(q, z, ivec2(959, 419)), 0).rgb * 255.;
      if (wooden(B)) { vec2 r = sway(q, B) - vec2(d); float e = max(abs(r.x), abs(r.y)); if (e < best) { best = e; at = d; rest = r; } }
    }
    if (best >= 1.) {                                       // it swung away from here: what stood behind it
      if (tree) { ivec2 found = z; for (int n = uReach * 0 + 7; n >= 0; n--) { ivec2 d = ivec2((n / 2 + 1) * (n % 2 * 2 - 1), 0); int k = kind(texelFetch(uB, clamp(m - d, z, ivec2(959, 419)), 0).rgb * 255.); if (k == SKY || k == HAZE) found = d; } o.r = pack(found); }
    } else if (best > .5) { if (tree) o.r = pack(at); else { o.g = pack(at); o.a = floor((.5 - part(1. - best)) * 4. + .5) / 255.; } }      // its rim, on the way in
    else { float fx = part(abs(rest.x)), fy = part(abs(rest.y)); if (fx + fy > .75) fx = .25; o = vec4(pack(at), pack(at + ivec2(rest.x > 0. ? 1 : -1, 0)), pack(at + ivec2(0, rest.y > 0. ? 1 : -1)), (floor(fx * 4. + .5) + 5. * floor(fy * 4. + .5)) / 255.); }
  }`
