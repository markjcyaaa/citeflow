import { HttpLocalTransport } from './httpLocal';
import { StaticReplayTransport } from './staticReplay';
import type { VerificationTransport } from './types';

export type TransportMode = 'local_http' | 'static_replay';

let singleton: VerificationTransport | undefined;

export function getTransportMode(): TransportMode {
  return import.meta.env.VITE_TRANSPORT === 'static' ? 'static_replay' : 'local_http';
}

export function getTransport(): VerificationTransport {
  if (!singleton) {
    singleton = getTransportMode() === 'static_replay' ? new StaticReplayTransport() : new HttpLocalTransport();
  }
  return singleton;
}

export type { VerificationTransport };
