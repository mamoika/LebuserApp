import assert from 'node:assert/strict';
import test from 'node:test';
import { meterUsageSeries } from './costEngine.js';
import { buildMeterUsageProfiles, projectMeterUsage } from './costsForecast.js';
import { COST_METER_BASES } from './costsMonthSummary.js';

test('usage profiles use the previous three months and distinguish weekdays, weekends and holidays', () => {
  const history = [{ entry_date: '2026-08-31', elec_end: 99999 }];
  let reading = 100;
  for (const date = new Date(Date.UTC(2026, 8, 1)); date.getUTCMonth() <= 10; date.setUTCDate(date.getUTCDate() + 1)) {
    const key = date.toISOString().slice(0, 10);
    const weekday = date.getUTCDay();
    const isHoliday = key === '2026-11-01' || key === '2026-11-11';
    const reset = key === '2026-11-21';
    reading = reset ? 5 : reading + (isHoliday ? 1 : weekday === 6 ? 2 : weekday === 0 ? 3 : weekday + 10);
    history.push({ entry_date: key, elec_end: reading, elec_reset: reset });
  }
  const profiles = buildMeterUsageProfiles(history.reverse(), 2026, 12);
  assert.equal(profiles.elec.get(1), 11);
  assert.equal(profiles.elec.get(2), 12);
  assert.equal(profiles.elec.get(6), 2);
  assert.equal(profiles.elec.get(0), 3);
  assert.equal(profiles.elec.get('holiday'), 1);
  assert.equal(profiles.water.size, 0);
});

test('historical vehicle readings spanning no-driving dates share a single delta across workdays', () => {
  const profiles = buildMeterUsageProfiles([
    { entry_date: '2026-11-30', merc_end: 260 },
    { entry_date: '2026-11-27', merc_end: 240 },
    { entry_date: '2026-11-26', merc_end: '—' },
    { entry_date: '2026-11-23', merc_end: 180 },
  ], 2026, 12);
  assert.equal(profiles.merc.get('work'), 16); // 80 km across four driving days and one explicit zero
  assert.equal(profiles.merc.get('off'), undefined);
});

test('current projection fills only the missing tail and keeps invoice gas and missed trips out of estimates', () => {
  const days = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'];
  const dailyData = { '2026-12-23': { elec_end: 130 }, '2026-12-24': { merc_end: '-' } };
  const profiles = {
    elec: new Map([['work', 10], ['holiday', 2], [0, 3]]),
    merc: new Map([['work', 20], ['off', 5]]),
    gas_prod: new Map([['work', 30], ['off', 10]]),
  };
  const run = () => projectMeterUsage({
    days, dailyData, profiles,
    meterSeries: Object.fromEntries(COST_METER_BASES.map(base => [
      base, meterUsageSeries(days.map(day => dailyData[day]?.[`${base}_end`]), 100),
    ])),
    settings: { gas_prod_invoice_net: 500 },
  });
  const result = run();
  assert.deepEqual(result.byMeter.elec, [0, 0, 0, 2, 2, 2, 3]);
  assert.deepEqual(result.byMeter.merc, [20, 20, 20, 0, 5, 5, 5]);
  assert.equal(result.gasProdUsage, 0);
  assert.equal(result.hasEstimates, true);
  assert.equal(result.hasGaps, true);

  dailyData['2026-12-25'] = { elec_end: 135 };
  assert.deepEqual(run().byMeter.elec, [0, 0, 0, 0, 0, 2, 3]);
});

test('January profiles use data from the previous year', () => {
  const profiles = buildMeterUsageProfiles([
    { entry_date: '2026-12-30', water_end: 120 },
    { entry_date: '2026-12-29', water_end: 110 },
    { entry_date: '2026-12-28', water_end: 100 },
  ], 2027, 1);
  assert.equal(profiles.water.get('work'), 10);
});
