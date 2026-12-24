import crypto from 'crypto';

export interface SaetaSaldoItem {
  label: string;
  value: string;
}

export interface SaetaSaldoResponse {
  error: number;
  mensaje: string | null;
  numeroTarjeta: string;
  tipoTarjeta: string;
  estadoTarjeta: string;
  fechaSaldo: string;
  saldos: SaetaSaldoItem[];
}

export interface CaptchaSession {
  sessionCookie: string;
  captchaImageBuffer: Buffer;
  captchaCacheKey: string;
}

const getBaseUrl = () => process.env.SAETA_BASE_URL || 'https://salta.miredbus.com.ar';

export async function createSaetaSession(): Promise<string> {
  const response = await fetch(getBaseUrl(), {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36',
      'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8'
    }
  });
  
  const cookies = response.headers.getSetCookie();
  if (!cookies || cookies.length === 0) {
    throw new Error('No se pudo establecer una sesión con MiRedBus. Intentá más tarde.');
  }

  const sessionCookie = cookies.map(c => c.split(';')[0]).join('; ');
  return sessionCookie;
}

export async function fetchCaptcha(sessionCookie: string): Promise<{ imageBuffer: Buffer; cacheKey: string; finalSessionCookie: string }> {
  const cacheKey = crypto.randomBytes(8).toString('hex');
  const captchaUrl = `${getBaseUrl()}/captcha.png?cache=${cacheKey}`;

  const response = await fetch(captchaUrl, {
    method: 'GET',
    headers: {
      'cookie': sessionCookie,
      'accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36',
      'Referer': `${getBaseUrl()}/`
    }
  });

  if (!response.ok) {
    throw new Error(`Error al obtener el captcha: HTTP ${response.status}`);
  }

  const contentType = response.headers.get('content-type');
  if (contentType && !contentType.includes('image/')) {
    throw new Error('El servidor no devolvió una imagen para el captcha.');
  }

  const arrayBuffer = await response.arrayBuffer();
  const imageBuffer = Buffer.from(arrayBuffer);

  const newCookies = response.headers.getSetCookie();
  let finalSessionCookie = sessionCookie;
  if (newCookies && newCookies.length > 0) {
    const additionalCookies = newCookies.map(c => c.split(';')[0]).join('; ');
    finalSessionCookie = `${sessionCookie}; ${additionalCookies}`;
  }

  return { imageBuffer, cacheKey, finalSessionCookie };
}

export async function startSaldoCaptchaSession(): Promise<CaptchaSession> {
  const sessionCookie = await createSaetaSession();
  const { imageBuffer, cacheKey, finalSessionCookie } = await fetchCaptcha(sessionCookie);

  return {
    sessionCookie: finalSessionCookie,
    captchaImageBuffer: imageBuffer,
    captchaCacheKey: cacheKey
  };
}

export async function consultarSaldoTarjeta({
  numeroTarjeta,
  captcha,
  sessionCookie
}: {
  numeroTarjeta: string;
  captcha: string;
  sessionCookie: string;
}): Promise<SaetaSaldoResponse> {
  const endpoint = `${getBaseUrl()}/rest/tarjetaInternal/resultadoSaldo`;

  const payload = {
    verificacionCaptcha: captcha.trim(),
    nroExternoTarjeta: numeroTarjeta
  };

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'accept': 'application/json, text/plain, */*',
      'content-type': 'application/json;charset=UTF-8',
      'cookie': sessionCookie,
      'Origin': getBaseUrl(),
      'Referer': `${getBaseUrl()}/`,
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36'
    },
    body: JSON.stringify(payload)
  });

  const responseText = await response.text();
  console.log('[Saldo API] Response status:', response.status);

  if (!response.ok) {
    throw new Error(`Error HTTP de MiRedBus: ${response.status}`);
  }

  try {
    const data = JSON.parse(responseText) as SaetaSaldoResponse;
    return data;
  } catch (error) {
    throw new Error('La respuesta de MiRedBus no es válida.');
  }
}
