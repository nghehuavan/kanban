/** An error with the HTTP status the API should answer with */
export const httpError = (status, message) => Object.assign(new Error(message), { status });
