import {keyboardOptions, shownText} from '../src/ui/typing';

describe('a text box while nobody types in it', () => {
  it('shows what was typed, or its example text', () => {
    expect(shownText('demo', '192.168.1.20:8484')).toBe('demo');
    expect(shownText('', '192.168.1.20:8484')).toBe('192.168.1.20:8484');
    expect(shownText('')).toBe('');
  });

  it('never shows a password', () => {
    expect(shownText('abc', '', true)).toBe('•••');
    expect(shownText('', '', true)).toBe('');
  });
});

describe("the keyboard's title", () => {
  it('is the name of the box', () => {
    expect(keyboardOptions('Reelhouse address')).toBe('title:Reelhouse address');
  });

  it('keeps commas and colons out, which Vega reads as more options', () => {
    expect(keyboardOptions('Name, wifi:true')).toBe('title:Name wifi true');
  });
});
