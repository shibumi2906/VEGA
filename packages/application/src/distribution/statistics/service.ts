export interface StatisticMetric {
  name: 'views' | 'sales' | 'revenue';
  value: number;
  unit: 'count' | 'money';
  currency: string | null;
}
export interface StatisticsSnapshot {
  simulator: boolean;
  state: string;
  asOf: string;
  availability: 'available' | 'unavailable';
  metrics: StatisticMetric[];
}
// Never turn absent measurements into zero or combine incompatible currencies.
export function statisticsGroups(snapshots: StatisticsSnapshot[]) {
  const groups = new Map<string, StatisticMetric & { asOf: string; samples: number }>();
  for (const s of snapshots) {
    if (
      !Number.isFinite(Date.parse(s.asOf)) ||
      (s.availability === 'unavailable' && s.metrics.length)
    )
      throw new Error('STATISTICS_INVALID');
    for (const m of s.metrics) {
      if (
        !Number.isFinite(m.value) ||
        m.value < 0 ||
        (m.unit === 'money' ? !/^[A-Z]{3}$/.test(m.currency ?? '') : m.currency !== null) ||
        (m.name === 'revenue' ? m.unit !== 'money' : m.unit !== 'count')
      )
        throw new Error('STATISTICS_INVALID');
      const key = [m.name, m.unit, m.currency, s.asOf].join(':');
      const old = groups.get(key);
      const value = (old?.value ?? 0) + m.value;
      if (!Number.isFinite(value)) throw new Error('STATISTICS_INVALID');
      groups.set(key, { ...m, value, asOf: s.asOf, samples: (old?.samples ?? 0) + 1 });
    }
  }
  return {
    availability: snapshots.some((s) => s.availability === 'available')
      ? 'available'
      : 'unavailable',
    groups: [...groups.values()],
  };
}
