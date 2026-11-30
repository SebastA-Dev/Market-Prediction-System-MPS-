# Instalación y ejecución

Esta guía explica cómo preparar el entorno, levantar el sistema, entrenar los modelos y ejecutar las pruebas. Los comandos están escritos para **Windows PowerShell**; en Linux o macOS funcionan igual cambiando `Copy-Item` por `cp` y `.\mvnw.bat` por `./mvnw`.

Para una demostración guiada de la aplicación, consulta también [Code/README.md](../../Code/README.md).

## 1. Requisitos

| Herramienta | Versión | Para qué |
|---|---|---|
| Git | Cualquiera reciente | Clonar el repositorio |
| Docker Desktop | Con Docker Compose v2, encendido | Levantar todo el sistema |
| Java (JDK) | 21 | Solo para correr las pruebas o el servicio Java sin Docker |
| Python | 3.11 o superior | Solo para correr el servicio Python sin Docker |

También deben estar libres los puertos **3000**, **8080** y **8000** del equipo. No se necesita ninguna base de datos externa: PostgreSQL y MongoDB corren en contenedores.

## 2. Clonar el repositorio

```powershell
git clone https://github.com/SebastA-Dev/Market-Prediction-System-MPS-.git
cd Market-Prediction-System-MPS-\Code
```

## 3. Configurar variables de entorno

Copia la plantilla:

```powershell
Copy-Item .env.example .env
```

Los valores por defecto sirven para correr todo en local. Solo hace falta editarlo (`notepad .env`) si quieres cambiar contraseñas o agregar llaves de API.

| Variable | Descripción | Valor por defecto |
|---|---|---|
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Base, usuario y contraseña del PostgreSQL local | `mps_db`, `mps_user`, `mps_local_password` |
| `POSTGRES_PORT` | Puerto si decides exponer PostgreSQL (ver sección 6) | `5432` |
| `DATASOURCES_DEFAULT_MAXIMUM_POOL_SIZE` | Conexiones máximas del pool | `20` |
| `DATASOURCES_DEFAULT_CONNECTION_TIMEOUT` | Tiempo de espera del pool | `250` |
| `JWT_GENERATOR_SIGNATURE_SECRET` | Clave para firmar tokens, mínimo 32 caracteres aleatorios | Valor de desarrollo |
| `JWT_ACCESS_TOKEN_EXPIRATION` | Vida del token en segundos | `3600` |
| `REDIS_ENABLED` | Activa la publicación de señales en Redis | `false` |
| `MONGO_DB` / `MONGO_URI` | Base y dirección de MongoDB | `mps_market_db` / `mongodb://mongodb:27017` |
| `COINGECKO_APIKEY`, `FINNHUB_APIKEY`, `FMP_APIKEY`, `FRED_APIKEY`, `POLYGON_APIKEY` | Llaves de los proveedores de datos | Vacías |
| `FRONTEND_PORT` | Puerto de la aplicación web | `3000` |

Sobre las llaves de API: el sistema funciona con Yahoo Finance, que no necesita llave. Las demás enriquecen el resultado (catálogo de sectores y descubrimiento de activos con FMP, contexto macro con FRED, noticias con Finnhub, respaldo de precios con Polygon) y cada una puede faltar sin que el sistema falle.

> El valor de `JWT_GENERATOR_SIGNATURE_SECRET` que trae la plantilla es solo para desarrollo. Cámbialo en cualquier entorno compartido. El archivo `.env` está en `.gitignore` y nunca debe subirse al repositorio.

## 4. Levantar todo con Docker

Desde la carpeta `Code`:

```powershell
docker compose up -d --build
docker compose ps
```

La primera vez tarda varios minutos porque descarga imágenes, dependencias de Maven y PyTorch. Espera a que los cinco contenedores aparezcan como `healthy`. En el primer arranque PostgreSQL crea las tablas y carga el catálogo de activos automáticamente.

| Servicio | Dirección |
|---|---|
| Aplicación web | <http://localhost:3000> |
| API de usuarios (Java) | <http://localhost:8080> |
| API analítica (Python) | <http://localhost:8000/docs> |

Comprobación rápida:

```powershell
Invoke-RestMethod http://localhost:3000/healthz
Invoke-RestMethod http://localhost:3000/api/v1/java-health
Invoke-RestMethod http://localhost:3000/api/v1/python-health
```

Comandos útiles:

```powershell
docker compose logs -f python-service   # ver logs de un servicio
docker compose restart java-service     # reiniciar un servicio
docker compose down                     # detener (se conservan usuarios, portafolios y modelos)
docker compose down -v                  # detener y borrar todos los datos (reinicio desde cero)
```

### Redis (opcional)

Redis no se levanta por defecto. Para activarlo, cambia `REDIS_ENABLED: "false"` a `"true"` en el servicio `python-service` de `docker-compose.yml`, agrega `REDIS_HOST: redis` en ese mismo bloque y arranca con el perfil:

```powershell
docker compose --profile redis up -d --build
```

## 5. Entrenar los modelos

Sin entrenar, el sistema responde igual, pero las predicciones de MASTER y Galformer no usan pesos aprendidos. Para entrenarlos:

```powershell
# Estado actual
Invoke-RestMethod http://localhost:3000/api/v1/models/status

# Entrenamiento (puede tardar varios minutos)
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/v1/models/train" `
  -ContentType "application/json" `
  -Body '{"tickers":["AAPL","MSFT","NVDA","BTC-USD"],"range_str":"6mo","epochs":3}'
```

