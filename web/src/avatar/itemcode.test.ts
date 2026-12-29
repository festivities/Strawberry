import { describe, expect, it } from 'vitest';
import {
  codeToId,
  faceOnly,
  idToCode,
  isAnimalOnly,
  isHumanOnly,
  itemArchiveKindFromId,
  itemAssetBasePath,
} from './itemcode';

describe('itemcode 1:1 mapping', () => {
  it('round-trips canonical human, animal, room, pet, and garden codes', () => {
    const samples: Array<[string, number, string]> = [
      ['CUHA00004', 224400004, 'custom'],
      ['CUHE0000L', 223800021, 'custom'],
      ['CUTO0011X', 225001365, 'dress'],
      ['CUPA000LO', 225200780, 'dress'],
      ['CUSH0009Q', 225300350, 'dress'],
      ['CAFA0005O', 233900204, 'custom'],
      ['RUGO007DR', 122009567, 'interior'],
      ['RUTI000EW', 121500536, 'tile'],
    ];
    for (const [code, expectedId, expectedKind] of samples) {
      const id = codeToId(code);
      expect(id).toBe(expectedId);
      expect(idToCode(expectedId)).toBe(code);
      expect(itemArchiveKindFromId(expectedId)).toBe(expectedKind);
      expect(itemAssetBasePath(code)).toBe(`/arts_item_${expectedKind}_${expectedId}`);
    }
  });

  it('rejects non-canonical or invalid codes', () => {
    expect(codeToId('cuha00004')).toBeNull();
    expect(codeToId('BAD')).toBeNull();
    expect(codeToId('CUXX00001')).toBeNull();
    expect(idToCode(0)).toBeNull();
  });

  it('classifies species-restricted codes accurately', () => {
    expect(isHumanOnly('CUHA00004')).toBe(true);
    expect(isHumanOnly('CUTO0011X')).toBe(false);
    expect(isAnimalOnly('CAFA0005O')).toBe(true);
    expect(isAnimalOnly('CATO000L8')).toBe(false);
  });
});

it('keeps the face when hair and clothes come off', () => {
  expect(faceOnly(['CUHE0000M', 'CUEY000K3', 'CUHA002GJ', 'CUTO0011X', 'CUAE00001'])).toEqual(['CUHE0000M', 'CUEY000K3']);
  expect(faceOnly(['CAFA0005O', 'CAEA00001', 'CATL00001', 'CATO000L9'])).toEqual(['CAFA0005O', 'CAEA00001', 'CATL00001']);
});
