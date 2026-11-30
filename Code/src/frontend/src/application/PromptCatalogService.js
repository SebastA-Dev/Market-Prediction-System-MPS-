/**
 * Servicio de Aplicación: PromptCatalogService
 * Gestiona el catálogo dinámico por usuario en localStorage (sin diccionarios fijos)
 * y ejecuta análisis de texto local en tiempo real sobre sectores, industrias y activos.
 */

const LINGUISTIC_STOPWORDS = new Set([
  'deseo', 'quiero', 'quisiera', 'necesito', 'busco', 'puedo', 'debo', 'me', 'gustaria',
  'invertir', 'inversion', 'inversiones', 'analizar', 'analisis', 'evaluar', 'evaluacion',
  'revisar', 'consultar', 'ver', 'mostrar', 'dame', 'generar', 'plan', 'comprar', 'vender',
  'apostar', 'poner', 'meter', 'colocar', 'destinar', 'asignar', 'diversificar', 'ahorrar',
  'en', 'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'al', 'a',
  'para', 'por', 'con', 'sin', 'sobre', 'hacia', 'entre', 'como', 'que', 'cual', 'mi',
  'mis', 'tu', 'su', 'sus', 'y', 'o', 'e', 'u', 'si', 'no', 'mas', 'menos',
  'plazo', 'corto', 'mediano', 'medio', 'largo', 'tiempo', 'meses', 'anos', 'dias',
  'dolares', 'dolar', 'usd', 'pesos', 'euros', 'eur', 'dinero', 'capital', 'monto',
  'presupuesto', 'portafolio', 'cartera', 'mercado', 'bursatil', 'bolsa', 'general',
  'sector', 'sectores', 'sectorial', 'industria', 'industrias', 'area', 'rubro',
  'activo', 'activos', 'accion', 'acciones', 'empresa', 'empresas', 'compania',
  'especifico', 'especifica', 'concreto', 'concreta', 'tipo', 'cosa', 'algo',
  'want', 'would', 'like', 'invest', 'investing', 'analyze', 'buy', 'sell', 'into',
  'the', 'for', 'with', 'long', 'short', 'term', 'portfolio', 'market', 'stock', 'stocks'
]);

const MACRO_HINT_TERMS = new Set([
  'invertir', 'inversion', 'portafolio', 'cartera', 'diversificar', 'capital',
  'ahorrar', 'ahorro', 'mercado', 'general', 'macro', 'plazo', 'presupuesto',
  'invest', 'portfolio', 'diversify', 'market'
]);

const SECTOR_HINT_TERMS = new Set(['sector', 'sectores', 'sectorial', 'industria', 'industrias', 'rubro']);

