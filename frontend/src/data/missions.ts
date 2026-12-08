// Missions, in levels: finish every mission of a level to reach the next one.

export interface Mission {
  kind: 'deliver' | 'buy' | 'fly' | 'race' | 'escape';
  /** what the player reads */
  text: string;
  /** how many (packages, checkpoints, cars) */
  count?: number;
  /** delivery time is multiplied by this (smaller = less time) */
  hurry?: number;
  /** seconds for a race */
  time?: number;
  /** which items count for a "buy" mission */
  items?: string[];
  /** only police cars count for "fly" */
  police?: boolean;
  /** stars to get before escaping */
  stars?: number;
}

/** [level name, its missions] */
export const LEVELS: [string, Mission[]][] = [
  [
    'New in town',
    [
      { kind: 'deliver', count: 1, text: 'Deliver a package' },
      { kind: 'buy', items: ['ice', 'gelato'], text: 'Buy an ice cream at a shop freezer' },
      { kind: 'fly', count: 1, text: 'Ram a car so hard it flies' },
    ],
  ],
  [
    'Making a name',
    [
      { kind: 'deliver', count: 2, hurry: 0.8, text: 'Deliver 2 packages' },
      { kind: 'race', count: 4, time: 70, text: 'Race through 4 checkpoints' },
      { kind: 'fly', count: 3, text: 'Send 3 cars flying' },
      { kind: 'escape', stars: 2, text: 'Get 2 stars, then lose the police' },
    ],
  ],
  [
    'Bay legend',
    [
      { kind: 'race', count: 6, time: 85, text: 'Race through 6 checkpoints' },
      { kind: 'buy', items: ['armour'], text: 'Buy body armour at Dock Armory' },
      { kind: 'deliver', count: 3, hurry: 0.65, text: 'Deliver 3 packages, fast' },
      { kind: 'fly', count: 2, police: true, text: 'Send 2 police cars flying' },
      { kind: 'escape', stars: 4, text: 'Get 4 stars, then lose the police' },
    ],
  ],
];
