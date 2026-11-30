"""
Servicio Principal del Dominio Analítico y Cuantitativo (MPS).
Orquesta:
1. Adquisición de datos desde APIs de infraestructura (Yahoo, Polygon, FMP, FRED, Finnhub, CoinGecko).
2. Limpieza y validación (RF-06: min 30 observaciones, RF-12: detección std=0).
3. Volcado binario (Qlib .bin nativo y serialización de tensores).
4. Inferencia con modelos de Machine Learning (MASTER + Galformer + Qlib Alphas).
5. Validación estadística de hipótesis Z-test (RF-09, RF-10, RF-11, RF-12).
6. Persistencia append-only en MongoDB 'market_ticks_and_features' y 'INTENT_PREDICTION_LOG' (RF-15, RF-16).
7. Publicación reactiva de señales en Redis 'market_signals' (RF-13, RF-14).
8. Endpoint conversacional /api/v1/predict/intent (RF-17 a RF-20, UC-01, UC-02).
"""

from contextlib import asynccontextmanager
from datetime import datetime, timezone
import os
from pathlib import Path
import re
import time
from typing import Any, Dict, List, Optional

import logging
from dotenv import load_dotenv

load_dotenv()

from fastapi import BackgroundTasks, FastAPI, HTTPException, Query, Response, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator
import numpy as np
import uvicorn

logger = logging.getLogger(__name__)
logging.getLogger("httpx").setLevel(logging.WARNING)

# Modelos y servicios del dominio
from domain.models.market import (
    IntentPredictionLog,
    IntentType,
    SignalType,
)
from domain.services.data_binarization.qlib_bin_dump import (
    QlibBinaryDumpService,
)
from domain.services.data_cleaning.clean_market_data import (
    DataCleaningService,
)
from domain.services.data_cleaning.data_acquisition import (
    DataAcquisitionService,
)
from domain.services.inference.intent_catalog_service import (
    IntentCatalogService,
)
from domain.services.inference.qualitative_analyzer import (
    QualitativeSentimentService,
)
from domain.services.inference.risk_management import (
    RiskManagementService,
)
from domain.services.inference.signal_generator import (
    SignalGenerationEngine,
)
from domain.services.inference.statistical_validator import (
    StatisticalValidator,
)
from domain.services.models_training.train_galformer import (
    GalformerTrainer,
)
from domain.services.models_training.train_master import MASTERTrainer
from domain.services.models_training.train_qlib_alpha import (
    QlibAlphaTrainer,
)
from domain.services.storage.mongo_repository import (
    MongoMarketRepository,
)
from domain.services.storage.redis_publisher import RedisSignalPublisher
from infrastructure.api.errors import UPSTREAM_ERROR_RESPONSES
from infrastructure.api.routers import (
    FMP as f,
)
from infrastructure.api.routers import (
    FRED as fr,
)
from infrastructure.api.routers import (
    CoinGecko as cg,
)
from infrastructure.api.routers import (
    Finnhub as fn,
)
from infrastructure.api.routers import (
    Polygon as p,
)
from infrastructure.api.routers import (
    YahooFinance as yf,
)

# Configuración de rutas
BASE_DIR = Path(__file__).resolve().parent
CHECKPOINTS_DIR = BASE_DIR / "models_training" / "checkpoints"
QLIB_DATA_DIR = BASE_DIR / "Qlib" / "qlib_data"

