# Security review

## Rules
- Access: every endpoint and action checks authentication, permission and ownership on the server.
- Input: queries are parameterized; shell commands, file paths, URLs, redirects and HTML are not built from raw input.
- Uploads: type, size and location are limited; files cannot be executed.
- Secrets: none in code, logs, errors or client bundles.
- Data: responses return only the needed fields; personal data is not logged.
- Sessions and tokens: expiry, CSRF protection and secure cookies where they apply.
- Dependencies: new packages are necessary, maintained and from a trusted source.
- Describe how each problem could be abused and how to fix it. Do not run attacks against real systems.
