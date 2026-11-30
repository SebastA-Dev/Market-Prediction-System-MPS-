# Referencia de la API

MPS expone dos APIs REST que intercambian JSON:

| Servicio | URL base local | Documentación generada |
|---|---|---|
| Usuarios (Java / Micronaut) | `http://localhost:8080` | Especificación OpenAPI en `/swagger/` |
| Analítico (Python / FastAPI) | `http://localhost:8000` | Interfaz interactiva en `/docs` |

Los ejemplos usan `curl`. En Windows PowerShell escribe `curl.exe` (no `curl`) para usar el curl real.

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
| POST | `/api/v1/users` | Público | Registrarse (UC-09a) |
| POST | `/api/v1/auth/login` | Público | Iniciar sesión (UC-09a) |
| GET | `/api/v1/auth/me` | Token | Ver la identidad de la sesión |
| GET | `/api/v1/portfolio` | Token | Ver los activos que sigue el usuario |
| DELETE | `/api/v1/portfolio/{ticker}` | Token | Dejar de seguir un activo |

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

Devuelve la identidad contenida en el token. Sirve para comprobar que el token es válido.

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
      "sector": "Technology",
      "active": true,
      "alertsEnabled": true,
      "followingSince": "2026-11-05T15:20:00Z"
    },
    {
      "ticker": "BTC-USD",
      "name": "Bitcoin",
      "sector": "Crypto",
      "active": true,
      "alertsEnabled": false,
      "followingSince": "2026-11-08T10:00:00Z"
    }
  ]
}
```

### DELETE `/api/v1/portfolio/{ticker}` — Eliminar activo del portafolio

Deja de seguir un activo. Solo borra la fila del usuario del token; el activo sigue en el catálogo y no afecta a otros usuarios. El ticker se convierte a mayúsculas, así que `aapl` y `AAPL` son equivalentes.

**Respuestas**

| Código | Cuándo |
|---|---|
| 200 | Activo eliminado |
| 400 | El ticker tiene caracteres no permitidos (se aceptan letras, números y `. - ^ =`, hasta 20) |
| 401 | Token ausente, inválido o vencido |
| 404 | El usuario no existe o no sigue ese activo |

```json
{ "ticker": "AAPL", "message": "Activo eliminado del portafolio" }
```

### Ejemplo completo en PowerShell

```powershell
# 1. Registrarse
curl.exe -X POST http://localhost:8080/api/v1/users `
  -H "Content-Type: application/json" `
  -d '{\"email\":\"ana@mps.com\",\"password\":\"SecretPass123*\"}'

# 2. Iniciar sesión y guardar el token
$login = Invoke-RestMethod -Method Post -Uri http://localhost:8080/api/v1/auth/login `
  -ContentType "application/json" `
  -Body '{"email":"ana@mps.com","password":"SecretPass123*"}'
$headers = @{ Authorization = "Bearer $($login.accessToken)" }

# 3. Ver el portafolio
Invoke-RestMethod -Uri http://localhost:8080/api/v1/portfolio -Headers $headers

# 4. Eliminar un activo
Invoke-RestMethod -Method Delete -Uri http://localhost:8080/api/v1/portfolio/AAPL -Headers $headers
```

---

## 2. Servicio analítico (Python)

