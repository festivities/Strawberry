import { describe, expect, it } from 'vitest';
import { dressed } from './faceShop';

const worn = ['CUHE0000M', 'CUEY000K3', 'CUHA002GJ', 'CUON0059S'];
const picks = new Map([['EY', 'CUEY000K4']]);
const gown = ['CUTO0011X', 'CUPA000LO'];

describe('Face Shop', () => {
  it('shows the own clothes with the new face at the entrance and before paying', () => {
    expect(dressed(3, worn, picks, gown).sort()).toEqual(['CUHE0000M', 'CUEY000K4', 'CUHA002GJ', 'CUON0059S'].sort());
  });

  it('puts the gown on while choosing; hair is a part of the face', () => {
    expect(dressed(2, worn, picks, gown).sort()).toEqual(['CUHE0000M', 'CUEY000K4', 'CUHA002GJ', ...gown].sort());
  });

  it('keeps the ears and the tail of an animal', () => {
    expect(dressed(2, ['CAFA0005O', 'CAEA00001', 'CATL00001', 'CATO000L9'], new Map(), ['CATO000L8']).sort()).toEqual(['CAEA00001', 'CAFA0005O', 'CATL00001', 'CATO000L8']);
  });
});
