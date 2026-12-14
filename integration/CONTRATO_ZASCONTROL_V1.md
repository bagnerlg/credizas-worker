# CrediZas V23.20 — Contrato gerencial ZASCONTROL v1.0

## 1. Conexión y alcance

Base: `https://datosform.bagnerlg.workers.dev/api/v1`. Tres GET nuevos, con `Authorization: Bearer <token>` de rol `admin`, scope `read`. La credencial existente de ZASCONTROL sigue válida si no está vencida ni revocada. No se envían cookies, PIN, credenciales Cloudflare ni token de ZasHome. El token debe quedarse en el backend de ZASCONTROL. Las rutas nuevas no conceden escritura ni devuelven datos de clientes a nivel de expediente.

| Método y ruta relativa | Uso | Parámetros |
|---|---|---|
| GET `/zascontrol/catalogs` | Directorio gerencial | `snapshot_id` opcional |
| GET `/zascontrol/daily-results` | Actividad diaria, totales únicos del rango, cohortes, conciliación y catálogos **en una consulta** | `from`, `to`, filtros opcionales |
| GET `/zascontrol/cohorts` | Cohortes de ingreso y conciliación | `from`, `to`, filtros opcionales |

`from` y `to`: fechas inclusivas `YYYY-MM-DD`, máximo 366 días, en America/Guatemala. Ambos requeridos para resultados; parámetros desconocidos, duplicados o fechas inválidas devuelven 400. Filtros opcionales: `seller_id` (exacto), `department` y `municipality` (sin distinción de acentos y mayúsculas), `snapshot_id`. No se admite un filtro de kiosco hasta disponer de una relación confirmada. No se requiere hacer peticiones por asesor o departamento. El filtro es para casos especiales: filtrar en el consumidor por dimensiones de una sola respuesta es preferible.

Ejemplo: `GET /zascontrol/daily-results?from=2026-12-07&to=2026-12-11`. Respuesta 200, JSON, `Cache-Control: private, no-store`. `GET /operations` anuncia las tres rutas. Se conservan las 55 operaciones anteriores (58 en total). Importante: el alcance administrativo read de la API anterior sigue permitiendo lectura de expedientes/documentos por sus rutas existentes; esta extensión no revoca ese acceso ni modifica permisos de ZASIA. Los tres recursos nuevos solo entregan agregados. Si se requiere que la credencial ZASCONTROL no pueda consultar ninguna ruta privada anterior, se necesita una restricción explícita de credencial adicional; no se aplicó para conservar compatibilidad.

## 2. Esquema de respuesta

Los tres recursos devuelven `ok`, `schema_version` ("1.0"), `timezone`, `currency` (GTQ), `snapshot`, `quality`. Los recursos de resultados incluyen `range:{from,to}`, `basis`, `totals`, `rows` y `reconciliation`.

- `daily-results`: `basis=event_date`, `totals` (expedientes únicos por indicador en todo el intervalo), `rows` (fecha + dimensiones + indicadores), `range_rows` (dimensiones sin fecha, únicos en todo el intervalo), `cohorts` (objeto con `basis`, `totals`, `rows`) y `catalogs`.
- `cohorts`: `basis=first_submission_date_current_snapshot`, `totals`, `rows` agrupadas por fecha de primer ingreso y dimensiones. Un expediente pertenece a una única cohorte de ingreso. Se mide su evolución **hasta la captura**, no al último día histórico del rango.
- `catalogs`: `catalogs.sellers`, `catalogs.territories`, `references_status`, `territory_basis`. Incluye asesores registrados y observados en expedientes, incluso registrados sin casos cuando el directorio se pudo completar. El catálogo de territorios representa domicilios observados, no es un catálogo nacional exhaustivo. `active:null` significa que no hay confirmación de estado en el registro.

Cada fila de resultados tiene las dimensiones de la siguiente tabla y los mismos objetos `counts`, `estimated_counts`, `amounts` que `totals`. Cohortes añade `historically_rejected` y `rates`.

| Dimensión | Significado |
|---|---|
| `date` | Fecha de evento o primer ingreso, según recurso. No aparece en `range_rows`. |
| `seller_id`, `seller_name` | ID y nombre CrediZas. Nombre canónico del registro cuando existe. En casos antiguos sin ID, nombre histórico si está disponible; nunca unir automáticamente vendedores de diferentes sistemas por nombre. |
| `department`, `municipality` | Domicilio registrado en P1 en el momento de captura; departamento normalizado, municipio en mayúsculas sin acentos. `null` si no disponible. |
| `kiosk_id`, `zascrm_seller_id`, `zasconnect_seller_id` | `null`: no se encontró una relación confirmada persistida en V23.19. Se reservan para un mapeo explícito posterior. No se inventan IDs ni se consultan otros sistemas. |

