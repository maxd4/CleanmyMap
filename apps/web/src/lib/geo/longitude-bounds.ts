type LongitudeBounds = { west: number; east: number };

export function normalizeLongitude(value: number): number {
  return Number((((value + 180) % 360 + 360) % 360 - 180).toFixed(6));
}

export function longitudeBoundsSpan({ west, east }: LongitudeBounds): number {
  return east >= west ? east - west : east + 360 - west;
}

export function smallestWrappedLongitudeBounds(
  longitudes: readonly number[],
  padding = 0,
): LongitudeBounds {
  if (longitudes.length === 0) return { west: -180, east: 180 };
  const circular = longitudes
    .map((longitude) => ((longitude % 360) + 360) % 360)
    .sort((left, right) => left - right);
  const first = circular[0] ?? 0;
  if (circular.length === 1) {
    return {
      west: normalizeLongitude(first - padding),
      east: normalizeLongitude(first + padding),
    };
  }

  let largestGap = -1;
  let arcStart = first;
  let arcEnd = first;
  for (let index = 0; index < circular.length; index += 1) {
    const current = circular[index];
    if (current === undefined) continue;
    const next = circular[index + 1] ?? first + 360;
    const gap = next - current;
    if (gap > largestGap) {
      largestGap = gap;
      arcStart = index === circular.length - 1 ? first : next;
      arcEnd = current;
    }
  }
  if (arcEnd + padding - (arcStart - padding) >= 360) {
    return { west: -180, east: 180 };
  }
  return {
    west: normalizeLongitude(arcStart - padding),
    east: normalizeLongitude(arcEnd + padding),
  };
}

function longitudeIntervals({ west, east }: LongitudeBounds): Array<[number, number]> {
  return west <= east ? [[west, east]] : [[west, 180], [-180, east]];
}

export function longitudeArcsIntersect(left: LongitudeBounds, right: LongitudeBounds): boolean {
  const leftIntervals = longitudeIntervals(left);
  const rightIntervals = longitudeIntervals(right);
  return leftIntervals.some(([leftWest, leftEast]) =>
    rightIntervals.some(([rightWest, rightEast]) => leftWest <= rightEast && rightWest <= leftEast),
  );
}
