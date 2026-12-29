"use client";

import { useMemo } from "react";

interface HistoryPoint {
  date: string;
  close: number;
  high: number;
  low: number;
  volume: number;
}

interface PixelChartProps {
  points: HistoryPoint[];
  currency?: string;
  width?: number;
  height?: number;
}

/**
 * A pixel-art style step-line chart rendered with SVG.
 * Downsampling reduces the number of points so the retro "pixel" aesthetic
 * stays intact even with a lot of history data.
 */
export default function PixelChart({
  points,
  currency = "$",
  width = 640,
  height = 300
}: PixelChartProps) {
  const pad = { top: 24, right: 24, bottom: 34, left: 60 };

  const data = useMemo(() => {
    // Step down to ~48 segments for a chunky pixel look.
    const maxSegments = 48;
    const step = Math.max(1, Math.floor(points.length / maxSegments));
    const sampled: HistoryPoint[] = [];
    for (let i = 0; i < points.length; i += step) {
      sampled.push(points[i]);
    }
    if (sampled[sampled.length - 1] !== points[points.length - 1]) {
      sampled.push(points[points.length - 1]);
    }
    return sampled;
  }, [points]);

  const { linePath, areaPath, yTicks, xTicks } = useMemo(() => {
    if (data.length === 0) {
      return { linePath: "", areaPath: "", yTicks: [], xTicks: [] };
    }
    const closes = data.map((d) => d.close);
    const lows = data.map((d) => d.low);
    const highs = data.map((d) => d.high);
    let lo = Math.min(...lows);
    let hi = Math.max(...highs);
    // pad range
    const range = hi - lo || 1;
    lo = lo - range * 0.08;
    hi = hi + range * 0.08;

    const innerW = width - pad.left - pad.right;
    const innerH = height - pad.top - pad.bottom;

    const x = (i: number) => pad.left + (i / (data.length - 1 || 1)) * innerW;
    const y = (v: number) =>
      pad.top + (1 - (v - lo) / (hi - lo || 1)) * innerH;

    // Step line path (horizontal then vertical for the pixel feel)
    let d = `M ${x(0).toFixed(1)} ${y(closes[0]).toFixed(1)}`;
    for (let i = 1; i < data.length; i++) {
      d += ` H ${x(i).toFixed(1)} V ${y(closes[i]).toFixed(1)}`;
    }
    const linePath = d;

    // Area path for the filled region
    const areaPath = `${d} L ${x(data.length - 1).toFixed(1)} ${
      pad.top + innerH
    } L ${x(0).toFixed(1)} ${pad.top + innerH} Z`;

    // Y ticks (5), ordered from top (hi) to bottom (lo)
    const yTicks = Array.from({ length: 5 }, (_, i) => {
      const v = hi - ((hi - lo) * i) / 4;
      return { y: pad.top + (innerH * i) / 4, label: v.toFixed(2) };
    });

    // X ticks (6)
    const xTicks = Array.from({ length: 6 }, (_, i) => {
      const idx = Math.min(
        data.length - 1,
        Math.round((i / 5) * (data.length - 1))
      );
      const dt = data[idx].date.slice(5); // MM-DD
      return { x: x(idx), label: dt };
    });

    return { linePath, areaPath, yTicks, xTicks };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, width, height]);

  const isUp = data.length > 1 && data[data.length - 1].close >= data[0].close;
  const lineColor = isUp ? "#7ae582" : "#ff6b6b";

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      role="img"
      aria-label="Stock price chart"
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
          {currency}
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
      {/* area fill */}
      <path d={areaPath} fill={lineColor} opacity="0.18" />
      {/* step line */}
      <path
        d={linePath}
        fill="none"
        stroke={lineColor}
        strokeWidth="3"
        strokeLinejoin="miter"
        strokeLinecap="square"
      />
    </svg>
  );
}
