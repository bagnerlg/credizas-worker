# CrediZas V23.22 — Atrasos administrativos en lenguaje claro

Base: ZIP completo V23.21. No requiere migraciones ni nuevos secretos. Desplegar al mismo Worker mediante el procedimiento habitual.

## Uso
Administración → Análisis → ¿Dónde se están atrasando los créditos? Seleccionar fechas, asesor opcional y referencia de horas (24 por defecto); pulsar Consultar tiempos. El corte histórico no equivale a pendientes de hoy. Cambiar filtros de consulta oculta el resultado anterior hasta consultar nuevamente.

- Primera vista: pendientes de respuesta, pendientes atrasados, gestiones ya respondidas tarde y mayor espera pendiente. Los contadores son gestiones/turnos, no necesariamente clientes únicos.
- Pendientes atrasados: solo responsabilidad directa del administrador; orden descendente de espera. Tiempo total y exceso sobre referencia se muestran separados en días, horas y minutos, con precisión aproximada al minuto (motor original redondea horas a dos decimales).
- Respondidas tarde: resoluciones completadas fuera de referencia. Una respuesta puede ser aprobación, rechazo o solicitud de corrección.
- Todos los pendientes, sin fecha verificable y banco/cuotas: vistas locales, sin otra consulta. Los tiempos compartidos no se suman a las tarjetas administrativas. Las fechas desconocidas no se consideran cero ni atraso confirmado.
- Resumen por acción: revisión inicial, revisión de documentos, carga de documentos para firma y revisión de evidencia/cierre. El detalle completo y metodología conserva la tabla técnica anterior plegada por defecto.
- Excel (.xls SpreadsheetML): hoja Prioridades primero, con tiempos numéricos y legibles, exceso, responsable y situación; conserva Resumen, Detalle y Criterios. Exporta el diagnóstico consultado completo, no la página visible. La hoja Prioridades reúne pendientes administrativos, respuestas administrativas tardías, gestiones administrativas sin fecha y espera compartida pendiente/tardía; el resto está en Detalle.

## Alcance y validaciones
Sin cambios en src/process-timing.js, reglas de medición, autenticación, API gerencial, datos, KV, R2 ni Wrangler. Solo se modifica la interfaz de Administración y exportación local. La consulta se mantiene manual. La referencia es editable y se mide en horas calendario. No hay fechas independientes del envío al banco y respuesta; no se atribuye todo al administrador. Historial incompleto y corte histórico se advierten.

22 suites Node de regresión aprobadas y pruebas locales Chromium (smoke-v2321.py y smoke-v2322.py) de prioridades, orden, filtros, paginación, exportación de cuatro hojas y ausencia de consultas adicionales al navegar. Pruebas con expedientes ficticios; no se ha desplegado ni comprobado producción.
