# CrediZas V23.15 — Retomar oferta rechazada

Base: V23.14. Cambio funcional puntual, anterior al panel de consumo y a la migración D1 pendientes.

## Flujo
1. Vendedor abre Mis solicitudes y pulsa Retomar solicitud junto a una oferta rechazada por el cliente. Confirma el regreso a revisión. Puede también consultar el expediente cerrado.
2. Se conserva el ID, datos originales, fecha de primer envío, documentos, PDF, historial y propietario. Se elimina únicamente el cierre vigente, y se archivan la oferta, motivo, fecha de rechazo y control anterior en stage3.offer_resumptions.
3. Precalificación = SUBIDA; Paso 3 = SOLICITUD RETOMADA; Pendiente = ADMINISTRADOR. El listado administrativo filtrado por SUBIDA incluye el caso. Acción: Revisar solicitud retomada. Actualizar manualmente el listado para ver cambios de otras sesiones.
4. Administrador revisa, aprueba y remite nuevas cuotas. El vendedor ratifica la nueva oferta; no puede ratificar la oferta archivada. Rechazos administrativos, créditos finalizados o casos con Formalización/ratificación/entrega no son elegibles.

## Datos y consumo
Una escritura de expediente junto con su metadata KV. No se crean claves nuevas ni se borran archivos. Se conserva paginación bajo demanda de V23.14; no se reactivan sondeos periódicos. Sin migración, nuevos secretos ni cambios de configuración. Historial de rechazo y cuotas anteriores conservado también para Análisis: evento de rechazo sigue contando en su período; el caso reabierto ya no se considera rechazo vigente de la cohorte. La retoma suma al indicador Contacto retomado, no a Solicitudes ingresadas. Fecha de retoma independiente de fecha de ingreso. Si una solicitud histórica no tiene fecha fiable de rechazo, no se inventa una fecha.

## API
Se reutiliza POST /api/v1/stage3/resume con case_id. Ver integration/CONTRATO_API_V1.md. El cliente externo debe habilitar el botón según permissions.resume_rejected_offer o summary.puede_retomar_oferta. No se amplían privilegios ni se agregan rutas.

## Verificación e instalación
Ejecutar `npm run check` y `for f in tests/*.mjs; do node "$f"; done` (Bash). 17 suites Node, incluidos scripts HTML compilados y prueba nueva de reapertura, aislamiento, historial, métricas, nueva oferta y Bearer. Usar ZIP completo sobre V23.14 y desplegar según procedimiento habitual. No ejecutar migraciones. Probar con un expediente de prueba primero, actualizar ambos listados. No se ha desplegado ni usado datos reales; no se ejecutó una prueba visual completa en navegador. La consistencia eventual KV y las limitaciones preexistentes de escrituras concurrentes se mantienen.
