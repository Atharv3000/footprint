import React from 'react';
import Svg, { Polyline } from 'react-native-svg';

type Coord = { latitude: number; longitude: number };

/** A walk's path drawn small, scaled to fit its box. */
export function PathThumb({ coords, color, w = 84, h = 44 }: { coords: Coord[]; color: string; w?: number; h?: number }) {
  const step = Math.max(1, Math.floor(coords.length / 80));
  const pts = coords.filter((_, i) => i % step === 0 || i === coords.length - 1);
  const lat0 = pts.reduce((s, p) => s + p.latitude, 0) / pts.length;
  const xs = pts.map(p => p.longitude * Math.cos((lat0 * Math.PI) / 180));
  const ys = pts.map(p => -p.latitude);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const span = Math.max(Math.max(...xs) - minX, (Math.max(...ys) - minY) * (w / h), 1e-9);
  const k = (w - 8) / span;
  const offX = (w - (Math.max(...xs) - minX) * k) / 2, offY = (h - (Math.max(...ys) - minY) * k) / 2;
  return (
    <Svg width={w} height={h}>
      <Polyline points={pts.map((_, i) => `${(offX + (xs[i] - minX) * k).toFixed(1)},${(offY + (ys[i] - minY) * k).toFixed(1)}`).join(' ')}
        fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
