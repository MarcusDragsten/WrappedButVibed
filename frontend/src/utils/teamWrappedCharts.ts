import type { ExplorerPoint, ListeningAgeEntry, SoundStatusSlice } from '../types/models';

export interface DomainBounds {
  min: number;
  max: number;
}

export function computePaddedDomain(values: number[], padRatio = 0.12, minFloor = 0): DomainBounds {
  if (values.length === 0) return { min: minFloor, max: minFloor + 1 };
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  if (rawMin === rawMax) {
    const delta = rawMin === 0 ? 10 : Math.max(1, Math.abs(rawMin) * 0.2);
    return { min: Math.max(minFloor, rawMin - delta), max: rawMax + delta };
  }
  const pad = (rawMax - rawMin) * padRatio;
  return {
    min: Math.max(minFloor, rawMin - pad),
    max: rawMax + pad,
  };
}

export function scaleLinear(
  value: number,
  domain: DomainBounds,
  rangeMin: number,
  rangeMax: number
): number {
  const span = domain.max - domain.min;
  if (!Number.isFinite(span) || span <= 0) {
    return (rangeMin + rangeMax) / 2;
  }
  const t = (value - domain.min) / span;
  return rangeMin + t * (rangeMax - rangeMin);
}

export interface AgePlotPoint {
  nickname: string;
  listening_age: number;
  x: number;
  stackIndex: number;
}

export function layoutListeningAgePoints(
  entries: ListeningAgeEntry[],
  xStart: number,
  xEnd: number,
  minSpacingPx = 38
): { domain: DomainBounds; points: AgePlotPoint[]; maxStack: number } {
  const ages = entries.map((e) => e.listening_age);
  const domain = computePaddedDomain(ages, 0.12, 5);
  const placed: AgePlotPoint[] = [];

  for (const entry of entries) {
    const x = scaleLinear(entry.listening_age, domain, xStart, xEnd);
    let stackIndex = 0;
    while (
      placed.some(
        (other) => other.stackIndex === stackIndex && Math.abs(other.x - x) < minSpacingPx
      )
    ) {
      stackIndex += 1;
    }
    placed.push({
      nickname: entry.nickname,
      listening_age: entry.listening_age,
      x,
      stackIndex,
    });
  }

  const maxStack = placed.reduce((acc, p) => Math.max(acc, p.stackIndex), 0);
  return { domain, points: placed, maxStack };
}

export interface ScatterLayout {
  xDomain: DomainBounds;
  yDomain: DomainBounds;
  medianX: number | null;
  medianY: number | null;
  points: {
    point: ExplorerPoint;
    x: number;
    y: number;
    labelAlign: 'start' | 'end';
  }[];
}

export function layoutExplorerScatter(
  points: ExplorerPoint[],
  medianCount: number | null,
  medianMinutes: number | null,
  plotLeft: number,
  plotRight: number,
  plotTop: number,
  plotBottom: number
): ScatterLayout {
  const xDomain = computePaddedDomain(
    points.map((p) => p.count),
    0.15,
    0
  );
  const yDomain = computePaddedDomain(
    points.map((p) => p.minutes),
    0.15,
    0
  );

  const midX = (plotLeft + plotRight) / 2;
  const placed = points.map((point) => {
    const x = scaleLinear(point.count, xDomain, plotLeft, plotRight);
    const y = scaleLinear(point.minutes, yDomain, plotBottom, plotTop);
    return {
      point,
      x,
      y,
      labelAlign: (x > plotRight - (plotRight - midX) * 0.45 ? 'end' : 'start') as 'start' | 'end',
    };
  });

  return {
    xDomain,
    yDomain,
    medianX:
      medianCount !== null ? scaleLinear(medianCount, xDomain, plotLeft, plotRight) : null,
    medianY:
      medianMinutes !== null ? scaleLinear(medianMinutes, yDomain, plotBottom, plotTop) : null,
    points: placed,
  };
}

export interface DonutSegment {
  status: string;
  count: number;
  pct: number;
  nicknames: string[];
  color: string;
  dashLength: number;
  dashOffset: number;
}

export const DONUT_PALETTE = [
  '#1ED760',
  '#38BDF8',
  '#F5B82E',
  '#FF6B2B',
  '#A855F7',
  '#E84545',
] as const;

export function layoutDonutSegments(
  slices: SoundStatusSlice[],
  radius: number
): { circumference: number; segments: DonutSegment[] } {
  const circumference = 2 * Math.PI * radius;
  const total = slices.reduce((sum, s) => sum + s.count, 0);
  if (total <= 0) {
    return { circumference, segments: [] };
  }

  let consumed = 0;
  const segments = slices.map((slice, idx) => {
    const fraction = slice.count / total;
    const dashLength = fraction * circumference;
    const dashOffset = -consumed;
    consumed += dashLength;
    return {
      ...slice,
      color: DONUT_PALETTE[idx % DONUT_PALETTE.length],
      dashLength,
      dashOffset,
    };
  });

  return { circumference, segments };
}

export function formatCompactNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.round(n));
}
