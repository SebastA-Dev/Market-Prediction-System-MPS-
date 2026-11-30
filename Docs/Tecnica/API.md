# Referencia de la API

MPS expone dos APIs REST que intercambian JSON. Con Docker Compose se puede llegar a ellas de dos formas:

| Forma | URL base | Cuándo usarla |
|---|---|---|
| A través del frontend (proxy Nginx) | `http://localhost:3000` | Es la que usa la aplicación web; sirve para todas las rutas `/api/v1/...` |
| Directo al servicio Java | `http://localhost:8080` | Pruebas del servicio de usuarios. Especificación OpenAPI en `/swagger/` |
| Directo al servicio Python | `http://localhost:8000` | Pruebas del servicio analítico. Interfaz interactiva en `/docs` |

Los ejemplos usan el acceso directo. En Windows PowerShell escribe `curl.exe` (no `curl`) para usar el curl real, o usa `Invoke-RestMethod` como en los ejemplos completos.

---

## 1. Servicio de usuarios (Java)

### Autenticación

Los endpoints protegidos exigen la cabecera:

```
Authorization: Bearer <accessToken>
```

El token se obtiene con `POST /api/v1/auth/login` y vence en una hora por defecto. Sin token, o con un token inválido o vencido, la respuesta es **401**.

### Formato de error

Todos los errores devuelven la misma estructura:

```json
{
  "status": 404,
  "error": "Not Found",
  "message": "El activo TSLA no está en tu portafolio",
  "details": [],
  "timestamp": "2026-11-30T02:30:00Z"
}
```

### Resumen

| Método | Ruta | Acceso | Caso de uso |
|---|---|---|---|
| GET | `/health` | Público | Estado del servicio y de la base de datos |
| POST | `/api/v1/users` | Público | Registrarse (UC-09a) |
| POST | `/api/v1/auth/login` | Público | Iniciar sesión (UC-09a) |
| GET | `/api/v1/auth/me` | Token | Ver la identidad de la sesión |
| GET | `/api/v1/portfolio` | Token | Ver los activos que sigue el usuario |
| POST | `/api/v1/portfolio` | Token | Agregar un activo al portafolio (UC-09b) |
| DELETE | `/api/v1/portfolio/{ticker}` | Token | Dejar de seguir un activo |

### GET `/health` — Estado del servicio

Comprueba que la aplicación y la conexión a PostgreSQL funcionen. Docker lo usa como *healthcheck*. A través del proxy es `GET /api/v1/java-health`.

| Código | Cuándo |
|---|---|
| 200 | Servicio y base de datos operativos |
| 503 | La base de datos no responde |

```json
{ "status": "healthy", "database": "up", "timestamp": "2026-11-30T02:30:00Z" }
```

### POST `/api/v1/users` — Registrar usuario

Crea una cuenta. El correo se normaliza a minúsculas, se genera un UUID y la contraseña se guarda cifrada con PBKDF2.

**Cuerpo**

```json
{ "email": "ana@mps.com", "password": "SecretPass123*" }
```

| Campo | Regla |
|---|---|
| `email` | Obligatorio, formato de correo válido, máximo 255 caracteres |
| `password` | Obligatoria, mínimo 8 caracteres |

**Respuestas**

| Código | Cuándo |
|---|---|
| 201 | Usuario creado |
| 400 | Faltan datos o no cumplen las reglas |
| 409 | El correo ya está registrado |

```json
{
  "id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "email": "ana@mps.com",
  "createdAt": "2026-11-30T02:30:00Z"
}
```

### POST `/api/v1/auth/login` — Iniciar sesión

**Cuerpo**

```json
{ "email": "ana@mps.com", "password": "SecretPass123*" }
```

**Respuestas**

| Código | Cuándo |
|---|---|
| 200 | Credenciales correctas |
| 400 | Cuerpo incompleto |
| 401 | Correo o contraseña incorrectos (el mensaje no dice cuál de los dos) |
| 429 | 5 intentos fallidos seguidos; la cuenta queda bloqueada 15 minutos. La cabecera `Retry-After` indica los segundos restantes |

