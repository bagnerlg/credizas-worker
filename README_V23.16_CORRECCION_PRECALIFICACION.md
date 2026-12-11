# CrediZas V23.16 — Devolver Precalificación con Formalización subida

Base: V23.15 completa. No modifica bindings KV/R2, Wrangler, secretos, paquete npm ni despliegue.

## Flujo
1. Administrador → Casos → Configuración → Editar pasos / estados → Precalificación → REQUIERE INFORMACIÓN → Guardar → escribir detalle obligatorio.
2. El expediente queda en PRECALIFICACION / REQUIERE DATOS y pendiente del vendedor. La Formalización se mantiene guardada y en pausa; no se eliminan fotografías ni archivos. El editor prioriza P1 aunque exista P2. La tabla se actualiza con la respuesta PATCH sin recargar automáticamente todo KV.
3. Vendedor → Mis solicitudes → Actualizar → Corregir Precalificación. Verá el detalle en el formulario, podrá editar y reenviar. El expediente original pasa a REINGRESADO (no se crea otro).
4. Administrador revisa y aprueba de nuevo. Si el monto es el mismo, conserva las cuotas ratificadas y continúa con Formalización. Si P2 estaba aprobada, se devuelve a SUBIDA para revisión. Si cambia el monto, se archivan las cuotas y ratificación anteriores, se exigen nuevas cuotas y ratificación, y se habilita revisar P2 sin perder sus archivos. Se registra bitácora.
5. Para casos con resolución bancaria, evidencia final o cierre por cliente, esta devolución simple desde APROBADA no está habilitada. Se requiere un procedimiento administrativo específico, no un cambio que contradiga una resolución existente.

## API
Mismas rutas y permisos: PATCH /api/v1/admin/cases/:id/control con etapa PRECALIFICACION, estado REQUIERE DATOS y detalle. El GET de detalle devuelve edit_stage1 y requirement. POST /api/v1/stage1/submit reingresa. El resumen agrega estado_formalizacion_guardado para distinguir el estado conservado de P2 mientras está en pausa. Si cambia monto, el nuevo ciclo de cuotas permite ratificar con P2 guardada únicamente en el caso de una corrección P1 archivada y P2 pendiente de corrección, sin resolución bancaria/evidencia.

## Validación
Pruebas Node.js: 17 suites heredadas más regression-v23.16-return-stage1.mjs. Incluye recorrido P1/P2/P3 con KV, R2 y servicios externos simulados, control nativo de administración, permisos vendedor/API, reingreso, monto cambiado, nuevas cuotas y funciones JS generadas. No se realizó despliegue ni prueba visual completa en navegador. KV puede mostrar información anterior temporalmente entre instancias; actualizar manualmente si es necesario. No se ha accedido al expediente real.
