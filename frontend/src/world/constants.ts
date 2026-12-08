// The size of the town. Everything else (roads, blocks, the beach) is measured from these.

/** Number of blocks along each side of the town. */
export const N = 8;
/** Width of one block of buildings, in metres. */
export const B = 40;
/** Width of a road. */
export const R = 14;
/** Distance from one road to the next (a block plus a road). */
export const C = B + R;
/** Width of the whole town. */
export const W = N * C;
/** Step in x for each direction 0..3 (north, east, south, west). */
export const DX = [0, 1, 0, -1] as const;
/** Step in z for each direction 0..3. */
export const DZ = [1, 0, -1, 0] as const;