Atribución: asesor y domicilio actuales en el registro, no una reconstrucción de su valor histórico el día del evento. Esto permite reconciliar por un mismo conjunto de dimensiones; si un dato se corrige, puede cambiar la atribución histórica. Si un municipio/departamento o asesor falta, mantener la fila con dimensión `null` (no descartarla de los totales).

## 3. Diccionario de indicadores

`counts` contiene todos los campos siguientes como enteros no negativos observados. Se deduplican por expediente e indicador dentro de cada agrupación. Distintos indicadores pueden contener el mismo expediente.

| Campo | Actividad (fecha del evento) | Cohorte (fecha del primer ingreso) |
|---|---|---|
| `ingresadas` | Primer envío P1. Reingresos no duplican. | Universo de solicitudes ingresadas. |
| `precalificacion_aprobada` | Revisión administrativa aprobada. | Alcanzó aprobación alguna vez, incluyendo evidencia de etapas posteriores. |
| `precalificacion_rechazada` | Rechazo administrativo P1. | Rechazo P1 vigente. |
| `formalizacion_rechazada` | Rechazo administrativo P2. | Rechazo P2 vigente. |
| `rechazo_administrativo` | Unión P1/P2. | Unión vigente P1/P2. |
| `cliente_rechaza` | Cliente rechazó las condiciones. | Rechazo del cliente vigente. |
| `rechazadas_total` | Unión de rechazos administrativos y cliente. | Unión de rechazos vigentes; no cuenta finalizados ni reabiertos que ya no están rechazados. |
| `cuotas_enviadas` | Envío de condiciones, incluso oferta posterior a retoma. | Alcanzó envío de condiciones. |
| `cliente_acepta` | Ratificación. | Alcanzó ratificación. |
| `formalizacion_enviada` | Envío/reingreso de P2. | Alcanzó Formalización. |
| `formalizacion_aprobada` | Aprobación administrativa P2. | Alcanzó aprobación P2. |
| `banco_registrado` | Registro administrativo de respuesta bancaria. | Con registro de respuesta bancaria. |
| `banco_aprobado` | Registro bancario vinculado al cupo positivo vigente por su fecha de registro (o única fecha histórica si no hay fecha vigente). | Con cupo positivo conocido. |
| `banco_aprobado_indeterminado` | Registro sin cupo conocido vinculado a esa fecha. No se usa el cupo posterior para afirmar que un registro previo fue positivo. | Con registro bancario pero sin cupo conocido. |
| `finalizados` | Cierre con estado exacto CREDITO FINALIZADO CON EXITO y fecha real. | Actualmente finalizado con éxito. |
| `solicitudes_retomadas` | Unión oferta retomada, contacto retomado y documentos retomados. | Tuvo una retoma. |
| `oferta_retomada` | Retoma tras rechazo del cliente. | Tuvo retoma de oferta. |
| `contacto_retomado` | Contacto retomado; incluye retoma de oferta según motor legado. | Tuvo contacto retomado. |
| `documentos_retomados` | Retoma de documentos. | Tuvo retoma de documentos. |
| `cliente_no_responde` | Registro de falta de respuesta. | Tuvo seguimiento por falta de respuesta. |
| `cliente_no_envia_datos` | Registro de falta de documentos. | Tuvo seguimiento por falta de documentos. |

`banco_aprobado` no equivale a desembolso. Cupo cero explícito cuenta como registro bancario, no como aprobación positiva. Si falta el cupo o no se puede vincular a ese registro histórico, la aprobación positiva no está comprobada; `banco_aprobado_indeterminado` registra esos casos (puede coexistir con una aprobación posterior en el mismo rango). Para cupo ausente en el expediente, `monto_autorizado.unknown_count` y `quality.bank_registration_without_known_amount` indican esta limitación. `rates.bank_approval_pct` es null si faltan cupos en el universo de la cohorte. No se presume desembolso ni se publica un indicador de dinero desembolsado.

`cohorts.historically_rejected` en el bloque de totales o fila indica expedientes de la cohorte con evidencia de rechazo alguna vez, aunque hoy se hayan recuperado. El porcentaje de rechazo utiliza **rechazo vigente** / ingresos de la misma cohorte. Los porcentajes `rates.prequalification_approval_pct`, `rates.rejection_current_pct`, `rates.bank_approval_pct`, `rates.finalized_pct` usan `rates.denominator` = `counts.ingresadas` de la misma agrupación. Son porcentajes 0–100, no fracciones. Sin denominador o escaneo completo: null. La aprobación de P1 histórica y el rechazo vigente pueden coexistir, por lo que no se espera que sumen 100%. No se publican porcentajes de aprobación/rechazo de actividad dividiendo eventos por nuevas solicitudes.

