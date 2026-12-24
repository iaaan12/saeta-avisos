import type { ToolDefinition, ToolRole } from './types.js';

const object = (
  properties: NonNullable<ToolDefinition['parameters']['properties']> = {},
  required: string[] = []
): ToolDefinition['parameters'] => ({ type: 'object', properties, required });
const string = (description: string): ToolDefinition['parameters'] => ({ type: 'string', description });
const number = (description: string): ToolDefinition['parameters'] => ({ type: 'number', description });

const USER: ToolRole[] = ['USER', 'OWNER'];
const OWNER: ToolRole[] = ['OWNER'];

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  { name: 'buscarLineas', description: 'Busca líneas por código o nombre.', parameters: object({ query: string('Texto a buscar.') }, ['query']), roles: USER },
  { name: 'seleccionarLinea', description: 'Selecciona una línea usando una opción exacta y confirmada por el usuario.', parameters: object({ codLinea: string('Código exacto de línea.') }, ['codLinea']), roles: USER },
  { name: 'buscarParadas', description: 'Busca paradas por calle o referencia dentro de una línea o de las líneas configuradas.', parameters: object({ codLinea: string('Línea opcional.'), query: string('Calle o referencia.') }, ['query']), roles: USER },
  { name: 'setParada', description: 'Configura la parada para una línea seleccionada.', parameters: object({ codLinea: string('Línea opcional.'), codParada: string('Código exacto de parada.') }, ['codParada']), roles: USER },
  { name: 'setCaminata', description: 'Configura los minutos de caminata.', parameters: object({ minutos: number('Minutos entre 1 y 90.') }, ['minutos']), roles: USER },
  { name: 'setHorario', description: 'Configura el horario habitual HH:mm.', parameters: object({ horario: string('Horario HH:mm.') }, ['horario']), roles: USER },
  { name: 'aplicarUbicacionActual', description: 'Procesa una ubicación GPS recién compartida y asigna paradas cercanas temporales.', parameters: object({ lat: number('Latitud compartida por Telegram.'), lng: number('Longitud compartida por Telegram.') }, ['lat', 'lng']), roles: USER },
  { name: 'getEstado', description: 'Obtiene la configuración actual y legible del usuario.', parameters: object(), roles: USER },
  { name: 'activarAlertasRecurrentes', description: 'Activa alertas recurrentes únicamente cuando el usuario las pide de forma explícita.', parameters: object({ linea: string('Nombre o código opcional de la línea.') }), roles: USER },
  { name: 'monitorearAhora', description: 'Activa monitoreo inmediato sin horario.', parameters: object(), roles: USER },
  { name: 'pausarAlertas', description: 'Pausa las alertas del usuario.', parameters: object(), roles: USER },
  { name: 'reanudarAlertas', description: 'Reanuda las alertas del usuario.', parameters: object(), roles: USER },
  { name: 'consultarAhoraRico', description: 'Consulta ETA, internos, confianza y ubicación en vivo. Podés indicar una línea específica para consultar solo esa línea.', parameters: object({ linea: string('Nombre o código opcional de la línea.') }), roles: USER },
  { name: 'rastrearInterno', description: 'Localiza un colectivo específico por su número de interno usando posiciones en vivo.', parameters: object({ interno: string('Número de interno.'), linea: string('Línea opcional para resolver ambigüedad.') }, ['interno']), roles: USER },
  { name: 'mostrarMapa', description: 'Obtiene mapas del colectivo y la parada.', parameters: object(), roles: USER },
  { name: 'mostrarMapaLinea', description: 'Abre un mapa en vivo con todos los colectivos activos de una línea.', parameters: object({ linea: string('Nombre o código de la línea.') }, ['linea']), roles: USER },
  { name: 'consultarFrecuencia', description: 'Consulta frecuencia histórica.', parameters: object(), roles: USER },
  { name: 'consultarFrecuenciaHoy', description: 'Consulta frecuencia del día.', parameters: object(), roles: USER },
  { name: 'consultarSaldoManual', description: 'Consulta tarjetas y saldos manuales enmascarados.', parameters: object(), roles: USER },
  { name: 'guardarSaldoManual', description: 'Guarda un saldo manual para una tarjeta.', parameters: object({ monto: number('Monto numérico.'), tarjeta: string('Alias o últimos dígitos opcionales.') }, ['monto']), roles: USER },
  { name: 'listarTarjetas', description: 'Lista tarjetas guardadas enmascaradas.', parameters: object(), roles: USER },
  { name: 'guardarTarjetaNatural', description: 'Guarda una tarjeta con alias opcional.', parameters: object({ numero: string('Número completo de tarjeta.'), alias: string('Alias opcional.') }, ['numero']), roles: USER },
  { name: 'borrarTarjetaNatural', description: 'Propone eliminar una tarjeta guardada.', parameters: object({ tarjeta: string('Alias, últimos dígitos o número.') }, ['tarjeta']), roles: USER, destructive: true, confirmationText: 'Eliminar la tarjeta seleccionada' },
  { name: 'modoNoEsperar', description: 'Calcula cuándo salir para esperar lo mínimo.', parameters: object(), roles: USER },
  { name: 'planBAutomatico', description: 'Busca alternativas seguras.', parameters: object(), roles: USER },
  { name: 'recomendarDestino', description: 'Recomienda línea y parada para un destino.', parameters: object({ destinationQuery: string('Destino solicitado.') }, ['destinationQuery']), roles: USER },
  { name: 'listarUsuariosAutorizados', description: 'Lista usuarios y estados de acceso.', parameters: object(), roles: OWNER },
  { name: 'revocarUsuario', description: 'Propone revocar el acceso de un usuario.', parameters: object({ usuario: string('Usuario, nombre o chat ID a identificar.') }, ['usuario']), roles: OWNER, destructive: true, confirmationText: 'Revocar el acceso del usuario' },
  { name: 'eliminarDatosUsuario', description: 'Propone eliminar inmediatamente todos los datos de un usuario.', parameters: object({ usuario: string('Usuario, nombre o chat ID a identificar.') }, ['usuario']), roles: OWNER, destructive: true, confirmationText: 'Eliminar definitivamente los datos del usuario' },
  { name: 'eliminarMisDatos', description: 'Propone eliminar todos los datos del propio usuario.', parameters: object(), roles: USER, destructive: true, confirmationText: 'Eliminar definitivamente todos tus datos' }
];

export function getToolDefinition(name: string): ToolDefinition | undefined {
  return TOOL_DEFINITIONS.find(tool => tool.name === name);
}

export function getToolsForRole(role: ToolRole): ToolDefinition[] {
  return TOOL_DEFINITIONS.filter(tool => tool.roles.includes(role));
}
