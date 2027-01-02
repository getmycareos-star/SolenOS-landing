/**
 * Server-side insert into solen_events. No business logic.
 */

import type { Pool } from "pg";
import { createPostgresPool } from "../telemetry-persistence/postgres-store";
import { isOpsEventName } from "./event-names";

export type SolenEventRow = {
  id: number;
  user_id: string | null;
  event_name: string;
  timestamp: string;
  session_id: string;
  metadata: Record<string, unknown>;
};

const memoryEvents: SolenEventRow[] = [];
let poolPromise: Promise<Pool> | null = null;
let idCounter = 1;

async function getPool(): Promise<Pool | null> {
  if (!process.env.DATABASE_URL?.trim()) return null;
  if (!poolPromise) {
    poolPromise = createPostgresPool().catch((error) => {
      poolPromise = null;
      throw error;
    });
  }
  return poolPromise;
}

export function getMemorySolenEvents(): readonly SolenEventRow[] {
  return memoryEvents;
}

export function resetSolenEventsMemoryForTests(): void {
  memoryEvents.length = 0;
  idCounter = 1;
  poolPromise = null;
}

export type SolenEventPersistenceStatus = "server_persisted" | "memory_only" | "not_persisted";

export async function insertSolenEvent(input: {
  user_id: string | null;
  event_name: string;
  session_id: string;
  metadata?: Record<string, unknown>;
}): Promise<{ success: boolean; persistence_status: SolenEventPersistenceStatus; reason?: string }> {
  if (!isOpsEventName(input.event_name)) {
    return { success: false, persistence_status: "not_persisted", reason: "invalid_event" };
  }
  const sessionId = input.session_id?.trim();
  const userId = input.user_id?.trim() || null;
  const metadata = input.metadata ?? {};
  if (!sessionId || sessionId.length > 160 || (userId !== null && userId.length > 160) || typeof metadata !== "object" || Array.isArray(metadata)) {
    return { success: false, persistence_status: "not_persisted", reason: "invalid_payload" };
  }
  let serializedMetadata: string;
  try {
    serializedMetadata = JSON.stringify(metadata);
    if (new TextEncoder().encode(serializedMetadata).byteLength > 8192) {
      return { success: false, persistence_status: "not_persisted", reason: "invalid_payload" };
    }
  } catch {
    return { success: false, persistence_status: "not_persisted", reason: "invalid_payload" };
  }
  let pool: Pool | null = null;
  try {
    pool = await getPool();
  } catch {
    // Telemetry is non-blocking; the explicit result below records memory-only status.
  }

  if (pool) {
    try {
      const inserted = await pool.query(
        `INSERT INTO public.solen_events (user_id, event_name, session_id, metadata)
         VALUES ($1, $2, $3, $4::jsonb)`,
        [
          userId,
          input.event_name,
          sessionId,
          serializedMetadata,
        ],
      );
      if (inserted.rowCount === 1) return { success: true, persistence_status: "server_persisted" };
    } catch {
      // Do not retain a rejected pool promise; the next event may recover.
      poolPromise = null;
    }
  }

  if (process.env.NODE_ENV === "production") {
    return { success: false, persistence_status: "not_persisted", reason: process.env.DATABASE_URL?.trim() ? "database_unavailable" : "database_not_configured" };
  }

  memoryEvents.push({
    id: idCounter++,
    user_id: userId,
    event_name: input.event_name,
    timestamp: new Date().toISOString(),
    session_id: sessionId,
    metadata,
  });
  return { success: true, persistence_status: "memory_only" };
}
