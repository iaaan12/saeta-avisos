import { getAhoraInfo, AhoraInfo } from './nowService.js';

export async function getMapInfo(chatId: string): Promise<AhoraInfo[]> {
  // Para esta fase, la información de mapas es la misma que la de ahora, 
  // ya que getAhoraInfo devuelve las coordenadas y los datos necesarios.
  return getAhoraInfo(chatId);
}
