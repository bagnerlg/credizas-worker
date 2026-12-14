# CrediZas V23.20 · Contrato de integración API v1

**Extensión gerencial V23.20:** se añaden tres operaciones GET administrativas de solo lectura (58 operaciones en total). Ver `CONTRATO_ZASCONTROL_V1.md` para el esquema, conciliación, calidad y verificación. No cambian los endpoints de ZASIA.

## Arquitectura y alcance

El consumidor (Node.js / Next.js con Turbopack) opera contra el mismo Worker `datosform` y el mismo expediente KV/R2 de CrediZas. No debe crear una segunda base de expedientes ni copiar los estados como fuente de verdad. La API de integración es `/api/v1`; las rutas originales `/api/...` y sesiones por cookies siguen existiendo para la interfaz actual. El acceso externo no requiere PIN ni contraseña de administrador en cada solicitud. Los tokens son distintos de los de ZasHome y FCB.

Base de producción: `https://datosform.bagnerlg.workers.dev/api/v1`.

La API conserva el motor de estados, cálculos, catálogo, coberturas, permisos de bodegas, cuotas R2 y registros existentes. Las aprobaciones y los rechazos son acciones humanas. La IA solo lee documentos y devuelve advertencias. No se expone un PUT genérico de la estructura KV ni un endpoint de simulación de decisión; la escritura usa comandos específicos.

### Configuración (Cloudflare)

**V23.19:** `CREDIZAS_API_KEYS_JSON` acepta un objeto de credencial o un arreglo, como binding JSON nativo de `vars` o como cadena JSON de un secreto. El archivo `wrangler.jsonc` incluye la entrada de solo lectura de ZASCONTROL suministrada por el propietario (hash, no token). El archivo declara un arreglo JSON nativo. Para incorporar otras credenciales, añadir entradas al arreglo y conservar todas las entradas vigentes. El archivo es la fuente de verdad de esta variable: `keep_vars: true` preserva variables adicionales del panel, pero no impide que los valores explícitos del archivo sustituyan los del panel. Si se revoca, rota o desactiva una credencial, actualizar también el archivo antes del próximo despliegue; nunca desplegar una copia anterior que la reactive. Los secretos reales permanecen cifrados en Cloudflare. Si se opta por gestionar esta variable como secreto, retirarla de `vars` antes de configurar el secreto y evitar colisiones de nombre.

1. Desplegar V23.20 en el Worker existente. No cambiar bindings ni namespace.
2. Crear claves localmente, con Node.js 20+:

```bash
node integration/generate-key.mjs zasia-seller seller read,write UUID_ASESOR
node integration/generate-key.mjs zasia-admin-read admin read
node integration/generate-key.mjs zasia-admin-write admin read,write
```

El generador muestra el token de 64 caracteres hexadecimales (se guarda solo en el backend consumidor) y una entrada JSON con su SHA-256 (se guarda en Cloudflare). Añadir las entradas generadas al **arreglo** `vars.CREDIZAS_API_KEYS_JSON` de `wrangler.jsonc` y desplegar. Si se prefiere un secreto cifrado en Settings → Variables and Secrets, retirar primero esa variable de `vars` y configurar allí el arreglo serializado; no usar ambos mecanismos a la vez. No pegar tokens reales en el código, repositorio, navegador, logs o chats. No borrar las entradas de otras aplicaciones al rotar una clave.

Ejemplo estructural sin credenciales reales:

```json
[
  {"id":"zasia-seller","role":"seller","scopes":["read","write"],"seller_ids":["UUID_ASESOR"],"enabled":true,"sha256":"SHA256_GENERADO"},
  {"id":"zasia-admin-read","role":"admin","scopes":["read"],"seller_ids":[],"enabled":true,"sha256":"SHA256_GENERADO"}
]
```

`expires_at` opcional acepta una fecha ISO; si vencida o inválida se deniega. `enabled` debe ser `true`. Para desactivar una clave: `enabled:false` o quitar la entrada y actualizar el archivo Wrangler (o el secreto si se eligió ese mecanismo). La rotación se hace generando un nuevo token y cambiando la configuración de ambas aplicaciones. Las claves no se gestionan desde el panel CrediZas en esta versión. Si el secreto falta, la API v1 responde 503, sin afectar las sesiones existentes.

### Seguridad y roles

