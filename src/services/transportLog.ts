import { redactRequestSummary } from '../engine/solanaAddress';

export interface TransportLogEntry {
  id: string;
  timestampIso: string;
  transport: string;
  method: 'GET' | 'POST';
  endpoint: string;
  status: number | 'ERR';
  durationMs: number;
  requestSummary: string;
  note?: string;
}

const MAX_LOGS = 40;
let logs: TransportLogEntry[] = [];
const listeners = new Set<() => void>();

export function recordTransportLog(entry: Omit<TransportLogEntry, 'id'>): void {
  const clean: TransportLogEntry = {
    ...entry,
    id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    requestSummary: redactRequestSummary(entry.requestSummary),
  };
  logs = [clean, ...logs].slice(0, MAX_LOGS);
  listeners.forEach((fn) => fn());
}

export function getTransportLogs(): TransportLogEntry[] {
  return logs;
}

export function subscribeTransportLogs(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
