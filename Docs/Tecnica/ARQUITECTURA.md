# Arquitectura del sistema

Este documento describe cómo está construido Market Prediction System (MPS): qué componentes tiene, cómo se comunican, cómo se organiza el código por dentro y dónde se guarda cada dato. Los requerimientos que motivan estas decisiones están en el [Entregable 1](../Requerimentos/Entregable_1.pdf).

## 1. Vista general

```mermaid
flowchart TB
    subgraph Navegador
        UI[Aplicación web<br/>JavaScript ES Modules]
    end
    subgraph "frontend-service :3000"
        NG[Nginx<br/>archivos estáticos + proxy]
    end
    subgraph "java-service :8080"
        J[Micronaut]
    end
    subgraph "python-service :8000"
        P[FastAPI]
        CAT[Catálogo e intención]
        QUAL[Análisis cualitativo]
        ML[Qlib + MASTER + Galformer]
        Z[Z-test α = 0,05]
    end
    PG[(PostgreSQL 16)]
    MG[(MongoDB 7)]
    RD{{Redis market_signals<br/>opcional}}
    EXT[Proveedores de datos<br/>Yahoo Finance, Polygon, FMP,<br/>FRED, Finnhub, CoinGecko]

    UI --> NG
    NG -- "/api/v1/auth, /users, /portfolio" --> J
    NG -- "/api/v1/predict, /models" --> P
    J --> PG
    P --> CAT --> QUAL --> ML --> Z
    CAT --> EXT
    QUAL --> EXT
    ML --> EXT
    Z -- "documento por tick" --> MG
    Z -. "señales significativas" .-> RD
```

El sistema se despliega con Docker Compose y está formado por cinco contenedores (más Redis como opción):

- **Frontend (Nginx).** Sirve la aplicación web y hace de proxy reverso. El navegador solo se comunica con `localhost:3000` y Nginx reenvía cada ruta `/api/v1/...` al servicio correcto, así que no hay problemas de CORS ni hace falta conocer los puertos internos.
- **Servicio de usuarios (Java / Micronaut).** Registro, inicio de sesión con JWT y portafolio de cada usuario. Guarda sus datos en PostgreSQL.
- **Servicio analítico (Python / FastAPI).** Interpreta la intención del usuario, descarga datos de mercado, ejecuta los modelos, añade el análisis cualitativo, valida estadísticamente la señal y arma la recomendación. Guarda cada resultado en MongoDB.
- **PostgreSQL y MongoDB.** Corren en contenedores locales y se inicializan solos. Sus datos viven en volúmenes Docker, así que sobreviven a un reinicio.
- **Redis (opcional).** El canal `market_signals` está implementado, pero viene apagado (`REDIS_ENABLED=false`) y queda fuera del despliegue estándar de esta entrega.

Separar los servicios permite usar el mejor ecosistema para cada tarea (Python para aprendizaje automático, Java para un backend transaccional con seguridad) y reiniciar uno sin afectar al otro.

## 2. Arquitectura hexagonal

Los tres componentes de código aplican el patrón **puertos y adaptadores**. El dominio está en el centro y no conoce frameworks, bases de datos ni APIs externas; se comunica con el exterior a través de interfaces (puertos) que implementan los adaptadores.

```mermaid
flowchart LR
    subgraph Adaptadores de entrada
        REST[Controladores REST / UI]
    end
    subgraph Núcleo
        UC[Puertos de entrada<br/>casos de uso]
        S[Servicios de aplicación]
        D[Modelo de dominio]
        PO[Puertos de salida]
    end
    subgraph Adaptadores de salida
        DB[Persistencia]
        SEC[Seguridad]
        HTTP[Clientes HTTP]
    end
    REST --> UC --> S --> D
    S --> PO
    PO -.implementa.- DB
    PO -.implementa.- SEC
    PO -.implementa.- HTTP
```

### Servicio Java (`Code/src/java/src/main/java/com/mps`)