- `seller`: solo asesores explícitos en `seller_ids`, y expedientes propios. Si tiene un ID, se infiere. Si tiene varios, `X-CrediZas-Seller-Id` es obligatorio; el servidor consumidor debe elegirlo de su sesión autenticada (no aceptar ciegamente un ID del navegador). El token multi-asesor debe mantenerse en backend y protegerse especialmente.
- `admin`: lectura o escritura administrativas según los scopes configurados. No puede usar comandos exclusivos de vendedor (para ello utilizar una credencial de vendedor autorizado). Para crear/editar P1 como admin se incluye `expediente.vendedor_id`.
- `read`: consultas. `write`: acciones funcionales y documentos. `delete`: borrado irreversible de expedientes y archivos administrativos, requiere además `X-CrediZas-Confirm-Delete: CONFIRMAR`. `manage_sellers`: registro de asesor. No activar estos dos últimos en el sistema vendedor. Algunas ediciones administrativas autorizadas, como reemplazar cuotas o aprobación bancaria, pueden invalidar archivos posteriores según las reglas actuales; no equivalen a un permiso de solo lectura.
- La API ignora cookies y cabeceras de rol externas. Se comprueba token, alcance, identidad y propiedad del expediente. El sistema consumidor debe autenticar a sus propios usuarios y autorizar cada acción antes de llamar a CrediZas. No exponer un proxy genérico de rutas con la clave administrativa.
- No hay CORS abierto. Llamadas servidor a servidor por HTTPS. El acceso a documentos devuelve bytes protegidos, no URLs públicas de R2. No almacenar DPI, selfie ni datos bancarios en logs, cachés compartidas o variables NEXT_PUBLIC_.
- No se cambió la seguridad de las rutas antiguas. Mantener controles de acceso y límites de tráfico del despliegue. Esta versión no añade limitación distribuida de tráfico ni transacciones KV; usar límites de peticiones en el consumidor/Cloudflare.

### Verificación de conexión

```bash
curl -H "Authorization: Bearer $CREDIZAS_API_TOKEN" https://datosform.bagnerlg.workers.dev/api/v1/me
```

`GET /me` devuelve `{ok,role,scopes,key_id,seller?}`. `GET /operations` devuelve las operaciones permitidas a esa credencial. `GET /health` consulta el estado de integraciones configuradas; no es una prueba de sus credenciales. `GET /rules` devuelve listas de valores, reglas de ingresos, plazos, límite de líneas y referencias. `GET /estimate?total=2566` devuelve una estimación comercial calculada por el mismo backend (Q2,850 solicitado, Q142.50 estimado de enganche); no valida inventario ni aprueba crédito. Al enviar P1 se recalcula el importe real de catálogo y se valida FCB.

## Lectura de expedientes y sincronización

Todas las rutas de las tablas son relativas a `/api/v1`.

| Método y ruta | Función / parámetros |
|---|---|
| GET `/cases` | Listado paginado. `limit` 1–100 (50 por defecto), `cursor`, `q` (nombre/DPI/NIT/celular), `status`, `process`, `seller_id` (solo admin), `updated_since` (fecha ISO inclusiva; filtra cambios conocidos). |
| GET `/cases/{case_id}` | Expediente completo con `case`, `summary` y `permissions` del vendedor. Admin obtiene la misma ficha completa. |
| GET `/cases/{case_id}/documents/{doc_id}` | Bytes del documento identificado por su `id` en los grupos de documentos de la ficha. |
| GET `/seller/pdf/{case_id}/stage1` o `/final` | Descargar PDF P1/P2 propio. |
| GET `/admin/pdf/{case_id}/stage1` o `/final` | Descargar PDF administrativo. |
| GET `/admin/sellers` | Asesores activos y sus IDs (admin). |
| GET `/admin/analytics` | Mismo cálculo del panel: `type=day|month|year`, `start_a`, `end_a`, `start_b`, `end_b`, `seller_id`. |
| GET `/admin/export.xls` | Exportación Excel existente; `q`, `status`, `process`, `seller_id`, `sort`, `fields`. Exporta todos los expedientes del filtro, no solo la página visible; si el escaneo no puede completarse, responde error. |
| GET `/admin/r2-quota` | Control de cuota de almacenamiento. |

