# Bot de WhatsApp de TuKiosco (Cloud API, costo controlado)

TuKiosco usa la **WhatsApp Cloud API de Meta** con dos modos según el plan:

- **Plan Base**: modo **solo recepción** (ingesta silenciosa). El kiosco manda
  textos o audios y el sistema los registra como ventas. El bot **no responde**.
- **Planes Bot Asistente y Stock Total**: además de registrar operaciones, el bot
  **responde consultas** de negocio por WhatsApp y confirma cada operación
  cargada. Cada envío cuenta como mensaje de servicio.

Meta cobra por mensajes que **envía** el negocio (plantillas y mensajes de
servicio), no por los que recibe. Desde octubre de 2026 cada número tiene un
cupo de **1.000 mensajes de servicio gratis por mes**; desde el 1.001 puede
cobrar. Por eso el envío de respuestas está limitado a los planes con Bot, y el
panel `/consumos` estima cuántas respuestas se enviaron en el mes.

## Cómo funciona en el código

- `GET /api/webhook/whatsapp` valida el `hub.verify_token` con
  `WHATSAPP_VERIFY_TOKEN`.
- `POST /api/webhook/whatsapp` valida la firma `X-Hub-Signature-256` con
  `WHATSAPP_APP_SECRET`.
- El remitente (`from`) se compara contra `profiles.whatsapp_phone` y
  `tenants.whatsapp_phone` (normaliza `+54 9 351 ...`, `0351 ...`, etc.).
- Si el remitente no está registrado, el mensaje se descarta.
- Texto: se parsea con Groq `gpt-oss-120b` (o parser local).
- Audio: se descarga el media con `WHATSAPP_ACCESS_TOKEN` y se transcribe con
  Groq `whisper-large-v3-turbo`.
- Si el texto/audio no menciona el medio de pago, se usa el configurado en
  **Configuración → Voz → “Medio de pago cuando no lo dictás”**. La venta queda
  marcada como **asumida** para poder revisarla y corregirla.
- Si el plan incluye Bot (`bot_chat`), una consulta se detecta con
  `isBusinessQuestion` y se responde con datos reales de la caja; una operación
  se registra y se confirma con un resumen y el stock actualizado.
- La respuesta HTTP a Meta es 200 inmediato; el procesamiento corre en
  `waitUntil`.

## Requisitos

- Cuenta de Meta (Facebook) y un **portafolio de negocio** (Business Portfolio).
- Un número de teléfono para el bot que **no esté registrado en WhatsApp**.
  - Opción rápida y gratis: el **número de prueba** que Meta da por app.
  - Opción producción: un SIM dedicado (costo del chip, no de Meta).
- Los números de las personas que van a mandar audios (dueño, cajeros)
  registrados en la app.

> El número del bot es distinto de los números que envían. El bot recibe; los
> perfiles en TuKiosco son los que mandan.

## 1. Crear la app en Meta

1. Entrar a <https://developers.facebook.com/apps>.
2. **Create App** → tipo **Business**.
3. Nombre: `TuKiosco` (o el del cliente).
4. En el panel de la app: **Add Product** → **WhatsApp** → **Set up**.
5. Meta crea un **WhatsApp Business Account (WABA)** y asocia un número de
   prueba.

## 2. Número del bot

### Opción A — número de prueba (recomendado para arrancar)

- En **WhatsApp → API Setup** aparece un número de prueba de Meta y un
  destinatario de prueba.
- El número de prueba **recibe** mensajes de cualquier WhatsApp.
- No requiere SIM ni verificación de negocio.
- Sirve para validar todo el flujo sin costo.

Limitación: el número es de Meta, no del kiosco. Para producción conviene la
opción B.

### Opción B — número propio (producción)

1. **WhatsApp → API Setup → Add phone number**.
2. Cargar un número que no esté en WhatsApp (ni app normal ni Business).
3. Verificar por SMS o llamada.
4. Elegir un **display name** (ej. `TuKiosco`). Meta lo revisa; es gratis.
5. Meta puede pedir **verificación del negocio** (CUIT, documentación). Es
   gratis, pero demora.

> Si el número ya se usa en la app de WhatsApp, no se puede agregar directo.
> Hay que liberar el número o usar otro.

## 3. Secrets en Cloudflare

Generar un verify token (cualquier string random):

```powershell
[Convert]::ToBase64String((1..24 | ForEach-Object { Get-Random -Maximum 256 }))
```

Setear:

```powershell
npx wrangler secret put WHATSAPP_VERIFY_TOKEN
npx wrangler secret put WHATSAPP_APP_SECRET
npx wrangler secret put WHATSAPP_ACCESS_TOKEN
```

- `WHATSAPP_VERIFY_TOKEN`: el string que inventaste. Se repite en Meta.
- `WHATSAPP_APP_SECRET`: **App Settings → Basic → App Secret**.
- `WHATSAPP_ACCESS_TOKEN`: token con permisos `whatsapp_business_messaging`
  (necesario para descargar los audios).

