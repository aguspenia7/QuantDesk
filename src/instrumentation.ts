export async function register() {
  // Skip infinite background timers in serverless environments (Vercel)
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.VERCEL !== "1") {
    const { startBackgroundEngine } = await import("@/lib/engine/scheduler");
    startBackgroundEngine();
  }
}