| Capa | Paquete | Contenido |
|---|---|---|
| Dominio | `domain/model` | `User` (valida correo y longitud), `AuthToken`, `AuthenticatedSession` |
| Dominio | `domain/exception` | `InvalidCredentialsException`, `TooManyLoginAttemptsException`, `UserAlreadyExistsException`, `InvalidUserDataException` |
| Puertos de entrada | `domain/ports/inbound` | `LoginUserUseCase`, `RegisterUserUseCase` y sus comandos |
| Puertos de salida | `domain/ports/outbound` | `UserRepositoryPort`, `PasswordEncoderPort`, `TokenProviderPort`, `LoginAttemptPort` |
| Aplicación | `application/service` | `LoginUserService`, `RegisterUserService` |
| Adaptadores de entrada | `infrastructure/adapters/inbound/rest` | `AuthController`, `UserController`, `InvestmentController`, `HealthController` y DTOs |
| Adaptadores de salida | `infrastructure/adapters/outbound/persistence` | Entidades JPA, repositorios Micronaut Data (`AssetRepository`, `UserConfigurationRepository`...), `PostgresUserRepositoryAdapter`, `DatabaseConnectionManager` |
| Adaptadores de salida | `infrastructure/adapters/outbound/security` | `MicronautJwtTokenProviderAdapter`, `PBKDF2PasswordEncoderAdapter`, `InMemoryLoginAttemptAdapter` |
| Configuración | `infrastructure/configuration` | `BeanConfiguration`: conecta puertos con adaptadores |

Las pruebas de los servicios de aplicación usan dobles en memoria y las de los controladores una base H2, así que no necesitan PostgreSQL.

### Servicio Python (`Code/src/python`)

| Capa | Carpeta | Contenido |
|---|---|---|
| Dominio | `domain/models/market.py` | Modelos Pydantic: `MarketTickDocument`, `MarketSignalPayload`, `IntentPredictionLog`, `SignalType`, `IntentType` |
| Servicios de dominio | `domain/services/data_cleaning` | Adquisición OHLCV, descubrimiento del universo de activos, régimen de mercado y limpieza (mínimo 30 observaciones, varianza nula) |
| Servicios de dominio | `domain/services/inference` | `IntentCatalogService` (catálogo y clasificación), `QualitativeSentimentService` (macro, noticias, analistas), `SignalGenerationEngine`, `StatisticalValidator` (Z-test), `RiskManagementService` (stop-loss / take-profit con ATR) |
| Servicios de dominio | `domain/services/models_training` | Entrenamiento de Galformer (por activo y global), MASTER y factores alfa de Qlib |
| Servicios de dominio | `domain/services/data_binarization` | Volcado a formato binario de Qlib y serialización de tensores |
| Adaptadores de salida | `domain/services/storage` | `MongoMarketRepository`, `RedisSignalPublisher`, `init_mongo.py` |
| Adaptadores de entrada | `domain/services/main.py` | Aplicación FastAPI con los endpoints |
| Adaptadores de salida | `infrastructure/api/routers` | Clientes de Yahoo Finance, Polygon, FMP, FRED, Finnhub y CoinGecko |

### Frontend (`Code/src/frontend/src`)

| Capa | Carpeta | Contenido |
|---|---|---|
| Dominio | `domain/models`, `domain/ports` | Entidades (`User`, `PortfolioItem`, `PredictionIntent`, `EducationalTerm`...) y contratos de entrada y salida |
| Aplicación | `application` | `PredictIntentService`, `PromptCatalogService`, `PortfolioApplicationService`, `AuthApplicationService`, `NotificationApplicationService` |
| Adaptadores de salida | `infrastructure/adapters/out` | `FastApiPredictionAdapter`, `MicronautAuthAdapter`, `MicronautPortfolioAdapter`, `BrowserStorageAdapter` |
| Adaptadores de entrada | `infrastructure/adapters/in` | Controladores (`AdvisorController`, `AuthController`, `PortfolioController`) y estado observable (`AppState`) |
| Presentación | `ui` | Componentes visuales, gráficos con Chart.js y arranque de la app |

Rutas de la aplicación: `#/advisor` (Consejero IA) y `#/guide` (Hub Educativo) son públicas; `#/portfolio` y `#/profile` exigen sesión. El detalle está en [Code/src/frontend/README.md](../../Code/src/frontend/README.md).

## 3. Flujo de una predicción