En V23.13, el listado nuevo filtra por permisos y consulta antes de paginar, ordena por ID, y devuelve un `next_cursor` opaco. Los cursores legados aún se admiten. Seguir `next_cursor` hasta null. La caché de expedientes dura 60 s por instancia caliente; el primer acceso, otro isolate o una escritura de expediente pueden exigir un nuevo escaneo. No es un snapshot atómico ni un registro de eliminaciones. `updated_since` es un filtro del estado actual, no un feed transaccional: usar una ventana solapada (p. ej. 2 minutos), deduplicar por ID y fecha, y reconciliar periódicamente. No mezclar cursores entre filtros o asesores.

Para ZAS IA: consultar detalle `/cases/{case_id}` al abrir y tras acciones de escritura; en vista de detalle visible, evitar sondeos más frecuentes que 60–120 s. Para listas generales, consultar manualmente o cada 5 minutos únicamente si están visibles, centralizando consultas del backend (no una por estación, pestaña y chat). No consultar analytics automáticamente. Ante 429/503 o `TEMPORARY_SERVICE_FAILURE`, respetar `Retry-After` o aplicar backoff exponencial, conservar los datos anteriores como desactualizados y mostrar reintento manual. No reenviar escrituras automáticamente. No se implementó webhook push, cola ni SSE; KV sigue siendo eventualmente consistente.

Campos para la interfaz de seguimiento:
- `case.stage1.data`, `case.stage1.control`, `case.stage1.submitted_at`: Paso 1 y resolución.
- `case.stage2.data`, `case.stage2.control`, `case.stage2_draft`, `case.formalizacion_control`: Paso 2, extracción guardada y control.
- `case.stage3.quotes`: opciones reales, `down_payment` y fecha de envío.
- `case.stage3.seller_ratification`, `client_followup`, `documents_followup`, `client_rejection`: acciones y fechas del cliente.
- `case.stage3.bank_approval`, `bank_request`, `documents_ready_at`, `delivery`, `finalized_at`: banco, firma, evidencia y cierre.
- `case.stage1_documents`, `stage2_documents`, `stage3_documents`, `pdfs`: metadatos (no URL pública).
- `case.history`, `summary.history_tail`, `summary.pending_for`, `summary.pending_detail`, `summary.updated_at`, `summary.estado_precalificacion`, `summary.estado_formalizacion`, `summary.estado_paso3`.
- `permissions.edit_stage1`, `start_stage2`, `edit_stage2`, `view_stage1`, `view_stage2`, `view_stage3`, `start_stage3`, `terms_ratified`, `stage3_status`, `closed`, `requirement`. Son permisos del flujo vendedor; para admin usar rol y reglas de revisión. El backend es la autoridad, no estos indicadores de UI. Los campos ausentes de expedientes antiguos deben mostrarse como vacíos.

## Catálogo, coberturas y FCB

| Método y ruta | Parámetros / resultado |
|---|---|
| GET `/catalog` | `mode=combo|individual`, `q`, `category`, `type`; lista `data`, hasta 50 coincidencias. |
| GET `/fcb/access` | Permiso del vendedor; admin necesita `seller_id`. |
| GET `/fcb/products` | `q`, `warehouse`; admin necesita `seller_id`; solo stock autorizado. Sin costo de inventario. |
| GET `/admin/fcb/warehouses?fresh=1` | Prueba conexión y obtiene bodegas. |
| GET `/admin/fcb/access?seller_id=...` | Permiso del asesor. |
| POST `/admin/fcb/access` | `{seller_id,enabled,warehouses:["B033"]}`. |
| GET `/coverage/departments` | ZasHome, con respaldo BDA identificado. |
| GET `/coverage/municipalities?department=...` | Municipios por departamento. |
| GET `/coverage/towns?department=...&municipality=...` | Poblados BDA. |
| GET `/coverage/zones?department=...&municipality=...&town=...` | Zonas y comentarios BDA. |
| GET `/coverage/check?department=...&municipality=...&town=...&zone=...` | Advertencia BDA, no rechazo automático. |
| GET `/admin/coverage/test` | Prueba de conexión real al directorio. |

## Paso 1 · Precalificación

