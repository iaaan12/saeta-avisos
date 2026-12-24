![SAETA Avisos: bot de Telegram para colectivos](.github/cover.webp)

# SAETA Avisos

[![CI](https://github.com/iaaan12/saeta-avisos/actions/workflows/ci.yml/badge.svg)](https://github.com/iaaan12/saeta-avisos/actions/workflows/ci.yml)

> Proyecto independiente, sin afiliación oficial con SAETA.

**Stack:** Node.js, TypeScript, PostgreSQL, Prisma, Telegram Bot API, Gemini y NVIDIA NIM.

Bot privado de Telegram para consultar colectivos de SAETA en Salta, configurar alertas y recibir recomendaciones conversando directamente con una IA.

## Comportamiento principal

- La interfaz cotidiana es lenguaje natural. `/start` es la única entrada técnica; los comandos antiguos no tienen ejecución privilegiada y llegan a la IA como texto normal.
- La IA puede responder preguntas generales y usar herramientas de líneas, paradas, ubicación, ETA, mapas, frecuencia, alertas, tarjetas, No Esperar, Plan B y destinos.
- Todos los mensajes usan un resumen progresivo: conclusión primero, hasta tres datos útiles y acciones reales. Los códigos técnicos de línea no se muestran al usuario.
- Se puede localizar un colectivo por número de interno, ver su posición y pedir un aviso único cuando esté a unos 5 minutos de la ubicación actual.
- El mapa en vivo de una línea muestra todos sus internos activos y se actualiza cada 20 segundos dentro de una Web App protegida de Telegram.
- Consultar una línea, ETA, mapa o interno nunca activa notificaciones. Los avisos recurrentes requieren una frase explícita como `Avisame cuando se acerque la 6A`.
- El bot conserva el contexto para preguntas siguientes, pero el scheduler solo monitorea configuraciones con el gate recurrente habilitado.
- Gemini es el proveedor primario de producción y NVIDIA el respaldo. Las pruebas conversacionales reales se fuerzan con NVIDIA mediante `AI_TEST_MODE=true`.
- Si la IA no está disponible, no se ejecutan acciones de negocio por heurísticas locales.
- Las herramientas administrativas solo se exponen al propietario.

## Acceso privado por Telegram

`TELEGRAM_OWNER_CHAT_ID` identifica al único propietario inicial.

1. Una persona no autorizada escribe al bot.
2. El bot deja la solicitud pendiente y envía al propietario botones **Autorizar** y **Rechazar**.
3. Solo el propietario puede resolver la solicitud.
4. Una revocación es inmediata. Los datos quedan programados para borrado a los 30 días, salvo que la persona vuelva a solicitar acceso y sea aprobada.
5. Eliminar tarjetas, revocar usuarios o borrar datos requiere botones **Confirmar** / **Cancelar** que vencen a los 10 minutos.

## Persistencia y privacidad

Los datos persisten en PostgreSQL. No se guardan dentro de Telegram ni del proceso Node.

- Tarjetas, cookies temporales y números usados por consultas pendientes se cifran con AES-256-GCM.
- Las búsquedas exactas de tarjetas usan HMAC y la interfaz solo muestra los últimos dígitos.
- El historial conversacional se sanitiza, cifra y vence a los 7 días.
- La ubicación actual vence a las 2 horas y luego se elimina junto con las paradas temporales.
- Una intención incompleta de activar avisos vence a los 30 minutos; cambiar línea, parada u horario no reactiva alertas pausadas.
- Los seguimientos guardan línea, interno y parada objetivo; no duplican las coordenadas personales y terminan al avisar, cancelar o vencer.
- La API del mapa exige identidad firmada por Telegram, usuario activo y una concesión temporal cifrada vinculada a la línea.
- Los secretos viven únicamente en variables de entorno. `.env` está excluido de Git.

## Configuración

Requisitos: Node.js 20 o superior y PostgreSQL.

```bash
npm ci
```

Copiá `.env.example` a `.env` y completá, como mínimo:

```dotenv
DATABASE_URL=postgresql://...
TELEGRAM_BOT_TOKEN=...
TELEGRAM_OWNER_CHAT_ID=...
APP_DATA_ENCRYPTION_KEY=...
GEMINI_API_KEY=...
NVIDIA_API_KEY=...
PUBLIC_BASE_URL=https://tu-servicio.onrender.com
```

`APP_DATA_ENCRYPTION_KEY` debe representar exactamente 32 bytes en base64 o 64 caracteres hexadecimales. Podés generar una clave sin imprimirla desde la aplicación o con un gestor de secretos; nunca la publiques.

`PUBLIC_BASE_URL` debe ser la URL HTTPS pública del servicio. En Render también puede inferirse desde `RENDER_EXTERNAL_HOSTNAME`. La Web App de Telegram no funciona desde una URL HTTP externa.

Aplicá las migraciones y arrancá:

```bash
npx prisma migrate deploy
npm run build
npm start
```

`npm start` vuelve a ejecutar `prisma migrate deploy` de forma idempotente antes de iniciar, como salvaguarda para proveedores que reutilizan un build o no sincronizan `render.yaml`.

En una base vacía, el catálogo se sincroniza al iniciar. También puede ejecutarse manualmente con `npm run sync:all`.

## Bot separado de pruebas

Las pruebas manuales deben usar otro bot y otra base. Copiá `.env.test.local.example` como `.env.test.local`; ese archivo está ignorado por Git y no modifica `.env`. El único secreto que hace falta agregar es el token del bot de pruebas. El lanzador hereda `NVIDIA_API_KEY` desde `.env`, genera una clave de cifrado local persistente e intenta inferir al propietario desde el único chat privado reciente.

```dotenv
DATABASE_URL_TEST=postgresql://.../saeta_test
TELEGRAM_TEST_BOT_TOKEN=<token local, nunca versionarlo>
USE_TELEGRAM_TEST_BOT=true
TELEGRAM_OWNER_CHAT_ID=<opcional si solo le escribió una persona>
AI_TEST_MODE=true
AI_TEST_PROVIDER=nvidia
PUBLIC_BASE_URL=https://un-tunel-temporal.example
```

Mandale `/start` al bot de pruebas y comprobá su identidad sin iniciar polling:

```bash
npm run test:telegram
```

La salida muestra el username del bot y los chats privados recientes. Después iniciá la aplicación de prueba completa:

```bash
npm run test:bot-local
```

Si solo existe un chat privado reciente, el propietario se detecta solo. Si hay varios, el lanzador pide definir `TELEGRAM_OWNER_CHAT_ID`. El perfil conserva proveedores declarados distintos para validar la configuración, pero `AI_TEST_MODE` fuerza cada llamada real a NVIDIA y el adaptador de Gemini falla antes de intentar red.

## Pruebas automatizadas

Las suites mutantes exigen `DATABASE_URL_TEST` local o inequívocamente nombrada como base de pruebas. Fallan antes de importar Prisma si esa variable falta o parece producción.

```bash
npm run test:unit
npm run test:integration
npm run build
npm run test:production-smoke
npm audit --audit-level=high
```

Pruebas reales de NVIDIA:

```bash
npm run test:nvidia
npm run test:nvidia-stress
```

La integración continua crea PostgreSQL 16 efímera y ejecuta migraciones, unitarias, integración, build y auditoría. Ninguna prueba de CI llama a Gemini.

## Salud operativa

- `GET /live`: el proceso HTTP está vivo.
- `GET /ready`: devuelve `200` solo si configuración, PostgreSQL, catálogo, caché, Telegram y scheduler están listos; en otro caso devuelve `503`.
- `GET /health`: diagnóstico sanitizado, estado del scheduler, catálogo y `RENDER_GIT_COMMIT`.
- `GET /mapa`: carcasa de la Web App, sin posiciones embebidas.
- `GET /api/mapa/linea`: datos mínimos del mapa; exige concesión vigente e identidad de Telegram autorizada.
- Cualquier ruta desconocida devuelve `404`.

El proceso atiende `SIGTERM` y `SIGINT`, detiene scheduler, actualización de catálogo y polling de Telegram, cierra HTTP y desconecta Prisma.

## Publicación y migración de datos existentes

No ejecutes la fase `:apply` sin respaldo y autorización explícita:

```bash
npx prisma migrate deploy
npm run db:prepare-access
npm run db:migrate-sensitive
```

Los comandos anteriores son verificaciones. Después de revisar sus conteos:

```bash
npm run db:prepare-access:apply
npm run db:migrate-sensitive:apply
npm run db:migrate-sensitive
```

`db:prepare-access:apply` elimina identidades históricas no numéricas de pruebas y registra usuarios reales existentes como pendientes. `db:migrate-sensitive:apply` cifra datos sensibles heredados. El último check debe terminar sin filas pendientes.

## API de transporte consultada

El cliente usa `https://salta.miredbus.com.ar` para catálogo, recorridos, paradas y posiciones en vivo. El polling se limita por configuración para evitar carga excesiva. Las recomendaciones de destino solo se realizan cuando el destino puede verificarse adelante del origen dentro del recorrido seleccionado; el bot no reemplaza un ruteador multimodal completo.
