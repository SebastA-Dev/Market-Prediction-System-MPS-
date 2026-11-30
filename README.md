# Market Prediction System (MPS)

Plataforma web que ayuda a inversores sin formación financiera a tomar decisiones informadas. El usuario escribe lo que quiere hacer en lenguaje natural (por ejemplo, *"Invertir 20000 en tecnología"*) y el sistema responde con una recomendación por activo (BUY, SELL o HOLD), la distribución sugerida del capital, niveles de stop-loss y take-profit, y una explicación en lenguaje probabilístico.

Las señales se generan con modelos de aprendizaje profundo (**MASTER** para relaciones entre activos y **Galformer** para series de un solo activo) alimentados con factores alfa de **Qlib**. Cada señal pasa por un **Z-test con α = 0,05**: solo se recomienda comprar o vender cuando la evidencia es estadísticamente significativa; en otro caso la señal es HOLD.

> El indicador de confianza mide la solidez de la evidencia estadística y **no** es una promesa de rentabilidad.

Proyecto de la asignatura *Fundamentos de Ingeniería de Software*, Universidad Distrital Francisco José de Caldas (2026).

## Arquitectura en una mirada

```mermaid
flowchart LR
    U[Usuario<br/>navegador] --> FE[Frontend web<br/>HTML + JS]
    FE -->|login, registro,<br/>portafolio| J[Servicio Java<br/>Micronaut :8080]
    FE -->|intención de inversión| P[Servicio Python<br/>FastAPI :8000]
    J --> PG[(PostgreSQL<br/>AWS RDS)]
    P --> M[(MongoDB<br/>append-only)]
    P -->|publica señales| R{{Redis<br/>canal market_signals}}
    R -.->|alertas| J
    P --> EXT[APIs de mercado<br/>Yahoo, Polygon, FMP,<br/>FRED, Finnhub, CoinGecko]
```

Los dos servicios siguen **arquitectura hexagonal** (puertos y adaptadores): la lógica de negocio no depende de frameworks, bases de datos ni proveedores externos. El detalle está en [Docs/Tecnica/ARQUITECTURA.md](Docs/Tecnica/ARQUITECTURA.md).

| Componente | Tecnología | Responsabilidad |
|---|---|---|
| Servicio de usuarios | Java 21, Micronaut 4, Hibernate JPA | Registro, login con JWT, portafolio del usuario y alertas |
| Servicio analítico | Python 3.11, FastAPI, PyTorch, Qlib | Ingesta de datos, limpieza, modelos, Z-test, recomendaciones |
| Base relacional | PostgreSQL (AWS RDS) | Usuarios, activos, configuración de seguimiento, historial de alertas |
| Base documental | MongoDB 7 | Ticks, factores, inferencias y registro de intenciones (solo inserción) |
| Mensajería | Redis 7 Pub/Sub | Difusión de señales significativas en tiempo real |
| Frontend | HTML, JavaScript, Chart.js, Nginx | Barra conversacional, resultados, Hub Educativo, gestión de cuenta (rama `feat/frontend`) |

## Estructura del repositorio

```
.
├── Code/
│   ├── docker-compose.yml      # Levanta Redis, MongoDB, servicio Java y servicio Python
│   ├── .env.example            # Plantilla de variables de entorno (copiar a .env)
│   └── src/
│       ├── java/               # Servicio de usuarios (Micronaut)
│       └── python/             # Servicio analítico (FastAPI + modelos)
└── Docs/
    ├── Requerimentos/          # SRS (Entregable 1), casos de uso, historias, MER, diagramas
    ├── Tecnica/                # Documentación técnica (este conjunto de documentos)
    └── Visual/                 # Prototipos y maqueta MVP.html
```

## Inicio rápido

Requisitos: Docker Desktop y Git. Desde la carpeta `Code`:

```powershell
Copy-Item .env.example .env      # luego edita .env con tus valores
docker compose up --build
```

- Servicio Java: <http://localhost:8080> (especificación OpenAPI generada en `/swagger/`)
- Servicio Python: <http://localhost:8000/docs> (documentación interactiva de FastAPI)

La guía completa (ejecución sin Docker, pruebas, certificado de AWS RDS y problemas comunes) está en [Docs/Tecnica/INSTALACION.md](Docs/Tecnica/INSTALACION.md).

## Documentación

| Documento | Contenido |
|---|---|
| [ARQUITECTURA.md](Docs/Tecnica/ARQUITECTURA.md) | Componentes, capas hexagonales, flujo de una predicción, modelo de datos |
| [API.md](Docs/Tecnica/API.md) | Endpoints de ambos servicios con ejemplos de petición y respuesta |
| [INSTALACION.md](Docs/Tecnica/INSTALACION.md) | Configuración, ejecución, pruebas y solución de problemas |
| [Entregable_1.pdf](Docs/Requerimentos/Entregable_1.pdf) | Especificación de requerimientos (ISO/IEC/IEEE 29148): 10 casos de uso, RF y RNF |
| [CasosDeUso-Requerimentos.md](Docs/Requerimentos/Casos%20de%20uso%20y%20Requerimentos/CasosDeUso-Requerimentos.md) | Casos de uso y catálogo de requerimientos |
| [Historias-de-Usuario.md](Docs/Requerimentos/Historias-de-Usuario.md) | Historias de usuario y trazabilidad |

## Metodología

El equipo trabaja con **Kanban**: un backlog derivado de las historias de usuario, límites de trabajo en progreso y una rama por funcionalidad (`feat/...`) que entra a `main` mediante pull request revisado.