```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiJ9...",
  "tokenType": "Bearer",
  "expiresIn": 3600,
  "user": {
    "id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
    "email": "ana@mps.com",
    "createdAt": "2026-11-30T02:30:00Z"
  }
}
```

### GET `/api/v1/auth/me` — Usuario de la sesión

Devuelve la identidad contenida en el token. El frontend lo usa para comprobar que la sesión guardada sigue siendo válida.

```json
{ "id": "3fa85f64-5717-4562-b3fc-2c963f66afa6", "email": "ana@mps.com" }
```

### GET `/api/v1/portfolio` — Ver portafolio

Lista los activos que sigue el usuario dueño del token, del más antiguo al más reciente. Combina las tablas `user_configuration` y `asset`.

**Respuestas**

| Código | Cuándo |
|---|---|
| 200 | Lista de activos (puede estar vacía) |
| 401 | Token ausente, inválido o vencido |
| 404 | El usuario del token ya no existe |

```json
{
  "userId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "total": 2,
  "assets": [
    {
      "ticker": "AAPL",
      "name": "Apple Inc.",
      "sector": "Tecnología",
      "active": true,
      "alertsEnabled": true,
      "followingSince": "2026-11-29T15:20:00Z"
    },
    {
      "ticker": "BTC-USD",
      "name": "Bitcoin USD",
      "sector": "Cripto",
      "active": true,
      "alertsEnabled": false,
      "followingSince": "2026-11-29T16:00:00Z"
    }
  ]
}
```

### POST `/api/v1/portfolio` — Agregar activo al portafolio

Empieza a seguir un activo. Si el ticker no está en el catálogo `asset`, se agrega con el nombre y sector enviados (o con el ticker como nombre y "General" como sector si no se envían). Si el usuario ya seguía ese activo, no se duplica: solo se actualiza `alertsEnabled` si cambió.

**Cuerpo**

```json
{ "ticker": "nvda", "name": "NVIDIA Corp.", "sector": "Tecnología", "alertsEnabled": true }
```

| Campo | Regla |
|---|---|
| `ticker` | Obligatorio. Se convierte a mayúsculas; letras, números y `. - ^ =`, hasta 20 caracteres |
| `name` | Opcional, máximo 100 caracteres. Solo se usa si el activo es nuevo en el catálogo |
| `sector` | Opcional, máximo 50 caracteres. Solo se usa si el activo es nuevo en el catálogo |
| `alertsEnabled` | Opcional, `true` por defecto |

**Respuestas**

| Código | Cuándo |
|---|---|
| 201 | Activo agregado al portafolio |
| 200 | El usuario ya seguía el activo; se devuelve la configuración actual |
| 400 | Cuerpo vacío o ticker con formato inválido |
| 401 | Token ausente, inválido o vencido |
| 404 | El usuario del token ya no existe |

```json
{
  "ticker": "NVDA",
  "name": "NVIDIA Corp.",
  "sector": "Tecnología",
  "active": true,
  "alertsEnabled": true,
  "followingSince": "2026-11-30T02:35:00Z"
}
```

### DELETE `/api/v1/portfolio/{ticker}` — Eliminar activo del portafolio

Deja de seguir un activo. Solo borra la fila del usuario del token; el activo sigue en el catálogo y no afecta a otros usuarios. El ticker se convierte a mayúsculas, así que `aapl` y `AAPL` son equivalentes.

**Respuestas**

| Código | Cuándo |
|---|---|
| 200 | Activo eliminado |
| 400 | El ticker tiene caracteres no permitidos |
| 401 | Token ausente, inválido o vencido |
| 404 | El usuario no existe o no sigue ese activo |

```json
{ "ticker": "AAPL", "message": "Activo eliminado del portafolio" }
```

### Ejemplo completo en PowerShell

```powershell
$base = "http://localhost:8080"

# 1. Registrarse
Invoke-RestMethod -Method Post -Uri "$base/api/v1/users" -ContentType "application/json" `
  -Body '{"email":"ana@mps.com","password":"SecretPass123*"}'

