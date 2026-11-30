import { globalAppState } from '../state/AppState.js';

/**
 * Controlador de Entrada (Primary Adapter): NotificationController
 * Gestiona el centro de alertas de la sesión en el header.
 */
export class NotificationController {
  /**
   * @param {import('../../../../application/NotificationApplicationService.js').NotificationApplicationService} notifService
   */
  constructor(notifService) {
    this.notifService = notifService;
  }

  async loadNotifications() {
    try {
      const items = await this.notifService.getNotifications();
      globalAppState.set({ notifications: items });
    } catch (err) {
      console.warn('Error cargando notificaciones:', err);
    }
  }

  async recordEvent({ ticker, title, desc }) {
    try {
      const notifications = await this.notifService.addNotification({ ticker, title, desc });
      globalAppState.set({ notifications });
      return notifications;
    } catch (err) {
      console.warn('No se pudo registrar el evento en notificaciones:', err);
      return globalAppState.get().notifications || [];
    }
  }

  toggleMenu() {
    const current = globalAppState.get().isNotifMenuOpen;
    globalAppState.set({ isNotifMenuOpen: !current });
    if (!current) {
      this.loadNotifications();
    }
  }

  async clearAll() {
    try {
      await this.notifService.clearNotifications();
      globalAppState.set({ notifications: [] });
      globalAppState.showToast('Notificaciones de la sesión limpiadas.', 'info', {
        title: 'Notificaciones'
      });
    } catch (err) {
      globalAppState.showToast('No se pudieron limpiar las notificaciones.', 'error', {
        title: 'Error'
      });
    }
  }
}