Así se atiende la consulta *"Invertir 5000 en tecnología"* (UC-01 y UC-02):

```mermaid
sequenceDiagram
    actor U as Usuario
    participant FE as Frontend
    participant P as FastAPI
    participant EXT as Proveedores
    participant ML as Modelos
    participant Z as Z-test
    participant M as MongoDB

    U->>FE: escribe la intención
    FE->>P: POST /api/v1/predict/intent
    P->>P: clasifica con el catálogo: MACRO, SECTORIAL o ACTIVO
    P->>EXT: contexto macro (VIX, tasa a 10 años, sectores)
    loop por cada activo seleccionado
        P->>EXT: velas OHLCV de 6 meses
        P->>P: limpieza y validación
        P->>EXT: noticias y consenso de analistas
        P->>ML: Galformer + MASTER
        ML-->>P: retorno proyectado
        P->>Z: retorno combinado vs. histórico a h días
        Z-->>P: z, p-value, BUY / SELL / HOLD
        P->>M: inserta documento del tick
        P->>P: stop-loss, take-profit y explicación
    end
    P->>P: pesos según convicción (suma 100 %)
    P->>M: registra la intención
    P-->>FE: recomendaciones, pesos y aviso legal
```

1. **Catálogo y clasificación.** Al arrancar, el servicio construye en segundo plano un catálogo de sectores, industrias y activos a partir de FMP, CoinGecko y Yahoo Finance (no hay listas fijas en el código). El texto se normaliza (sin tildes, sin palabras vacías), se extrae el monto (admite sufijos como *k* o *m*) y se busca, por similitud de palabras, si nombra un activo concreto, un sector o una industria. Si no lo encuentra en el catálogo, consulta en vivo a Yahoo Finance. El resultado es `INTENT_ACTIVO`, `INTENT_SECTORIAL` o `INTENT_MACRO`; si no se reconoce nada, se responde 400 pidiendo reformular (RF-20).
2. **Contexto macro.** Se obtiene el régimen de mercado: volatilidad (VIX) y tasa del Tesoro a 10 años desde FRED, desempeño sectorial desde FMP y mercado cripto desde CoinGecko. Cada fuente falla de forma aislada sin detener las demás.
3. **Datos por activo.** Se piden velas diarias a Yahoo Finance y, si falla, a Polygon. La limpieza descarta series con menos de 30 observaciones (RF-06). Si ningún activo tiene datos suficientes, se responde 503.
4. **Análisis cualitativo.** Para cada activo se puntúa el tono de los titulares recientes (Yahoo Finance y, si hay llave, Finnhub), el consenso de precio objetivo de los analistas (FMP) y el sentimiento de *insiders* (Finnhub). Todo se resume en un puntaje entre −1 y 1.
5. **Modelos.** Galformer proyecta la trayectoria del precio a *h* días (usa el modelo del activo si existe, o el modelo global) y MASTER aporta una dirección basada en factores alfa de Qlib (RF-07, RF-08). Los pesos entrenados se cargan desde los checkpoints `.pt`.
6. **Combinación.** El retorno que se evalúa mezcla las tres fuentes: 55 % Galformer, 25 % MASTER y 20 % cualitativo (sin señal cualitativa: 70 % Galformer y 30 % MASTER).
7. **Validación estadística.** El retorno combinado se compara con la distribución histórica escalada al mismo horizonte: `z = (r − media·h) / (desviación·√h)`. Si |z| > 1,96 (p < 0,05) la señal es BUY o SELL; en otro caso, o si la desviación es cero, es HOLD (RF-09 a RF-12).
8. **Riesgo y explicación.** Stop-loss y take-profit se calculan con el rango verdadero promedio (ATR: 1,5 veces para el stop y 2,5 para el objetivo). La explicación se redacta en lenguaje condicional e incluye el resumen cualitativo (RF-35, RF-40).
9. **Distribución del capital.** Con un solo activo el peso es 100 %. Con varios, cada activo recibe un peso proporcional a su convicción, que sube con BUY, baja con SELL y se ajusta por |z| y por el puntaje cualitativo. Los pesos siempre suman 100.
10. **Persistencia.** Cada resultado se inserta en MongoDB sin sobrescribir nada (RF-15, RF-16). Si Redis está habilitado, las señales significativas se publican en `market_signals` (RF-13).

