import type { MatchLabel } from '../types';

interface Props {
  labels: MatchLabel[];
  selectedId?: string | null;
  reducedMotion: boolean;
}

/**
 * Extruded wireframe footprints over the camera: ground ring, roof ring, vertical edges.
 * One SVG for all visible buildings so we don't stack N full-viewport layers.
 */
export function BuildingOutlineLayer({ labels, selectedId, reducedMotion }: Props) {
  const outlined = labels.filter((l) => l.outline && l.outline.bottom.length >= 3);
  if (outlined.length === 0) return null;

  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      aria-hidden
      style={{
        animation: reducedMotion ? undefined : 'spire-outline-in 220ms ease-out',
      }}
    >
      {outlined.map((label) => {
        const outline = label.outline!;
        const selected = label.building.id === selectedId;
        const stroke = selected ? 'rgba(245, 166, 35, 0.95)' : 'rgba(245, 166, 35, 0.55)';
        const fill = selected ? 'rgba(245, 166, 35, 0.14)' : 'rgba(245, 166, 35, 0.05)';
        const width = selected ? 1.75 : 1.15;
        const bottomPath = ringToPath(outline.bottom);
        const topPath = ringToPath(outline.top);
        return (
          <g key={label.building.id}>
            <path d={topPath} fill={fill} stroke="none" />
            <path
              d={bottomPath}
              fill="none"
              stroke={stroke}
              strokeWidth={width}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={topPath}
              fill="none"
              stroke={stroke}
              strokeWidth={width}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
            {outline.bottom.map((b, i) => (
              <line
                key={i}
                x1={b.x}
                y1={b.y}
                x2={outline.top[i].x}
                y2={outline.top[i].y}
                stroke={stroke}
                strokeWidth={width * 0.85}
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </g>
        );
      })}
    </svg>
  );
}

function ringToPath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return '';
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length; i++) {
    d += ` L ${pts[i].x} ${pts[i].y}`;
  }
  return `${d} Z`;
}