> Sin `WHATSAPP_APP_SECRET`, el webhook falla cerrado y rechaza todo lo que
> venga de Meta, porque Meta no manda el header `x-tenant-token`.

### Token permanente (evita renovar cada 24 h)

1. **business.facebook.com** → Business Settings → **Users → System Users**.
2. Crear un system user (rol Admin).
3. **Add Assets** → asignar la app y la WABA.
4. **Generate New Token** → seleccionar la app →
   permisos `whatsapp_business_messaging` y `whatsapp_business_management`.
5. Copiar el token y guardarlo con `wrangler secret put WHATSAPP_ACCESS_TOKEN`.

## 4. Configurar el webhook en Meta

En **WhatsApp → Configuration** (o Configuration → Webhook):

- **Callback URL:**
  `https://tukiosco.dashboardsis.workers.dev/api/webhook/whatsapp`
- **Verify token:** el mismo `WHATSAPP_VERIFY_TOKEN`.
- **Verify and save**: Meta hace un GET; el Worker responde el challenge.
- En **Webhook fields**, suscribir **`messages`**.

Si la verificación falla:

- El secret no está cargado o tiene espacios.
- La URL no es HTTPS pública.
- El Worker no está deployado con la última versión.

## 5. Registrar los números que envían

Cada persona que manda audios necesita su número en su perfil:

- Al registrarse, el campo **WhatsApp** del dueño.
- Para cajeros: **Equipo → Nuevo perfil → WhatsApp**.

Formatos aceptados (se normalizan):

```text
+54 9 351 788-7715
5493517887715
0351 788-7715
351 788 7715
```

El número debe ser el **personal** desde el que se manda el mensaje, no el del
bot.

## 6. Probar

1. Desde el WhatsApp personal, mandar al número del bot:
   `2 coca cola 1500 efectivo`
2. En el dashboard debe aparecer la venta como `whatsapp_texto`.
3. Mandar un audio: `vendi tres alfajores a 800 en efectivo`.
4. Debe aparecer como `whatsapp_audio`.
5. Revisar logs si algo falla:

```powershell
npx wrangler tail
```

## Cómo mantenerse dentro de los límites gratuitos

| Regla | Por qué |
|---|---|
| Plan Base: no responder mensajes desde el bot | Meta cobra los mensajes enviados por el negocio. |
| Bot solo en planes Asistente/Stock | El envío de respuestas queda detrás de `bot_chat`. |
| No usar plantillas (templates) | Las plantillas se cobran por mensaje. |
| Usar la Cloud API directo, sin BSP | Los proveedores cobran fee mensual. |
| Responder solo dentro de la ventana de 24 h | Los mensajes de servicio tienen 1.000 gratis/mes por número (desde oct-2026); después se cobran. |
| Vigilar `/consumos` | Estima las respuestas enviadas del mes; Meta no publica el saldo restante. |
| Mantener el volumen bajo los límites de Cloudflare y Groq | Ver tabla abajo. |

### Límites free relevantes

| Recurso | Free | Consumo del bot |
|---|---|---|
| Meta: mensajes entrantes | Sin cargo | 1 por mensaje recibido |
| Meta: mensajes de servicio salientes | ~1.000/mes por número | 1 por respuesta del bot o confirmación (solo planes con Bot) |
| Workers requests | 100.000/día | 1 por mensaje |
| Workers CPU | 10 ms | El parseo/transcripción corre en `waitUntil`; vigilar audios largos |
| D1 rows written | 100.000/día | ~2-5 por venta |
| Groq Whisper turbo | 2.000 req/día, 28.800 audio-seg/día | 1 por audio |
| Groq gpt-oss-120b | 1.000 req/día | 1 por texto/audio o consulta al bot |

Con un kiosco, el uso real es de decenas de mensajes por día: muy lejos de los
límites.

## Troubleshooting

### Meta no verifica el webhook

- `WHATSAPP_VERIFY_TOKEN` vacío o distinto.
- El deploy no incluyó el secret (los secrets no requieren redeploy, pero sí
  estar cargados antes del GET de verificación).

### El webhook responde 403 a los mensajes

- `WHATSAPP_APP_SECRET` incorrecto → la firma no valida.
- `WHATSAPP_APP_SECRET` vacío → el Worker exige `x-tenant-token`, que Meta no
  manda.

### El mensaje llega pero no se registra

- El `from` no coincide con ningún `profiles.whatsapp_phone` activo.
- El tenant está pausado (`subscription_status = 'paused'`).
- El texto no se pudo parsear (revisar `npx wrangler tail`).

### El audio no se transcribe

- Falta `WHATSAPP_ACCESS_TOKEN` (no se puede descargar el media).
- Falta `GROQ_API_KEY`.
- Audio mayor al límite de Groq (25 MB).
