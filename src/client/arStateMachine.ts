/**
 * Pure state machine and geometric acceptance rules for Tier A surface detection
 * and world-locked placement (§5.1 – §5.6).
 */
export type ARState =
  | 'Idle'
  | 'Requesting'
  | 'Scanning'
  | 'SurfaceFound'
  | 'Locked'
  | 'Repositioning'
  | 'TrackingLost'
  | 'Fallback';

export type AREvent =
  | 'START'
  | 'SESSION_READY'
  | 'SESSION_FAIL'
  | 'HIT_VALID'
  | 'HIT_NONE'
  | 'PLACE_LOCK'
  | 'MOVE'
  | 'TRACKING_LOST'
  | 'TRACKING_OK'
  | 'REPLACE'
  | 'TO_3D'
  | 'RESET';

export function transitionARState(state: ARState, event: AREvent): ARState {
  switch (event) {
    case 'RESET':
      return 'Idle';
    case 'TO_3D':
      return 'Fallback';
    case 'SESSION_FAIL':
      return state === 'Requesting' || state === 'Scanning' ? 'Fallback' : state;
  }

  switch (state) {
    case 'Idle':
      return event === 'START' ? 'Requesting' : state;
    case 'Requesting':
      return event === 'SESSION_READY' ? 'Scanning' : state;
    case 'Scanning':
      return event === 'HIT_VALID' ? 'SurfaceFound' : state;
    case 'SurfaceFound':
      if (event === 'HIT_NONE') return 'Scanning';
      if (event === 'PLACE_LOCK') return 'Locked';
      return state;
    case 'Locked':
      if (event === 'MOVE') return 'Repositioning';
      if (event === 'TRACKING_LOST') return 'TrackingLost';
      return state;
    case 'Repositioning':
      if (event === 'PLACE_LOCK') return 'Locked';
      if (event === 'TRACKING_LOST') return 'TrackingLost';
      return state;
    case 'TrackingLost':
      if (event === 'TRACKING_OK') return 'Locked';
      if (event === 'REPLACE') return 'Scanning';
      return state;
    case 'Fallback':
      return state;
  }
}

const UP_COS_12_DEG = Math.cos((12 * Math.PI) / 180);

/**
 * Accepts a hit pose ONLY if:
 * 1. Its surface normal (+Y column of the 4x4 column-major transform matrix) is within 12° of world +Y.
 * 2. Its distance from the viewer camera is between 0.25 m and 2.0 m (on the diner's table, not a wall or far floor).
 */
export function isTableLikeHit(
  hitMatrix: ArrayLike<number>,
  viewerPos: { x: number; y: number; z: number },
): boolean {
  if (hitMatrix[5] < UP_COS_12_DEG) return false;
  const hx = hitMatrix[12], hy = hitMatrix[13], hz = hitMatrix[14];
  const d = Math.hypot(hx - viewerPos.x, hy - viewerPos.y, hz - viewerPos.z);
  return d >= 0.25 && d <= 2.0;
}

/**
 * Debounces surface acquisition (requires `minConsecutiveFrames` valid hits)
 * and applies hysteresis (`loseAfterMs`) so the placement reticle never flickers.
 */
export class HitStabilityFilter {
  private consecutiveHits = 0;
  private lastValidMs: number | null = null;
  private acquired = false;

  constructor(
    private readonly minConsecutiveFrames = 3,
    private readonly loseAfterMs = 500,
  ) {}

  update(hasValidHit: boolean, nowMs: number): boolean {
    if (hasValidHit) {
      this.consecutiveHits++;
      this.lastValidMs = nowMs;
      if (this.consecutiveHits >= this.minConsecutiveFrames) {
        this.acquired = true;
      }
    } else {
      this.consecutiveHits = 0;
      if (this.acquired && this.lastValidMs !== null && nowMs - this.lastValidMs >= this.loseAfterMs) {
        this.acquired = false;
      }
    }
    return this.acquired;
  }

  reset(): void {
    this.consecutiveHits = 0;
    this.lastValidMs = null;
    this.acquired = false;
  }
}