1. `POST /stage1/extract` multipart `dpi_front`, `dpi_back`: devuelve `extraction`, `meta`. No guarda el expediente. Campo multipart opcional `extraction_mode=manual` omite OpenAI. En caso de error de OpenAI, devuelve HTTP 200 con `meta.extraction_mode=local_ocr`, campos vacíos y calidad no determinada; el consumidor debe ejecutar OCR local (Tesseract) o permitir captura manual. `meta.human_review_required=true`. Revisión humana obligatoria antes de enviar.
2. `POST /stage1/submit` multipart `payload_json` (JSON serializado), `dpi_front`, `dpi_back`. Para nueva solicitud se requieren ambas imágenes. Para corrección de expediente existente puede enviarse JSON si no cambia DPI; si reemplaza, enviar ambos lados. Usar UUID estable del sistema consumidor y conservar `result.case_id` para todas las etapas. El vendedor no puede modificar expediente de otro aun si cambia `vendedor_id` en JSON.
3. `PUT /cases/{id}/pdf/stage1` bytes PDF (`application/pdf`, hasta 15 MB) después de guardar P1. El PDF se genera del lado de la interfaz consumidora, igual que el navegador actual; no se genera automáticamente en el Worker. Guardarlo antes de iniciar revisión administrativa.

Ejemplo `payload_json` (datos ficticios, producto ilustrativo; usar SKU real del catálogo):

```json
{
  "expediente":{"id":"123e4567-e89b-12d3-a456-426614174000","vendedor_id":"UUID_ASESOR"},
  "datos_basicos":{"nombre_completo":"Cliente de prueba","numero_dpi":"1234567890123","fecha_nacimiento":"1990-01-01","nit":"CF","numero_celular":"12345678","estado_civil":"SOLTERO","nombre_conyuge":"","genero":"FEMENINO"},
  "informacion_complementaria":{"ingreso_promedio_mensual":5000,"fuente_ingresos":"SALARIO","origen_ingresos":"SALARIO INFORMAL","subtipo_ingreso":"SIN DESCUENTO IGSS","tipo_vivienda":"PROPIA","departamento":"GUATEMALA","municipio":"GUATEMALA","poblado":"","zona":"","nivel_educacion":"DIVERSIFICADO"},
  "solicitud":{"productos":[{"fuente":"ZASHOME","tipo":"COMBO","producto_id":"ID_CATALOGO","sku":"SKU_COMBO","cantidad":1},{"fuente":"FCB","tipo":"FCB","sku":"SKU_FCB","whs_code":"B033","cantidad":1,"precio_unitario_venta":450}]},
  "control":{"revision_humana":true,"respuesta_vendedor":"","advertencias_ia":[],"dpi_calidad":null}
}
```

`nombre_conyuge` obligatorio si CASADO. Celular 8 dígitos. DPI/NIT/celular son texto; conservar ceros. Producto interés `CCO ELECTRO`, nacionalidad `GUATEMALA` son asignados por servidor. `tipo` permite COMBO e INDIVIDUAL (ZASHOME) y FCB. El precio ZasHome se lee del catálogo, el precio FCB lo escribe el vendedor con permiso. El total, margen, enganche y cuotas se calculan en backend. La respuesta `result.stage1_data` contiene los valores normalizados/guardados. Cobertura y reglas de sustento se derivan en servidor. No enviar como autoridad un monto ni estado inventado por el consumidor. Si requiere corrección, consultar permisos, corregir y enviar el mismo ID con `control.respuesta_vendedor`.

### Revisión y cuotas reales (admin)

`PATCH /admin/cases/{id}/control`

```json
{"etapa":"PRECALIFICACION","estado":"REQUIERE DATOS","detalle":"Corregir NIT"}
```

Estados válidos: SUBIDA, EN REVISION, REQUIERE DATOS, REINGRESADO, APROBADA, RECHAZADA. `detalle` obligatorio para requerir datos o rechazar. `etapa` puede ser `FORMALIZACION DE CREDITO`. `procede` opcional. No realizar aprobaciones automáticas; debe corresponder a decisión humana registrada. Al aprobar P1 el siguiente paso es cargar cuotas reales:

`POST /admin/stage3/{id}/quotes` JSON:

```json
{"options":[{"term_months":6,"monthly_payment":240},{"term_months":12,"monthly_payment":145}],"down_payment":0}
```

1–10 opciones, cuotas positivas, enganche no negativo. El OCR de fotos de cuotas continúa en la interfaz (Tesseract); estas fotos son temporales, no subirlas a R2. La antigua ruta de evidencia de cuotas está retirada y no se expone en v1. Al enviar nuevas cuotas se pueden invalidar ratificación y documentos posteriores; no ejecutar automáticamente sobre un expediente avanzado.

### Acciones del vendedor

Todas POST JSON, `case_id` obligatorio y `note` opcional:

