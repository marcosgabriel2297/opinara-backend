# Puesta en marcha — piloto con el primer local

> Última actualización: **2026-11-29**.
> Estado del código: ver [`ESTADO.md`](ESTADO.md). Este documento es el **rollout**: el trámite con
> Google, el deploy y el alta del primer negocio real.

## Dónde quedamos

**API aprobada.** Comprobado el 2026-11-29: con el proyecto `opinara-509000` se conectó la cuenta de
Acción, se importó la sucursal y se sincronizaron sus reseñas. Lo que sigue es la **Etapa 2**, con
los avisos en tiempo real.

Historial del trámite:

**Basic API Access pedido el 2026-11-12.** Caso de Google **1-8095000042347**; plazo informado: 7 a 10
días hábiles (aprox. 24 al 26 de noviembre). Datos enviados:

- Cuenta: la nuestra, gerente del perfil de **Acción** (ropa infantil, Tortuguitas), verificado hace
  más de un año y con sitio web propio en la ficha.
- Proyecto de Cloud `opinara`: número `819004417413`, ID `opinara-509000`.
- Se eligió el perfil "Acción" (Verificado). En la misma dirección hay un **duplicado sin verificar**,
  "ACCIÓN Ropa para bebés y chicos": no tocarlo mientras Google revisa; después, ver con el dueño si
  se pide eliminarlo.

**Cómo saber si aprobaron:** *IAM y administración → Cuotas*, filtrar *My Business*: **0** = pendiente,
**300** = aprobado. También llega respuesta al caso por mail. Con la aprobación, seguir por la Etapa 2.