### Resumen

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/health` | Estado del servicio |
| POST | `/api/v1/predict/intent` | Recomendación a partir de una intención en lenguaje natural (UC-01, UC-02) |
| POST | `/api/v1/models/train` | Descarga datos, entrena los modelos y genera señales |
| POST | `/api/v1/pipeline/acquire-and-process` | Igual que el anterior (nombre alternativo) |
| GET | `/yahoo/...`, `/polygon/...`, `/fmp/...`, `/fred/...`, `/finnhub/...`, `/coingecko/...` | Consulta directa a cada proveedor de datos |

### GET `/health`

```json
{ "status": "healthy", "service": "mps-analytical-domain", "timestamp": "2026-11-30T02:30:00Z" }
```

### POST `/api/v1/predict/intent` — Recomendación de inversión

Clasifica el texto del usuario, analiza los activos correspondientes y devuelve la recomendación.

**Cuerpo**

```json
{
  "prompt": "Invertir 20000 en el sector de tecnología",
  "user_id": "3fa85f64-5717-4562-b3fc-2c963f66afa6"
}
```

`user_id` es opcional; si se envía queda en el registro de intenciones.

**Cómo se clasifica la intención**

| Intención | Se detecta cuando el texto | Activos analizados |
|---|---|---|
| `INTENT_ACTIVO` | Nombra un activo conocido: Apple, Microsoft, Nvidia, Bitcoin, S&P 500, Nasdaq | Solo ese activo |
| `INTENT_SECTORIAL` | Nombra un sector: tecnología, energía, finanzas, banca, salud, consumo | NVDA, AAPL, MSFT |
| `INTENT_MACRO` | Tiene un monto o palabras como *invertir*, *portafolio*, *diversificar* | AAPL, MSFT, NVDA, BTC-USD |

**Respuestas**

| Código | Cuándo |
|---|---|
| 200 | Recomendación generada |
| 400 | El texto no se pudo interpretar; el mensaje pide indicar un monto, un sector o un activo |

```json
{
  "classified_intent": "INTENT_SECTORIAL",
  "confidence_statement": "El indicador de confianza representa exclusivamente la consistencia y solidez de la evidencia estadística matemática (nivel de significancia p < 0.05 en Z-test) y NO constituye una garantía ni probabilidad de rentabilidad monetaria futura.",
  "macro_context": "El entorno macroeconómico actual refleja estabilidad en los índices de volatilidad ...",
  "allocation_chart": { "NVDA": 33.34, "AAPL": 33.33, "MSFT": 33.33 },
  "recommendations": [
    {
      "ticker": "NVDA",
      "price": 181.2,
      "signal": "HOLD",
      "z_score": 0.84,
      "p_value": 0.40091,
      "weight_pct": 33.33,
      "stop_loss": 172.5,
      "take_profit": 195.7,
      "explanation": "..."
    }
  ],
  "execution_time_ms": 2350
}
```

| Campo | Significado |
|---|---|
| `signal` | `BUY` o `SELL` solo si \|z\| > 1,96 (p < 0,05); en otro caso `HOLD` |
| `z_score`, `p_value` | Resultado del Z-test del retorno proyectado frente al histórico |
| `weight_pct` | Porcentaje del capital sugerido para el activo (reparto igual; la suma es 100) |
| `stop_loss`, `take_profit` | Niveles sugeridos según la volatilidad (ATR) |
| `macro_context` | Solo para intenciones macro o sectoriales |

### POST `/api/v1/models/train` — Entrenar modelos

Ejecuta el ciclo completo para una lista de tickers: descarga (Yahoo Finance, con Polygon como respaldo), limpieza, inferencia, Z-test, guardado en MongoDB, publicación en Redis, entrenamiento de Galformer por activo y de MASTER con todos los activos. El volcado a formato Qlib se hace en segundo plano.

**Cuerpo**

```json
{ "tickers": ["AAPL", "MSFT", "NVDA", "BTC-USD"], "range_str": "1y", "epochs": 3 }
```

| Campo | Regla | Valor por defecto |
|---|---|---|
| `tickers` | 1 a 20 símbolos; letras, números y `. ^ = _ -` | AAPL, MSFT, NVDA, BTC-USD |
| `range_str` | Rango histórico de Yahoo Finance (`6mo`, `1y`, `5y`...) | `1y` |
| `epochs` | 1 a 100 | 3 |

**Respuestas**

| Código | Cuándo |
|---|---|
| 200 | Todos los tickers se procesaron y se entrenó al menos un modelo (`status: SUCCESS`) |
| 207 | Resultado parcial: algún ticker falló o no se entrenó ningún modelo (`status: PARTIAL`) |
| 422 | Ningún ticker tuvo datos suficientes |
| 4xx / 5xx | Todos los proveedores fallaron; se propaga el error del proveedor |

```json
{
  "status": "SUCCESS",
  "processed_count": 1,
  "trained_model_count": 2,
  "results": {
    "AAPL": {
      "status": "PROCESSED",
      "source": "Yahoo Finance",
      "observations": 250,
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
    "galformer": { "trained_count": 1 },
    "master": { "status": "TRAINED", "checkpoint": "master_global.pt", "training_rows": 230 },
    "alpha_factors": { "status": "PREPARED" }
  }
}
```

### Endpoints de proveedores de datos

Permiten consultar cada fuente por separado. Requieren la llave de API correspondiente en `.env` (Yahoo Finance no la necesita). La lista completa de parámetros está en `http://localhost:8000/docs`.

| Prefijo | Rutas |
|---|---|
| `/yahoo` | `/chart`, `/quote`, `/quote-summary`, `/search` |
| `/polygon` | `/aggs`, `/grouped-daily`, `/open-close`, `/ticker-details`, `/market-status` |
| `/fmp` | `/sector-performance`, `/historical-sectors-performance`, `/treasury`, `/profile`, `/ratios-ttm`, `/key-metrics-ttm`, `/price-target-consensus`, `/historical-price-full` |
| `/fred` | `/series`, `/series/observations` |
| `/finnhub` | `/search`, `/stock/symbols`, `/market-status`, `/news`, `/company-news`, `/insider-sentiment`, `/tick` |
| `/coingecko` | `/simple/price`, `/coins/markets`, `/coins/{id}/market_chart`, `/coins/{id}/ohlc`, `/global` |

---

## 3. Mensajería: canal Redis `market_signals`

No es un endpoint HTTP, pero forma parte del contrato entre servicios. El servicio Python publica un mensaje por cada señal significativa:

```json
{ "ticker": "NVDA", "price": 181.2, "signal": "BUY", "p_value": 0.0213 }
```

Para observarlo en local:

```powershell
docker exec -it mps_redis redis-cli SUBSCRIBE market_signals
```
