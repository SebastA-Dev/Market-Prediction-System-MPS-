import { INotificationsUseCase } from '../domain/ports/in/INotificationsUseCases.js';
import { Notification } from '../domain/models/Notification.js';

const NOTIFICATIONS_STORAGE_KEY = 'mps_notifications_cache';
const MAX_SESSION_NOTIFICATIONS = 15;

/**
 * Servicio de Aplicación: NotificationApplicationService
 * Gestiona alertas reales generadas durante la sesión (sin mocks por defecto).
 */
export class NotificationApplicationService extends INotificationsUseCase {
  /**
   * @param {import('../domain/ports/out/INotificationAndStoragePorts.js').INotificationRepositoryPort} notificationRepository
   * @param {import('../domain/ports/out/INotificationAndStoragePorts.js').IStoragePort} storagePort
   */
  constructor(notificationRepository, storagePort) {
    super();
    this.notificationRepository = notificationRepository;
    this.storagePort = storagePort;
  }

  async getNotifications() {
    const cached = this.storagePort.getItem(NOTIFICATIONS_STORAGE_KEY);
    if (!cached) {
      return [];
    }

    try {
      const raw = JSON.parse(cached);
      if (!Array.isArray(raw)) return [];
      return raw.map(n => new Notification(n));
    } catch (e) {
      this.storagePort.removeItem(NOTIFICATIONS_STORAGE_KEY);
      return [];
    }
  }

  async addNotification({ ticker = 'SYS', title, desc, read = false }) {
    const existing = await this.getNotifications();
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const entry = new Notification({
      id: Date.now() + Math.random(),
      ticker: String(ticker || 'SYS').toUpperCase(),
      title: title || 'Evento del sistema',
      desc: desc || '',
      time: timeStr,
      read
    });

    const updated = [entry, ...existing].slice(0, MAX_SESSION_NOTIFICATIONS);
    this.storagePort.setItem(NOTIFICATIONS_STORAGE_KEY, JSON.stringify(updated));
    return updated;
  }

  async clearNotifications() {
    this.storagePort.setItem(NOTIFICATIONS_STORAGE_KEY, JSON.stringify([]));
  }
}