El endpoint `POST /api/v1/models/train` ejecuta el mismo ciclo de datos sobre un universo de activos (indicado o descubierto automáticamente) y además entrena Galformer por activo, un Galformer global y MASTER con todos los activos juntos.

## 4. Seguridad

- **Contraseñas:** se guardan con PBKDF2-HMAC-SHA256 (nunca en texto plano).
- **Sesión:** el login emite un JWT firmado con HS256. El claim `sub` es el UUID del usuario y el token expira en `JWT_ACCESS_TOKEN_EXPIRATION` segundos (3600 por defecto). El frontend lo guarda en el navegador, así que la sesión sobrevive a recargar la página.
- **Rutas:** `POST /api/v1/users`, `POST /api/v1/auth/login` y `GET /health` son públicas; el portafolio y `/api/v1/auth/me` exigen `Authorization: Bearer <token>`. Los endpoints del servicio Python no requieren sesión.
- **Fuerza bruta:** tras 5 intentos fallidos seguidos la cuenta queda bloqueada 15 minutos y se responde 429 con `Retry-After` (RNF-26). El contador vive en memoria; con varias réplicas debería pasar a Redis.
- **Mensajes genéricos:** un login fallido no revela si el correo existe.
- **Aislamiento de datos:** las operaciones de portafolio siempre filtran por el usuario del token, de modo que nadie puede leer ni modificar el portafolio de otro.
- **Superficie expuesta:** PostgreSQL y MongoDB no publican puertos hacia el equipo anfitrión; solo son accesibles desde la red interna `mps_network`.
- **Secretos:** contraseñas, secreto JWT y llaves de API viven en `Code/.env`, que está en `.gitignore`. Solo se versiona `.env.example`.
- **CORS:** ambos servicios aceptan cualquier origen para facilitar el desarrollo. En un despliegue real conviene restringirlo al dominio del frontend.

## 5. Modelo de datos

### 5.1 PostgreSQL (servicio Java)

El esquema y el catálogo inicial están versionados en `Code/db/postgres/init/` y se aplican automáticamente la primera vez que arranca el contenedor.

```mermaid
erDiagram
    USER ||--o{ USER_CONFIGURATION : sigue
    ASSET ||--o{ USER_CONFIGURATION : "es seguido en"
    USER ||--o{ ALERT_HISTORY : recibe
    ASSET ||--o{ ALERT_HISTORY : genera
    USER {
        uuid id PK
        varchar email UK
        varchar password_hash
        timestamptz created_at
    }
    ASSET {
        varchar ticker PK
        varchar name
        varchar sector
        boolean is_active
    }
    USER_CONFIGURATION {
        uuid id PK
        uuid user_id FK
        varchar target_ticker FK
        boolean alerts_enabled
        timestamptz created_at
    }
    ALERT_HISTORY {
        uuid id PK
        uuid user_id FK
        varchar ticker FK
        numeric price
        varchar signal
        timestamptz triggered_at
    }
```

- `user`: cuentas registradas. Como `user` es palabra reservada en PostgreSQL, la tabla va entre comillas.
- `asset`: catálogo de activos. `02_seed.sql` carga 21 activos iniciales (Apple, Microsoft, NVIDIA, Bitcoin, Exxon, JPMorgan, ETFs como VOO y GLD, índices S&P 500 y NASDAQ, entre otros). Si un usuario guarda un activo que no está, se agrega al catálogo.
- `user_configuration`: qué activos sigue cada usuario y si quiere alertas. Un usuario no puede seguir dos veces el mismo activo (restricción `UNIQUE (user_id, target_ticker)`). Borrar una cuenta borra sus filas en cascada.
- `alert_history`: alertas disparadas por señales (UC-10). La tabla existe, pero aún no tiene endpoints.

El diagrama original está en [Docs/Requerimentos/MER](../Requerimentos/MER).

### 5.2 MongoDB (servicio Python)

Base `mps_market_db`, colecciones de solo inserción con validación de esquema (`init_mongo.py`):

