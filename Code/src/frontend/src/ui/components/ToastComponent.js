import { globalAppState } from '../../infrastructure/adapters/in/state/AppState.js';

const TOAST_VARIANTS = {
  success: {
    border: 'border-emerald-500/50 bg-slate-900/95',
    icon: 'fa-circle-check text-emerald-400',
    defaultTitle: 'Operación exitosa',
    titleColor: 'text-emerald-300'
  },
  error: {
    border: 'border-rose-500/60 bg-slate-900/95',
    icon: 'fa-circle-xmark text-rose-400',
    defaultTitle: 'Error',
    titleColor: 'text-rose-300'
  },
  warning: {
    border: 'border-amber-500/50 bg-slate-900/95',
    icon: 'fa-triangle-exclamation text-amber-400',
    defaultTitle: 'Aviso de validación',
    titleColor: 'text-amber-300'
  },
  info: {
    border: 'border-indigo-500/50 bg-slate-900/95',
    icon: 'fa-circle-info text-indigo-400',
    defaultTitle: 'Información',
    titleColor: 'text-indigo-300'
  }
};

/**
 * Componente: ToastComponent
 * Sistema global de alertas y notificaciones en tiempo real con 4 severidades y cierre manual.
 */
export class ToastComponent {
  render(state) {
    const toasts = state.toasts || [];
    if (toasts.length === 0) {
      return `<div id="toast-container" aria-live="polite" aria-atomic="false" class="fixed bottom-6 right-6 z-[90] space-y-2.5 max-w-sm w-full px-4 sm:px-0 pointer-events-none"></div>`;
    }

    return `
      <div id="toast-container" aria-live="polite" aria-atomic="false" class="fixed bottom-6 right-6 z-[90] space-y-2.5 max-w-sm w-full px-4 sm:px-0 pointer-events-none">
        ${toasts.map(t => {
          const variant = TOAST_VARIANTS[t.type] || TOAST_VARIANTS.info;
          const title = t.title || variant.defaultTitle;
          return `
            <div role="alert" class="p-3.5 rounded-xl glass-card text-xs text-white border ${variant.border} shadow-2xl flex items-start gap-3 animate-slide-up pointer-events-auto">
              <i class="fas ${variant.icon} text-sm mt-0.5 shrink-0"></i>
              <div class="flex-1 min-w-0">
                <div class="font-bold ${variant.titleColor} text-[11px] uppercase tracking-wide">${title}</div>
                <p class="text-xs text-slate-200 leading-snug mt-0.5 break-words">${t.message}</p>
              </div>
              <button type="button" class="btn-dismiss-toast w-6 h-6 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center shrink-0 cursor-pointer" data-toast-id="${t.id}" aria-label="Cerrar alerta">
                <i class="fas fa-times text-[10px]"></i>
              </button>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  attachEvents(container) {
    const buttons = container.querySelectorAll('.btn-dismiss-toast');
    buttons.forEach(btn => {
      btn.onclick = () => {
        const id = Number(btn.getAttribute('data-toast-id'));
        if (!Number.isNaN(id)) {
          globalAppState.dismissToast(id);
        }
      };
    });
  }
}
