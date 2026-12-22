# Python

## Before coding
- Check the Python version, dependency tool and lint settings in `pyproject.toml` or the requirements files.
- Use the project's virtual environment; do not install packages globally.

## Rules
- Use only syntax supported by that version; follow the configured formatter.
- Add type hints to new public functions.
- Do not use mutable default arguments. Compare with `None` using `is`.
- Use context managers for files, locks and connections.
- Catch specific exceptions and chain them with `raise ... from`.
- Do not run blocking I/O inside `async` code. Set timeouts on network calls.
- Use timezone-aware datetimes and `Decimal` for money.
- Never use `eval` or `pickle` on untrusted data, or `shell=True` with input. Use `yaml.safe_load` and parameterized SQL.

## Checks
- Run the configured Ruff, Black or Flake8, mypy or Pyright, and pytest.
