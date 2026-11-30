/**
 * Componente: ProtectedAccountViewComponent
 * Vistas protegidas dedicadas para Portafolio (#/portfolio) y Mi Perfil (#/profile).
 * Solo accesibles para usuarios autenticados (Decisión 1 - Opción B).
 */
export class ProtectedAccountViewComponent {
  /**
   * @param {Object} controllers
   * @param {import('../../infrastructure/adapters/in/controllers/PortfolioController.js').PortfolioController} controllers.portfolio
   * @param {import('../../infrastructure/adapters/in/controllers/AuthController.js').AuthController} controllers.auth
   * @param {import('../../infrastructure/adapters/in/controllers/AdvisorController.js').AdvisorController} controllers.advisor
   */
  constructor({ portfolio, auth, advisor }) {
    this.portfolio = portfolio;
    this.auth = auth;
    this.advisor = advisor;
  }

  render(state) {
    const user = state.user;
    if (!user?.isAuthenticated) {
      return `
        <div class="w-full max-w-xl glass-card p-8 rounded-3xl border border-slate-800 text-center space-y-4 animate-fade-in">
          <div class="w-14 h-14 mx-auto rounded-2xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center text-2xl">
            <i class="fas fa-lock"></i>
          </div>
          <h2 class="text-xl font-bold text-white">Acceso Restringido</h2>
          <p class="text-xs text-slate-300">Debes iniciar sesión para acceder a tu portafolio o perfil.</p>
          <button id="btn-protected-open-login" class="px-6 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer">
            Iniciar Sesión
          </button>
        </div>
      `;
    }

    if (state.currentView === 'profile') {
      return this._renderProfile(user);
    }
    return this._renderPortfolio(state, user);
  }

  _renderPortfolio(state, user) {
    const items = state.portfolio || [];
    const isLoading = Boolean(state.isPortfolioLoading);

    return `
      <div id="protected-portfolio-view" class="w-full max-w-4xl space-y-6 animate-slide-up">
        <div class="glass-card p-6 rounded-3xl border border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div>
            <span class="text-[10px] font-bold uppercase tracking-widest text-emerald-400">Ruta Protegida • Base de Datos Local</span>
            <h1 class="text-2xl sm:text-3xl font-black text-white mt-1">Mi Portafolio Guardado</h1>
            <p class="text-xs text-slate-400 mt-1">Activos persistidos en PostgreSQL para <span class="text-slate-200 font-mono">${user.email}</span></p>
          </div>
          <div class="flex items-center gap-2">
            <button id="btn-refresh-portfolio" class="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-700 cursor-pointer">
              <i class="fas fa-rotate mr-1"></i> Actualizar
            </button>
            <button id="btn-go-advisor-from-portfolio" class="px-4 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-xs font-bold border border-emerald-500/30 cursor-pointer">
              <i class="fas fa-robot mr-1"></i> Nueva Consulta IA
            </button>
          </div>
        </div>

        <div class="glass-card p-6 rounded-3xl border border-slate-800 space-y-3">
          ${
            isLoading
              ? `<div class="py-10 text-center text-xs text-slate-400"><i class="fas fa-spinner fa-spin text-emerald-400 text-xl mb-2 block"></i> Cargando activos desde PostgreSQL...</div>`
              : items.length === 0
                ? `
                  <div class="py-10 text-center text-xs text-slate-400 space-y-2">
                    <i class="fas fa-folder-open text-2xl text-slate-600 block"></i>
                    <p>No tienes activos guardados en tu portafolio.</p>
                    <p class="text-slate-500">Realiza una consulta en el Consejero IA y presiona "Guardar en Portafolio".</p>
                  </div>
                `
                : items.map(item => `
                  <div class="p-4 bg-slate-900 rounded-2xl border border-slate-800 flex items-center justify-between gap-4">
                    <div>
                      <div class="flex items-center gap-2 mb-1">
                        <span class="font-mono font-bold text-xs bg-slate-800 text-emerald-400 px-2.5 py-0.5 rounded border border-slate-700">${item.ticker}</span>
                        <span class="font-bold text-white text-sm">${item.name}</span>
                        <span class="text-[10px] px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/20">${item.sector}</span>
                      </div>
                      <span class="text-[11px] text-slate-400">Desde: ${item.followingSince} • Alertas: <strong class="text-emerald-400">${item.alertsEnabled ? 'Activas' : 'Pausadas'}</strong></span>
                    </div>
                    <button class="btn-delete-portfolio-page px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-rose-500/20 hover:text-rose-300 text-slate-300 border border-slate-700 text-xs font-bold transition-all cursor-pointer" data-ticker="${item.ticker}">
                      <i class="fas fa-trash mr-1"></i> Eliminar
                    </button>
                  </div>
                `).join('')
          }
        </div>
      </div>
    `;
  }

