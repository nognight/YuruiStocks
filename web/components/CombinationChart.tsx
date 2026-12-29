"use client";

import { useMemo } from "react";

export interface ComparisonPoint {
  date: string;
  value: number;
}

export interface ComparisonSeries {
  code: string;
  name: string;
  currency: string;
  points: ComparisonPoint[];
}

interface CombinationChartProps {
  series: ComparisonSeries[];
  width?: number;
  height?: number;
}

/** Color palette used to distinguish each stock's line. */
const SERIES_COLORS = [
  "#4fc3f7", // cyan
  "#f4c542", // yellow
  "#7ae582", // green
  "#ff6b6b", // red
  "#c792ea", // purple
  "#ff9f43" // orange
];

/**
 * A pixel-style overlay chart that plots multiple normalized (index = 100)
 * stock series on the same SVG, making it easy to compare relative
 * performance of every stock in a watchlist.
 */
export default function CombinationChart({
  series,
  width = 640,
  height = 320
}: CombinationChartProps) {
  const pad = { top: 24, right: 30, bottom: 34, left: 46 };

  const data = useMemo(() => {
    // Downsample each series to ~48 segments for the chunky pixel look,
    // matching the single-stock PixelChart aesthetic.
    const maxSegments = 48;
    return series.map((s) => {
      const step = Math.max(1, Math.floor(s.points.length / maxSegments));
      const sampled: ComparisonPoint[] = [];
      for (let i = 0; i < s.points.length; i += step) {
        sampled.push(s.points[i]);
      }
      if (sampled[sampled.length - 1] !== s.points[s.points.length - 1]) {
        sampled.push(s.points[s.points.length - 1]);
      }
      return { ...s, points: sampled };
    });
  }, [series]);

  const { yTicks, xTicks, min, max } = useMemo(() => {
    const allValues = data.flatMap((s) => s.points.map((p) => p.value));
    let lo = Math.min(...allValues);
    let hi = Math.max(...allValues);
    // Make 100 (the baseline) visible and pad the range a bit.
    lo = Math.min(lo, 100);
    hi = Math.max(hi, 100);
    const range = hi - lo || 1;
    lo = lo - range * 0.08;
    hi = hi + range * 0.08;

    const innerH = height - pad.top - pad.bottom;
    const innerW = width - pad.left - pad.right;

    const maxLen = Math.max(...data.map((s) => s.points.length), 1);

    const yTicks = Array.from({ length: 5 }, (_, i) => {
      const v = hi - ((hi - lo) * i) / 4;
      return { y: pad.top + (innerH * i) / 4, label: v.toFixed(0) };
    });

    const xTicks = Array.from({ length: 6 }, (_, i) => {
      const idx = Math.min(maxLen - 1, Math.round((i / 5) * (maxLen - 1)));
      const dt = data
        .map((s) => s.points[idx]?.date)
        .filter(Boolean)[0];
      return { x: pad.left + (i / 5) * innerW, label: dt ? dt.slice(5) : "" };
    });

    return { yTicks, xTicks, min: lo, max: hi };
  }, [data, width, height]);

  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const pathFor = (points: ComparisonPoint[]) => {
    const x = (i: number) =>
      pad.left + (i / (points.length - 1 || 1)) * innerW;
    const y = (v: number) =>
      pad.top + (1 - (v - min) / (max - min || 1)) * innerH;
    let d = `M ${x(0).toFixed(1)} ${y(points[0].value).toFixed(1)}`;
    for (let i = 1; i < points.length; i++) {
      d += ` H ${x(i).toFixed(1)} V ${y(points[i].value).toFixed(1)}`;
    }
    return d;
  };

  if (series.length === 0) {
    return (
      <div style={{ textAlign: "center", padding: "2rem" }}>
        <span className="blink">NO STOCKS TO COMPARE</span>
      </div>
    );
  }

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        role="img"
        aria-label="Combination price chart"
        style={{ display: "block", imageRendering: "pixelated" }}
      >
        {/* grid */}
        {yTicks.map((t, i) => (
          <line
            key={`gy-${i}`}
            x1={pad.left}
            x2={width - pad.right}
            y1={t.y}
            y2={t.y}
            stroke="#3b3d5c"
            strokeWidth="1"
            strokeDasharray="2 6"
          />
        ))}
        {/* y labels */}
        {yTicks.map((t, i) => (
          <text
            key={`ly-${i}`}
            x={pad.left - 8}
            y={t.y + 4}
            fill="#9a9cc0"
            fontSize="10"
            fontFamily="inherit"
            textAnchor="end"
          >
            {t.label}
          </text>
        ))}
        {/* x labels */}
        {xTicks.map((t, i) => (
          <text
            key={`lx-${i}`}
            x={t.x}
            y={height - 8}
            fill="#9a9cc0"
            fontSize="9"
            fontFamily="inherit"
            textAnchor="middle"
          >
            {t.label}
          </text>
        ))}
        {/* baseline at 100 */}
        {(() => {
          const y = pad.top + (1 - (100 - min) / (max - min || 1)) * innerH;
          return (
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={y}
              y2={y}
              stroke="#f4c542"
              strokeWidth="1"
              strokeDasharray="1 4"
              opacity="0.6"
            />
          );
        })()}

        {/* one step line per stock */}
        {data.map((s, idx) => {
          const color = SERIES_COLORS[idx % SERIES_COLORS.length];
          return (
            <path
              key={s.code}
              d={pathFor(s.points)}
              fill="none"
              stroke={color}
              strokeWidth="3"
              strokeLinejoin="miter"
              strokeLinecap="square"
            />
          );
        })}
      </svg>

      {/* legend */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "0.75rem",
          marginTop: "0.75rem",
          fontSize: "0.55rem"
        }}
      >
        {data.map((s, idx) => (
          <span
            key={s.code}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.35rem"
            }}
          >
            <span
              style={{
                display: "inline-block",
                width: "1.1rem",
                height: "0.5rem",
                background: SERIES_COLORS[idx % SERIES_COLORS.length]
              }}
            />
            {s.code}
          </span>
        ))}
      </div>
      <div
        style={{
          marginTop: "0.5rem",
          fontSize: "0.5rem",
          color: "var(--accent-2)"
        }}
      >
        ▸ NORMALIZED TO INDEX 100 (START OF RANGE)
      </div>
    </div>
  );
}
