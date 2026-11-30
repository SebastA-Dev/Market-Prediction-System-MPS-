import { globalAppState } from '../state/AppState.js';
import { PortfolioItem } from '../../../../domain/models/PortfolioItem.js';

const PROTECTED_VIEWS = new Set(['portfolio', 'profile']);
const VALID_VIEWS = new Set(['advisor', 'guide', 'portfolio', 'profile']);

/**
 * Controlador de Entrada (Primary Adapter): AdvisorController
 * Orquesta las interacciones de la vista del Consejero IA con los servicios de aplicación y notificaciones.
 */
export class AdvisorController {
  /**
   * @param {import('../../../../application/PredictIntentService.js').PredictIntentService} predictService
   * @param {import('../../../../application/PortfolioApplicationService.js').PortfolioApplicationService} portfolioService
   * @param {import('./NotificationController.js').NotificationController|null} [notificationController]
   */
  constructor(
    predictService,
    portfolioService,
    notificationController = null,
    promptCatalogService = null
  ) {
    this.predictService = predictService;
    this.portfolioService = portfolioService;
    this.notificationController = notificationController;
    this.promptCatalogService = promptCatalogService;
    this._classifyTimer = null;
  }

  _resolveCacheUserId(state = globalAppState.get()) {
    return state.user?.isAuthenticated && state.user?.id ? state.user.id : 'guest';
  }

  /**
   * Carga rápidamente el catálogo de sectores/activos desde la caché local del usuario
   * o desde GET /api/v1/predict/catalog si expiró o no existe.
   */
  async loadPromptCatalog(userId = null, { forceRefresh = false } = {}) {
    if (!this.promptCatalogService) return null;
    const cacheUserId = userId || this._resolveCacheUserId();

    if (!forceRefresh) {
      const localCatalog = this.promptCatalogService.readLocalCatalog(cacheUserId);
      if (localCatalog) {
        const draft = globalAppState.get().promptDraft;
        const analysis = draft
          ? this.promptCatalogService.analyzeTextLocally(draft, localCatalog)
          : globalAppState.get().promptAnalysis;
        globalAppState.set({
          promptCatalog: localCatalog,
          promptCatalogSource: 'local_cache',
          isCatalogLoading: false,
          promptAnalysis: analysis
        });
        return localCatalog;
      }
    }

    globalAppState.set({ isCatalogLoading: true });
    try {
      const { catalog, source } = await this.promptCatalogService.loadCatalog(cacheUserId, { forceRefresh });
      const draft = globalAppState.get().promptDraft;
      const analysis = draft
        ? this.promptCatalogService.analyzeTextLocally(draft, catalog)
        : globalAppState.get().promptAnalysis;
      globalAppState.set({
        promptCatalog: catalog,
        promptCatalogSource: source,
        isCatalogLoading: false,
        promptAnalysis: analysis
      });
      return catalog;
    } catch (err) {
      console.warn('No se pudo sincronizar el catálogo dinámico de prompts:', err);
      globalAppState.set({ isCatalogLoading: false });
      return null;
    }
  }

  /**
   * Analiza el texto del prompt en tiempo real sin provocar re-render completo del DOM.
   * @param {string} text
   * @param {Function} [onPanelUpdate]
   */
  updatePromptDraft(text, onPanelUpdate = null) {
    const state = globalAppState.get();
    state.promptDraft = text;

    if (!this.promptCatalogService) {
      if (onPanelUpdate) onPanelUpdate();
      return;
    }

    if (this._classifyTimer) {
      clearTimeout(this._classifyTimer);
      this._classifyTimer = null;
    }

    const trimmed = (text || '').trim();
    if (!trimmed) {
      state.promptAnalysis = null;
      state.isClassifyingRemote = false;
      if (onPanelUpdate) onPanelUpdate();
      return;
    }

    const localAnalysis = this.promptCatalogService.analyzeTextLocally(trimmed, state.promptCatalog);
    state.promptAnalysis = localAnalysis;
    state.isClassifyingRemote = Boolean(localAnalysis?.needsRemoteLookup);
    if (onPanelUpdate) onPanelUpdate();

    if (localAnalysis?.needsRemoteLookup) {
      const targetPrompt = trimmed;
      this._classifyTimer = setTimeout(async () => {
        try {
          const remote = await this.promptCatalogService.classifyRemotely(
            targetPrompt,
            state.user?.id || null
          );
          if ((globalAppState.get().promptDraft || '').trim() !== targetPrompt) {
            return;
          }

          const mapped = {
            valid: Boolean(remote.valid),
            classifiedIntent: remote.classified_intent,
            categoryLabel: remote.category_label,
            parsedAmount: remote.parsed_amount,
            parsedSector: remote.parsed_sector,
            parsedTicker: remote.parsed_ticker,
            assetName: remote.asset_name,
            assetType: remote.asset_type,
            assetTypeLabel: remote.asset_type_label,
            sectorChange: remote.sector_change ?? null,
            needsRemoteLookup: false,
            matchSource: remote.match_source,
            summary: remote.summary
          };

          const cacheUserId = this._resolveCacheUserId();
          const updatedCatalog = this.promptCatalogService.upsertClassificationAsset(cacheUserId, remote);
          if (updatedCatalog) {
            globalAppState.get().promptCatalog = updatedCatalog;
          }
          globalAppState.get().promptAnalysis = mapped;
          globalAppState.get().isClassifyingRemote = false;
          if (onPanelUpdate) onPanelUpdate();
        } catch (err) {
          console.debug('Clasificación remota omitida:', err);
          globalAppState.get().isClassifyingRemote = false;
          if (onPanelUpdate) onPanelUpdate();
        }
      }, 450);
    }
  }

