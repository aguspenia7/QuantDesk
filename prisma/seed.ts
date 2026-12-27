import { PrismaClient } from "@prisma/client";
import { DEFAULT_ASSETS } from "../src/lib/market/default-assets";

const prisma = new PrismaClient();

async function main() {
  for (const asset of DEFAULT_ASSETS) {
    await prisma.asset.upsert({
      where: { symbol: asset.symbol },
      update: {
        displayName: asset.displayName,
        market: asset.market,
        baseSymbol: asset.baseSymbol,
        cedearRatio: asset.cedearRatio,
        currency: asset.currency,
      },
      create: {
        symbol: asset.symbol,
        displayName: asset.displayName,
        market: asset.market,
        baseSymbol: asset.baseSymbol,
        cedearRatio: asset.cedearRatio,
        currency: asset.currency,
        isActive: true,
        isWatchlist: true,
      },
    });
  }

  await prisma.appConfig.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      telegramEnabled: false,
      browserNotifEnabled: true,
      soundEnabled: true,
      scannerEnabled: true,
      scannerIntervalSec: 120,
      trackerIntervalSec: 30,
      minConfluenceScore: 82,
      defaultRiskReward: 1.8,
      enabledTimeframes: JSON.stringify(["15m", "1h", "4h", "1d"]),
    },
  });

  console.log(`Seed completado: ${DEFAULT_ASSETS.length} activos y configuracion inicial listos.`);
}

main()
  .catch((err) => {
    console.error("Error en seed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
