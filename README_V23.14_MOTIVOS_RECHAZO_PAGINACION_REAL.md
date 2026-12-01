# CrediZas V23.14 · Motivos de rechazo y paginación bajo demanda del vendedor

Continuidad completa de V23.13. Esta versión prioriza el nuevo requerimiento del listado de vendedores; el panel administrativo de consumo y la migración D1 siguen pendientes.

## 1. Experiencia del vendedor

- En **Mis solicitudes** aparece el motivo de rechazo en rojo dentro de la tarjeta del cliente, sin abrir el expediente. Se identifica la etapa: Precalificación, Formalización o Cliente.
- Se usa el detalle vigente de la etapa o, para registros históricos rechazados sin detalle, el último evento de rechazo de esa etapa. Para el cliente se usa la nota registrada. Si no hay motivo guardado, se muestra una indicación explícita, sin inventarlo.
- Un expediente reabierto deja de mostrar el motivo como rechazo vigente. Los estados de espera de respuesta o documentos no se confunden con rechazadas.
- Se escapa todo texto mostrado (incluidos caracteres HTML). El backend mantiene las restricciones de propiedad del expediente.
- Al abrir Mis solicitudes se carga la primera página (20 por defecto, opciones 10/20/50). Los botones Anterior/Siguiente solicitan solo la página elegida. Actualizar vuelve a consultar la página actual. Buscar o Enter aplica una búsqueda explícita por nombre, DPI, NIT o teléfono y vuelve a página 1. Escribir sin pulsar Buscar no hace consultas; cambiar de página no aplica texto aún no buscado.
- Se elimina el sondeo opcional del listado de vendedor de V23.13 para que la consulta sea bajo demanda. Se conserva el control de pausa por fallos del servicio. El listado se limpia al cerrar la sesión y se descarta una respuesta pendiente de una sesión anterior.

## 2. Optimización de KV y alcance

KV ordena las claves por nombre, no por fecha de modificación. Para conservar la fecha descendente, el total y las páginas exactas, se construye un directorio compacto a partir de `KV.list()` con metadata y se ordena por fecha e ID, filtrando por vendedor antes de abrir expedientes indexados. `KV.list()` admite metadata y hasta 1000 claves por llamada. El directorio se reutiliza durante 60 segundos por instancia del Worker. No se envían las claves ni los datos de otros vendedores al navegador.

La metadata (`v`, `sid`, `seller` solo para casos antiguos sin ID de vendedor, `updated`) va en la MISMA escritura `put()` que ya guarda el expediente. No contiene nombre del cliente, DPI, teléfono, documentos ni motivos de rechazo. El listado no escribe nada. Se verifica la propiedad del expediente leído antes de devolverlo.

- **Expedientes indexados:** se leen solo los valores de la página solicitada, más la autenticación. Ejemplo: página de 20 = hasta 20 lecturas de expediente.
- **Históricos sin metadata:** al construir el directorio en frío se leen sus valores para conocer propietario y fecha. Se reutilizan durante la vigencia de la caché. No hay reescritura masiva ni migración automática; se indexan al guardarse normalmente en V23.14. Si los registros antiguos son mayoría, el primer listado aún puede requerir muchas lecturas. Una indexación histórica supervisada o D1 podrá eliminar ese coste, previa autorización.
- **Búsqueda:** se leen los expedientes propios que correspondan al vendedor, no los expedientes indexados de otros vendedores; la caché de resultados dura 60 segundos. Se consulta el directorio (incluidos los históricos sin índice en frío). Los cambios de expediente invalidan la caché del directorio y las búsquedas en la instancia actual.
- **Análisis, Excel, listado administrativo y API externa v1:** conservan el comportamiento anterior y siguen pudiendo necesitar el conjunto completo de datos para filtros, reportes y compatibilidad de cursores. La mejora de lectura por página aplica al listado web de vendedor `/api/seller/cases`. Comparten el directorio cuando está caliente. La API v1 conserva sus 55 operaciones y añade `summary.rechazos` a sus resúmenes.
- KV es eventualmente consistente: una escritura en otra instancia y su metadata pueden tardar en verse. No hay garantía de cuota cero ni de instantaneidad. No se consulta OpenAI para listar ni buscar solicitudes; el ahorro es de operaciones KV y tráfico, no de tokens de IA.

Referencias oficiales: https://developers.cloudflare.com/kv/api/list-keys/ y https://developers.cloudflare.com/kv/api/write-key-value-pairs/.

## 3. Pruebas

Ejecutar `npm run check` y todos los `tests/regression*.mjs` (Node.js 22.16.0 en las pruebas). Las 16 suites pasan. La nueva prueba usa 237 expedientes, 75 de un vendedor, 162 de otro, y dos históricos sin metadata:

- Primera página: 20 lecturas de casos de la página más 2 lecturas históricas de compatibilidad, 1 operación LIST, 0 PUT de consulta.
- Página siguiente con directorio caliente: 20 lecturas de expediente, 0 LIST adicional.
- Base completamente indexada de 237: primera página 20 lecturas de expedientes, 0 PUT; las lecturas de sesión son adicionales.
- Búsqueda de un expediente fuera de página: únicamente expedientes propios en la búsqueda con directorio caliente. Paginación repetida de esa búsqueda usa caché.
- Motivos vigentes de las tres etapas, fallback histórico, ausencia de motivo, reapertura, autorización, escape HTML y metadata en una sola escritura de expediente.
- Se actualizaron las pruebas antiguas para reflejar la eliminación del sondeo vendedor y el LIST de hasta 1000 claves; se conserva la prueba de cursor de KV con páginas limitadas por el simulador.

No se validó visualmente en Chromium esta entrega ni se consultó producción. Los contadores anteriores son pruebas simuladas, no una medición de Cloudflare real.

## 4. Instalación

Reemplazar el código del repositorio con el ZIP completo, ejecutar `npm run check` y `npm run deploy` como de costumbre. Recargar el navegador con Ctrl+F5. No se requieren nuevos secretos, bindings, bases de datos ni migraciones. `wrangler.jsonc` y `package.json` permanecen intactos. No se modificaron datos reales ni se hizo despliegue desde esta entrega.

Después de instalar: abrir Mis solicitudes, verificar el motivo de una solicitud rechazada, pasar a página 2 y buscar un cliente de otra página. Revisar Cloudflare KV durante la jornada para medir el ahorro real y comprobar el porcentaje de históricos todavía sin indexar antes de plantear una indexación supervisada.
