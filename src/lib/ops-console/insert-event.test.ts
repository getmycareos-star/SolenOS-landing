import { createPostgresPool } from "../telemetry-persistence/postgres-store";
import { getMemorySolenEvents, insertSolenEvent, resetSolenEventsMemoryForTests } from "./insert-event";

jest.mock("../telemetry-persistence/postgres-store", () => ({ createPostgresPool: jest.fn() }));
const mockedCreatePool = jest.mocked(createPostgresPool);

describe("ops telemetry persistence status", () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalNodeEnv = process.env.NODE_ENV;
  beforeEach(() => {
    resetSolenEventsMemoryForTests(); jest.clearAllMocks(); delete process.env.DATABASE_URL; process.env.NODE_ENV = "test";
  });
  afterAll(() => {
    if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = originalDatabaseUrl;
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = originalNodeEnv;
  });
  const input = { user_id: "user-1", event_name: "page_view", session_id: "session-1", metadata: {} };
  it("uses memory only outside production when no database is configured", async () => {
    expect(await insertSolenEvent(input)).toEqual({ success: true, persistence_status: "memory_only" });
    expect(getMemorySolenEvents()).toHaveLength(1);
  });
  it("never falls back to process memory in production without DATABASE_URL", async () => {
    process.env.NODE_ENV = "production";
    expect(await insertSolenEvent(input)).toEqual({ success: false, persistence_status: "not_persisted", reason: "database_not_configured" });
    expect(getMemorySolenEvents()).toHaveLength(0); expect(mockedCreatePool).not.toHaveBeenCalled();
  });
  it("confirms persistence only after PostgreSQL insert succeeds", async () => {
    process.env.DATABASE_URL = "postgres://configured";
    const query = jest.fn().mockResolvedValue({ rowCount: 1 }); mockedCreatePool.mockResolvedValue({ query } as never);
    expect(await insertSolenEvent(input)).toEqual({ success: true, persistence_status: "server_persisted" });
    expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.solen_events"), expect.any(Array));
    expect(getMemorySolenEvents()).toHaveLength(0);
  });
  it("does not buffer production events when PostgreSQL fails", async () => {
    process.env.NODE_ENV = "production"; process.env.DATABASE_URL = "postgres://configured";
    mockedCreatePool.mockResolvedValue({ query: jest.fn().mockRejectedValue(new Error("database unavailable")) } as never);
    expect(await insertSolenEvent(input)).toEqual({ success: false, persistence_status: "not_persisted", reason: "database_unavailable" });
    expect(getMemorySolenEvents()).toHaveLength(0);
  });
  it("rejects unknown event names and oversized metadata", async () => {
    expect(await insertSolenEvent({ ...input, event_name: "arbitrary_event" })).toMatchObject({ success: false, reason: "invalid_event" });
    expect(await insertSolenEvent({ ...input, metadata: { payload: "x".repeat(9000) } })).toMatchObject({ success: false, reason: "invalid_payload" });
    expect(getMemorySolenEvents()).toHaveLength(0);
  });
});