  /**
   * Cambia la vista activa ('advisor' | 'guide' | 'portfolio' | 'profile') aplicando protección híbrida de rutas.
   * @param {'advisor' | 'guide' | 'portfolio' | 'profile'} viewName
   * @param {{ syncHash?: boolean }} [options]
   * @returns {boolean}
   */
  switchView(viewName, { syncHash = true } = {}) {
    const normalized = VALID_VIEWS.has(viewName) ? viewName : 'advisor';
    const state = globalAppState.get();

    if (PROTECTED_VIEWS.has(normalized) && !state.user?.isAuthenticated) {
      if (state.isAuthChecking) {
        return false;
      }
      globalAppState.set({
        currentView: 'advisor',
        pendingProtectedView: normalized,
        isUserModalOpen: true,
        userModalTab: 'auth',
        authError: null
      });
      if (syncHash && typeof window !== 'undefined' && window.location) {
        window.location.hash = '#/advisor';
      }
      globalAppState.showToast('Inicia sesión para acceder a esta sección protegida.', 'warning', {
        title: 'Autenticación requerida'
      });
      return false;
    }

    globalAppState.set({ currentView: normalized, pendingProtectedView: null });
    if (syncHash && typeof window !== 'undefined' && window.location) {
      const targetHash = `#/${normalized}`;
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    }

    if (normalized === 'portfolio' && state.user?.isAuthenticated) {
      this._refreshPortfolio();
    }

    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    return true;
  }

  async _refreshPortfolio() {
    globalAppState.set({ isPortfolioLoading: true });
    try {
      const portfolio = await this.portfolioService.getPortfolio();
      globalAppState.set({ portfolio, isPortfolioLoading: false });
    } catch (err) {
      globalAppState.set({ isPortfolioLoading: false });
      globalAppState.showToast(err.message || 'No se pudo cargar el portafolio.', 'error', {
        title: 'Error de conexión'
      });
    }
  }

