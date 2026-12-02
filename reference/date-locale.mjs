import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  BuddhistCalendar, CalendarDate, CalendarDateTime, GregorianCalendar, IndianCalendar,
  toCalendar, toZoned,
} from '@internationalized/date';

const fixture = JSON.parse(await readFile(new URL('../examples/date-locale-consumer/cases.json', import.meta.url)));
const pinned = JSON.parse(await readFile(new URL('./node_modules/@internationalized/date/package.json', import.meta.url)));
assert.equal(pinned.version, '3.12.4');
assert.equal(pinned.gitHead, '0a2a7e68e4d896b3ac46c3647fe48fac9ea3ae2e');

for (const {zone, wall, earlier, later, kind} of fixture.zones) {
  const input = new CalendarDateTime(...wall);
  const resolve = policy => toZoned(input, zone, policy);
  function verify(policy, [expectedWall, offsetSeconds, unixSeconds]) {
    const value = resolve(policy);
    assert.deepEqual([value.year, value.month, value.day, value.hour, value.minute, value.second], expectedWall);
    assert.equal(value.offset, offsetSeconds * 1000);
    assert.equal(value.toDate().getTime(), unixSeconds * 1000);
  }
  verify('earlier', earlier);
  verify('later', later);
  verify('compatible', kind === 'gap' ? later : earlier);
  if (kind === 'ordinary') verify('reject', earlier);
  else assert.throws(() => resolve('reject'), RangeError);
}

for (const {iso, indian, buddhist} of fixture.dates) {
  for (const [calendar, expected] of [[new IndianCalendar(), indian], [new BuddhistCalendar(), buddhist]]) {
    const converted = toCalendar(new CalendarDate(...iso), calendar);
    if (calendar.identifier === 'buddhist' && expected[0] > 9999) {
      assert.deepEqual([converted.year, converted.month, converted.day], [9999, ...expected.slice(1)]);
      continue;
    }
    assert.deepEqual([converted.year, converted.month, converted.day], expected);
    const roundTrip = toCalendar(new CalendarDate(calendar, ...expected), new GregorianCalendar());
    assert.deepEqual([roundTrip.year, roundTrip.month, roundTrip.day], iso);
  }
}
assert.equal(new CalendarDate(new IndianCalendar(), 1946, 1, 31).set({ year: 1945 }).day, 30);
const sakaMonthEnd = new CalendarDate(new IndianCalendar(), 1946, 1, 31);
assert.deepEqual([sakaMonthEnd.add({ months: 1 }).month, sakaMonthEnd.add({ months: 1 }).day], [2, 31]);

const periodDifferences = [];
for (const expected of fixture.locales) {
  const {tag} = expected;
  const sample = new Date('2024-03-26T09:00:00Z');
  const formatter = new Intl.DateTimeFormat(tag, { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
  assert.equal(formatter.resolvedOptions().calendar, expected.calendar, tag);
  assert.equal(formatter.formatToParts(sample).filter(part => ['year', 'month', 'day'].includes(part.type))
    .map(part => part.type[0]).join(''), expected.order, tag);
  const nf = new Intl.NumberFormat(tag, { useGrouping: false });
  assert.equal(Array.from({length: 10}, (_, index) => nf.format(index)).join(''), expected.digits, tag);
  const loc = new Intl.Locale(tag);
  const week = loc.getWeekInfo();
  assert.equal(week.firstDay % 7, expected.week[0], tag);
  assert.equal(loc.getTextInfo().direction === 'rtl', expected.rtl ?? false, tag);
  const hour = new Intl.DateTimeFormat(tag, {hour: 'numeric', timeZone: 'UTC'});
  assert.equal(hour.resolvedOptions().hourCycle, expected.cycle, tag);
  const month = new Intl.DateTimeFormat(tag, { month: 'long', timeZone: 'UTC' });
  assert.equal(month.format(sample), expected.month, tag);
  const period = new Intl.DateTimeFormat(tag, { hour: 'numeric', hourCycle: 'h12', timeZone: 'UTC' });
  const labels = [sample, new Date('2024-03-26T18:00:00Z')].map(date => period.formatToParts(date)
    .find(part => part.type === 'dayPeriod').value);
  if (labels.some((label, index) => label !== expected.periods[index])) {
    periodDifferences.push({tag, cldrWide: expected.periods, intlNumericHour: labels});
  }
}

console.log(JSON.stringify({
  reference: pinned.version,
  node: process.versions.node,
  icu: process.versions.icu,
  cldr: process.versions.cldr,
  tzdb: process.versions.tz,
  zones: fixture.zones.length,
  calendarDates: fixture.dates.length,
  locales: fixture.locales.length,
  periodDifferences,
}));