| Ruta | Campos adicionales / acción |
|---|---|
| `/stage3/ratify` | `selected_index` índice de cuota real desde 0; confirma el cliente y habilita Formalización. |
| `/stage3/reject` | Cliente rechaza las condiciones. Cierre por rechazo. |
| `/stage3/no-answer` | Cliente no contesta; pausa recuperable antes de ratificar. |
| `/stage3/no-documents` | No envía datos; pausa recuperable antes de formalizar (con cuotas). |
| `/stage3/resume` | Retoma contacto, documentos u oferta rechazada por cliente, según estado existente. |

Consultar nuevamente la ficha tras cada acción; se actualiza la bitácora y los indicadores. Si se ratificó y faltan documentos, usar `no-documents`, no `no-answer`.

## Paso 2 · Formalización

1. `POST /stage2/extract` multipart: `case_id`, `selfie` (imagen), `utility_files` (repetido, máximo 3), `income_files` (repetido, máximo 4, obligatorio según `GET /rules` y clasificación de P1). Guarda los documentos en R2 y extracción en KV. Devuelve `extraction`, `documents`, `meta`. Campo multipart opcional `extraction_mode=manual`. Si OpenAI falla, devuelve HTTP 200 con `meta.extraction_mode=local_ocr` y calidad no determinada; conserva los documentos en R2 y el borrador en KV. Se requiere revisión humana y completar datos. El cliente externo ejecuta Tesseract local si está disponible; la captura manual sigue permitida. Un error de autenticación, expediente, archivos obligatorios o persistencia no se convierte en éxito. Los límites vigentes son 8 MB selfie, 12 MB por documento, 24 MB domicilio total y 30 MB ingresos total.
2. Completar los datos y confirmar revisión humana; `POST /final/submit` JSON:

```json
{
  "workflow":{"reviewed_by_user":true},
  "stage1":{"expediente":{"id":"ID_EXPEDIENTE"}},
  "stage2":{
    "expediente":{"id":"ID_EXPEDIENTE"},
    "domicilio":{"direccion_completa":"Dirección de prueba"},
    "digitacion":{"giro_oficio":"Actividad de prueba","direccion_empresa":"Dirección de prueba","telefono_empresa":"12345678","antiguedad":"2 años"},
    "referencias":[
      {"nombre_completo":"Referencia A","parentesco":"Amigo","celular":"12345678","mayor_edad_confirmado":"SI","mismo_domicilio":"NO","certifica_datos":"SI","localizable":"SI"},
      {"nombre_completo":"Referencia B","parentesco":"Amigo","celular":"12345678","mayor_edad_confirmado":"SI","mismo_domicilio":"NO","certifica_datos":"SI","localizable":"SI"},
      {"nombre_completo":"Referencia C","parentesco":"Amigo","celular":"12345678","mayor_edad_confirmado":"SI","mismo_domicilio":"NO","certifica_datos":"SI","localizable":"SI"}
    ],
    "control":{"revision_humana":true,"respuesta_vendedor":"","advertencias_ia":[],"selfie_check":null,"domicile_consistency":null,"income_consistency":null}
  }
}
```

Para SALARIO FORMAL o JUBILADO usar `digitacion.nombre_empresa` en vez de `giro_oficio`; los otros tres datos laborales se mantienen. No repetir departamento/municipio; se conservan de P1. No usar cónyuge como referencia. El servidor toma P1 guardado en vez de confiar en los datos de P1 reenviados. No confundir el envío de Formalización con el cierre del crédito.
3. `PUT /cases/{id}/pdf/final` PDF completo P1/P2 generado en la interfaz consumidora, después de enviar y antes de revisión. Eliminar borrador de análisis si es necesario con `DELETE /cases/{id}/draft` (`write`); no elimina archivos. Para corrección, admin marca REQUIERE DATOS y el vendedor reenvía con su respuesta. Admin aprueba con el mismo PATCH de control, etapa FORMALIZACION DE CREDITO. 

## Paso 3 · Banco, firma, evidencia y cierre

