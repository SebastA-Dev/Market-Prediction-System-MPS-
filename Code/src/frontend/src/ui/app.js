// ==============================================================================
// 1. Capa de Infraestructura (Adaptadores de Salida y HTTP)
// ==============================================================================
import { FastApiPredictionAdapter } from '../infrastructure/adapters/out/FastApiPredictionAdapter.js';
import { MicronautPortfolioAdapter } from '../infrastructure/adapters/out/MicronautPortfolioAdapter.js';
import { MicronautAuthAdapter } from '../infrastructure/adapters/out/MicronautAuthAdapter.js';
import { NotificationRestAdapter } from '../infrastructure/adapters/out/NotificationRestAdapter.js';
import { BrowserStorageAdapter } from '../infrastructure/adapters/out/BrowserStorageAdapter.js';

// ==============================================================================
// 2. Capa de Aplicación (Casos de Uso)
// ==============================================================================
import { PredictIntentService } from '../application/PredictIntentService.js';
import { PromptCatalogService } from '../application/PromptCatalogService.js';
import { PortfolioApplicationService } from '../application/PortfolioApplicationService.js';
import { AuthApplicationService } from '../application/AuthApplicationService.js';
import { NotificationApplicationService } from '../application/NotificationApplicationService.js';

// ==============================================================================
// 3. Capa de Infraestructura (Adaptadores de Entrada: Estado y Controladores)
// ==============================================================================
import { globalAppState } from '../infrastructure/adapters/in/state/AppState.js';
import { AdvisorController } from '../infrastructure/adapters/in/controllers/AdvisorController.js';
import { PortfolioController } from '../infrastructure/adapters/in/controllers/PortfolioController.js';
import { AuthController } from '../infrastructure/adapters/in/controllers/AuthController.js';
import { NotificationController } from '../infrastructure/adapters/in/controllers/NotificationController.js';

// ==============================================================================
// 4. Capa de Presentación (Componentes de Interfaz de Usuario)
// ==============================================================================
import { HeaderComponent } from './components/HeaderComponent.js';
import { SearchPromptComponent } from './components/SearchPromptComponent.js';
import { LoadingComponent } from './components/LoadingComponent.js';
import { ResultsComponent } from './components/ResultsComponent.js';
import { TrustDrawerComponent } from './components/TrustDrawerComponent.js';
import { UserModalComponent } from './components/UserModalComponent.js';
import { EducationalGuideComponent } from './components/EducationalGuideComponent.js';
import { ProtectedAccountViewComponent } from './components/ProtectedAccountViewComponent.js';
import { ToastComponent } from './components/ToastComponent.js';
import { chartManager } from './charts/ChartManager.js';

/**
 * Contenedor de Inyección de Dependencias y Coordinador de la Aplicación Frontend.
 * Respeta rigurosamente la Arquitectura Hexagonal (Puertos y Adaptadores).
 */
class AppBootstrap {
  constructor() {
    // 1. Instanciación de Adaptadores Secundarios (Outbound Adapters)
    this.storageAdapter = new BrowserStorageAdapter();
    this.predictionAdapter = new FastApiPredictionAdapter();
    this.portfolioAdapter = new MicronautPortfolioAdapter();
    this.authAdapter = new MicronautAuthAdapter();
    this.notificationAdapter = new NotificationRestAdapter();

    // 2. Instanciación de Servicios de Aplicación (Casos de Uso)
    this.predictService = new PredictIntentService(this.predictionAdapter);
    this.promptCatalogService = new PromptCatalogService(this.predictionAdapter, this.storageAdapter);
    this.portfolioService = new PortfolioApplicationService(this.portfolioAdapter, this.storageAdapter);
    this.authService = new AuthApplicationService(this.authAdapter, this.storageAdapter);
    this.notificationService = new NotificationApplicationService(this.notificationAdapter, this.storageAdapter);

    // 3. Instanciación de Controladores Primarios (Inbound Adapters)
    this.notificationController = new NotificationController(this.notificationService);
    this.advisorController = new AdvisorController(
      this.predictService,
      this.portfolioService,
      this.notificationController,
      this.promptCatalogService
    );
    this.portfolioController = new PortfolioController(this.portfolioService, this.notificationController);
    this.authController = new AuthController(this.authService, this.portfolioService);

    // 4. Instanciación de Componentes de Interfaz
    this.headerComponent = new HeaderComponent({
      advisor: this.advisorController,
      notification: this.notificationController,
      portfolio: this.portfolioController
    });
    this.searchPromptComponent = new SearchPromptComponent(this.advisorController);
    this.loadingComponent = new LoadingComponent();
    this.resultsComponent = new ResultsComponent(this.advisorController);
    this.trustDrawerComponent = new TrustDrawerComponent(this.advisorController);
    this.userModalComponent = new UserModalComponent({
      portfolio: this.portfolioController,
      auth: this.authController
    });
    this.educationalGuideComponent = new EducationalGuideComponent();
    this.protectedAccountView = new ProtectedAccountViewComponent({
      portfolio: this.portfolioController,
      auth: this.authController,
      advisor: this.advisorController
    });
    this.toastComponent = new ToastComponent();

    this.rootEl = document.getElementById('app-root');
  }

