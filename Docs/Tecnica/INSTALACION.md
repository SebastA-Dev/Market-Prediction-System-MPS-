# Instalación y ejecución

Esta guía explica cómo preparar el entorno, levantar el sistema y ejecutar las pruebas. Los comandos están escritos para **Windows PowerShell**; en Linux o macOS funcionan igual cambiando `Copy-Item` por `cp` y `.\mvnw.bat` por `./mvnw`.

## 1. Requisitos

| Herramienta | Versión | Para qué |
|---|---|---|
| Git | Cualquiera reciente | Clonar el repositorio |
| Docker Desktop | Con Docker Compose v2 | Levantar todo el sistema con un comando |
| Java (JDK) | 21 | Solo si ejecutas o pruebas el servicio Java sin Docker |
| Python | 3.11 o superior | Solo si ejecutas el servicio Python sin Docker |

Además necesitas acceso a la base PostgreSQL en AWS RDS: el *endpoint*, el usuario, la contraseña y que el grupo de seguridad de RDS permita conexiones al puerto 5432 desde tu IP. Pide estos datos al administrador de la base; **nunca** los subas al repositorio.

## 2. Clonar el repositorio

```powershell
git clone https://github.com/SebastA-Dev/Market-Prediction-System-MPS-.git
cd Market-Prediction-System-MPS-\Code
```

## 3. Configurar variables de entorno

Copia la plantilla y edítala:

```powershell
Copy-Item .env.example .env
notepad .env
```

| Variable | Descripción | Ejemplo |
|---|---|---|
| `DB_HOST` | Endpoint de AWS RDS | `mi-base.xxxx.us-east-1.rds.amazonaws.com` |
| `DB_PORT` | Puerto de PostgreSQL | `5432` |
| `DB_NAME` | Nombre de la base | `mps_db` |
| `JDBC_USER` / `JDBC_PASSWORD` | Credenciales de la base | — |
| `DB_SSL_MODE` | Modo TLS | `verify-full` |
| `DB_SSL_ROOT_CERT` | Ruta al certificado de AWS | `./global-bundle.pem` |
| `JDBC_URL` | Opcional: URL completa; si se omite se arma con las anteriores | — |
| `DATASOURCES_DEFAULT_MAXIMUM_POOL_SIZE` | Conexiones máximas del pool | `20` |
| `DATASOURCES_DEFAULT_CONNECTION_TIMEOUT` | Tiempo de espera del pool | `250` |
| `JWT_GENERATOR_SIGNATURE_SECRET` | Clave para firmar tokens, mínimo 32 caracteres aleatorios | — |
| `JWT_ACCESS_TOKEN_EXPIRATION` | Vida del token en segundos | `3600` |
| `REDIS_HOST` / `REDIS_PORT` | Redis: `redis` dentro de Docker, `localhost` fuera | `redis` / `6379` |
| `MONGO_URI` / `MONGO_DB` | MongoDB: `mongodb://mongodb:27017` dentro de Docker | `mps_market_db` |
| `COINGECKO_APIKEY`, `FINNHUB_APIKEY`, `FMP_APIKEY`, `FRED_APIKEY`, `POLYGON_APIKEY` | Llaves de los proveedores de datos; Yahoo Finance no necesita | — |

> El valor de `JWT_GENERATOR_SIGNATURE_SECRET` que trae la plantilla es solo para desarrollo. Cámbialo en cualquier entorno compartido.

### Certificado de AWS RDS

La conexión a RDS verifica el certificado del servidor. Descarga el paquete de certificados de AWS y guárdalo como `Code\global-bundle.pem`:

```powershell
Invoke-WebRequest https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem -OutFile global-bundle.pem
```

Los archivos `.pem` y `.env` están en `.gitignore`, así que Git no los subirá.

## 4. Levantar todo con Docker

Desde la carpeta `Code`:

```powershell
docker compose up --build
```

La primera vez tarda varios minutos porque descarga imágenes, dependencias de Maven y PyTorch. Cuando termine:

| Servicio | Dirección |
|---|---|
| API de usuarios (Java) | <http://localhost:8080> |
| API analítica (Python) | <http://localhost:8000/docs> |
| Redis | `localhost:6379` |
| MongoDB | `localhost:27017` |

