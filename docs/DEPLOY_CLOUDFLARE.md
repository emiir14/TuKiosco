# Deploy de TuKiosco en Cloudflare (free tier)

Guía operativa para publicar el proyecto en Cloudflare Workers + D1 + Static Assets,
usando Groq para transcripción y extracción de ventas.

## Arquitectura

- **Cloudflare Workers**: API Hono (`/api/*`) y webhook de WhatsApp.
- **Cloudflare D1**: base SQLite multi-tenant.
- **Cloudflare Static Assets**: build de Vite (`dist/`).
- **Cloudflare Durable Object `PasswordHasher`**: PBKDF2 fuera del request HTTP
  para no exceder el límite de 10 ms de CPU del plan Free.
- **Groq**:
  - `whisper-large-v3-turbo` para audio → texto.
  - `openai/gpt-oss-120b` para texto → ventas estructuradas (free tier).
- **Opcional**: Meta WhatsApp Cloud API y Resend para emails de soporte.

## Requisitos

- Node.js 20+ (probado con 22.16).
- Cuenta Cloudflare con plan Free.
- Cuenta Groq con API key.
- `wrangler` instalado como devDependency (`npm install`).

## 1. Login en Cloudflare

```powershell
npx wrangler login
npx wrangler whoami
```

## 2. Crear la base D1

```powershell
npx wrangler d1 create tukiosco-db
```

Copiar el `database_id` devuelto y reemplazarlo en `wrangler.jsonc`:

```jsonc
"d1_databases": [
  {
    "binding": "DB",
    "database_name": "tukiosco-db",
    "database_id": "TU-ID-NUEVO"
  }
]
```

> El ID que viene en el repo puede pertenecer a otra cuenta. Si el deploy falla
> con "database not found" o "not authorized", es por esto.

## 3. Aplicar el schema

```powershell
npm run db:init:remote
```

El schema incluye `tenants.data_version`, los triggers que mantienen el sync
barato y las tablas de arqueo (`cash_sessions`, `cash_movements`). En bases
existentes, el Worker migra solo al primer request; también podés aplicar
`migrations/20261210_cash_sessions.sql` con `wrangler d1 execute`.

## 4. Configurar secrets

Generar un `SESSION_SECRET`:

```powershell
[Convert]::ToBase64String((1..48 | ForEach-Object { Get-Random -Maximum 256 }))
```

Setear:

```powershell
npx wrangler secret put GROQ_API_KEY
npx wrangler secret put SESSION_SECRET
```

Opcionales:

```powershell
npx wrangler secret put WHATSAPP_VERIFY_TOKEN
npx wrangler secret put WHATSAPP_ACCESS_TOKEN
npx wrangler secret put WHATSAPP_APP_SECRET
npx wrangler secret put RESEND_API_KEY
```

`SESSION_SECRET` es obligatorio: sin él, cada isolate genera uno efímero y las
sesiones se invalidan al azar.

## 5. Primer deploy

```powershell
npm run deploy
```

La primera vez Wrangler pide registrar un subdominio `workers.dev`. La URL queda:

```text
https://tukiosco.<subdominio>.workers.dev
```

Actualizar `APP_URL` en `wrangler.jsonc` y redeployar:

```jsonc
"vars": {
  "APP_URL": "https://tukiosco.<subdominio>.workers.dev",
  "SUPPORT_WHATSAPP_PHONE": "54911...",
  "SUPPORT_EMAIL": "tu-email@..."
}
```

```powershell
npm run deploy
```

## 5.1 Deploy automático desde GitHub (opcional, recomendado)

El repo incluye `.github/workflows/deploy.yml`. Cada `git push` a `main`
ejecuta, en este orden:

1. `npm ci`
2. `npm run lint`
3. Tests (`src/lib/salesLogic.test.ts`)
4. Aplicación de migraciones pendientes de D1 (`wrangler d1 migrations apply`)
5. `npm run build`
6. `npx wrangler deploy`
7. Verificación de `GET /api/health`

Si falla el lint, un test, una migración o el build, **no se publica**. También
se puede disparar a mano desde GitHub → **Actions → Deploy a Cloudflare → Run
workflow**.

### Configurar el secreto

En GitHub → **Settings → Secrets and variables → Actions → New repository
secret**:

- Nombre: `CLOUDFLARE_API_TOKEN`
- Valor: un API Token de Cloudflare con permisos de cuenta:
  - **Workers Scripts: Edit**
  - **D1: Edit**
  - **Account Settings: Read**

El `CLOUDFLARE_ACCOUNT_ID` ya está fijado en el workflow
(`c9b3141135917789810f6064c39c2a15`), igual que en `wrangler.jsonc`.

