"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export type AppTheme = "sand" | "sage" | "twilight";

export interface ThemeChartColors {
  bg: string;
  text: string;
  grid: string;
  border: string;
  crosshair: string;
  crosshairLabelBg: string;
  entryLine: string;
  vaLine: string;
}

const THEME_STORAGE_KEY = "quantdesk_theme_v2";

export const THEME_META: Record<
  AppTheme,
  {
    id: AppTheme;
    label: string;
    swatch: string;
    isDark: boolean;
    chart: ThemeChartColors;
  }
> = {
  sand: {
    id: "sand",
    label: "Arena",
    swatch: "#E7E1D5",
    isDark: false,
    chart: {
      bg: "#F8F6F1",
      text: "#57534E",
      grid: "rgba(28, 25, 23, 0.06)",
      border: "#DDD7CC",
      crosshair: "rgba(180, 83, 9, 0.45)",
      crosshairLabelBg: "#292524",
      entryLine: "#1C1917",
      vaLine: "rgba(15, 118, 110, 0.45)",
    },
  },
  sage: {
    id: "sage",
    label: "Salvia",
    swatch: "#D5E2DC",
    isDark: false,
    chart: {
      bg: "#F3F7F5",
      text: "#4B635B",
      grid: "rgba(20, 34, 30, 0.06)",
      border: "#CFE0D8",
      crosshair: "rgba(13, 148, 136, 0.45)",
      crosshairLabelBg: "#134E4A",
      entryLine: "#0F172A",
      vaLine: "rgba(13, 148, 136, 0.45)",
    },
  },
  twilight: {
    id: "twilight",
    label: "Grafito",
    swatch: "#2D333B",
    isDark: true,
    chart: {
      bg: "#242A32",
      text: "#9CA3AF",
      grid: "rgba(255, 255, 255, 0.05)",
      border: "rgba(255, 255, 255, 0.10)",
      crosshair: "rgba(245, 158, 11, 0.5)",
      crosshairLabelBg: "#373E47",
      entryLine: "#F0F6FC",
      vaLine: "rgba(45, 212, 191, 0.38)",
    },
  },
};

interface ThemeContextValue {
  theme: AppTheme;
  setTheme: (next: AppTheme) => void;
  isDark: boolean;
  chartColors: ThemeChartColors;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<AppTheme>("twilight");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY) as AppTheme | null;
      if (saved && saved in THEME_META) {
        setThemeState(saved);
        document.documentElement.setAttribute("data-theme", saved);
        return;
      }
    } catch {
      // Ignore storage errors
    }
    document.documentElement.setAttribute("data-theme", "twilight");
  }, []);

  const setTheme = useCallback((next: AppTheme) => {
    setThemeState(next);
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const value = useMemo<ThemeContextValue>(() => {
    const meta = THEME_META[theme];
    return {
      theme,
      setTheme,
      isDark: meta.isDark,
      chartColors: meta.chart,
    };
  }, [theme, setTheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useAppTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useAppTheme debe usarse dentro de ThemeProvider");
  }
  return ctx;
}
