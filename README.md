# Market Prediction System (MPS)

Plataforma web que ayuda a inversores sin formación financiera a tomar decisiones informadas. El usuario escribe lo que quiere hacer en lenguaje natural (por ejemplo, *"Invertir 5000 en tecnología"*) y el sistema responde con una recomendación por activo (BUY, SELL o HOLD), la distribución sugerida del capital, niveles de stop-loss y take-profit, y una explicación en lenguaje probabilístico.

Las señales combinan modelos de aprendizaje profundo (**MASTER** para relaciones entre activos y **Galformer** para series de precios) con un análisis cualitativo en vivo (contexto macroeconómico, noticias y consenso de analistas). Cada señal pasa por un **Z-test con α = 0,05**: solo se recomienda comprar o vender cuando la evidencia es estadísticamente significativa; en otro caso la señal es HOLD.

> El indicador de confianza mide la solidez de la evidencia estadística y **no** es una promesa de rentabilidad.

Proyecto de la asignatura *Fundamentos de Ingeniería de Software*, Universidad Distrital Francisco José de Caldas (2026).

## Arquitectura en una mirada

```mermaid
flowchart LR
    U[Usuario<br/>navegador] --> FE[Frontend<br/>Nginx :3000]
    FE -->|/api/v1/auth, users,<br/>portfolio| J[Servicio Java<br/>Micronaut :8080]
    FE -->|/api/v1/predict,<br/>models| P[Servicio Python<br/>FastAPI :8000]
    J --> PG[(PostgreSQL 16)]
    P --> M[(MongoDB 7<br/>append-only)]
    P --> EXT[APIs de mercado<br/>Yahoo, Polygon, FMP,<br/>FRED, Finnhub, CoinGecko]
    P -.->|opcional| R{{Redis<br/>market_signals}}
```

El frontend sirve la aplicación web y además actúa como proxy: el navegador solo habla con `localhost:3000` y Nginx reenvía cada ruta `/api/v1/...` al servicio que corresponde. Los tres componentes de código siguen **arquitectura hexagonal** (puertos y adaptadores). El detalle está en [Docs/Tecnica/ARQUITECTURA.md](Docs/Tecnica/ARQUITECTURA.md).

| Componente | Tecnología | Responsabilidad |
|---|---|---|
| Frontend | HTML, JavaScript (ES Modules), Tailwind CSS, Chart.js, Nginx | Consejero IA conversacional, portafolio, Guía educativa, perfil, alertas en pantalla |
| Servicio de usuarios | Java 21, Micronaut 4, Hibernate JPA | Registro, login con JWT, portafolio del usuario |
| Servicio analítico | Python 3.11, FastAPI, PyTorch, Qlib | Catálogo de activos, clasificación de intenciones, modelos, análisis cualitativo, Z-test |
| Base relacional | PostgreSQL 16 (contenedor local) | Usuarios, catálogo de activos, portafolio, historial de alertas |
| Base documental | MongoDB 7 (contenedor local) | Ticks, factores, inferencias y registro de intenciones (solo inserción) |
| Mensajería | Redis 7 Pub/Sub (opcional, apagado por defecto) | Difusión de señales significativas |

## Estructura del repositorio

```
.
├── Code/
│   ├── docker-compose.yml      # Levanta los 5 servicios (+ Redis opcional)
│   ├── .env.example            # Plantilla de variables de entorno (copiar a .env)
│   ├── README.md               # Guía de ejecución y guion de demostración
│   ├── db/postgres/init/       # Esquema SQL y catálogo inicial de activos
│   └── src/
│       ├── frontend/           # Aplicación web (Nginx + JavaScript)
│       ├── java/               # Servicio de usuarios (Micronaut)
│       └── python/             # Servicio analítico (FastAPI + modelos)
└── Docs/
    ├── Requerimentos/          # SRS (Entregable 1), casos de uso, historias, MER, diagramas
    ├── Tecnica/                # Documentación técnica
    └── Visual/                 # Prototipos y maqueta MVP.html
```

## Inicio rápido

Requisitos: Docker Desktop. Desde la carpeta `Code`:

```powershell
Copy-Item .env.example .env
docker compose up -d --build
docker compose ps        # esperar a que todos estén "healthy"
```

Luego abre <http://localhost:3000>. La base de datos se crea sola con el catálogo inicial de activos; no hace falta configurar nada externo.

| Servicio | Dirección |
|---|---|
| Aplicación web | <http://localhost:3000> |
| API de usuarios (Java) | <http://localhost:8080> |
| API analítica (Python) | <http://localhost:8000/docs> (documentación interactiva) |

La guía completa (variables, entrenamiento de modelos, pruebas y problemas comunes) está en [Docs/Tecnica/INSTALACION.md](Docs/Tecnica/INSTALACION.md), y el guion de demostración en [Code/README.md](Code/README.md).

## Documentación

| Documento | Contenido |
|---|---|
| [ARQUITECTURA.md](Docs/Tecnica/ARQUITECTURA.md) | Componentes, capas hexagonales, flujo de una predicción, seguridad, modelo de datos, despliegue |
| [API.md](Docs/Tecnica/API.md) | Endpoints de ambos servicios con ejemplos de petición y respuesta |
| [INSTALACION.md](Docs/Tecnica/INSTALACION.md) | Configuración, ejecución, entrenamiento, pruebas y solución de problemas |
| [Code/README.md](Code/README.md) | Guion de demostración paso a paso |
| [Code/src/frontend/README.md](Code/src/frontend/README.md) | Estructura interna del frontend |
| [Entregable_1.pdf](Docs/Requerimentos/Entregable_1.pdf) | Especificación de requerimientos (ISO/IEC/IEEE 29148): casos de uso, RF y RNF |
| [CasosDeUso-Requerimentos.md](Docs/Requerimentos/Casos%20de%20uso%20y%20Requerimentos/CasosDeUso-Requerimentos.md) | Casos de uso y catálogo de requerimientos |
| [Historias-de-Usuario.md](Docs/Requerimentos/Historias-de-Usuario.md) | Historias de usuario y trazabilidad |

## Metodología

El equipo trabaja con **Kanban**: un backlog derivado de las historias de usuario, límites de trabajo en progreso y una rama por funcionalidad (`feat/...`) que entra a `main` mediante pull request revisado.
