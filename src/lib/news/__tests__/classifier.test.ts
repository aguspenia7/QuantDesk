import { describe, expect, it } from "vitest";
import { classifyNewsHeadline } from "../classifier";

describe("Breaking News Wire Classifier", () => {
  it("classifies CEO resignation as CRITICAL BEARISH with ultra-short Spanish summary", () => {
    const res = classifyNewsHeadline("Nvidia CEO Jensen Huang resigns unexpectedly amid board shakeup");
    expect(res.symbol).toBe("NVDA");
    expect(res.market).toBe("USA");
    expect(res.impact).toBe("CRITICAL");
    expect(res.sentiment).toBe("BEARISH");
    expect(res.eventTag).toBe("CEO");
    expect(res.shortHeadline).toBe("NVDA: Renuncia CEO Jensen Huang");
  });

  it("classifies Spot ETF approval as CRITICAL BULLISH for Crypto", () => {
    const res = classifyNewsHeadline("SEC approves spot Solana ETF filing for major asset managers", "CRYPTO");
    expect(res.symbol).toBe("SOLUSDT");
    expect(res.market).toBe("CRYPTO");
    expect(res.impact).toBe("CRITICAL");
    expect(res.sentiment).toBe("BULLISH");
    expect(res.eventTag).toBe("ETF");
    expect(res.shortHeadline).toBe("SOL: Aprobación de ETF Spot confirmada");
  });

  it("classifies major exchange hack as CRITICAL BEARISH", () => {
    const res = classifyNewsHeadline("Major crypto exchange hacked for $120 million in hot wallet exploit", "CRYPTO");
    expect(res.impact).toBe("CRITICAL");
    expect(res.sentiment).toBe("BEARISH");
    expect(res.eventTag).toBe("HACK");
  });
});
