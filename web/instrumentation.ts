export async function register() {
  // A self-hosted server (npm start / Docker) runs the negotiator on a timer, so it
  // keeps working when nobody has the page open. Serverless hosts use /api/outreach/cron.
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NABLOKI_BACKGROUND === "0") return;
  const g = globalThis as { __nablokiTimer?: ReturnType<typeof setInterval> };
  if (g.__nablokiTimer) return;
  const { tickAll } = await import("./lib/outreach/runner");
  const every = Number(process.env.NABLOKI_TICK_MS ?? 15_000);
  let running = false;
  g.__nablokiTimer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await tickAll();
    } catch (err) {
      const { reportError } = await import("./lib/monitoring");
      reportError(err, { where: "outreach timer" });
    } finally {
      running = false;
    }
  }, every);
}

/** Errors thrown while rendering or in route handlers (Next.js calls this on the server). */
export async function onRequestError(err: unknown, request: { path: string; method: string }, context: { routerKind: string; routePath: string; routeType: string }) {
  const { reportError } = await import("./lib/monitoring");
  reportError(err, { where: "request", method: request.method, route: context.routePath, kind: context.routeType });
}