Comandos útiles:

```powershell
docker compose ps                      # estado de los contenedores
docker compose logs -f java-service    # ver logs de un servicio
docker compose down                    # detener (los datos de Redis y Mongo se conservan)
docker compose down -v                 # detener y borrar también los volúmenes
```

Comprobación rápida:

```powershell
Invoke-RestMethod http://localhost:8000/health
```

## 5. Ejecutar sin Docker (desarrollo)

### Redis y MongoDB

Lo más sencillo es levantar solo la infraestructura con Docker:

```powershell
docker compose up -d redis mongodb
```

Y en `.env` cambiar `REDIS_HOST=localhost` y `MONGO_URI=mongodb://localhost:27017`.

### Servicio Java

```powershell
cd src\java
.\mvnw.bat mn:run
```

La aplicación lee `Code\.env` al arrancar, así que no hace falta exportar las variables a mano.

### Servicio Python

```powershell
cd src\python
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.services.txt
```

El código importa sus módulos con el prefijo `Code.src.python`, por lo que el servidor se inicia **desde la raíz del repositorio**:

```powershell
cd ..\..\..
uvicorn Code.src.python.domain.services.main:app --reload --port 8000
```

Para crear las colecciones de MongoDB con su validación de esquema e índices:

```powershell
python -m Code.src.python.domain.services.storage.init_mongo
```

## 6. Pruebas

### Servicio Java

Las pruebas usan una base H2 en memoria (`src/test/resources/application-test.properties`), así que no necesitan AWS ni Docker:

```powershell
cd Code\src\java
.\mvnw.bat test
```

Cubren el dominio (`UserTest`), los servicios de aplicación (`LoginUserServiceTest`, `RegisterUserServiceTest`), el contador de intentos (`InMemoryLoginAttemptAdapterTest`) y los controladores REST (`AuthControllerTest`, `UserControllerTest`, `InvestmentControllerTest`).

Para correr una sola clase:

```powershell
.\mvnw.bat test -Dtest=InvestmentControllerTest
```

## 7. Flujo de trabajo con Git

El equipo trabaja con una rama por funcionalidad y pull requests hacia `main`:

```powershell
git checkout main
git pull
git checkout -b feat/nombre-de-la-funcionalidad
# ... cambios ...
git add .
git commit -m "feat: descripción corta del cambio"
git push -u origin feat/nombre-de-la-funcionalidad
```

Luego se abre el pull request en GitHub y otro integrante lo revisa antes de unirlo. Antes de hacer `git add .` revisa con `git status` que no aparezcan `.env` ni archivos `.pem`.

## 8. Problemas comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| El servicio Java se queda esperando y falla con *connection timed out* | El grupo de seguridad de RDS no permite tu IP | Pide que agreguen tu IP pública a la regla de entrada del puerto 5432 |
| Error de certificado o `sslrootcert` al conectar | Falta `global-bundle.pem` o la ruta es incorrecta | Descárgalo (sección 3) y revisa `DB_SSL_ROOT_CERT` |
| `401 Unauthorized` en `/api/v1/portfolio` | Falta el token, está mal copiado o venció | Vuelve a iniciar sesión y envía `Authorization: Bearer <token>` |
| `429 Too Many Requests` en el login | 5 intentos fallidos seguidos | Espera los segundos que indica `Retry-After` (hasta 15 minutos) |
| `ModuleNotFoundError: No module named 'Code'` | Uvicorn se ejecutó desde otra carpeta | Ejecútalo desde la raíz del repositorio (sección 5) |
| El contenedor Python se reinicia al arrancar | Las importaciones `Code.src.python...` no coinciden con `PYTHONPATH=/app` de la imagen | Problema conocido; mientras se corrige, ejecuta el servicio Python sin Docker |
| `.\mvnw.bat` no se reconoce o no encuentra Java | JDK 21 no instalado o `JAVA_HOME` sin configurar | Instala el JDK 21 y abre una terminal nueva |
| Redis o Mongo rechazan la conexión fuera de Docker | `.env` sigue apuntando a `redis` o `mongodb` | Usa `localhost` en `REDIS_HOST` y `MONGO_URI` |