| Colección | Contenido | Índice |
|---|---|---|
| `market_ticks_and_features` | Por cada análisis: precio y volumen, factores Qlib, inferencia MASTER (tendencia), inferencia Galformer (precios proyectados) y validación estadística (`z_score`, `p_value`, `is_significant`, `final_signal`) | `ticker` + `timestamp` descendente |
| `INTENT_PREDICTION_LOG` | Cada consulta del usuario: texto original, intención clasificada, monto, sector o ticker detectado, tiempo de ejecución | `timestamp` descendente |

### 5.3 Checkpoints de los modelos

Los pesos entrenados (`master_global.pt`, `galformer_global.pt` y `galformer_<ticker>.pt`) se guardan en el volumen `ml_checkpoints`, y los datos en formato Qlib en `qlib_data`. Ambos se conservan al reiniciar los contenedores.

### 5.4 Redis (opcional)

Canal Pub/Sub `market_signals`. Cada mensaje es un JSON con `ticker`, `price`, `signal` y `p_value`, y solo se publica cuando la señal es significativa y `REDIS_ENABLED=true`.

## 6. Despliegue

`Code/docker-compose.yml` levanta los contenedores en la red `mps_network`. El orden de arranque está controlado por *healthchecks*: el frontend solo inicia cuando Java y Python responden.

| Contenedor | Imagen | Puerto en el equipo | Depende de | Volúmenes |
|---|---|---|---|---|
| `mps_postgres` | `postgres:16-alpine` | ninguno (solo red interna) | — | `postgres_data` |
| `mps_mongodb` | `mongo:7.0` | ninguno (solo red interna) | — | `mongo_data` |
| `mps_java_service` | Build de `src/java` (JDK 21 para compilar, JRE 21 para ejecutar, usuario sin privilegios) | 8080 | PostgreSQL | — |
| `mps_python_service` | Build de `src/python` (Python 3.11 y PyTorch CPU) | 8000 | MongoDB | `ml_checkpoints`, `qlib_data` |
| `mps_frontend_service` | Build de `src/frontend` (`nginx:1.27-alpine`) | 3000 | Java y Python | — |
| `mps_redis` (perfil `redis`) | `redis:7.2-alpine` | 6379 | — | `redis_data` |

Rutas que el proxy Nginx reenvía:

| Ruta pública (`:3000`) | Destino |
|---|---|
| `/api/v1/predict/...`, `/api/v1/models/...` | `python-service:8000` |
| `/api/v1/python-health` | `python-service:8000/health` |
| `/api/v1/auth/...`, `/api/v1/users`, `/api/v1/portfolio...` | `java-service:8080` |
| `/api/v1/java-health` | `java-service:8080/health` |
| `/healthz` | Respuesta propia de Nginx |
| Cualquier otra | Archivos de la aplicación web |

## 7. Estado actual y trabajo pendiente

| Funcionalidad | Estado |
|---|---|
| Registro y login con JWT (UC-09a) | Listo |
| Ver, agregar y eliminar activos del portafolio (UC-09b) | Listo |
| Consejero IA: clasificación con catálogo dinámico, modelos, análisis cualitativo y Z-test (UC-01 a UC-07) | Listo |
| Entrenamiento de modelos y estado de checkpoints | Listo |
| Hub Educativo (UC-08) | Listo en el frontend |
| Frontend completo con rutas públicas y protegidas | Listo |
| Historial de alertas (UC-10) y limpiar notificaciones | Pendiente: tabla creada, faltan endpoints (el frontend tiene marcadores `TODO`) |
| Actualizar perfil de usuario | Pendiente: falta endpoint |
| Difusión de señales por Redis y su consumo desde Java | Implementado del lado Python, apagado por defecto |

Puntos técnicos a mejorar:

- `hibernate.hbm2ddl.auto=update` deja que Hibernate modifique el esquema al arrancar. Como el esquema ya está versionado en `db/postgres/init`, conviene cambiarlo a `none` o `validate`.
- El contador de intentos de login vive en memoria; si el servicio Java se replica, debería moverse a Redis.
- CORS abierto a cualquier origen en ambos servicios.
- `infrastructure/api/main.py` es una segunda aplicación FastAPI más antigua; la aplicación vigente es `domain/services/main.py`.
