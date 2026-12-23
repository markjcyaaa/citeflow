import { HttpLocalTransport } from './httpLocal';
import { BrowserDirectTransport } from './browserDirect';
import { StaticReplayTransport } from './staticReplay';
import type { TransportMode, VerificationTransport } from './types';

let realSingleton: VerificationTransport | undefined;
let replaySingleton: StaticReplayTransport | undefined;
let replayActive = false;

/** Real transport configured for this build: local_http by default, browser_direct for Pages. */
export function getTransportMode(): Exclude<TransportMode, 'static_replay'> {
  return import.meta.env.VITE_TRANSPORT === 'browser_direct' ? 'browser_direct' : 'local_http';
}

export function getRealTransport(): VerificationTransport {
  if (!realSingleton) {
    realSingleton =
      getTransportMode() === 'browser_direct' ? new BrowserDirectTransport() : new HttpLocalTransport();
  }
  return realSingleton;
}

/** Activate or leave the example-only static replay mode. */
export function setReplayMode(active: boolean): void {
  if (active) {
    if (!replaySingleton) replaySingleton = new StaticReplayTransport();
    replayActive = true;
    return;
  }
  replayActive = false;
  replaySingleton = undefined;
}

export function isReplayMode(): boolean {
  return replayActive;
}

export function getTransport(): VerificationTransport {
  if (replayActive && replaySingleton) return replaySingleton;
  return getRealTransport();
}

export type { BatchProgressEvent, TransportMode, VerificationTransport, VerifySingleOptions } from './types';