# 2. Iniciar sesión y guardar el token
$login = Invoke-RestMethod -Method Post -Uri "$base/api/v1/auth/login" -ContentType "application/json" `
  -Body '{"email":"ana@mps.com","password":"SecretPass123*"}'
$headers = @{ Authorization = "Bearer $($login.accessToken)" }

# 3. Agregar un activo
Invoke-RestMethod -Method Post -Uri "$base/api/v1/portfolio" -Headers $headers -ContentType "application/json" `
  -Body '{"ticker":"AAPL"}'

# 4. Ver el portafolio
Invoke-RestMethod -Uri "$base/api/v1/portfolio" -Headers $headers

# 5. Eliminar el activo
Invoke-RestMethod -Method Delete -Uri "$base/api/v1/portfolio/AAPL" -Headers $headers
```

---

## 2. Servicio analítico (Python)

Ningún endpoint de este servicio exige sesión.

### Resumen

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/health` | Estado del servicio |
| GET | `/api/v1/predict/catalog` | Catálogo de sectores, industrias y activos |
| POST | `/api/v1/predict/classify` | Clasifica una intención sin ejecutar los modelos |
| POST | `/api/v1/predict/intent` | Recomendación completa a partir de una intención (UC-01 a UC-07) |
| GET | `/api/v1/models/status` | Qué modelos están entrenados |
| POST | `/api/v1/models/train` | Descarga datos, entrena los modelos y genera señales |
| POST | `/api/v1/pipeline/acquire-and-process` | Igual que el anterior (nombre alternativo) |
| GET | `/yahoo/...`, `/polygon/...`, `/fmp/...`, `/fred/...`, `/finnhub/...`, `/coingecko/...` | Consulta directa a cada proveedor de datos |

### GET `/health`

A través del proxy es `GET /api/v1/python-health`.

```json
{ "status": "healthy", "service": "mps-analytical-domain", "timestamp": "2026-11-30T02:30:00Z" }
```

### GET `/api/v1/predict/catalog` — Catálogo de activos

Devuelve el catálogo que el servicio usa para interpretar los textos. Se construye a partir de FMP (sectores), CoinGecko (criptomonedas) y Yahoo Finance (acciones y ETF), y se guarda en caché durante 30 minutos. Con `?force_refresh=true` se reconstruye.

```json
{
  "generated_at": "2026-11-30T02:30:00+00:00",
  "ttl_seconds": 1800,
  "sectors": [ { "name": "Technology", "average_change": 1.24, "tickers": ["AAPL", "MSFT"], "source": "fmp_sector_performance" } ],
  "industries": [ { "name": "Semiconductors", "tickers": ["NVDA", "AMD"] } ],
  "assets": [
    {
      "symbol": "AAPL", "short_symbol": "AAPL", "name": "Apple Inc.",
      "asset_type": "EQUITY", "asset_type_label": "Acción",
      "sector": "Technology", "industry": "Consumer Electronics",
      "exchange": "NMS", "source": "yahoo_finance"
    }
  ]
}
```

Los sectores y activos dependen de lo que respondan los proveedores en ese momento.

### POST `/api/v1/predict/classify` — Clasificar intención

Interpreta el texto y dice qué haría `predict/intent`, sin descargar velas ni ejecutar modelos. El frontend lo usa para mostrar la categoría mientras el usuario escribe.

**Cuerpo**

```json
{ "prompt": "Invertir 5000 en tecnología" }
```

**Respuesta**

```json
{
  "valid": true,
  "classified_intent": "INTENT_SECTORIAL",
  "category_label": "Sectorial (Technology)",
  "parsed_amount": 5000.0,
  "parsed_sector": "Technology",
  "parsed_ticker": null,
  "asset_name": null,
  "asset_type": null,
  "asset_type_label": null,
  "target_tickers": ["AAPL", "MSFT", "NVDA"],
  "match_source": "fmp_sector_catalog",
  "confidence": 0.92,
  "summary": "..."
}
```

| Intención | Se detecta cuando el texto | Activos analizados |
|---|---|---|
| `INTENT_ACTIVO` | Nombra un activo del catálogo o que Yahoo Finance encuentra en vivo (acción, ETF, índice o criptomoneda) | Solo ese activo |
| `INTENT_SECTORIAL` | Nombra un sector o industria (tecnología, energía, finanzas, salud, consumo, semiconductores...) | Los activos representativos de ese sector |
| `INTENT_MACRO` | Tiene un monto o una intención general (*invertir*, *diversificar*...) | Una canasta diversificada |

