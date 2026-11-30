/**
 * Componente: TrustDrawerComponent
 * Panel lateral deslizante con la auditoría matemática real de la recomendación activa (UC-03, RF-34, RF-35).
 */
export class TrustDrawerComponent {
  /**
   * @param {import('../../infrastructure/adapters/in/controllers/AdvisorController.js').AdvisorController} advisorController
   */
  constructor(advisorController) {
    this.advisor = advisorController;
  }

  render(state) {
    const isOpen = state.isTrustDrawerOpen;
    const intent = state.predictionIntent;
    const recs = intent?.recommendations || [];
    const significantCount = recs.filter(r => r.isSignificant).length;
    const avgPValue = recs.length > 0
      ? recs.reduce((acc, r) => acc + (Number.isFinite(r.pValue) ? r.pValue : 1), 0) / recs.length
      : 1;
    const consistencyPct = recs.length > 0 ? Math.max(0, Math.min(99, Math.round((1 - avgPValue) * 100))) : 0;

    return `
      <!-- OVERLAY MÁSCARA -->
      <div id="drawer-overlay" class="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-[60] ${isOpen ? '' : 'hidden opacity-0'} transition-opacity duration-300"></div>

      <!-- DRAWER: AUDITORÍA ALGORÍTMICA REAL -->
      <aside id="trust-drawer" class="fixed top-0 right-0 h-full w-full max-w-xl bg-slate-950 border-l border-slate-800 z-[70] transform ${isOpen ? 'translate-x-0' : 'translate-x-full'} transition-transform duration-300 flex flex-col shadow-2xl">
        <div class="p-6 border-b border-slate-800 flex justify-between items-center bg-slate-900">
          <div>
            <span class="text-[10px] font-extrabold uppercase tracking-widest text-indigo-400">Auditoría Algorítmica</span>
            <h2 class="text-xl font-black text-white flex items-center gap-2">
              <i class="fas fa-shield-halved text-fintech-emerald"></i> Fundamento Estadístico
            </h2>
          </div>
          <button id="btn-close-trust-drawer" class="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center cursor-pointer">
            <i class="fas fa-times"></i>
          </button>
        </div>

        <div class="p-6 overflow-y-auto custom-scrollbar flex-1 space-y-6">
          <div class="p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl">
            <div class="flex items-center gap-3">
              <div class="w-12 h-12 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-black text-base font-mono shrink-0">
                ${consistencyPct}%
              </div>
              <div>
                <h4 class="font-bold text-white text-sm">Consistencia Estadística Promedio</h4>
                <p class="text-xs text-slate-300">
                  ${recs.length > 0
                    ? `${significantCount} de ${recs.length} activos superaron la prueba Z-test (p < 0.05).`
                    : 'Ejecuta una consulta para auditar la evidencia estadística calculada.'}
                </p>
              </div>
            </div>
          </div>

          <div class="space-y-3">
            <h4 class="font-bold text-white text-sm border-b border-slate-800 pb-2">Detalle Calculado por Activo</h4>
            ${
              recs.length === 0
                ? `<p class="text-xs text-slate-400">Sin resultados analíticos activos en memoria.</p>`
                : recs.map(r => `
                  <div class="p-4 bg-slate-900 rounded-xl border border-slate-800 space-y-2">
                    <div class="flex justify-between items-center text-xs font-mono">
                      <span class="font-bold text-white">${r.ticker} (${r.signal})</span>
                      <span class="${r.isSignificant ? 'text-emerald-400' : 'text-amber-300'} font-bold">Z = ${r.zScore.toFixed(3)} | p = ${r.pValue.toFixed(4)}</span>
                    </div>
                    <p class="text-[11px] text-slate-300 leading-relaxed">${r.explanation || 'Evaluación condicional basada en retorno histórico y volatilidad reciente.'}</p>
                  </div>
                `).join('')
            }
          </div>

          <div class="p-3.5 bg-slate-900/80 rounded-xl border border-slate-800 text-[11px] text-slate-300 leading-relaxed">
            ${intent?.confidenceStatement || 'Este análisis se fundamenta en modelos matemáticos retrospectivos (MASTER, Galformer y Z-test) bajo lenguaje probabilístico y no constituye garantía de rentabilidad futura.'}
          </div>
        </div>
      </aside>
    `;
  }

  attachEvents(container) {
    const closeBtn = container.querySelector('#btn-close-trust-drawer');
    const overlay = container.querySelector('#drawer-overlay');

    if (closeBtn) closeBtn.onclick = () => this.advisor.closeTrustDrawer();
    if (overlay) overlay.onclick = () => this.advisor.closeTrustDrawer();
  }
}
