import {
  IGetPortfolioUseCase,
  IDeletePortfolioItemUseCase,
  ISavePortfolioItemUseCase
} from '../domain/ports/in/IPortfolioUseCases.js';
import { PortfolioItem } from '../domain/models/PortfolioItem.js';

/**
 * Servicio de Aplicación: PortfolioApplicationService
 * Gestiona las operaciones de portafolio respetando los puertos y adaptadores.
 */
export class PortfolioApplicationService {
  /**
   * @param {import('../domain/ports/out/IPortfolioRepositoryPort.js').IPortfolioRepositoryPort} portfolioRepository
   * @param {import('../domain/ports/out/INotificationAndStoragePorts.js').IStoragePort} storagePort
   */
  constructor(portfolioRepository, storagePort) {
    this.portfolioRepository = portfolioRepository;
    this.storagePort = storagePort;
  }

  _getToken() {
    return this.storagePort.getItem('mps_auth_token') || null;
  }

  /**
   * Obtiene la lista de inversiones del portafolio desde Micronaut GET /api/v1/portfolio.
   * Si no existe sesión autenticada, retorna lista vacía (sin mocks).
   * @returns {Promise<PortfolioItem[]>}
   */
  async getPortfolio() {
    const token = this._getToken();
    if (!token) {
      return [];
    }

    const remoteItems = await this.portfolioRepository.getPortfolio(token);
    this.storagePort.setItem('mps_portfolio_cache', JSON.stringify(remoteItems));
    return remoteItems;
  }

  /**
   * Elimina un activo del portafolio del usuario en PostgreSQL (DELETE /api/v1/portfolio/{ticker}).
   * @param {string} ticker
   * @returns {Promise<boolean>}
   */
  async deleteItem(ticker) {
    const token = this._getToken();
    if (!token) {
      const error = new Error('Debes iniciar sesión para gestionar tu portafolio.');
      error.status = 401;
      throw error;
    }

    await this.portfolioRepository.deleteFromPortfolio(ticker, token);
    const items = await this.getPortfolio();
    this.storagePort.setItem('mps_portfolio_cache', JSON.stringify(items));
    return true;
  }

  /**
   * Agrega o actualiza un activo seguido en PostgreSQL (POST /api/v1/portfolio).
   * @param {PortfolioItem} item
   * @returns {Promise<PortfolioItem>}
   */
  async saveItem(item) {
    const token = this._getToken();
    if (!token) {
      const error = new Error('Debes iniciar sesión para gestionar tu portafolio.');
      error.status = 401;
      throw error;
    }

    const saved = await this.portfolioRepository.saveToPortfolio(item, token);
    const items = await this.getPortfolio();
    this.storagePort.setItem('mps_portfolio_cache', JSON.stringify(items));
    return saved;
  }

  clearCache() {
    this.storagePort.removeItem('mps_portfolio_cache');
  }
}
