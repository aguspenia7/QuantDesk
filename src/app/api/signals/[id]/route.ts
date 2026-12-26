import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";

const patchSignalSchema = z.object({
  status: z.enum(["ACTIVE", "WON", "LOST", "CANCELLED"]),
  exitPrice: z.number().positive().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (isDemoMode()) {
    return NextResponse.json({ error: "Modo Demo público: modificación de historial deshabilitada." }, { status: 403 });
  }
  await ensureSqliteWal();
  const { id } = await context.params;
  try {
    const body = await req.json();
    const parsed = patchSignalSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Estado inválido" }, { status: 400 });
    }

    const existing = await prisma.signal.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Señal no encontrada" }, { status: 404 });
    }

    const { status, exitPrice } = parsed.data;
    let pnlPercent = existing.pnlPercent;

    if (status === "WON" || status === "LOST") {
      const closePx =
        exitPrice ?? (status === "WON" ? existing.takeProfit : existing.stopLoss);
      const isShort = existing.type === "SHORT";
      pnlPercent = Number(
        (isShort
          ? ((existing.entryPrice - closePx) / existing.entryPrice) * 100
          : ((closePx - existing.entryPrice) / existing.entryPrice) * 100
        ).toFixed(2),
      );

      const updated = await prisma.signal.update({
        where: { id },
        data: {
          status,
          exitPrice: closePx,
          pnlPercent,
          closedAt: new Date(),
        },
      });
      return NextResponse.json({ signal: updated });
    }

    const updated = await prisma.signal.update({
      where: { id },
      data: {
        status,
        closedAt: status === "CANCELLED" ? new Date() : null,
      },
    });
    return NextResponse.json({ signal: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error actualizando señal";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (isDemoMode()) {
    return NextResponse.json({ error: "Modo Demo público: borrado de historial deshabilitado." }, { status: 403 });
  }
  await ensureSqliteWal();
  const { id } = await context.params;
  try {
    await prisma.signal.delete({ where: { id } });
    return NextResponse.json({ deleted: true });
  } catch {
    return NextResponse.json({ error: "Señal no encontrada" }, { status: 404 });
  }
}
