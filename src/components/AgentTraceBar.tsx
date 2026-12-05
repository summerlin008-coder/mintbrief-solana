import { ChevronDown, ChevronRight, Cpu } from 'lucide-react';
import { useState } from 'react';
import type { AgentTraceStep } from '../engine/types';

interface AgentTraceBarProps {
  steps: AgentTraceStep[];
  defaultExpanded?: boolean;
}

export function AgentTraceBar({ steps, defaultExpanded = false }: AgentTraceBarProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  if (steps.length === 0) return null;

  const cumulativeMs = steps.reduce((sum, s) => sum + (s.durationMs || 0), 0);
  const hasError = steps.some((s) => s.status === 'ERROR');
  const hasGated = steps.some((s) => s.status === 'GATED' || s.status === 'REFUSED');

  return (
    <div className="trace-panel">
      <button
        type="button"
        className="trace-toggle"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <Cpu size={14} color="#14b8a6" />
          <span style={{ fontWeight: 600, fontSize: 12, color: 'var(--text-primary)' }}>
            Agent Execution Trace
          </span>
          <span className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            {steps.length} steps · cumulative {cumulativeMs} ms
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className={`tag ${hasError ? 'danger' : hasGated ? 'warn' : 'mint'}`}>
            {hasError ? 'Upstream Alert' : hasGated ? 'Gate / Refusal Active' : 'All Tools Verified'}
          </span>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {expanded ? 'Hide trace' : 'Inspect tools'}
          </span>
        </div>
      </button>

      {expanded && (
        <div className="trace-list bounded">
          {steps.map((step) => (
            <div key={step.stepId} className="trace-row">
              <div className="trace-row-top">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    #{step.order}
                  </span>
                  <span className="mono" style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>
                    {step.toolName}
                  </span>
                  <span className="tag" style={{ fontSize: 10 }}>
                    {step.transport}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {step.durationMs} ms
                  </span>
                  <span
                    className={`tag mono ${
                      step.status === 'OK' || step.status === 'CACHE_HIT'
                        ? 'mint'
                        : step.status === 'GATED'
                          ? 'warn'
                          : 'danger'
                    }`}
                  >
                    {step.status}
                  </span>
                </div>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                {step.summary} · <span className="mono" style={{ color: 'var(--text-muted)' }}>{step.mcpEquivalent}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
