// What you can buy on the phone, and the daily challenges. Change prices and add your own here.
import type { VehicleType } from './vehicles';

export interface CarForSale { id: string; name: string; text: string; price: number; type: VehicleType; style: string; hp?: number }
export const CARS_FOR_SALE: CarForSale[] = [
  { id: 'dune', name: 'Dune 4x4', text: 'Tall, tough and hard to stop: takes twice the damage', price: 2500, type: 'car', style: 'suv', hp: 2 },
  { id: 'marlin', name: 'Marlin GT', text: 'The fastest car in town', price: 6500, type: 'sport', style: 'sport' },
];

export const UPGRADES: Record<string, { name: string; text: string; price: number }> = {
  engine: { name: 'Engine', text: 'Quicker pick-up and a higher top speed in every vehicle', price: 900 },
  tyres: { name: 'Tyres', text: 'Sharper steering, more grip in the rain', price: 600 },
  armour: { name: 'Bodywork', text: 'Crashes do less damage', price: 700 },
  nitro: { name: 'Nitro tank', text: 'Nitro lasts longer', price: 800 },
};

export interface Business { id: string; name: string; text: string; price: number; income: number }
export const BUSINESSES: Business[] = [
  { id: 'lemonade', name: 'Lemonade cart', text: 'By the beach steps.', price: 800, income: 12 },
  { id: 'boards', name: 'Board rental', text: 'Surfboards and bikes.', price: 2000, income: 32 },
  { id: 'wash', name: 'Car wash', text: 'Very busy after it rains.', price: 4500, income: 75 },
  { id: 'cinema', name: 'Open-air cinema', text: 'Films under the palms.', price: 9000, income: 155 },
  { id: 'hotel', name: 'Bay View Hotel', text: 'The best address in town.', price: 20000, income: 360 },
];

/** what = which action counts; best = the highest single result counts instead of the sum */
export interface Challenge { id: string; what: string; text: string; goal: number; pay: number; best?: boolean }
export const CHALLENGES: Challenge[] = [
  { id: 'near10', what: 'near', text: '10 near misses', goal: 10, pay: 300 },
  { id: 'combo3', what: 'combo', text: 'A 3,000 point combo', goal: 3000, pay: 400, best: true },
  { id: 'drift8', what: 'drift', text: '8 long drifts', goal: 8, pay: 300 },
  { id: 'fare4', what: 'fare', text: 'Drive 4 taxi passengers', goal: 4, pay: 400 },
  { id: 'race1', what: 'race', text: 'Win a street race', goal: 1, pay: 500 },
  { id: 'jump3', what: 'jump', text: '3 stunt jumps', goal: 3, pay: 350 },
  { id: 'deliv3', what: 'deliver', text: 'Deliver 3 packages', goal: 3, pay: 350 },
  { id: 'shell3', what: 'shell', text: 'Find 3 seashells', goal: 3, pay: 300 },
  { id: 'van1', what: 'van', text: 'Crack an armoured van', goal: 1, pay: 500 },
];
