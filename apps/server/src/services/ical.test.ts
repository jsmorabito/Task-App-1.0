import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { escapeText, foldLine, renderCalendar, type CalendarEntry } from './ical';

const entry = (over: Partial<CalendarEntry> = {}): CalendarEntry => ({
  id: '0b6c1f9e-1111-4222-8333-444455556666',
  identifier: 'TSK-12',
  title: 'Renew passport',
  description: null,
  dueDate: '2026-09-23',
  dueTime: null,
  updatedAt: new Date(Date.UTC(2026, 8, 20, 18, 30, 5, 123)),
  ...over,
});
const opts = {
  name: 'Task App',
  baseUrl: 'https://tasks.example',
  now: new Date(Date.UTC(2026, 8, 23, 7, 15)),
};

describe('calendar feed', () => {
  it('renders one all-day event per entry, with CRLF line endings', () => {
    const ics = renderCalendar([entry()], opts);
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
    assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
    assert.ok(!/[^\r]\n/.test(ics), 'every newline is CRLF');
    for (const line of [
      'UID:0b6c1f9e-1111-4222-8333-444455556666@task-app',
      'DTSTAMP:20260923T071500Z',
      'LAST-MODIFIED:20260920T183005Z',
      'DTSTART;VALUE=DATE:20260923',
      'DTEND;VALUE=DATE:20260924',
      'SUMMARY:TSK-12 Renew passport',
      'DESCRIPTION:https://tasks.example/issue/TSK-12',
      'URL:https://tasks.example/issue/TSK-12',
    ]) {
      assert.ok(ics.includes(`\r\n${line}\r\n`), line);
    }
  });

  it('ends all-day events on the next day across month and year ends', () => {
    assert.match(
      renderCalendar([entry({ dueDate: '2026-12-31' })], opts),
      /DTEND;VALUE=DATE:20270101/,
    );
    assert.match(
      renderCalendar([entry({ dueDate: '2028-02-28' })], opts),
      /DTEND;VALUE=DATE:20280229/,
    );
  });

  it('puts the description before the link', () => {
    const ics = renderCalendar([entry({ description: 'Bring photos\n' })], opts);
    assert.ok(ics.includes('DESCRIPTION:Bring photos\\n\\nhttps://tasks.example/issue/TSK-12'));
  });

  it('renders a timed event as floating local DATE-TIME, 30 minutes long', () => {
    const ics = renderCalendar([entry({ dueTime: '14:30' })], opts);
    assert.ok(ics.includes('\r\nDTSTART:20260923T143000\r\n'));
    assert.ok(ics.includes('\r\nDTEND:20260923T150000\r\n'));
    assert.ok(!ics.includes('DTSTART;VALUE=DATE'));
  });

  it('rolls a timed event past midnight into the next day', () => {
    const ics = renderCalendar([entry({ dueDate: '2026-09-23', dueTime: '23:45' })], opts);
    assert.ok(ics.includes('\r\nDTSTART:20260923T234500\r\n'));
    assert.ok(ics.includes('\r\nDTEND:20260924T001500\r\n'));
  });

  it('renders an empty calendar', () => {
    assert.ok(!renderCalendar([], opts).includes('VEVENT'));
  });

  it('escapes TEXT values', () => {
    assert.equal(escapeText('a, b; c\\d\ne\r\nf'), 'a\\, b\\; c\\\\d\\ne\\nf');
  });

  it('folds long lines at 75 octets without splitting characters', () => {
    const line = `SUMMARY:${'é'.repeat(100)}`;
    const folded = foldLine(line);
    const parts = folded.split('\r\n');
    assert.ok(parts.length > 1);
    for (const p of parts) assert.ok(Buffer.byteLength(p) <= 75, p);
    assert.equal(parts.map((p, i) => (i ? p.slice(1) : p)).join(''), line);
    assert.equal(foldLine('SHORT'), 'SHORT');
  });
});