| Método y ruta | Cuerpo / acción |
|---|---|
| POST `/admin/stage3/{id}/bank-request` | JSON `{email_to,sent_date}`. Registra solicitud bancaria; no envía correo automáticamente. |
| POST `/admin/stage3/{id}/bank-approval-ocr` | Multipart `data` (JSON abajo), `image` (imagen de aprobación, hasta 10 MB). El nombre histórico de la ruta no significa que ejecute OCR en servidor: recibe campos ya leídos y revisados. |
| POST `/admin/stage3/{id}/bank-approval` | JSON con los campos bancarios. Ruta manual existente, no adjunta imagen. Preferir multipart para conservar respaldo e invalidación de documentos. |
| POST `/admin/stage3/{id}/documents` | Multipart `file1`, `file2`, `file3` (tres PDF de hasta 15 MB cada uno). |
| GET `/cases/{id}/documents/{doc_id}` | El vendedor descarga los tres PDFs usando sus IDs en `case.stage3_documents.approval_pdfs`. |
| GET `/location/resolve?url=...` | Obtiene latitud/longitud de Google Maps; verificar resultado. |
| POST `/stage3/delivery` | Multipart `case_id`, `photo`, `signed_documents` (repetido, 1–8), `location_url`, `lat`, `lng`. |
| POST `/admin/stage3/{id}/finalize` | JSON `{}`; exige evidencia y estado pendiente de cierre. Solo acción administrativa. |

Campos de la aprobación bancaria (JSON ficticio):

```json
{"authorization_number":"1234567890","approved_amount":2850,"down_payment":0,"term_months":12,"monthly_payment":300,"response_date":"2026-11-28","raw_text":"Texto OCR opcional"}
```

La imagen final del banco sí se persiste en R2. Los campos se deben revisar y editar por administrador antes de guardar. No inferir el cupo aprobado a partir del monto solicitado. El estado terminal exacto es `CREDITO FINALIZADO CON EXITO`.

## Configuración administrativa adicional

| Método y ruta | Función |
|---|---|
| POST `/seller/register` | `manage_sellers` admin. JSON `{name,pin}`. Crea asesor con PIN de 4 dígitos; no devuelve cookie ni token API. Posteriormente autorizar su ID en la configuración de claves. |
| GET `/examples` | Ejemplos disponibles. |
| GET `/examples/{type}` | Descargar archivo de ejemplo. |
| POST `/admin/examples/{type}` | Multipart `file`; guardar o reemplazar ejemplo. Tipos permitidos por el Worker original. |
| DELETE `/admin/cases/{id}/documents/{doc_id}` | `delete` + confirmación; elimina objeto y metadatos, conserva expediente. |
| DELETE `/admin/cases/{id}` | `delete` + confirmación; eliminación irreversible del expediente y sus archivos. |

El reemplazo de archivos se realiza mediante los cargadores de cada etapa existentes, no con escritura arbitraria de un objeto R2. Para ediciones administrativas de P1/P2 se emplean las mismas rutas de envío con credencial admin, y se respetan las condiciones del flujo. No se introdujo un editor de configuración general de KV, ni manejo de PIN/login por API como mecanismo de integración.

## Consumo desde Node.js / Next.js

Copiar `credizas-client.mjs` al backend consumidor. Para Next.js crear un módulo exclusivamente de servidor; importar `server-only` en el wrapper. Ejemplo:

```js
import 'server-only';
import {createCrediZasClient} from './credizas-client.mjs';

// sellerId debe derivar del usuario autenticado y de un mapeo de IDs autorizado.
export function clienteCrediZas(sellerId) {
  return createCrediZasClient({
    baseUrl: process.env.CREDIZAS_BASE_URL,
    token: process.env.CREDIZAS_SELLER_API_TOKEN,
    sellerId
  });
}
```

Variables privadas del consumidor: `CREDIZAS_BASE_URL=https://datosform.bagnerlg.workers.dev`, `CREDIZAS_SELLER_API_TOKEN`, `CREDIZAS_ADMIN_READ_TOKEN` y opcional `CREDIZAS_ADMIN_WRITE_TOKEN`. No usar prefijo NEXT_PUBLIC_. El SDK no necesita dependencias, usa fetch y FormData nativos. Los Route Handlers del consumidor deben validar sesión, rol, asesor, tamaño de archivo y acción específica. No copiar una clave admin a todos los vendedores.

Ejemplo de consulta desde una función backend con asesor ya autenticado:

```js
const api = clienteCrediZas(sellerId);
const ficha = await api.case(caseId);
return {summary: ficha.summary, permissions: ficha.permissions};
```

Ejemplo de envío multipart:

```js
const fd = new FormData();
fd.set('payload_json', JSON.stringify(payloadRevisado));
fd.set('dpi_front', archivoFrente);
fd.set('dpi_back', archivoReverso);
const resultado = await api.submitStage1(fd);
const caseId = resultado.result.case_id;
```

