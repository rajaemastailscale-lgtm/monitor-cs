import { useEffect, useRef, useState } from 'react';
import type { ScaleReading, ScaleSource, Transaction } from '@rajaemas/shared';

export const getToken = () => localStorage.getItem('re_token');
export const setToken = (t: string | null) => (t ? localStorage.setItem('re_token', t) : localStorage.removeItem('re_token'));

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const tok = getToken();
  if (opts.auth !== false && tok) headers.authorization = `Bearer ${tok}`;
  const res = await fetch(path, {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && opts.auth !== false) {
    setToken(null);
    location.href = '/admin/login';
  }
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export interface UnassignedXrf {
  id: string;
  /** null = no gold found in this shot (still attachable, as Au 0 %) */
  au: number | null;
  elements: Record<string, number>;
  method: string | null;
  sampleName: string | null;
  measuredAt: string;
  screenshotUrl: string | null;
  bestMatch: string | null;
  readingNo: number;
  serialNumber: string;
}

export interface CounterLive {
  connected: boolean;
  ready: boolean; // first transaction state received
  tx: Transaction | null;
  frames: Record<string, string>; // cam -> data URL
  scale: ScaleReading | null;
  /** Live weight from the scale's RS232 cable (edge Linux), shown on the scale camera frame; null = none. */
  scaleLive: ScaleReading | null;
  /** Weight source set on the counter's edge (rs232 / kamera); null = not reported (AI or manual). */
  scaleSource: ScaleSource | null;
  weighing: boolean;
  /** Last measurement from the water scale (density meter) on the edge; null = none. */
  airLive: { densitas: number | null; kadar: number | null; karat: number | null; beratUdara: number | null; beratAir: number | null; alat: string | null; raw: string | null; at: string } | null;
  /** Number on the water scale's display, read from its camera on the edge; null = not set up. */
  airCam: { value: number | null; stable: boolean; note: string | null; at: string } | null;
  agentOnline: boolean;
  unassigned: UnassignedXrf[];
  /** XRF analysis in progress: CS pressed "Mulai uji XRF" (mode device) or a PEDX PDF is being read. */
  xrfProcessing: { itemId: string; phase: string; startedAt?: string; mode?: 'device' | 'pdf' } | null;
}

/** Live counter state over WebSocket (reconnects automatically). */
export function useCounterLive(path: string | null): CounterLive {
  const [s, setS] = useState<CounterLive>({
    connected: false,
    ready: false,
    tx: null,
    frames: {},
    scale: null,
    scaleLive: null,
    scaleSource: null,
    airLive: null,
    airCam: null,
    weighing: false,
    agentOnline: false,
    unassigned: [],
    xrfProcessing: null,
  });
  const ref = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!path) return;
    let stop = false;
    let timer: number | undefined;
    let liveTimer: number | undefined; // the RS232 weight disappears when the cable goes quiet
    const open = () => {
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${path}`);
      ref.current = ws;
      ws.onopen = () => setS((p) => ({ ...p, connected: true }));
      ws.onclose = () => {
        setS((p) => ({ ...p, connected: false }));
        if (!stop) timer = window.setTimeout(open, 2000);
      };
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.type === 'scale_live') {
          clearTimeout(liveTimer);
          if (m.reading) liveTimer = window.setTimeout(() => setS((p) => ({ ...p, scaleLive: null })), 3500);
        }
        setS((p) => {
          switch (m.type) {
            case 'tx':
              return { ...p, tx: m.tx, ready: true };
            case 'frame':
              return { ...p, frames: { ...p.frames, [m.cam]: `data:image/jpeg;base64,${m.data}` } };
            case 'scale':
              return { ...p, scale: m.reading, weighing: m.weighing };
            case 'scale_live':
              return { ...p, scaleLive: m.reading };
            case 'scale_source':
              return { ...p, scaleSource: m.source ?? null };
            case 'air_live':
              return { ...p, airLive: m.reading };
            case 'air_cam_live':
              return { ...p, airCam: m.reading };
            case 'agent':
              return { ...p, agentOnline: m.online, frames: m.online ? p.frames : {} };
            case 'xrf_processing':
              return { ...p, xrfProcessing: m.on ? { itemId: m.itemId, phase: m.phase, startedAt: m.startedAt, mode: m.mode ?? 'pdf' } : null };
            case 'xrf_unassigned':
              return { ...p, unassigned: m.list };
            default:
              return p;
          }
        });
      };
    };
    open();
    return () => {
      stop = true;
      clearTimeout(timer);
      clearTimeout(liveTimer);
      ref.current?.close();
    };
  }, [path]);

  return s;
}

export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
