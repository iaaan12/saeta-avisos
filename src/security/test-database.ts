const PRODUCTION_MARKERS = [
  'ep-little-snow-acvkgvia',
  'neondb'
];

export function assertSafeTestDatabaseUrl(rawUrl = process.env.DATABASE_URL_TEST): string {
  if (!rawUrl) throw new Error('Las pruebas mutantes requieren DATABASE_URL_TEST.');
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('DATABASE_URL_TEST no es una URL PostgreSQL válida.');
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('DATABASE_URL_TEST debe usar PostgreSQL.');
  }
  const normalized = `${parsed.hostname}${parsed.pathname}`.toLowerCase();
  if (PRODUCTION_MARKERS.some(marker => normalized.includes(marker))) {
    throw new Error('DATABASE_URL_TEST apunta a una base clasificada como producción.');
  }
  const localHost = ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname);
  const explicitlyTestNamed = /test|ci|sandbox|ephemeral/.test(parsed.pathname.toLowerCase());
  if (!localHost && !explicitlyTestNamed) {
    throw new Error('DATABASE_URL_TEST debe ser local o tener un nombre inequívoco de pruebas.');
  }
  if (rawUrl === process.env.DATABASE_URL && !localHost && process.env.NODE_ENV !== 'test') {
    throw new Error('DATABASE_URL_TEST coincide con DATABASE_URL fuera de un entorno de pruebas local.');
  }
  return rawUrl;
}
