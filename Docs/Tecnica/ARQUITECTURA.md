# Arquitectura del sistema

Este documento describe cómo está construido Market Prediction System (MPS): qué componentes tiene, cómo se comunican, cómo se organiza el código por dentro y dónde se guarda cada dato. Los requerimientos que motivan estas decisiones están en el [Entregable 1](../Requerimentos/Entregable_1.pdf).

## 1. Vista general

```mermaid
flowchart TB
    subgraph Cliente
        FE[Frontend web<br/>Nginx :3000]
    end
    subgraph "Servicio de usuarios (Java)"
        J[Micronaut :8080]
    end
    subgraph "Servicio analítico (Python)"
        P[FastAPI :8000]
        ML[Modelos<br/>Qlib + MASTER + Galformer]
        Z[Validador Z-test<br/>α = 0,05]
    end
    PG[(PostgreSQL<br/>AWS RDS)]
    MG[(MongoDB)]
    RD{{Redis Pub/Sub<br/>market_signals}}
    EXT[Proveedores de datos<br/>Yahoo Finance, Polygon, FMP,<br/>FRED, Finnhub, CoinGecko]

    FE -- "JWT: login, registro, portafolio" --> J
    FE -- "intención en lenguaje natural" --> P
    J --> PG
    P --> EXT
    P --> ML --> Z
    Z -- "documento por tick" --> MG
    Z -- "solo señales significativas" --> RD
    RD -. "alertas al usuario" .-> J
```

El sistema está dividido en dos servicios independientes que se despliegan como contenedores Docker:

- **Servicio de usuarios (Java / Micronaut).** Maneja todo lo que tiene que ver con la cuenta: registro, inicio de sesión con JWT, activos que sigue cada usuario e historial de alertas. Guarda sus datos en PostgreSQL.
- **Servicio analítico (Python / FastAPI).** Recibe la intención del usuario, descarga datos de mercado, los limpia, ejecuta los modelos, valida estadísticamente la señal y arma la recomendación. Guarda cada resultado en MongoDB y publica las señales significativas en Redis.

Separarlos permite usar el mejor ecosistema para cada tarea (Python para aprendizaje automático, Java para un backend transaccional con seguridad) y escalar o reiniciar uno sin afectar al otro. Redis desacopla la generación de señales de su consumo: si Redis no está disponible, el servicio analítico registra el fallo y sigue funcionando (RF-14, RNF-09).

## 2. Arquitectura hexagonal

Ambos servicios aplican el patrón **puertos y adaptadores**. El dominio está en el centro y no conoce frameworks, bases de datos ni APIs externas; se comunica con el exterior a través de interfaces (puertos) que implementan los adaptadores.

```mermaid
flowchart LR
    subgraph Adaptadores de entrada
        REST[Controladores REST]
    end
    subgraph Núcleo
        UC[Puertos de entrada<br/>casos de uso]
        S[Servicios de aplicación]
        D[Modelo de dominio<br/>y excepciones]
        PO[Puertos de salida]
    end
    subgraph Adaptadores de salida
        DB[Persistencia JPA]
        SEC[JWT y PBKDF2]
        MEM[Contador de intentos]
    end
    REST --> UC --> S --> D
    S --> PO
    PO -.implementa.- DB
    PO -.implementa.- SEC
    PO -.implementa.- MEM
```

### Servicio Java (`Code/src/java/src/main/java/com/mps`)

| Capa | Paquete | Contenido |
|---|---|---|
| Dominio | `domain/model` | `User` (valida correo y longitud), `AuthToken`, `AuthenticatedSession` |
| Dominio | `domain/exception` | `InvalidCredentialsException`, `TooManyLoginAttemptsException`, `UserAlreadyExistsException`, `InvalidUserDataException` |
| Puertos de entrada | `domain/ports/inbound` | `LoginUserUseCase`, `RegisterUserUseCase` y sus comandos |
| Puertos de salida | `domain/ports/outbound` | `UserRepositoryPort`, `PasswordEncoderPort`, `TokenProviderPort`, `LoginAttemptPort` |
| Aplicación | `application/service` | `LoginUserService`, `RegisterUserService` |
| Adaptadores de entrada | `infrastructure/adapters/inbound/rest` | `AuthController`, `UserController`, `InvestmentController` y DTOs |
| Adaptadores de salida | `infrastructure/adapters/outbound/persistence` | Entidades JPA, repositorios Micronaut Data, `PostgresUserRepositoryAdapter` |
| Adaptadores de salida | `infrastructure/adapters/outbound/security` | `MicronautJwtTokenProviderAdapter`, `PBKDF2PasswordEncoderAdapter`, `InMemoryLoginAttemptAdapter` |
| Configuración | `infrastructure/configuration` | `BeanConfiguration`: conecta puertos con adaptadores |

Gracias a esta separación, las pruebas de los servicios de aplicación usan dobles en memoria y no necesitan una base de datos real.

