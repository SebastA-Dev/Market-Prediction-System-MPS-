"""
Servicio de Análisis Cualitativo, Macroeconómico y de Sentimiento en Vivo.
Enriquece la inferencia cuantitativa (MASTER + Galformer) en cada petición de
/api/v1/predict/intent con señales cualitativas reales:
1. Régimen macroeconómico y sectorial (FRED VIXCLS/DGS10, FMP sector_performance, CoinGecko global).
2. Sentimiento en titulares recientes (Yahoo Finance search + Finnhub company_news opcional).
3. Consenso de precio objetivo de analistas (FMP price_target_consensus) e insider sentiment opcional.
"""

from datetime import datetime, timedelta, timezone
import logging
import re
import threading
import time
from typing import Any, Dict, List, Optional, Tuple
import numpy as np

from infrastructure.api.routers import (
    Finnhub as FH_router,
    FMP as FMP_router,
    YahooFinance as YF_router,
)
from infrastructure.data_providers.schemas import (
    FinnhubSchema as FH_schemas,
    FMPSchemas as FMP_schemas,
    YahooFinanceSchemas as YF_schemas,
)
from ..data_cleaning.data_acquisition import DataAcquisitionService

logger = logging.getLogger(__name__)


POSITIVE_TERMS = {
    "beat", "beats", "surge", "surges", "surging", "rally", "rallies", "upgrade",
    "upgrades", "growth", "profit", "profits", "record", "bullish", "strong",
    "stronger", "expand", "expansion", "outperform", "soar", "soars", "gain",
    "gains", "buy", "boost", "boosts", "ai", "innovation", "breakthrough",
    "rebound", "optimism", "upside", "alcista", "crecimiento", "supera",
}

NEGATIVE_TERMS = {
    "miss", "misses", "drop", "drops", "plunge", "plunges", "downgrade",
    "downgrades", "lawsuit", "probe", "investigation", "loss", "losses", "cut",
    "cuts", "bearish", "warning", "risk", "risks", "crash", "slump", "fall",
    "falls", "decline", "declines", "tariff", "tariffs", "layoff", "layoffs",
    "recall", "weak", "weaker", "sell", "selloff", "uncertainty", "caida",
    "bajista", "riesgo", "recorte",
}

SECTOR_ENGLISH_HINTS: Dict[str, Tuple[str, ...]] = {
    "tecnología": ("technology", "tech"),
    "semiconductores": ("technology", "semiconductor"),
    "energía": ("energy",),
    "finanzas": ("financial",),
    "salud": ("healthcare",),
    "consumo": ("consumer",),
}

_WORD_RE = re.compile(r"[a-zA-ZáéíóúñÁÉÍÓÚÑ]+")


