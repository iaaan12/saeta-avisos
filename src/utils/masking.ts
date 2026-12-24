export function normalizeCardNumber(input: string): string {
  // Remove all non-numeric characters
  const normalized = input.replace(/\D/g, '');
  
  if (normalized.length < 6 || normalized.length > 20) {
    throw new Error('El número de tarjeta debe tener entre 6 y 20 dígitos.');
  }

  return normalized;
}

export function maskCardNumber(numeroTarjeta: string): string {
  if (numeroTarjeta.length <= 4) {
    return numeroTarjeta;
  }
  const lastFour = numeroTarjeta.slice(-4);
  return `****${lastFour}`;
}