El token se crea en Cloudflare → **My Profile → API Tokens → Create Token**.
Conviene usar la plantilla **Edit Cloudflare Workers** y agregar **D1: Edit** si
no viene incluida. No lo compartas por chat ni lo commitees.

### Migraciones: cuándo hay que hacer algo

No hay que correr migraciones a mano en cada push. El workflow aplica sólo las
que todavía no estén registradas en `d1_migrations`. La migración histórica
`20261209_plan_tier_billing_cycle.sql` ya quedó marcada como aplicada porque sus
columnas ya existían; `20261210_cash_sessions.sql` también quedó aplicada.

Para cambios futuros:

- Agregá el archivo `.sql` en `migrations/`.
- Si es un cambio destructivo (borrar/renombrar columnas, perder datos),
  revisalo antes de pushear: el CI lo aplicará solo.
- Para ver el estado: `npx wrangler d1 migrations list tukiosco-db --remote`.

El deploy manual sigue disponible con `npm run deploy`.

## 6. Smoke test

1. `GET /api/health` → `ok: true`, `d1Connected: true`, `groqConfigured: true`.
2. `/demo` → dashboard con datos de ejemplo.
3. Registrar el usuario dueño real.
4. Cargar una venta manual y una por audio.
5. Exportar Excel.
6. Dejar el dashboard abierto y verificar que el sync dice "En vivo".

## 7. WhatsApp (opcional)

1. Crear app en Meta for Developers → Business → WhatsApp.
2. Agregar número (el de prueba sirve para empezar).
3. Configurar webhook:
   - URL: `https://<tu-url>/api/webhook/whatsapp`
   - Verify token: el mismo de `WHATSAPP_VERIFY_TOKEN`.
   - Suscribir el campo `messages`.
4. Setear `WHATSAPP_ACCESS_TOKEN` y `WHATSAPP_APP_SECRET`.
5. En la app, cargar el teléfono de WhatsApp del kiosco para que coincida con
   el remitente.
6. El token temporal de Meta dura 24 h; para producción usar un System User
   con token permanente.

## 8. Resend (opcional)

1. Crear cuenta en resend.com.
2. Verificar dominio (sin dominio verificado solo se puede enviar al email de
   la cuenta).
3. Crear API key y setear `RESEND_API_KEY`.
4. Actualizar `SUPPORT_EMAIL`.

Sin `RESEND_API_KEY`, los tickets de soporte igual se guardan en D1; solo no se
envía el email.

## 9. Dominio propio (opcional)

1. Agregar el dominio a Cloudflare y cambiar los nameservers.
2. Workers → tu Worker → Settings → Domains & Routes → Add custom domain.
3. Actualizar `APP_URL` y las URLs canónicas de `index.html`.

## 10. Backup y monitoreo

Backup manual:

```powershell
npm run db:export
```

D1 Free incluye Time Travel de 7 días (point-in-time recovery).

Monitoreo:

- Workers → Metrics: requests, errores, CPU.
- D1 → Metrics: rows read/written.
- Groq → Usage: audio seconds y requests.
- `npx wrangler tail` para logs en vivo.

## Límites del free tier relevantes

| Recurso | Free |
|---|---|
| Workers requests | 100.000/día (solo `/api/*`; assets estáticos no cuentan) |
| Workers CPU | 10 ms/request |
| Subrequests | 50/request |
| D1 storage | 5 GB total, 500 MB por DB |
| D1 rows read | 5 M/día |
| D1 rows written | 100.000/día |
| D1 queries por invocación | 50 |
| Groq Whisper turbo | 2.000 req/día, 28.800 audio-sec/día |
| Groq gpt-oss-120b | 1.000 req/día, 200.000 tokens/día, 8K TPM |

> **CPU no es un cupo diario.** El plan Free limita **10 ms de CPU por
> invocación**, no por día. El panel muestra el promedio, p95, p99 y máximo por
> solicitud; no descuenta "restantes" ni reinicia a medianoche. Cloudflare
> tolera picos aislados por encima de 10 ms; si se repiten, corta la ejecución
> con error 1102. El CPU de arranque en frío se mide aparte (límite de 1 s).

### Cómo mantener margen de CPU sin bajar calidad

1. Mantener el bundle chico y el scope global liviano (hoy: ~300 KiB, startup
   de 1 ms).
2. El panel carga una sola vez el historial reciente y luego usa `/api/sync`.
   El sync trae una ventana de 120 días + fiados/envases abiertos, no la tabla
   completa, y solo vuelve a leer cuando cambia `data_version`.