### Servicio Python (`Code/src/python`)

| Capa | Carpeta | Contenido |
|---|---|---|
| Dominio | `domain/models/market.py` | Modelos Pydantic: `MarketTickDocument`, `MarketSignalPayload`, `IntentPredictionLog`, `SignalType`, `IntentType` |
| Servicios de dominio | `domain/services/data_cleaning` | Adquisición OHLCV y limpieza (mínimo 30 observaciones, detección de varianza nula) |
| Servicios de dominio | `domain/services/models_training` | Entrenamiento de Galformer, MASTER y factores alfa de Qlib; checkpoints en `checkpoints/` |
| Servicios de dominio | `domain/services/inference` | `SignalGenerationEngine`, `StatisticalValidator` (Z-test), `RiskManagementService` (stop-loss / take-profit con ATR) |
| Servicios de dominio | `domain/services/data_binarization` | Volcado a formato binario de Qlib y serialización de tensores |
| Adaptadores de salida | `domain/services/storage` | `MongoMarketRepository`, `RedisSignalPublisher`, `init_mongo.py` |
| Adaptadores de entrada | `domain/services/main.py` | Aplicación FastAPI con los endpoints de predicción y entrenamiento |
| Adaptadores de salida | `infrastructure/api/routers` | Clientes de Yahoo Finance, Polygon, FMP, FRED, Finnhub y CoinGecko |

## 3. Flujo de una predicción

Así se atiende la consulta *"Invertir 20000 en tecnología"* (UC-01 y UC-02):

```mermaid
sequenceDiagram
    actor U as Usuario
    participant FE as Frontend
    participant P as FastAPI
    participant EXT as Yahoo / Polygon
    participant ML as Modelos
    participant Z as Z-test
    participant M as MongoDB
    participant R as Redis

    U->>FE: escribe la intención
    FE->>P: POST /api/v1/predict/intent
    P->>P: clasifica: MACRO, SECTORIAL o ACTIVO
    loop por cada activo del universo
        P->>EXT: velas OHLCV de 6 meses
        P->>P: limpieza y validación
        P->>ML: factores Qlib, MASTER, Galformer
        ML-->>P: retorno proyectado
        P->>Z: compara con la distribución histórica
        Z-->>P: z, p-value, BUY / SELL / HOLD
        P->>M: inserta documento del tick
        opt señal significativa (p < 0,05)
            P->>R: publica en market_signals
        end
        P->>P: stop-loss y take-profit
    end
    P->>M: registra la intención
    P-->>FE: recomendaciones, pesos y aviso legal
```

1. **Clasificación de la intención.** Se extrae el monto y se detecta si el texto nombra un activo (por ejemplo Apple → `AAPL`), un sector (tecnología, energía, finanzas, salud, consumo) o una intención general (*invertir*, *diversificar*). Si no se reconoce nada, se responde 400 pidiendo reformular (RF-20).
2. **Universo de activos.** Un activo concreto se analiza solo; un sector o una intención general se reparten entre varios activos con pesos iguales.
3. **Datos.** Se piden velas diarias a Yahoo Finance y, si falla, a Polygon. La limpieza descarta series con menos de 30 observaciones (RF-06).
4. **Modelos.** Qlib calcula factores alfa; MASTER modela la tendencia entre activos y sectores (RF-07) y Galformer proyecta la trayectoria del precio de un activo (RF-08).
5. **Validación estadística.** El retorno proyectado se compara con la media y desviación histórica: `z = (r_proyectado − media) / desviación`. Si |z| > 1,96 (p < 0,05) la señal es BUY o SELL; en otro caso, o si la desviación es cero, es HOLD (RF-09 a RF-12).
6. **Riesgo.** Se calculan stop-loss y take-profit a partir del rango verdadero promedio (ATR) y se redacta la explicación en lenguaje condicional (RF-35, RF-40).
7. **Persistencia y difusión.** Cada resultado se inserta en MongoDB sin sobrescribir nada (RF-15, RF-16) y las señales significativas se publican en Redis (RF-13).

El endpoint `POST /api/v1/models/train` ejecuta el mismo ciclo de datos y además reentrena Galformer por activo y MASTER con todos los activos juntos.

## 4. Seguridad

- **Contraseñas:** se guardan con PBKDF2 (nunca en texto plano).
- **Sesión:** el login emite un JWT firmado con HS256. El claim `sub` es el UUID del usuario y el token expira en `JWT_ACCESS_TOKEN_EXPIRATION` segundos (3600 por defecto).
- **Rutas:** `POST /api/v1/users` y `POST /api/v1/auth/login` son públicas; el resto exige `Authorization: Bearer <token>`.
- **Fuerza bruta:** tras 5 intentos fallidos seguidos la cuenta queda bloqueada 15 minutos y se responde 429 con `Retry-After` (RNF-26). El contador vive en memoria; con varias réplicas debería pasar a Redis.
- **Mensajes genéricos:** un login fallido no revela si el correo existe.
- **Aislamiento de datos:** las operaciones de portafolio siempre filtran por el usuario del token, de modo que nadie puede leer ni borrar el portafolio de otro.
- **Secretos:** credenciales, llaves de API y certificados viven en `Code/.env` y en archivos `.pem`, que están en `.gitignore`. Solo se versiona `.env.example`.
- **Base de datos:** la conexión a AWS RDS usa TLS con verificación del certificado (`sslmode=verify-full` y `global-bundle.pem`).

