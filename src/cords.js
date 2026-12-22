/* The cable runs along the far side of the jetty like a handrail, so nobody has to step over it, and the near posts stand in
 * front of it. The first helpers light the lamps by the shore, next to the fox; then the row goes on along the water, the
 * gable and the old spruce follow, and in the end even the porch is lit. */
const EDGE = x => 402 - .1525 * (x - 80) + 2
const [T1, T2, T3, T4, T5] = PLACE.ties
const CORDS = [
  { a: T1, b: T2, sag: 2.4, n: 3, u: [.18, .50, .82], big: 3, size: .92, near: 1, pool: EDGE },
  { a: T2, b: T3, sag: 4.6, n: 4, big: 3, size: .96, near: 1, pool: EDGE },
  { a: [598, 269], b: [547, 257], sag: 12, n: 2, u: [.30, .70], big: 3, size: .84, pool: () => 311 },
  { a: [547, 257], b: T2, sag: 13, n: 2, u: [.24, .58], big: 3, size: .84, pool: () => 317 },
  { a: T3, b: T4, sag: 8, n: 5, big: 3, size: 1.05, near: 1, pool: EDGE },
  { a: T4, b: T5, sag: 14, n: 5, big: 4, size: 1.3, near: 1, pool: EDGE },
  { a: [598, 269], b: [646, 266], sag: 3.2, n: 2, u: [.16, .60], big: 1, size: .34, pool: () => 296 },
  { a: [646, 266], b: [695, 264], sag: 3.2, n: 2, u: [.45, .84], big: 1, size: .34, pool: () => 296 }
]
