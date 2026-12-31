import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseReminder, reminderFromNow, reminderPresets } from './reminders';

// Wednesday, 30 Sep 2026, 1:14 PM local.
const now = new Date(2026, 8, 30, 13, 14, 25);
const local = (y: number, mo: number, d: number, h = 9, mi = 0) => new Date(y, mo - 1, d, h, mi);
const parse = (text: string) => parseReminder(text, now)?.getTime();

describe('reminderPresets', () => {
  it("offers the menu's choices", () => {
    const [hour, tomorrow, nextWeek, month] = reminderPresets(now).map((p) => p.at.getTime());
    assert.equal(hour, local(2026, 9, 30, 14, 14).getTime());
    assert.equal(tomorrow, local(2026, 10, 1).getTime());
    assert.equal(nextWeek, local(2026, 10, 5).getTime()); // Monday
    assert.equal(month, local(2026, 10, 30).getTime());
  });

  it('clamps a month from the 31st', () => {
    const [, , , month] = reminderPresets(new Date(2026, 0, 31, 10));
    assert.equal(month!.at.getTime(), local(2026, 2, 28).getTime());
  });
});

describe('parseReminder', () => {
  it('reads the placeholder examples', () => {
    assert.equal(parse('4 pm'), local(2026, 9, 30, 16).getTime());
    assert.equal(parse('2 days'), local(2026, 10, 2).getTime());
    assert.equal(parse('in 5 weeks'), local(2026, 11, 4).getTime());
  });

  it('reads relative amounts', () => {
    assert.equal(parse('3h'), local(2026, 9, 30, 16, 14).getTime());
    assert.equal(parse('in 30 minutes'), local(2026, 9, 30, 13, 44).getTime());
    assert.equal(parse('an hour'), local(2026, 9, 30, 14, 14).getTime());
    assert.equal(parse('a week'), local(2026, 10, 7).getTime());
    assert.equal(parse('2 months'), local(2026, 11, 30).getTime());
    assert.equal(parse('1 year'), local(2027, 9, 30).getTime());
  });

  it('puts a past time of day on tomorrow', () => {
    assert.equal(parse('9am'), local(2026, 10, 1, 9).getTime());
    assert.equal(parse('16:30'), local(2026, 9, 30, 16, 30).getTime());
    assert.equal(parse('noon'), local(2026, 10, 1, 12).getTime());
  });

  it('reads days, with an optional time', () => {
    assert.equal(parse('tomorrow'), local(2026, 10, 1).getTime());
    assert.equal(parse('tomorrow at 4pm'), local(2026, 10, 1, 16).getTime());
    assert.equal(parse('Friday'), local(2026, 10, 2).getTime());
    assert.equal(parse('wed'), local(2026, 10, 7).getTime()); // never today
    assert.equal(parse('next monday 10:30am'), local(2026, 10, 5, 10, 30).getTime());
    assert.equal(parse('next week'), local(2026, 10, 5).getTime());
    assert.equal(parse('today 5pm'), local(2026, 9, 30, 17).getTime());
  });

  it('reads a bare hour after a day, 1–6 as the afternoon', () => {
    assert.equal(parse('next monday at 10'), local(2026, 10, 5, 10).getTime());
    assert.equal(parse('friday 10'), local(2026, 10, 2, 10).getTime());
    assert.equal(parse('tomorrow at 4'), local(2026, 10, 1, 16).getTime());
    assert.equal(parse('tomorrow 18'), local(2026, 10, 1, 18).getTime());
    assert.equal(parse('oct 5 10'), local(2026, 10, 5, 10).getTime());
    assert.equal(parse('tomorrow 24'), undefined);
  });

  it('reads calendar dates, rolling past ones to next year', () => {
    assert.equal(parse('oct 5'), local(2026, 10, 5).getTime());
    assert.equal(parse('5th of October 2pm'), local(2026, 10, 5, 14).getTime());
    assert.equal(parse('sep 1'), local(2027, 9, 1).getTime());
    assert.equal(parse('sep 30 6pm'), local(2026, 9, 30, 18).getTime());
  });

  it('rejects what it cannot read or what is past', () => {
    for (const text of [
      '',
      'soon',
      '4',
      '13pm',
      'feb 30',
      'today 9am',
      'monkey',
      '25:00',
      'in 5',
    ]) {
      assert.equal(parse(text), undefined, text);
    }
  });
});

describe('reminderFromNow', () => {
  const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
  it('picks the largest sensible unit', () => {
    assert.equal(reminderFromNow(later(0.2), now), 'in a minute');
    assert.equal(reminderFromNow(later(1), now), '1 minute from now');
    assert.equal(reminderFromNow(later(45), now), '45 minutes from now');
    assert.equal(reminderFromNow(later(21 * 60 - 14), now), '21 hours from now');
    assert.equal(reminderFromNow(later(23 * 60 + 40), now), '24 hours from now');
    assert.equal(reminderFromNow(later(3 * 1440), now), '3 days from now');
    assert.equal(reminderFromNow(later(14 * 1440), now), '2 weeks from now');
    assert.equal(reminderFromNow(later(60 * 1440), now), '2 months from now');
  });
});
