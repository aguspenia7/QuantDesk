import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
      <div className="font-mono text-4xl font-bold text-amber-400">404</div>
      <h1 className="mt-2 text-base font-semibold text-zinc-100">
        Vista no encontrada en la Terminal
      </h1>
      <Link
        href="/"
        className="mt-4 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-400"
      >
        Volver al Dashboard
      </Link>
    </div>
  );
}
