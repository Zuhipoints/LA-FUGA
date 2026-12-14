import React, { useEffect, useRef } from 'react';
import type { CityWorldData, GameMode } from '../types/city';
import { TEAM_CONFIG, type MatchPlayerDoc } from '../types/multiplayer';

interface MinimapProps {
  city: CityWorldData;
  playerX: number;
  playerZ: number;
  heading: number;
  currentCheckpointIndex: number;
  circuitFinished: boolean;
  gameMode: GameMode;
  remotePlayers?: MatchPlayerDoc[];
}

export const Minimap: React.FC<MinimapProps> = React.memo(({
  city,
  playerX,
  playerZ,
  heading,
  currentCheckpointIndex,
  circuitFinished,
  gameMode,
  remotePlayers = [],
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 148;
    const half = size / 2;
    const scale = 0.24; // ~300m view radius

    ctx.clearRect(0, 0, size, size);

    // Circular radar background
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, size, size);

    // Rotate map relative to player heading so "up" is forward!
    ctx.translate(half, half);
    ctx.rotate(heading);

    const toMap = (wx: number, wz: number) => [
      (wx - playerX) * scale,
      (wz - playerZ) * scale,
    ];

    // Areas (water & parks)
    for (const area of city.areas) {
      if (area.polygon.length < 3) continue;
      ctx.beginPath();
      const [sx, sy] = toMap(area.polygon[0].x, area.polygon[0].z);
      ctx.moveTo(sx, sy);
      for (let i = 1; i < area.polygon.length; i++) {
        const [px, py] = toMap(area.polygon[i].x, area.polygon[i].z);
        ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = area.kind === 'water' ? 'rgba(26, 117, 159, 0.55)' : 'rgba(34, 139, 84, 0.35)';
      ctx.fill();
    }

    // Buildings
    ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
    for (const b of city.buildings) {
      if (Math.hypot(b.centerX - playerX, b.centerZ - playerZ) > 380) continue;
      if (b.polygon.length < 3) continue;
      ctx.beginPath();
      const [sx, sy] = toMap(b.polygon[0].x, b.polygon[0].z);
      ctx.moveTo(sx, sy);
      for (let i = 1; i < b.polygon.length; i++) {
        const [px, py] = toMap(b.polygon[i].x, b.polygon[i].z);
        ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    }

    // Roads
    for (const road of city.roads) {
      if (road.points.length < 2) continue;
      ctx.beginPath();
      const [sx, sy] = toMap(road.points[0].x, road.points[0].z);
      ctx.moveTo(sx, sy);
      for (let i = 1; i < road.points.length; i++) {
        const [px, py] = toMap(road.points[i].x, road.points[i].z);
        ctx.lineTo(px, py);
      }
      ctx.strokeStyle =
        road.kind === 'dirt'
          ? '#ef4444'
          : road.kind === 'cycleway'
          ? '#10b981'
          : road.kind === 'primary'
          ? '#e2e8f0'
          : '#64748b';
      ctx.lineWidth = road.kind === 'primary' ? 2.8 : road.kind === 'dirt' ? 2.1 : 1.6;
      ctx.stroke();
    }

    // Checkpoints
    if (gameMode === 'circuit' && !circuitFinished) {
      city.checkpoints.forEach((cp, idx) => {
        if (idx < currentCheckpointIndex) return;
        const [cx, cy] = toMap(cp.x, cp.z);
        const dist = Math.hypot(cx, cy);
        const clamped = dist > half - 10 ? (half - 10) / dist : 1;
        const drawX = cx * clamped;
        const drawY = cy * clamped;

        ctx.beginPath();
        ctx.arc(drawX, drawY, idx === currentCheckpointIndex ? 4.5 : 3, 0, Math.PI * 2);
        ctx.fillStyle = idx === currentCheckpointIndex ? '#34d399' : '#f59e0b';
        ctx.fill();
      });
    }

    // Remote Multiplayer Opponents / Teammates
    for (const rp of remotePlayers) {
      if (rp.abandoned) continue;
      const [rx, ry] = toMap(rp.x, rp.z);
      const dist = Math.hypot(rx, ry);
      const clamped = dist > half - 8 ? (half - 8) / dist : 1;
      ctx.beginPath();
      ctx.arc(rx * clamped, ry * clamped, 3.8, 0, Math.PI * 2);
      ctx.fillStyle = TEAM_CONFIG[rp.team]?.colorHex || '#e2e8f0';
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#0f172a';
      ctx.stroke();
    }

    ctx.restore();

    // Fixed Player Arrow pointing Up (-Z)
    ctx.beginPath();
    ctx.moveTo(half, half - 7);
    ctx.lineTo(half + 5, half + 5);
    ctx.lineTo(half, half + 2);
    ctx.lineTo(half - 5, half + 5);
    ctx.closePath();
    ctx.fillStyle = '#f59e0b';
    ctx.fill();

    // Outer subtle border ring
    ctx.beginPath();
    ctx.arc(half, half, half - 1.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }, [city, playerX, playerZ, heading, currentCheckpointIndex, circuitFinished, gameMode, remotePlayers]);

  return (
    <canvas
      ref={canvasRef}
      width={148}
      height={148}
      className="w-[148px] h-[148px] rounded-full shadow-lg"
      aria-label="Minimapa de calles y puntos de control"
    />
  );
});
