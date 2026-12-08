// The guns in the game.

export type GunId = 'pistol' | 'smg' | 'shotgun';

export interface Gun {
  name: string;
  /** damage per bullet */
  dmg: number;
  /** seconds between shots */
  rate: number;
  /** bullets in one magazine */
  mag: number;
  /** seconds to reload */
  reload: number;
  /** how far a bullet goes (metres) */
  range: number;
  /** how much the bullets spread */
  spread: number;
  /** bullets per shot (a shotgun fires several) */
  pellets: number;
  /** spare bullets you get with it */
  ammo: number;
}

export const GUNS: Record<GunId, Gun> = {
  pistol: { name: 'Pistol', dmg: 34, rate: 0.28, mag: 12, reload: 1.2, range: 45, spread: 0.03, pellets: 1, ammo: 36 },
  smg: { name: 'SMG', dmg: 18, rate: 0.085, mag: 30, reload: 1.8, range: 38, spread: 0.07, pellets: 1, ammo: 90 },
  shotgun: { name: 'Shotgun', dmg: 22, rate: 0.8, mag: 6, reload: 2.2, range: 22, spread: 0.12, pellets: 6, ammo: 18 },
};
