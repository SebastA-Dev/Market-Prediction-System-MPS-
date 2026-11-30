"""
Servicio de adquisición de datos financieros.
Consume los routers y clientes de infrastructure (YahooFinance, Polygon, Finnhub, FMP, FRED, CoinGecko)
para descargar series históricas y datos macroeconómicos requeridos por el pipeline analítico.
"""

import sys
import logging
from pathlib import Path
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional
import logging
import pandas as pd
from fastapi import HTTPException

from infrastructure.api.errors import raise_upstream_error
from infrastructure.api.routers import (
    YahooFinance as YF_router,
    Polygon as PG_router,
    Finnhub as FH_router,
    FMP as FMP_router,
    FRED as FRED_router,
    CoinGecko as CG_router,
)
from infrastructure.data_providers.schemas import (
    YahooFinanceSchemas as YF_schemas,
    PolygonSchemas as PG_schemas,
    FinnhubSchema as FH_schemas,
    FMPSchemas as FMP_schemas,
    FREDSchemas as FRED_schemas,
    CoinGeckoSchemas as CG_schemas,
)

logger = logging.getLogger(__name__)


class DataAcquisitionService:
    """
    Coordina la obtención de datos brutos desde múltiples fuentes de mercado.
    Mapea las respuestas estructuradas a DataFrames estandarizados.
    """

    @staticmethod
    def fetch_yahoo_ohlcv(
        symbol: str, range_str: str = "2y", interval: str = "1d"
    ) -> Optional[pd.DataFrame]:
        """
        Descarga velas OHLCV desde Yahoo Finance.
        Retorna DataFrame con columnas: [Date, Open, High, Low, Close, Adj Close, Volume]
        """
        try:
            params = YF_schemas.YahooChartParams(
                symbol=symbol,
                range=range_str,
                interval=interval,
                include_pre_post=False,
            )
            resp = YF_router.chart(params)
            if not resp or not resp.chart or not resp.chart.result:
                logger.warning(
                    f"[DataAcquisition] No se obtuvieron datos de Yahoo Finance para {symbol}"
                )
                return None

            result = resp.chart.result[0]
            timestamps = result.timestamp
            indicators = result.indicators.quote[0]
            adj_close_list = None
            if result.indicators.adjclose and len(result.indicators.adjclose) > 0:
                adj_close_list = result.indicators.adjclose[0].adjclose

            df = pd.DataFrame(
                {
                    "Date": pd.to_datetime(timestamps, unit="s"),
                    "Open": indicators.open,
                    "High": indicators.high,
                    "Low": indicators.low,
                    "Close": indicators.close,
                    "Adj Close": adj_close_list if adj_close_list else indicators.close,
                    "Volume": indicators.volume,
                }
            )
            df = df.dropna(subset=["Close"]).reset_index(drop=True)
            logger.info(
                f"[DataAcquisition] Yahoo Finance: {len(df)} registros descargados para {symbol}"
            )
            return df
        except HTTPException:
            raise
        except Exception as e:
            logger.error(
                f"[DataAcquisition] Error consultando Yahoo Finance para {symbol}: {e}"
            )
            raise_upstream_error(e)

    @staticmethod
    def fetch_polygon_ohlcv(
        ticker: str,
        from_date: Optional[str] = None,
        to_date: Optional[str] = None,
        multiplier: int = 1,
        timespan: str = "day",
    ) -> Optional[pd.DataFrame]:
        """
        Descarga barras OHLCV agregadas desde Polygon.io.
        """
        try:
            if not to_date:
                to_date = datetime.now().strftime("%Y-%m-%d")
            if not from_date:
                from_date = (datetime.now() - timedelta(days=365 * 2)).strftime(
                    "%Y-%m-%d"
                )

            params = PG_schemas.AggregatesParams(
                ticker=ticker,
                multiplier=multiplier,
                timespan=timespan,
                from_date=from_date,
                to_date=to_date,
                adjusted=True,
                sort="asc",
                limit=5000,
            )
            resp = PG_router.aggregates(params)
            if not resp or not resp.results:
                logger.warning(
                    f"[DataAcquisition] No se obtuvieron datos de Polygon para {ticker}"
                )
                return None

            records = []
            for bar in resp.results:
                records.append(
                    {
                        "Date": pd.to_datetime(bar.t, unit="ms"),
                        "Open": bar.o,
                        "High": bar.h,
                        "Low": bar.l,
                        "Close": bar.c,
                        "Adj Close": bar.c,
                        "Volume": bar.v,
                    }
                )
            df = pd.DataFrame(records)
            logger.info(
                f"[DataAcquisition] Polygon.io: {len(df)} registros descargados para {ticker}"
            )
            return df
        except HTTPException:
            raise
        except Exception as e:
            logger.error(
                f"[DataAcquisition] Error consultando Polygon para {ticker}: {e}"
            )
            raise_upstream_error(e)

    @staticmethod
    def fetch_sector_performance() -> Optional[List[Dict]]:
        """
        Descarga el rendimiento sectorial en tiempo real desde FMP para análisis de contexto y correlación.
        """
        try:
            items = FMP_router.sector_performance()
            if items:
                return [item.model_dump() for item in items]
            return None
        except Exception as e:
            logger.error(
                f"[DataAcquisition] Error consultando FMP sector_performance: {e}"
            )
            raise_upstream_error(e)

    @staticmethod
    def fetch_macro_series(
        series_id: str = "GDP", limit: int = 100
    ) -> Optional[pd.DataFrame]:
        """
        Descarga indicadores macroeconómicos desde FRED (ej: VIX, DGS10, GDP, CPI).
        """
        try:
            params = FRED_schemas.FREDObservationsParams(
                series_id=series_id,
                limit=limit,
                sort_order="desc",
            )
            resp = FRED_router.series_observations(params)
            if not resp or not resp.observations:
                return None

            records = [
                {
                    "Date": pd.to_datetime(obs.date),
                    "Value": pd.to_numeric(obs.value, errors="coerce"),
                }
                for obs in resp.observations
            ]
            df = (
                pd.DataFrame(records)
                .dropna()
                .sort_values("Date")
                .reset_index(drop=True)
            )
            return df
        except Exception as e:
            logger.error(
                f"[DataAcquisition] Error consultando FRED series {series_id}: {e}"
            )
            raise_upstream_error(e)

    @staticmethod
    def discover_universe(max_stocks: int = 20, max_crypto: int = 8) -> List[str]:
        """
        Descubre dinámicamente un universo representativo de activos:
        1. FMP company_screener (mega/large cap balanceado por sector round-robin).
        2. Fallback a Finnhub stock_symbols si FMP no alcanza max_stocks.
        3. CoinGecko coins_markets excluyendo stablecoins.
        """
        discovered: List[str] = []
        stocks_added = 0

        # 1. FMP Company Screener (acciones de alta capitalización diversificadas por sector)
        try:
            screener_params = FMP_schemas.CompanyScreenerParams(
                market_cap_more_than=50_000_000_000,
                limit=max(max_stocks * 4, 60),
            )
            items = FMP_router.company_screener(screener_params)
            by_sector: Dict[str, List[str]] = {}
            for item in items:
                sym = (getattr(item, "symbol", "") or "").strip().upper()
                if not sym or len(sym) > 5 or not sym.isalpha():
                    continue
                sec = (getattr(item, "sector", None) or "General").strip()
                by_sector.setdefault(sec, []).append(sym)

            sector_queues = [list(dict.fromkeys(syms)) for syms in by_sector.values() if syms]
            while stocks_added < max_stocks and any(sector_queues):
                for q in sector_queues:
                    if not q:
                        continue
                    sym = q.pop(0)
                    if sym not in discovered:
                        discovered.append(sym)
                        stocks_added += 1
                        if stocks_added >= max_stocks:
                            break
            logger.info(
                f"[DataAcquisition] FMP screener aportó {stocks_added} acciones en {len(sector_queues)} sectores."
            )
        except Exception as e:
            logger.warning(f"[DataAcquisition] FMP screener no disponible: {e}")

        # 2. Polygon Grouped Daily (todo el mercado US ordenado por volumen en USD, saltando fines de semana)
        if stocks_added < max_stocks:
            checked_dates = 0
            for days_back in range(1, 10):
                dt = datetime.utcnow() - timedelta(days=days_back)
                if dt.weekday() >= 5:
                    continue
                if checked_dates >= 2:
                    break
                checked_dates += 1
                trade_date = dt.strftime("%Y-%m-%d")
                try:
                    pg_resp = PG_router.grouped_daily(
                        PG_schemas.GroupedDailyParams(date=trade_date, adjusted=True)
                    )
                    if pg_resp and pg_resp.results:
                        liquid_bars = sorted(
                            [
                                b
                                for b in pg_resp.results
                                if b.ticker.isalpha()
                                and 1 <= len(b.ticker) <= 5
                                and b.c > 5.0
                                and b.v > 0
                            ],
                            key=lambda b: b.v * b.c,
                            reverse=True,
                        )
                        for bar in liquid_bars:
                            sym = bar.ticker.upper()
                            if sym not in discovered:
                                discovered.append(sym)
                                stocks_added += 1
                            if stocks_added >= max_stocks:
                                break
                        logger.info(
                            f"[DataAcquisition] Polygon grouped_daily ({trade_date}) aportó {stocks_added} activos líquidos de {len(pg_resp.results)} totales."
                        )
                        break
                except Exception as e:
                    logger.warning(f"[DataAcquisition] Polygon grouped_daily ({trade_date}) no disponible: {e}")

        # 3. Fallback Finnhub si aún faltan acciones
        if stocks_added < max_stocks:
            try:
                params = FH_schemas.StockSymbolsParams(exchange="US")
                symbols = FH_router.stock_symbols(params)
                for item in symbols:
                    sym = (getattr(item, "symbol", "") or "").strip().upper()
                    sym_type = (getattr(item, "type", "") or "").strip().lower()
                    if not sym or len(sym) > 5 or not sym.isalpha():
                        continue
                    if sym_type and "common" not in sym_type and "etp" not in sym_type:
                        continue
                    if sym not in discovered:
                        discovered.append(sym)
                        stocks_added += 1
                    if stocks_added >= max_stocks:
                        break
                logger.info(f"[DataAcquisition] Total acciones tras fallback Finnhub: {stocks_added}.")
            except Exception as e:
                logger.warning(f"[DataAcquisition] No se pudo descubrir universo en Finnhub: {e}")

        # 3. Criptomonedas principales en CoinGecko (/coins/markets) sin stablecoins
        stablecoins = {
            "USDT", "USDC", "DAI", "FDUSD", "USDS", "TUSD",
            "USDE", "PYUSD", "BSC-USD", "STETH", "WSTETH",
        }
        crypto_added = 0
        if max_crypto > 0:
            try:
                cg_params = CG_schemas.CoinMarketsParams(
                    vs_currency="usd",
                    per_page=max_crypto + 10,
                    page=1,
                )
                coins = CG_router.coins_markets(cg_params)
                for coin in coins:
                    sym = (getattr(coin, "symbol", "") or "").strip().upper()
                    if not sym or not sym.isalnum() or sym in stablecoins:
                        continue
                    pair = f"{sym}-USD"
                    if pair not in discovered:
                        discovered.append(pair)
                        crypto_added += 1
                    if crypto_added >= max_crypto:
                        break
                logger.info(f"[DataAcquisition] CoinGecko descubrió {crypto_added} criptoactivos.")
            except Exception as e:
                logger.warning(f"[DataAcquisition] No se pudo descubrir universo en CoinGecko: {e}")

        return discovered

    @staticmethod
    def fetch_market_regime() -> Dict[str, Any]:
        """
        Recolecta señales cualitativas/macroeconómicas reales desde FMP, FRED y CoinGecko.
        Cada fuente falla de forma aislada sin abortar las demás.
        """
        regime: Dict[str, Any] = {}
        try:
            sectors = DataAcquisitionService.fetch_sector_performance()
            if sectors:
                regime["sector_performance"] = sectors
        except Exception as e:
            logger.warning(f"[DataAcquisition] Sin sector_performance FMP: {e}")

        try:
            vix_df = DataAcquisitionService.fetch_macro_series("VIXCLS", limit=5)
            if vix_df is not None and not vix_df.empty:
                regime["latest_vix"] = round(float(vix_df.iloc[-1]["Value"]), 2)
        except Exception as e:
            logger.warning(f"[DataAcquisition] Sin serie FRED VIXCLS: {e}")

        try:
            dgs10_df = DataAcquisitionService.fetch_macro_series("DGS10", limit=5)
            if dgs10_df is not None and not dgs10_df.empty:
                regime["latest_treasury_10y"] = round(float(dgs10_df.iloc[-1]["Value"]), 2)
        except Exception as e:
            logger.warning(f"[DataAcquisition] Sin serie FRED DGS10: {e}")

        try:
            cg_global = CG_router.global_market()
            if cg_global and cg_global.data:
                regime["crypto_market_cap_change_24h"] = round(
                    float(cg_global.data.market_cap_change_percentage_24h_usd), 2
                )
        except Exception as e:
            logger.warning(f"[DataAcquisition] Sin CoinGecko global_market: {e}")

        return regime
