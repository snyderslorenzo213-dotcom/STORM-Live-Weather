export class AppError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const badRequest = (message, code = 'bad_request') => new AppError(400, code, message);
export const unauthorized = (message = 'Sign in required.') => new AppError(401, 'unauthorized', message);
export const forbidden = (message = 'Not allowed.') => new AppError(403, 'forbidden', message);
export const notFound = (message = 'Not found.') => new AppError(404, 'not_found', message);
export const conflict = (message, code = 'conflict') => new AppError(409, code, message);
export const tooMany = (message = 'Too many attempts. Try again shortly.') => new AppError(429, 'rate_limited', message);
export const upstream = (message, code = 'upstream_error') => new AppError(502, code, message);

export function asyncRoute(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

export function errorHandler(err, req, res, _next) {
  if (res.headersSent) {
    try {
      res.end();
    } catch {
      /* ignore */
    }
    return;
  }
  const status = err.status || 500;
  if (status >= 500) console.error('[api]', req.method, req.path, err);
  res.status(status).json({
    error: {
      code: err.code || 'internal_error',
      message: status >= 500 && !err.code ? 'Something went wrong.' : err.message,
      ...(err.extra || {}),
    },
  });
}