class QualitativeSentimentService:
    """
    Combina contexto macro/sectorial y señales cualitativas por activo con caché TTL
    para respetar límites de tasa de los proveedores externos.
    """

    MACRO_TTL_SECONDS = 300.0
    ASSET_TTL_SECONDS = 600.0

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._macro_cache: Optional[Tuple[float, Dict[str, Any]]] = None
        self._asset_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}

    def _get_cached_regime(self) -> Dict[str, Any]:
        now = time.monotonic()
        with self._lock:
            if self._macro_cache and (now - self._macro_cache[0]) < self.MACRO_TTL_SECONDS:
                return dict(self._macro_cache[1])

        regime = DataAcquisitionService.fetch_market_regime()
        with self._lock:
            self._macro_cache = (now, dict(regime))
        return regime

    @staticmethod
    def _extract_sector_change(item: Dict[str, Any]) -> Optional[float]:
        raw = item.get("average_change")
        if raw is None:
            raw = item.get("averageChange")
        try:
            return float(raw) if raw is not None else None
        except (TypeError, ValueError):
            return None

    def get_macro_context(
        self, intent_type_str: str, parsed_sector: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Evalúa el régimen macroeconómico actual y construye un resumen condicional.
        """
        regime = self._get_cached_regime()
        modifier = 0.0
        parts: List[str] = []

        vix = regime.get("latest_vix")
        if isinstance(vix, (int, float)):
            if vix > 25.0:
                modifier -= 0.12
                vix_tone = "entorno de cautela por volatilidad elevada"
            elif vix < 16.0:
                modifier += 0.08
                vix_tone = "entorno favorable de volatilidad contenida"
            else:
                vix_tone = "volatilidad en rango moderado"
            parts.append(f"el índice VIX se ubica en {vix:.2f} ({vix_tone})")

        dgs10 = regime.get("latest_treasury_10y")
        if isinstance(dgs10, (int, float)):
            if dgs10 > 4.75:
                modifier -= 0.05
                rate_tone = "condiciones financieras restrictivas"
            elif dgs10 < 3.8:
                modifier += 0.05
                rate_tone = "presión moderada en tasas"
            else:
                rate_tone = "tasas en zona intermedia"
            parts.append(f"el bono del Tesoro a 10 años registra {dgs10:.2f}% ({rate_tone})")

        sectors = regime.get("sector_performance") or []
        sector_changes: List[Tuple[str, float]] = []
        for s in sectors:
            name = str(s.get("sector") or "").strip()
            chg = self._extract_sector_change(s)
            if name and chg is not None:
                sector_changes.append((name, chg))

        if sector_changes:
            matched_change: Optional[Tuple[str, float]] = None
            if parsed_sector:
                hints = SECTOR_ENGLISH_HINTS.get(parsed_sector.strip().lower(), ())
                for sec_name, chg in sector_changes:
                    lower_name = sec_name.lower()
                    if any(h in lower_name for h in hints):
                        matched_change = (sec_name, chg)
                        break

            if matched_change is not None:
                modifier += float(np.clip(matched_change[1] / 5.0, -0.08, 0.08))
                parts.append(
                    f"el desempeño sectorial reciente en {matched_change[0]} marca {matched_change[1]:+.2f}%"
                )
            else:
                avg_sec = float(np.mean([c for _, c in sector_changes]))
                modifier += float(np.clip(avg_sec / 6.0, -0.06, 0.06))
                top_sec = max(sector_changes, key=lambda item: abs(item[1]))
                parts.append(
                    f"en sectores destaca {top_sec[0]} ({top_sec[1]:+.2f}%, promedio muestral {avg_sec:+.2f}%)"
                )

        crypto_24h = regime.get("crypto_market_cap_change_24h")
        if isinstance(crypto_24h, (int, float)):
            parts.append(f"el mercado cripto global muestra variación de {crypto_24h:+.2f}% en 24h")

        macro_modifier = float(np.clip(modifier, -0.25, 0.25))

        if parts:
            macro_text = (
                f"Régimen macroeconómico observado ({intent_type_str}): "
                + "; ".join(parts)
                + ". Estas condiciones se ponderan de manera probabilística junto a las series cuantitativas."
            )
        else:
            macro_text = (
                "No se obtuvieron indicadores macroeconómicos en vivo en este instante; "
                "la estimación se apoya en las series históricas y volatilidad observada."
            )

        return {
            "regime": regime,
            "macro_modifier": macro_modifier,
            "macro_text": macro_text,
        }

    @staticmethod
    def _score_headlines(headlines: List[str]) -> float:
        if not headlines:
            return 0.0

        scores: List[float] = []
        for title in headlines:
            tokens = [t.lower() for t in _WORD_RE.findall(title)]
            if not tokens:
                continue
            pos = sum(1 for tok in tokens if tok in POSITIVE_TERMS)
            neg = sum(1 for tok in tokens if tok in NEGATIVE_TERMS)
            total = pos + neg
            if total > 0:
                scores.append((pos - neg) / float(total))
            else:
                scores.append(0.0)

        if not scores:
            return 0.0
        return float(np.clip(np.mean(scores), -1.0, 1.0))

    def _fetch_raw_asset_signals(self, ticker: str) -> Dict[str, Any]:
        now = time.monotonic()
        cache_key = ticker.upper()
        with self._lock:
            cached = self._asset_cache.get(cache_key)
            if cached and (now - cached[0]) < self.ASSET_TTL_SECONDS:
                return dict(cached[1])

        headlines: List[str] = []
        target_consensus: Optional[float] = None
        target_low: Optional[float] = None
        target_high: Optional[float] = None
        insider_mspr: Optional[float] = None

        # 1. Noticias desde Yahoo Finance search (live, sin límite estricto de API key)
        try:
            yf_resp = YF_router.search(
                YF_schemas.YahooSearchParams(q=cache_key, quotes_count=1, news_count=6)
            )
            for item in yf_resp.news:
                title = (getattr(item, "title", "") or "").strip()
                if title and title not in headlines:
                    headlines.append(title)
        except Exception as e:
            logger.debug(f"[Qualitative] Yahoo search sin resultados para {cache_key}: {e}")

        is_crypto = "-USD" in cache_key
        if not is_crypto:
            # 2. Consenso de analistas FMP (live)
            try:
                consensus_items = FMP_router.price_target_consensus(
                    FMP_schemas.SymbolParam(symbol=cache_key)
                )
                if consensus_items:
                    first = consensus_items[0]
                    if first.target_consensus is not None:
                        target_consensus = float(first.target_consensus)
                    if first.target_low is not None:
                        target_low = float(first.target_low)
                    if first.target_high is not None:
                        target_high = float(first.target_high)
            except Exception as e:
                logger.debug(f"[Qualitative] Sin consenso FMP para {cache_key}: {e}")

            # 3. Noticias e insider sentiment Finnhub (opcional, tolera 401 silenciosamente)
            today = datetime.now(timezone.utc).date()
            from_day = today - timedelta(days=7)
            try:
                fh_news = FH_router.company_news(
                    FH_schemas.CompanyNewsParams(
                        symbol=cache_key,
                        from_date=from_day,
                        to_date=today,
                    )
                )
                for art in fh_news[:5]:
                    h = (getattr(art, "headline", "") or "").strip()
                    if h and h not in headlines:
                        headlines.append(h)
            except Exception as e:
                logger.debug(f"[Qualitative] Finnhub company_news omitido para {cache_key}: {e}")

            try:
                ins = FH_router.insider_sentiment(
                    FH_schemas.InsiderSentimentParams(
                        symbol=cache_key,
                        from_date=str(today - timedelta(days=90)),
                        to_date=str(today),
                    )
                )
                if ins.data:
                    latest_mspr = getattr(ins.data[-1], "mspr", None)
                    if latest_mspr is not None:
                        insider_mspr = float(latest_mspr)
            except Exception as e:
                logger.debug(f"[Qualitative] Finnhub insider_sentiment omitido para {cache_key}: {e}")

        payload = {
            "headlines": headlines,
            "target_consensus": target_consensus,
            "target_low": target_low,
            "target_high": target_high,
            "insider_mspr": insider_mspr,
        }
        with self._lock:
            self._asset_cache[cache_key] = (now, dict(payload))
        return payload

    def analyze_asset(
        self,
        ticker: str,
        current_price: float,
        macro_modifier: float = 0.0,
    ) -> Dict[str, Any]:
        """
        Genera puntaje cualitativo acotado en [-1.0, +1.0] y resumen condicional
        integrando sentimiento de titulares, consenso de analistas y contexto macro.
        """
        raw = self._fetch_raw_asset_signals(ticker)
        headlines: List[str] = raw["headlines"]
        target_consensus: Optional[float] = raw["target_consensus"]
        insider_mspr: Optional[float] = raw["insider_mspr"]

        headline_count = len(headlines)
        news_sentiment = self._score_headlines(headlines)

        analyst_upside_pct: Optional[float] = None
        analyst_score: Optional[float] = None
        if target_consensus is not None and current_price > 0:
            upside = float(np.clip((target_consensus - current_price) / current_price, -0.5, 0.5))
            analyst_upside_pct = round(upside * 100.0, 2)
            analyst_score = float(np.clip(upside / 0.25, -1.0, 1.0))

        insider_score: Optional[float] = None
        if insider_mspr is not None:
            insider_score = float(np.clip(insider_mspr / 100.0, -1.0, 1.0))

        macro_component = float(np.clip(macro_modifier / 0.25, -1.0, 1.0)) if abs(macro_modifier) > 1e-6 else None

        weighted_terms: List[Tuple[float, float]] = []
        if headline_count > 0:
            weighted_terms.append((0.45, news_sentiment))
        if analyst_score is not None:
            weighted_terms.append((0.40, analyst_score))
        if insider_score is not None:
            weighted_terms.append((0.10, insider_score))
        if macro_component is not None:
            weighted_terms.append((0.15, macro_component))

        if weighted_terms:
            total_weight = sum(w for w, _ in weighted_terms)
            qualitative_score = float(
                np.clip(sum(w * val for w, val in weighted_terms) / total_weight, -1.0, 1.0)
            )
        else:
            qualitative_score = 0.0

        summary_clauses: List[str] = []
        if headline_count > 0:
            if news_sentiment >= 0.15:
                tone = "moderadamente positivo"
            elif news_sentiment <= -0.15:
                tone = "cauteloso/negativo"
            else:
                tone = "neutral"
            summary_clauses.append(
                f"sentimiento de noticias reciente {tone} ({news_sentiment:+.2f} en {headline_count} titulares)"
            )

        if target_consensus is not None and analyst_upside_pct is not None:
            summary_clauses.append(
                f"consenso de analistas con objetivo referencial de ${target_consensus:.2f} "
                f"(diferencial implícito {analyst_upside_pct:+.1f}% frente al precio actual)"
            )

        if insider_mspr is not None:
            summary_clauses.append(f"sentimiento insider MSPR de {insider_mspr:+.1f}")

        if summary_clauses:
            summary = (
                "Contexto cualitativo: "
                + " y ".join(summary_clauses)
                + ", ponderado de forma condicional en la estimación."
            )
        else:
            summary = ""

        return {
            "qualitative_score": round(qualitative_score, 4),
            "news_sentiment": round(news_sentiment, 4),
            "headline_count": headline_count,
            "analyst_target": round(target_consensus, 2) if target_consensus is not None else None,
            "analyst_upside_pct": analyst_upside_pct,
            "summary": summary,
        }
