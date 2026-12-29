import { expect, it } from 'vitest';
import { shareText } from './shareLink';

it('writes what the original copies, with the name of the site', () => {
  expect(shareText('room', 'LINE PLAY', 'https://play.example.org/?room=12')).toBe("Come visit my avatar's room!\n #LINEPLAY https://play.example.org/?room=12");
  expect(shareText('diary', 'My Play', 'https://play.example.org/?diary=12')).toBe('Check out my diary for the latest news about my avatar!\n #MyPlay https://play.example.org/?diary=12');
});
