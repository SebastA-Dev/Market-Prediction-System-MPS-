package com.mps.infrastructure.adapters.inbound.rest;

import com.mps.infrastructure.adapters.outbound.persistence.connection.DatabaseConnectionManager;
import io.micronaut.core.annotation.Introspected;
import io.micronaut.data.connection.annotation.Connectable;
import io.micronaut.http.HttpResponse;
import io.micronaut.http.HttpStatus;
import io.micronaut.http.annotation.Controller;
import io.micronaut.http.annotation.Get;
import io.micronaut.security.annotation.Secured;
import io.micronaut.security.rules.SecurityRule;
import io.micronaut.serde.annotation.Serdeable;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;

import java.time.Instant;
import java.util.Objects;

/**
 * Endpoint público de verificación de salud (healthcheck) del microservicio Java.
 * Comprueba la disponibilidad real de la conexión a PostgreSQL vía HikariCP.
 */
@Controller("/health")
@Secured(SecurityRule.IS_ANONYMOUS)
@Tag(name = "Salud", description = "Estado del servicio Java y conectividad con PostgreSQL")
public class HealthController {

    private final DatabaseConnectionManager databaseConnectionManager;

    public HealthController(DatabaseConnectionManager databaseConnectionManager) {
        this.databaseConnectionManager = Objects.requireNonNull(
                databaseConnectionManager,
                "DatabaseConnectionManager cannot be null"
        );
    }

    @Get
    @Operation(summary = "Verificar salud del servicio", description = "Comprueba que la aplicación y la base de datos estén operativas.")
    @ApiResponse(responseCode = "200", description = "Servicio y base de datos operativos")
    @ApiResponse(responseCode = "503", description = "Base de datos no disponible")
    public HttpResponse<HealthResponse> health() {
        boolean healthy;
        try {
            healthy = checkDatabase();
        } catch (Exception e) {
            healthy = false;
        }
        if (healthy) {
            return HttpResponse.ok(new HealthResponse("healthy", "up", Instant.now()));
        }
        return HttpResponse.<HealthResponse>status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(new HealthResponse("unhealthy", "down", Instant.now()));
    }

    @Connectable
    protected boolean checkDatabase() {
        return databaseConnectionManager.isConnectionHealthy();
    }

    @Serdeable
    @Introspected
    public record HealthResponse(String status, String database, Instant timestamp) {
    }
}
