import { globalAppState } from '../state/AppState.js';

/**
 * Controlador de Entrada (Primary Adapter): PortfolioController
 * Gestiona el modal de usuario, portafolio persistente y sus alertas.
 */
export class PortfolioController {
  /**
   * @param {import('../../../../application/PortfolioApplicationService.js').PortfolioApplicationService} portfolioService
   * @param {import('./NotificationController.js').NotificationController|null} [notificationController]
   */
  constructor(portfolioService, notificationController = null) {
    this.portfolioService = portfolioService;
    this.notificationController = notificationController;
  }

  async loadPortfolio() {
    const state = globalAppState.get();
    if (!state.user?.isAuthenticated) {
      globalAppState.set({ portfolio: [], isPortfolioLoading: false });
      return;
    }

    globalAppState.set({ isPortfolioLoading: true });
    try {
      const items = await this.portfolioService.getPortfolio();
      globalAppState.set({ portfolio: items, isPortfolioLoading: false });
    } catch (err) {
      console.warn('Error cargando portafolio:', err);
      globalAppState.set({ isPortfolioLoading: false });
      globalAppState.showToast(err.message || 'No se pudo cargar el portafolio.', 'error', {
        title: 'Error de conexión'
      });
    }
  }

  async deleteItem(ticker) {
    if (!globalAppState.get().user?.isAuthenticated) {
      this.openModal('auth');
      globalAppState.showToast('Inicia sesión para gestionar tu portafolio.', 'warning', {
        title: 'Autenticación requerida'
      });
      return;
    }

    try {
      await this.portfolioService.deleteItem(ticker);
      const items = await this.portfolioService.getPortfolio();
      globalAppState.set({ portfolio: items });
      globalAppState.showToast(`Activo ${ticker} eliminado de tu portafolio.`, 'success', {
        title: 'Portafolio actualizado'
      });
      if (this.notificationController) {
        await this.notificationController.recordEvent({
          ticker,
          title: 'Activo eliminado',
          desc: `Se eliminó ${ticker} de tu portafolio guardado.`
        });
      }
    } catch (err) {
      globalAppState.showToast(`No se pudo eliminar ${ticker}: ${err.message}`, 'error', {
        title: 'Operación fallida'
      });
    }
  }

  openModal(tab = 'tracked') {
    const isAuth = Boolean(globalAppState.get().user?.isAuthenticated);
    const resolvedTab = (!isAuth && (tab === 'tracked' || tab === 'settings')) ? 'auth' : tab;

    if (isAuth) {
      this.loadPortfolio();
    }
    globalAppState.set({
      isUserModalOpen: true,
      userModalTab: resolvedTab,
      authError: null
    });
  }

  closeModal() {
    globalAppState.set({ isUserModalOpen: false, authError: null });
  }

  switchTab(tab) {
    const isAuth = Boolean(globalAppState.get().user?.isAuthenticated);
    if (!isAuth && (tab === 'tracked' || tab === 'settings')) {
      globalAppState.set({ userModalTab: 'auth' });
      globalAppState.showToast('Inicia sesión para acceder a tu perfil o portafolio.', 'warning', {
        title: 'Autenticación requerida'
      });
      return;
    }
    globalAppState.set({ userModalTab: tab });
  }
}
