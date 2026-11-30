# MPS — Market Prediction System (Guía de Ejecución y Demostración)

Plataforma cuantitativa de inversión predictiva compuesta por:

- **`frontend-service` (Nginx + SPA ES Modules, `:3000`)**: Interfaz conversacional, enrutamiento con protección híbrida (`#/advisor` y `#/guide` públicas; `#/portfolio` y `#/profile` protegidas por JWT), sistema de alertas y proxy reverso hacia los backends.
- **`java-service` (Micronaut + Java 21, `:8080`)**: Registro de usuarios (`UUID v4` + `PBKDF2-HMAC-SHA256`), autenticación JWT, protección contra fuerza bruta y persistencia de portafolio en PostgreSQL.
- **`python-service` (FastAPI + PyTorch, `:8000`)**: Pipeline analítico (`Alpha Factors` + `MASTER` + `Galformer` + `Z-test`), entrenamiento de modelos y registro `append-only` en MongoDB.
- **`postgres` (`postgres:16-alpine`)**: Base de datos relacional local con esquema y catálogo inicial versionados en `Code/db/postgres/init/`. No expone el puerto `5432` al host para evitar colisiones locales; se comunica internamente por la red `mps_network`.
- **`mongodb` (`mongo:7.0`)**: Base de datos documental local (`mps_market_db`). Se comunica internamente por `mps_network`.

> **Nota sobre Redis:** El servicio `redis` se mantiene bajo el profile opcional `redis` (`REDIS_ENABLED=false` por defecto) y queda fuera del despliegue estándar de esta entrega.

---

## 1. Prerrequisitos

- **Docker Desktop** (con Docker Compose v2) en ejecución.
- Puertos locales disponibles en el host: `3000` (Frontend), `8080` (Java API) y `8000` (Python API).

---

## 2. Configuración del Entorno

1. Ubícate en la carpeta `Code/`:
   ```bash
   cd Code
   ```
2. Crea tu archivo `.env` a partir de la plantilla (este archivo está ignorado por `.gitignore` y nunca debe subirse al repositorio):
   - **PowerShell (Windows):**
     ```powershell
     Copy-Item .env.example .env
     ```
   - **Bash (Linux/macOS):**
     ```bash
     cp .env.example .env
     ```
3. Ajusta en `.env` las variables si deseas cambiar contraseñas locales, el secreto JWT (`JWT_GENERATOR_SIGNATURE_SECRET`, mínimo 32 caracteres) o agregar API keys opcionales de proveedores financieros (`POLYGON_APIKEY`, `FINNHUB_APIKEY`, `FMP_APIKEY`, `FRED_APIKEY`, `COINGECKO_APIKEY`).

---

## 3. Arranque del Sistema

Construir e iniciar los 5 servicios en segundo plano:

```bash
docker compose up -d --build
```

Verificar que todos los contenedores estén `healthy`:

```bash
docker compose ps
```

Endpoints de salud disponibles:
- Frontend: `http://localhost:3000/healthz`
- Java + PostgreSQL: `http://localhost:3000/api/v1/java-health`
- Python + IA: `http://localhost:3000/api/v1/python-health`

---

## 4. URLs de Acceso

| Servicio | URL |
| :--- | :--- |
| **Aplicación Web (Frontend)** | `http://localhost:3000` |
| **Swagger UI (Backend Java)** | `http://localhost:8080/swagger-ui` |
| **Swagger UI (Backend Python)** | `http://localhost:8000/docs` |

---

## 5. Entrenamiento y Verificación del Modelo de IA

Los modelos `MASTER` y `Galformer` se entrenan bajo demanda y sus checkpoints `.pt` quedan persistidos en el volumen Docker `ml_checkpoints` (se conservan al reiniciar contenedores).

1. **Consultar estado actual de los modelos:**
   ```bash
   curl http://localhost:3000/api/v1/models/status
   ```
2. **Entrenar modelos MASTER y Galformer:**
   - **PowerShell:**
     ```powershell
     Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/v1/models/train" `
       -ContentType "application/json" `
       -Body '{"tickers":["AAPL","MSFT","NVDA","BTC-USD"],"range_str":"6mo","epochs":3}'
     ```
   - **curl:**
     ```bash
     curl -X POST http://localhost:3000/api/v1/models/train \
       -H "Content-Type: application/json" \
       -d '{"tickers":["AAPL","MSFT","NVDA","BTC-USD"],"range_str":"6mo","epochs":3}'
     ```
3. Confirmar en `GET http://localhost:3000/api/v1/models/status` que `ready_for_trained_inference` sea `true`. A partir de ese momento, todas las consultas de `POST /api/v1/predict/intent` cargan automáticamente los pesos entrenados.

---

## 6. Guión de Demostración Sugerido

1. **Rutas públicas y protección híbrida:** Abrir `http://localhost:3000` (`#/advisor`). Al hacer clic en **Portafolio** o intentar guardar un activo sin sesión, el sistema bloquea el acceso, muestra una alerta de advertencia y abre el modal de inicio de sesión.
2. **Registro, Login y Persistencia de Sesión:** Crear una cuenta (contraseña mínimo 8 caracteres). La sesión queda verificada con JWT; navegar entre **Consejero IA**, **Portafolio**, **Guía** y **Perfil** y presionar **`F5`** confirma que la sesión persiste.
3. **Consultas reales a la IA:**
   - Macro: `"Invertir 20000"`
   - Sectorial: `"Invertir 5000 en tecnología"` (también soporta energía, finanzas, salud, consumo y semiconductores)
   - Activo individual: `"Analizar Apple"`
   - Validación `400`: `"hola mundo"` (muestra alerta de consulta incompleta)
   - Revisar el panel **"¿Por qué? (Auditoría Estadística)"** con `Z-score` y `p-value` reales y las señales `BUY`/`SELL` registradas en la campana del header.
4. **Persistencia en Base de Datos Local:** Guardar un activo en el portafolio, reiniciar todo el stack (`docker compose down && docker compose up -d`), iniciar sesión nuevamente y verificar que la cuenta, el portafolio y los modelos entrenados siguen intactos.
5. **Cierre de Sesión:** Hacer clic en **Cerrar Sesión** desde el perfil o el modal; limpia el token y redirige fuera de las rutas protegidas.

---

## 7. Inspección de Bases de Datos y Apagado

### Consultar PostgreSQL y MongoDB (vía `docker exec`)
```bash
# Tablas y catálogo en PostgreSQL
docker exec mps_postgres psql -U mps_user -d mps_db -c "\dt"
docker exec mps_postgres psql -U mps_user -d mps_db -c "SELECT count(*) FROM asset;"

# Documentos registrados en MongoDB
docker exec mps_mongodb mongosh mps_market_db --quiet --eval "JSON.stringify({ticks: db.market_ticks_and_features.countDocuments(), intents: db.INTENT_PREDICTION_LOG.countDocuments()})"
```

### Apagado seguro
- **Detener servicios conservando datos y modelos entrenados:**
  ```bash
  docker compose down
  ```
- **Detener servicios y borrar todos los volúmenes (reinicio limpio desde cero):**
  ```bash
  docker compose down -v
  ```

---

## 8. Pruebas de Desarrollo (Opcional)

- **Backend Java (requiere JDK 21):**
  ```powershell
  cd Code\src\java
  .\mvnw.bat test -B
  ```
- **Sintaxis Frontend (requiere Node.js):**
  ```powershell
  Get-ChildItem -Path Code\src\frontend\src -Recurse -Filter *.js | ForEach-Object { node --check $_.FullName }
  ```
