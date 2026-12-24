/**
 * Last-visit state is owned by the PostgreSQL workspace-activity API.
 * This module remains as a compatibility shim for older internal imports;
 * it deliberately keeps no process-local or browser-local visit history.
 */
export function recordMvpVisit(
  _caregiverId: string,
  _eventCount: number,
  _unresolved: string[],
): void {
  // Intentionally no-op. Never treat process memory as a visit boundary.
}

export function getLastMvpVisit(_caregiverId: string): {
  visited_at: string | null;
  prior_event_count: number;
  prior_unresolved: string[];
} {
  return {
    visited_at: null,
    prior_event_count: 0,
    prior_unresolved: [],
  };
}

export function resetMvpSurfaceStore(): void {
  // No in-memory visit state exists to reset.
}
