import { expect, it } from 'vitest';
import { tipsHtml } from './cherrysTips';

const tip = (title: string, over = {}) => ({ title, description: 'text', image: '', eventPeriodTxt: '', linkType: '', ...over });
const numbers = (html: string) =>
  html.split('class="lp-tip"').slice(1).map((c) => [...c.matchAll(/--n:(\d)/g)].map((m) => m[1]).join(''));

it('numbers the tips downwards, in two digits up to 99 and then three', () => {
  expect(numbers(tipsHtml([tip('a'), tip('b'), tip('c')]))).toEqual(['03', '02', '01']);
  expect(numbers(tipsHtml(Array.from({ length: 101 }, () => tip('x')))).slice(0, 3)).toEqual(['101', '100', '99']);
});

it("shows Cherry's own banner until a tip brings a picture", () => {
  expect(tipsHtml([tip('a')])).toMatch(/disabled><img[^>]*cherrytips_img_banner01/);
  const html = tipsHtml([tip('a'), tip('b', { image: '/tips/b.png' })]);
  expect(html).toMatch(/Cherry's Tips" ><img[^>]*src="\/tips\/b\.png"/);
});

it('has a period line only for a tip with a period', () => {
  expect(tipsHtml([tip('a')])).not.toContain('Until');
  expect(tipsHtml([tip('<a>', { eventPeriodTxt: '2/27 ~ 3/3' })])).toMatch(/&lt;a&gt;.*<b>Until<\/b>2\/27 ~ 3\/3/s);
});
