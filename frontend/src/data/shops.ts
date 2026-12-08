// The shops in town, what each one sells, and where in the shop you buy it.
// (What an item DOES when you buy it is in game.ts, because it changes the player.)

export const SHOPS = [
  'Bay Mart',
  'Sunset Café',
  'Palm Pharmacy',
  'Neon Arcade',
  'Tide Records',
  'Surf Shack',
  'Taco Wave',
  'Coral Books',
  'Dock Armory',
] as const;

export type ShopName = (typeof SHOPS)[number];

/** The places inside a shop where things are sold. */
export type Place = 'counter' | 'fridge' | 'freezer' | 'shelf';

export const PLACE: Record<Place, string> = {
  counter: 'the counter',
  fridge: 'the drinks fridge',
  freezer: 'the ice-cream freezer',
  shelf: 'the shelves',
};

export interface Item {
  /** name */
  n: string;
  /** price in $ */
  p: number;
  /** what it does, shown in the shop */
  d: string;
}

export const ITEMS = {
  ice: { n: 'Ice cream cone', p: 6, d: 'Strawberry, in your hand for a minute' },
  gelato: { n: 'Pistachio gelato', p: 7, d: 'Italian style. Lasts a minute' },
  cola: { n: 'Cola', p: 4, d: 'Run a bit faster for 20 s' },
  energy: { n: 'Energy drink', p: 15, d: 'Run much faster for 45 s' },
  icedtea: { n: 'Iced tea', p: 4, d: 'Run a bit faster for 20 s' },
  coffee: { n: 'Espresso', p: 5, d: 'Wide awake: run faster for 30 s' },
  croissant: { n: 'Croissant', p: 4, d: '+20 health' },
  sandwich: { n: 'Sandwich', p: 7, d: '+30 health' },
  chips: { n: 'Bag of chips', p: 3, d: '+10 health' },
  taco: { n: 'Fish taco', p: 5, d: '+25 health' },
  burrito: { n: 'Burrito', p: 9, d: '+50 health' },
  horchata: { n: 'Horchata', p: 4, d: 'Cold and sweet: +10 health' },
  coconut: { n: 'Coconut water', p: 5, d: '+15 health' },
  vitamin: { n: 'Vitamin water', p: 5, d: '+15 health' },
  firstaid: { n: 'First-aid kit', p: 40, d: 'Health back to full' },
  pills: { n: 'Painkillers', p: 10, d: '+25 health' },
  bandage: { n: 'Bandages', p: 15, d: '+35 health' },
  sunscreen: { n: 'Sunscreen', p: 8, d: 'SPF 50. No sunburn today' },
  shades: { n: 'Sunglasses', p: 40, d: 'Look cool. Yours to keep' },
  cap: { n: 'Baseball cap', p: 30, d: 'A cap in a random colour' },
  clothes: { n: 'Change of clothes', p: 150, d: 'New look: lose 2 wanted stars' },
  mask: { n: 'Party mask', p: 80, d: 'Hide your face: lose 1 wanted star' },
  tokens: { n: 'Arcade tokens', p: 5, d: 'Play a round of Neon Racer' },
  phones: { n: 'Headphones', p: 45, d: 'Big and comfy. Yours to keep' },
  vinyl: { n: 'Vinyl record', p: 20, d: 'For your collection' },
  paper: { n: 'Newspaper', p: 2, d: 'Job ads: your next mission pays 50% more' },
  novel: { n: 'Paperback novel', p: 12, d: 'A beach read' },
  comic: { n: 'Comic book', p: 6, d: 'Issue #1 of "Bay Patrol"' },
  pistol: { n: 'Pistol', p: 120, d: '12-shot handgun with 36 bullets' },
  shotgun: { n: 'Shotgun', p: 300, d: 'Short range, huge punch' },
  ammo: { n: 'Ammo box', p: 25, d: '2 spare magazines for every gun you carry' },
  armour: { n: 'Body armour', p: 60, d: 'Soaks up most of the next 50 damage' },
} satisfies Record<string, Item>;

export type ItemId = keyof typeof ITEMS;

/** For each shop: which fittings it has (D = drinks fridge, F = ice-cream freezer) and what is sold at each place. */
export interface Stock {
  fix: string;
  counter: ItemId[];
  fridge?: ItemId[];
  freezer?: ItemId[];
  shelf?: ItemId[];
}

export const STOCK: Record<ShopName, Stock> = {
  'Bay Mart': { fix: 'DF', counter: ['sandwich'], fridge: ['cola', 'energy'], freezer: ['ice'], shelf: ['chips', 'sunscreen'] },
  'Sunset Café': { fix: 'DF', counter: ['coffee', 'croissant'], fridge: ['icedtea'], freezer: ['gelato'] },
  'Palm Pharmacy': { fix: 'D', counter: ['firstaid', 'pills'], shelf: ['bandage', 'sunscreen'], fridge: ['vitamin'] },
  'Neon Arcade': { fix: 'D', counter: ['tokens', 'mask'], fridge: ['cola', 'energy'] },
  'Tide Records': { fix: '', counter: ['phones'], shelf: ['vinyl'] },
  'Surf Shack': { fix: 'D', counter: ['shades', 'cap'], shelf: ['clothes', 'sunscreen'], fridge: ['coconut'] },
  'Taco Wave': { fix: 'D', counter: ['taco', 'burrito'], fridge: ['horchata', 'cola'] },
  'Coral Books': { fix: '', counter: ['paper'], shelf: ['novel', 'comic'] },
  'Dock Armory': { fix: '', counter: ['pistol', 'shotgun', 'ammo', 'armour'] },
};

/** Who works behind each counter (the server gives each one their own personality). */
export const SHOPKEEPERS: Record<ShopName, string> = {
  'Bay Mart': 'Ravi',
  'Sunset Café': 'Lucia',
  'Palm Pharmacy': 'Dr. Okafor',
  'Neon Arcade': 'Jay',
  'Tide Records': 'Mo',
  'Surf Shack': 'Kai',
  'Taco Wave': 'Rosa',
  'Coral Books': 'Mr. Finch',
  'Dock Armory': 'Hank',
};
