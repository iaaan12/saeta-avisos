export interface RawLinea { codLinea: string; descripcion: string; }
export interface RawGrupo { codGrupo: string; subGrupos: RawGrupo[] | null; lineas: RawLinea[] | null; }
export interface SaetaLinea { codLinea: string; descripcion: string; grupo: string; pathGrupo: string[]; }
export interface SaetaNodoRuta { latitud: number; longitud: number; parada: boolean; codigoParada: string | null; descripcionParada: string; }
export interface SaetaParada { codLinea: string; codigoParada: string; descripcionParada: string; latitud: number; longitud: number; orden: number; }
export interface SaetaPosicion { interno: string; latitud: number; longitud: number; orientacion: number; proximaParada: string; vehiculoRampa: boolean; vehiculoNoVisibles: boolean; }
export interface BusPositionData { codLinea: string; interno: string; lat: number; lng: number; orientacion: number; proximaParada: string; vehiculoRampa: boolean; vehiculoNoVisibles: boolean; timestamp: Date; }
