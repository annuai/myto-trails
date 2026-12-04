import { describe, expect, it } from 'vitest';
import { shareText } from './shareText';

describe('shareText', () => {
  it('keeps what Android sends, text with the link in it', () => { expect(shareText({ text: 'Cubbon Park\nhttps://maps.app.goo.gl/x', webUrl: 'https://maps.app.goo.gl/x' })).toBe('Cubbon Park\nhttps://maps.app.goo.gl/x'); });
  it('puts the title first and the link after when iOS sends them apart', () => { expect(shareText({ text: null, webUrl: 'https://maps.app.goo.gl/x', meta: { title: 'Cubbon Park' } })).toBe('Cubbon Park\nhttps://maps.app.goo.gl/x'); });
  it('does not repeat a title already in the text', () => { expect(shareText({ text: 'Cubbon Park\nhttps://maps.app.goo.gl/x', meta: { title: 'Cubbon Park' } })).toBe('Cubbon Park\nhttps://maps.app.goo.gl/x'); });
  it('is empty for nothing', () => { expect(shareText({})).toBe(''); });
});