3. El polling corre cada 45 s (antes 10 s) y se refresca al volver a la pestaña
   o al guardar una venta, así que la experiencia no cambia.
4. Si necesitás ver ventas viejas, la planilla tiene "Cargar historial"
   (`/api/sales?all=1`) y el endpoint acepta `from`, `to`, `limit`, `offset`
   para paginar sin tocar el polling.
5. El hashing de contraseñas ya vive en el Durable Object (30 s de CPU) y solo
   corre en login/registro, no en cada request.

## Troubleshooting

### Error 1102 (Worker exceeded resource limits)

- Ocurre si un request supera 10 ms de CPU en Free.
- El login ya usa el Durable Object; si aparece en exportaciones o sync con
  muchos datos, conviene pasar a Workers Paid ($5/mes).

### "database not found" o "not authorized"

- El `database_id` de `wrangler.jsonc` no pertenece a tu cuenta. Crear una D1
  propia y reemplazarlo.

### El sync no se actualiza

- Verificar que los triggers existan:

```powershell
npx wrangler d1 execute tukiosco-db --remote --command="SELECT name FROM sqlite_master WHERE type='trigger'"
```

- En bases viejas, el Worker agrega `data_version` y triggers en el primer
  request. Si no ocurre, aplicar `schema-d1.sql` manualmente.

### WhatsApp devuelve 403

- `WHATSAPP_APP_SECRET` no está seteado o no coincide.
- El teléfono del remitente no coincide con ningún perfil activo del tenant.

## 11. Panel privado de consumos (`/consumos`)

`/consumos` es una URL directa, sin enlaces en la app, con `noindex` y
`Disallow` en `robots.txt`. Muestra el consumo de los planes gratuitos de
Cloudflare, Groq y Meta.

La tarjeta de CPU de Workers es un **indicador por invocación**, no una cuota
diaria: muestra el promedio, p95, p99 y máximo, y aclara que el límite Free es
de 10 ms por invocación. No tiene "restantes" ni cuenta regresiva de reinicio.

Configurar:

```powershell
npx wrangler secret put USAGE_ADMIN_USER
npx wrangler secret put USAGE_ADMIN_PASSWORD
npx wrangler secret put CLOUDFLARE_API_TOKEN
```

- `USAGE_ADMIN_USER` / `USAGE_ADMIN_PASSWORD`: credenciales independientes del
  login normal de kioscos.
- `CLOUDFLARE_API_TOKEN`: token de API con permiso **Account Analytics: Read**.
  Es el método principal y durable para leer la API GraphQL de Cloudflare.
- `CLOUDFLARE_ACCOUNT_ID`: opcional; por defecto usa la cuenta del proyecto.
- El fallback por OAuth quedó deshabilitado: se borraron el secret
  `CLOUDFLARE_OAUTH_REFRESH_TOKEN` y la fila `cloudflare_oauth` de
  `provider_credentials`. El código lo conserva como opción, pero el panel usa
  el token durable. Si el token se revoca, hay que crear uno nuevo y actualizar
  el secret.

Groq y Meta se miden localmente en D1 (`usage_daily`, `whatsapp_senders`) porque
no exponen un endpoint simple de consumo free. La medición suma una escritura
por llamada exitosa, muy por debajo de las 100.000 escrituras diarias.

Cuando el total mensual de mensajes de servicio salientes de Meta llega a
**1.000**, el worker deja de enviar respuestas por WhatsApp automáticamente
(el bot sigue respondiendo dentro del panel) y crea un aviso para el dueño. El
contador se reinicia solo el primer día del mes UTC.

### Activación de planes pagos

Los planes pagos **no se auto-activan**. El dueño elige el plan en
**Planes y Tiers**, transfiere el monto y usa **Avisar pago**. El aviso crea un
ticket y una notificación. Después de validar la transferencia, el operador
activa el plan desde el bloque **Activar plan tras validar el pago** del panel
`/consumos` indicando el email del dueño. Sin esa validación, el plan sigue en
Base y los módulos pagos responden `402 PAYMENT_REQUIRED`.

### Cantidades fraccionarias

`quantity` es `REAL` en D1. El parser acepta:

```text
1 kilo y medio de pan a 3000
medio kilo de pan a 3000
1,5 kg de pan a 3000
dos kilos y cuarto de pan a 3000
tres cuartos de kilo de pan a 3000
1/2 litro de leche a 1200
```

La edición manual y la confirmación de voz también aceptan decimales
(`step="0.01"`), y los envases se siguen mostrando como unidades enteras cuando
corresponde.
