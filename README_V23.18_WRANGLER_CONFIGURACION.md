# CrediZas V23.18 — Conservación de configuración Wrangler

Actualización acumulativa sobre V23.17. No modifica expedientes, reglas de crédito, estados, cuotas, rutas existentes, namespace KV ni bucket R2. No incorpora todavía el panel de consumo ni D1.

## Configuración de producción

`wrangler.jsonc` incorpora la entrada JSON exacta `zascontrol-admin-read` suministrada por el propietario, con rol `admin`, alcance `read`, vencimiento 2027-12-11T21:28:09.5746830Z y hash SHA-256, nunca el Bearer original. Se mantienen todos los valores anteriores de `vars`. `keep_vars: true` conserva variables adicionales configuradas en el panel. Las variables explícitas del archivo, incluyendo el conjunto de credenciales, prevalecen sobre las del panel al desplegar.

**Antes de desplegar:** comparar el conjunto de credenciales activas del panel con el archivo. Si hay otras claves, conservarlas convirtiendo la entrada a un arreglo. Si una clave se rota, revoca o cambia de vencimiento, actualizar el archivo antes de desplegar; un archivo histórico podría reactivar una clave revocada. No compartir públicamente este paquete de configuración. Si la política de seguridad exige mantener incluso los hashes como secretos, retirar primero `CREDIZAS_API_KEYS_JSON` de `vars` y configurarlo como secreto cifrado, sin colisión de nombres.

Los valores reales de ADMIN_USER, ADMIN_PASSWORD, ADMIN_SESSION_SECRET, FCB_API_PASSWORD, OPENAI_API_KEY y ZASHOME_API_KEY no se incluyen. Wrangler conserva secretos existentes durante despliegues normales al mismo Worker. FCB_API_USER también se conserva si ya existe; la conexión FCB requiere usuario y contraseña. No se declaran secretos obligatorios nuevos para no impedir el funcionamiento con OCR alternativo ni integraciones opcionales.

## Compatibilidad API v1

El lector admite un objeto JSON nativo, un arreglo nativo, un objeto serializado como texto y el arreglo serializado histórico. Se mantienen la verificación SHA-256, rechazo de credenciales vencidas/inactivas, control de roles, scopes y propiedad. La credencial admin read puede consultar expedientes y documentos además de analítica, según el contrato v1 existente; no puede escribir, eliminar ni registrar vendedores. Mantener el token exclusivamente en backend de ZASCONTROL. No se generan nuevas credenciales.

## Pruebas

19 suites Node de regresión aprobadas, incluida `tests/regression-v23.18-wrangler-json.mjs` con tokens aleatorios de prueba, los cuatro formatos, permisos, vencimiento, desactivación y configuraciones inválidas. `node --check src/index.js` aprobado. No se ejecutó Chromium ni Wrangler contra Cloudflare real; no se validó el token real ni se desplegó. No se necesitan migraciones.

## Despliegue

Después de revisar las credenciales, actualizar el repositorio habitual y ejecutar `npm run deploy` o el proceso CI existente. Verificar `V23.18` en Administración y consultar `GET /api/v1/me` con el token existente de ZASCONTROL desde su backend. Debe devolver `key_id: zascontrol-admin-read`, `role: admin`, `scopes: ["read"]`. Nunca imprimir el token en logs. Si devuelve 401 comprobar token, vigencia y habilitación; si devuelve 503 comprobar el binding JSON desplegado.