**Ya resuelto el mismo día:** app de OAuth publicada (*En producción*) y marca verificada (ver Etapa 3),
y en producción el callback vuelve al frontend ante errores y la cuota en 0 se informa como
`GOOGLE_API_ACCESS_NOT_APPROVED` (PRs backend #4 y frontend #2).

**Pendiente mientras tanto:** reconectar Google en producción si ya se había conectado (esa conexión
se hizo en modo Prueba y vence a los 7 días). El resto de los pendientes generales está en
`INFRAESTRUCTURA.md`, *Próximos pasos*.

Nada de eso bloquea el resto: el circuito del QR no usa la API de Google y se puede poner en la
calle antes (Etapa 1).

## Lo que ya está hecho

- [x] El local conseguido: dueño dispuesto y Place ID de la sucursal a mano. **Corrección
      (2026-11-01): Mi piace gelato no tiene sitio web propio**, requisito del formulario 0.5.
- [x] **Perfil para respaldar el formulario 0.5** (2026-11-01). Candidato: *Acción* (ropa infantil,
      Tortuguitas): responde reseñas como propietario desde hace un año, o sea verificado hace más de
      60 días. Le falta un sitio web propio (hoy figura Instagram): hacerle una web simple en dominio
      propio, que el **dueño** la cargue en su perfil, invitar a nuestra cuenta como Gerente y recién
      ahí mandar 0.5 con sus datos.
- [x] Proyecto de Google Cloud creado: **`opinara`**.
- [x] Habilitadas tres de las cuatro APIs: *My Business Account Management*,
      *My Business Business Information* y *My Business Notifications*.
- [x] Backend con el **alta manual de sucursales** (`POST /businesses/:businessUrn/locations`), que
      es lo que permite operar el QR sin acceso a la API. Detalle en `ESTADO.md`.

## Lo que sigue

### Etapa 0 — Google Cloud (trámite, es lo que tarda)

- [ ] **0.3 Pantalla de consentimiento.** *Google Auth Platform* (la consola vieja de "Pantalla de
      consentimiento de OAuth" redirige ahí) → **Comenzar**, asistente de 4 pasos:
    1. *Información de la app*: nombre `Opinara` (es lo que lee el dueño al autorizar) + mail de asistencia.
    2. *Público*: **Externo** (Interno solo aplica a Workspace y dejaría al local afuera).
    3. *Información de contacto*: nuestro mail.
    4. Aceptar la política de datos y **Crear**.
- [ ] **0.3.b** Ya creada, cargar en las pestañas:
    - *Público → Usuarios de prueba*: el mail del **compañero** (la cuenta que va a ser gerente del
      perfil) y el nuestro como respaldo. Sin esto, al autorizar sale "Acceso bloqueado".
      Estado de publicación: **Prueba/Testing**, no publicar.
    - *Acceso a los datos → Agregar o quitar permisos*: **un solo scope**,
      `https://www.googleapis.com/auth/business.manage`. Si no aparece en la lista, pegarlo en
      "agregar permisos manualmente". Google lo marca como sensible: es lo esperado.
    - *Información de la marca*: **no tocar todavía** (sin logo, sin dominios ni links). Eso recién
      hace falta para publicar la app, Etapa 3; subir un logo antes mete verificación de marca sin necesidad.
- [ ] **0.4 Credenciales OAuth.** *Clientes → Crear cliente → Aplicación web*. URIs de
      redireccionamiento autorizadas, las dos desde ahora:
      ```
      http://localhost:3000/api/auth/google/callback
      https://api.TU-DOMINIO.com/api/auth/google/callback
      ```
      Tienen que coincidir carácter por carácter con `GOOGLE_REDIRECT_URI`. El client ID y el secret
      van a `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
- [x] **0.5 Formulario de Basic API Access** (enviado el 2026-11-12, caso 1-8095000042347) — developers.google.com/my-business/content/prereqs,
      opción *Application for Basic API Access*. Pide el **ID del proyecto** de Cloud, el nombre y
      sitio del negocio, y el uso que se le va a dar. Describir lo que la app hace de verdad:
      sincronizar las reseñas del perfil y responderlas desde un panel propio. **No mencionar generar
      reseñas** — no las generamos, y es lo que hace que rechacen solicitudes.
      *Es el camino crítico de todo el proyecto*, pero **no mandarlo hasta que el dueño confirme que
      el perfil está verificado**: con el perfil sin verificar lo más probable es el rechazo.
- [ ] **0.2.b** Cuando llegue la aprobación: habilitar la cuarta API, **Google My Business API**
      (la v4.9, la de las reseñas). **No aparece en la biblioteca hasta que aprueban**: que no figure
      hoy en la búsqueda es normal, no un error de configuración.
      Verificar en *IAM y administración → Cuotas* que pase de 0 a **300 QPM**.

### Acceso al perfil del local (en curso, fuera de Cloud)

- [x] El **dueño** invita: buscar el local en Google con su cuenta (o business.google.com) →
      *Configuración del perfil de empresa* → *Personas y cuentas* → **Agregar** → mail del compañero →
      rol **Gerente** (no Propietario: gerente alcanza para leer y responder reseñas) → *Invitar*.
- [x] El **compañero** acepta desde el mail, **verificando primero que está en la cuenta correcta**
      si tiene varias sesiones abiertas. Comprobación: buscar el local en Google con esa cuenta tiene
      que mostrar el panel de administración, no la ficha pública.
- [x] Comprobado el 2026-10-22: con la cuenta gerente, buscar el local muestra el panel de
      administración (*"Solo los administradores de este perfil pueden ver esto"*).
- [x] **Verificación del perfil** — confirmada el 2026-11-01. El panel de la cuenta gerente muestra *"La verificación no se ha
      completado. Es posible que los clientes no puedan ver algunos de tus cambios"*. No es un perfil
      duplicado: llegamos por invitación del dueño. Falta que **el dueño**, desde su cuenta en
      business.google.com, diga qué estado ve:
    - *Verificado* → el aviso es por cambios pendientes de revisión; se puede mandar 0.5.
    - *Se requiere volver a verificar* / *Verificación pendiente* → que verifique él (hoy suele ser un
      video del cartel, el interior y algo que pruebe que es el dueño). Preguntarle si cambió hace
      poco nombre, dirección, categoría o teléfono: es la causa típica.
    - *No verificado* desde siempre → verificarlo; los 60 días del requisito de 0.5 arrancan ahí.
    - **Mientras tanto, desde la cuenta gerente: no tocar "Verificar" ni editar el perfil.** La
      verificación le corresponde al propietario y editar datos clave puede pedir otra.

**Decisión tomada:** conectamos con una cuenta **gerente nuestra**, no con la cuenta del dueño. Así el
vencimiento del refresh token (7 días mientras la app esté en Testing) nos pega a nosotros y no a él.
**Es un atajo de piloto**: con varios clientes, cada negocio conecta su propia cuenta desde el
dashboard — el código soporta las dos formas, es el mismo flujo.
**Pendiente de decidir:** usar una cuenta dedicada (`opinara.ops@…`) en vez de la personal del
compañero. Con un local da igual; con cinco, es la diferencia entre un trámite y un problema el día
que esa persona no esté disponible.

### Prueba local del circuito del QR (2026-10-22)

Hecha con backend y frontend en la máquina de desarrollo, expuestos en la red local para escanear
desde el celular, contra una base aparte (`opinara_piloto`) para no mezclar con el seed:

```bash
# backend
DATABASE_NAME=opinara_piloto PUBLIC_APP_BASE_URL=http://<IP-LAN>:5173 yarn start:dev
# frontend
VITE_API_BASE_URL=http://<IP-LAN>:3000/api yarn dev --host 0.0.0.0
```

Se dio de alta el negocio real (*Mi piace gelato*) desde la UI, la sucursal manual por API con el
Place ID `ChIJqdYnXOuYvJURvSXPqYwrpkQ` y la campaña *Mostrador* desde la UI. **Funcionó de punta a
punta**: escaneo, opinión interna y salto al formulario de reseña del local correcto.

- [x] ~~Repetirla con 1 o 2 estrellas~~: ya no aplica, el QR no tiene formulario propio (2026-10-25).
- [ ] La reseña de Google que se dejó durante la prueba hay que **borrarla**: la dejó alguien
      vinculado al perfil, y Google lo trata como conflicto de intereses.

**Pendientes que salieron de la prueba.** El primero frena la impresión del QR; el resto, no:

1. ✅ *Resuelto el 2026-10-25 con el QR directo a Google (ver `ESTADO.md`): la página del QR hace
   `location.replace`, así que "atrás" desde Google ya no la recarga ni suma otro escaneo. Volver a
   escanear el QR sí cuenta, y está bien: es otro escaneo.* **Los escaneos se cuentan por carga de página, no por visita.** El `GET` público suma un escaneo
   cada vez (`public-campaigns.service.ts`), y al volver de Google el navegador del celular recarga la
   landing: dos visitas reales quedaron como `scans: 4`, y el embudo mostró "50% dejaron opinión"
   cuando fue el 100%. El frontend ya evita el doble conteo dentro de una misma carga (StrictMode,
   refetch, reintentos), no entre recargas. **Queremos el número exacto de escaneos**: hay que
   deduplicar la visita (recordar en el navegador que esa campaña ya se contó y pedir la landing sin
   contar) antes de imprimir el QR de verdad, o el primer número que vea el dueño ya sale inflado.
2. **El banner "Falta conectar Google" dice que sin conexión no se pueden generar campañas.** Con
   sucursales manuales ya no es cierto, y al dueño le hace pensar que algo está roto.
3. **El QR no se ve al volver a entrar a la campaña**: hay que tocar "Generar QR" de nuevo (devuelve el
   mismo, pero no es obvio).
4. **No hay pantalla de alta manual de sucursales**: hoy se carga por API. Junto con eso, mapear
   `LOCATION_NOT_SYNCABLE` en el frontend y no ofrecer "Sincronizar" en las sucursales manuales.

### Etapa 1 — QR en el mostrador (no espera a Google)

- [ ] Dominio con `api.` y `app.`, HTTPS. Mongo Atlas (M0 alcanza). **Una sola instancia** del
      backend: el candado del cron de sincronización es en memoria.
- [ ] Commitear el repo del **frontend**: hoy `master` no tiene ningún commit.
- [ ] `.env.prod` del backend:
      ```
      NODE_ENV=production             # "prod" no es un valor válido: el backend no arranca
      DATABASE_URI=mongodb+srv://…
      DATABASE_NAME=opinara
      JWT_SECRET_KEY=<nueva>          # las tres, generadas con:
      JWT_REFRESH_SECRET_KEY=<nueva>  # node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
      TOKEN_ENCRYPTION_KEY=<nueva>
      CORS_ORIGINS=https://app.tu-dominio.com
      PUBLIC_APP_BASE_URL=https://app.tu-dominio.com
      GOOGLE_CLIENT_ID=… / GOOGLE_CLIENT_SECRET=…
      GOOGLE_REDIRECT_URI=https://api.tu-dominio.com/api/auth/google/callback
      GOOGLE_OAUTH_SUCCESS_URL=https://app.tu-dominio.com/configuracion/google/conectado
      GOOGLE_OAUTH_ERROR_URL=https://app.tu-dominio.com/configuracion/google/conectado   # misma ruta: el backend agrega ?error=CODE
      REVIEW_SYNC_ENABLED=false       # no hay nada que sincronizar hasta la Etapa 2
      ```
      Frontend: `VITE_API_BASE_URL=https://api.tu-dominio.com/api`, `VITE_ENABLE_MSW=false`.
      Verificar el deploy con `GET /api/health` → `{"status":"ok","database":"up"}`.
- [ ] Alta del negocio: crear el admin (`yarn admin:create`), dar de alta al dueño (`POST /api/admin/users`) → crear el business → **alta manual de la
      sucursal** con el Place ID → crear la campaña → generar el QR.
      **Antes de imprimir**: abrir el `googleReviewUrl` que devuelve el alta y confirmar que cae en el
      formulario de reseña del local correcto. Si el Place ID está mal, todo lo demás hereda el error.
- [ ] Probarlo con un celular propio, con datos móviles: el QR tiene que caer directo en el
      formulario de reseña del local (sin dejar la reseña). Confirmar que `stats` del endpoint de la
      campaña quedó en `scans: 1, feedbacks: 0, googleClicks: 1`, y que tocar "atrás" no suma otro.
- [ ] Dejar dicho con el local, antes de arrancar: el QR lleva **directo a Google**, sin filtro (filtrar
      por calificación es *review gating* y Google puede restringirle el perfil); lo que mide el panel
      son escaneos, no reseñas escritas; y **las reseñas todavía no se ven en el panel** hasta la Etapa 2.

### Etapa 2 — Con la API aprobada (~30 min, con el compañero disponible)

- [ ] Confirmar cuota en 300 QPM y habilitar la Google My Business API.
- [ ] **Avisos en tiempo real (Pub/Sub)**, antes de importar: así la importación ya registra la
      cuenta. Si se hace después, la reconciliación diaria (3:30) la registra sola. Ver
      *Avisos de reseñas por Pub/Sub* más abajo.
- [ ] **El compañero** (la cuenta gerente) conecta desde el dashboard: `POST /google/connect` → autoriza.
- [ ] Importar la sucursal: `GET /google/accounts` → `GET /google/locations?accountName=…` →
      `POST /google/locations/import`. La importación **adopta la sucursal manual por Place ID**:
      conserva su `urn`, así que **el QR ya impreso sigue funcionando**. Verificar que quede **una
      sola** sucursal en el listado y que pase a `source: "GOOGLE"`.
- [ ] Primera sincronización completa: `POST /businesses/:businessUrn/google/sync`.
- [ ] Responder una reseña desde el dashboard y confirmarlo en Google Maps.
- [ ] Activar el cron: `REVIEW_SYNC_ENABLED=true` y reiniciar. Con los avisos prendidos corre cada
      hora como respaldo; sin ellos, cada 15 minutos.
- [ ] Dejar una reseña de prueba en el local y verla aparecer en Opinara en segundos. En el log:
      `Synced urn:location:…` sin que haya pasado el cron.

#### Avisos de reseñas por Pub/Sub

Google empuja un aviso por cada reseña nueva o editada y Opinara sincroniza **solo esa sucursal**.
**Costo:** la API de Business Profile es gratis; Pub/Sub tiene una capa gratuita de 10 GB por mes y cada
aviso pesa unos pocos KB, así que en la práctica es cero. Pub/Sub sí pide una **cuenta de
facturación** (tarjeta) vinculada al proyecto: conviene una alerta de presupuesto baja (por ejemplo,
USD 1).

```bash
P=opinara-509000
API=https://api.opinara.com.ar/api/google/notifications
gcloud services enable pubsub.googleapis.com --project=$P

# 1. El topic, con permiso de publicación para Google Business Profile
gcloud pubsub topics create gbp-reviews --project=$P
gcloud pubsub topics add-iam-policy-binding gbp-reviews --project=$P \
  --member=serviceAccount:mybusiness-api-pubsub@system.gserviceaccount.com --role=roles/pubsub.publisher

# 2. La cuenta de servicio que firma los avisos que recibe el backend
gcloud iam service-accounts create pubsub-push --project=$P --display-name="Pub/Sub push a Opinara"

# 3. La suscripción push al backend, con token OIDC
gcloud pubsub subscriptions create gbp-reviews-push --project=$P --topic=gbp-reviews \
  --push-endpoint=$API \
  --push-auth-service-account=pubsub-push@$P.iam.gserviceaccount.com \
  --push-auth-token-audience=$API \
  --ack-deadline=30 --min-retry-delay=10s --max-retry-delay=600s --message-retention-duration=1d
```

Variables del backend (`.env.prod`) y reiniciar:

```
GOOGLE_NOTIFICATIONS_ENABLED=true
GOOGLE_NOTIFICATIONS_TOPIC=projects/opinara-509000/topics/gbp-reviews
GOOGLE_NOTIFICATIONS_AUDIENCE=https://api.opinara.com.ar/api/google/notifications
GOOGLE_NOTIFICATIONS_PUSH_SERVICE_ACCOUNT=pubsub-push@opinara-509000.iam.gserviceaccount.com
```

- El endpoint rechaza con 401 todo lo que no venga firmado por esa cuenta de servicio y con esa
  audiencia. Con `GOOGLE_NOTIFICATIONS_ENABLED=false` responde 404.
- **Verificar el formato del primer aviso real.** Google documenta que trae `location_name` y
  `review_name`, pero no publica un ejemplo del JSON; el backend busca el nombre de la sucursal en
  cualquier campo. Si en el log aparece `Ignored a Google notification without a recognizable
  location`, mirar el mensaje en la consola de Pub/Sub y ajustar `GooglePushService.parse`.
- **Un solo topic por cuenta de Google.** Si el negocio ya usa otra herramienta que configuró sus
  avisos, Opinara no la pisa: la cuenta queda en `CONFLICT` (en `google_connections.notificationAccounts`)
  y ese negocio se sincroniza solo con el cron. El admin lo muestra en el detalle del negocio
  (Google Business Profile → *Avisos de reseñas*).
- Si la suscripción da error de token, falta que el agente de Pub/Sub pueda firmar como la cuenta de
  servicio: rol `roles/iam.serviceAccountTokenCreator` para
  `service-819004417413@gcp-sa-pubsub.iam.gserviceaccount.com`.

### Etapa 3 — Dejar de ser piloto

- [x] **App de OAuth publicada** (2026-11-12): estado *En producción*, usuarios externos. La consola
      clasifica `business.manage` como **permiso no sensible**, así que no hace falta la revisión con
      video ni hay límite de 100 usuarios, y el refresh token ya no vence a los 7 días.
      Las conexiones hechas antes de publicar se crearon en modo Prueba: **reconectar Google una vez**.
- [x] Correo de asistencia al usuario: `opinara.soporte@gmail.com` (2026-11-12). Esa cuenta es **Editor**
      del proyecto, no Propietario: la invitación como Propietario de una cuenta Gmail quedaba en un
      bucle al aceptarla. Tiene verificación en 2 pasos (Google Cloud la exige desde el 2026-11-11).
- [x] **Marca verificada y publicada** (2026-11-12): Google la verificó en minutos. La pantalla de
      consentimiento muestra "Opinara", el correo de soporte y los links a privacidad y términos.
      **Subir un logo o cambiar nombre, dominio o links pide verificarla de nuevo.**

## Síntomas y qué significan

| Síntoma | Causa |
|---|---|
| La *Google My Business API* no aparece en la biblioteca | normal: se hace visible recién con el Basic API Access aprobado |
| `redirect_uri_mismatch` al conectar | `GOOGLE_REDIRECT_URI` no es idéntico al de la consola |
| "Acceso bloqueado" en la pantalla de Google | la app volvió a modo Prueba y la cuenta no está en *Usuarios de prueba* |
| `GOOGLE_RATE_LIMITED` ("Google está limitando los pedidos") al listar cuentas, recién conectado | todavía sin aprobación: con cuota 0 Google responde **429** `RESOURCE_EXHAUSTED`, no 403. Comprobado el 2026-11-01 |
| `GOOGLE_PERMISSION_DENIED` | le sacaron el acceso al perfil a nuestra cuenta, o la API no está habilitada en el proyecto |
| `GOOGLE_MISSING_REFRESH_TOKEN` | esa cuenta ya había autorizado antes: revocar en su cuenta de Google y reconectar |
| `GOOGLE_CONNECTION_REVOKED` a los 7 días | la conexión se hizo con la app en Testing (antes del 2026-11-12): reconectar |
| Log `Ignored a Google notification without a recognizable location` | Google mandó el aviso con un formato que el backend no reconoce: ver *Avisos de reseñas por Pub/Sub* |
| `POST /api/google/notifications` da 401 en la consola de Pub/Sub | `GOOGLE_NOTIFICATIONS_AUDIENCE` o `…_PUSH_SERVICE_ACCOUNT` no coinciden con la suscripción |
| `LOCATION_NOT_SYNCABLE` | la sucursal es manual y todavía no se importó de Google |
| `GOOGLE_RATE_LIMITED` con la API ya aprobada | 300 QPM por proyecto, compartidos entre todos los negocios |
