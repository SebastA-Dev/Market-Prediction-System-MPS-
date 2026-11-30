"""
Servicio de Catálogo Dinámico y Clasificación de Prompts por Análisis de Texto.
Construye y cachea el universo de sectores, industrias y activos directamente desde
los endpoints de proveedores reales (FMP, CoinGecko, Yahoo Finance), eliminando cualquier
diccionario estático de tickers o sectores.
"""

from datetime import datetime, timezone
from difflib import SequenceMatcher
import logging
from pathlib import Path
import re
import threading
import time
from typing import Any, Dict, List, Optional, Tuple
import unicodedata

from infrastructure.api.routers import (
    CoinGecko as CG_router,
    FMP as FMP_router,
    YahooFinance as YF_router,
)
from infrastructure.data_providers.schemas import (
    CoinGeckoSchemas as CG_schemas,
    YahooFinanceSchemas as YF_schemas,
)
from ..data_cleaning.data_acquisition import DataAcquisitionService

logger = logging.getLogger(__name__)

# Palabras funcionales puramente lingüísticas (no tickers ni sectores)
LINGUISTIC_STOPWORDS = {
    "deseo", "quiero", "quisiera", "necesito", "busco", "puedo", "debo", "me", "gustaria",
    "invertir", "inversion", "inversiones", "analizar", "analisis", "evaluar", "evaluacion",
    "revisar", "consultar", "ver", "mostrar", "dame", "generar", "plan", "comprar", "vender",
    "apostar", "poner", "meter", "colocar", "destinar", "asignar", "diversificar", "ahorrar",
    "en", "el", "la", "los", "las", "un", "una", "unos", "unas", "de", "del", "al", "a",
    "para", "por", "con", "sin", "sobre", "hacia", "entre", "como", "que", "cual", "mi",
    "mis", "tu", "su", "sus", "y", "o", "e", "u", "si", "no", "mas", "menos",
    "plazo", "corto", "mediano", "medio", "largo", "tiempo", "meses", "anos", "dias",
    "dolares", "dolar", "usd", "pesos", "euros", "eur", "dinero", "capital", "monto",
    "presupuesto", "portafolio", "cartera", "mercado", "bursatil", "bolsa", "general",
    "sector", "sectores", "sectorial", "industria", "industrias", "area", "rubro",
    "activo", "activos", "accion", "acciones", "empresa", "empresas", "compania",
    "especifico", "especifica", "concreto", "concreta", "tipo", "cosa", "algo",
    "want", "would", "like", "invest", "investing", "analyze", "buy", "sell", "into",
    "the", "for", "with", "long", "short", "term", "portfolio", "market", "stock", "stocks",
}

MACRO_HINT_TERMS = {
    "invertir", "inversion", "portafolio", "cartera", "diversificar", "capital",
    "ahorrar", "ahorro", "mercado", "general", "macro", "plazo", "presupuesto",
    "invest", "portfolio", "diversify", "market",
}

SECTOR_HINT_TERMS = {"sector", "sectores", "sectorial", "industria", "industrias", "rubro"}

QUOTE_TYPE_LABELS = {
    "EQUITY": "Acción",
    "ETF": "ETF",
    "CRYPTOCURRENCY": "Criptomoneda",
    "CRYPTO": "Criptomoneda",
    "INDEX": "Índice",
    "MUTUALFUND": "Fondo Mutuo",
    "FUTURE": "Futuro",
    "CURRENCY": "Divisa",
}

STABLECOINS = {
    "USDT", "USDC", "DAI", "FDUSD", "TUSD", "BUSD", "USDE", "PYUSD", "BSC-USD", "USDS",
}

_AMOUNT_RE = re.compile(
    r"(?i)(?:\$\s*)?(\d{1,3}(?:[,\s]\d{3})+|\d+(?:\.\d+)?)\s*(k|mil|m)?\b"
)
_WORD_RE = re.compile(r"[a-z0-9.\-]+")


