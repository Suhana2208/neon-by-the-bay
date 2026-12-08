// The three characters you can play.

export type HeroId = 'maya' | 'leo' | 'sam';

export interface Look {
  skin: number;
  hair: number;
  pant: number;
  skirt?: boolean;
  long?: boolean;
  beard?: boolean;
  uniform?: boolean;
}

export interface Hero {
  name: string;
  gender: 'female' | 'male';
  shirt: number;
  look: Look;
}

export const HEROES: Record<HeroId, Hero> = {
  maya: { name: 'Maya Reyes', gender: 'female', shirt: 0xff6b5b, look: { skin: 0xc68642, hair: 0x1b1b1b, pant: 0x33415c, skirt: false, long: true } },
  leo: { name: 'Leo Brooks', gender: 'male', shirt: 0x1fb5a8, look: { skin: 0xe0ac69, hair: 0x3b2416, pant: 0x2b2d42, beard: false } },
  sam: { name: 'Sam Cruz', gender: 'male', shirt: 0x1d2c4d, look: { skin: 0x8d5524, hair: 0x1b1b1b, pant: 0x161a2b, beard: false, uniform: true } },
};