  /**
   * Procesa la consulta en lenguaje natural del usuario (UC-01, UC-02).
   * Llama a POST /api/v1/predict/intent en el backend FastAPI.
   * @param {string} promptText
   */
  async submitPrompt(promptText) {
    if (!promptText || !promptText.trim()) {
      globalAppState.showToast('Por favor ingresa una consulta o monto de inversión.', 'warning', {
        title: 'Error de validación'
      });
      return;
    }

    const state = globalAppState.get();
    globalAppState.set({
      promptDraft: promptText,
      isLoading: true,
      lastError: null,
      activeSector: null
    });

    try {
      const intentResult = await this.predictService.execute(promptText, state.user?.id || null);

      globalAppState.set({
        isLoading: false,
        predictionIntent: intentResult,
        lastError: null
      });

      globalAppState.showToast(`Análisis generado correctamente (${intentResult.executionTimeMs} ms).`, 'success', {
        title: 'Análisis completado'
      });

      if (this.notificationController) {
        for (const rec of intentResult.recommendations || []) {
          const signal = (rec.signal || 'HOLD').toUpperCase();
          if (signal === 'BUY' || signal === 'SELL') {
            await this.notificationController.recordEvent({
              ticker: rec.ticker,
              title: `Señal IA: ${signal}`,
              desc: `${rec.ticker} a $${rec.price.toFixed(2)} (p=${rec.pValue.toFixed(4)}). SL: $${rec.stopLoss.toFixed(2)} / TP: $${rec.takeProfit.toFixed(2)}.`
            });
          }
        }
      }

      setTimeout(() => {
        if (typeof document !== 'undefined') {
          const resultsEl = document.getElementById('results-container');
          if (resultsEl) resultsEl.scrollIntoView({ behavior: 'smooth' });
        }
      }, 100);
    } catch (err) {
      console.error('Error procesando intención de inversión:', err);

      let userFriendlyMsg = err.message || 'No se pudo comunicar con el servicio analítico de IA.';
      let toastType = 'error';
      let toastTitle = 'Operación fallida';

      if (err.status === 400) {
        userFriendlyMsg = err.message;
        toastType = 'warning';
        toastTitle = 'Consulta incompleta';
      } else if (err.status === 408) {
        userFriendlyMsg = 'Tiempo de espera agotado al conectar con el motor analítico.';
        toastTitle = 'Error de conexión';
      } else if (err.status === 503) {
        userFriendlyMsg = err.message || 'El servicio de datos de mercado no está disponible temporalmente.';
        toastTitle = 'Error de conexión';
      } else if (err.isNetworkError || !err.status || err.status >= 500) {
        userFriendlyMsg = err.isNetworkError || !err.status
          ? 'No se pudo conectar con el servicio analítico de IA. Verifica tu conexión e intenta nuevamente.'
          : err.message;
        toastTitle = 'Error de conexión';
      }

      globalAppState.set({
        isLoading: false,
        lastError: userFriendlyMsg
      });

      globalAppState.showToast(userFriendlyMsg, toastType, { title: toastTitle });
    }
  }

  /**
   * Alterna el seguimiento de un activo en el portafolio real (PostgreSQL).
   * Requiere sesión autenticada.
   * @param {Object} assetData
   */
  async toggleTrackAsset(assetData) {
    const state = globalAppState.get();
    if (!state.user?.isAuthenticated) {
      globalAppState.set({
        isUserModalOpen: true,
        userModalTab: 'auth',
        authError: null
      });
      globalAppState.showToast('Inicia sesión para guardar activos en tu portafolio.', 'warning', {
        title: 'Autenticación requerida'
      });
      return;
    }

    const existing = state.portfolio.find(p => p.ticker.toUpperCase() === assetData.ticker.toUpperCase());

    if (existing) {
      try {
        await this.portfolioService.deleteItem(existing.ticker);
        const updatedPortfolio = await this.portfolioService.getPortfolio();
        globalAppState.set({ portfolio: updatedPortfolio });
        globalAppState.showToast(`Posición ${existing.ticker} removida de tu portafolio.`, 'info', {
          title: 'Portafolio actualizado'
        });
        if (this.notificationController) {
          await this.notificationController.recordEvent({
            ticker: existing.ticker,
            title: 'Activo removido',
            desc: `Se eliminó ${existing.ticker} de tu lista de seguimiento en PostgreSQL.`
          });
        }
      } catch (err) {
        globalAppState.showToast(`No se pudo remover ${existing.ticker}: ${err.message}`, 'error', {
          title: 'Operación fallida'
        });
      }
    } else {
      try {
        const newItem = new PortfolioItem({
          id: assetData.id || `asset-${assetData.ticker.toLowerCase()}`,
          name: assetData.name || assetData.ticker,
          ticker: assetData.ticker,
          sector: assetData.sector || 'General',
          amount: assetData.amount || 0,
          status: 'Seguido',
          alertsEnabled: true
        });

        await this.portfolioService.saveItem(newItem);
        const updatedPortfolio = await this.portfolioService.getPortfolio();
        globalAppState.set({ portfolio: updatedPortfolio });
        globalAppState.showToast(`¡${newItem.ticker} guardado en tu portafolio persistente!`, 'success', {
          title: 'Portafolio actualizado'
        });
        if (this.notificationController) {
          await this.notificationController.recordEvent({
            ticker: newItem.ticker,
            title: 'Activo guardado',
            desc: `${newItem.ticker} quedó registrado en tu portafolio persistente.`
          });
        }
      } catch (err) {
        globalAppState.showToast(`No se pudo guardar ${assetData.ticker}: ${err.message}`, 'error', {
          title: 'Operación fallida'
        });
      }
    }
  }

  openTrustDrawer(scenario = 'allweather') {
    globalAppState.set({
      isTrustDrawerOpen: true,
      trustScenario: scenario
    });
  }

  closeTrustDrawer() {
    globalAppState.set({ isTrustDrawerOpen: false });
  }
}