# Instanciación de componentes
mongo_repo = MongoMarketRepository()
redis_pub = RedisSignalPublisher()
signal_engine = SignalGenerationEngine(checkpoints_dir=CHECKPOINTS_DIR)
qualitative_service = QualitativeSentimentService()
intent_catalog_service = IntentCatalogService(checkpoints_dir=CHECKPOINTS_DIR)
qlib_dump_service = QlibBinaryDumpService(qlib_dir=QLIB_DATA_DIR)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Ciclo de vida de la aplicación: inicialización de persistencia y brokers."""
    logger.info("[MPS Domain Service] Iniciando servicio analítico cuantitativo...")
    mongo_repo.connect()
    redis_pub.connect()
    CHECKPOINTS_DIR.mkdir(parents=True, exist_ok=True)
    QLIB_DATA_DIR.mkdir(parents=True, exist_ok=True)
    intent_catalog_service.warm_cache_async()
    yield
    logger.info(
        "[MPS Domain Service] Apagando servicio de forma ordenada (Graceful Shutdown)."
    )
    mongo_repo.close()


app = FastAPI(
    title="MPS Quantitative Analytical Service",
    description="Servicio de IA cuantitativa, inferencia de modelos (MASTER & Galformer), ingesta y validación estadística",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


app.include_router(cg.router)
app.include_router(fn.router)
app.include_router(f.router)
app.include_router(fr.router)
app.include_router(p.router)
app.include_router(yf.router)

# ==============================================================================
# Modelos de Entrada / Salida para la API Conversacional y Pipeline
# ==============================================================================


class IntentRequest(BaseModel):
    prompt: str = Field(..., example="Invertir 20000 en el sector de tecnología")
    user_id: Optional[str] = Field(None, example="3fa85f64-5717-4562-b3fc-2c963f66afa6")


class AssetRecommendation(BaseModel):
    ticker: str
    price: float
    signal: SignalType
    z_score: float
    p_value: float
    weight_pct: float
    stop_loss: float
    take_profit: float
    explanation: str


class IntentResponse(BaseModel):
    classified_intent: IntentType
    confidence_statement: str
    macro_context: Optional[str] = None
    allocation_chart: Dict[str, float]
    recommendations: List[AssetRecommendation]
    execution_time_ms: int


class PipelineRunRequest(BaseModel):
    tickers: Optional[List[str]] = Field(
        default=None,
        max_length=100,
    )
    max_stocks: int = Field(default=12, ge=1, le=50)
    max_crypto: int = Field(default=5, ge=0, le=30)
    range_str: str = Field(default="6mo")
    epochs: int = Field(default=4, ge=1, le=100)

    @field_validator("tickers")
    @classmethod
    def normalize_tickers(cls, tickers: Optional[List[str]]) -> Optional[List[str]]:
        if tickers is None:
            return None
        normalized = [ticker.strip().upper() for ticker in tickers if ticker and ticker.strip()]
        if not normalized:
            return None
        if any(
            not re.fullmatch(r"[A-Z0-9.^=_-]{1,20}", ticker) for ticker in normalized
        ):
            raise ValueError(
                "Cada ticker debe contener solo letras, números, punto, ^, =, _ o -."
            )
        return list(dict.fromkeys(normalized))


class PipelineRunResponse(BaseModel):
    status: str
    processed_count: int
    trained_model_count: int
    results: Dict[str, Dict[str, Any]]
    model_training: Dict[str, Any]


# ==============================================================================
# Catálogo Dinámico y Clasificación de Lenguaje Natural (RF-17 a RF-20)
# ==============================================================================


@app.get("/api/v1/predict/catalog", tags=["Predict"])
def get_intent_catalog(force_refresh: bool = Query(False)):
    """
    Retorna el catálogo dinámico de sectores, industrias y activos desde endpoints reales
    (FMP, CoinGecko, Yahoo Finance) para caché local del usuario y análisis de texto rápido.
    """
    return intent_catalog_service.get_catalog(force_refresh=force_refresh)


@app.post("/api/v1/predict/classify", tags=["Predict"])
def classify_intent_prompt(req: IntentRequest):
    """
    Analiza y cataloga un prompt en tiempo real (General / Sectorial / Específico)
    sin ejecutar todavía el pipeline cuantitativo pesado.
    """
    return intent_catalog_service.analyze_prompt(req.prompt, allow_live_search=True)


# ==============================================================================
# Endpoints de la API
# ==============================================================================


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "service": "mps-analytical-domain",
        "timestamp": datetime.now(timezone.utc),
    }


@app.get("/api/v1/models/status", tags=["Models"])
def get_models_status():
    """Informa qué checkpoints entrenados existen para inferencia real de MASTER y Galformer."""
    CHECKPOINTS_DIR.mkdir(parents=True, exist_ok=True)
    master_trained = (CHECKPOINTS_DIR / "master_global.pt").is_file()
    galformer_global_trained = (CHECKPOINTS_DIR / "galformer_global.pt").is_file()
    galformer_tickers = sorted(
        p.stem.removeprefix("galformer_").upper()
        for p in CHECKPOINTS_DIR.glob("galformer_*.pt")
        if p.is_file() and p.name != "galformer_global.pt"
    )
    total_checkpoints = (
        (1 if master_trained else 0)
        + (1 if galformer_global_trained else 0)
        + len(galformer_tickers)
    )
    return {
        "checkpoints_dir": str(CHECKPOINTS_DIR),
        "master_trained": master_trained,
        "galformer_global_trained": galformer_global_trained,
        "galformer_tickers": galformer_tickers,
        "total_checkpoints": total_checkpoints,
        "ready_for_trained_inference": master_trained
        and (galformer_global_trained or len(galformer_tickers) > 0),
    }


@app.post("/api/v1/predict/intent", response_model=IntentResponse)
def predict_intent(req: IntentRequest):
    """
    RF-17 a RF-20 & UC-01/UC-02:
    Clasifica un prompt en lenguaje natural, ejecuta el pipeline predictivo real
    y retorna la estructura de recomendación con descargo estadístico legal.
    """
    start_time = time.time()
    analysis = intent_catalog_service.analyze_prompt(req.prompt, allow_live_search=True)
    if not analysis.get("valid") or not analysis.get("classified_intent"):
        # RF-20: Solicitar aclaración sin generar error 500
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=analysis.get("summary")
            or "No pudimos interpretar su intención de inversión. Por favor especifique un monto (ej: 10000), un sector (ej: Tecnología) o un activo concreto (ej: Apple).",
        )

    intent_type = IntentType(analysis["classified_intent"])
    parsed_amount = analysis.get("parsed_amount")
    parsed_sector = analysis.get("parsed_sector")
    parsed_ticker = analysis.get("parsed_ticker")
    target_tickers = analysis.get("target_tickers") or []

    if not target_tickers and parsed_ticker:
        target_tickers = [parsed_ticker]
    if not target_tickers:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No se encontraron activos representativos para la consulta ingresada.",
        )

    macro_info = qualitative_service.get_macro_context(
        intent_type_str=intent_type.value,
        parsed_sector=parsed_sector,
    )
    recommendations: List[AssetRecommendation] = []
    conviction_scores: List[float] = []
    allocation_chart: Dict[str, float] = {}

    for sym in target_tickers:
        # 1. Adquisición desde infraestructura con fallback seguro
        df_raw = None
        try:
            df_raw = DataAcquisitionService.fetch_yahoo_ohlcv(
                sym, range_str="6mo", interval="1d"
            )
        except HTTPException as exc:
            logger.warning(f"[PredictIntent] Fallo Yahoo Finance para {sym}: {exc.detail}")

        if df_raw is None or df_raw.empty:
            try:
                df_raw = DataAcquisitionService.fetch_polygon_ohlcv(sym)
            except HTTPException as exc:
                logger.warning(f"[PredictIntent] Fallo Polygon para {sym}: {exc.detail}")

        if df_raw is None or df_raw.empty:
            continue

        is_valid, df_clean, msg = DataCleaningService.clean_ohlcv_dataframe(
            df_raw, ticker=sym  # ty: ignore[invalid-argument-type]
        )  # ty: ignore[invalid-argument-type]
        if not is_valid:
            logger.info(f"[PredictIntent] Ticker {sym} omitido tras limpieza: {msg}")
            continue

        # 2. Enriquecimiento cualitativo y de sentimiento en vivo
        current_price = float(df_clean.iloc[-1]["Close"])
        qual_info = qualitative_service.analyze_asset(
            ticker=sym,
            current_price=current_price,
            macro_modifier=macro_info["macro_modifier"],
        )

        # 3. Inferencia de modelos cuantitativos modulada por señal cualitativa
        doc, signal_payload = signal_engine.process_tick(
            ticker=sym,
            df_clean=df_clean,
            sector=parsed_sector,
            qualitative_score=qual_info["qualitative_score"],
        )

        # 4. Persistencia append-only en MongoDB (RF-15, RF-16)
        mongo_repo.insert_tick_document(doc)

        # 5. Publicar en Redis si la señal es significativa y Redis está habilitado (RF-13)
        if signal_payload:
            redis_pub.publish_signal(signal_payload)

        # Stop-loss y take-profit
        stop_l, take_p, explanation = RiskManagementService.calculate_risk_levels(
            current_price=doc.raw_data.price,
            df_clean=df_clean,
            signal=doc.statistical_validation.final_signal,
        )
        full_explanation = (
            f"{explanation} {qual_info['summary']}"
            if qual_info.get("summary")
            else explanation
        )

        sig_val = doc.statistical_validation.final_signal
        z_abs = min(abs(float(doc.statistical_validation.z_score)), 3.0)
        if sig_val == SignalType.BUY:
            base_conv = 1.6
            z_adj = 0.25 * z_abs
        elif sig_val == SignalType.SELL:
            base_conv = 0.5
            z_adj = -0.125 * z_abs
        else:
            base_conv = 1.0
            z_adj = 0.15 * z_abs
        conv_score = max(0.25, base_conv + z_adj + 0.35 * qual_info["qualitative_score"])
        conviction_scores.append(conv_score)

        recommendations.append(
            AssetRecommendation(
                ticker=sym,
                price=doc.raw_data.price,
                signal=sig_val,
                z_score=doc.statistical_validation.z_score,
                p_value=doc.statistical_validation.p_value,
                weight_pct=0.0,
                stop_loss=stop_l,
                take_profit=take_p,
                explanation=full_explanation,
            )
        )

    if not recommendations:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="No se pudieron obtener datos de mercado suficientes para generar la recomendación en este momento. Intenta nuevamente.",
        )

    # Distribuir pesos proporcionales a la convicción estadística y cualitativa (suma exacta = 100%)
    if len(recommendations) == 1:
        recommendations[0].weight_pct = 100.0
        allocation_chart[recommendations[0].ticker] = 100.0
    else:
        total_conv = sum(conviction_scores) or float(len(recommendations))
        for rec, conv in zip(recommendations, conviction_scores):
            weight = round((conv / total_conv) * 100.0, 2)
            rec.weight_pct = weight
            allocation_chart[rec.ticker] = weight

        total_w = sum(allocation_chart.values())
        diff = round(100.0 - total_w, 2)
        if diff != 0:
            max_rec = max(recommendations, key=lambda r: r.weight_pct)
            max_rec.weight_pct = round(max_rec.weight_pct + diff, 2)
            allocation_chart[max_rec.ticker] = max_rec.weight_pct

    exec_time = int((time.time() - start_time) * 1000)

    # Registrar en INTENT_PREDICTION_LOG
    log_entry = IntentPredictionLog(
        user_id=req.user_id,
        raw_prompt=req.prompt,
        classified_intent=intent_type,
        parsed_amount=parsed_amount,
        parsed_sector=parsed_sector,
        parsed_ticker=parsed_ticker,
        execution_time_ms=exec_time,
    )
    mongo_repo.insert_intent_log(log_entry)

    # Texto legal obligatorio (RF-36 & RNF-20)
    confidence_statement = (
        "El indicador de confianza representa exclusivamente la consistencia y solidez "
        "de la evidencia estadística matemática (nivel de significancia p < 0.05 en Z-test) "
        "y NO constituye una garantía ni probabilidad de rentabilidad monetaria futura."
    )

    macro_context = (
        macro_info["macro_text"]
        if intent_type in (IntentType.INTENT_MACRO, IntentType.INTENT_SECTORIAL)
        else None
    )

    return IntentResponse(
        classified_intent=intent_type,
        confidence_statement=confidence_statement,
        macro_context=macro_context,
        allocation_chart=allocation_chart,
        recommendations=recommendations,
        execution_time_ms=exec_time,
    )


@app.post(
    "/api/v1/pipeline/acquire-and-process",
    response_model=PipelineRunResponse,
    responses={
        **UPSTREAM_ERROR_RESPONSES,
        207: {
            "model": PipelineRunResponse,
            "description": "Pipeline completado con resultados parciales",
        },
    },
)
@app.post(
    "/api/v1/models/train",
    response_model=PipelineRunResponse,
    responses={
        **UPSTREAM_ERROR_RESPONSES,
        207: {
            "model": PipelineRunResponse,
            "description": "Pipeline completado con resultados parciales",
        },
    },
    tags=["Models"],
)
def acquire_and_process_pipeline(
    req: PipelineRunRequest,
    background_tasks: BackgroundTasks,
    response: Response,
) -> PipelineRunResponse:
    """
    Ejecuta el ciclo integral:
    - Adquisición desde APIs
    - Limpieza
    - Volcado binario (Qlib)
    - Inferencia y validación estadística
    - Persistencia en MongoDB y notificación en Redis
    """
    results: Dict[str, Dict[str, Any]] = {}
    cleaned_datasets = {}
    clean_dfs_by_ticker: Dict[str, Any] = {}
    master_dates: List[str] = []
    master_features: List[np.ndarray] = []
    master_labels: List[np.ndarray] = []
    galformer_trainer = GalformerTrainer(CHECKPOINTS_DIR)
    alpha_trainer = QlibAlphaTrainer(CHECKPOINTS_DIR)
    provider_errors: List[HTTPException] = []
    trained_model_count = 0

    target_tickers = req.tickers
    if not target_tickers:
        target_tickers = DataAcquisitionService.discover_universe(
            max_stocks=req.max_stocks,
            max_crypto=req.max_crypto,
        )
    if not target_tickers:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="No se pudieron descubrir activos desde FMP, Finnhub ni CoinGecko. Verifica las API keys.",
        )

    # Contexto cualitativo / macroeconómico real (FMP sectores + FRED VIX/10Y + CoinGecko global)
    qualitative_context: Dict[str, Any] = DataAcquisitionService.fetch_market_regime()

    for ticker in target_tickers:
        logger.info(f"[Pipeline] Adquiriendo datos para {ticker}...")
        df_raw = None
        source = None
        source_errors: List[Dict[str, Any]] = []
        for source_name, fetch in (
            (
                "Yahoo Finance",
                lambda: DataAcquisitionService.fetch_yahoo_ohlcv(
                    ticker, range_str=req.range_str, interval="1d"
                ),
            ),
            ("Polygon", lambda: DataAcquisitionService.fetch_polygon_ohlcv(ticker)),
        ):
            try:
                candidate = fetch()
                if candidate is not None and not candidate.empty:
                    df_raw = candidate
                    source = source_name
                    break
                source_errors.append(
                    {"source": source_name, "detail": "No se recibieron velas OHLCV"}
                )
            except HTTPException as exc:
                source_errors.append(
                    {
                        "source": source_name,
                        "status_code": exc.status_code,
                        "detail": exc.detail,
                    }
                )

        if df_raw is None:
            results[ticker] = {
                "status": "FETCH_FAILED",
                "source_errors": source_errors,
            }
            provider_errors.extend(
                HTTPException(status_code=e["status_code"], detail=str(e["detail"]))
                for e in source_errors
                if "status_code" in e
            )
            continue

        is_valid, df_clean, msg = DataCleaningService.clean_ohlcv_dataframe(
            df_raw, ticker=ticker
        )
        if not is_valid:
            results[ticker] = {
                "status": "SKIPPED",
                "source": source,
                "observations": len(df_clean),
                "reason": msg,
            }
            continue

        # Formato para Qlib y colección global
        df_qlib = DataCleaningService.format_for_qlib(df_clean)
        cleaned_datasets[ticker] = df_qlib
        clean_dfs_by_ticker[ticker] = df_clean

        # Inferencia y validación
        doc, sig_payload = signal_engine.process_tick(ticker=ticker, df_clean=df_clean)
        mongo_repo.insert_tick_document(doc)

        if sig_payload:
            redis_pub.publish_signal(sig_payload)

        checkpoint = galformer_trainer.train(
            ticker=ticker, df_clean=df_clean, epochs=req.epochs
        )
        if checkpoint:
            trained_model_count += 1
            signal_engine.clear_model_cache(ticker)
            galformer_status = {"status": "TRAINED", "checkpoint": checkpoint.name}
        else:
            galformer_status = {
                "status": "SKIPPED",
                "reason": "Datos insuficientes o error de entrenamiento; revisar logs",
            }

        features, targets, _ = alpha_trainer.extract_and_align(df_clean)
        if len(features):
            labels = np.where(targets > 0.005, 2, np.where(targets < -0.005, 0, 1))
            valid_rows = np.isfinite(features).all(axis=1) & np.isfinite(targets)
            if valid_rows.any():
                target_series = df_clean["Close"].pct_change(5).shift(-5)
                aligned_dates = df_clean.loc[~target_series.isna(), "Date"].dt.strftime("%Y-%m-%d").values
                master_dates.extend(aligned_dates[valid_rows].tolist())
                master_features.append(features[valid_rows].astype(np.float32))
                master_labels.append(labels[valid_rows].astype(np.int64))

        results[ticker] = {
            "status": "PROCESSED",
            "source": source,
            "observations": len(df_clean),
            "price": doc.raw_data.price,
            "signal": doc.statistical_validation.final_signal,
            "z_score": doc.statistical_validation.z_score,
            "p_value": doc.statistical_validation.p_value,
            "is_significant": doc.statistical_validation.is_significant,
            "galformer": galformer_status,
            "source_errors": source_errors,
        }

    model_training: Dict[str, Any] = {
        "discovered_tickers_count": len(target_tickers),
        "qualitative_context": qualitative_context,
        "galformer": {
            "trained_count": sum(
                result.get("galformer", {}).get("status") == "TRAINED"
                for result in results.values()
            )
        },
        "galformer_global": {"status": "SKIPPED", "reason": "No hay datos de entrenamiento"},
        "master": {"status": "SKIPPED", "reason": "No hay datos de entrenamiento"},
        "alpha_factors": {"status": "PREPARED" if master_features else "SKIPPED"},
    }

    if clean_dfs_by_ticker:
        global_gal_ckpt = galformer_trainer.train_global(
            datasets=clean_dfs_by_ticker,
            epochs=req.epochs,
        )
        if global_gal_ckpt:
            trained_model_count += 1
            signal_engine.clear_model_cache()
            model_training["galformer_global"] = {
                "status": "TRAINED",
                "checkpoint": global_gal_ckpt.name,
                "assets_used": len(clean_dfs_by_ticker),
            }
        else:
            model_training["galformer_global"] = {
                "status": "FAILED",
                "reason": "GalformerTrainer.train_global no pudo guardar un checkpoint; revisar logs",
            }

    if master_features:
        X_factors = np.concatenate(master_features)
        Y_labels = np.concatenate(master_labels)

        # Construir vector de contexto de mercado real por fecha (media cross-asset diaria)
        date_buckets: Dict[str, List[np.ndarray]] = {}
        for d_str, feat_row in zip(master_dates, X_factors):
            date_buckets.setdefault(d_str, []).append(feat_row)
        date_market_mean = {
            d_str: np.mean(rows, axis=0).astype(np.float32)
            for d_str, rows in date_buckets.items()
        }
        X_market = np.array(
            [date_market_mean[d_str] for d_str in master_dates],
            dtype=np.float32,
        )

        master_checkpoint = MASTERTrainer(CHECKPOINTS_DIR).train(
            X_factors=X_factors,
            X_market=X_market,
            Y_labels=Y_labels,
            epochs=req.epochs,
        )
        if master_checkpoint:
            trained_model_count += 1
            signal_engine.clear_model_cache()
            model_training["master"] = {
                "status": "TRAINED",
                "checkpoint": master_checkpoint.name,
                "training_rows": len(X_factors),
            }
        else:
            model_training["master"] = {
                "status": "FAILED",
                "reason": "MASTERTrainer no pudo guardar un checkpoint; revisar logs",
            }

    # Volcado binario en segundo plano a Qlib
    if cleaned_datasets:
        background_tasks.add_task(qlib_dump_service.dump_all, cleaned_datasets)

    processed_count = sum(r.get("status") == "PROCESSED" for r in results.values())
    if not processed_count:
        if provider_errors:
            first_error = provider_errors[0]
            error_summary = "; ".join(
                f"{source_error['source']} HTTP {source_error['status_code']}: {source_error['detail']}"
                for ticker_result in results.values()
                for source_error in ticker_result.get("source_errors", [])
                if "status_code" in source_error
            )
            raise HTTPException(
                status_code=first_error.status_code,
                detail=(
                    "No se pudo adquirir OHLCV para los tickers solicitados. "
                    f"Errores de proveedores: {error_summary}"
                ),
            )
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Ningún ticker produjo datos OHLCV suficientes para el pipeline.",
        )

    run_status = "SUCCESS"
    if processed_count < len(target_tickers) or trained_model_count == 0:
        run_status = "PARTIAL"
        response.status_code = status.HTTP_207_MULTI_STATUS
    return PipelineRunResponse(
        status=run_status,
        processed_count=processed_count,
        trained_model_count=trained_model_count,
        results=results,
        model_training=model_training,
    )


def main():
    """Punto de entrada de consola para iniciar el servidor de servicios analíticos."""
    port = int(os.getenv("PORT", "8000"))
    logger.info(f"Iniciando servidor MPS en http://0.0.0.0:{port}")
    uvicorn.run("domain.services.main:app", host="0.0.0.0", port=port, reload=True)


if __name__ == "__main__":
    main()
