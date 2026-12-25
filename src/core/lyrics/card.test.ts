import { expect, it } from 'vitest';
import { wrap } from './card';

it('wraps words to the card and splits text without spaces', () => {
  const measure = (text: string) => text.length;
  expect(wrap('one two three', 8, measure)).toEqual(['one two', 'three']);
  expect(wrap('古池や蛙飛び込む水の音', 5, measure)).toEqual(['古池や蛙飛', 'び込む水の', '音']);
  expect(wrap('  ', 5, measure)).toEqual([]);
});