El frontend de la otra aplicación llama solo a sus propias rutas backend; nunca recibe Bearer de CrediZas. Para descargar un documento, el backend reenvía su stream autorizado con `Cache-Control: private, no-store`; no renderizar HTML de origen desconocido. Para reproducir el formulario utilizar `GET /rules`, catálogos, estados y `permissions`. Los scripts originales contienen la generación de PDFs y OCR Tesseract en el navegador; su portabilidad a React deberá implementarse en el consumidor (no se modificó su repositorio). No persistir las fotos temporales de cuotas.

## Errores y consistencia

HTTP 400 validación, 401 token inválido, 403 permiso/propiedad, 404 ruta o registro, 409 transición incompatible, 429 límite si configurado, 502 integración externa, 503 servicio no configurado, 507 cuota de archivos. Generalmente respuesta JSON `{ok:false,error,code?}`. Algunos errores legados usan 500 para validaciones de procesamiento. Los endpoints binarios devuelven bytes con tipo MIME, no JSON. No usar `response.ok` como única señal; leer también `ok` en JSON. No reintentar escrituras automáticamente; si hay timeout, consultar el expediente por ID antes de repetir. KV tiene consistencia eventual; evitar edición simultánea de un mismo expediente desde dos pantallas. No hay garantía de idempotencia transaccional ni control optimista de concurrencia en esta versión.

Prueba local: `node tests/regression-v23.12-integration-api.mjs`. Usa datos ficticios, KV/R2 en memoria y respuestas simuladas de OpenAI/ZasHome. No realiza despliegues ni envía documentos reales.


### V23.13 · Respuesta bancaria manual
En `POST /admin/stage3/{id}/bank-approval-ocr`, el multipart `data` puede incluir `extraction_mode: "manual"` con los mismos seis campos obligatorios y la imagen bancaria. Se almacena `source: MANUAL_REVIEW`, sin simular una lectura exitosa.


### V23.14 · Motivos de rechazo

Los resúmenes de expedientes incluyen `rechazos`, un array de objetos `{ etapa, motivo }` para los rechazos vigentes. `etapa` puede ser `Precalificación`, `Formalización` o `Cliente`. Un motivo vacío indica que no hay comentario fiable registrado. No interpretar una espera de respuesta/documentos como rechazo. El listado web del vendedor carga las páginas bajo demanda usando metadata KV; la API v1 conserva su semántica de cursor y filtros de V23.13.


### V23.15 · Retomar oferta rechazada

`POST /api/v1/stage3/resume` con `{"case_id":"ID_EXISTENTE"}` (Bearer de vendedor con `write`, propietario del expediente). La operación existente admite también `CREDITO NO ACEPTADO POR CLIENTE` antes de Formalización, sin rechazo administrativo, ratificación ni cierre final.

- Listado/detalle: `summary.puede_retomar_oferta`, `summary.oferta_retomada_at`; detalle del vendedor: `permissions.resume_rejected_offer`.
- Respuesta: mismo `case.id`; `summary.estado_precalificacion=SUBIDA`, `summary.estado_paso3=SOLICITUD RETOMADA`, `summary.pending_for=ADMINISTRADOR`, `summary.cerrado=false`.
- El administrador revisa el Paso 1, aprueba y envía nuevas cuotas con las rutas existentes. Las cuotas antiguas se archivan en `case.stage3.offer_resumptions`; no están disponibles para ratificar.
- Los nuevos datos se consultan mediante las operaciones existentes. No se añade otra ruta, webhook o secreto. El cliente Node.js sigue siendo compatible.
- Un intento repetido después de retomar devuelve 400; otro asesor recibe 403. No se crean expedientes duplicados. Las limitaciones de consistencia eventual de KV permanecen.


## V23.16: devolución de Precalificación

`PATCH /admin/cases/:id/control` con `etapa: PRECALIFICACION`, `estado: REQUIERE DATOS` y `detalle` permite devolver P1 aun con P2 subida, antes de resolución bancaria/cierre. El vendedor recibe `permissions.edit_stage1`, `permissions.requirement` y reingresa mediante `POST /stage1/submit`. P2 se conserva en pausa; `estado_formalizacion_guardado` informa el estado almacenado. Si cambia el monto se archivan las condiciones previas y se exige nueva ratificación. No se crean expedientes duplicados.
