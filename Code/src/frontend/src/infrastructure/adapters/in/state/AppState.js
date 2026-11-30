/**
 * Adaptador de Entrada: AppState
 * Gestor de estado reactivo desacoplado para la interfaz gráfica.
 */
export class AppState {
  constructor() {
    this.state = {
      currentView: 'advisor', // 'advisor' | 'guide' | 'portfolio' | 'profile'
      user: null,
      isAuthChecking: true,
      isAuthSubmitting: false,
      authError: null,
      pendingProtectedView: null,
      isPortfolioLoading: false,
      isLoading: false,
      loadingMessage: 'Procesando Modelo Cuantitativo MASTER',
      loadingSubtext: 'Corriendo análisis inter-sectorial y validación estadística Z-test...',
      predictionIntent: null,
      activeSector: null,
      portfolio: [],
      notifications: [],
      isNotifMenuOpen: false,
      isUserModalOpen: false,
      userModalTab: 'auth', // 'tracked' | 'settings' | 'auth'
      isTrustDrawerOpen: false,
      trustScenario: 'allweather',
      lastError: null,
      promptDraft: '',
      promptCatalog: null,
      promptCatalogSource: null,
      isCatalogLoading: false,
      promptAnalysis: null,
      isClassifyingRemote: false,
      toasts: []
    };

    this.listeners = new Set();
    this.toastTimers = new Map();
  }

  get() {
    return this.state;
  }

  set(partialState) {
    this.state = { ...this.state, ...partialState };
    this.notify();
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    for (const listener of this.listeners) {
      try {
        listener(this.state);
      } catch (err) {
        console.error('Error en listener de AppState:', err);
      }
    }
  }

  showToast(message, type = 'info', options = {}) {
    const allowedTypes = new Set(['success', 'error', 'warning', 'info']);
    const normalizedType = allowedTypes.has(type) ? type : 'info';
    const defaultDurations = {
      success: 3800,
      info: 3800,
      warning: 5000,
      error: 6000
    };
    const duration = typeof options.duration === 'number'
      ? options.duration
      : defaultDurations[normalizedType];

    const toast = {
      id: Date.now() + Math.random(),
      title: options.title || null,
      message,
      type: normalizedType
    };

    let nextToasts = [...this.state.toasts, toast];
    while (nextToasts.length > 4) {
      const removed = nextToasts.shift();
      if (removed && this.toastTimers.has(removed.id)) {
        clearTimeout(this.toastTimers.get(removed.id));
        this.toastTimers.delete(removed.id);
      }
    }

    this.set({ toasts: nextToasts });

    if (duration > 0) {
      const timerId = setTimeout(() => {
        this.dismissToast(toast.id);
      }, duration);
      if (typeof timerId?.unref === 'function') {
        timerId.unref();
      }
      this.toastTimers.set(toast.id, timerId);
    }

    return toast.id;
  }

  dismissToast(id) {
    if (this.toastTimers.has(id)) {
      clearTimeout(this.toastTimers.get(id));
      this.toastTimers.delete(id);
    }
    const filtered = this.state.toasts.filter(t => t.id !== id);
    if (filtered.length !== this.state.toasts.length) {
      this.set({ toasts: filtered });
    }
  }

  clearToasts() {
    for (const timerId of this.toastTimers.values()) {
      clearTimeout(timerId);
    }
    this.toastTimers.clear();
    this.set({ toasts: [] });
  }
}

export const globalAppState = new AppState();
