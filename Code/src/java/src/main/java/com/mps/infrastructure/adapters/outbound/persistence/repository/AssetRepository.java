package com.mps.infrastructure.adapters.outbound.persistence.repository;

import com.mps.infrastructure.adapters.outbound.persistence.entity.AssetEntity;
import io.micronaut.data.annotation.Repository;
import io.micronaut.data.repository.CrudRepository;

/**
 * Repositorio Micronaut Data (ORM) para el catálogo de activos ('asset').
 */
@Repository
public interface AssetRepository extends CrudRepository<AssetEntity, String> {
}
