import { formatCompactUsd } from '../engine/briefGuard';
import { computePoolChartLayout } from '../engine/chartGeometry';
import { shortAddress } from '../engine/solanaAddress';
import type { EvidenceSpan, PoolLiquidityEntry } from '../engine/types';

interface PoolDepthChartProps {
  symbol: string;
  mintAddress: string;
  pools: PoolLiquidityEntry[];
  selectedEvidenceId?: string | null;
  onInspectPoolEvidence: (span: EvidenceSpan) => void;
}

export function PoolDepthChart({
  symbol,
  mintAddress,
  pools,
  selectedEvidenceId,
  onInspectPoolEvidence,
}: PoolDepthChartProps) {
  const layout = computePoolChartLayout(pools, 640, 200);

  if (pools.length === 0) {
    return (
      <div className="well-panel" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
        No tracked Solana DEX pool breakdown returned for {symbol}. Pool depth visualization omitted
        rather than estimated.
      </div>
    );
  }

  const plotBottom = layout.height - layout.padBottom;
  const midUsd = layout.maxValueUsd / 2;

  return (
    <div className="surface-panel" style={{ padding: 14 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          marginBottom: 8,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>
            {symbol} Top Solana Pool Reserves vs 24h Volume
          </h3>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            Click any pool bar to inspect pool reserve and volume provenance.
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 12 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#5eead4' }}>
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: 2,
                backgroundColor: '#14b8a6',
                display: 'inline-block',
              }}
            />
            Reserve USD
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#93c5fd' }}>
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: 2,
                backgroundColor: '#38bdf8',
                display: 'inline-block',
              }}
            />
            24h Volume USD
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        role="img"
        aria-label={`${symbol} Solana pool reserve and volume depth chart`}
      >
        {/* Y-Axis gridlines */}
        {[0, 0.5, 1].map((tick) => {
          const y = layout.padTop + (plotBottom - layout.padTop) * (1 - tick);
          const labelVal = tick === 0 ? '$0' : tick === 0.5 ? formatCompactUsd(midUsd) : formatCompactUsd(layout.maxValueUsd);
          return (
            <g key={tick}>
              <line
                x1={layout.padLeft}
                x2={layout.width - layout.padRight}
                y1={y}
                y2={y}
                stroke="#1e2732"
                strokeDasharray={tick === 0 ? undefined : '3 3'}
              />
              <text
                x={layout.padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fill="#64748b"
                fontSize={10}
                fontFamily="JetBrains Mono, monospace"
              >
                {labelVal}
              </text>
            </g>
          );
        })}

        {layout.bars.map((bar) => {
          const volWidth = Math.max(8, bar.barWidth * 0.38);
          const volX = bar.x + bar.barWidth - volWidth;
          const volY = plotBottom - bar.volumeOverlayHeight;
          const poolSpan: EvidenceSpan = {
            claimId: `pool-${bar.poolAddress}`,
            claimLabel: `${bar.pairName} (${bar.dexName}) Pool Reserve & Volume`,
            mintAddress,
            sourceTransport: 'GECKOTERMINAL_ONCHAIN_V2',
            endpoint: pools.find((p) => p.poolAddress === bar.poolAddress)?.endpoint || '',
            jsonPath: `included[pool=${shortAddress(bar.poolAddress)}].attributes.{reserve_in_usd,volume_usd.h24}`,
            rawValue: `reserve=${bar.reserveUsd} | h24_vol=${bar.volume24hUsd}`,
            formattedValue: `${formatCompactUsd(bar.reserveUsd)} reserve / ${formatCompactUsd(bar.volume24hUsd)} vol`,
            fetchedAtIso: pools[0]?.fetchedAtIso || new Date().toISOString(),
            requestSummary: `GET top_pools include for ${mintAddress}`,
            mcpEquivalentSnippet: `await client.onchain.networks.pools.getAddress({ network: "solana", address: "${bar.poolAddress}" })`,
          };

          const isSelected = selectedEvidenceId === poolSpan.claimId;
          return (
            <g
              key={bar.poolAddress}
              style={{ cursor: 'pointer' }}
              onClick={() => onInspectPoolEvidence(poolSpan)}
            >
              {isSelected && (
                <rect
                  x={bar.x - 4}
                  y={layout.padTop - 2}
                  width={bar.barWidth + 8}
                  height={plotBottom - layout.padTop + 4}
                  rx={4}
                  fill="rgba(20, 184, 166, 0.08)"
                  stroke="#14b8a6"
                  strokeWidth={1}
                />
              )}
              <rect
                x={bar.x}
                y={bar.y}
                width={bar.barWidth * 0.68}
                height={bar.barHeight}
                rx={3}
                fill="#14b8a6"
                fillOpacity={isSelected ? 1 : 0.85}
              />
              <rect
                x={volX}
                y={volY}
                width={volWidth}
                height={bar.volumeOverlayHeight}
                rx={2}
                fill="#38bdf8"
                fillOpacity={0.82}
              />
              <text
                x={bar.x + bar.barWidth / 2}
                y={plotBottom + 15}
                textAnchor="middle"
                fill="#cbd5e1"
                fontSize={10}
                fontFamily="JetBrains Mono, monospace"
              >
                {bar.pairName.slice(0, 12)}
              </text>
              <text
                x={bar.x + bar.barWidth / 2}
                y={plotBottom + 28}
                textAnchor="middle"
                fill="#64748b"
                fontSize={9}
              >
                {bar.dexName.slice(0, 11)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
