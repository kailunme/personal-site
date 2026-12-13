// Geometry for the visitor radar: an equirectangular dot-matrix map in grid
// units (one unit = one dot). No imports so tests can load it directly.

// Keep in sync with scripts/generate-world-dots.mjs.
export const GRID = { cols: 64, rows: 24, north: 78, cell: 5.625 } as const;

export interface MapPoint {
  x: number;
  y: number;
}

export interface RadarCountry {
  country: string;
  visits: number;
  today: number;
}

export interface RadarMarker extends RadarCountry, MapPoint {
  r: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function project(lat: number, lon: number): MapPoint {
  return {
    x: clamp((lon + 180) / GRID.cell, 0.5, GRID.cols - 0.5),
    y: clamp((GRID.north - lat) / GRID.cell, 0.5, GRID.rows - 0.5),
  };
}

export function landDots(rows: readonly string[]): MapPoint[] {
  const dots: MapPoint[] = [];
  rows.forEach((line, row) => {
    for (let col = 0; col < line.length; col++) {
      if (line[col] === '#') dots.push({ x: col + 0.5, y: row + 0.5 });
    }
  });
  return dots;
}

export const MARKER_MIN_R = 0.7;
export const MARKER_MAX_R = 1.8;

// Area grows with visits. Larger markers come first so smaller ones paint on top.
export function buildMarkers(
  countries: RadarCountry[],
  centroids: Readonly<Record<string, readonly [number, number]>>,
): RadarMarker[] {
  const placed = countries.filter(c => c.visits > 0 && centroids[c.country]);
  const max = Math.max(1, ...placed.map(c => c.visits));
  return placed
    .map(c => {
      const [lat, lon] = centroids[c.country];
      const r = MARKER_MIN_R + (MARKER_MAX_R - MARKER_MIN_R) * Math.sqrt(c.visits / max);
      return { ...c, ...project(lat, lon), r };
    })
    .sort((a, b) => b.r - a.r);
}

// Picks the marker whose edge is closest to the pointer, so a small region
// next to a large one (HK beside CN) stays reachable.
export function nearestMarker(markers: RadarMarker[], point: MapPoint, reach: number): RadarMarker | null {
  let best: RadarMarker | null = null;
  let bestGap = reach;
  for (const marker of markers) {
    const gap = Math.hypot(marker.x - point.x, marker.y - point.y) - marker.r;
    if (gap <= bestGap) {
      best = marker;
      bestGap = gap;
    }
  }
  return best;
}
