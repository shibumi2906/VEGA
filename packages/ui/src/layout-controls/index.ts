export function snapMillimeters(value: number, step: number, enabled: boolean) {
  return enabled ? Math.round(value / step) * step : value;
}
