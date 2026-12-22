# Django

## Before coding
- Check the Django version, installed apps, user model and whether Django REST Framework is used.

## Rules
- Use `select_related` and `prefetch_related` to avoid N+1; paginate lists.
- Validate with forms or serializers; list fields explicitly, never `__all__` for writable data.
- Check permissions in every view, and filter querysets by what the user may access.
- Use `transaction.atomic` for related writes, `select_for_update` or `F()` for concurrent updates, and `on_commit` for tasks.
- Refer to the user model with `get_user_model()` or `settings.AUTH_USER_MODEL`.
- Put constraints and indexes in the model. Create new migrations instead of editing applied ones.
- Use the ORM or parameterized `raw()`. Avoid `mark_safe` with user content and keep CSRF protection on.
- Use `timezone.now()`, not `datetime.now()`.
- Do not call blocking ORM methods from async views.

## Checks
- Run `manage.py check`, `makemigrations --check`, lint and the tests, including permission failures.
