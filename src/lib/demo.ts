/**
 * Public portfolio demo mode guard.
 * Enabled via DEMO_MODE=true (or NEXT_PUBLIC_DEMO_MODE=true) on public deployments (e.g. Vercel).
 * Prevents any visitor from modifying credentials, deleting watchlist assets, or placing real exchange orders,
 * while enabling interactive simulated Bybit order previews with zero API keys required.
 */
export function isDemoMode(): boolean {
  return (
    process.env.DEMO_MODE === "true" ||
    process.env.NEXT_PUBLIC_DEMO_MODE === "true"
  );
}
