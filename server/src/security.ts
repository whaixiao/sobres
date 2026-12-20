import type { RequestHandler } from 'express';

/** Cabeceras de seguridad (lo esencial de helmet, sin dependencia). */
export const securityHeaders: RequestHandler = (_req, res, next) => {
  res.set({
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains', // fuerza HTTPS: frena suplantaciones por http
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY', // nadie puede incrustar la app en otra web (clickjacking)
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'",
  });
  next();
};

/**
 * Límite de peticiones por IP en una ventana de tiempo (frena bots y registros masivos).
 * shortcut: en memoria, se reinicia con el servidor y no se comparte entre instancias; con varias, pasarlo a la base de datos.
 */
export function rateLimit(max: number, windowMs: number, message = 'Demasiadas peticiones. Prueba de nuevo en unos minutos.'): RequestHandler {
  const hits = new Map<string, { count: number; reset: number }>();
  return (req, res, next) => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k); // sin esto el mapa crecería sin límite
    const key = req.ip ?? 'unknown';
    const h = hits.get(key) ?? { count: 0, reset: now + windowMs };
    h.count++;
    hits.set(key, h);
    if (h.count > max) {
      res.set('Retry-After', String(Math.ceil((h.reset - now) / 1000)));
      return res.status(429).json({ error: message });
    }
    next();
  };
}