  _renderProfile(user) {
    return `
      <div id="protected-profile-view" class="w-full max-w-2xl space-y-6 animate-slide-up">
        <div class="glass-card p-6 sm:p-8 rounded-3xl border border-slate-800 space-y-6">
          <div class="flex items-center justify-between gap-4 border-b border-slate-800 pb-5">
            <div class="flex items-center gap-4">
              <div class="w-14 h-14 rounded-2xl bg-gradient-to-tr from-indigo-500 to-purple-600 text-white font-extrabold flex items-center justify-center text-xl shadow-lg">
                ${user.initials || 'US'}
              </div>
              <div>
                <h1 class="text-2xl font-black text-white">${user.displayName}</h1>
                <span class="inline-block mt-1 text-[10px] px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 font-bold">
                  Sesión Verificada (JWT)
                </span>
              </div>
            </div>
            <button id="btn-profile-logout" class="px-4 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 text-xs font-bold cursor-pointer">
              <i class="fas fa-right-from-bracket mr-1"></i> Cerrar Sesión
            </button>
          </div>

          <div class="space-y-4">
            <div>
              <label class="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Correo electrónico</label>
              <div class="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-xs text-white">${user.email}</div>
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Identificador Único (UUID)</label>
              <div class="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-xs text-slate-200 font-mono break-all">${user.id || 'No disponible'}</div>
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Fecha de registro</label>
              <div class="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-xs text-white">${user.createdAt ? new Date(user.createdAt).toLocaleString() : 'Sesión activa'}</div>
            </div>
          </div>

          <div class="pt-2 flex justify-end gap-3">
            <button id="btn-profile-go-portfolio" class="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold border border-slate-700 cursor-pointer">
              Ver Mi Portafolio
            </button>
          </div>
        </div>
      </div>
    `;
  }

  attachEvents(container) {
    const loginBtn = container.querySelector('#btn-protected-open-login');
    if (loginBtn) loginBtn.onclick = () => this.portfolio.openModal('auth');

    const refreshBtn = container.querySelector('#btn-refresh-portfolio');
    if (refreshBtn) refreshBtn.onclick = () => this.portfolio.loadPortfolio();

    const advisorBtn = container.querySelector('#btn-go-advisor-from-portfolio');
    if (advisorBtn) advisorBtn.onclick = () => this.advisor.switchView('advisor');

    const deleteBtns = container.querySelectorAll('.btn-delete-portfolio-page');
    deleteBtns.forEach(btn => {
      btn.onclick = () => {
        const ticker = btn.getAttribute('data-ticker');
        if (ticker) this.portfolio.deleteItem(ticker);
      };
    });

    const logoutBtn = container.querySelector('#btn-profile-logout');
    if (logoutBtn) logoutBtn.onclick = () => this.auth.logout();

    const goPortBtn = container.querySelector('#btn-profile-go-portfolio');
    if (goPortBtn) goPortBtn.onclick = () => this.advisor.switchView('portfolio');
  }
}
