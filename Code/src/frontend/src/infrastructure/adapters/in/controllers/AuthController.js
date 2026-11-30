import { globalAppState } from '../state/AppState.js';

const EMAIL_REGEX = /^[A-Za-z0-9+_.-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const PROTECTED_VIEWS = new Set(['portfolio', 'profile']);
const VALID_VIEWS = new Set(['advisor', 'guide', 'portfolio', 'profile']);

/**
 * Controlador de Entrada (Primary Adapter): AuthController
 * Gestiona la autenticación del usuario, persistencia de sesión, alertas y guardas de rutas contra Micronaut.
 */
export class AuthController {
  /**
   * @param {import('../../../../application/AuthApplicationService.js').AuthApplicationService} authService
   * @param {import('../../../../application/PortfolioApplicationService.js').PortfolioApplicationService} portfolioService
   */
  constructor(authService, portfolioService) {
    this.authService = authService;
    this.portfolioService = portfolioService;
  }

  _syncHash(viewName) {
    if (typeof window !== 'undefined' && window.location) {
      const targetHash = `#/${viewName}`;
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    }
  }

  async initSession(requestedView = null) {
    globalAppState.set({ isAuthChecking: true });
    const user = await this.authService.checkSession();
    const targetView = VALID_VIEWS.has(requestedView) ? requestedView : 'advisor';

    if (!user.isAuthenticated) {
      const isProtected = PROTECTED_VIEWS.has(targetView);
      globalAppState.set({
        user,
        portfolio: [],
        isAuthChecking: false,
        currentView: isProtected ? 'advisor' : targetView,
        pendingProtectedView: isProtected ? targetView : null,
        isUserModalOpen: isProtected,
        userModalTab: 'auth'
      });
      if (isProtected) {
        this._syncHash('advisor');
        globalAppState.showToast('Inicia sesión para acceder a esta sección protegida.', 'warning', {
          title: 'Acceso restringido'
        });
      }
      return;
    }

    globalAppState.set({
      user,
      isAuthChecking: false,
      currentView: targetView,
      isPortfolioLoading: true
    });

    try {
      const portfolio = await this.portfolioService.getPortfolio();
      globalAppState.set({ portfolio, isPortfolioLoading: false });
    } catch (err) {
      console.warn('No se pudo cargar el portafolio:', err);
      globalAppState.set({ portfolio: [], isPortfolioLoading: false });
    }
  }

  async login(email, password) {
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanPassword = password || '';

    if (!cleanEmail || !cleanPassword) {
      const msg = 'Por favor ingresa tu correo electrónico y contraseña.';
      globalAppState.set({ authError: msg });
      globalAppState.showToast(msg, 'warning', { title: 'Error de validación' });
      return;
    }
    if (!EMAIL_REGEX.test(cleanEmail)) {
      const msg = 'El formato del correo electrónico no es válido.';
      globalAppState.set({ authError: msg });
      globalAppState.showToast(msg, 'warning', { title: 'Error de validación' });
      return;
    }

    globalAppState.set({ isAuthSubmitting: true, authError: null });

    try {
      const user = await this.authService.login(cleanEmail, cleanPassword);
      const pendingView = globalAppState.get().pendingProtectedView;
      const nextView = pendingView && PROTECTED_VIEWS.has(pendingView)
        ? pendingView
        : globalAppState.get().currentView;

      globalAppState.set({
        user,
        isAuthSubmitting: false,
        authError: null,
        pendingProtectedView: null,
        currentView: nextView,
        isUserModalOpen: !pendingView,
        userModalTab: 'settings',
        portfolio: [],
        isPortfolioLoading: true
      });

      if (pendingView) {
        this._syncHash(nextView);
      }

      globalAppState.showToast(`¡Bienvenido, ${user.displayName}!`, 'success', {
        title: 'Autenticación exitosa'
      });

      try {
        const portfolio = await this.portfolioService.getPortfolio();
        globalAppState.set({ portfolio, isPortfolioLoading: false });
      } catch (portfolioError) {
        console.warn('No se pudo cargar el portafolio:', portfolioError);
        globalAppState.set({ isPortfolioLoading: false });
        globalAppState.showToast('Sesión iniciada; no se pudo sincronizar el portafolio.', 'warning', {
          title: 'Aviso de sincronización'
        });
      }
    } catch (err) {
      let msg = err.message || 'No se pudo iniciar sesión.';
      let toastType = 'error';
      let toastTitle = 'Error de autenticación';

      if (err.status === 401) {
        msg = 'Correo o contraseña incorrectos.';
        toastTitle = 'Credenciales incorrectas';
      } else if (err.status === 429) {
        msg = err.message || 'Demasiados intentos fallidos. Intenta nuevamente más tarde.';
        toastType = 'warning';
        toastTitle = 'Acceso bloqueado';
      } else if (err.isNetworkError || err.status === 0 || err.status === 408 || err.status >= 500) {
        toastTitle = 'Error de conexión';
      }

      globalAppState.set({ isAuthSubmitting: false, authError: msg });
      globalAppState.showToast(msg, toastType, { title: toastTitle });
    }
  }

  async register(email, password) {
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanPassword = password || '';

    if (!cleanEmail || !cleanPassword) {
      const msg = 'Por favor completa correo electrónico y contraseña.';
      globalAppState.set({ authError: msg });
      globalAppState.showToast(msg, 'warning', { title: 'Error de validación' });
      return;
    }
    if (!EMAIL_REGEX.test(cleanEmail)) {
      const msg = 'Ingresa un correo electrónico válido (ej: usuario@dominio.com).';
      globalAppState.set({ authError: msg });
      globalAppState.showToast(msg, 'warning', { title: 'Error de validación' });
      return;
    }
    if (cleanPassword.length < 8) {
      const msg = 'La contraseña debe tener al menos 8 caracteres.';
      globalAppState.set({ authError: msg });
      globalAppState.showToast(msg, 'warning', { title: 'Error de validación' });
      return;
    }

    globalAppState.set({ isAuthSubmitting: true, authError: null });

    try {
      await this.authService.register(cleanEmail, cleanPassword);
      globalAppState.showToast('Cuenta creada exitosamente. Iniciando sesión...', 'success', {
        title: 'Registro exitoso'
      });
      await this.login(cleanEmail, cleanPassword);
    } catch (err) {
      let msg = err.message || 'Error al registrar usuario.';
      let toastType = 'error';
      let toastTitle = 'Operación fallida';

      if (err.status === 409) {
        msg = 'Este correo ya se encuentra registrado.';
        toastType = 'warning';
        toastTitle = 'Correo ya registrado';
      } else if (err.status === 400) {
        toastType = 'warning';
        toastTitle = 'Error de validación';
      } else if (err.isNetworkError || err.status === 0 || err.status === 408 || err.status >= 500) {
        toastTitle = 'Error de conexión';
      }

      globalAppState.set({ isAuthSubmitting: false, authError: msg });
      globalAppState.showToast(msg, toastType, { title: toastTitle });
    }
  }

  logout(toastMessage = 'Sesión cerrada correctamente.') {
    this.authService.logout();
    const currentView = globalAppState.get().currentView;
    const isProtected = PROTECTED_VIEWS.has(currentView);
    const nextView = isProtected ? 'advisor' : currentView;

    globalAppState.set({
      user: this.authService.guestUser(),
      portfolio: [],
      notifications: [],
      predictionIntent: null,
      activeSector: null,
      lastError: null,
      pendingProtectedView: null,
      authError: null,
      isAuthSubmitting: false,
      isPortfolioLoading: false,
      currentView: nextView,
      isUserModalOpen: false,
      userModalTab: 'auth'
    });

    if (isProtected) {
      this._syncHash('advisor');
    }
    globalAppState.showToast(toastMessage, 'info', { title: 'Sesión cerrada' });
  }

  handleSessionExpired() {
    const state = globalAppState.get();
    if (!state.user?.isAuthenticated) return;

    this.authService.logout();
    const isProtected = PROTECTED_VIEWS.has(state.currentView);
    globalAppState.set({
      user: this.authService.guestUser(),
      portfolio: [],
      notifications: [],
      pendingProtectedView: isProtected ? state.currentView : null,
      currentView: isProtected ? 'advisor' : state.currentView,
      isUserModalOpen: true,
      userModalTab: 'auth',
      authError: 'Tu sesión expiró. Por favor inicia sesión nuevamente.'
    });

    if (isProtected) {
      this._syncHash('advisor');
    }
    globalAppState.showToast('Tu sesión expiró. Inicia sesión nuevamente.', 'error', {
      title: 'Sesión expirada'
    });
  }
}
