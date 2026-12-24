function maskLongDigitSequence(value: string): string {
  const digits = value.replace(/\D/g, '');
  return digits.length >= 8 ? `****${digits.slice(-4)}` : value;
}

export function redactSecretsForOutput(text: string): string {
  return text
    .replace(/\b\d{8,12}:[A-Za-z0-9_-]{20,}\b/g, '[token ocultado]')
    .replace(/\b(?:sk|nvapi)-[A-Za-z0-9_-]{16,}\b/gi, '[clave oculta]')
    .replace(/\b\d(?:[\s-]?\d){7,19}\b/g, maskLongDigitSequence);
}

export function redactSensitiveForStorage(text: string): string {
  return redactSecretsForOutput(text)
    .replace(/-?\d{1,3}\.\d{4,}\s*[,;]\s*-?\d{1,3}\.\d{4,}/g, '[ubicación precisa ocultada]');
}
