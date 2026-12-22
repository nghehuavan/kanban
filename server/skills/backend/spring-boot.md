# Spring Boot

## Before coding
- Check the Spring Boot and Java versions. Boot 3 and later use `jakarta.*`; Boot 2 uses `javax.*`.
- Follow the existing layers, and the choice of MVC or WebFlux. Never block inside WebFlux.

## Rules
- Use constructor injection. Keep controllers thin and logic in services.
- Validate request DTOs with `@Valid`. Do not expose JPA entities in APIs.
- Handle errors in `@RestControllerAdvice` with one consistent format.
- Put `@Transactional` on service methods. Self-calls bypass it, and by default only unchecked exceptions roll back.
- Avoid N+1 with fetch joins, entity graphs or projections; paginate lists.
- Use `@Version` for contested updates.
- Change the schema with Flyway or Liquibase, never with `ddl-auto=update` in production.
- Deny by default in `SecurityFilterChain` and check ownership. Keep CSRF protection for cookie-based sessions.
- Limit exposed actuator endpoints and keep secrets outside the repository.

## Checks
- Prefer slice tests (`@WebMvcTest`, `@DataJpaTest`); use `@SpringBootTest` where integration matters.
- Run the wrapper's full build and tests.
