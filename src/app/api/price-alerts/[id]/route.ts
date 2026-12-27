import { NextRequest, NextResponse } from "next/server";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";

export const dynamic = "force-dynamic";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (isDemoMode()) {
    return NextResponse.json({ ok: true });
  }

  await ensureSqliteWal();
  await prisma.priceAlert.deleteMany({ where: { id } });
  return NextResponse.json({ ok: true });
}