## 5. Modelo de datos

### 5.1 PostgreSQL (servicio Java)

```mermaid
erDiagram
    USER ||--o{ USER_CONFIGURATION : sigue
    ASSET ||--o{ USER_CONFIGURATION : "es seguido en"
    USER ||--o{ ALERT_HISTORY : recibe
    USER {
        uuid id PK
        varchar email UK
        varchar password_hash
        timestamp created_at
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
        timestamp created_at
    }
    ALERT_HISTORY {
        uuid id PK
        uuid user_id FK
        varchar ticker
        numeric price
        varchar signal
        timestamp triggered_at
    }
```

- `user`: cuentas registradas. Como `user` es palabra reservada en PostgreSQL, la entidad usa el nombre entre comillas.
- `asset`: catálogo de activos que el sistema puede analizar.
- `user_configuration`: qué activos sigue cada usuario y si quiere alertas. Es la tabla que lee y modifica el endpoint `/api/v1/portfolio`. Borrar una fila deja de seguir el activo sin tocar el catálogo.
- `alert_history`: alertas disparadas por señales (UC-10).

El diagrama original está en [Docs/Requerimentos/MER](../Requerimentos/MER).

### 5.2 MongoDB (servicio Python)

Base `mps_market_db`, colecciones de solo inserción con validación de esquema (`init_mongo.py`):

| Colección | Contenido | Índice |
|---|---|---|
| `market_ticks_and_features` | Por cada análisis: precio y volumen, factores Qlib, inferencia MASTER (tendencia), inferencia Galformer (precios proyectados) y validación estadística (`z_score`, `p_value`, `is_significant`, `final_signal`) | `ticker` + `timestamp` descendente |
| `INTENT_PREDICTION_LOG` | Cada consulta del usuario: texto original, intención clasificada, monto, sector o ticker detectado, tiempo de ejecución | `timestamp` descendente |

### 5.3 Redis

Canal Pub/Sub `market_signals`. Cada mensaje es un JSON con `ticker`, `price`, `signal` y `p_value`, y solo se publica cuando la señal es significativa.

## 6. Despliegue

`Code/docker-compose.yml` levanta cuatro contenedores en la red `mps_network`:

| Contenedor | Imagen | Puerto | Depende de |
|---|---|---|---|
| `mps_redis` | `redis:7.2-alpine` (con persistencia AOF) | 6379 | — |
| `mps_mongodb` | `mongo:7.0` | 27017 | — |
| `mps_java_service` | Build de `src/java` (JDK 21 para compilar, JRE 21 para ejecutar, usuario sin privilegios) | 8080 | Redis |
| `mps_python_service` | Build de `src/python` (Python 3.11 y PyTorch CPU) | 8000 | Redis y MongoDB |

PostgreSQL no se levanta en local: el servicio Java se conecta a la instancia de AWS RDS configurada en `.env`. Redis y MongoDB guardan sus datos en volúmenes Docker (`redis_data`, `mongo_data`), así que sobreviven a un reinicio.

## 7. Estado actual y trabajo pendiente

| Funcionalidad | Estado |
|---|---|
| Registro y login con JWT (UC-09a) | En `main` |
| Ver portafolio `GET /api/v1/portfolio` | En `main` |
| Eliminar activo del portafolio `DELETE /api/v1/portfolio/{ticker}` | En `main` |
| Pipeline de datos, modelos y Z-test, `POST /api/v1/predict/intent` y `POST /api/v1/models/train` | En `main` |
| Frontend web | Rama `feat/frontend`, pendiente de unir |
| Clasificador de intenciones dedicado (`POST /api/v1/intent/classify`) | Rama `feat/intent-classification`, pendiente de unir |
| Configurar alertas (UC-09b) e historial de alertas (UC-10) | Pendiente |
| Consumo de `market_signals` desde el servicio Java | Pendiente |

Puntos técnicos a resolver:

- `main.py` importa con el prefijo `Code.src.python...`, mientras que la imagen Docker usa `PYTHONPATH=/app`; hay que unificar las importaciones para que el contenedor arranque sin ajustes.
- `infrastructure/api/main.py` es una segunda aplicación FastAPI más antigua; la aplicación vigente es `domain/services/main.py`.
- `hibernate.hbm2ddl.auto=update` modifica el esquema de la base compartida al arrancar; para producción conviene `none` o `validate` y manejar el esquema con scripts.
