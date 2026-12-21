// Ranks you climb with XP, and the achievements (trophies) you can unlock.

/** [XP needed, rank name] */
export const RANKS: [number, string][] = [
  [0, 'Rookie'],
  [300, 'Street runner'],
  [900, 'Hustler'],
  [2000, 'Wheelman'],
  [4000, 'Kingpin'],
  [7500, 'Bay legend'],
];

/** Which rank (0 = Rookie) you have with this much XP. */
export function rankOf(xp: number): number {
  let k = 0;
  for (let i = 0; i < RANKS.length; i++) if (xp >= RANKS[i][0]) k = i;
  return k;
}

export const ACH = {
  first: 'First delivery',
  air: 'Air mail: send a car flying',
  wrecker: 'Wrecker: send 10 cars flying',
  ghost: 'Ghost: lose 3+ stars',
  shopper: 'Shopaholic: buy in 5 different shops',
  shell10: 'Beachcomber: find 10 seashells',
  shellAll: 'Shell collector: find all 25',
  garage: 'Full garage: ride all 5 kinds of vehicle',
  roof: 'Rooftop runner: climb onto a roof',
  jump: 'Stunt jump!',
  sleep: 'Home sweet home',
  legend: 'Bay legend: finish every level',
  style: 'Style icon: a 5,000 point combo',
  racer: 'First place: win a street race',
  cabbie: 'Cabbie: drive 10 passengers',
  owner: 'Keys please: buy a car',
  boss: 'Boss: own a business',
  champ: 'Bay champion: win a delivery battle',
  takedown: 'Takedown: knock out another player',
  thief: 'Sticky fingers: steal a ride from another player',
  heist: 'Jackpot: crack an armoured van',
  hero: 'Hero: catch a bag thief',
} as const;

export type AchievementId = keyof typeof ACH;
