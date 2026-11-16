import { describe, expect, it } from 'vitest';
import { buildXOAuth2Payload, parseImapSearchUids, parsePop3UidList } from './job-alert-mailbox.js';

describe('job-alert mailbox protocol parsing', () => {
  it('extracts unique numeric IMAP UIDs from untagged search responses', () => {
    expect(parseImapSearchUids([
      '* SEARCH 12 14 14 100',
      'A0003 OK SEARCH completed',
      '* SEARCH 101'
    ])).toEqual(['12', '14', '100', '101']);
  });

  it('parses POP3 UIDL entries and rejects malformed lines', () => {
    expect(parsePop3UidList([
      '1 <first@example.com>',
      '2 stable-uid-2',
      'bad uid',
      '3 has spaces here'
    ])).toEqual([
      { messageNumber: 1, uid: '<first@example.com>' },
      { messageNumber: 2, uid: 'stable-uid-2' }
    ]);
  });
  
  it('builds a valid XOAUTH2 SASL payload', () => {
    const decoded = Buffer.from(buildXOAuth2Payload('user@example.com', 'access-token'), 'base64').toString('utf8');
    expect(decoded).toBe('user=user@example.com\\x01auth=Bearer access-token\\x01\\x01');
  });

  it('rejects control characters and oversized OAuth credentials', () => {
    expect(() => buildXOAuth2Payload('user\\r\\nAUTH', 'token')).toThrow('invalid');
    expect(() => buildXOAuth2Payload('user@example.com', 'x'.repeat(8193))).toThrow('invalid');
  });
});
