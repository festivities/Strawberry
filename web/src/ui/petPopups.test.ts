import { describe, expect, it } from 'vitest';
import type { PetSpecies } from '../net/gameApi';
import { petState, remainText } from './petPopups';

const pet = (over: Partial<PetSpecies>) => ({ level: 0, petSleepingYn: false, representYn: false, arrangedYn: false, exposureYn: false, ...over }) as PetSpecies;

describe('pet popups', () => {
  it('names what a pet is up to', () => {
    expect([
      petState(pet({}), false),
      petState(pet({ arrangedYn: true }), false),
      petState(pet({ arrangedYn: true, exposureYn: true }), false),
      petState(pet({ level: 1 }), false),
      petState(pet({ level: 1 }), true),
      petState(pet({ level: 1, representYn: true }), false),
      petState(pet({ level: 1, petSleepingYn: true }), true),
    ]).toEqual(['Not sure', 'Out and About', 'Visiting a Room', 'Wandering', 'My Pet', 'My Pet', 'Sleeping']);
  });

  it('tells the time left in its two largest parts', () => {
    expect([90_000_000, 86_160_000, 3_600_000, 61_000, 60_000, 900, -5].map(remainText)).toEqual(['1d 1h', '23h 56m', '1h 0m', '1m', '1m', '1s', '0s']);
  });
});
