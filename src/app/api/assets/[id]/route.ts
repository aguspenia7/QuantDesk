import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";

const updateAssetSchema = z.object({
  displayName: z.string().min(1).max(64).optional(),
  cedearRatio: z.number().positive().nullable().optional(),
  isActive: z.boolean().optional(),
  isWatchlist: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (isDemoMode()) {
    return NextResponse.json({ error: "Modo Demo público: edición de activos deshabilitada." }, { status: 403 });
  }
  await ensureSqliteWal();
  const { id } = await context.params;
  try {
    const body = await req.json();
    const parsed = updateAssetSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Datos invalidos" }, { status: 400 });
    }

    const updated = await prisma.asset.update({
      where: { id },
      data: parsed.data,
    });
    return NextResponse.json({ asset: updated });
  } catch {
    return NextResponse.json({ error: "Activo no encontrado" }, { status: 404 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (isDemoMode()) {
    return NextResponse.json({ error: "Modo Demo público: borrado de activos deshabilitado." }, { status: 403 });
  }
  await ensureSqliteWal();
  const { id } = await context.params;
  try {
    await prisma.asset.delete({ where: { id } });
    return NextResponse.json({ deleted: true });
  } catch {
    return NextResponse.json({ error: "Activo no encontrado" }, { status: 404 });
  }
}
