import { cos, sin } from "../basics/math.ts";
import type { Random } from "../basics/random.ts";

const SIZE = 256;
const MASK = SIZE - 1;

/**
 * Smooth random variation over a plane, from about -1 to 1 (gradient noise). One unit of distance is
 * about the size of one bump, and the pattern repeats every 256 units.
 */
export class Noise {
  readonly #order: Uint8Array;
  readonly #slopeX = new Float64Array(SIZE);
  readonly #slopeY = new Float64Array(SIZE);

  constructor(random: Random) {
    const order = random.shuffle(Array.from({ length: SIZE }, (_, i) => i));
    this.#order = Uint8Array.from({ length: SIZE * 2 }, (_, i) => order[i & MASK]!);
    for (let i = 0; i < SIZE; i++) {
      const angle = random.range(0, 2 * Math.PI);
      this.#slopeX[i] = cos(angle) * 1.5;
      this.#slopeY[i] = sin(angle) * 1.5;
    }
  }

  at(x: number, y: number): number {
    const left = Math.floor(x);
    const top = Math.floor(y);
    const dx = x - left;
    const dy = y - top;
    const column = left & MASK;
    const row = top & MASK;
    const order = this.#order;
    const west = order[column]!;
    const east = order[column + 1]!;
    const nw = order[west + row]!;
    const ne = order[east + row]!;
    const sw = order[west + row + 1]!;
    const se = order[east + row + 1]!;
    const slopeX = this.#slopeX;
    const slopeY = this.#slopeY;
    const a = slopeX[nw]! * dx + slopeY[nw]! * dy;
    const b = slopeX[ne]! * (dx - 1) + slopeY[ne]! * dy;
    const c = slopeX[sw]! * dx + slopeY[sw]! * (dy - 1);
    const d = slopeX[se]! * (dx - 1) + slopeY[se]! * (dy - 1);
    const tx = dx * dx * dx * (dx * (dx * 6 - 15) + 10);
    const ty = dy * dy * dy * (dy * (dy * 6 - 15) + 10);
    const north = a + (b - a) * tx;
    const south = c + (d - c) * tx;
    return north + (south - north) * ty;
  }

  /** Adds layers of ever smaller and weaker bumps. Fewer octaves give the same shapes, but smoother. */
  layered(x: number, y: number, octaves: number): number {
    let sum = 0;
    let strength = 1;
    for (let octave = 0; octave < octaves; octave++) {
      sum += this.at(x, y) * strength;
      strength *= 0.5;
      // Each layer is half the size, and turned so that its grid does not line up with the last.
      const turned = x * 1.6 - y * 1.2 + 17.37;
      y = x * 1.2 + y * 1.6 + 41.93;
      x = turned;
    }
    return sum;
  }

  /** Sharp, branching crests, from 0 to about 1. Detail gathers on the crests, as on real mountains. */
  ridged(x: number, y: number, octaves: number): number {
    let sum = 0;
    let strength = 0.5;
    let above = 1;
    for (let octave = 0; octave < octaves; octave++) {
      const crest = Math.max(0, 1 - Math.abs(this.at(x, y)) * 1.4);
      const value = crest * crest * above;
      sum += value * strength;
      above = Math.min(1, value * 1.6);
      strength *= 0.5;
      const turned = x * 1.6 - y * 1.2 + 17.37;
      y = x * 1.2 + y * 1.6 + 41.93;
      x = turned;
    }
    return sum;
  }
}
