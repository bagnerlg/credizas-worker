# V23.12 · API de lectura y escritura para sistemas externos

Base V23.11. Se añade `/api/v1` con credenciales Bearer independientes y scopes; se reutiliza el router y motor original. Se añaden endpoints de identidad, descubrimiento de operaciones, reglas, estimación, listado paginado y ficha con permisos. La UI original continúa usando las mismas rutas y cookies. No se modifica package.json ni wrangler.jsonc; KV y R2 permanecen en los mismos bindings.

- `integration/CONTRATO_API_V1.md`: contrato, campos, multipart, flujo, roles, errores y conexión Node.js / Next.js.
- `integration/credizas-client.mjs`: cliente de backend sin dependencias; sin secretos incorporados.
- `integration/generate-key.mjs`: genera token aleatorio y entrada hash para el secreto `CREDIZAS_API_KEYS_JSON`.
- `integration/operations.json`: catálogo de operaciones para integrar (la API `/operations` filtra las disponibles a cada credencial).
- `tests/regression-v23.12-integration-api.mjs`: recorrido API completo y controles de seguridad.

Activación: desplegar por el mecanismo habitual y crear el nuevo secreto del Worker como se explica en el contrato. Sin secreto, API v1 deshabilitada; interfaz original intacta. No usar credenciales reales en el repositorio.

Limitaciones: respuestas administrativas por consulta periódica, no webhook. El consumidor genera PDF de P1/P2 y realiza Tesseract de cuotas/aprobación (como UI actual), luego transmite los resultados. No se ha modificado el código del otro sistema. No se prueban OCR real, R2 real ni despliegue Cloudflare en esta entrega. KV no proporciona transacciones multi-escritura; evitar cambios simultáneos y reintentos ciegos. Operaciones peligrosas como simulación administrativa no se exponen. No se añade un editor de secretos en la UI. La exportación Excel conserva el límite legado; el listado externo paginado sí permite recorrer todas las claves.
