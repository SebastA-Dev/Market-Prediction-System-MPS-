-- ==============================================================================
-- MPS (Market Prediction System) - Catálogo Inicial de Activos (Seed)
-- Idempotente: seguro ante re-ejecuciones
-- ==============================================================================

INSERT INTO asset (ticker, name, sector, is_active) VALUES
    ('AAPL', 'Apple Inc.', 'Tecnología', TRUE),
    ('MSFT', 'Microsoft Corp.', 'Tecnología', TRUE),
    ('NVDA', 'NVIDIA Corp.', 'Tecnología', TRUE),
    ('META', 'Meta Platforms Inc.', 'Tecnología', TRUE),
    ('SMH', 'VanEck Semiconductor ETF', 'Tecnología', TRUE),
    ('BTC-USD', 'Bitcoin USD', 'Cripto', TRUE),
    ('XOM', 'Exxon Mobil Corp.', 'Energía', TRUE),
    ('CVX', 'Chevron Corp.', 'Energía', TRUE),
    ('JPM', 'JPMorgan Chase & Co.', 'Finanzas', TRUE),
    ('BAC', 'Bank of America Corp.', 'Finanzas', TRUE),
    ('JNJ', 'Johnson & Johnson', 'Salud', TRUE),
    ('UNH', 'UnitedHealth Group Inc.', 'Salud', TRUE),
    ('PG', 'Procter & Gamble Co.', 'Consumo', TRUE),
    ('KO', 'The Coca-Cola Company', 'Consumo', TRUE),
    ('VOO', 'Vanguard S&P 500 ETF', 'Índices', TRUE),
    ('SCHD', 'Schwab US Dividend Equity ETF', 'Índices', TRUE),
    ('GLD', 'SPDR Gold Trust', 'Materias Primas', TRUE),
    ('FCX', 'Freeport-McMoRan Inc.', 'Materias Primas', TRUE),
    ('BIL', 'SPDR Bloomberg 1-3 Month T-Bill ETF', 'Renta Fija', TRUE),
    ('GSPC', 'S&P 500 Index', 'Índices', TRUE),
    ('IXIC', 'NASDAQ Composite', 'Índices', TRUE)
ON CONFLICT (ticker) DO NOTHING;
