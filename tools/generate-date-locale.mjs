import { readFile, writeFile } from 'node:fs/promises';

const {cldr} = JSON.parse(await readFile(new URL('../research/upstreams.json', import.meta.url)));
const upstream = cldr.repository.replace('github.com', 'raw.githubusercontent.com') + '/' + cldr.commit;
const weekdays = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const digitSystems = ['latn', 'arab', 'deva', 'thai'];
const profiles = [
  ['EN_US', 'en', 'US'],
  ['EN_GB', 'en-GB', 'GB'],
  ['FR_FR', 'fr', 'FR'],
  ['JA_JP', 'ja', 'JP'],
  ['AR_EG', 'ar-EG', 'EG'],
  ['HI_IN', 'hi', 'IN'],
  ['HI_IN_INDIAN', 'hi', 'IN', 'indian'],
  ['TH_TH', 'th', 'TH'],
  ['TH_TH_BUDDHIST', 'th', 'TH', 'buddhist'],
];

const requests = new Map();
function download(path) {
  if (!requests.has(path)) {
    requests.set(path, (async () => {
      const response = await fetch(upstream + '/' + path, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
      return response.text();
    })());
  }
  return requests.get(path);
}

async function json(path) {
  return JSON.parse(await download('cldr-json/' + path));
}

function calendar(locale, name) {
  const pkg = name === 'gregorian' ? 'cldr-dates-full' : 'cldr-cal-' + name + '-full';
  return json(`${pkg}/main/${locale}/ca-${name}.json`).then(
    result => result.main[locale].dates.calendars[name],
  );
}

function rustStrings(strings, count) {
  return strings.map(value => JSON.stringify(value)).reduce((lines, value, index) => {
    if (index % count === 0) lines.push([]);
    lines.at(-1).push(value);
    return lines;
  }, []).map(line => '        ' + line.join(', ') + ',').join('\n');
}

function pattern(shortDate) {
  const segments = [...shortDate.matchAll(/([yMd])\1*/g)];
  const order = {
    Mdy: 'MonthDayYear', dMy: 'DayMonthYear', yMd: 'YearMonthDay',
  }[segments.map(segment => segment[1]).join('')];
  const [first, second, third] = segments;
  const between = (from, to) => shortDate.slice(from.index + from[0].length, to.index)
    .replace(/[\u061c\u200e\u200f]/g, '');
  if (!order || !between(first, second) || between(first, second) !== between(second, third)) {
    throw new Error('Date format cannot use the common separator: ' + shortDate);
  }
  return { order, separator: between(first, second) };
}

const [weekData, timeData, numberingSystems, license] = await Promise.all([
  json('cldr-core/supplemental/weekData.json').then(result => result.supplemental.weekData),
  json('cldr-core/supplemental/timeData.json').then(result => result.supplemental.timeData),
  json('cldr-core/supplemental/numberingSystems.json').then(result => result.supplemental.numberingSystems),
  download('LICENSE'),
]);

const declarations = await Promise.all(profiles.map(async ([name, locale, region, kind = 'gregorian']) => {
  const [dates, numbers, layout] = await Promise.all([
    calendar(locale, kind),
    json(`cldr-numbers-full/main/${locale}/numbers.json`).then(result => result.main[locale].numbers),
    json(`cldr-misc-full/main/${locale}/layout.json`).then(result => result.main[locale].layout),
  ]);
  const { order, separator } = pattern(dates.dateFormats.short);
  const hourCycle = { h: 'H12', H: 'H23' }[timeData[region]._preferred];
  const timeSeparator = dates.timeFormats.short.match(/[hH]+([^A-Za-z]+)m+/u)?.[1];
  const firstWeekday = weekdays.indexOf(weekData.firstDay[region] ?? weekData.firstDay['001']);
  const minimumWeekDays = Number(weekData.minDays[region] ?? weekData.minDays['001']);
  const months = Object.values(dates.months['stand-alone'].wide);
  const days = weekdays.map(day => dates.days.format.narrow[day]);
  const { am, pm } = dates.dayPeriods.format.wide;
  const digits = numbers.defaultNumberingSystem;
  const direction = layout.orientation.characterOrder;
  if (!hourCycle || !timeSeparator || firstWeekday < 0 || !Number.isInteger(minimumWeekDays)
      || months.length !== 12 || days.some(day => !day) || !am || !pm || !digitSystems.includes(digits)
      || !['right-to-left', 'left-to-right'].includes(direction)) {
    throw new Error('Incomplete CLDR date profile: ' + name);
  }
  const calendarVariant = kind[0].toUpperCase() + kind.slice(1);
  return `#[rustfmt::skip]
pub(super) const ${name}: LocaleProfile = LocaleProfile {
    calendar: Calendar::${calendarVariant},
    order: DateOrder::${order},
    hour_cycle: HourCycle::${hourCycle},
    rtl: ${direction === 'right-to-left'},
    date_separator: ${JSON.stringify(separator)},
    time_separator: ${JSON.stringify(timeSeparator)},
    am: ${JSON.stringify(am)},
    pm: ${JSON.stringify(pm)},
    months: [
${rustStrings(months, 3)}
    ],
    weekdays: [
${rustStrings(days, 7)}
    ],
    digits: ${digits.toUpperCase()},
    first_weekday: ${firstWeekday},
    minimum_week_days: ${minimumWeekDays},
};`;
}));

const digits = digitSystems.map(system => {
  const values = Array.from(numberingSystems[system]._digits);
  if (values.length !== 10) throw new Error('Expected ten digits: ' + system);
  return `pub(super) const ${system.toUpperCase()}: [&str; 10] = [${values.map(value => JSON.stringify(value)).join(', ')}];`;
});
const data = [
  '// Generated by tools/generate-date-locale.mjs.',
  `// CLDR ${cldr.version} (${cldr.commit}), Unicode-3.0.`,
  '// See ui/generated/licenses/unicode-cldr.LICENSE.',
  'use super::{Calendar, DateOrder, HourCycle, LocaleProfile};',
  '',
  ...digits,
  '',
  declarations.join('\n\n'),
  '',
].join('\n');

const check = process.argv.slice(2).includes('--check');
const generated = [
  ['../src/date_locale/data.rs', data],
  ['../ui/generated/licenses/unicode-cldr.LICENSE', license],
];
for (const [path, content] of generated) {
  const url = new URL(path, import.meta.url);
  if (check) {
    if ((await readFile(url, 'utf8')).replace(/\r\n/g, '\n') !== content.replace(/\r\n/g, '\n')) {
      throw new Error('Generated file differs: ' + path);
    }
  } else {
    await writeFile(url, content);
  }
}