function stripAccents(text) {
  return String(text || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeText(text) {
  return stripAccents(text)
    .toLowerCase()
    .replace(/[^a-z0-9.\-\s$]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stemToken(token) {
  const t = stripAccents(token).toLowerCase().trim();
  if (t.length <= 4) return t;
  const suffixes = ['ices', 'es', 'as', 'ico', 'ica', 'icos', 'icas', 'cion', 'tion', 'ial', 'ies', 'ia', 'ores', 'er', 's', 'y', 'o', 'a'];
  for (const sfx of suffixes) {
    if (t.endsWith(sfx) && t.length - sfx.length >= 5) {
      return t.slice(0, t.length - sfx.length);
    }
  }
  return t;
}

function diceBigrams(a, b) {
  if (a === b) return 1.0;
  if (a.length < 2 || b.length < 2) return 0.0;
  const counts = new Map();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    counts.set(bg, (counts.get(bg) || 0) + 1);
  }
  let hits = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const cur = counts.get(bg) || 0;
    if (cur > 0) {
      counts.set(bg, cur - 1);
      hits++;
    }
  }
  return (2 * hits) / ((a.length - 1) + (b.length - 1));
}

function tokenSimilarity(a, b) {
  const aNorm = stripAccents(a).toLowerCase().trim();
  const bNorm = stripAccents(b).toLowerCase().trim();
  if (!aNorm || !bNorm) return 0.0;
  if (aNorm === bNorm) return 1.0;

  const stemA = stemToken(aNorm);
  const stemB = stemToken(bNorm);
  if (stemA === stemB && stemA.length >= 4) return 0.96;

  const rawSim = diceBigrams(aNorm, bNorm);
  const stemSim = diceBigrams(stemA, stemB);
  let bonus = 0.0;
  if (Math.min(aNorm.length, bNorm.length) >= 5 && (aNorm.startsWith(bNorm.slice(0, 5)) || bNorm.startsWith(aNorm.slice(0, 5)))) {
    bonus = 0.06;
  }
  return Math.min(1.0, Math.max(rawSim, stemSim) + bonus);
}

function extractAmount(prompt) {
  const regex = /(?:\$\s*)?(\d{1,3}(?:[,\s]\d{3})+|\d+(?:\.\d+)?)\s*(k|mil|m)?\b/gi;
  let match;
  while ((match = regex.exec(prompt || '')) !== null) {
    const rawNum = match[1].replace(/[,\s]/g, '');
    const suffix = (match[2] || '').toLowerCase();
    let val = parseFloat(rawNum);
    if (isNaN(val) || val <= 0) continue;
    if (suffix === 'k' || suffix === 'mil') val *= 1000;
    else if (suffix === 'm') val *= 1000000;
    return Math.round(val * 100) / 100;
  }
  return null;
}

function extractCandidates(normPrompt) {
  const rawTokens = (normPrompt.match(/[a-z0-9.\-]+/g) || []).filter(
    tok => !/^\d+(?:\.\d+)?[km]?$/.test(tok)
  );
  const keywords = rawTokens.filter(tok => !LINGUISTIC_STOPWORDS.has(tok) && tok.length >= 2);
  const phrases = [];
  for (let i = 0; i < keywords.length; i++) {
    if (i + 1 < keywords.length) {
      phrases.push(`${keywords[i]} ${keywords[i + 1]}`);
    }
    phrases.push(keywords[i]);
  }
  return { rawTokens, phrases };
}

export class PromptCatalogService {
  /**
   * @param {import('../domain/ports/out/IPredictionRepositoryPort.js').IPredictionRepositoryPort} predictionRepository
   * @param {import('../domain/ports/out/INotificationAndStoragePorts.js').IStoragePort} storageAdapter
   */
  constructor(predictionRepository, storageAdapter) {
    this.predictionRepository = predictionRepository;
    this.storage = storageAdapter;
    this.defaultTtlMs = 30 * 60 * 1000;
  }

  _cacheKey(userId) {
    const cleanId = (userId && String(userId).trim()) ? String(userId).trim() : 'guest';
    return `mps_prompt_catalog_${cleanId}`;
  }

  readLocalCatalog(userId) {
    const raw = this.storage.getItem(this._cacheKey(userId));
    if (!raw) return null;
    try {
      const entry = JSON.parse(raw);
      if (!entry || !entry.catalog) return null;
      const ttlMs = (entry.ttlSeconds ? entry.ttlSeconds * 1000 : this.defaultTtlMs);
      const isExpired = !entry.cachedAt || (Date.now() - entry.cachedAt) > ttlMs;
      return isExpired ? null : entry.catalog;
    } catch {
      return null;
    }
  }

  saveLocalCatalog(userId, catalog) {
    if (!catalog) return;
    const entry = {
      cachedAt: Date.now(),
      ttlSeconds: catalog.ttl_seconds || 1800,
      catalog
    };
    this.storage.setItem(this._cacheKey(userId), JSON.stringify(entry));
  }

  async loadCatalog(userId = 'guest', { forceRefresh = false } = {}) {
    if (!forceRefresh) {
      const cached = this.readLocalCatalog(userId);
      if (cached) {
        return { catalog: cached, source: 'local_cache' };
      }
    }
    const catalog = await this.predictionRepository.fetchIntentCatalog(forceRefresh);
    this.saveLocalCatalog(userId, catalog);
    return { catalog, source: 'network' };
  }

  upsertClassificationAsset(userId, classification) {
    if (!classification || !classification.parsed_ticker) return null;
    const catalog = this.readLocalCatalog(userId);
    if (!catalog) return null;
    const sym = String(classification.parsed_ticker).toUpperCase();
    const exists = (catalog.assets || []).some(a => a.symbol === sym);
    if (!exists) {
      const nextCatalog = {
        ...catalog,
        assets: [
          ...(catalog.assets || []),
          {
            symbol: sym,
            short_symbol: sym.split('-')[0],
            name: classification.asset_name || sym,
            asset_type: classification.asset_type || 'EQUITY',
            asset_type_label: classification.asset_type_label || 'Acción',
            sector: classification.parsed_sector || '',
            industry: '',
            exchange: '',
            source: classification.match_source || 'live_classify'
          }
        ]
      };
      this.saveLocalCatalog(userId, nextCatalog);
      return nextCatalog;
    }
    return catalog;
  }

  async classifyRemotely(prompt, userId = null) {
    return await this.predictionRepository.classifyPrompt(prompt, userId);
  }

  analyzeTextLocally(prompt, catalog) {
    const rawPrompt = (prompt || '').trim();
    if (!rawPrompt) {
      return null;
    }

    const normPrompt = normalizeText(rawPrompt);
    const parsedAmount = extractAmount(rawPrompt);
    const { rawTokens, phrases } = extractCandidates(normPrompt);
    const hasSectorCue = rawTokens.some(t => SECTOR_HINT_TERMS.has(t));
    const hasMacroCue = parsedAmount !== null || rawTokens.some(t => MACRO_HINT_TERMS.has(t));

    const assets = catalog?.assets || [];
    const sectors = catalog?.sectors || [];
    const industries = catalog?.industries || [];

    // 1. Buscar coincidencia en activos cacheados del catálogo
    let bestAsset = null;
    let bestAssetScore = 0.0;
    for (const asset of assets) {
      const sym = (asset.symbol || '').toLowerCase();
      const shortSym = (asset.short_symbol || '').toLowerCase();
      const normName = normalizeText(asset.name || '');
      const nameWords = normName.split(' ').filter(w => w.length >= 3);
      let score = 0.0;

      if (rawTokens.some(t => t === sym || t === shortSym)) {
        score = 1.0;
      } else {
        for (const cand of phrases) {
          if (cand === normName && cand.length >= 3) {
            score = Math.max(score, 0.98);
          } else if (nameWords.includes(cand) && cand.length >= 4) {
            score = Math.max(score, 0.92);
          }
          for (const nw of nameWords) {
            if (cand.length >= 4 && nw.length >= 4) {
              const sim = tokenSimilarity(cand, nw);
              if (sim >= 0.84) {
                score = Math.max(score, sim * 0.92);
              }
            }
          }
        }
      }
      if (score > bestAssetScore) {
        bestAssetScore = score;
        bestAsset = asset;
      }
    }

    // 2. Buscar coincidencia en sectores/industrias cacheadas
    const sectorTargets = [
      ...sectors.map(s => ({ name: s.name, avgChange: s.average_change ?? null })),
      ...industries.map(i => ({ name: i.name, avgChange: null }))
    ];
    let bestSector = null;
    let bestSectorScore = 0.0;
    for (const cand of phrases) {
      if (cand.length < 4) continue;
      const candWords = cand.split(' ');
      for (const target of sectorTargets) {
        const normTarget = normalizeText(target.name);
        const targetWords = normTarget.split(' ');
        let score = tokenSimilarity(cand, normTarget);
        for (const cw of candWords) {
          if (cw.length < 4) continue;
          for (const tw of targetWords) {
            if (tw.length < 4) continue;
            score = Math.max(score, tokenSimilarity(cw, tw));
          }
        }
        if (score >= 0.78 && score > bestSectorScore) {
          bestSectorScore = score;
          bestSector = target;
        }
      }
    }

    if (bestAsset && bestAssetScore >= 0.95 && !(hasSectorCue && bestSectorScore >= 0.9)) {
      return {
        valid: true,
        classifiedIntent: 'INTENT_ACTIVO',
        categoryLabel: `Específico (${bestAsset.asset_type_label || 'Activo'})`,
        parsedAmount,
        parsedSector: bestAsset.sector || null,
        parsedTicker: bestAsset.symbol,
        assetName: bestAsset.name,
        assetType: bestAsset.asset_type,
        assetTypeLabel: bestAsset.asset_type_label || 'Activo',
        sectorChange: null,
        needsRemoteLookup: false,
        summary: `Activo específico: ${bestAsset.name} (${bestAsset.symbol}) · ${bestAsset.asset_type_label}.`
      };
    }

    if (bestSector && (hasSectorCue || bestSectorScore >= Math.max(0.80, bestAssetScore))) {
      const chgTxt = bestSector.avgChange !== null && bestSector.avgChange !== undefined
        ? ` (${bestSector.avgChange >= 0 ? '+' : ''}${Number(bestSector.avgChange).toFixed(2)}% hoy)`
        : '';
      return {
        valid: true,
        classifiedIntent: 'INTENT_SECTORIAL',
        categoryLabel: `Sectorial (${bestSector.name})`,
        parsedAmount,
        parsedSector: bestSector.name,
        parsedTicker: null,
        assetName: null,
        assetType: 'SECTOR',
        assetTypeLabel: 'Sector',
        sectorChange: bestSector.avgChange ?? null,
        needsRemoteLookup: false,
        summary: `Consulta sectorial: ${bestSector.name}${chgTxt}.`
      };
    }

    if (bestAsset && bestAssetScore >= 0.84) {
      return {
        valid: true,
        classifiedIntent: 'INTENT_ACTIVO',
        categoryLabel: `Específico (${bestAsset.asset_type_label || 'Activo'})`,
        parsedAmount,
        parsedSector: bestAsset.sector || null,
        parsedTicker: bestAsset.symbol,
        assetName: bestAsset.name,
        assetType: bestAsset.asset_type,
        assetTypeLabel: bestAsset.asset_type_label || 'Activo',
        sectorChange: null,
        needsRemoteLookup: false,
        summary: `Activo específico: ${bestAsset.name} (${bestAsset.symbol}) · ${bestAsset.asset_type_label}.`
      };
    }

    if (phrases.length > 0) {
      return {
        valid: false,
        classifiedIntent: null,
        categoryLabel: 'Analizando en mercado...',
        parsedAmount,
        parsedSector: null,
        parsedTicker: null,
        assetName: null,
        assetType: null,
        assetTypeLabel: null,
        sectorChange: null,
        needsRemoteLookup: true,
        summary: `Buscando "${phrases[0]}" en el catálogo de mercado en vivo...`
      };
    }

    if (hasMacroCue) {
      const amtStr = parsedAmount ? ` ($${parsedAmount.toLocaleString('en-US')})` : '';
      return {
        valid: true,
        classifiedIntent: 'INTENT_MACRO',
        categoryLabel: 'General (Portafolio Macro)',
        parsedAmount,
        parsedSector: null,
        parsedTicker: null,
        assetName: null,
        assetType: 'MACRO',
        assetTypeLabel: 'Portafolio Diversificado',
        sectorChange: null,
        needsRemoteLookup: false,
        summary: `Estrategia general diversificada${amtStr}.`
      };
    }

    return {
      valid: false,
      classifiedIntent: null,
      categoryLabel: 'Necesita más detalle',
      parsedAmount,
      parsedSector: null,
      parsedTicker: null,
      assetName: null,
      assetType: null,
      assetTypeLabel: null,
      sectorChange: null,
      needsRemoteLookup: false,
      summary: 'Indica un monto para estrategia general, un sector o un activo concreto.'
    };
  }
}
