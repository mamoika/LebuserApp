import i18n from '../i18n/index.js';

export function getEaster(year) {
  const f = Math.floor,
        G = year % 19,
        C = f(year / 100),
        H = (C - f(C / 4) - f((8 * C + 13) / 25) + 19 * G + 15) % 30,
        I = H - f(H / 28) * (1 - f(29 / (H + 1)) * f((21 - G) / 11)),
        J = (year + f(year / 4) + I + 2 - C + f(C / 4)) % 7,
        L = I - J,
        month = 3 + f((L + 40) / 44),
        day = L + 28 - 31 * f(month / 4);
  return new Date(year, month - 1, day);
}

export function getHolidays(year) {
  const easter = getEaster(year);
  
  const easterMonday = new Date(easter);
  easterMonday.setDate(easter.getDate() + 1);

  const corpusChristi = new Date(easter);
  corpusChristi.setDate(easter.getDate() + 60);

  const holidays = [
    { name: i18n.t('dates.holidays.newYear'), date: new Date(year, 0, 1) },
    { name: i18n.t('dates.holidays.epiphany'), date: new Date(year, 0, 6) },
    { name: i18n.t('dates.holidays.easter'), date: easter },
    { name: i18n.t('dates.holidays.easterMonday'), date: easterMonday },
    { name: i18n.t('dates.holidays.labourDay'), date: new Date(year, 4, 1) },
    { name: i18n.t('dates.holidays.constitutionDay'), date: new Date(year, 4, 3) },
    { name: i18n.t('dates.holidays.pentecost'), date: new Date(easter.getTime() + 49 * 24 * 60 * 60 * 1000) },
    { name: i18n.t('dates.holidays.corpusChristi'), date: corpusChristi },
    { name: i18n.t('dates.holidays.assumption'), date: new Date(year, 7, 15) },
    { name: i18n.t('dates.holidays.allSaints'), date: new Date(year, 10, 1) },
    { name: i18n.t('dates.holidays.independenceDay'), date: new Date(year, 10, 11) },
    ...(year >= 2025 ? [{ name: i18n.t('dates.holidays.christmasEve'), date: new Date(year, 11, 24) }] : []),
    { name: i18n.t('dates.holidays.christmasFirst'), date: new Date(year, 11, 25) },
    { name: i18n.t('dates.holidays.christmasSecond'), date: new Date(year, 11, 26) }
  ];

  return holidays;
}

// Święta liczymy raz na rok i język. isHoliday jest wołane tysiące razy na render
// (Grafik, Koszty, normy), a budowanie listy od zera kosztuje ~14 µs na wywołanie.
const holidayCache = new Map();

function holidaysByDay(year) {
  const key = `${year}|${i18n.language || ''}`;
  let byDay = holidayCache.get(key);
  if (!byDay) {
    byDay = new Map(getHolidays(year).map(holiday => [
      `${holiday.date.getMonth()}-${holiday.date.getDate()}`,
      holiday,
    ]));
    holidayCache.set(key, byDay);
  }
  return byDay;
}

export function isHoliday(dateObj) {
  return holidaysByDay(dateObj.getFullYear()).get(`${dateObj.getMonth()}-${dateObj.getDate()}`);
}
