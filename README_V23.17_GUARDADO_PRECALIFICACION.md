# CrediZas V23.17 — Corrección del guardado de Precalificación

Base completa: V23.16. Se conservan el paquete npm, configuración de Cloudflare, KV/R2, datos, API V1, paginación, métricas y documentación histórica.

## Causa raíz
El editor histórico genera botones con `data-save-stage-all="PRECALIFICACION"`, pero el manejador leía `b.dataset.saveStage`. Como el atributo correcto es `b.dataset.saveStageAll`, la etapa llegaba indefinida, se elegía el selector de Formalización y el backend podía usar la etapa activa por defecto. Así se guardaba Formalización SUBIDA, se actualizaba la fecha y Precalificación permanecía APROBADA. V23.16 había arreglado el flujo de servidor, pero no este enlace de eventos del navegador.

## Operación
1. Desplegar el ZIP y recargar `/admin` (Ctrl+F5). Verificar **V23.17** junto a las pestañas Casos/Análisis.
2. Buscar el expediente. En Estados, pulsar **Solicitar corrección de Precalificación**. Alternativamente, Configuración → Editar pasos / estados → Precalificación → REQUIERE INFORMACIÓN.
3. Escribir el parámetro o motivo en el cuadro de texto de la fila y pulsar **Guardar** correspondiente a Precalificación. Ya no se usa `prompt` para solicitar detalle.
4. La tabla solo confirma el cambio si la respuesta de la API incluye el expediente correcto y el estado solicitado. Aparece **Estado guardado: Precalificación → REQUIERE INFORMACIÓN**. Formalización se conserva en pausa, pendiente VENDEDOR. Si falla KV u otra validación, aparece el error HTTP y se conserva el texto para reintentar.
5. Vendedor → Mis solicitudes → Actualizar → Corregir Precalificación. Se mantiene el flujo V23.16: reingreso, revisión administrativa y nuevas cuotas/ratificación si cambia el monto.

## Seguridad y cuotas
No se habilita devolución simple para créditos con resolución bancaria o cierre. No hay migraciones, nuevos secretos, listados adicionales automáticos ni segunda escritura de expediente. Una respuesta de un listado iniciada antes del guardado no sustituye el cambio confirmado. Si una consulta posterior devuelve un registro con `updated_at` anterior, la pantalla administrativa conserva temporalmente (hasta 90 segundos) el último resultado confirmado e informa del retraso. Esta protección solo aplica a la pantalla actual y no garantiza consistencia inmediata entre instancias de KV. La API conserva sus rutas y permisos; la respuesta de control incluye `release: "23.17"`.

## Validación
18 suites Node heredadas aprobadas. Nueva prueba de interfaz en Chromium (`tests/browser/smoke-v2317.py`, `fixture-v2317.mjs`), con HTML real del Worker, clics en el editor histórico y botón directo, detalle obligatorio, etapa explícita en PATCH, persistencia tras recrear la página, editor activo y error 503 simulado de KV que conserva el texto. Por restricciones del navegador se cargó el HTML mediante `set_content` y se puenteó `fetch` al Worker local usando Python; no se probó navegación normal ni conexión Cloudflare real. No se ha modificado ningún expediente de producción.

Para repetir: `node --check src/index.js`, ejecutar cada `tests/regression*.mjs` con Node 22 y, opcionalmente, `python tests/browser/smoke-v2317.py` con Chromium y Playwright instalados.
