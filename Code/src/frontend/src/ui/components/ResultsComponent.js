import { chartManager } from '../charts/ChartManager.js';

/**
 * Componente: ResultsComponent
 * Renderiza exclusivamente los resultados reales devueltos por POST /api/v1/predict/intent (UC-02, UC-04, UC-05, UC-07).
 */
export class ResultsComponent {
  /**
   * @param {import('../../infrastructure/adapters/in/controllers/AdvisorController.js').AdvisorController} advisorController
   */
  constructor(advisorController) {
    this.advisor = advisorController;
  }

  _intentBadge(intent) {
    if (intent.isAsset) {
      return { label: 'Análisis de Activo Individual', badge: 'INTENT_ACTIVO', color: 'cyan' };
    }
    if (intent.isSectorial) {
      return { label: 'Análisis Sectorial', badge: 'INTENT_SECTORIAL', color: 'indigo' };
    }
    return { label: 'Portafolio Macro Diversificado', badge: 'INTENT_MACRO', color: 'emerald' };
  }

  _signalStyle(signal) {
    const normalized = (signal || 'HOLD').toUpperCase();
    if (normalized === 'BUY') {
      return { text: 'BUY', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40', border: 'border-l-emerald-500' };
    }
    if (normalized === 'SELL') {
      return { text: 'SELL', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40', border: 'border-l-rose-500' };
    }
    return { text: 'HOLD', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40', border: 'border-l-amber-500' };
  }

  render(state) {
    if (state.isLoading) return '';

    if (state.lastError) {
      return `
        <div id="results-container" class="w-full max-w-3xl space-y-6 animate-slide-up">
          <div class="glass-card p-6 sm:p-8 rounded-3xl border-l-4 border-l-rose-500 shadow-2xl">
            <div class="flex items-start gap-4">
              <div class="w-12 h-12 rounded-2xl bg-rose-500/20 text-rose-400 flex items-center justify-center text-xl shrink-0">
                <i class="fas fa-triangle-exclamation"></i>
              </div>
              <div class="flex-1">
                <h3 class="text-xl font-bold text-white mb-2">No se pudo generar la recomendación</h3>
                <p class="text-sm text-slate-300 leading-relaxed mb-4">${state.lastError}</p>
                <div class="flex gap-3">
                  <button id="btn-retry-prompt" class="px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs rounded-xl border border-slate-700 flex items-center gap-2 transition-all cursor-pointer">
                    <i class="fas fa-rotate-right"></i> Reintentar consulta
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    if (!state.predictionIntent) return '';

    const intent = state.predictionIntent;
    const recommendations = intent.recommendations || [];
    const amountNum = intent.requestedAmount || 0;
    const amountStr = intent.formattedTotalAmount;
    const meta = this._intentBadge(intent);

    const formatUsd = (v) => new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: 2
    }).format(v);

    const isTracked = (ticker) => (state.portfolio || []).some(
      p => p.ticker.toUpperCase() === (ticker || '').toUpperCase()
    );

    const avgPValue = recommendations.length > 0
      ? recommendations.reduce((sum, r) => sum + (Number.isFinite(r.pValue) ? r.pValue : 1), 0) / recommendations.length
      : 1;
    const consistencyPct = Math.max(0, Math.min(99, Math.round((1 - avgPValue) * 100)));

    return `
      <div id="results-container" class="w-full space-y-8 animate-slide-up">

        <!-- BARRA RESUMEN DE INTENCIÓN -->
        <div class="flex flex-wrap items-center justify-between gap-3 bg-slate-900/60 p-3.5 rounded-2xl border border-slate-800 text-xs">
          <div class="flex items-center gap-2 text-slate-300 flex-wrap">
            <span class="text-emerald-400 font-bold"><i class="fas fa-layer-group"></i> ${meta.label}</span>
            <span class="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[10px]">${meta.badge}</span>
            <span class="text-slate-600">•</span>
            <span class="font-mono text-white font-bold">${amountStr}</span>
          </div>
          <div class="flex items-center gap-3 text-[11px] text-slate-400 font-mono">
            <span>Activos evaluados: <strong class="text-white">${recommendations.length}</strong></span>
            <span>•</span>
            <span>Latencia: <strong class="text-emerald-400">${intent.executionTimeMs} ms</strong></span>
          </div>
        </div>

        <!-- ENCABEZADO EJECUTIVO Y CONFIANZA ESTADÍSTICA (UC-02, UC-04) -->
        <div class="glass-card-accent p-6 sm:p-8 rounded-3xl relative overflow-hidden shadow-2xl">
          <div class="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6 relative z-10">
            <div>
              <div class="flex flex-wrap items-center gap-2 mb-2">
                <span class="px-3 py-1 rounded-md bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 font-bold text-xs uppercase tracking-wider flex items-center gap-1.5">
                  <i class="fas fa-brain"></i> Pipeline MASTER + Galformer + Z-test
                </span>
                <span class="px-3 py-1 rounded-md bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-semibold text-xs font-mono">
                  Consistencia estadística: ${consistencyPct}%
                </span>
              </div>
              <h2 class="text-2xl sm:text-4xl font-black text-white tracking-tight">
                Distribución Sugerida: <span class="text-gradient-emerald">${amountStr}</span>
              </h2>
              <p class="text-sm text-slate-300 mt-2 max-w-2xl leading-relaxed">
                Asignación cuantitativa condicional generada a partir de series históricas limpias, Alpha Factors, inferencia neuronal y validación estadística Z-test (nivel de significancia &alpha; = 0.05).
              </p>
            </div>

            <div class="flex flex-col gap-3 w-full lg:w-auto">
              <button id="btn-open-trust-drawer" class="px-6 py-3.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl border border-slate-700 transition-all flex items-center justify-center gap-2 text-xs uppercase tracking-wider shadow-md hover:border-emerald-500/50 cursor-pointer">
                <i class="fas fa-shield-halved text-fintech-emerald"></i> ¿Por qué? (Auditoría Estadística)
              </button>
            </div>
          </div>

          <!-- DESCARGO LEGAL OBLIGATORIO (RF-36, RNF-20) -->
          <div class="mt-4 pt-3 border-t border-slate-800/80 text-[11px] text-slate-300 leading-normal flex items-start gap-2">
            <i class="fas fa-circle-info text-indigo-400 text-xs mt-0.5"></i>
            <span>${intent.confidenceStatement || 'El indicador de confianza refleja exclusivamente la consistencia de la evidencia estadística histórica y no garantiza rentabilidad futura.'}</span>
          </div>
        </div>

        <!-- CONTEXTO MACROECONÓMICO (RF-37, UC-05) -->
        ${
          intent.macroContext ? `
            <div class="glass-card p-5 rounded-2xl border-l-4 border-l-indigo-500 text-xs text-slate-300 leading-relaxed">
              <div class="flex items-center gap-2 text-indigo-300 font-bold mb-1 uppercase tracking-wider text-[10px]">
                <i class="fas fa-chart-area"></i> Contexto Macroeconómico
              </div>
              <p>${intent.macroContext}</p>
            </div>
          ` : ''
        }

        <!-- TARJETAS REALES DE ACTIVOS EVALUADOS -->
        ${
          recommendations.length === 0
            ? `
              <div class="glass-card p-8 rounded-2xl text-center text-sm text-slate-300 border border-slate-800">
                No hubo activos con suficientes observaciones históricas (&ge;30 días) para generar recomendaciones en esta consulta.
              </div>
            `
            : `
              <div class="space-y-4">
                <div class="flex items-center justify-between">
                  <h3 class="text-xl font-bold text-white flex items-center gap-2">
                    <i class="fas fa-sitemap text-fintech-emerald"></i> Activos Evaluados y Ponderación
                  </h3>
                  <span class="text-xs text-slate-400 font-mono">Presupuesto base: ${amountStr}</span>
                </div>

                <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
                  ${recommendations.map(rec => {
                    const sig = this._signalStyle(rec.signal);
                    const allocated = Math.round(amountNum * ((rec.weightPct || 0) / 100));
                    const estShares = rec.price > 0 ? (allocated / rec.price).toFixed(2) : '0.00';
                    const tracked = isTracked(rec.ticker);

                    return `
                      <div class="glass-card p-6 rounded-2xl border-l-4 ${sig.border} flex flex-col justify-between shadow-lg">
                        <div>
                          <div class="flex justify-between items-start gap-2 mb-3">
                            <div class="flex items-center gap-2 flex-wrap">
                              <span class="px-2.5 py-1 rounded bg-slate-800 text-white font-extrabold font-mono text-xs uppercase tracking-wider">${rec.ticker}</span>
                              <span class="px-2.5 py-1 rounded border text-[10px] font-black font-mono ${sig.cls}">${sig.text}</span>
                              <span class="text-[11px] text-slate-400 font-mono">${rec.weightPct.toFixed(2)}% asignado</span>
                            </div>
                            <span class="text-sm font-mono font-bold text-white">${rec.formattedPrice}</span>
                          </div>

                          <p class="text-xs text-slate-300 leading-relaxed mb-4">${rec.explanation || 'Evaluación completada por el pipeline cuantitativo.'}</p>

                          <!-- Métricas estadísticas reales -->
                          <div class="grid grid-cols-3 gap-2 py-2.5 px-3 bg-slate-950/70 rounded-xl border border-slate-800/80 mb-3 text-center">
                            <div>
                              <span class="text-[10px] uppercase text-slate-400 block font-bold">Z-Score</span>
                              <span class="text-xs font-mono font-bold text-indigo-300">${rec.zScore.toFixed(3)}</span>
                            </div>
                            <div>
                              <span class="text-[10px] uppercase text-slate-400 block font-bold">p-value</span>
                              <span class="text-xs font-mono font-bold ${rec.isSignificant ? 'text-emerald-400' : 'text-amber-300'}">${rec.pValue.toFixed(4)}</span>
                            </div>
                            <div>
                              <span class="text-[10px] uppercase text-slate-400 block font-bold">Evidencia</span>
                              <span class="text-xs font-bold ${rec.isSignificant ? 'text-emerald-400' : 'text-slate-300'}">${rec.isSignificant ? 'p < 0.05' : 'No signif.'}</span>
                            </div>
                          </div>

                          <!-- Stop-Loss / Take-Profit reales (RF-40) -->
                          <div class="grid grid-cols-2 gap-2 py-2.5 px-3 bg-slate-900/70 rounded-xl border border-slate-800 text-[11px] font-mono mb-4">
                            <div>
                              <span class="text-[10px] uppercase text-rose-400 block font-bold">Stop-Loss sugerido</span>
                              <span class="font-bold text-rose-300">${formatUsd(rec.stopLoss)}</span>
                              <span class="block text-[10px] text-slate-400 font-sans">Umbral de contención de pérdida</span>
                            </div>
                            <div>
                              <span class="text-[10px] uppercase text-emerald-400 block font-bold">Take-Profit sugerido</span>
                              <span class="font-bold text-emerald-300">${formatUsd(rec.takeProfit)}</span>
                              <span class="block text-[10px] text-slate-400 font-sans">Objetivo técnico de toma</span>
                            </div>
                          </div>
                        </div>

                        <div class="pt-4 border-t border-slate-800 space-y-3">
                          <div class="flex justify-between items-end">
                            <div>
                              <span class="text-[10px] uppercase text-slate-400 block font-semibold">Capital Asignado</span>
                              <div class="text-2xl font-black font-mono text-emerald-400">${formatUsd(allocated)}</div>
                            </div>
                            <div class="text-right">
                              <span class="text-[10px] uppercase text-slate-400 block font-semibold">Unidades Estimadas</span>
                              <span class="text-xs font-mono font-bold text-slate-200">~${estShares} uds</span>
                            </div>
                          </div>

                          <button class="track-btn w-full py-2.5 px-4 ${tracked ? 'bg-emerald-500 text-slate-950 font-black shadow-glow-emerald border-emerald-400' : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'} font-bold text-xs rounded-xl border flex items-center justify-center gap-2 transition-all cursor-pointer" data-ticker="${rec.ticker}" data-name="${rec.ticker}" data-sector="${meta.badge}" data-amount="${allocated}">
                            <i class="fas ${tracked ? 'fa-check-circle' : 'fa-bookmark'}"></i>
                            <span>${tracked ? 'En Portafolio (Click para quitar)' : 'Guardar en Portafolio'}</span>
                          </button>
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>

              <!-- GRÁFICO REAL DE DISTRIBUCIÓN DE CAPITAL -->
              <div class="glass-card p-6 rounded-2xl">
                <h3 class="text-lg font-bold text-white mb-1">Distribución Porcentual de Capital</h3>
                <p class="text-xs text-slate-400 mb-4">Ponderación devuelta por el backend sobre ${amountStr}.</p>
                <div class="relative w-full h-56">
                  <canvas id="allocationChart"></canvas>
                </div>
              </div>
            `
        }
      </div>
    `;
  }

  attachEvents(container, state) {
    const trustBtn = container.querySelector('#btn-open-trust-drawer');
    if (trustBtn) trustBtn.onclick = () => this.advisor.openTrustDrawer('intent');

    const retryBtn = container.querySelector('#btn-retry-prompt');
    if (retryBtn) {
      retryBtn.onclick = () => {
        const input = typeof document !== 'undefined' ? document.getElementById('prompt-input') : null;
        if (input && input.value) this.advisor.submitPrompt(input.value);
      };
    }

    const trackBtns = container.querySelectorAll('.track-btn');
    trackBtns.forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const ticker = btn.getAttribute('data-ticker');
        const name = btn.getAttribute('data-name');
        const sector = btn.getAttribute('data-sector');
        const amount = Number(btn.getAttribute('data-amount')) || 0;
        this.advisor.toggleTrackAsset({ ticker, name, sector, amount });
      };
    });

    const intent = state.predictionIntent;
    if (intent && !state.lastError && typeof document !== 'undefined' && document.getElementById('allocationChart')) {
      const recs = intent.recommendations || [];
      if (recs.length > 0) {
        const labels = recs.map(r => r.ticker);
        const weights = recs.map(r => Number(r.weightPct.toFixed(2)));
        const amounts = recs.map(r => Math.round((intent.requestedAmount || 0) * ((r.weightPct || 0) / 100)));
        chartManager.renderAllocationChart('allocationChart', labels, weights, amounts);
      }
    }
  }
}