**No sumar filas diarias para obtener únicos del rango.** El mismo caso puede sufrir un rechazo el lunes y el jueves. `daily-results.totals` lo deduplica; `range_rows` también. Sumar `range_rows` por departamento o asesor es válido (cada caso se atribuye a una dimensión única en la captura). Las filas de cohorte sí se pueden sumar entre fechas dentro de la captura para conteos (recalcular porcentajes desde numeradores y denominador, no promediarlos). No sumar subtotales con totales generales. Si se requiere un rango mayor a 366 días, no sumar únicos de actividad de fragmentos sin deduplicación adicional.

## 4. Montos y calidad de datos

`amounts` contiene `monto_solicitado`, `monto_rechazado`, `monto_autorizado`, `monto_autorizado_finalizado`. Cada objeto: `{value,known_sum,known_count,unknown_count}`. Moneda GTQ, suma interna en centavos.

- `monto_solicitado`: monto solicitado al banco de las ingresadas.
- `monto_rechazado`: monto solicitado de la unión de rechazadas (no monto autorizado ni doble suma P1/P2/cliente).
- `monto_autorizado`: cupo registrado de los expedientes con respuesta bancaria. Puede incluir cupo explícito cero.
- `monto_autorizado_finalizado`: cupo autorizado de finalizados, no dinero efectivamente desembolsado.

`value=null` si falta algún monto de ese indicador o el escaneo es parcial. `known_sum` es la suma de importes conocidos; null si hay casos pero ninguno tiene monto conocido; 0 si no se observó ningún caso del indicador o los valores conocidos son cero. `unknown_count` muestra cuantos importes no están disponibles; no usar `value || 0`. `known_count + unknown_count` coincide con el contador asociado (para los montos autorizados, el contador es `banco_registrado`). Los montos históricos se calculan con el importe persistido **actual al snapshot**, no un importe histórico inmutable al día del evento. El historial anterior no registra todos los montos en cada evento. Se identifica en `quality.amount_basis`. Correcciones de monto pueden modificar reportes históricos; ZASCONTROL debe guardar capturas con su fecha si necesita congelar resultados.

`quality.scan_complete` indica cobertura del escaneo; `quality.partial=true` si faltan expedientes, se alcanza el límite o falla una lectura durante el escaneo. `counts_are_observed=true`: los conteos de una captura parcial son solo los observados; nunca tratarlos como total definitivo ni sustituir un snapshot anterior completo. `scan_reason`, `keys_listed`, `records_read`, `missing_records`, `scan_limit`, `catalog_complete` explican cobertura. `missing_records` solo cubre claves vistas no leídas, no claves aún no enumeradas. `matched_records` cuenta los expedientes consultados tras filtros (no es el número de ingresos). `catalog_complete=false` indica directorio incompleto, incluso si el escaneo de expedientes fue completo.

`undated_counts` son expedientes con evidencia de un indicador pero sin fecha válida conservada; no se asignan a una fecha ficticia. `unknown_submission_dates` identifica casos sin fecha de primer ingreso; `unknown_seller`, `unknown_department`, `unknown_municipality` identifican dimensiones incompletas. Son diagnósticos de los expedientes leídos que coinciden con filtros, no necesariamente eventos del período. `history_at_limit` indica que la bitácora alcanzó su límite de 80 entradas y puede haber perdido eventos anteriores. `has_undated_events`, `has_estimated_activity`, `has_estimated_cohort_ingress` alertan sobre calidad. `estimated_counts` indica registros asignados a fecha aproximada (legacy: creación para ingreso, última actualización para rechazo sin mejor fecha); no equivale a fecha confirmada. Si hay eventos verificables y estimados del mismo indicador en un rango se cuenta una sola vez y se privilegia el evento verificable. Los registros históricos ausentes no se pueden reconstruir con certeza. El reporte gerencial no modifica esos registros.

## 5. Conciliación de rechazos

El código anterior de `buildCreditDashboardComparison` usa dos universos diferentes:

- Embudo general `metrics.rechazadas_total`: expedientes con un evento de rechazo **en el rango**, aunque hubieran ingresado antes y luego se retomen.
- `department_rejections`: expedientes **ingresados en el rango** cuyo rechazo sigue vigente a la fecha de consulta.

Por eso los números proporcionados (7–11 diciembre 2026: 16 actividad vs 7 cohorte; 2–6 diciembre: 7 actividad vs 13 cohorte) no son por sí solos evidencia de error de suma. La prueba nueva reproduce ambos pares con datos sintéticos y verifica el motor anterior. Solo una lectura de producción puede confirmar la distribución real de causas.

