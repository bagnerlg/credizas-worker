# CrediZas V23.20 — Integración gerencial ZASCONTROL

Actualización acumulativa de V23.19. Conserva `wrangler.jsonc`, `package.json`, bindings, secretos cifrados, clave original de lectura, 55 operaciones previas y flujos existentes. No requiere migración. No incorpora nuevos secretos, archivos de datos reales ni tokens.

Tres GET administrativos con Bearer `read`: `/api/v1/zascontrol/catalogs`, `/api/v1/zascontrol/daily-results`, `/api/v1/zascontrol/cohorts`. La llamada daily-results entrega actividad, cohortes, catálogos y conciliación completa por fecha, asesor, departamento y municipio. El catálogo declara sin relación confirmada los campos de kiosco y referencias ZASCRM/ZASCONECT. No inventa asociaciones. El alcance de los endpoints administrativos anteriores no cambia.

- `integration/CONTRATO_ZASCONTROL_V1.md`: contrato, definiciones, ejemplos, límites y advertencias.
- `integration/CONTRATO_API_V1.md`: contrato acumulativo de API V1; directorio `operations.json` actualizado a 58 operaciones.
- `integration/credizas-client.mjs`: métodos adicionales para Node.js.
- `integration/VERIFICAR-API-CREDIZAS-ZASCONTROL-V2320.ps1`: verificador, salida JSON agregada, sin escrituras.
- `tests/regression-v23.20-zascontrol.mjs`: prueba nueva con datos sintéticos, reproduce 16/7 y 7/13 del reporte anterior, verifica deduplicación, montos desconocidos, permisos y privacidad, caché, invalidación y lecturas parciales.

## Despliegue

1. Actualizar el repositorio existente con el ZIP completo. Antes de desplegar, comprobar que la configuración Wrangler no sea una copia anterior a credenciales revocadas o cambios del panel. El archivo de esta entrega es idéntico a V23.19.
2. `npm run check` y `npm run deploy` (procedimiento habitual).
3. Confirmar versión V23.20 en Administración. Usar la credencial existente en el verificador PowerShell, no enviarla por chat.
4. Desde ZASCONTROL utilizar una consulta central `daily-results?from=2026-12-07&to=2026-12-11`. Guardar el JSON agregado de una captura completa en su backend; filtros locales, no repetir llamadas por asesor o departamento.

## Límites y verificación

21 suites Node de regresión aprobadas en Node 22.16.0. Las pruebas no usan datos reales de producción. El verificador PowerShell no se pudo ejecutar aquí (PowerShell no está instalado); se entrega para probar en Windows. No se realizó despliegue ni prueba real de cuotas/CPU en Cloudflare. La caché es en memoria por instancia, 120 segundos (15 si parcial), no un snapshot global/persistente. Un escaneo frío se limita a 1,000 expedientes y presupuesto de llamadas; si no está completo, se informa y los montos totales/tasas quedan null. Los datos históricos incompletos, montos actuales en vez de históricos y fechas aproximadas se identifican. Las cifras reales de los dos rangos deben verificarse después del despliegue. No se infieren desembolsos efectivos.
