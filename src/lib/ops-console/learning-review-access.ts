import "server-only";

/** Fail-closed deployment gate for the internal reviewer console. */
export function learningReviewConsoleAvailable(request: Request): boolean {
  const hostname = new URL(request.url).hostname.toLowerCase();
  const local = hostname === "localhost" || hostname === "127.0.0.1";
  if (local && process.env.NODE_ENV !== "production") return true;
  return (
    process.env.CONTEXT === "production" &&
    process.env.SOLENOS_LEARNING_REVIEW_CONSOLE_ENABLED === "true"
  );
}
