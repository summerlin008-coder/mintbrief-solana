import type { PoolLiquidityEntry } from './types';

export interface ChartBarGeometry {
  poolAddress: string;
  pairName: string;
  dexName: string;
  rawPoolIndex: number;
  reserveUsd: number | null;
  volume24hUsd: number | null;
  x: number;
  y: number;
  barWidth: number;
  barHeight: number;
  volumeOverlayHeight: number;
  ratioOfMax: number;
}

export interface ChartLayout {
  width: number;
  height: number;
  padLeft: number;
  padRight: number;
  padTop: number;
  padBottom: number;
  maxValueUsd: number;
  bars: ChartBarGeometry[];
}

/**
 * Pure SVG coordinate mapper for pool liquidity reserves & 24h volume overlays.
 * Preserves null fields faithfully and carries rawPoolIndex for exact JSONPath tracing.
 */
export function computePoolChartLayout(
  pools: PoolLiquidityEntry[],
  width = 640,
  height = 220
): ChartLayout {
  const padLeft = 56;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 42;
  const plotWidth = Math.max(120, width - padLeft - padRight);
  const plotHeight = Math.max(60, height - padTop - padBottom);

  const visible = pools.slice(0, 6);
  const maxValueUsd = Math.max(
    1,
    ...visible.map((p) => Math.max(p.reserveUsd ?? 0, p.volume24hUsd ?? 0))
  );

  if (visible.length === 0) {
    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      maxValueUsd: 0,
      bars: [],
    };
  }

  const slotWidth = plotWidth / visible.length;
  const barWidth = Math.max(16, Math.min(58, slotWidth * 0.56));

  const bars: ChartBarGeometry[] = visible.map((pool, index) => {
    const reserve =
      pool.reserveUsd !== null && Number.isFinite(pool.reserveUsd) ? Math.max(0, pool.reserveUsd) : 0;
    const volume =
      pool.volume24hUsd !== null && Number.isFinite(pool.volume24hUsd)
        ? Math.max(0, pool.volume24hUsd)
        : 0;
    const ratioOfMax = reserve / maxValueUsd;
    const volRatio = Math.min(1, volume / maxValueUsd);

    const barHeight = Math.max(reserve > 0 ? 4 : 0, ratioOfMax * plotHeight);
    const volumeOverlayHeight = Math.max(volume > 0 ? 3 : 0, volRatio * plotHeight);
    const x = padLeft + index * slotWidth + (slotWidth - barWidth) / 2;
    const y = padTop + plotHeight - barHeight;

    return {
      poolAddress: pool.poolAddress,
      pairName: pool.pairName,
      dexName: pool.dexName,
      rawPoolIndex: pool.rawPoolIndex,
      reserveUsd: pool.reserveUsd,
      volume24hUsd: pool.volume24hUsd,
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      barWidth: Number(barWidth.toFixed(2)),
      barHeight: Number(barHeight.toFixed(2)),
      volumeOverlayHeight: Number(volumeOverlayHeight.toFixed(2)),
      ratioOfMax: Number(ratioOfMax.toFixed(4)),
    };
  });

  return {
    width,
    height,
    padLeft,
    padRight,
    padTop,
    padBottom,
    maxValueUsd,
    bars,
  };
}

export function yCoordToValueUsd(y: number, layout: ChartLayout): number {
  const plotHeight = Math.max(1, layout.height - layout.padTop - layout.padBottom);
  const clampedY = Math.min(layout.padTop + plotHeight, Math.max(layout.padTop, y));
  const ratio = (layout.padTop + plotHeight - clampedY) / plotHeight;
  return ratio * layout.maxValueUsd;
}

export function valueUsdToYCoord(valueUsd: number, layout: ChartLayout): number {
  if (layout.maxValueUsd <= 0) {
    return layout.padTop + Math.max(1, layout.height - layout.padTop - layout.padBottom);
  }
  const plotHeight = Math.max(1, layout.height - layout.padTop - layout.padBottom);
  const ratio = Math.min(1, Math.max(0, valueUsd / layout.maxValueUsd));
  return layout.padTop + plotHeight - ratio * plotHeight;
}