Si el texto no se puede interpretar, `valid` es `false`, `classified_intent` es `null` y `summary` explica qué falta.

### POST `/api/v1/predict/intent` — Recomendación de inversión

Clasifica el texto, analiza cada activo seleccionado (datos de mercado, análisis cualitativo, MASTER, Galformer y Z-test) y devuelve la recomendación. El flujo completo está en [ARQUITECTURA.md](ARQUITECTURA.md#3-flujo-de-una-predicción).

**Cuerpo**

```json
{
  "prompt": "Invertir 5000 en tecnología",
  "user_id": "3fa85f64-5717-4562-b3fc-2c963f66afa6"
}
```

`user_id` es opcional; si se envía queda en el registro de intenciones de MongoDB.

**Respuestas**

| Código | Cuándo |
|---|---|
| 200 | Recomendación generada |
| 400 | El texto no se pudo interpretar o no hay activos representativos para la consulta |
| 503 | Ningún activo tuvo datos de mercado suficientes en ese momento |

```json
{
  "classified_intent": "INTENT_SECTORIAL",
  "confidence_statement": "El indicador de confianza representa exclusivamente la consistencia y solidez de la evidencia estadística matemática (nivel de significancia p < 0.05 en Z-test) y NO constituye una garantía ni probabilidad de rentabilidad monetaria futura.",
  "macro_context": "...",
  "allocation_chart": { "NVDA": 41.2, "AAPL": 30.1, "MSFT": 28.7 },
  "recommendations": [
    {
      "ticker": "NVDA",
      "price": 181.2,
      "signal": "BUY",
      "z_score": 2.13,
      "p_value": 0.03317,
      "weight_pct": 41.2,
      "stop_loss": 172.5,
      "take_profit": 195.7,
      "explanation": "..."
    }
  ],
  "execution_time_ms": 4350
}
```

| Campo | Significado |
|---|---|
| `signal` | `BUY` o `SELL` solo si \|z\| > 1,96 (p < 0,05); en otro caso `HOLD` |
| `z_score`, `p_value` | Resultado del Z-test del retorno proyectado frente al histórico al mismo horizonte |
| `weight_pct` | Porcentaje del capital sugerido. Es proporcional a la convicción de cada activo y la suma es 100 |
| `stop_loss`, `take_profit` | Niveles sugeridos según la volatilidad (ATR) |
| `explanation` | Justificación en lenguaje condicional, con el resumen de noticias y analistas |
| `macro_context` | Resumen del entorno macroeconómico; solo para intenciones macro o sectoriales |

### GET `/api/v1/models/status` — Estado de los modelos

Indica qué checkpoints entrenados existen. Cuando `ready_for_trained_inference` es `true`, las predicciones usan los pesos entrenados.

```json
{
  "checkpoints_dir": "/app/domain/services/models_training/checkpoints",
  "master_trained": true,
  "galformer_global_trained": true,
  "galformer_tickers": ["AAPL", "BTC-USD", "MSFT", "NVDA"],
  "total_checkpoints": 6,
  "ready_for_trained_inference": true
}
```

### POST `/api/v1/models/train` — Entrenar modelos

Ejecuta el ciclo completo sobre un conjunto de activos: descarga (Yahoo Finance, con Polygon como respaldo), limpieza, inferencia, Z-test y guardado en MongoDB. Luego entrena Galformer por activo, un Galformer global y MASTER con todos los activos. El volcado a formato Qlib se hace en segundo plano. Puede tardar varios minutos.

**Cuerpo** (todos los campos son opcionales)

```json
{ "tickers": ["AAPL", "MSFT", "NVDA", "BTC-USD"], "range_str": "6mo", "epochs": 3 }
```

| Campo | Regla | Valor por defecto |
|---|---|---|
| `tickers` | Hasta 100 símbolos; letras, números y `. ^ = _ -`. Si se omite, el universo se descubre automáticamente (FMP o Finnhub para acciones, CoinGecko para cripto) | Descubrimiento automático |
| `max_stocks` | 1 a 50. Acciones a descubrir si no se envían `tickers` | 12 |
| `max_crypto` | 0 a 30. Criptomonedas a descubrir si no se envían `tickers` | 5 |
| `range_str` | Rango histórico de Yahoo Finance (`6mo`, `1y`, `5y`...) | `6mo` |
| `epochs` | 1 a 100 | 4 |

**Respuestas**

| Código | Cuándo |
|---|---|
| 200 | Todos los activos se procesaron y se entrenó al menos un modelo (`status: SUCCESS`) |
| 207 | Resultado parcial: algún activo falló o no se entrenó ningún modelo (`status: PARTIAL`) |
| 422 | Ningún activo tuvo datos suficientes |
| 503 | No se envió `tickers` y no se pudo descubrir ningún activo (revisar las llaves de API) |
| 4xx / 5xx | Todos los proveedores fallaron; se propaga el error del proveedor |

```json
{
  "status": "SUCCESS",
  "processed_count": 4,
  "trained_model_count": 6,
  "results": {
    "AAPL": {
      "status": "PROCESSED",
      "source": "Yahoo Finance",
      "observations": 125,
      "price": 232.1,
      "signal": "HOLD",
      "z_score": 1.12,
      "p_value": 0.26268,
      "is_significant": false,
      "galformer": { "status": "TRAINED", "checkpoint": "galformer_aapl.pt" },
      "source_errors": []
    }
  },
  "model_training": {
    "discovered_tickers_count": 4,
    "qualitative_context": { "...": "régimen de mercado usado" },
    "galformer": { "trained_count": 4 },
    "galformer_global": { "status": "TRAINED", "checkpoint": "galformer_global.pt", "assets_used": 4 },
    "master": { "status": "TRAINED", "checkpoint": "master_global.pt", "training_rows": 400 },
    "alpha_factors": { "status": "PREPARED" }
  }
}
```

Ejemplo en PowerShell, a través del frontend:

```powershell
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/v1/models/train" `
  -ContentType "application/json" `
  -Body '{"tickers":["AAPL","MSFT","NVDA","BTC-USD"],"range_str":"6mo","epochs":3}'
```

### Endpoints de proveedores de datos

Permiten consultar cada fuente por separado, solo en el acceso directo (`:8000`). Requieren la llave de API correspondiente en `.env` (Yahoo Finance no la necesita). La lista completa de parámetros está en `http://localhost:8000/docs`.

| Prefijo | Rutas |
|---|---|
| `/yahoo` | `/chart`, `/quote`, `/quote-summary`, `/search` |
| `/polygon` | `/aggs`, `/grouped-daily`, `/open-close`, `/ticker-details`, `/market-status` |
| `/fmp` | `/sector-performance`, `/historical-sectors-performance`, `/treasury`, `/profile`, `/ratios-ttm`, `/key-metrics-ttm`, `/price-target-consensus`, `/historical-price-full` |
| `/fred` | `/series`, `/series/observations` |
| `/finnhub` | `/search`, `/stock/symbols`, `/market-status`, `/news`, `/company-news`, `/insider-sentiment`, `/tick` |
| `/coingecko` | `/simple/price`, `/coins/markets`, `/coins/{id}/market_chart`, `/coins/{id}/ohlc`, `/global` |

---

## 3. Mensajería: canal Redis `market_signals` (opcional)

No es un endpoint HTTP, pero forma parte del contrato entre servicios. Solo funciona si Redis está levantado y `REDIS_ENABLED=true` (ver [INSTALACION.md](INSTALACION.md#redis-opcional)). El servicio Python publica un mensaje por cada señal significativa:

```json
{ "ticker": "NVDA", "price": 181.2, "signal": "BUY", "p_value": 0.0213 }
```

Para observarlo:

```powershell
docker exec -it mps_redis redis-cli SUBSCRIBE market_signals
```

---

## 4. Endpoints pendientes

El frontend ya tiene preparados (con marcadores `TODO`) estos casos, pero el backend aún no expone sus rutas:

| Funcionalidad | Servicio |
|---|---|
| Consultar historial de alertas (UC-10) | Java |
| Limpiar notificaciones | Java |
| Actualizar perfil de usuario | Java |