Cuando `ready_for_trained_inference` sea `true` en `models/status`, las consultas del Consejero IA cargan los pesos entrenados. Los checkpoints quedan en el volumen `ml_checkpoints` y se conservan al reiniciar.

## 6. Ver las bases de datos

```powershell
# Tablas y catálogo en PostgreSQL
docker exec mps_postgres psql -U mps_user -d mps_db -c "\dt"
docker exec mps_postgres psql -U mps_user -d mps_db -c "SELECT ticker, name, sector FROM asset;"

# Documentos en MongoDB
docker exec mps_mongodb mongosh mps_market_db --quiet --eval "db.market_ticks_and_features.countDocuments()"
docker exec mps_mongodb mongosh mps_market_db --quiet --eval "db.INTENT_PREDICTION_LOG.find().sort({timestamp:-1}).limit(3).toArray()"
```

PostgreSQL y MongoDB no publican puertos hacia el equipo, para no chocar con instalaciones locales. Si quieres conectarte con un cliente gráfico (pgAdmin, DBeaver, Compass) o correr el servicio Java fuera de Docker, quita el comentario de las líneas `ports:` del servicio en `docker-compose.yml` y vuelve a ejecutar `docker compose up -d`.

## 7. Ejecutar un servicio sin Docker (desarrollo)

Deja las bases corriendo en Docker y detén solo el servicio que vas a ejecutar a mano:

```powershell
docker compose up -d postgres mongodb
docker compose stop java-service        # o python-service
```

### Servicio Java

1. Expón el puerto de PostgreSQL (sección 6).
2. En `Code\.env`, quita el comentario de las líneas `DB_HOST=localhost`, `DB_PORT`, `DB_NAME`, `JDBC_USER`, `JDBC_PASSWORD` y `DB_SSL_MODE=disable`.
3. Arranca:

```powershell
cd src\java
.\mvnw.bat mn:run
```

La aplicación encuentra y lee `Code\.env` sola.

### Servicio Python

1. Expón el puerto de MongoDB (sección 6) y en `Code\.env` usa `MONGO_URI=mongodb://localhost:27017`.
2. Instala dependencias y arranca **desde la carpeta `src\python`**, porque los módulos se importan como `domain...` e `infrastructure...`:

```powershell
cd src\python
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.services.txt
uvicorn domain.services.main:app --reload --port 8000
```

El servicio busca y lee `Code\.env` solo al arrancar.

## 8. Pruebas

### Servicio Java

Las pruebas usan una base H2 en memoria (`src/test/resources/application-test.properties`), así que no necesitan Docker:

```powershell
cd Code\src\java
.\mvnw.bat test -B
```

Cubren el dominio (`UserTest`), los servicios de aplicación (`LoginUserServiceTest`, `RegisterUserServiceTest`), el contador de intentos (`InMemoryLoginAttemptAdapterTest`) y los controladores REST (`AuthControllerTest`, `UserControllerTest`, `InvestmentControllerTest`).

Para correr una sola clase:

```powershell
.\mvnw.bat test -Dtest=InvestmentControllerTest
```

### Frontend

Revisión de sintaxis de todos los archivos JavaScript (requiere Node.js):

```powershell
Get-ChildItem -Path Code\src\frontend\src -Recurse -Filter *.js | ForEach-Object { node --check $_.FullName }
```

## 9. Flujo de trabajo con Git

El equipo trabaja con una rama por funcionalidad y pull requests hacia `main`:

```powershell
git checkout main
git pull
git checkout -b feat/nombre-de-la-funcionalidad
# ... cambios ...
git status
git add <archivos>
git commit -m "feat: descripción corta del cambio"
git push -u origin feat/nombre-de-la-funcionalidad
```

Luego se abre el pull request en GitHub y otro integrante lo revisa antes de unirlo. Antes de hacer `git add` revisa con `git status` que no aparezca `.env`.

## 10. Problemas comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| `docker compose` falla con *port is already allocated* | Otro programa usa el puerto 3000, 8080 u 8000 | Cierra ese programa o cambia `FRONTEND_PORT` en `.env` |
| El frontend no arranca y `docker compose ps` lo muestra esperando | Java o Python todavía no están `healthy` | Espera; revisa `docker compose logs java-service` o `python-service` si tarda más de unos minutos |
| `java-health` responde 503 | El servicio Java no logra conectarse a PostgreSQL | Revisa `docker compose logs postgres`; si cambiaste la contraseña después del primer arranque, ejecuta `docker compose down -v` para recrear la base |
| Cambié `01_schema.sql` o `02_seed.sql` y no se aplica | Los scripts solo corren cuando el volumen está vacío | `docker compose down -v` y vuelve a levantar (borra los datos) |
| `401 Unauthorized` en el portafolio | Falta el token, está mal copiado o venció | Vuelve a iniciar sesión y envía `Authorization: Bearer <token>` |
| `429 Too Many Requests` en el login | 5 intentos fallidos seguidos | Espera los segundos que indica `Retry-After` (hasta 15 minutos) |
| El Consejero IA responde 400 | No se reconoció un monto, sector ni activo | Reformula, por ejemplo *"Invertir 5000 en tecnología"* o *"Analizar Apple"* |
| El Consejero IA responde 503 | Los proveedores de precios no respondieron | Intenta de nuevo en un momento; revisa la conexión a internet del equipo |
| `ModuleNotFoundError: No module named 'domain'` | Uvicorn se ejecutó desde otra carpeta | Ejecútalo desde `Code\src\python` (sección 7) |
| `.\mvnw.bat` no se reconoce o no encuentra Java | JDK 21 no instalado o `JAVA_HOME` sin configurar | Instala el JDK 21 y abre una terminal nueva |