`reconciliation` devuelve `activity_rejected`, `cohort_current_rejected`, `both`, `activity_only`, `cohort_only`, `difference`, y las causas excluyentes `activity_only_other_ingress`, `activity_only_unknown_ingress`, `activity_only_not_currently_rejected`, `cohort_only_no_rejection_in_range`. `rows` desglosa lo mismo por asesor y territorio. Identidades de conciliación: actividad = both + activity_only; cohorte = both + cohort_only; diferencia = activity_only − cohort_only. `cohort_only_no_rejection_in_range` incluye rechazos fuera del rango o sin fecha de evento recuperable; no afirmar que todos son posteriores. `activity_only_not_currently_rejected` no afirma que todo caso sea retoma: puede ser otra reapertura o corrección.

Para visualizar ZASCONTROL, usar actividad para productividad diaria y cohorte para conversión/rechazo de solicitudes ingresadas. Conservar ambos indicadores, no sustituir uno por otro. Retomar una solicitud conserva ID y primer ingreso, y no genera un nuevo ingreso único.

## 6. Snapshot y rendimiento

En cada captura fría se enumera `case:` y se leen los expedientes por lotes de 25. Cada caso se transforma inmediatamente en una proyección gerencial sin campos de cliente. Se calcula actividad y cohorte en un único recorrido sobre las proyecciones; no se repite escaneo por asesor, departamento, municipio o indicador. Se lee el directorio `seller:` una vez para complementar nombres y asesores sin casos, cuando el escaneo de expedientes permite hacerlo. Límite inicial conservador de 1,000 expedientes y 42 llamadas de lectura/listado de casos para no depender de una migración. El directorio se limita a 100 asesores, y su cobertura se identifica. Si se supera el límite o una lectura falla, la respuesta marca parcial (si no se puede leer ningún caso de un escaneo fallido, HTTP 503); no usar parciales como definitivos.

La captura se reutiliza **120 segundos en memoria de la instancia Worker**, 15 segundos si es parcial; no se añaden escrituras KV ni R2, ni tareas programadas. Escrituras/borrados de casos o cambios de asesor invalidan la captura de la misma instancia. Una consulta concurrente en frío de la misma instancia devuelve 503 `SNAPSHOT_LOADING` para evitar escaneos paralelos. `snapshot:{id,as_of,started_at,expires_at,cached,storage,consistency}` identifica la lectura. KV tiene consistencia eventual y no garantiza una fotografía transaccional. No hay caché global entre instancias ni regiones; una llamada posterior puede generar otra captura. `snapshot_id` es opcional y exige la misma captura vigente: 409 si expiró, se invalidó o la instancia no la tiene. Nunca sustituirla silenciosamente por otra captura si se pidió ese ID.

Recomendación: una única llamada `daily-results` por rango y ciclo de actualización (por ejemplo manual o cada 5–15 minutos centralizado en backend ZASCONTROL, ajustando a las cuotas medidas); guardar esa respuesta agregada como snapshot en el backend consumidor y resolver los filtros localmente. No llamar desde cada estación ni desde cada selector. No se ha implementado almacenamiento persistente en CrediZas para evitar nuevas escrituras KV/R2, costos y bindings. Si el volumen crece, evaluar D1 o almacenamiento gerencial persistente con autorización previa. Las lecturas por lotes disminuyen subsolicitudes, no la facturación por clave leída. Medir CPU, LIST y lecturas reales en Cloudflare antes de aumentar frecuencia/volumen.

## 7. Errores y verificación

400 parámetros inválidos; 401 token ausente/inválido/vencido; 403 rol/scope insuficiente; 404 método/ruta no autorizados por contrato; 409 captura no disponible; 503 KV no disponible o lectura en curso. Respetar `Retry-After` (5 o 60 segundos según error) y no repetir automáticamente sin límite. No retornar ni registrar el token. Verificador `VERIFICAR-API-CREDIZAS-ZASCONTROL-V2320.ps1`: se ejecuta en PowerShell 5.1+ y solicita el token de forma oculta (o usa variable de entorno `CREDIZAS_API_TOKEN`). Comprueba ambas ventanas, sumas y conciliación; permite probar catálogos y cohorts, guarda JSON agregado localmente. No envía ni modifica expedientes. No es una prueba de desembolso.

Ejemplo:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\integration\VERIFICAR-API-CREDIZAS-ZASCONTROL-V2320.ps1
```

Prueba automatizada Node: `node tests/regression-v23.20-zascontrol.mjs`. Pruebas locales con expedientes simulados; no se han consultado expedientes reales ni desplegado el Worker.
