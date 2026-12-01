import { describe, expect, it } from 'vitest';
import { decodeTextEntities } from './text-entities.js';

describe('text entity decoding', () => {
  it('decodes the named, decimal, and hexadecimal entities used by source adapters', () => {
    expect(decodeTextEntities('&amp; &lt; &gt; &quot; &apos; &#39; &#65; &#x1F600;'))
      .toBe('& < > " ' + "'" + ' ' + "'" + ' A 😀');
  });

  it('drops invalid numeric code points without changing undecodable text', () => {
    expect(decodeTextEntities('&#0;|&#x110000;|&#unknown;')).toBe('||&#unknown;');
  });
});
