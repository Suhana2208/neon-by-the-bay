// Every kind of vehicle in town and how it drives.

export type VehicleType = 'car' | 'truck' | 'bus' | 'moto' | 'bike';

export interface VehicleSpec {
  /** top speed (metres per second) */
  max: number;
  /** how quickly it speeds up */
  acc: number;
  /** how quickly it steers */
  turn: number;
  /** how close things can get before they bump (radius) */
  r: number;
  /** half its length and half its width, for crashes */
  len: number;
  wid: number;
  /** how far behind and how high the camera sits */
  cam: number;
  camH: number;
  /** how much damage it takes before it is wrecked */
  hp: number;
  /** heavy vehicles (truck, bus) push cars out of the way */
  heavy?: 1;
  /** two wheels: you can see the rider, and a hard crash throws you off */
  two?: 1;
  /** you pedal it (bicycle) */
  pedal?: 1;
  /** how fast the computer drives it in traffic */
  ai: number;
}

export const VT: Record<VehicleType, VehicleSpec> = {
  car: { max: 42, acc: 16, turn: 1.7, r: 1.6, len: 2.2, wid: 1, cam: 11, camH: 5, hp: 100, ai: 13 },
  truck: { max: 30, acc: 9, turn: 1.15, r: 2.2, len: 3.8, wid: 1.3, cam: 15, camH: 6.5, hp: 220, heavy: 1, ai: 11 },
  bus: { max: 25, acc: 7, turn: 0.95, r: 2.6, len: 5.7, wid: 1.35, cam: 18, camH: 7.5, hp: 260, heavy: 1, ai: 10 },
  moto: { max: 52, acc: 24, turn: 2.3, r: 0.9, len: 1.1, wid: 0.45, cam: 7, camH: 3.2, hp: 60, two: 1, ai: 14 },
  bike: { max: 14, acc: 8, turn: 2.6, r: 0.7, len: 0.9, wid: 0.35, cam: 6, camH: 3, hp: 40, two: 1, pedal: 1, ai: 6.5 },
};

/** What we call each vehicle on screen. */
export const NAMES: Record<VehicleType, string> = {
  car: 'car',
  truck: 'truck',
  bus: 'bus',
  moto: 'motorbike',
  bike: 'bicycle',
};

/** Paint colours for cars. */
export const CAR_COLOURS = [0xff6b5b, 0x1fb5a8, 0xffd23f, 0xf7f4ee, 0x3a86ff, 0x2b2d42, 0xff9fb2, 0x8ac926, 0xff9f1c];

/** What gets parked by the roadside (more of a kind = more common). */
export const PARKED: VehicleType[] = ['car', 'car', 'car', 'car', 'car', 'car', 'car', 'truck', 'moto', 'moto', 'bike', 'bike', 'bike', 'bike'];

/** What drives around in traffic. */
export const TRAFFIC: VehicleType[] = ['car', 'car', 'car', 'car', 'car', 'car', 'car', 'car', 'car', 'truck', 'truck', 'bus', 'bus', 'moto', 'moto', 'bike'];