  _parseHashView() {
    const raw = (window.location.hash || '').replace(/^#\/?/, '').trim().toLowerCase();
    return ['advisor', 'guide', 'portfolio', 'profile'].includes(raw) ? raw : 'advisor';
  }

  init() {
    if (!this.rootEl) {
      console.error('No se encontró el elemento raíz #app-root');
      return;
    }

    let lastUserCacheKey = 'guest';
    globalAppState.subscribe((state) => {
      if (!state.isAuthChecking) {
        const nextUserCacheKey = state.user?.isAuthenticated && state.user?.id
          ? state.user.id
          : 'guest';
        if (nextUserCacheKey !== lastUserCacheKey) {
          lastUserCacheKey = nextUserCacheKey;
          this.advisorController.loadPromptCatalog(nextUserCacheKey);
        }
      }
      this.render(state);
    });

    window.addEventListener('hashchange', () => {
      const requested = this._parseHashView();
      this.advisorController.switchView(requested, { syncHash: false });
    });

    window.addEventListener('mps:session-expired', () => {
      this.authController.handleSessionExpired();
    });

    const initialView = this._parseHashView();
    this.authController.initSession(initialView);
    this.advisorController.loadPromptCatalog('guest');
    this.notificationController.loadNotifications();

    this.render(globalAppState.get());
  }

  render(state) {
    // RF-43 / RNF-16: destruir todas las instancias activas de Chart.js antes de reemplazar el DOM
    chartManager.destroyAll();

    let mainContent = '';
    if (state.isAuthChecking && (state.currentView === 'portfolio' || state.currentView === 'profile')) {
      mainContent = `
        <div class="py-16 text-center text-xs text-slate-400">
          <i class="fas fa-spinner fa-spin text-emerald-400 text-2xl mb-2 block"></i>
          Verificando sesión...
        </div>
      `;
    } else if (state.currentView === 'guide') {
      mainContent = this.educationalGuideComponent.render(state);
    } else if (state.currentView === 'portfolio' || state.currentView === 'profile') {
      mainContent = this.protectedAccountView.render(state);
    } else {
      mainContent = `
        <div id="advisor-view" class="w-full flex flex-col items-center">
          ${this.searchPromptComponent.render(state)}
          ${this.loadingComponent.render(state)}
          ${this.resultsComponent.render(state)}
        </div>
      `;
    }

    this.rootEl.innerHTML = `
      ${this.headerComponent.render(state)}

      <main class="flex-grow pt-20 pb-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto w-full flex flex-col items-center">
        ${mainContent}
      </main>

      ${this.trustDrawerComponent.render(state)}
      ${this.userModalComponent.render(state)}
      ${this.toastComponent.render(state)}
    `;

    this.attachEvents(state);
  }

  attachEvents(state) {
    this.headerComponent.attachEvents(this.rootEl, state);
    this.searchPromptComponent.attachEvents(this.rootEl);
    this.resultsComponent.attachEvents(this.rootEl, state);
    this.trustDrawerComponent.attachEvents(this.rootEl);
    this.userModalComponent.attachEvents(this.rootEl);
    this.educationalGuideComponent.attachEvents(this.rootEl);
    this.protectedAccountView.attachEvents(this.rootEl);
    this.toastComponent.attachEvents(this.rootEl);
  }
}

// Iniciar aplicación al cargar el DOM
document.addEventListener('DOMContentLoaded', () => {
  const app = new AppBootstrap();
  app.init();
});
