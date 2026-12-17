# CrediZas V23.21 — Diagnóstico de tiempos de proceso

Base acumulativa: V23.20. En Administración > Análisis, debajo de los reportes existentes, aparece el nuevo diagnóstico. Seleccionar fechas, asesor y referencia en horas (24 predeterminadas, editable de 1 a 720; no es un SLA oficial). Pulsar Consultar tiempos. No hay sondeo automático. El detalle se pagina localmente de 20 en 20 y permite filtrar por responsable y estado. Descargar Excel exporta el snapshot consultado completo (formato XML Spreadsheet 2003, extensión .xls compatible con Excel, como el exportador anterior) en tres hojas: Resumen, Detalle y Criterios. No requiere otra consulta de KV. Contiene nombre del cliente e ID del expediente para investigación administrativa, no DPI, teléfono ni documentos. Tratar el archivo como información interna.

## Procedimientos

- Precalificación: primer envío o reingreso hasta aprobación, rechazo o requerimiento de datos. EN REVISION no termina el reloj.
- Corrección de Precalificación: desde requerimiento hasta reingreso, vendedor/cliente.
- Gestión y envío de cuotas: aprobación P1 hasta envío de cuotas; Administración/banco.
- Ratificación: cuotas enviadas hasta ratificación; vendedor/cliente.
- Entrega de Formalización: ratificación o devolución P2 hasta envío/reingreso; vendedor/cliente.
- Revisión de Formalización: envío/reingreso hasta aprobación/rechazo/requerimiento; si P1 se devuelve se interrumpe y solo se reanuda al quedar habilitada nuevamente.
- Gestión y registro de respuesta bancaria: aprobación P2 hasta registro de respuesta; Administración/banco.
- Carga de los tres PDF: registro de respuesta hasta documentos listos; Administración.
- Firma y evidencia: documentos listos hasta envío de evidencia; vendedor/cliente.
- Revisión de evidencia y cierre: envío de evidencia hasta finalización; Administración.

No se dispone de timestamps independientes de envío/recepción del banco: no atribuir al administrador todo el tiempo de cuotas o respuesta bancaria. Los KPI de pendientes y atenciones administrativas incluyen solamente etapas de responsabilidad administrativa exclusiva. Las horas son calendario, no laborales ni tiempo efectivo trabajado. Se incluyen turnos que intersectan el rango (inclusive en hora Guatemala); se mide el intervalo completo desde su inicio hasta respuesta o corte, no únicamente horas dentro del rango. Corte = fin del día Hasta o fecha/hora de la consulta si Hasta es hoy o futuro. Un turno iniciado anteriormente puede aparecer como arrastre. Los cortes históricos se reconstruyen con la bitácora; el responsable y situación histórica pueden estar incompletos si faltan eventos. Cada reingreso o ciclo de corrección es un turno, no una nueva solicitud. No se suma tiempo de vendedor a administrador. P90 por rango más próximo. Promedio, P90 y máximo usan exclusivamente turnos atendidos con fechas verificables; pendientes tienen edad propia, interrupciones se reportan aparte. Una intervención administrativa con requerimiento de datos termina ese turno; no significa aprobación.

## Calidad y límites

Se prefieren eventos de bitácora; como respaldo se utilizan timestamps explícitos de etapas cuando corresponde. No se usa updated_at para inferir una decisión. Cuando faltan fechas o el estado actual contradice la historia se indica sin fecha suficiente; no se inventan horas ni se convierten a cero. La bitácora existente conserva hasta 80 eventos, por lo que el reporte señala bitácoras potencialmente truncadas, timestamps inválidos y hitos vigentes sin fecha asignable. Los hitos sin fecha no pueden atribuirse con certeza a un rango histórico. Una reconstrucción histórica no es una auditoría inmutable. La referencia de horas es un criterio de seguimiento configurable, no prueba por sí sola de negligencia. El registro actual de administrador es por rol, no por usuario individual; el asesor es el vendedor asociado al expediente.

## Rendimiento y seguridad

GET interno /api/admin/process-timing?from=2026-12-01&to=2026-12-17&target_hours=24&seller_id= (sesión admin). Reutiliza listAnalyticsCaseRecords y directorio en caché temporal de V23.20, no escribe KV/R2 ni llama a IA. No se añade al contrato externo de ZASCONTROL ni a API V1. Los 58 recursos anteriores permanecen sin cambios. La caché es por instancia, en frío hay un recorrido de expedientes como otros reportes. Los errores de lectura se presentan como errores; el límite y las restricciones del directorio existente siguen vigentes. Sin cambios en bindings, secretos ni Wrangler.

## Validación

`node tests/regression-v23.21-process-timing.mjs` valida etapas, requerimientos/reingresos, pausa P2, pendiente, cortes históricos, zona Guatemala, ausencia de fechas, acceso, caché y Excel. `python tests/browser/smoke-v2321.py` verifica clics reales de Chromium, filtros, consulta manual, paginación y descarga con Worker local y KV simulado. Las pruebas no acceden a producción.

Despliegue habitual de ZIP completo. Sin migraciones. Tras desplegar, Ctrl+F5 y verificar V23.21.
