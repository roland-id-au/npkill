import ms from 'ms';

export function parseHumanTimespan(timespan: string): number | null {
  if (!timespan) {
    return null;
  }

  const durationMs = ms(timespan);

  if (typeof durationMs !== 'number' || durationMs <= 0) {
    return null; // Invalid timespan format or non-positive duration
  }

  return Date.now() - durationMs; // Returns the cutoff timestamp
}
