import { expect, it } from 'vitest';
import { equip, type Places } from './equip';

// Hat 6, glasses 9, earrings 10, bag 30; a top 0, trousers 1, shoes 2, a dress 50.
const places: Places = new Map([
  ['CAAH00001', 6],
  ['CAAH00002', 6],
  ['CAAH00003', 9],
  ['CAAE00001', 10],
  ['CAAE00002', 30],
  ['CUTO00001', 0],
  ['CUPA00001', 1],
  ['CUSH00001', 2],
  ['CUON00001', 50],
]);
const wear = (...codes: string[]) => codes.reduce<string[]>((worn, c) => equip(c, worn, places), []);

it('wears accessories in different places together, and one in each place', () => {
  expect(wear('CAAH00001', 'CAAH00003', 'CAAE00001', 'CAAE00002')).toHaveLength(4);
  expect(wear('CAAH00001', 'CAAH00003', 'CAAH00002')).toEqual(['CAAH00003', 'CAAH00002']);
});

it('puts a dress in the place of top and trousers, not of shoes or accessories', () => {
  expect(wear('CUTO00001', 'CUPA00001', 'CUSH00001', 'CAAH00001', 'CUON00001')).toEqual(['CUSH00001', 'CAAH00001', 'CUON00001']);
  expect(wear('CUON00001', 'CUTO00001')).toEqual(['CUTO00001']);
});

it('takes a worn piece off with a second tap, but never a part of the face or the hair', () => {
  expect(wear('CAAH00001', 'CUTO00001', 'CAAH00001', 'CUTO00001')).toEqual([]);
  expect(wear('CUHA00001', 'CUHA00001')).toEqual(['CUHA00001']);
  expect(wear('CUHA00001', 'CUHA00002')).toEqual(['CUHA00002']);
});

it('goes by the kind when an item has no file', () => {
  expect(equip('CAAH00009', ['CAAH00001', 'CAAE00001'], places)).toEqual(['CAAE00001', 'CAAH00009']);
});
