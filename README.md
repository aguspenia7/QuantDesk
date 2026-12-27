# QuantDesk — Terminal Financiera Full-Stack & Motor Cuantitativo

[![Demo en Vivo](https://img.shields.io/badge/🚀_Demo_en_Vivo-quant--desk--ten.vercel.app-F59E0B?style=for-the-badge)](https://quant-desk-ten.vercel.app)

![Next.js](https://img.shields.io/badge/Next.js-15-black?style=flat-square&logo=next.js)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-SQLite_%2F_PostgreSQL-2D3748?style=flat-square&logo=prisma)
![Vitest](https://img.shields.io/badge/Tests-Vitest-6E9F18?style=flat-square&logo=vitest&logoColor=white)

Aplicación web full-stack de análisis financiero en tiempo real diseñada con estética minimalista profesional (**Grafito oscuro suave** por defecto + temas claros **Arena** y **Salvia** configurables en Ajustes). Monitorea **Criptomonedas, Acciones de EE. UU. y CEDEARs (Argentina)** usando fuentes 100% gratuitas, calcula indicadores técnicos propios y Smart Money Concepts (**BOS, CHoCH, FVG, IFVG, Volume Profile, MACD, ADX**), emite señales de alta probabilidad (`≥ 82/100`), rastrea mega-ballenas institucionales (`≥ USD 10M`), envía notificaciones a PC/Telegram y permite ejecutar órdenes selectivas en **Bybit Futuros (API V5)**.

---

## Dos formas de probar QuantDesk

| Opción | Acceso | Qué incluye |
| :--- | :--- | :--- |
| **🌐 Probar Online (Sin instalar nada)** | **[Abrir Demo en Vivo →](https://quant-desk-ten.vercel.app)** | Precios en vivo (Crypto, USA, CEDEARs + Dólar CCL), gráficos TradingView + Volume Profile + indicadores, Radar de señales, Tracker de Ballenas (SEC 13F + Futuros) y **Simulador Demo de órdenes Bybit**. Corre en `DEMO_MODE=true` (solo lectura en Ajustes, sin claves privadas). |
| **💻 Descargar y Usar en Modo Real (Local)** | **[Ver guía de instalación](#-instalación-y-uso-local-modo-real)** | Cloná o descargá el repositorio para inspeccionar todo el código fuente y correrlo en tu PC con SQLite local, worker automático en segundo plano, alertas reales por Telegram/PC y conexión real a tu cuenta de **Bybit (Mainnet o Testnet)**. |

---

## Vista Previa (Capturas Reales)

### Terminal de Gráficos en Vivo (Tema Grafito · Volume Profile · SMC · Señal TP/SL)
![Terminal de Gráficos en Vivo — QuantDesk](docs/screenshots/markets-terminal.png)

### Panel Principal y Rendimiento · Radar de Señales SMC (`≥ 82/100`) & Bybit 1-Clic
| Panel Principal (Crypto · USA · CEDEARs) | Radar de Señales SMC (BOS / CHoCH) & Bybit |
| :---: | :---: |
| ![Panel Principal — QuantDesk](docs/screenshots/dashboard-overview.jpg) | ![Radar de Señales — QuantDesk](docs/screenshots/signals-radar.png) |

### Tracker de Mega-Ballenas (`≥ USD 10M`) · Portafolios Institucionales SEC 13F
| Señales de Mega-Ballenas (SEC 13F) | Composición de Portafolios (Top 30 + CEDEARs) |
| :---: | :---: |
| ![Tracker de Ballenas — QuantDesk](docs/screenshots/whales-feed.png) | ![Portafolios de Ballenas — QuantDesk](docs/screenshots/whales-portfolios.png) |

### Mis Operaciones Bybit en Vivo · Noticias de Mercado (Breaking Wire)
| Mis Operaciones & Cuenta Bybit (Saldo · PyG desde Entrada) | Noticias en Vivo en Español (Crypto · USA · CEDEARs) |
| :---: | :---: |
| ![Mis Operaciones y Cuenta Bybit — QuantDesk](docs/screenshots/my-trades.png) | ![Noticias de Mercado en Vivo — QuantDesk](docs/screenshots/news-wire.png) |

---

## Funcionalidades Principales

### 1. Mercados en Vivo (119 Activos · 100% fuentes gratuitas)
- **Futuros Perpetuos Crypto & Acciones (Bybit):** 6 pares Crypto + **43 Futuros Perpetuos de Acciones** (`NVDA-PERP`, `TSLA-PERP`, `MU-PERP`, `MRNA-PERP`, `NBIS-PERP`, `IREN-PERP`, `ASTS-PERP`, `RKLB-PERP`, `SNDK-PERP`, `SPY-PERP`, etc.) con streaming en vivo y velas en `1m`, `5m`, `15m`, `1h`, `4h` y `1d`.
- **Acciones Reales USA & CEDEARs Argentina:** 43 Acciones USA + 27 CEDEARs con valuación sintética en ARS combinando el subyacente de EE. UU. y el **Dólar CCL** en vivo ([DolarAPI](https://dolarapi.com)). Incluye **switcher instantáneo en el gráfico** para pasar en 1 clic entre **Acción Real ↔ Futuro Perpetuo Bybit ↔ CEDEAR**, **⭐ Favoritos** y **buscador rápido `Ctrl + K`**.

### 2. Gráficos TradingView + Motor Cuantitativo & Smart Money (SMC)
- Implementado en TypeScript puro y cubierto con **20 tests unitarios en Vitest** (`src/lib/quant/` y `src/lib/news/`):
  - **Tendencia:** `EMA 50`, `EMA 200` y `WMA 200`
  - **Smart Money Concepts (`smc.ts`):** detección algorítmica de **BOS** (*Break of Structure*), **CHoCH** (*Change of Character*), **FVG** / **IFVG**, **Liquidity Sweeps** y patrones institucionales de vela para filtrar entradas de alta precisión
  - **Momentum y Fuerza:** **RSI (14)** de Wilder en subpanel sincronizado, **MACD (12, 26, 9)**, **ADX (14)** y volumen relativo institucional
  - **Volume Profile (VPVR):** histograma horizontal translúcido alineado al precio, **POC** (*Point of Control*), **VAH** / **VAL** (70% Value Area) y nodos HVN/LVN
  - **Calendario Earnings & Macro (FED/CPI):** avisos automáticos en el gráfico antes de balances trimestrales o eventos críticos de la Reserva Federal.
- Renderizado con **TradingView Lightweight Charts v5** multipanel con adaptación en vivo al tema visual (**Grafito / Arena / Salvia**) y **diseño mobile responsive**.

### 3. Dos Motores Separados + Simulador de Backtesting Walk-Forward (`/backtest`)
- **Futuros Perpetuos (Crypto & Acciones):** motor táctico SMC (`≥ 82/100`) con **filtro anti-contradicción con líder (`BTCUSDT` / `SPY-PERP`)**, **invalidación automática en cierre de vela** y **auto-cierre `reduceOnly` en Bybit** si seguiste una señal que luego se invalida.
- **Acciones Reales & CEDEARs:** motor Macro Diario/Semanal (`equity-investment.ts`) que evalúa valuación en rango de **52 semanas**, grandes soportes/resistencias macro y propone **rangos concretos de compra/venta** en USD y ARS con tesis redactada en español.
- **Ranking Top Win Rate (Futuros) & Simulador Backtest (`/backtest`):** escanea automáticamente los futuros perpetuos (Crypto y Acciones) sobre hasta 2 años de historial real (1.500–3.400 velas) para rankear por **Win Rate Validado (Wilson Score)**, y permite simular cualquier activo barra por barra sin *look-ahead bias* con **Curva de Capital (Equity Curve)**, Profit Factor y Max Drawdown.
- **Cartera Simulada de Oportunidades (`/portfolio`):** arranca 100% en liquidez (ej. \$10.000 USD en Acciones USA / Global o \$10.000.000 ARS en CEDEARs con Dólar CCL) y solo compra cuando surgen oportunidades macro reales (descuentos de 52 semanas, soportes diarios, RSI bajo), manteniendo los activos (*Buy & Hold*) para captar todo el potencial alcista en **30 días, 2, 3, 6 meses y 1 año**.

### 4. Ejecución Selectiva 1-Clic, Seguimiento Bybit, Calculadora de Riesgo & Alertas de Precio (`/trades`)
- Integración firmada con **HMAC-SHA256** (`src/lib/bybit/client.ts`) compatible con **Mainnet** y **Testnet (Demo)**.
- **Apartado «Mis Operaciones» (`/trades`):** saldo USDT disponible, margen bloqueado en posiciones abiertas, **PyG no realizada conjunta e individual desde tu entrada real**, **Curva de Rendimiento Personal acumulada**, **Calculadora de Position Sizing / Riesgo** (para Acciones/CEDEARs y Futuros), cierre 1-clic y gestor de **Alertas de Precio Personalizadas** (PC + Telegram).

### 5. Tracker de Mega-Ballenas Institucionales (≥ USD 10.000.000)
- **Fondos Institucionales (SEC EDGAR Form 13F-HR XML):** compara trimestres oficiales de **Cathie Wood (ARK Invest)**, **Warren Buffett (Berkshire Hathaway)**, **Michael Burry (Scion)**, **Bill Ackman (Pershing Square)**, **Stanley Druckenmiller (Duquesne)** y **Peter Thiel (Thiel Macro)** para detectar incorporaciones, salidas totales, aumentos/reducciones y **opciones CALL / PUT** de al menos **USD 10M**.
- **Mega-Ballenas Crypto (Spot & Futuros):** filtra únicamente ejecuciones institucionales **≥ USD 10M** en **Binance Spot**, **Binance Futuros** y **Bybit Futuros** (cero spam de órdenes chicas ni transferencias entre wallets).
- Separación por pestañas (**Crypto · Acciones USA · CEDEARs**) y apartado dedicado **Portafolios de cada Ballena** con composición completa.

### 6. Noticias de Mercado en Vivo (Breaking Wire en Español)
- Feed especializado en **Crypto, Acciones USA y CEDEARs** combinando fuentes RSS en español (Google News Finanzas, Cointelegraph ES) y fuentes internacionales (Yahoo Finance, CryptoCompare) traducidas automáticamente al español con titulares completos.
- Clasificación automática por **activo, impacto (`CRÍTICA` / `ALTO IMPACTO`) y sesgo (`↑ ALCISTA` / `↓ BAJISTA`)** para eventos críticos (renuncias de CEOs, balances, aprobación de ETFs, hackeos, decisiones de la FED).
- **Notificaciones Breaking News separadas en el costado izquierdo** con resúmenes ultra-cortos (ej. `NVDA: Renuncia CEO Jensen Huang`) para distinguirlas al instante de las señales de trading y ballenas.

### 7. Notificaciones Persistentes (PC + Telegram)
- **Server-Sent Events (SSE):** alertas en tiempo real con **Web Notifications API**, sonido sintetizado (**Web Audio API**) y **Centro de Notificaciones** persistente en la barra superior (con filtro anti-ráfaga al iniciar sesión).
- **Telegram Bot API:** alertas formateadas en HTML con configuración y botón de prueba desde `/settings`.

---

## Arquitectura

```mermaid
flowchart LR
    subgraph Sources["Fuentes de Datos Gratuitas"]
        BIN["Binance Spot & Futures (WS + REST)"]
        BYB["Bybit V5 (Market + Trading HMAC)"]
        YF["Yahoo Finance v8 (Acciones USA)"]
        CCL["DolarAPI (Dolar CCL)"]
        SEC["SEC EDGAR 13F XML & ARK CSV"]
    end

    subgraph Server["Next.js App Router (Node.js)"]
        MD["Market Data Layer + Cache TTL"]
        QE["Quant Engine (EMA/WMA 200, RSI, VP, S/R)"]
        WH["Whale Sync Engine (>= $500K)"]
        BG["Background Scheduler (instrumentation.ts)"]
        API["REST API Routes + SSE Stream"]
        DB[("SQLite + Prisma (WAL Mode)")]
    end

    subgraph UI["Frontend React + Tailwind v4"]
        DASH["Dashboard KPIs & Win Rate"]
        CHART["Lightweight Charts v5 + Volume Profile"]
        RADAR["Radar de Senales + Bybit 1-Clic"]
        WHALES["Ballenas & Portafolios 13F"]
        CFG["Ajustes (Bybit, Telegram, Alertas)"]
    end

    BIN --> MD
    YF --> MD
    CCL --> MD
    SEC --> WH
    BIN --> WH
    BYB --> WH
    MD --> QE
    QE --> BG
    WH --> BG
    BG --> DB
    BG --> API
    API --> UI
    BYB <--> API
```

---

## Decisiones Técnicas Destacadas
- **SQLite en modo WAL (`PRAGMA journal_mode = WAL`):** permite lecturas concurrentes de la UI mientras el worker en segundo plano actualiza precios, señales y ballenas sin bloqueos ni servicios pagos externos.
- **Indicadores en TypeScript puro con tests:** evita dependencias externas opacas, alinea timestamps 1:1 con `lightweight-charts` y asegura paridad con el RSI de Wilder de TradingView.
- **Análisis técnico de CEDEARs sobre USD subyacente:** evita falsas señales causadas únicamente por saltos del tipo de cambio, proyectando los niveles de entrada, TP y SL en ARS mediante el CCL en vivo.
- **Seguridad de credenciales:** las API Keys de Bybit y el Token de Telegram se persisten únicamente en la base SQLite local (excluida en `.gitignore`), nunca se exponen completas en respuestas GET (siempre enmascaradas) y los errores del servidor se sanitizan para no filtrar secretos.

---

## 💻 Instalación y Uso Local (Modo Real)

Si querés explorar el código o usar la terminal en tu propia computadora con **tu cuenta de Bybit (Mainnet/Testnet), alertas reales a tu Telegram y seguimiento automático en segundo plano**:

### Requisitos
- Node.js 20+ (probado en Node 22 y 26)

### Pasos
```bash
# 1. Clonar el repositorio (o descargarlo como ZIP desde el botón verde "<> Code")
git clone https://github.com/aguspenia7/QuantDesk.git
cd QuantDesk
npm install

# 2. Configurar variables de entorno (DEMO_MODE="false" para habilitar modo real local)
cp .env.example .env

# 3. Inicializar SQLite y cargar los 30 activos iniciales (Crypto, USA y CEDEARs)
npx prisma db push
npm run db:seed

# 4. Ejecutar en modo desarrollo
npm run dev
```

> **Tip en Windows PowerShell:** si PowerShell bloquea `npm.ps1`, ejecutá `npm.cmd run dev` o `npx.cmd prisma db push`.

Abrir en el navegador: [http://localhost:3000](http://localhost:3000) — luego entrá a `/settings` para vincular opcionalmente tu bot de Telegram o tus API Keys de Bybit (se guardan únicamente en tu base SQLite local `prisma/dev.db`, ignorada por Git).

---

## Tests y Validación

```bash
# Ejecutar suite unitaria del motor cuantitativo (EMA, WMA, RSI, ATR, S/R, Volume Profile, Señales)
npm test

# Verificación de tipos TypeScript
npx tsc --noEmit

# Build de producción
npm run build
```

---

## Estructura del Proyecto

```text
├── prisma/
│   ├── schema.prisma         # Modelos SQLite (Asset, Signal, WhaleAlert, WhalePortfolioHolding, BybitOrder, AppConfig)
│   └── seed.ts               # Carga inicial de 30 activos y ratios BYMA
└── src/
    ├── instrumentation.ts    # Inicio del worker en segundo plano
    ├── app/                  # Vistas (/, /markets, /signals, /whales, /settings) y API Routes
    ├── components/           # UI modular (chart, dashboard, signals, whales, bybit, settings, layout)
    └── lib/
        ├── quant/            # Indicadores, Volume Profile, S/R, Motor de Señales y tests Vitest
        ├── market/           # Conectores Binance, Yahoo Finance, DolarAPI y valuación CEDEARs
        ├── whales/           # Parsers SEC 13F XML, ARK CSV y barridas Spot/Futuros >= $500K
        ├── bybit/            # Cliente autenticado Bybit V5 (HMAC-SHA256)
        ├── engine/           # Scanner, Tracker TP/SL, Scheduler y EventBus SSE
        └── notifications/    # Integración Telegram Bot API
```

---

> **Aviso:** Este proyecto fue desarrollado con fines educativos y de análisis personal. No constituye asesoramiento financiero ni recomendación de inversión.
