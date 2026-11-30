import { globalAppState } from '../../infrastructure/adapters/in/state/AppState.js';

/**
 * Componente: SearchPromptComponent
 * Sección de entrada de intención conversacional (UC-01, RF-30 a RF-33)
 * con catalogación y validación por análisis de texto sobre caché local por usuario.
 */
export class SearchPromptComponent {
  /**
   * @param {import('../../infrastructure/adapters/in/controllers/AdvisorController.js').AdvisorController} advisorController
   */
  constructor(advisorController) {
    this.advisor = advisorController;
  }

  _escapeHtml(text) {
    return String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  _renderValidationPanel(state) {
    const catalog = state.promptCatalog;
    const analysis = state.promptAnalysis;
    const sectorsCount = catalog?.sectors?.length || 0;
    const assetsCount = catalog?.assets?.length || 0;
    const cacheSource = state.promptCatalogSource === 'local_cache'
      ? 'Caché local'
      : (state.promptCatalogSource === 'network' ? 'Endpoints en vivo' : 'Catálogo');

    const statusBadge = state.isCatalogLoading
      ? `<span class="text-[11px] text-slate-400 flex items-center gap-1.5"><i class="fas fa-spinner fa-spin text-emerald-400"></i> Sincronizando catálogo...</span>`
      : (catalog
          ? `<span class="text-[11px] text-slate-400 flex items-center gap-1.5" id="catalog-cache-badge"><i class="fas fa-database text-emerald-400/80"></i> ${cacheSource}: ${sectorsCount} sectores · ${assetsCount} activos</span>`
          : `<span class="text-[11px] text-slate-500">Catálogo de mercado listo</span>`);

    if (!analysis && !(state.promptDraft || '').trim()) {
      return `
        <div class="w-full mt-2.5 px-3 py-2 rounded-xl bg-slate-900/50 border border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
          ${statusBadge}
          <span class="text-[11px] text-slate-500">Escribe para detectar si tu consulta es General, Sectorial o de Activo específico</span>
        </div>
      `;
    }

    let intentBadge = `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-800 text-slate-300 border border-slate-700">${this._escapeHtml(analysis?.categoryLabel || 'Analizando')}</span>`;
    if (analysis?.classifiedIntent === 'INTENT_MACRO') {
      intentBadge = `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"><i class="fas fa-globe mr-1"></i>General (Macro)</span>`;
    } else if (analysis?.classifiedIntent === 'INTENT_SECTORIAL') {
      intentBadge = `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30"><i class="fas fa-layer-group mr-1"></i>Sectorial</span>`;
    } else if (analysis?.classifiedIntent === 'INTENT_ACTIVO') {
      intentBadge = `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30"><i class="fas fa-crosshairs mr-1"></i>Específico</span>`;
    } else if (state.isClassifyingRemote) {
      intentBadge = `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30"><i class="fas fa-spinner fa-spin mr-1"></i>Consultando mercado...</span>`;
    }

    const detailPills = [];
    if (analysis?.parsedSector) {
      const chg = analysis.sectorChange !== null && analysis.sectorChange !== undefined
        ? ` (${analysis.sectorChange >= 0 ? '+' : ''}${Number(analysis.sectorChange).toFixed(2)}%)`
        : '';
      detailPills.push(`<span class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-800/90 text-slate-200 border border-slate-700">Sector: ${this._escapeHtml(analysis.parsedSector)}${chg}</span>`);
    }
    if (analysis?.parsedTicker) {
      const typeTxt = analysis.assetTypeLabel ? ` · ${this._escapeHtml(analysis.assetTypeLabel)}` : '';
      detailPills.push(`<span class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-800/90 text-cyan-200 border border-cyan-500/30">${this._escapeHtml(analysis.assetName || analysis.parsedTicker)} (${this._escapeHtml(analysis.parsedTicker)})${typeTxt}</span>`);
    }
    if (analysis?.parsedAmount) {
      detailPills.push(`<span class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-800/90 text-emerald-300 border border-emerald-500/30">Monto: $${Number(analysis.parsedAmount).toLocaleString('en-US')}</span>`);
    }

    return `
      <div class="w-full mt-2.5 px-3.5 py-2.5 rounded-xl bg-slate-900/70 border border-slate-800 flex flex-col gap-1.5 text-xs">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            ${intentBadge}
            ${detailPills.join('')}
          </div>
          ${statusBadge}
        </div>
        ${analysis?.summary ? `<p class="text-[11px] text-slate-400">${this._escapeHtml(analysis.summary)}</p>` : ''}
      </div>
    `;
  }

  updateValidationPanel(container) {
    const panel = container?.querySelector('#prompt-validation-panel');
    if (panel) {
      panel.innerHTML = this._renderValidationPanel(globalAppState.get());
    }
  }

  render(state) {
    const hasResults = Boolean(state.predictionIntent);
    const currentInputValue = state.promptDraft || state.predictionIntent?.rawPrompt || '';

    return `
      <div class="w-full max-w-3xl ${hasResults ? 'mb-4' : 'mb-8'} flex flex-col items-center animate-fade-in" id="search-container">
        
        <div class="text-center mb-6" id="main-title-container">
          <span class="text-xs font-bold uppercase tracking-widest px-3 py-1 rounded-full bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 mb-3 inline-block">
            <i class="fas fa-robot mr-1"></i> Consejero Financiero Cuantitativo
          </span>
          <h1 class="text-3xl sm:text-5xl font-black text-white tracking-tight leading-tight mt-1" id="main-title">
            ¿Qué movimiento deseas <span class="text-gradient-emerald">ejecutar hoy?</span>
          </h1>
          <p class="text-sm text-slate-400 mt-2 max-w-xl mx-auto" id="main-subtitle">
            Ingresa tu monto de inversión, sector o activo objetivo. Validamos tu intención en vivo y generamos un plan cuantitativo con puntos de entrada y control de riesgo.
          </p>
        </div>
        
        <!-- Dynamic Prompt Input -->
        <div class="w-full relative glass-card rounded-2xl p-2.5 transition-all focus-within:border-fintech-emerald focus-within:ring-2 focus-within:ring-fintech-emerald/20 flex flex-col sm:flex-row items-center gap-2 shadow-fintech-card">
          <div class="hidden sm:flex items-center pl-3 text-fintech-emerald">
            <i class="fas fa-coins text-xl"></i>
          </div>
          <input 
            id="prompt-input" 
            type="text" 
            class="w-full bg-transparent border-none outline-none text-white px-3 py-3 text-base sm:text-lg placeholder-slate-500 font-medium" 
            placeholder="Ej: Deseo invertir $20,000, sector tecnología o analizar Spotify..."
            value="${this._escapeHtml(currentInputValue)}"
          />
          <button 
            id="btn-generate-plan" 
            class="w-full sm:w-auto px-7 py-3.5 bg-gradient-to-r from-fintech-emerald to-emerald-600 hover:from-emerald-400 hover:to-fintech-emerald text-slate-950 font-extrabold rounded-xl transition-all shadow-glow-emerald shrink-0 flex items-center justify-center gap-2 text-sm tracking-wide cursor-pointer"
          >
            <span>Generar Plan</span> <i class="fas fa-arrow-right text-xs"></i>
          </button>
        </div>

        <!-- Panel reactivo de catalogación del prompt en caché local -->
        <div id="prompt-validation-panel" class="w-full">
          ${this._renderValidationPanel(state)}
        </div>

        <!-- Sugerencias de Clic Rápido -->
        <div id="suggestions" class="${hasResults ? 'hidden' : ''} mt-5 w-full">
          <p class="text-[11px] text-slate-400 uppercase tracking-wider font-bold mb-2.5 text-center">Consultas de alto impacto recomendadas:</p>
          <div class="flex flex-wrap justify-center gap-2">
            <button class="suggestion-chip text-xs px-3.5 py-2 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 text-slate-300 transition-all flex items-center gap-2 hover:border-emerald-500/50 cursor-pointer" data-prompt="Deseo invertir 20000 a mediano plazo">
              <i class="fas fa-vault text-emerald-400 text-xs"></i> "Invertir $20,000 a mediano plazo"
            </button>
            <button class="suggestion-chip text-xs px-3.5 py-2 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 text-slate-300 transition-all flex items-center gap-2 hover:border-indigo-500/50 cursor-pointer" data-prompt="Deseo invertir 7000 en el sector tecnologico">
              <i class="fas fa-laptop-code text-indigo-400 text-xs"></i> "Invertir $7,000 en tecnología"
            </button>
            <button class="suggestion-chip text-xs px-3.5 py-2 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 text-slate-300 transition-all flex items-center gap-2 hover:border-cyan-500/50 cursor-pointer" data-prompt="Analizar Apple">
              <i class="fas fa-crosshairs text-cyan-400 text-xs"></i> "Analizar Apple"
            </button>
          </div>
        </div>

      </div>
    `;
  }

  attachEvents(container) {
    const input = container.querySelector('#prompt-input');
    const submitBtn = container.querySelector('#btn-generate-plan');

    const handleSend = () => {
      const text = input ? input.value : '';
      this.advisor.submitPrompt(text);
    };

    if (submitBtn) {
      submitBtn.onclick = handleSend;
    }

    if (input) {
      input.oninput = (e) => {
        this.advisor.updatePromptDraft(e.target.value, () => {
          this.updateValidationPanel(container);
        });
      };
      input.onkeypress = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleSend();
        }
      };
    }

    const chips = container.querySelectorAll('.suggestion-chip');
    chips.forEach(chip => {
      chip.onclick = () => {
        const prompt = chip.getAttribute('data-prompt');
        if (input) input.value = prompt;
        this.advisor.updatePromptDraft(prompt, () => {
          this.updateValidationPanel(container);
        });
        this.advisor.submitPrompt(prompt);
      };
    });
  }
}
