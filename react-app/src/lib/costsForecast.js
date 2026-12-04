import { isHoliday } from '../utils/holidays.js';
import { meterUsageSeries } from './costEngine.js';
import { COST_METER_BASES } from './costsMonthSummary.js';
import { VEHICLES } from './vehicles.js';

const vehicleMeters = new Set(VEHICLES.map(vehicle => vehicle.key));
const readingEndpoints = new Set(['ok', 'missing_baseline', 'reset']);
const historyMonths = 3;
const maxReadingGap = 7;
const minSamples = 2;

function localDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function dayType(date) {
  const weekday = date.getDay();
  if (isHoliday(date)) return { exact: 'holiday', group: 'off' };
  return { exact: weekday, group: weekday === 0 || weekday === 6 ? 'off' : 'work' };
}

function isNoDriving(base, raw) {
  const value = String(raw ?? '').trim();
  return vehicleMeters.has(base) && (value === '-' || value === '—');
}

export function buildMeterUsageProfiles(previousRows, year, month) {
  const rowsByDate = new Map(previousRows.map(row => [row.entry_date, row]));
  const firstDay = new Date(year, month - 1 - historyMonths, 1);
  const monthStart = new Date(year, month - 1, 1);
  const history = [];
  for (const date = new Date(firstDay); date < monthStart; date.setDate(date.getDate() + 1)) {
    history.push({ ...dayType(date), row: rowsByDate.get(localDateKey(date)) });
  }

  return Object.fromEntries(COST_METER_BASES.map(base => {
    const readings = history.map(day => day.row?.[`${base}_end`]);
    const series = meterUsageSeries(readings, null, history.map(day => day.row?.[`${base}_reset`]));
    const samples = new Map();
    const addSample = (day, usage) => {
      for (const key of [day.exact, day.group]) {
        const bucket = samples.get(key) || { sum: 0, count: 0 };
        bucket.sum += usage;
        bucket.count += 1;
        samples.set(key, bucket);
      }
    };

    let previous = -1;
    for (const [index, reading] of series.entries()) {
      if (isNoDriving(base, readings[index])) addSample(history[index], 0);
      if (!readingEndpoints.has(reading.status)) continue;

      if (reading.status === 'ok' && index - previous <= maxReadingGap) {
        // A cumulative delta can span several days. Share it across those days;
        // for vehicles, include an off day only when it has a recorded odometer.
        const covered = history.slice(previous + 1, index + 1).filter((day, offset) => (
          !vehicleMeters.has(base) || day === history[index]
          || (day.group === 'work' && !isNoDriving(base, readings[previous + 1 + offset]))
        ));
        for (const day of covered) addSample(day, reading.usage / covered.length);
      }

      previous = index;
    }

    return [base, new Map([...samples].filter(([, sample]) => sample.count >= minSamples)
      .map(([key, sample]) => [key, sample.sum / sample.count]))];
  }));
}

export function projectMeterUsage({ days, dailyData, meterSeries, profiles, settings }) {
  const types = days.map(day => dayType(new Date(`${day}T00:00:00`)));
  const byMeter = {};
  let hasEstimates = false;
  let hasGaps = false;

  for (const base of COST_METER_BASES) {
    const additions = Array(days.length).fill(0);
    byMeter[base] = additions;
    if (base === 'gas_prod' && Number.isFinite(settings.gas_prod_invoice_net) && settings.gas_prod_invoice_net >= 0) continue;

    // Earlier gaps are already covered by the next cumulative reading.
    const lastReading = meterSeries[base].findLastIndex(reading => readingEndpoints.has(reading.status));
    const profile = profiles[base];
    for (let index = lastReading + 1; index < days.length; index += 1) {
      if (isNoDriving(base, dailyData[days[index]]?.[`${base}_end`])) continue;
      const { exact, group } = types[index];
      const estimate = profile?.get(exact) ?? profile?.get(group);
      if (estimate !== undefined) {
        additions[index] = estimate;
        hasEstimates = true;
      } else if (group === 'work' || !vehicleMeters.has(base)) {
        hasGaps = true;
      }
    }
  }

  return { byMeter, gasProdUsage: byMeter.gas_prod.reduce((sum, usage) => sum + usage, 0), hasEstimates, hasGaps };
}
