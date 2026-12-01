import { wrapCellText } from '../src/TextNode';

const measure = (text: string) => [...text].length * 10;

test('wraps Chinese headings at the available cell width and preserves explicit line breaks', () => {
  expect(wrapCellText('表头文字\n\n甲乙丙', 20, measure)).toEqual(['表头', '文字', '', '甲乙', '丙']);
});

test('keeps words together when possible and handles a cell narrower than a character', () => {
  expect(wrapCellText('Sales total', 60, measure)).toEqual(['Sales', 'total']);
  expect(wrapCellText('测量', 4, measure)).toEqual(['测', '量']);
});