def _strip_accents(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text or "")
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch))


def _normalize_text(text: str) -> str:
    cleaned = _strip_accents(text).lower()
    cleaned = re.sub(r"[^a-z0-9.\-\s$]", " ", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def _stem_token(tok: str) -> str:
    t = _strip_accents(tok).lower().strip()
    if len(t) <= 4:
        return t
    for suffix in ("ices", "es", "as", "ico", "ica", "icos", "icas", "cion", "tion", "ial", "ies", "ia", "ores", "er", "s", "y", "o", "a"):
        if t.endswith(suffix) and len(t) - len(suffix) >= 5:
            return t[: -len(suffix)]
    return t


def _token_similarity(a: str, b: str) -> float:
    a_norm = _strip_accents(a).lower().strip()
    b_norm = _strip_accents(b).lower().strip()
    if not a_norm or not b_norm:
        return 0.0
    if a_norm == b_norm:
        return 1.0
    stem_a = _stem_token(a_norm)
    stem_b = _stem_token(b_norm)
    if stem_a == stem_b and len(stem_a) >= 4:
        return 0.96
    raw_ratio = SequenceMatcher(None, a_norm, b_norm).ratio()
    stem_ratio = SequenceMatcher(None, stem_a, stem_b).ratio()
    prefix_bonus = 0.0
    min_len = min(len(a_norm), len(b_norm))
    if min_len >= 5 and (a_norm.startswith(b_norm[:5]) or b_norm.startswith(a_norm[:5])):
        prefix_bonus = 0.06
    return min(1.0, max(raw_ratio, stem_ratio) + prefix_bonus)


class IntentCatalogService:
    """
    Construye un catálogo vivo desde FMP, CoinGecko y Yahoo Finance y ejecuta
    clasificación por análisis de texto sobre el catálogo y búsqueda en vivo.
    """

    CATALOG_TTL_SECONDS = 1800.0

    def __init__(self, checkpoints_dir: Path) -> None:
        self.checkpoints_dir = Path(checkpoints_dir)
        self._lock = threading.Lock()
        self._catalog: Optional[Dict[str, Any]] = None
        self._catalog_ts: float = 0.0
        self._warming: bool = False

    def warm_cache_async(self) -> None:
        """Pre-calienta el catálogo en segundo plano para acelerar las cargas del frontend."""
        with self._lock:
            if self._warming or self._catalog is not None:
                return
            self._warming = True

        def _worker() -> None:
            try:
                self.get_catalog(force_refresh=True)
            except Exception as exc:
                logger.warning(f"[IntentCatalog] Error pre-calentando catálogo: {exc}")
            finally:
                with self._lock:
                    self._warming = False

        threading.Thread(target=_worker, name="intent-catalog-warmup", daemon=True).start()

    def _discover_equity_seeds(self) -> List[str]:
        seeds: List[str] = []
        if self.checkpoints_dir.is_dir():
            for ckpt in sorted(self.checkpoints_dir.glob("galformer_*.pt")):
                if ckpt.name == "galformer_global.pt":
                    continue
                sym = ckpt.stem.removeprefix("galformer_").upper()
                if sym and "-USD" not in sym:
                    seeds.append(sym)
        if not seeds:
            discovered = DataAcquisitionService.discover_universe(max_stocks=12, max_crypto=0)
            seeds = [s for s in discovered if "-USD" not in s]
        return seeds[:15]

    @staticmethod
    def _enrich_symbol_via_yahoo(symbol: str) -> Optional[Dict[str, Any]]:
        try:
            resp = YF_router.search(
                YF_schemas.YahooSearchParams(q=symbol, quotes_count=3, news_count=0)
            )
            if not resp.quotes:
                return None
            match = None
            upper_sym = symbol.upper()
            for q in resp.quotes:
                if (q.symbol or "").upper() == upper_sym:
                    match = q
                    break
            if match is None:
                match = resp.quotes[0]
            qtype = (match.quote_type or "EQUITY").upper()
            name = (match.shortname or match.longname or match.symbol or upper_sym).strip()
            return {
                "symbol": (match.symbol or upper_sym).upper(),
                "short_symbol": (match.symbol or upper_sym).upper().split("-")[0],
                "name": name,
                "asset_type": qtype,
                "asset_type_label": QUOTE_TYPE_LABELS.get(qtype, qtype.title()),
                "sector": (match.sector or "").strip(),
                "industry": (match.industry or "").strip(),
                "exchange": (match.exchange or "").strip(),
                "source": "yahoo_finance",
            }
        except Exception as exc:
            logger.debug(f"[IntentCatalog] Sin metadatos Yahoo para {symbol}: {exc}")
            return None

    def _build_live_catalog(self) -> Dict[str, Any]:
        sectors_map: Dict[str, Dict[str, Any]] = {}
        assets: List[Dict[str, Any]] = []
        seen_symbols = set()

        # 1. Sectores reales desde FMP sector_performance
        try:
            fmp_sectors = DataAcquisitionService.fetch_sector_performance() or []
            for item in fmp_sectors:
                sec_name = str(item.get("sector") or "").strip()
                if not sec_name:
                    continue
                chg = item.get("average_change")
                if chg is None:
                    chg = item.get("averageChange")
                key = sec_name.lower()
                sectors_map[key] = {
                    "name": sec_name,
                    "average_change": round(float(chg), 4) if chg is not None else None,
                    "tickers": [],
                    "source": "fmp_sector_performance",
                }
        except Exception as exc:
            logger.warning(f"[IntentCatalog] Error consultando sectores FMP: {exc}")

        # 2. Criptoactivos reales desde CoinGecko coins_markets
        try:
            coins = CG_router.coins_markets(
                CG_schemas.CoinMarketsParams(vs_currency="usd", per_page=20, page=1)
            )
            for coin in coins:
                sym = (getattr(coin, "symbol", "") or "").strip().upper()
                if not sym or not sym.isalnum() or sym in STABLECOINS:
                    continue
                pair = f"{sym}-USD"
                if pair in seen_symbols:
                    continue
                seen_symbols.add(pair)
                assets.append(
                    {
                        "symbol": pair,
                        "short_symbol": sym,
                        "name": (getattr(coin, "name", "") or sym).strip(),
                        "asset_type": "CRYPTOCURRENCY",
                        "asset_type_label": "Criptomoneda",
                        "sector": "Cryptocurrency",
                        "industry": "Digital Assets",
                        "exchange": "CRYPTO",
                        "source": "coingecko",
                    }
                )
        except Exception as exc:
            logger.warning(f"[IntentCatalog] Error consultando CoinGecko coins_markets: {exc}")

        # 3. Acciones/ETFs desde universo entrenado o descubierto + enriquecimiento Yahoo Finance
        for seed in self._discover_equity_seeds():
            meta = self._enrich_symbol_via_yahoo(seed)
            if meta is None:
                meta = {
                    "symbol": seed.upper(),
                    "short_symbol": seed.upper(),
                    "name": seed.upper(),
                    "asset_type": "EQUITY",
                    "asset_type_label": "Acción",
                    "sector": "",
                    "industry": "",
                    "exchange": "",
                    "source": "checkpoints",
                }
            sym = meta["symbol"]
            if sym in seen_symbols:
                continue
            seen_symbols.add(sym)
            assets.append(meta)

            sec_name = meta.get("sector") or ""
            if sec_name:
                sec_key = sec_name.lower()
                if sec_key not in sectors_map:
                    sectors_map[sec_key] = {
                        "name": sec_name,
                        "average_change": None,
                        "tickers": [],
                        "source": "yahoo_finance",
                    }
                if sym not in sectors_map[sec_key]["tickers"]:
                    sectors_map[sec_key]["tickers"].append(sym)

        # Asociar activos ya cargados con sectores existentes cuando aplique coincidencia parcial
        for asset in assets:
            asset_sec = (asset.get("sector") or "").lower()
            if not asset_sec:
                continue
            for sec_key, sec_entry in sectors_map.items():
                if asset_sec == sec_key or asset_sec in sec_key or sec_key in asset_sec:
                    if asset["symbol"] not in sec_entry["tickers"]:
                        sec_entry["tickers"].append(asset["symbol"])

        # Construir índice de industrias observadas
        industries_map: Dict[str, List[str]] = {}
        for asset in assets:
            ind = (asset.get("industry") or "").strip()
            if ind:
                industries_map.setdefault(ind, [])
                if asset["symbol"] not in industries_map[ind]:
                    industries_map[ind].append(asset["symbol"])

        industries = [
            {"name": ind_name, "tickers": tickers}
            for ind_name, tickers in sorted(industries_map.items())
        ]

        return {
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "ttl_seconds": int(self.CATALOG_TTL_SECONDS),
            "sectors": list(sectors_map.values()),
            "industries": industries,
            "assets": assets,
        }

    def get_catalog(self, force_refresh: bool = False) -> Dict[str, Any]:
        """Retorna el catálogo cacheado desde memoria o lo reconstruye desde los endpoints."""
        now = time.monotonic()
        with self._lock:
            if (
                not force_refresh
                and self._catalog is not None
                and (now - self._catalog_ts) < self.CATALOG_TTL_SECONDS
            ):
                return self._copy_catalog(self._catalog)

        built = self._build_live_catalog()
        with self._lock:
            self._catalog = built
            self._catalog_ts = time.monotonic()
            return self._copy_catalog(self._catalog)

    @staticmethod
    def _copy_catalog(catalog: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "generated_at": catalog["generated_at"],
            "ttl_seconds": catalog["ttl_seconds"],
            "sectors": [dict(s, tickers=list(s["tickers"])) for s in catalog["sectors"]],
            "industries": [dict(i, tickers=list(i["tickers"])) for i in catalog["industries"]],
            "assets": [dict(a) for a in catalog["assets"]],
        }

    def _upsert_asset(self, asset: Dict[str, Any]) -> None:
        with self._lock:
            if self._catalog is None:
                return
            sym = asset["symbol"].upper()
            existing = next((a for a in self._catalog["assets"] if a["symbol"] == sym), None)
            if existing is None:
                self._catalog["assets"].append(dict(asset))
            sec_name = (asset.get("sector") or "").strip()
            if sec_name:
                sec_key = sec_name.lower()
                for s in self._catalog["sectors"]:
                    if s["name"].lower() == sec_key and sym not in s["tickers"]:
                        s["tickers"].append(sym)

    @staticmethod
    def _extract_amount(prompt: str) -> Optional[float]:
        for match in _AMOUNT_RE.finditer(prompt or ""):
            raw_num = match.group(1).replace(",", "").replace(" ", "")
            suffix = (match.group(2) or "").lower()
            try:
                val = float(raw_num)
            except ValueError:
                continue
            if suffix in ("k", "mil"):
                val *= 1000.0
            elif suffix == "m":
                val *= 1_000_000.0
            if val > 0:
                return round(val, 2)
        return None

    @staticmethod
    def _extract_candidates(norm_prompt: str) -> Tuple[List[str], List[str]]:
        raw_tokens = [
            tok for tok in _WORD_RE.findall(norm_prompt)
            if not re.fullmatch(r"\d+(?:\.\d+)?[km]?", tok)
        ]
        keywords = [
            tok for tok in raw_tokens
            if tok not in LINGUISTIC_STOPWORDS and len(tok) >= 2
        ]
        phrases: List[str] = []
        for i in range(len(keywords)):
            if i + 1 < len(keywords):
                phrases.append(f"{keywords[i]} {keywords[i + 1]}")
            phrases.append(keywords[i])
        return raw_tokens, phrases

    def _resolve_sector_tickers_live(self, sector_name: str, catalog: Dict[str, Any]) -> List[str]:
        tickers: List[str] = []
        target_low = sector_name.lower()
        for sec in catalog["sectors"]:
            if sec["name"].lower() == target_low:
                tickers.extend(sec.get("tickers") or [])
        for asset in catalog["assets"]:
            ind_low = (asset.get("industry") or "").lower()
            sec_low = (asset.get("sector") or "").lower()
            if (target_low in sec_low or target_low in ind_low) and asset["symbol"] not in tickers:
                tickers.append(asset["symbol"])

        if len(tickers) >= 2:
            return tickers[:4]

        # Consultar Yahoo Finance dinámicamente para poblar el sector si faltan tickers
        for query in (f"{sector_name} ETF", sector_name):
            try:
                resp = YF_router.search(
                    YF_schemas.YahooSearchParams(q=query, quotes_count=5, news_count=0)
                )
                for q in resp.quotes:
                    qtype = (q.quote_type or "").upper()
                    if qtype not in ("ETF", "EQUITY"):
                        continue
                    sym = (q.symbol or "").upper()
                    if sym and sym not in tickers:
                        tickers.append(sym)
                        self._upsert_asset(
                            {
                                "symbol": sym,
                                "short_symbol": sym.split("-")[0],
                                "name": (q.shortname or q.longname or sym).strip(),
                                "asset_type": qtype,
                                "asset_type_label": QUOTE_TYPE_LABELS.get(qtype, qtype),
                                "sector": q.sector or sector_name,
                                "industry": q.industry or "",
                                "exchange": q.exchange or "",
                                "source": "yahoo_live_sector",
                            }
                        )
                    if len(tickers) >= 3:
                        return tickers[:3]
            except Exception as exc:
                logger.debug(f"[IntentCatalog] Error resolviendo sector '{sector_name}': {exc}")

        return tickers[:4]

    def _match_sector_or_industry(
        self, candidates: List[str], catalog: Dict[str, Any]
    ) -> Optional[Tuple[str, float, Optional[float]]]:
        best: Optional[Tuple[str, float, Optional[float]]] = None

        targets: List[Tuple[str, Optional[float]]] = [
            (sec["name"], sec.get("average_change")) for sec in catalog["sectors"]
        ] + [(ind["name"], None) for ind in catalog["industries"]]

        for cand in candidates:
            if len(cand) < 4:
                continue
            cand_tokens = cand.split()
            for target_name, avg_change in targets:
                norm_target = _normalize_text(target_name)
                target_words = norm_target.split()
                score = _token_similarity(cand, norm_target)
                for cw in cand_tokens:
                    if len(cw) < 4:
                        continue
                    for tw in target_words:
                        if len(tw) < 4:
                            continue
                        score = max(score, _token_similarity(cw, tw))
                if score >= 0.78 and (best is None or score > best[1]):
                    best = (target_name, score, avg_change)

        return best

    @staticmethod
    def _score_catalog_asset(candidates: List[str], raw_tokens: List[str], asset: Dict[str, Any]) -> float:
        sym = (asset.get("symbol") or "").lower()
        short_sym = (asset.get("short_symbol") or "").lower()
        norm_name = _normalize_text(asset.get("name") or "")
        name_words = [w for w in norm_name.split() if len(w) >= 3]

        best = 0.0
        for tok in raw_tokens:
            if tok == sym or tok == short_sym:
                return 1.0
        for cand in candidates:
            if cand == norm_name and len(cand) >= 3:
                return 0.98
            if cand in name_words and len(cand) >= 4:
                best = max(best, 0.92)
            for nw in name_words:
                if len(cand) >= 4 and len(nw) >= 4:
                    sim = _token_similarity(cand, nw)
                    if sim >= 0.84:
                        best = max(best, sim * 0.92)
        return best

    def _search_live_asset(self, candidates: List[str]) -> Optional[Tuple[Dict[str, Any], float]]:
        for query in candidates[:3]:
            if len(query) < 2:
                continue
            try:
                resp = YF_router.search(
                    YF_schemas.YahooSearchParams(q=query, quotes_count=4, news_count=0)
                )
                for idx, q in enumerate(resp.quotes):
                    qtype = (q.quote_type or "").upper()
                    if qtype not in QUOTE_TYPE_LABELS:
                        continue
                    sym = (q.symbol or "").upper()
                    name = (q.shortname or q.longname or sym).strip()
                    norm_q = _normalize_text(query)
                    norm_name = _normalize_text(name)
                    sym_sim = _token_similarity(norm_q, sym.split("-")[0])
                    name_sim = max(
                        [_token_similarity(norm_q, w) for w in norm_name.split()] + [0.0]
                    )
                    exact_sym = norm_q.upper() == sym or norm_q.upper() == sym.split("-")[0]
                    # Yahoo Search ya rankea por relevancia textual (idx==0)
                    relevance = 1.0 if exact_sym else max(sym_sim, name_sim, 0.75 if idx == 0 else 0.0)
                    if relevance < 0.65:
                        continue
                    asset = {
                        "symbol": sym,
                        "short_symbol": sym.split("-")[0],
                        "name": name,
                        "asset_type": qtype,
                        "asset_type_label": QUOTE_TYPE_LABELS.get(qtype, qtype),
                        "sector": (q.sector or "").strip(),
                        "industry": (q.industry or "").strip(),
                        "exchange": (q.exchange or "").strip(),
                        "source": "yahoo_live_search",
                    }
                    self._upsert_asset(asset)
                    return asset, relevance
            except Exception as exc:
                logger.debug(f"[IntentCatalog] Búsqueda viva Yahoo falló para '{query}': {exc}")
        return None

    def analyze_prompt(self, prompt: str, allow_live_search: bool = True) -> Dict[str, Any]:
        """
        Analiza y cataloga un prompt en español o inglés en:
        - INTENT_MACRO (General)
        - INTENT_SECTORIAL (Sector / Industria)
        - INTENT_ACTIVO (Activo específico y su tipo)
        """
        raw_prompt = (prompt or "").strip()
        if not raw_prompt:
            return {
                "valid": False,
                "classified_intent": None,
                "category_label": "Sin clasificar",
                "parsed_amount": None,
                "parsed_sector": None,
                "parsed_ticker": None,
                "asset_name": None,
                "asset_type": None,
                "asset_type_label": None,
                "target_tickers": [],
                "match_source": "none",
                "confidence": 0.0,
                "summary": "Ingresa una consulta indicando un monto, un sector o un activo.",
            }

        catalog = self.get_catalog()
        norm_prompt = _normalize_text(raw_prompt)
        parsed_amount = self._extract_amount(raw_prompt)
        raw_tokens, candidates = self._extract_candidates(norm_prompt)
        has_sector_cue = any(t in SECTOR_HINT_TERMS for t in raw_tokens)
        has_macro_cue = parsed_amount is not None or any(t in MACRO_HINT_TERMS for t in raw_tokens)

        # 1. Evaluar coincidencia con activo del catálogo cacheado
        best_asset: Optional[Dict[str, Any]] = None
        best_asset_score = 0.0
        for asset in catalog["assets"]:
            score = self._score_catalog_asset(candidates, raw_tokens, asset)
            if score > best_asset_score:
                best_asset_score = score
                best_asset = asset

        # 2. Evaluar coincidencia con sector/industria del catálogo
        sector_match = self._match_sector_or_industry(candidates, catalog)

        # Priorizar activo si hay coincidencia exacta (>= 0.95) y no hay cue explícito de sector mayor
        if best_asset is not None and best_asset_score >= 0.95 and not (
            has_sector_cue and sector_match and sector_match[1] >= 0.9
        ):
            return {
                "valid": True,
                "classified_intent": "INTENT_ACTIVO",
                "category_label": f"Específico ({best_asset['asset_type_label']})",
                "parsed_amount": parsed_amount,
                "parsed_sector": best_asset.get("sector") or None,
                "parsed_ticker": best_asset["symbol"],
                "asset_name": best_asset["name"],
                "asset_type": best_asset["asset_type"],
                "asset_type_label": best_asset["asset_type_label"],
                "target_tickers": [best_asset["symbol"]],
                "match_source": "catalog_cache",
                "confidence": round(best_asset_score, 2),
                "summary": f"Activo específico detectado: {best_asset['name']} ({best_asset['symbol']}) · {best_asset['asset_type_label']}.",
            }

        # Priorizar sector si el score sectorial supera al de activo o hay indicio explícito de sector
        if sector_match is not None and (
            has_sector_cue or sector_match[1] >= max(0.80, best_asset_score)
        ):
            sec_name, sec_score, sec_change = sector_match
            sec_tickers = (
                self._resolve_sector_tickers_live(sec_name, catalog)
                if allow_live_search
                else next(
                    (s["tickers"] for s in catalog["sectors"] if s["name"] == sec_name), []
                )
            )
            if not sec_tickers:
                sec_tickers = [a["symbol"] for a in catalog["assets"][:3]]
            change_str = f" ({sec_change:+.2f}% hoy)" if sec_change is not None else ""
            return {
                "valid": True,
                "classified_intent": "INTENT_SECTORIAL",
                "category_label": f"Sectorial ({sec_name})",
                "parsed_amount": parsed_amount,
                "parsed_sector": sec_name,
                "parsed_ticker": None,
                "asset_name": None,
                "asset_type": "SECTOR",
                "asset_type_label": "Sector",
                "sector_change": sec_change,
                "target_tickers": sec_tickers,
                "match_source": "fmp_sector_catalog",
                "confidence": round(sec_score, 2),
                "summary": f"Consulta sectorial identificada: {sec_name}{change_str} · {len(sec_tickers)} activos representativos.",
            }

        # Activo del catálogo con coincidencia difusa fuerte
        if best_asset is not None and best_asset_score >= 0.84:
            return {
                "valid": True,
                "classified_intent": "INTENT_ACTIVO",
                "category_label": f"Específico ({best_asset['asset_type_label']})",
                "parsed_amount": parsed_amount,
                "parsed_sector": best_asset.get("sector") or None,
                "parsed_ticker": best_asset["symbol"],
                "asset_name": best_asset["name"],
                "asset_type": best_asset["asset_type"],
                "asset_type_label": best_asset["asset_type_label"],
                "target_tickers": [best_asset["symbol"]],
                "match_source": "catalog_cache",
                "confidence": round(best_asset_score, 2),
                "summary": f"Activo específico detectado: {best_asset['name']} ({best_asset['symbol']}) · {best_asset['asset_type_label']}.",
            }

        # 3. Si hay términos candidatos no resueltos en caché, consultar endpoint vivo
        if allow_live_search and candidates:
            if has_sector_cue:
                sec_query = candidates[0]
                live_tickers = self._resolve_sector_tickers_live(sec_query, catalog)
                if live_tickers:
                    label_sec = sec_query.title()
                    return {
                        "valid": True,
                        "classified_intent": "INTENT_SECTORIAL",
                        "category_label": f"Sectorial ({label_sec})",
                        "parsed_amount": parsed_amount,
                        "parsed_sector": label_sec,
                        "parsed_ticker": None,
                        "asset_name": None,
                        "asset_type": "SECTOR",
                        "asset_type_label": "Sector",
                        "target_tickers": live_tickers,
                        "match_source": "yahoo_live_sector",
                        "confidence": 0.78,
                        "summary": f"Sector/temática detectada en vivo: {label_sec} ({', '.join(live_tickers)}).",
                    }

            live_match = self._search_live_asset(candidates)
            if live_match is not None:
                live_asset, live_score = live_match
                return {
                    "valid": True,
                    "classified_intent": "INTENT_ACTIVO",
                    "category_label": f"Específico ({live_asset['asset_type_label']})",
                    "parsed_amount": parsed_amount,
                    "parsed_sector": live_asset.get("sector") or None,
                    "parsed_ticker": live_asset["symbol"],
                    "asset_name": live_asset["name"],
                    "asset_type": live_asset["asset_type"],
                    "asset_type_label": live_asset["asset_type_label"],
                    "target_tickers": [live_asset["symbol"]],
                    "match_source": "yahoo_live_search",
                    "confidence": round(live_score, 2),
                    "summary": f"Activo específico resuelto en vivo: {live_asset['name']} ({live_asset['symbol']}) · {live_asset['asset_type_label']}.",
                }

        # 4. Consulta General / Macro (dinámica con top activos del catálogo)
        if has_macro_cue and not candidates:
            equities = [
                a["symbol"] for a in catalog["assets"] if a.get("asset_type") in ("EQUITY", "ETF")
            ][:3]
            cryptos = [
                a["symbol"] for a in catalog["assets"] if a.get("asset_type") == "CRYPTOCURRENCY"
            ][:1]
            macro_tickers = equities + cryptos
            if not macro_tickers:
                macro_tickers = [a["symbol"] for a in catalog["assets"][:4]]
            amt_str = f" (${parsed_amount:,.0f})" if parsed_amount else ""
            return {
                "valid": True,
                "classified_intent": "INTENT_MACRO",
                "category_label": "General (Portafolio Macro)",
                "parsed_amount": parsed_amount,
                "parsed_sector": None,
                "parsed_ticker": None,
                "asset_name": None,
                "asset_type": "MACRO",
                "asset_type_label": "Portafolio Diversificado",
                "target_tickers": macro_tickers,
                "match_source": "macro_dynamic_universe",
                "confidence": 0.90,
                "summary": f"Estrategia general diversificada{amt_str} evaluando {len(macro_tickers)} activos representativos del mercado.",
            }

        # Si tuvo monto o palabra macro pero algún adjetivo extra no reconocido, aún puede ser macro
        if parsed_amount is not None and not has_sector_cue:
            equities = [
                a["symbol"] for a in catalog["assets"] if a.get("asset_type") in ("EQUITY", "ETF")
            ][:3]
            cryptos = [
                a["symbol"] for a in catalog["assets"] if a.get("asset_type") == "CRYPTOCURRENCY"
            ][:1]
            macro_tickers = equities + cryptos
            return {
                "valid": True,
                "classified_intent": "INTENT_MACRO",
                "category_label": "General (Portafolio Macro)",
                "parsed_amount": parsed_amount,
                "parsed_sector": None,
                "parsed_ticker": None,
                "asset_name": None,
                "asset_type": "MACRO",
                "asset_type_label": "Portafolio Diversificado",
                "target_tickers": macro_tickers,
                "match_source": "macro_dynamic_universe",
                "confidence": 0.75,
                "summary": f"Estrategia general diversificada (${parsed_amount:,.0f}) sobre activos líderes del catálogo.",
            }

        return {
            "valid": False,
            "classified_intent": None,
            "category_label": "Necesita más detalle",
            "parsed_amount": parsed_amount,
            "parsed_sector": None,
            "parsed_ticker": None,
            "asset_name": None,
            "asset_type": None,
            "asset_type_label": None,
            "target_tickers": [],
            "match_source": "none",
            "confidence": 0.0,
            "summary": "Especifica un monto para estrategia general, un sector (ej. Tecnología) o un activo concreto (ej. Apple, Spotify, Bitcoin).",
        }
