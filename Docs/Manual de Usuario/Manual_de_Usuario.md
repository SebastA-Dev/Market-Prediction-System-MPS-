# Manual de Usuario — Market Prediction System (MPS) / NexGen Quant

| Metadato | Detalle |
| :--- | :--- |
| **Sistema** | Market Prediction System (MPS) — Interfaz Web **NexGen Quant** |
| **Tipo de documento** | Manual de Usuario Final |
| **Versión** | 1.0 |
| **Fecha** | Noviembre de 2026 |
| **Institución** | Universidad Distrital Francisco José de Caldas — *Fundamentos de Ingeniería de Software* |
| **Audiencia objetivo** | Usuarios finales e inversores principiantes o intermedios |

> **Aviso Legal y Descargo de Responsabilidad:** Market Prediction System (MPS) es una herramienta educativa y de apoyo analítico basada en modelos estadísticos y de aprendizaje profundo. El indicador de confianza estadística (**Z-test**, α = 0,05) refleja únicamente la solidez de la evidencia histórica evaluada por el modelo y **no constituye asesoría financiera certificada ni una garantía de rentabilidad futura**. Toda decisión de inversión es responsabilidad exclusiva del usuario.

---

## Tabla de Contenido

1. [Introducción al Sistema](#1-introducción-al-sistema)
2. [Requisitos y Acceso a la Plataforma](#2-requisitos-y-acceso-a-la-plataforma)
3. [Recorrido General por la Interfaz y Navegación](#3-recorrido-general-por-la-interfaz-y-navegación)
4. [Gestión de Cuenta y Seguridad](#4-gestión-de-cuenta-y-seguridad)
5. [Uso del Consejero IA (Consultas en Lenguaje Natural)](#5-uso-del-consejero-ia-consultas-en-lenguaje-natural)
6. [Interpretación de Resultados y Auditoría Estadística](#6-interpretación-de-resultados-y-auditoría-estadística)
7. [Gestión de Portafolio Personal](#7-gestión-de-portafolio-personal)
8. [Centro de Notificaciones y Alertas](#8-centro-de-notificaciones-y-alertas)
9. [Guía de Inversión (Hub Educativo)](#9-guía-de-inversión-hub-educativo)
10. [Entrenamiento de Modelos IA (Opcional)](#10-entrenamiento-de-modelos-ia-opcional)
11. [Preguntas Frecuentes (FAQ)](#11-preguntas-frecuentes-faq)
12. [Solución de Problemas Comunes](#12-solución-de-problemas-comunes)
13. [Glosario Rápido de Términos](#13-glosario-rápido-de-términos)

---

## 1. Introducción al Sistema

### 1.1 ¿Qué es Market Prediction System (MPS)?

**Market Prediction System (MPS)**, accesible a través de su interfaz web **NexGen Quant**, es una plataforma diseñada para ayudar a personas sin formación financiera avanzada a explorar y evaluar oportunidades de inversión de manera informada.

En lugar de exigir conocimientos en análisis técnico complejo o hojas de cálculo, el sistema permite escribir una intención en lenguaje natural —por ejemplo, *"Invertir 5000 en tecnología"* o *"Analizar Apple"*— y devuelve:

- Una **señal por activo** (`BUY`, `SELL` o `HOLD`) validada estadísticamente.
- Una **distribución sugerida del capital** (en porcentaje y en dólares USD).
- Parámetros de gestión de riesgo (**Stop-Loss** y **Take-Profit**).
- Una **explicación clara en lenguaje probabilístico** respaldada por datos de mercado, noticias y consenso de analistas.
- Un **Hub Educativo integrado** para comprender cualquier métrica sin salir de la plataforma.

### 1.2 ¿Cómo respalda sus análisis?

Cada recomendación combina tres fuentes complementarias:

1. **Modelos cuantitativos de aprendizaje profundo:** **MASTER** (relaciones entre sectores y activos) y **Galformer** (proyección de series temporales de precios).
2. **Análisis cualitativo en vivo:** contexto macroeconómico (volatilidad VIX, tasas de interés, rendimiento sectorial), titulares de noticias recientes y consenso de analistas.
3. **Filtro de significancia estadística (Z-test con α = 0,05):** el sistema solo emite una señal de compra (`BUY`) o venta (`SELL`) cuando la evidencia supera el umbral estadístico (|z| > 1,96); en caso contrario adopta una postura prudente (`HOLD`).

### 1.3 Alcance y limitaciones

| Lo que SÍ hace MPS | Lo que NO hace MPS |
| :--- | :--- |
| Analiza consultas en lenguaje natural sobre montos, sectores o activos. | **No** ejecuta órdenes reales de compra o venta en bolsa ni se conecta a tu cuenta bancaria o broker. |
| Calcula señales estadísticas, pesos sugeridos, Stop-Loss y Take-Profit. | **No** garantiza rendimientos ni asegura que un activo subirá o bajará de precio. |
| Permite crear una cuenta y guardar los activos que deseas seguir en tu portafolio. | **No** reemplaza la asesoría de un asesor financiero profesional regulado. |
| Ofrece una Guía de Inversión interactiva con métricas, videos y herramientas externas. | **No** solicita datos bancarios, tarjetas ni claves de brokers externos. |

---

## 2. Requisitos y Acceso a la Plataforma

### 2.1 Requisitos para el usuario final (navegador)

Para utilizar la aplicación web solo necesitas:

- Un navegador moderno actualizado: **Google Chrome**, **Microsoft Edge**, **Mozilla Firefox** o **Safari**.
- **JavaScript** y almacenamiento local (`localStorage`) habilitados para conservar la sesión.
- **Conexión a internet** (para cargar estilos/fuentes externas y permitir al sistema consultar precios y noticias en vivo).

### 2.2 Puesta en marcha local (si ejecutas MPS en tu equipo)

Si deseas iniciar la plataforma en tu propio computador con **Docker Desktop** (Docker Compose v2) y los puertos `3000`, `8080` y `8000` disponibles:

1. Abre una terminal (PowerShell en Windows o Bash en Linux/macOS) y entra a la carpeta `Code` del repositorio: `cd Market-Prediction-System-MPS-\Code`.
2. Crea el archivo de configuración `.env` a partir de la plantilla (si aún no existe): `Copy-Item .env.example .env` *(en Linux/macOS: `cp .env.example .env`)*. De forma opcional puedes agregar tus llaves de API (`FMP_APIKEY`, `FRED_APIKEY`, `FINNHUB_APIKEY`, `POLYGON_APIKEY`, `COINGECKO_APIKEY`); sin ellas el sistema funciona con **Yahoo Finance**.
3. Inicia todos los servicios en segundo plano: `docker compose up -d --build`.
4. Verifica que todos los contenedores aparezcan en estado `healthy`: `docker compose ps`.
5. Abre tu navegador e ingresa a la aplicación web (**NexGen Quant**): `http://localhost:3000`.

Resumen rápido en PowerShell:

```powershell
cd Market-Prediction-System-MPS-\Code
Copy-Item .env.example .env
docker compose up -d --build
docker compose ps
```

> **Nota:** Las bases de datos locales (PostgreSQL y MongoDB) se inicializan automáticamente en el primer arranque junto con el catálogo base de activos.

---

## 3. Recorrido General por la Interfaz y Navegación

Al abrir `http://localhost:3000`, encontrarás una **barra de navegación superior fija** disponible en todo momento:

| Elemento de la barra | Ubicación | Función |
| :--- | :--- | :--- |
| **Logo NexGen Quant** | Izquierda | Regresa a la pantalla principal del **Consejero IA**. |
| **Consejero IA** | Centro-derecha | Abre la vista principal de consultas en lenguaje natural y resultados. |
| **Portafolio** | Centro-derecha | Muestra los activos guardados de tu cuenta (muestra un candado si aún no inicias sesión). |
| **Guía** | Centro-derecha | Abre el **Hub Educativo** con glosario de métricas, tipos de activos, videos y herramientas. |
| **Campana de Notificaciones** | Derecha | Despliega las alertas de señales detectadas y permite marcarlas como leídas. |
| **Botón de Usuario / Perfil** | Extremo derecho | Muestra `Invitado` o tu nombre de usuario. Abre el modal de cuenta, acceso, perfil e inversiones guardadas. |

### 3.1 Rutas y modelo de acceso híbrido

La plataforma utiliza un esquema de **acceso híbrido**: puedes explorar el Consejero IA y la Guía de Inversión sin crear cuenta, mientras que las funciones personalizadas requieren iniciar sesión.

| Vista | Ruta URL | Acceso | Descripción |
| :--- | :--- | :--- | :--- |
| **Consejero IA** | `#/advisor` | Público | Barra conversacional, clasificación de intención, recomendaciones y auditoría estadística. |
| **Guía de Inversión** | `#/guide` | Público | Academia financiera, buscador de términos, videos educativos y plataformas recomendadas. |
| **Mi Portafolio** | `#/portfolio` | Requiere sesión | Lista persistente de activos que sigues, estado de alertas y opción de eliminar posiciones. |
| **Mi Perfil** | `#/profile` | Requiere sesión | Datos de tu cuenta verificada, identificador único, fecha de registro y cierre de sesión. |

Si intentas entrar a `#/portfolio`, `#/profile` o guardar un activo sin haber iniciado sesión, el sistema protege el acceso, muestra una notificación informativa y abre automáticamente la ventana de **Iniciar Sesión / Registro**.

---

## 4. Gestión de Cuenta y Seguridad

La autenticación y administración de tu cuenta están integradas directamente en el **Modal de Usuario** (accesible al hacer clic en el botón de usuario en la esquina superior derecha) y en la vista **Mi Perfil**. No necesitas salir de la aplicación ni navegar a páginas externas.

### 4.1 Cómo registrarte (Crear Cuenta)

1. Haz clic en el botón **Invitado** en la esquina superior derecha.
2. En el modal que se abre, ubica la pestaña **Acceder** y el bloque **Registro**.
3. Ingresa los siguientes datos:

    - **Correo electrónico:** debe tener un formato válido (ejemplo: `usuario@correo.com`) y no estar registrado previamente.
    - **Contraseña:** debe tener un **mínimo de 8 caracteres** (se recomienda combinar mayúsculas, minúsculas, números y símbolos).

4. Haz clic en **Crear Cuenta**.
5. El sistema validará los datos, almacenará tu contraseña de forma cifrada, creará tu cuenta e iniciará tu sesión automáticamente llevándote a **Mi Perfil**.

> **Posibles avisos durante el registro:**
>
> - Si el correo ya existe en el sistema, verás un aviso indicando que ya se encuentra registrado; en ese caso utiliza el formulario de **Iniciar Sesión**.
> - Si la contraseña tiene menos de 8 caracteres o el correo es inválido, el sistema rechazará el envío y te pedirá corregir los datos.

### 4.2 Cómo iniciar sesión

1. Haz clic en el botón **Invitado** en la barra superior.
2. En la pestaña **Acceder**, ubica el formulario **Iniciar Sesión**.
3. Escribe tu **correo electrónico** y tu **contraseña**.
4. Haz clic en **Entrar**.
5. Al autenticarse correctamente:

    - El encabezado cambiará de `Invitado` a tu identificador de usuario.
    - El estado de tu cuenta mostrará la etiqueta **Cuenta verificada** / **Sesión verificada**.
    - Se cargará automáticamente tu portafolio guardado desde la base de datos.

### 4.3 Políticas de seguridad de sesión

- **Cifrado de contraseñas:** las contraseñas nunca se almacenan en texto plano; se protegen con cifrado seguro PBKDF2-HMAC-SHA256.
- **Persistencia al recargar:** tu sesión se conserva al presionar `F5` o cambiar entre vistas, siempre que el token de acceso siga vigente (duración predeterminada: **1 hora**).
- **Protección contra fuerza bruta:** si ingresas credenciales incorrectas **5 veces consecutivas**, la cuenta se bloquea temporalmente durante **15 minutos** por seguridad.
- **Mensajes seguros:** ante un fallo de credenciales, el sistema indica de forma genérica que el correo o la contraseña son incorrectos, sin revelar si la cuenta existe o no.

### 4.4 Consultar tu perfil y cerrar sesión

- **Consultar perfil:** abre el menú de usuario y selecciona la pestaña **Mi Perfil** (o navega a `#/profile`). Verás tu correo electrónico registrado, tu identificador único de cuenta (UUID) y la fecha de creación.
- **Cerrar sesión:** haz clic en **Cerrar Sesión** desde la pestaña **Sesión** del modal o desde la vista `#/profile`. Esta acción elimina el token de sesión del navegador, limpia el portafolio en pantalla y te devuelve al modo **Invitado**.

---

## 5. Uso del Consejero IA (Consultas en Lenguaje Natural)

La pantalla principal (**Consejero IA**, `#/advisor`) centra toda la experiencia en una barra conversacional.

### 5.1 Realizar una consulta paso a paso

1. Ubica el campo de texto central (*"¿Qué movimiento deseas ejecutar hoy?"*).
2. Escribe libremente tu objetivo indicando un monto, un sector o un activo —o haz clic directamente en uno de los **botones de sugerencia rápida** ubicados debajo de la barra.
3. Mientras escribes, el panel inferior de **validación en tiempo real** analiza tu frase contra el catálogo de mercado (sectores y activos) y te muestra:

    - La categoría detectada: **General (Macro)**, **Sectorial** o **Específico (Activo)**.
    - El sector, el activo (nombre y ticker) y el monto interpretado.

4. Presiona **Enter** o haz clic en **Generar Plan**.
5. Aparecerá un indicador de carga mientras el motor analiza el mercado y calcula la propuesta.

### 5.2 Tipos de consultas soportadas

El sistema clasifica automáticamente tu solicitud en una de tres categorías:

| Categoría | Código | Cuándo se activa | Ejemplos de consultas válidas |
| :--- | :--- | :--- | :--- |
| **General / Macro** | `INTENT_MACRO` | Indicas un monto o una intención general de inversión sin elegir un sector específico. | `"Invertir 20000"`<br>`"Deseo invertir $15,000 a mediano plazo"`<br>`"Quiero diversificar 10k"` |
| **Sectorial** | `INTENT_SECTORIAL` | Mencionas una industria o sector económico (con o sin monto). | `"Invertir 5000 en tecnología"`<br>`"Invertir 3000 en semiconductores"`<br>`"Asignar 8000 a salud y energía"` |
| **Activo Individual** | `INTENT_ACTIVO` | Nombras una empresa, ETF, índice o criptomoneda específica (por nombre o ticker). | `"Analizar Apple"`<br>`"Invertir 2500 en NVDA"`<br>`"Evaluar Bitcoin"` o `"Analizar BTC-USD"` |

> **Formato de montos:** Puedes escribir montos con o sin signo `$`, con comas o abreviaciones como `5k` ($5,000) o `1m` ($1,000,000).

### 5.3 Consultas ambiguas o incompletas

Si envías un texto vacío o una frase sin información financiera reconocible (por ejemplo, `"hola mundo"`), el sistema:

- No muestra resultados inventados.
- Despliega un aviso claro invitándote a reformular tu consulta incluyendo un monto, un sector o el nombre/ticker de un activo.

---

## 6. Interpretación de Resultados y Auditoría Estadística

Cuando el análisis concluye, la interfaz presenta los resultados organizados de lo general a lo particular.

### 6.1 Barra resumen y encabezado ejecutivo

En la parte superior de los resultados verás:

- **Tipo de análisis ejecutado** (Macro, Sectorial o Activo Individual) y el **monto total** evaluado.
- **Cantidad de activos analizados**.
- **Consistencia estadística promedio (%):** porcentaje derivado del promedio de `p-value` de los activos evaluados.
- **Aviso legal obligatorio:** visible de forma permanente recordando que la consistencia estadística no garantiza ganancias futuras.

### 6.2 Contexto Macroeconómico

En consultas de tipo **Macro** o **Sectorial**, aparece una tarjeta destacada con el **Contexto Macroeconómico** vigente (comportamiento de volatilidad, tasas de referencia y dinámica de los sectores evaluados). Si en algún momento las fuentes externas no entregan contexto suficiente, el bloque se omite sin interrumpir tu consulta.

### 6.3 Tarjetas de recomendación por activo

Cada activo evaluado se muestra en una tarjeta con los siguientes elementos:

| Campo | Qué significa | Cómo usarlo |
| :--- | :--- | :--- |
| **Ticker y Nombre** | Sigla bursátil oficial (ej. `AAPL`, `MSFT`, `NVDA`, `BTC-USD`). | Es el código que buscarías en un broker regulado o plataforma financiera. |
| **Señal (`BUY` / `SELL` / `HOLD`)** | Veredicto filtrado por el Z-test (α = 0,05). | Ver tabla de interpretación de señales abajo. |
| **Precio de referencia** | Última cotización de mercado obtenida para el activo. | Referencia del nivel actual al momento del análisis. |
| **Peso (%) y Monto sugerido** | Porcentaje del capital asignado a ese activo y su equivalente en USD. | La suma de todos los pesos de la recomendación siempre totaliza **100 %**. |
| **Stop-Loss (Límite de pérdida)** | Precio sugerido para limitar pérdidas si el activo se mueve en contra. | Calculado dinámicamente según la volatilidad reciente (ATR). |
| **Take-Profit (Toma de ganancias)** | Precio objetivo condicional para materializar utilidades. | Calculado dinámicamente según la volatilidad reciente (ATR). |
| **Explicación cualitativa** | Síntesis en lenguaje condicional que combina tendencia, volatilidad, noticias y analistas. | Te ayuda a entender el *porqué* sin tecnicismos innecesarios. |
| **Botón Seguir / Guardar** | Permite añadir o quitar el activo de tu portafolio personal. | Requiere haber iniciado sesión. |

#### Significado de cada señal

- **`BUY` (Compra — color verde):** El retorno proyectado combinado es positivo y **estadísticamente significativo** (z > 1,96 y p < 0,05). Indica que la evidencia histórica y actual supera el umbral de ruido aleatorio a favor de un escenario alcista.
- **`SELL` (Venta / Cobertura — color rojo):** El retorno proyectado combinado es negativo y **estadísticamente significativo** (z < −1,96 y p < 0,05). Indica presencia de indicios correctivos relevantes.
- **`HOLD` (Mantener / Observar — color ámbar):** La señal **no** supera el umbral de significancia estadística (|z| ≤ 1,96 o p ≥ 0,05). El sistema prioriza la prudencia y sugiere mantener postura observadora antes de actuar.

### 6.4 Gráfico de distribución de capital

Debajo o junto a las tarjetas encontrarás una gráfica interactiva (Chart.js) que representa visualmente cómo se reparte el 100 % de tu presupuesto entre los activos evaluados.

### 6.5 Panel "¿Por qué? (Auditoría Estadística)"

Al hacer clic en el botón **¿Por qué? (Auditoría Estadística)** en el encabezado de resultados, se desliza un panel lateral derecho con la transparencia matemática completa del análisis actual:

- **Consistencia estadística promedio** y cuántos activos superaron la prueba Z-test (p < 0,05).
- **Detalle por activo:** señal asignada, valor exacto de **`Z-score`** y **`p-value`**, junto con la explicación condicional correspondiente.
- **Marco de transparencia:** recordatorio de que la inferencia se basa en modelos retrospectivos y distribuciones condicionales.

Para cerrarlo, haz clic en el botón **`×`** o en el fondo oscurecido fuera del panel; tus resultados permanecerán intactos.

---

## 7. Gestión de Portafolio Personal

El módulo de **Portafolio** te permite llevar un seguimiento organizado de los activos que te interesan, guardados de forma permanente en tu cuenta.

### 7.1 Guardar un activo en tu portafolio

1. Asegúrate de haber **iniciado sesión** (si estás en modo Invitado, el sistema te abrirá primero el modal de acceso).
2. Ejecuta una consulta en el **Consejero IA**.
3. En la tarjeta del activo que deseas seguir, haz clic en el botón **Seguir / Guardar en Portafolio**.
4. El botón cambiará de estado para confirmar que el activo ya forma parte de tu portafolio y verás una notificación de confirmación en la esquina inferior derecha.
5. Si el activo no existía aún en el catálogo local de la base de datos, el sistema lo registra automáticamente junto con su nombre y sector.

### 7.2 Consultar tus inversiones guardadas

Puedes revisar tu portafolio desde cualquiera de estos dos lugares:

- **Vista dedicada (`Portafolio` en la barra superior / `#/portfolio`):** muestra el listado completo de tus activos guardados con su ticker, nombre, sector, fecha desde la que lo sigues (`Desde`), estado de alertas (`Activas` / `Pausadas`) y un botón para actualizar la lista.
- **Modal de usuario (pestaña `Mis Inversiones`):** acceso rápido desde cualquier pantalla con el contador de activos guardados.

### 7.3 Eliminar un activo del portafolio

1. Ingresa a **Portafolio** (`#/portfolio`) o a la pestaña **Mis Inversiones** del modal de usuario.
2. Haz clic en el botón **Eliminar** (ícono de papelera) correspondiente al activo que deseas dejar de seguir.
3. El activo se removerá de tu portafolio inmediatamente y se confirmará mediante una notificación.

> **Importante:** Eliminar un activo de tu portafolio solo borra tu seguimiento personal; no afecta el catálogo del sistema ni el portafolio de otros usuarios.

---

## 8. Centro de Notificaciones y Alertas

En la parte superior derecha encontrarás el ícono de **campana** con un contador numérico cuando existen alertas sin leer.

### 8.1 Consultar y limpiar notificaciones

1. Haz clic en el ícono de la **campana** para desplegar el panel de notificaciones.
2. Cada tarjeta muestra el **ticker** del activo, el título de la señal o cambio detectado, una descripción breve y la marca de tiempo.
3. Cuando las consultas del Consejero IA detectan señales estadísticamente significativas (`BUY` o `SELL`), se registran en este centro para tu revisión rápida.
4. Para limpiar el contador, haz clic en **Marcar leídas** en la parte superior del desplegable.

> **Nota sobre el historial persistente de alertas:** En la versión actual, las notificaciones de señales se muestran en pantalla durante tu uso de la aplicación; la consulta de historial histórico persistido en servidor (`alert_history`) forma parte de las mejoras planificadas para futuras versiones.

---

## 9. Guía de Inversión (Hub Educativo)

La **Guía de Inversión** (`#/guide`) es un módulo público y transversal diseñado para aprender conceptos financieros clave sin salir de la plataforma ni perder el contexto de tu trabajo.

### 9.1 Navegación, búsqueda y filtros

Al hacer clic en **Guía** en la barra superior accederás a:

- **Accesos rápidos de sección:** botones para saltar directamente a *Métricas Financieras*, *Tipos de Activos*, *Videos de YouTube* o *Herramientas Web*.
- **Buscador dinámico:** escribe cualquier palabra clave (ej. `Dividendo`, `FCF`, `Sharpe`, `VOO`, `Beta`) para filtrar las tarjetas instantáneamente.
- **Filtros por categoría:** botones *Todos*, *Métricas*, *Activos*, *YouTube* y *Herramientas Web*.

### 9.2 Contenidos disponibles en el Hub Educativo

1. **Métricas Financieras Fundamentales:** explicación sencilla, fórmula, criterio del modelo y ejemplo práctico de:

    - *Dividend Yield* (Rendimiento por Dividendo)
    - *FCF Yield* (Free Cash Flow Yield)
    - *Ratio de Sharpe* (Eficiencia retorno/riesgo)
    - *Ratio P/E o PER* (Price-to-Earnings)
    - *Beta* (Sensibilidad frente al mercado)
    - *Max Drawdown* (Máximo desplome histórico)

2. **Vehículos de Inversión Sugeridos:** explicación de **ETFs** (como `VOO`, `SCHD`, `SMH`), **Acciones Directas** y **Commodities / Oro / T-Bills** (`GLD`, `BIL`).
3. **Biblioteca de Aprendizaje en YouTube:** selección de videos gratuitos en español sobre bolsa desde cero, ETFs, dividendos y fundamentos financieros (se abren en una nueva pestaña).
4. **Herramientas Web y Plataformas Institucionales:** enlaces directos a *Portfolio Visualizer*, *Seeking Alpha*, *SEC EDGAR*, *Investopedia* y *Yahoo Finance / TradingView* para que puedas contrastar información por tu cuenta.

---

## 10. Entrenamiento de Modelos IA (Opcional)

Esta sección aplica únicamente si ejecutas la plataforma de forma local y deseas entrenar los pesos de las redes neuronales (**MASTER** y **Galformer**) con datos históricos recientes.

- **Sin entrenamiento previo:** el sistema funciona normalmente usando evaluación estadística y análisis cualitativo, pero los modelos neuronales no cargan pesos entrenados propios.
- **Con entrenamiento:** los checkpoints (`.pt`) se guardan en un volumen persistente de Docker (`ml_checkpoints`) y todas las consultas del Consejero IA los utilizan automáticamente.

Desde PowerShell (con Docker activo):

```powershell
# 1. Consultar si los modelos ya están entrenados
Invoke-RestMethod http://localhost:3000/api/v1/models/status

# 2. Entrenar modelos con activos representativos (puede tardar varios minutos)
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/v1/models/train" `
  -ContentType "application/json" `
  -Body '{"tickers":["AAPL","MSFT","NVDA","BTC-USD"],"range_str":"6mo","epochs":3}'
```

Cuando `ready_for_trained_inference` devuelva `true`, el entrenamiento habrá finalizado con éxito.

---

## 11. Preguntas Frecuentes (FAQ)

**1. ¿Necesito crear una cuenta para usar el Consejero IA o la Guía de Inversión?**
No. Tanto el **Consejero IA** (`#/advisor`) como la **Guía de Inversión** (`#/guide`) son de acceso público. Solo necesitas iniciar sesión si deseas guardar activos en **Mi Portafolio** o consultar **Mi Perfil**.

**2. ¿Por qué muchos activos aparecen con señal `HOLD`?**
Porque MPS aplica un filtro estadístico estricto (**Z-test con α = 0,05**). Si la proyección del modelo no se diferencia claramente del ruido aleatorio del mercado, el sistema evita recomendar una compra o venta impulsiva y sugiere esperar (`HOLD`).

**3. Si la consistencia estadística dice 85 % o 94 %, ¿significa que tengo ese porcentaje de probabilidad de ganar dinero?**
**No.** Ese indicador mide únicamente la solidez de la evidencia estadística histórica evaluada por el Z-test, nunca una probabilidad garantizada de ganancia financiera.

**4. ¿La plataforma compra o vende acciones reales con mi dinero?**
No. MPS es exclusivamente una herramienta informativa y analítica. Para ejecutar operaciones reales deberás acudir a un broker regulado de tu elección.

**5. ¿Qué pasa si ingreso mal mi contraseña varias veces?**
Tras **5 intentos fallidos consecutivos**, la cuenta se bloquea automáticamente durante **15 minutos** como medida de protección. Pasado ese tiempo podrás intentar nuevamente.

**6. ¿Mis activos guardados se borran si cierro el navegador o apago el equipo?**
No. Los usuarios y portafolios se almacenan en PostgreSQL (en un volumen persistente de Docker). Solo se borrarían si ejecutas manualmente un reinicio destructivo de volúmenes (`docker compose down -v`).

**7. ¿El sistema funciona si no agrego llaves de API externas en `.env`?**
Sí. El motor analítico utiliza **Yahoo Finance** por defecto (que no requiere llave). Agregar llaves de FMP, FRED, Finnhub, Polygon o CoinGecko enriquece el catálogo, el contexto macro y las noticias, pero ninguna es obligatoria para que la aplicación funcione.

**8. ¿Puedo editar mi nombre o perfil de riesgo desde Mi Perfil?**
Actualmente la sección **Mi Perfil** es de solo consulta (muestra correo, UUID y fecha de registro). La edición de preferencias de perfil está proyectada para una siguiente versión del servicio de usuarios.

---

## 12. Solución de Problemas Comunes

| Problema / Síntoma | Causa probable | Solución recomendada |
| :--- | :--- | :--- |
| **"No se pudo generar la recomendación"** o aviso de consulta inválida | El texto ingresado no contiene monto, sector ni activo reconocible. | Reformula con un ejemplo claro como *"Invertir 5000 en tecnología"* o *"Analizar Apple"*. |
| **Error de disponibilidad temporal al analizar (503)** | Los proveedores externos de precios no respondieron o no hubo suficientes datos históricos (< 30 observaciones). | Verifica tu conexión a internet e intenta nuevamente en unos segundos o prueba con otro activo. |
| **Se cierra la sesión o aparece error al abrir Portafolio (401)** | El token de sesión expiró (vigencia de 1 hora) o fue cerrado. | Haz clic en el botón de usuario en el header e inicia sesión nuevamente. |
| **Mensaje de demasiados intentos al iniciar sesión (429)** | Se superaron los 5 intentos fallidos consecutivos. | Espera 15 minutos antes de volver a intentar con tus credenciales correctas. |
| **El navegador muestra una versión vieja de la interfaz tras actualizar** | Caché del navegador conservando archivos JavaScript anteriores. | Presiona **`Ctrl + Shift + R`** (recarga forzada sin caché). |
| **No carga `http://localhost:3000`** | Docker Desktop está detenido o los contenedores aún están iniciando. | Abre Docker Desktop, entra a `Code/` y ejecuta `docker compose up -d` y verifica con `docker compose ps` que todos estén `healthy`. |
| **El puerto 3000 está ocupado al levantar Docker** | Otra aplicación local está usando el puerto 3000. | Cierra la otra aplicación o cambia `FRONTEND_PORT` en `Code/.env` (por ejemplo a `3001`) y vuelve a ejecutar `docker compose up -d`. |

---

## 13. Glosario Rápido de Términos

| Término | Definición sencilla |
| :--- | :--- |
| **Ticker** | Código abreviado único que identifica a un activo en el mercado (ej. `AAPL` para Apple, `VOO` para el ETF del S&P 500, `BTC-USD` para Bitcoin). |
| **ETF** | *Exchange Traded Fund*: fondo cotizado en bolsa que agrupa múltiples acciones o activos en un solo instrumento diversificado. |
| **Stop-Loss** | Precio límite sugerido para cerrar una posición y acotar pérdidas si el mercado evoluciona en sentido contrario al esperado. |
| **Take-Profit** | Precio objetivo sugerido para cerrar una posición con ganancias cuando el activo alcanza el nivel proyectado. |
| **ATR** | *Average True Range*: medida de la volatilidad promedio diaria de un activo; se utiliza para calcular distancias realistas de Stop-Loss y Take-Profit. |
| **Z-score** | Medida estadística que indica cuántas desviaciones estándar se aleja el retorno proyectado respecto al comportamiento histórico promedio. |
| **p-value** | Probabilidad de observar un resultado tan extremo por simple azar. En MPS se exige p < 0,05 para considerar significativa una señal `BUY` o `SELL`. |
| **Ratio de Sharpe** | Indicador de eficiencia que compara el retorno obtenido frente a la volatilidad asumida; valores superiores a `1.5` suelen considerarse sólidos. |
| **Max Drawdown** | Mayor caída porcentual sufrida desde un máximo histórico hasta el mínimo posterior dentro de un período analizado. |
| **FCF Yield** | Porcentaje de flujo de caja libre real que genera una empresa en relación con su capitalización bursátil. |
| **Dividend Yield** | Porcentaje anual del precio de una acción o ETF que se reparte en efectivo como dividendo a los inversores. |
| **P/E (PER)** | Relación entre el precio de la acción y las ganancias anuales por acción (*Price-to-Earnings*). |
| **Beta** | Medida de sensibilidad del precio de un activo frente a los movimientos del índice general de mercado (Beta > 1 implica mayor volatilidad). |
| **JWT** | *JSON Web Token*: credencial digital firmada que mantiene tu sesión segura sin necesidad de reenviar tu contraseña en cada acción. |

---

*Documento elaborado para el proyecto Market Prediction System (MPS) — Fundamentos de Ingeniería de Software, Universidad Distrital Francisco José de Caldas (2026).*
