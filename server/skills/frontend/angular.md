# Angular

## Before coding
- Check `package.json` for the Angular version. Standalone components, signals and `@if`/`@for` depend on it.
- Follow the project's choice of NgModules or standalone, and of RxJS, signals or a store.

## Rules
- Keep components thin; put data access and business logic in services.
- Use typed reactive forms for anything beyond a simple form.
- Unsubscribe with the `async` pipe, `takeUntilDestroyed` or the project's pattern. Avoid nested subscriptions.
- Choose RxJS operators deliberately: `switchMap` for search, `concatMap` or `exhaustMap` for writes.
- With `OnPush`, do not mutate inputs.
- Track list items by a stable id. Do not call expensive functions from templates.
- Lazy-load feature routes; use interceptors for auth headers and shared error handling.
- Do not use `bypassSecurityTrust*` for user content.

## Checks
- Test components and services with the existing runner and mocked HTTP.
- Run `ng lint` when configured, tests and a production build.
