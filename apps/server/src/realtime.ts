import type { WebSocket } from 'ws';
import type { ScaleReading } from '@rajaemas/shared';
import { one } from './db.ts';
import { forDisplay, loadTx } from './txview.ts';

export type CamRole = 'baki' | 'timbangan' | 'xrf';
type Kind = 'staff' | 'display';

interface Room {
  clients: Set<{ ws: WebSocket; kind: Kind }>;
  agent: WebSocket | null;
  frames: Map<CamRole, { buf: Buffer; at: number }>;
  scale: ScaleReading | null;
  weighing: boolean;
}

const rooms = new Map<string, Room>();

export function room(counterId: string): Room {
  let r = rooms.get(counterId);
  if (!r) {
    r = { clients: new Set(), agent: null, frames: new Map(), scale: null, weighing: false };
    rooms.set(counterId, r);
  }
  return r;
}

function send(ws: WebSocket, msg: unknown) {
  if (ws.readyState === ws.OPEN) ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
}

export function broadcast(counterId: string, msg: unknown, only?: Kind) {
  const data = JSON.stringify(msg);
  for (const c of room(counterId).clients) if (!only || c.kind === only) send(c.ws, data);
}

export async function publishTx(counterId: string) {
  const c = await one('SELECT active_tx_id FROM counters WHERE id = $1', [counterId]);
  const tx = c?.active_tx_id ? await loadTx(c.active_tx_id) : null;
  broadcast(counterId, { type: 'tx', tx }, 'staff');
  broadcast(counterId, { type: 'tx', tx: tx && forDisplay(tx) }, 'display');
  // Cameras only stream while a customer is being served (saves branch bandwidth).
  const r = room(counterId);
  if (r.agent) send(r.agent, { type: 'active', on: !!tx && tx.status === 'aktif' });
}

export async function joinClient(counterId: string, ws: WebSocket, kind: Kind) {
  const r = room(counterId);
  const entry = { ws, kind };
  r.clients.add(entry);
  ws.on('close', () => r.clients.delete(entry));
  send(ws, { type: 'agent', online: !!r.agent });
  send(ws, { type: 'scale', reading: r.scale, weighing: r.weighing });
  await publishTx(counterId); // transaction first, camera frames after
  for (const [cam, f] of r.frames) send(ws, { type: 'frame', cam, data: f.buf.toString('base64'), at: f.at });
}

export function joinAgent(counterId: string, ws: WebSocket) {
  const r = room(counterId);
  r.agent?.close(4000, 'replaced');
  r.agent = ws;
  broadcast(counterId, { type: 'agent', online: true });
  void publishTx(counterId);

  ws.on('message', (raw) => {
    let msg: any;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (msg.type === 'frame' && ['baki', 'timbangan', 'xrf'].includes(msg.cam)) {
      const buf = Buffer.from(msg.data, 'base64');
      r.frames.set(msg.cam, { buf, at: Date.now() });
      broadcast(counterId, { type: 'frame', cam: msg.cam, data: msg.data, at: Date.now() });
    }
  });
  ws.on('close', () => {
    if (r.agent === ws) {
      r.agent = null;
      broadcast(counterId, { type: 'agent', online: false });
    }
  });
}

export function latestFrame(counterId: string, cam: CamRole, maxAgeMs = 10_000): Buffer | null {
  const f = room(counterId).frames.get(cam);
  return f && Date.now() - f.at < maxAgeMs ? f.buf : null;
}

export function setScale(counterId: string, reading: ScaleReading | null) {
  const r = room(counterId);
  r.scale = reading;
  broadcast(counterId, { type: 'scale', reading, weighing: r.weighing });
}
