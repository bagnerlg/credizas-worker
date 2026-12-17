// credit-two-stage-worker.js
// Cloudflare Worker - Flujo de crédito en TRES ETAPAS
//
// PASO 1 - PRECALIFICACIÓN (pantalla independiente)
//   DPI + datos básicos + clasificación de ingresos + ingreso promedio mensual + producto/monto.
//
// PASO 2 - COMPLETAR EXPEDIENTE (pantalla independiente)
//   Solo después de respuesta positiva.
//   Selfie con DPI + documento de domicilio + sustento cuando corresponda + digitación + 3 referencias.
//   No repite campos ya capturados en Paso 1.
//
// PASO 3 - RATIFICACIÓN, FIRMA Y ENTREGA
//   Opciones de cuota -> ratificación con cliente -> respuesta final del banco -> PDFs para firma/huella -> entrega con foto y geolocalización.

const MODEL_DEFAULT = "gpt-5.4-mini";
const ZASHOME_CATALOG_URL = "https://api.zashome.com.gt/api/integrations/excel/catalog";
const CASE_PREFIX = "case:";
const VENDORS_KEY = "config:vendors"; // compatibilidad legado
import { BDA_ZONES_V233 } from "./bda-zones.js";
import { buildProcessTiming, timingRange } from "./process-timing.js";
import { buildCreditDashboardComparison } from "./credit-analytics.js";
import { handleIntegration, integrationIdentity } from "./integration-api.js";
import { handleZasControl, invalidateZasControlSnapshot } from "./zascontrol-analytics.js";
const SELLER_PREFIX = "seller:";
const SELLER_FAIL_PREFIX = "sellerfail:";
const SELLER_COOKIE = "credizas_seller";
const CASE_STATUSES = ["SUBIDA","EN REVISION","REQUIERE DATOS","REINGRESADO","APROBADA","RECHAZADA"];
const CASE_PROCESSES = ["PRECALIFICACION","FORMALIZACION DE CREDITO"];
const EXAMPLES_KV_KEY = "config:examples:v1";
const EXAMPLE_TYPES = ["selfie_dpi","recibo_domicilio","firma_huella","entrega_producto"];
const COVERAGE_KV_KEY = "config:bda_coverage:070-3-37";
const COVERAGE_SOURCE_VERSION = "070-3-37";
const COVERAGE_SEED = {"version":"070-3-37","departments":["ALTA VERAPAZ","BAJA VERAPAZ","CHIMALTENANGO","CHIQUIMULA","EL PROGRESO","ESCUINTLA","GUATEMALA","HUEHUETENANGO","IZABAL","JALAPA","JUTIAPA","PETÉN","QUETZALTENANGO","QUICHÉ","RETALHULEU","SACATEPÉQUEZ","SAN MARCOS","SANTA ROSA","SOLOLÁ","SUCHITEPÉQUEZ","TOTONICAPÁN","ZACAPA"],"areas":[{"department":"SACATEPÉQUEZ","municipality":"ANTIGUA GUATEMALA"},{"department":"SACATEPÉQUEZ","municipality":"CIUDAD VIEJA"},{"department":"SACATEPÉQUEZ","municipality":"MAGDALENA MILPAS ALTAS"},{"department":"SACATEPÉQUEZ","municipality":"SAN ANTONIO AGUAS CALIENTES"},{"department":"SACATEPÉQUEZ","municipality":"SAN JUAN ALOTENANGO"},{"department":"SACATEPÉQUEZ","municipality":"SAN MIGUEL DUEÑAS"},{"department":"SACATEPÉQUEZ","municipality":"SANTA CATARINA BARAHONA"},{"department":"SACATEPÉQUEZ","municipality":"SANTA MARIA DE JESUS"},{"department":"SACATEPÉQUEZ","municipality":"JOCOTENANGO"},{"department":"SACATEPÉQUEZ","municipality":"PASTORES"},{"department":"SACATEPÉQUEZ","municipality":"SUMPANGO"},{"department":"CHIMALTENANGO","municipality":"PARRAMOS"},{"department":"CHIMALTENANGO","municipality":"EL TEJAR"},{"department":"SACATEPÉQUEZ","municipality":"SAN BARTOLOMÉ MILPAS ALTAS"},{"department":"SACATEPÉQUEZ","municipality":"SAN LUCAS SACATEPÉQUEZ"},{"department":"SACATEPÉQUEZ","municipality":"SANTIAGO SACATEPÉQUEZ"},{"department":"SACATEPÉQUEZ","municipality":"SANTO DOMINGO XENACOJ"},{"department":"SACATEPÉQUEZ","municipality":"SANTA LUCIA MILPAS ALTAS"},{"department":"SANTA ROSA","municipality":"BARBERENA"},{"department":"SANTA ROSA","municipality":"CASILLAS"},{"department":"SANTA ROSA","municipality":"CUILAPA"},{"department":"SANTA ROSA","municipality":"NUEVA SANTA ROSA"},{"department":"SANTA ROSA","municipality":"ORATORIO"},{"department":"SANTA ROSA","municipality":"PUEBLO NUEVO VIÑAS"},{"department":"SANTA ROSA","municipality":"SAN RAFAEL LAS FLORES"},{"department":"SANTA ROSA","municipality":"SANTA CRUZ NARANJO"},{"department":"SANTA ROSA","municipality":"SANTA ROSA DE LIMA"},{"department":"SANTA ROSA","municipality":"SANTA MARIA IXHUATÁN"},{"department":"GUATEMALA","municipality":"VILLA CANALES/EL JOCOTILLO"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA"},{"department":"SANTA ROSA","municipality":"GUAZACAPAN"},{"department":"SANTA ROSA","municipality":"SAN JUAN TECUACO"},{"department":"SANTA ROSA","municipality":"TAXISCO"},{"department":"JUTIAPA","municipality":"MOYUTA"},{"department":"JUTIAPA","municipality":"PASACO"},{"department":"JUTIAPA","municipality":"CONGUACO"},{"department":"ESCUINTLA","municipality":"MASAGUA"},{"department":"ESCUINTLA","municipality":"GUANAGAZAPA"},{"department":"ESCUINTLA","municipality":"ESCUINTLA"},{"department":"ESCUINTLA","municipality":"PALIN"},{"department":"ESCUINTLA","municipality":"SAN VICENTE PACAYA"},{"department":"JUTIAPA","municipality":"JUTIAPA"},{"department":"JUTIAPA","municipality":"COMAPA"},{"department":"JUTIAPA","municipality":"YUPILTEPEQUE"},{"department":"JUTIAPA","municipality":"EL ADELANTO"},{"department":"JUTIAPA","municipality":"ZAPOTITLÁN"},{"department":"JUTIAPA","municipality":"ASUNCIÓN MITA"},{"department":"JUTIAPA","municipality":"EL PROGRESO"},{"department":"JUTIAPA","municipality":"SAN JOSÉ ACATEMPA"},{"department":"JUTIAPA","municipality":"JALPATAGUA"},{"department":"JUTIAPA","municipality":"SANTA CATARINA MITA"},{"department":"JUTIAPA","municipality":"ATESCATEMPA"},{"department":"JUTIAPA","municipality":"AGUA BLANCA"},{"department":"JUTIAPA","municipality":"JEREZ"},{"department":"JUTIAPA","municipality":"QUESADA"},{"department":"ESCUINTLA","municipality":"IZTAPA"},{"department":"ESCUINTLA","municipality":"SAN JOSÉ"},{"department":"GUATEMALA","municipality":"SAN JUAN SACATEPÉQUEZ"},{"department":"GUATEMALA","municipality":"SAN RAYMUNDO"},{"department":"GUATEMALA","municipality":"SAN PEDRO SACATEPÉQUEZ"},{"department":"GUATEMALA","municipality":"CHUARRANCHO"},{"department":"QUICHÉ","municipality":"PACHALUM"},{"department":"BAJA VERAPAZ","municipality":"GRANADOS"},{"department":"BAJA VERAPAZ","municipality":"SANTA CRUZ EL CHOL"},{"department":"ESCUINTLA","municipality":"SANTA LUCIA COTZUMALGUAPA"},{"department":"ESCUINTLA","municipality":"LA DEMOCRACIA"},{"department":"ESCUINTLA","municipality":"SIQUINALA"},{"department":"ESCUINTLA","municipality":"LA GOMERA"},{"department":"ESCUINTLA","municipality":"SIPACATE"},{"department":"SUCHITEPÉQUEZ","municipality":"PATULUL"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN JUAN BAUTISTA"},{"department":"CHIMALTENANGO","municipality":"SAN PEDRO YEPOCAPA"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTA BARBARA"},{"department":"ESCUINTLA","municipality":"TIQUISATE"},{"department":"ESCUINTLA","municipality":"COCALES"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ"},{"department":"SUCHITEPÉQUEZ","municipality":"RIO BRAVO"},{"department":"SOLOLÁ","municipality":"SAN LUCAS TOLIMÁN"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO"},{"department":"QUICHÉ","municipality":"TOTONICAPÁN"},{"department":"QUICHÉ","municipality":"SOLOLÁ"},{"department":"CHIMALTENANGO","municipality":"CHIMALTENANGO"},{"department":"CHIMALTENANGO","municipality":"SAN ANDRÉS ITZAPA"},{"department":"CHIMALTENANGO","municipality":"SANTA CRUZ BALANYA"},{"department":"CHIMALTENANGO","municipality":"ZARAGOZA"},{"department":"QUICHÉ","municipality":"CUNÉN"},{"department":"QUICHÉ","municipality":"JOYABAJ"},{"department":"QUICHÉ","municipality":"ZACUALPA"},{"department":"QUICHÉ","municipality":"COTZAL"},{"department":"QUICHÉ","municipality":"CHAJUL"},{"department":"QUICHÉ","municipality":"NEBAJ"},{"department":"QUICHÉ","municipality":"SACAPULAS"},{"department":"CHIMALTENANGO","municipality":"PATZÚN"},{"department":"CHIMALTENANGO","municipality":"PATZICIA"},{"department":"CHIMALTENANGO","municipality":"ACATENANGO"},{"department":"QUICHÉ","municipality":"SAN ANTONIO ILOTENANGO"},{"department":"QUICHÉ","municipality":"SAN PEDRO JOCOPILAS"},{"department":"QUICHÉ","municipality":"PATZITE"},{"department":"QUICHÉ","municipality":"SANTA CRUZ DEL QUICHE"},{"department":"QUICHÉ","municipality":"CHICHE"},{"department":"QUICHÉ","municipality":"CHINIQUE"},{"department":"QUICHÉ","municipality":"SAN ANDRÉS SAJCABAJA"},{"department":"QUICHÉ","municipality":"SAN JUAN COTZAL"},{"department":"QUICHÉ","municipality":"SAN BARTOLOME JOCOTENANGO"},{"department":"QUICHÉ","municipality":"CANILLA"},{"department":"TOTONICAPÁN","municipality":"SANTA LUCIA LA REFORMA"},{"department":"CHIMALTENANGO","municipality":"SAN JUAN COMALAPA"},{"department":"CHIMALTENANGO","municipality":"SAN MARTÍN JILOTEPEQUE"},{"department":"CHIMALTENANGO","municipality":"TECPÁN"},{"department":"CHIMALTENANGO","municipality":"SAN JOSÉ POAQUIL"},{"department":"CHIMALTENANGO","municipality":"SANTA APOLONIA"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"CANTÓN CHUPOL"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"CANTÓN CHUGÜEXA"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"CANTÓN CHUAMANZANA"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"CANTÓN CHUJULIMUL"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"CANTÓN AGUA ESCONDIDA"},{"department":"QUICHÉ","municipality":"CHICAMÁN"},{"department":"QUICHÉ","municipality":"USPANTÁN"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA"},{"department":"CHIQUIMULA","municipality":"IPALA"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN"},{"department":"CHIQUIMULA","municipality":"SAN JACINTO"},{"department":"CHIQUIMULA","municipality":"SAN JOSÉ LA ARADA"},{"department":"CHIQUIMULA","municipality":"SAN JUAN ERMITA"},{"department":"IZABAL","municipality":"EL ESTOR"},{"department":"IZABAL","municipality":"LIVINGSTON"},{"department":"CHIQUIMULA","municipality":"CONCEPCIÓN LAS MINAS"},{"department":"CHIQUIMULA","municipality":"ESQUIPULAS"},{"department":"CHIQUIMULA","municipality":"OLOPA"},{"department":"CHIQUIMULA","municipality":"QUEZALTEPEQUE"},{"department":"EL PROGRESO","municipality":"GUASTATOYA"},{"department":"EL PROGRESO","municipality":"MORAZÁN"},{"department":"EL PROGRESO","municipality":"SAN AGUSTÍN ACASAGUASTLAN"},{"department":"EL PROGRESO","municipality":"SAN CRISTÓBAL ACASAGUASTLAN"},{"department":"EL PROGRESO","municipality":"EL JICARO"},{"department":"JALAPA","municipality":"*SAN PEDRO PINULA*"},{"department":"JALAPA","municipality":"JALAPA"},{"department":"JALAPA","municipality":"*SAN LUIS JILOTEPEQUE*"},{"department":"JALAPA","municipality":"MONJAS"},{"department":"JALAPA","municipality":"*SAN CARLOS ALZATATE*"},{"department":"JALAPA","municipality":"*SAN MANUEL CHAPARRÓN*"},{"department":"IZABAL","municipality":"MORALES"},{"department":"IZABAL","municipality":"LOS AMATES"},{"department":"IZABAL","municipality":"PUERTO BARRIOS"},{"department":"EL PROGRESO","municipality":"SANARATE"},{"department":"EL PROGRESO","municipality":"SAN ANTONIO LA PAZ"},{"department":"EL PROGRESO","municipality":"SANSARE"},{"department":"ZACAPA","municipality":"TECULUTÁN"},{"department":"ZACAPA","municipality":"USUMATLÁN"},{"department":"ZACAPA","municipality":"SAN DIEGO"},{"department":"ZACAPA","municipality":"CABAÑAS"},{"department":"ZACAPA","municipality":"HUITE"},{"department":"ZACAPA","municipality":"RÍO HONDO"},{"department":"ZACAPA","municipality":"GUALÁN"},{"department":"ZACAPA","municipality":"ZACAPA"},{"department":"ZACAPA","municipality":"ESTANZUELA"},{"department":"ZACAPA","municipality":"LA UNIÓN"},{"department":"ZACAPA","municipality":"SAN JORGE"},{"department":"SAN MARCOS","municipality":"OCOS"},{"department":"SAN MARCOS","municipality":"TECÚN UMÁN AYUTLA"},{"department":"SAN MARCOS","municipality":"AYUTLÁ"},{"department":"SAN MARCOS","municipality":"PAJAPITA"},{"department":"SAN MARCOS","municipality":"EL TUMBADOR"},{"department":"QUETZALTENANGO","municipality":"COATEPEQUE"},{"department":"QUETZALTENANGO","municipality":"GÉNOVA"},{"department":"QUETZALTENANGO","municipality":"FLORES COSTA CUCA"},{"department":"QUETZALTENANGO","municipality":"COLOMBA COSTA CUCA"},{"department":"SAN MARCOS","municipality":"EL QUETZAL"},{"department":"SAN MARCOS","municipality":"LA REFORMA"},{"department":"SAN MARCOS","municipality":"NUEVO PROGRESO"},{"department":"SAN MARCOS","municipality":"LA BLANCA"},{"department":"RETALHULEU","municipality":"LOCALIDAD VALLE LIRIO"},{"department":"RETALHULEU","municipality":"LOCALIDAD EL ASINTAL"},{"department":"RETALHULEU","municipality":"LOCALIDAD CABALLO BLANCO"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"ALDEA PACAMACHE"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"ALDEA XOJOLA"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"CASERIO CHICOCAB"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"CHUACHINUP"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"CHUAMANGO"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"CHUISANTO TOMAS"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"PACANAL"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"PAJOCA"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"PASAC"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"PASAJQUIM"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"PATZITE"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"PATZULIN"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"POCHOL O CHUISTO TOMAS LA UNION"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"SAJQUIM"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"TZAMABAJ"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"TZANJUYUP"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"XEABAJ"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"XEJUYUB"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"XEXAC"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"YOXAJA"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"ZONA 1"},{"department":"SOLOLÁ","municipality":"NAHUALÁ / BOCACOSTA","town":"CASERIO CHUIDOLORES"},{"department":"SOLOLÁ","municipality":"SANTA CATARINA IXTAHUATÁN","town":"CHUINIMA"},{"department":"SOLOLÁ","municipality":"SANTA CATARINA IXTAHUATÁN","town":"CHUISAJCABA"},{"department":"SOLOLÁ","municipality":"SANTA CATARINA IXTAHUATÁN","town":"GUINEALES"},{"department":"SOLOLÁ","municipality":"SANTA CATARINA IXTAHUATÁN","town":"PACAMACHE"},{"department":"SOLOLÁ","municipality":"SANTA CATARINA IXTAHUATÁN","town":"PACAMAN O PACULAM"},{"department":"SOLOLÁ","municipality":"SANTA CATARINA IXTAHUATÁN","town":"PANGUINEY"},{"department":"SOLOLÁ","municipality":"SANTA CATARINA IXTAHUATÁN","town":"PASIN"},{"department":"SOLOLÁ","municipality":"SANTA CATARINA IXTAHUATÁN","town":"PATZITE"},{"department":"SOLOLÁ","municipality":"SANTA CATARINA IXTAHUATÁN","town":"TZAMCHAJ"},{"department":"SOLOLÁ","municipality":"SANTA CATARINA IXTAHUATÁN","town":"XOLJUYUP"},{"department":"SOLOLÁ","municipality":"SANTA CATARINA IXTAHUATÁN","town":"ZONA 1"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO TOMAS LA UNIÓN","town":"CAMACHE CHIQUITO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO TOMAS LA UNIÓN","town":"CAMACHE GRANDE"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO TOMAS LA UNIÓN","town":"CANTON MAZA"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO TOMAS LA UNIÓN","town":"ZONA 1"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN BERNARDINO"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN LORENZO"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN MIGUEL PANÁN"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN JOSÉ EL ÍDOLO"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN ANTONIO SUCHITEPÉQUEZ"},{"department":"SUCHITEPÉQUEZ","municipality":"SAMAYAC"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN GABRIEL"},{"department":"SUCHITEPÉQUEZ","municipality":"MAZATENANGO"},{"department":"SUCHITEPÉQUEZ","municipality":"CHICACAO"},{"department":"SUCHITEPÉQUEZ","municipality":"ZUNILITO"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN PABLO JOCOPILAS"},{"department":"SUCHITEPÉQUEZ","municipality":"PUEBLO NUEVO"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN JOSÉ LA MÁQUINA"},{"department":"SUCHITEPÉQUEZ","municipality":"CUYOTENANGO"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN FRANCISCO ZAPOTITLÁN"},{"department":"RETALHULEU","municipality":"SAN ANDRES VILLA SECA"},{"department":"QUETZALTENANGO","municipality":"ALMOLONGA"},{"department":"QUETZALTENANGO","municipality":"CABRICAN"},{"department":"QUETZALTENANGO","municipality":"LA ESPERANZA"},{"department":"QUETZALTENANGO","municipality":"CAJOLÁ"},{"department":"QUETZALTENANGO","municipality":"QUETZALTENANGO"},{"department":"QUETZALTENANGO","municipality":"SAN JUAN OSTUNCALCO"},{"department":"QUETZALTENANGO","municipality":"SAN MATEO"},{"department":"QUETZALTENANGO","municipality":"CANTEL"},{"department":"QUETZALTENANGO","municipality":"SAN MARTIN SACATEPEQUEZ"},{"department":"QUETZALTENANGO","municipality":"ZUNIL"},{"department":"QUETZALTENANGO","municipality":"CONCEPCIÓN CHIQUIRICHAPA"},{"department":"QUETZALTENANGO","municipality":"HUITAN"},{"department":"QUETZALTENANGO","municipality":"PALESTINA DE LOS ALTOS"},{"department":"QUETZALTENANGO","municipality":"SAN CARLOS SIJA"},{"department":"QUETZALTENANGO","municipality":"SIBILIA"},{"department":"QUETZALTENANGO","municipality":"SALCAJA"},{"department":"QUETZALTENANGO","municipality":"SAN FRANCISCO LA UNIÓN"},{"department":"QUETZALTENANGO","municipality":"SAN JUAN OLINTEPEQUE"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS"},{"department":"RETALHULEU","municipality":"EL ASINTAL"},{"department":"RETALHULEU","municipality":"SANTA CRUZ MULUA"},{"department":"RETALHULEU","municipality":"SAN MARTIN ZAPOTITLÁN"},{"department":"RETALHULEU","municipality":"RETALHULEU"},{"department":"RETALHULEU","municipality":"CHAMPERICO"},{"department":"RETALHULEU","municipality":"SAN SEBASTIÁN"},{"department":"RETALHULEU","municipality":"SAN FELIPE"},{"department":"RETALHULEU","municipality":"LA ASINTAL"},{"department":"QUETZALTENANGO","municipality":"NUEVO PALMAR"},{"department":"QUETZALTENANGO","municipality":"EL PALMAR"},{"department":"SOLOLÁ","municipality":"PATULUL"},{"department":"SOLOLÁ","municipality":"SAN JUAN LAGUNA"},{"department":"SOLOLÁ","municipality":"SAN MARCOS LAGUNA"},{"department":"SOLOLÁ","municipality":"SAN PABLO LAGUNA"},{"department":"SOLOLÁ","municipality":"SAN PEDRO LAGUNA"},{"department":"SOLOLÁ","municipality":"SANTA CRUZ LAGUNA"},{"department":"SOLOLÁ","municipality":"SANTIAGO ATITLÁN"},{"department":"SOLOLÁ","municipality":"SAN JOSÉ CHACAYA"},{"department":"SOLOLÁ","municipality":"CONCEPCION"},{"department":"SOLOLÁ","municipality":"SAN ANTONIO PALOPO"},{"department":"SOLOLÁ","municipality":"SANTA CATARINA PALOPO"},{"department":"SOLOLÁ","municipality":"NAHUALÁ"},{"department":"SOLOLÁ","municipality":"SAN ANDRÉS SEMETABAJ"},{"department":"SOLOLÁ","municipality":"PANAJACHEL"},{"department":"SOLOLÁ","municipality":"SANTA MARIA VISITACION"},{"department":"SOLOLÁ","municipality":"SANTA LUCIA UTATLÁN"},{"department":"SOLOLÁ","municipality":"SOLOLÁ"},{"department":"SOLOLÁ","municipality":"SANTA CATARINA IXTLAHUACÁN"},{"department":"SOLOLÁ","municipality":"SANTA CRUZ LA LAGUNA"},{"department":"SOLOLÁ","municipality":"SANTA CLARA LA LAGUNA"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"CANTÓN CHUIMANZANA"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"CHICUA I"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"CHICUA II"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"CAMANCHAJ I"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"CAMANCHAJ II"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"CHUABAJ"},{"department":"TOTONICAPÁN","municipality":"TOTONICAPÁN","town":"ALDEA LA ESPERANZA"},{"department":"TOTONICAPÁN","municipality":"TOTONICAPÁN","town":"ALDEA LA CONCORDIA"},{"department":"TOTONICAPÁN","municipality":"TOTONICAPÁN","town":"ALDEA BARRANECHE"},{"department":"TOTONICAPÁN","municipality":"MOMOSTENANGO"},{"department":"TOTONICAPÁN","municipality":"SAN ANDRÉS XECUL"},{"department":"TOTONICAPÁN","municipality":"SAN CRISTÓBAL TOTONICAPÁN"},{"department":"TOTONICAPÁN","municipality":"SAN FRANCISCO EL ALTO"},{"department":"TOTONICAPÁN","municipality":"SANTA MARIA CHIQUIMULA"},{"department":"TOTONICAPÁN","municipality":"TOTONICAPÁN"},{"department":"TOTONICAPÁN","municipality":"SAN BARTOLO"},{"department":"ALTA VERAPAZ","municipality":"SANTA MARIA CAHABÓN"},{"department":"ALTA VERAPAZ","municipality":"LANQUÍN"},{"department":"ALTA VERAPAZ","municipality":"CHAHAL"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA"},{"department":"ALTA VERAPAZ","municipality":"CHISEC","town":"CANLECH"},{"department":"ALTA VERAPAZ","municipality":"CHISEC","town":"LINTERNA 1"},{"department":"ALTA VERAPAZ","municipality":"CHISEC","town":"LINTERNA 2"},{"department":"ALTA VERAPAZ","municipality":"CHISEC","town":"CRUCE DEL PATO"},{"department":"ALTA VERAPAZ","municipality":"CHISEC","town":"TZULUL QEQCHI"},{"department":"ALTA VERAPAZ","municipality":"COBÁN"},{"department":"ALTA VERAPAZ","municipality":"SAN JUAN CHAMELCO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOME DE LAS CASAS"},{"department":"ALTA VERAPAZ","municipality":"RAXRUHA"},{"department":"ALTA VERAPAZ","municipality":"SAN MIGUEL TUCURU"},{"department":"ALTA VERAPAZ","municipality":"SANTA CATARINA LA TINTA"},{"department":"ALTA VERAPAZ","municipality":"TAMAHU"},{"department":"ALTA VERAPAZ","municipality":"SENAHU"},{"department":"QUICHÉ","municipality":"PLAYA GRANDE, IXCÁN"},{"department":"BAJA VERAPAZ","municipality":"RABINAL"},{"department":"BAJA VERAPAZ","municipality":"CUBULCO"},{"department":"ALTA VERAPAZ","municipality":"CHISEC"},{"department":"BAJA VERAPAZ","municipality":"SAN MIGUEL CHICAJ"},{"department":"BAJA VERAPAZ","municipality":"SALAMÁ"},{"department":"BAJA VERAPAZ","municipality":"SAN JERONIMO"},{"department":"BAJA VERAPAZ","municipality":"PURUHÁ"},{"department":"ALTA VERAPAZ","municipality":"SAN CRISTÓBAL VERAPAZ"},{"department":"ALTA VERAPAZ","municipality":"SANTA CRUZ VERAPAZ"},{"department":"ALTA VERAPAZ","municipality":"TACTIC"},{"department":"PETÉN","municipality":"EL CHAL"},{"department":"PETÉN","municipality":"SANTA ANA"},{"department":"PETÉN","municipality":"DOLORES"},{"department":"PETÉN","municipality":"MELCHOR DE MENCOS"},{"department":"PETÉN","municipality":"LA LIBERTAD"},{"department":"PETÉN","municipality":"SAN FRANCISCO"},{"department":"PETÉN","municipality":"RETALTECO"},{"department":"PETÉN","municipality":"BETHEL"},{"department":"PETÉN","municipality":"LAS CRUCES"},{"department":"PETÉN","municipality":"EL SUBIN"},{"department":"PETÉN","municipality":"MELCHOR"},{"department":"PETÉN","municipality":"POPTUN"},{"department":"PETÉN","municipality":"SAN LUIS"},{"department":"PETÉN","municipality":"SAN BENITO"},{"department":"PETÉN","municipality":"SAN ANDRÉS"},{"department":"PETÉN","municipality":"SAN JOSÉ"},{"department":"PETÉN","municipality":"SANTA ELENA"},{"department":"PETÉN","municipality":"FLORES"},{"department":"PETÉN","municipality":"SAYAXCHE"},{"department":"HUEHUETENANGO","municipality":"AGUACATÁN"},{"department":"HUEHUETENANGO","municipality":"SAN MATEO IXTATAN"},{"department":"HUEHUETENANGO","municipality":"SANTA CRUZ BARILLAS"},{"department":"HUEHUETENANGO","municipality":"CAMOJÁ"},{"department":"HUEHUETENANGO","municipality":"SANTIAGO CHIMALTENANGO"},{"department":"HUEHUETENANGO","municipality":"CUILCO"},{"department":"HUEHUETENANGO","municipality":"LA DEMOCRACIA"},{"department":"HUEHUETENANGO","municipality":"LA LIBERTAD"},{"department":"HUEHUETENANGO","municipality":"SAN PEDRO NECTA"},{"department":"HUEHUETENANGO","municipality":"SAN ILDEFONSO IXTAHUACÁN"},{"department":"HUEHUETENANGO","municipality":"COLOTENANGO"},{"department":"HUEHUETENANGO","municipality":"HUEHUETENANGO"},{"department":"HUEHUETENANGO","municipality":"MALACATANCITO"},{"department":"HUEHUETENANGO","municipality":"SAN GASPAR IXCHIL"},{"department":"HUEHUETENANGO","municipality":"SAN JUAN ATITÁN"},{"department":"HUEHUETENANGO","municipality":"SAN RAFAEL PETZAL"},{"department":"HUEHUETENANGO","municipality":"SAN SEBASTIÁN HUEHUETENANGO"},{"department":"HUEHUETENANGO","municipality":"SANTA BARBARA"},{"department":"SAN MARCOS","municipality":"SIPACAPA"},{"department":"SAN MARCOS","municipality":"SAN PABLO"},{"department":"SAN MARCOS","municipality":"MALACATÁN"},{"department":"SAN MARCOS","municipality":"SAN JOSÉ EL RODEO"},{"department":"SAN MARCOS","municipality":"CATARINA"},{"department":"HUEHUETENANGO","municipality":"CHIANTLA"},{"department":"HUEHUETENANGO","municipality":"TODOS SANTOS CUCHUMATAN"},{"department":"HUEHUETENANGO","municipality":"CONCEPCION HUISTA"},{"department":"HUEHUETENANGO","municipality":"JACALTENANGO"},{"department":"HUEHUETENANGO","municipality":"NENTON"},{"department":"HUEHUETENANGO","municipality":"PETATAN"},{"department":"HUEHUETENANGO","municipality":"SAN ANTONIO HUISTA"},{"department":"HUEHUETENANGO","municipality":"SAN MIGUEL IXTAHUACÁN"},{"department":"HUEHUETENANGO","municipality":"SANTA ANA HUISTA"},{"department":"HUEHUETENANGO","municipality":"SAN MIGUEL ACATAN"},{"department":"HUEHUETENANGO","municipality":"UNION CANTINIL"},{"department":"SAN MARCOS","municipality":"SAN LORENZO"},{"department":"SAN MARCOS","municipality":"SAN PEDRO SACATEPEQUEZ"},{"department":"SAN MARCOS","municipality":"SAN ANTONIO SACATEPEQUEZ"},{"department":"SAN MARCOS","municipality":"SAN CRISTOBAL CUCHO"},{"department":"SAN MARCOS","municipality":"ESQUIPULAS PALO GORDO"},{"department":"SAN MARCOS","municipality":"SAN MARCOS"},{"department":"SAN MARCOS","municipality":"RÍO BLANCO"},{"department":"QUETZALTENANGO","municipality":"PALESTINA"},{"department":"SAN MARCOS","municipality":"SAN RAFAEL PIE DE LA CUESTA"},{"department":"SAN MARCOS","municipality":"EL RODEO"},{"department":"HUEHUETENANGO","municipality":"SAN JUAN IXCOY"},{"department":"HUEHUETENANGO","municipality":"SAN PEDRO SOLOMA"},{"department":"HUEHUETENANGO","municipality":"SANTA EULALIA"},{"department":"HUEHUETENANGO","municipality":"SAN RAFEEL INDEPENDENCIA"},{"department":"HUEHUETENANGO","municipality":"SAN SEBASTIAN COATAN"},{"department":"SAN MARCOS","municipality":"TAJUMULCO"},{"department":"SAN MARCOS","municipality":"TACANÁ"},{"department":"SAN MARCOS","municipality":"SIBINAL"},{"department":"SAN MARCOS","municipality":"COMITANCILLO"},{"department":"SAN MARCOS","municipality":"CONCEPCION TUTUAPA"},{"department":"SAN MARCOS","municipality":"SAN MIGUEL IXTAHUACÁN"},{"department":"SAN MARCOS","municipality":"SAN SEBASTIÁN"},{"department":"GUATEMALA","municipality":"SAN JOSÉ DEL GOLFO"},{"department":"GUATEMALA","municipality":"SAN PEDRO AYAMPUC"},{"department":"GUATEMALA","municipality":"CHINAUTLA"},{"department":"GUATEMALA","municipality":"MIXCO"},{"department":"GUATEMALA","municipality":"GUATEMALA"},{"department":"GUATEMALA","municipality":"PALENCIA"},{"department":"GUATEMALA","municipality":"SAN JOSÉ PINULA"},{"department":"GUATEMALA","municipality":"SANTA CATARINA PINULA"},{"department":"GUATEMALA","municipality":"VILLA NUEVA"},{"department":"GUATEMALA","municipality":"SAN MIGUEL PETAPA"},{"department":"GUATEMALA","municipality":"FRAIJANES"},{"department":"GUATEMALA","municipality":"VILLA CANALES"},{"department":"GUATEMALA","municipality":"AMATITLÁN"}],"bda":[{"department":"SACATEPÉQUEZ","municipality":"JOCOTENANGO","town":"VISTA HERMOSA","bda":"BLOQUEADO"},{"department":"SACATEPÉQUEZ","municipality":"JOCOTENANGO","town":"ALTA LOMA","bda":"BLOQUEADO"},{"department":"SACATEPÉQUEZ","municipality":"SAN JUAN ALOTENANGO","town":"LA EMINENCIA CANTON 2","bda":"HABILITADO"},{"department":"SACATEPÉQUEZ","municipality":"SUMPANGO","town":"REJON 1","bda":"BLOQUEADO"},{"department":"SACATEPÉQUEZ","municipality":"SUMPANGO","town":"REJON2","bda":"BLOQUEADO"},{"department":"SACATEPÉQUEZ","municipality":"SUMPANGO","town":"SAN RAFAEL EL ARADO","bda":"BLOQUEADO"},{"department":"SACATEPÉQUEZ","municipality":"SUMPANGO","town":"SANTA MARTA","bda":"BLOQUEADO"},{"department":"SACATEPÉQUEZ","municipality":"SUMPANGO","town":"SAN JOSÉ EL YALU","bda":"BLOQUEADO"},{"department":"SACATEPÉQUEZ","municipality":"SUMPANGO","town":"ALDEA SANTA MARTA","bda":"HABILITADO AM"},{"department":"SACATEPÉQUEZ","municipality":"SUMPANGO","town":"ALDEA SAN RAFAEL EL ARADO","bda":"HABILITADO AM"},{"department":"SACATEPÉQUEZ","municipality":"SUMPANGO","town":"LAS FLORES","bda":"BLOQUEADO"},{"department":"SACATEPÉQUEZ","municipality":"SUMPANGO","town":"SUMPANGO","bda":"HABILITADO SOLO CASCO URBANO"},{"department":"SACATEPÉQUEZ","municipality":"SUMPANGO","town":"SUMPANGO","bda":"BLOQUEADO TODAS LAS ALDEAS ALEDAÑAS AL CASCO URBANO"},{"department":"SACATEPÉQUEZ","municipality":"SANTA MARIA DE JESUS","town":"SANTA MARIA DE JESUS","bda":"BLOQUEADO / POR PELIGROSIDAD CONSTANTES ASALTOS A PERSONAL DE BDA"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"LA COLINA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"EL COLORADO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"EL HATO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"EL LLANO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"EL RASTRO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"SAN JORGE 1","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"SAN JORGE 2","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"SAN JORGE 3","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"CANOGUITAS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"EL PLATANAR","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"MAL PAÍS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"CAMINO CERRO REDONDO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"SABANETAS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"LOS HORNITOS","bda":"HABILITADO SOLO CALLE PRINCIPAL HORARIO AM"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"LAS ESTRELLAS 1","bda":"HABILITADO HORARIO AM"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"LAS ESTRELLAS 2","bda":"HABILITADO HORARIO AM"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"CANTON QUEBRADA LA GALERA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"COL SAN ANTONIO","bda":"HABILITADO AM"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"EL TALPETATE","bda":"HABILITADO AM"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"LOS BIJAGUES","bda":"HABILITADO AM"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"BUENA VISTA","bda":"HABILITADO AM"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"EL JUNQUILLO","bda":"HABILITADO AM"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"EL QUEBRACHO","bda":"HABILITADO AM"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"SAN JUAN DE ARANA","bda":"HABILITADO AM"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"MONTECILLOS","bda":"HABILITADO AM"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"MONTERROSO AL FONDO","bda":"HABILITADO AM"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"SECTOR EL CAMPO","bda":"HABILITADO AM"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"BARRIO EL CERRITO","bda":"BLOQUEADO PARTE ALTA DE BARRIO EL CERRITO"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"COLONIA SAN ANTONIO","bda":"HABILITADO HORARIO AM"},{"department":"SANTA ROSA","municipality":"BARBERENA","town":"FINCA SABANETAS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"BUENA VISTA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"EL IZOTE","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"PORTEZUELO","bda":"BLOQUEADO (SOLO SE ATIENDE CLIENTES Y EX CLIENTES RECURRENTES)"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"ALDEA LAS MARIAS","bda":"BLOQUEADO (SOLO SE ATIENDE CLIENTES Y EX CLIENTES RECURRENTES)"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"PLAN GRANDE","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"PINOS ALTOS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"CORRALITOS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"VOLCANCITOS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"BEJUCAL","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"SAN JUAN TALPETATE","bda":"HABILITADO AM"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"ALDEA AYARZA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"ALDEA LAS MARIAS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"ALDEA LAS ILUSIONES","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"ALDEA LA ESPERANZA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"ALDEA CERRO DE DON LEON","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"ALDEA MONTE VERDE","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"ALDEA EL DURAZNO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"ALDEA LAS NUECES","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"ALDEA TAPALAPA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"ALDEA CORRALITOS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"ALDEA SAN MIGUEL RINCON","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"ALDEA LLANO GRANDE","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"ALDEA EL LLANITO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"ALDEA LA CUEVA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"ALDEA EL IZOTE","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"ALDEA SAN IGNACIO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CUILAPA","town":"GUACAMAYITAS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CUILAPA","town":"GUACAMAYAS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CUILAPA","town":"PUERTA ROJA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CUILAPA","town":"SAN JOSÉ EL ROSARIO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CUILAPA","town":"LOS ESCLAVOS","bda":"HABILITADO CENTRO Y CARRETERA INTERAMERICANA HORARIO AM"},{"department":"SANTA ROSA","municipality":"CUILAPA","town":"VILLA LAURA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CUILAPA","town":"MATOCHOS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CUILAPA","town":"EL RODEO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CUILAPA","town":"AGUA ZARCA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CUILAPA","town":"LA 46","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CUILAPA","town":"LOS CHILITOS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CUILAPA","town":"CANTONES ALEDAÑOS A LOS ESCLAVOS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CUILAPA","town":"ALDEA ESCLAVOS SECTOR CEMENTERIO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CUILAPA","town":"ALDEA LAS MONJAS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CUILAPA","town":"CUILAPILLA","bda":"HORARIO AM"},{"department":"SANTA ROSA","municipality":"NUEVA SANTA ROSA","town":"ALDEA GUADALUPE","bda":"HABILITADO"},{"department":"SANTA ROSA","municipality":"NUEVA SANTA ROSA","town":"ALDEA, CANTÓN, BARRIO, SANTA ANA LA MONTAÑA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"NUEVA SANTA ROSA","town":"ALDEA, CANTÓN, BARRIO, EL LIMAR","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"NUEVA SANTA ROSA","town":"ALDEA, CANTÓN, BARRIO, JOYA GRANDE","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"NUEVA SANTA ROSA","town":"ALDEA, CANTÓN, BARRIO, LAS JOYAS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"NUEVA SANTA ROSA","town":"ALDEA, CANTÓN, BARRIO, ZACUAPA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"NUEVA SANTA ROSA","town":"ALDEA, CANTÓN, BARRIO, GUACAMAYAS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"NUEVA SANTA ROSA","town":"ALDEA, CANTÓN, BARRIO, GUACAMAYITAS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"NUEVA SANTA ROSA","town":"ALDEA, CANTÓN, BARRIO, EL CEDRO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"NUEVA SANTA ROSA","town":"ALDEA, CANTÓN, BARRIO, SAN ANTONIO BUENA VISTA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"NUEVA SANTA ROSA","town":"LOMAS DE OJO DE AGUA","bda":"HORARIO AM"},{"department":"SANTA ROSA","municipality":"NUEVA SANTA ROSA","town":"LOS IZOTES","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"NUEVA SANTA ROSA","town":"JUMAYTEPEQUE","bda":"HORARIO AM"},{"department":"SANTA ROSA","municipality":"ORATORIO","town":"EL CITIO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"ORATORIO","town":"EL GUAYABO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"ORATORIO","town":"EL MELCHOR","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"ORATORIO","town":"LA CEIBILLA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"ORATORIO","town":"EL CACAO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"ORATORIO","town":"LA PASTORIA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"ORATORIO","town":"LA CANOA","bda":"HABILITADO AM"},{"department":"SANTA ROSA","municipality":"ORATORIO","town":"COATEPEQUE","bda":"HABILITADO AM"},{"department":"SANTA ROSA","municipality":"ORATORIO","town":"LA VIRGEN","bda":"BLOQUEADO (HORARIO AM, SOLO SE ATIENDE CLIENTES Y EX CLIENTES RECURRENTES)"},{"department":"SANTA ROSA","municipality":"PUEBLO NUEVO VIÑAS","town":"EL PESCADOR","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"PUEBLO NUEVO VIÑAS","town":"JOYA DE SAN NICOLÁS","bda":"HABILITADO AM"},{"department":"SANTA ROSA","municipality":"PUEBLO NUEVO VIÑAS","town":"EL MORA","bda":"HABILITADO AM"},{"department":"SANTA ROSA","municipality":"PUEBLO NUEVO VIÑAS","town":"CERRO TECUAMBURRO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"PUEBLO NUEVO VIÑAS","town":"ALDEA IXPACO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"PUEBLO NUEVO VIÑAS","town":"ALDEA LA GAVITA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"PUEBLO NUEVO VIÑAS","town":"ALDEA EL MADRIADO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"PUEBLO NUEVO VIÑAS","town":"ALDEA POTRERIOS","bda":"HORARIO AM"},{"department":"SANTA ROSA","municipality":"PUEBLO NUEVO VIÑAS","town":"BARRIO SAN JUAN","bda":"HABILITADO"},{"department":"SANTA ROSA","municipality":"SAN RAFAEL LAS FLORES","town":"SAN RAFAELITO","bda":"HABILITADO"},{"department":"SANTA ROSA","municipality":"SAN RAFAEL LAS FLORES","town":"EL CARMEN","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SAN RAFAEL LAS FLORES","town":"EL CHAN","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SAN RAFAEL LAS FLORES","town":"EL CHANITO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SAN RAFAEL LAS FLORES","town":"ALDEA LA VEGA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SAN RAFAEL LAS FLORES","town":"ALDEA EL CHANON","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SAN RAFAEL LAS FLORES","town":"ALDEA MEDIA CUESTA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA CRUZ NARANJO","town":"FINCA EL SARZAL","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA CRUZ NARANJO","town":"EL MATOCHO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA CRUZ NARANJO","town":"LLANO DE LA CRUZ","bda":"HABILITADO AM"},{"department":"SANTA ROSA","municipality":"SANTA CRUZ NARANJO","town":"TEOCINTE","bda":"HABILITADO AM"},{"department":"SANTA ROSA","municipality":"SANTA CRUZ NARANJO","town":"POTRERILLOS","bda":"HORARIO AM"},{"department":"SANTA ROSA","municipality":"SANTA CRUZ NARANJO","town":"EL SAUCE","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA CRUZ NARANJO","town":"ALDEA EL CARMEN","bda":"HABILITADO AM"},{"department":"SANTA ROSA","municipality":"SANTA CRUZ NARANJO","town":"EL MORRO 1","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA CRUZ NARANJO","town":"EL MORRO 2","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA ROSA DE LIMA","town":"CERRO GORDO","bda":"HORARIO AM"},{"department":"SANTA ROSA","municipality":"SANTA ROSA DE LIMA","town":"LA CASITA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA ROSA DE LIMA","town":"LA BREA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA ROSA DE LIMA","town":"SABANETAS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA ROSA DE LIMA","town":"PARRAS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA ROSA DE LIMA","town":"EL CHOCOLATE","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA ROSA DE LIMA","town":"LAS FLORES","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA ROSA DE LIMA","town":"BELEN","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA ROSA DE LIMA","town":"TASAJERA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA ROSA DE LIMA","town":"ALDEA PUEBLO VIEJO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA ROSA DE LIMA","town":"ALDEA EL CARRIZAL","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA ROSA DE LIMA","town":"ALDEA LA BREA","bda":"HABILITADO HORARIO AM PARA CLIENTES RECURRENTES Y EX CLIENTES."},{"department":"SANTA ROSA","municipality":"SANTA ROSA DE LIMA","town":"ALDEA PARRAS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA ROSA LO LIMA","town":"COLONIA SAN GERMAN","bda":"HABILITADO HORARIO AM"},{"department":"SANTA ROSA","municipality":"SANTA ROSA DE LIMA","town":"ALDEA LAS BOLSAS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA ROSA DE LIMA","town":"ALDEA LAS BOLSITAS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA ROSA DE LIMA","town":"ALDEA EL TESORO","bda":"HABILITADO"},{"department":"SANTA ROSA","municipality":"SANTA MARIA IXHUATÁN","town":"ESTANZUELA","bda":"HABILITADO, SOLO ÁREA CÉNTRICA NO CANTONES HORARIO AM"},{"department":"SANTA ROSA","municipality":"SANTA MARIA IXHUATÁN","town":"ALDEA EL SARZAL","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA MARIA IXHUATÁN","town":"ALDEA EL COROSAL","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA MARIA IXHUATÁN","town":"ALDEA LA GLORIA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA MARIA IXHUATÁN","town":"ALDEA EL PITAL","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA MARIA IXHUATÁN","town":"ALDEA EL PLATANAR","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"SANTA MARIA IXHUATÁN","town":"ALDEA MEDIA LEGUA","bda":"HORARIO AM"},{"department":"SANTA ROSA","municipality":"SANTA MARIA IXHUATÁN","town":"ALDEA SAN ANTONIO","bda":"HABILITADO HORARIO AM"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"SINACANTAN","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"AROCHE","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"OJO DE AGUA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"TIERRA BLANCA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"CASERIO INJERTO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"CHANLAPA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"PEJE ARMADO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"BUENOS AIRES","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"COROZAL","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"ALDEA EL ZAPOTE","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"SANTA MARIA IXHUATÁN SAN JUAN TECUACO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"ALDEA PINZÓN","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"ALDEA GIBRALTAR","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"LAS LISAS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"CASAS VIEJAS","bda":"HABILITADO"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"CASERIO LAS MARIAS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"ALDEA LAS ESCOBAS","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"ALDEA MIRAMAR","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"EL CAMPAMENTO","bda":"HABILITADO"},{"department":"SANTA ROSA","municipality":"CHIQUIMULILLA","town":"LLANO GRANDE","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"TAXISCO","town":"ALDEA EL PANAL","bda":"HORARIO AM"},{"department":"SANTA ROSA","municipality":"TAXISCO","town":"LAS VIOLETAS DEL JOBO","bda":"HABILITADO"},{"department":"SANTA ROSA","municipality":"TAXISCO","town":"CASERIO DON DIEGO PEJE ARMADO.","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"TAXISCO","town":"EL PAPAYO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"TAXISCO","town":"ALDEA EL PANAL","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"TAXISCO","town":"EL CIRCULAR","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"TAXISCO","town":"ALCARAVANES","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"TAXISCO","town":"DON DIEGO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"TAXISCO","town":"EL DESENGAÑO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"TAXISCO","town":"TEPEACO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"TAXISCO","town":"FINCA SANTA LUISA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"TAXISCO","town":"FINCA ALTAMIRA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"TAXISCO","town":"FINCA LA CANASTA","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"TAXISCO","town":"EL GÜISCOYOL","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"GUAZACAPAN","town":"POZA DE AGUA","bda":"HABILITADO"},{"department":"SANTA ROSA","municipality":"GUAZACAPAN","town":"PALO ALTO","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"CONGUACO","town":"TINTON NORTE","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"CONGUACO","town":"TINTON SUR","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"CONGUACO","town":"SAN PEDRO","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"CONGUACO","town":"LAS PILAS","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"CONGUACO","town":"LA GRANADILLA","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"CONGUACO","town":"PALO BLANCO","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"CONGUACO","town":"CERRO GORDO","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"CONGUACO","town":"TERRONES","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"CONGUACO","town":"LAGUNA DEL MUERTO","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"CONGUACO","town":"PLATANILLOS","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"CONGUACO","town":"EL GIGANTE","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"CONGUACO","town":"EL COLORADO","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"CONGUACO","town":"EL FRANCO","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"CONGUACO","town":"EL FRANQUITO","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"CONGUACO","town":"BUENOS AIRES","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"CONGUACO","town":"LAS FILITAS","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"CONGUACO","town":"SAN FRANCISCO","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"CONGUACO","town":"EL BARRO","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"BETANIA","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"LA CAÑADA","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"BUENA VISTA","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"SAN CAYETANO","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"EL PINITO","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"PINO SANTA CRUZ","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"SAN ANDRÉS","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"LAS CHAMPAS","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"CASERIO LA SORPRESA","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"EL CHAGÜITE","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"LAS HILAS","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"LA HILITAS","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"PALMERAS DEL NORTE","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"ASENTAMIENTO/COLONIA LA PAZ","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"PRADOS DEL CARMEN","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"COLONIA LA OPORTUNIDAD","bda":"HORARIO AM"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"QUINTAS BELLO HORIZONTES","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"COL. EL CARMEN","bda":"HABILITADO EN HORARIO AM SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"POPULAR ENTRE RÍOS","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"ESFUERZO 1 Y 2","bda":"HORARIO AM"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"LOS NARANJALES","bda":"HORARIO AM"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"SICILIA 2","bda":"HORARIO AM"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"PALMERAS DEL SUR","bda":"HORARIO AM"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"PALMERAS DEL SUR","bda":"BLOQUEADO CASAS SOBRE LÍNEA FÉRREA"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"GUADALUPE FINCA EL ZAPOTE","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"FLORIDO ACEITUNO","bda":"HORARIO AM"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"COLONIA FERROCARRILERA","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"PRADOS SAN JORGE","bda":"Bloqueado parcial (habilitado boulevard principal hasta 10a. Calle, horario AM, sin ingresar a callejones)"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"COLONIA SAN FELIPE","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"SANTA CLARA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"AGUA BLANCA","bda":"HORARIO AM"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"MARSELLA","bda":"HORARIO AM"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"GUATELINDA","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"AVENIDA FERROCARRIL","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"SAN NICOLÁS","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"NUEVO MÉXICO","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"NUEVO MÉXICO","bda":"BLOQUEADO FINCAS Y ALDEAS ALEDAÑAS"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"ALDEA EL RODEO","bda":"HORARIO AM"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"SAN MIGUEL LOS LOTES","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"FINCA SAN LUIS URRUELA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"LA ESTANCIA","bda":"HABILITADO EN HORARIO AM SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"ALDEA LAS CHAPERNAS","bda":"HABILITADO EN HORARIO AM SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"CASCADA 2","bda":"HORARIO AM"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"ALDEA SAN ANDRÉS OSUNA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"ALDEA CEYLAN","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"COMUNIDAD CEYLAN","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"VILLAS DEL CARMEN","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"GUANAGAZAPA","town":"SILLÓN","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"GUANAGAZAPA","town":"EL PORVENIR","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"GUANAGAZAPA","town":"SAN ANTONIO BUENA VISTA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"GUANAGAZAPA","town":"ALDEA EL BRITO","bda":"BLOQUEO PARCIAL (Habilitado calle principal, sin ingresar a callejones (Horario AM))"},{"department":"ESCUINTLA","municipality":"GUANAGAZAPA","town":"EL PARAJE GALÁN","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"GUANAGAZAPA","town":"ALDEA EL TARRAL","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"GUANAGAZAPA","town":"ALDEA PARAJE GALAN","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"MASAGUA","town":"EL ASTILLERO","bda":"Habilitado calle principal (solo horario AM)"},{"department":"ESCUINTLA","municipality":"MASAGUA","town":"SAN MIGUEL LAS FLORES","bda":"HORARIO AM"},{"department":"ESCUINTLA","municipality":"MASAGUA","town":"EL JUTE","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"MASAGUA","town":"LÍNEA 7 Y 8 CUYUTA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"MASAGUA","town":"COLONIA / ALDEA EL MILAGRO","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"MASAGUA","town":"ALDEA LINARES","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"MASAGUA","town":"OBERO","bda":"HORARIO AM"},{"department":"ESCUINTLA","municipality":"MASAGUA","town":"BUENA FE","bda":"HABILITADO EN HORARIO AM SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"ESCUINTLA","municipality":"SAN VICENTE PACAYA","town":"BEJUCAL","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"SAN VICENTE PACAYA","town":"LA FERROCARRILERA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"PALÍN","town":"LA PERIQUERA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"PALÍN","town":"MARIA MATOS","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"CASCADA 1","bda":"HORARIO AM"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"CASCADA 3","bda":"HORARIO AM"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"SAN CARLOS CANADÁ","bda":"HABILITADO EN HORARIO AM SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"ESCUINTLA","municipality":"ESCUINTLA","town":"SAN GABRIEL","bda":"HABILITADO EN HORARIO AM SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"JUTIAPA","municipality":"ATESCATEMPA","town":"EL NARANJO","bda":"HABILITADO"},{"department":"JUTIAPA","municipality":"ATESCATEMPA","town":"HORCONES","bda":"HABILITADO"},{"department":"JUTIAPA","municipality":"COMAPA","town":"CARRIZO","bda":"HORARIO AM"},{"department":"JUTIAPA","municipality":"COMAPA","town":"LOS JIMENEZ","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"COMAPA","town":"EL JOCOTE","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"COMAPA","town":"IXCANAL 1","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"COMAPA","town":"IXCANAL 2","bda":"HORARIO AM"},{"department":"JUTIAPA","municipality":"COMAPA","town":"ANONITO","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"COMAPA","town":"APANTEN","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"JUTIAPA","town":"IXTACAPA","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"JUTIAPA","town":"ANIMAS LOMAS","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"JUTIAPA","town":"VELAZQUEZ","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"JUTIAPA","town":"ALDEA POTRERO GRANDE","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"JUTIAPA","town":"ALDEA EL COYOL","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"JUTIAPA","town":"ALDEA CHINAMAS","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"JUTIAPA","town":"ALDEA ARRAYANAS","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"JUTIAPA","town":"ALDEA EL CUJE LAS PILAS","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"YUPILTEPEQUE","town":"ALDEA EL LLANO","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"JUTIAPA","town":"ALDEA LA VEGA AL RUTA 23","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"JUTIAPA","town":"ALDEA EL MARILLO","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"JUTIAPA","town":"ALDEA EL DURAZNO","bda":"HABILITADO HASTA LAS 2:00 PM"},{"department":"JUTIAPA","municipality":"JUTIAPA","town":"ALDEA VALENCIA","bda":"HABILITADO HASTA LAS 2:00 PM"},{"department":"JUTIAPA","municipality":"JUTIAPA","town":"ALDEA LA CEBITA","bda":"HABILITADO HASTA LAS 2:00 PM"},{"department":"JUTIAPA","municipality":"JUTIAPA","town":"LA PEÑA","bda":"HABILITADO HASTA LAS 2:00 PM"},{"department":"JUTIAPA","municipality":"JUTIAPA","town":"MARIAS MONTAÑAS","bda":"HABILITADO HASTA LAS 2:00 PM"},{"department":"JUTIAPA","municipality":"JUTIAPA","town":"CASERIO LAGUNILLA","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"QUEZADA","town":"SAN FERNANDO","bda":"HABILITADO SOLO CENTRO"},{"department":"JUTIAPA","municipality":"SAN JOSÉ ACATEMPA","town":"LLANO GRANDE","bda":"HABILITADO SOLO CENTRO"},{"department":"JUTIAPA","municipality":"SAN JOSÉ ACATEMPA","town":"TUNILLAS","bda":"HABILITADO SOLO CENTRO"},{"department":"JUTIAPA","municipality":"SAN JOSÉ ACATEMPA","town":"EL CARPINTERO","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"SANTA CATARINA MITA","town":"SANTA ROSITA","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"SANTA CATARINA MITA","town":"LOS ZORRILLOS","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"SANTA CATARINA MITA","town":"ZACUAPA","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"YUPILTEPEQUE","town":"LA PERLA RUTA 23","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"YUPILTEPEQUE","town":"PUEBLO VIEJO","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"ZAPOTITLÁN","town":"LA CEIBITA","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"ZAPOTITLÁN","town":"PAPATURRO","bda":"BLOQUEADO"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"AYARZA","bda":"HABILITADO HASTA LAS 2:00 PM"},{"department":"SANTA ROSA","municipality":"CASILLAS","town":"CRUZITAS","bda":"HABILITADO HASTA LAS 2:00 PM"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"EL QUEQUESQUE","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"BETHANIA","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"SAN ISIDRO","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"EL NANZAL","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"SAN ANDES","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"LAS LOMAS","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"EL SACAMIL","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"BARRANCA HONDA","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"SAN ANTONIO MIRAMAR","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"MOYUTA","town":"PALOS ABRAZADOS","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"JALPATAGUA","town":"EL MARILLO","bda":"BLOQUEADO"},{"department":"JUTIAPA","municipality":"ATESCATEMPA","town":"ALDEA SAN CRISTÓBAL FRONTERA","bda":"HABILITADO"},{"department":"JUTIAPA","municipality":"ATESCATEMPA","town":"ATESCATEMPA","bda":"HABILITADO"},{"department":"JUTIAPA","municipality":"ATESCATEMPA","town":"ALDEA CONTEPEQUE","bda":"HABILITADO"},{"department":"JUTIAPA","municipality":"JEREZ","town":"ALDEA ESMERALDA","bda":"HABILITADO"},{"department":"JUTIAPA","municipality":"JEREZ","town":"JEREZ","bda":"HABILITADO"},{"department":"JUTIAPA","municipality":"ASUNCIÓN MITA","town":"ALDEA VALLE NUEVO","bda":"HABILITADO"},{"department":"JUTIAPA","municipality":"ASUNCIÓN MITA","town":"ALDEA LOS AMATES","bda":"HABILITADO"},{"department":"JUTIAPA","municipality":"ASUNCIÓN MITA","town":"ALDEA SAN MIGUELITO","bda":"HABILITADO"},{"department":"JUTIAPA","municipality":"ASUNCIÓN MITA","town":"ALDEA SAN RAFAEL","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"MASAGUA","town":"BARRIO EL LIMON","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"PUERTO SAN JOSÉ","town":"NAZARETH","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"PUERTO SAN JOSÉ","town":"CASCADA 1","bda":"HORARIO AM"},{"department":"ESCUINTLA","municipality":"PUERTO SAN JOSÉ","town":"CASCADA 3","bda":"HORARIO AM"},{"department":"ESCUINTLA","municipality":"PUERTO SAN JOSÉ","town":"ALDEA LA GUARDIANÍA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"PUERTO SAN JOSÉ","town":"14 DE FEBRERO","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"PUERTO SAN JOSÉ","town":"COLONIA ARÉVALO","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"PUERTO SAN JOSÉ","town":"COLONIA LA ARENERA","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"SAN JUAN SACATEPÉQUEZ","town":"LAS MARGARITAS V","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"SAN JUAN SACATEPÉQUEZ","town":"LAS MARGARITAS VI","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"SAN JUAN SACATEPÉQUEZ","town":"LAS VISTAS","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"SAN JUAN SACATEPÉQUEZ","town":"SAN JUAN PANORAMA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"SAN JUAN SACATEPÉQUEZ","town":"CIUDAD GÓTICA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"SAN JUAN SACATEPÉQUEZ","town":"LA LADRILLERA LO DE CARRANZA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"SAN JUAN SACATEPÉQUEZ","town":"LINDA VISTA 3","bda":"SOLO CALLES PRINCIPALES NO APLICAN CALLEJONES"},{"department":"SACATEPÉQUEZ","municipality":"SUMPANGO","town":"ALDEA REGALITO DE DIOS","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"LA DEMOCRACIA","town":"COLONIA LA PROMESA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"LA DEMOCRACIA","town":"CUNCUN","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"LA DEMOCRACIA","town":"LAS DELICIAS","bda":"HABILITADO AM"},{"department":"ESCUINTLA","municipality":"LA DEMOCRACIA","town":"VELASQUITOS","bda":"HABILITADO AM"},{"department":"ESCUINTLA","municipality":"LA DEMOCRACIA","town":"FINCA VELASQUEZ","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"LA GOMERA","town":"CIPRECITOS","bda":"HABILITADO AM"},{"department":"ESCUINTLA","municipality":"LA GOMERA","town":"LOS CHATOS","bda":"HABILITADO AM"},{"department":"ESCUINTLA","municipality":"LA GOMERA","town":"EL CONGO","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"LA GOMERA","town":"EL TERRERO","bda":"HABILITADO SOLO CASCO URBANO EN HORARIO AM"},{"department":"ESCUINTLA","municipality":"LA GOMERA","town":"LA PROSPERIDAD","bda":"HABILITADO AM"},{"department":"ESCUINTLA","municipality":"LA GOMERA","town":"PARCELAMIENTO EL SILENCIO","bda":"HABILITADO AM"},{"department":"ESCUINTLA","municipality":"LA GOMERA","town":"PARCELAMIENTO LAS CRUCES","bda":"HABILITADO AM"},{"department":"ESCUINTLA","municipality":"LA GOMERA","town":"CERRO COLORADO","bda":"HABILITADO AM"},{"department":"ESCUINTLA","municipality":"SANTA LUCIA COTZ","town":"ALDEA XAYA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"SANTA LUCIA COTZ","town":"CARRIZALES","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"SANTA LUCIA COTZ","town":"EL CAJÓN","bda":"HABILITADO AM"},{"department":"ESCUINTLA","municipality":"SANTA LUCIA COTZ","town":"SAN JUDAS","bda":"HABILITADO AM"},{"department":"ESCUINTLA","municipality":"SANTA LUCIA COTZ","town":"LA BOLSA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"SANTA LUCIA COTZ","town":"8 DE FEBRERO","bda":"HABILITADO AM"},{"department":"ESCUINTLA","municipality":"SANTA LUCIA COTZ","town":"LA ESTACION","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"SANTA LUCIA COTZ","town":"LOTIFICACIÓN EL TRIUNFO","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"SANTA LUCIA COTZ","town":"GETSEMANÍ","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"SANTA LUCIA COTZ","town":"NUEVO AMANECER","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"SANTA LUCIA COTZ","town":"FINCA LAS MORENAS","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"SANTA LUCIA COTZ","town":"SECTOR AGÜERO","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"SANTA LUCIA COTZ","town":"BETHANIA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"SANTA LUCIA COTZ","town":"LA CUARENTA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"SANTA LUCIA COTZ","town":"EL BARCO","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"SANTA LUCIA COTZ","town":"LA BUGA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"SANTA LUCIA COTZ","town":"ALAMEDAS","bda":"HABILITADO AM"},{"department":"ESCUINTLA","municipality":"SIQUINALA","town":"LAS PALMAS","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"SIQUINALA","town":"EL NÍSPERO","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"SIQUINALA","town":"LUCERNA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"SIQUINALA","town":"LA LADRILLERA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"SIPACATE","town":"SIPACATE CABECERA MUNICIPAL","bda":"HABILITADO PLAYA LA EMPALIZADA, NO APLICAN AREAS QUE SE DEBA CRUZAR EN LANCHA O FERRI."},{"department":"ESCUINTLA","municipality":"SIPACATE","town":"SIPACATE","bda":"HABILITADO EL PAREDÓN, NO APLICAN AREAS QUE SE DEBA CRUZAR EN LANCHA O FERRI."},{"department":"CHIMALTENANGO","municipality":"SAN PEDRO YEPOCAPA","town":"CANTON QUISACHÉ","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"SANTA LUCÍA COTZUMALGUAPA","town":"BUENOS AIRES","bda":"HABILITADO AM"},{"department":"ESCUINTLA","municipality":"SANTA LUCÍA COTZUMALGUAPA","town":"SAN PEDRITO","bda":"HABILITADO AM"},{"department":"ESCUINTLA","municipality":"SANTA LUCÍA COTZUMALGUAPA","town":"EL PALMAR 1","bda":"HABILITADO AM"},{"department":"ESCUINTLA","municipality":"SANTA LUCÍA COTZUMALGUAPA","town":"EL PALMAR 2","bda":"HABILITADO AM"},{"department":"ESCUINTLA","municipality":"SANTA LUCÍA COTZUMALGUAPA","town":"LAS JOYAS","bda":"HABILITADO AM"},{"department":"CHIMALTENANGO","municipality":"SAN PEDRO YEPOCAPA","town":"SAN PEDRO YEPOCAPA","bda":"HABILITADO AM"},{"department":"CHIMALTENANGO","municipality":"SAN PEDRO YEPOCAPA","town":"MONTELLANO","bda":"BLOQUEADO"},{"department":"CHIMALTENANGO","municipality":"SAN PEDRO YEPOCAPA","town":"LA CRUZ","bda":"BLOQUEADO"},{"department":"CHIMALTENANGO","municipality":"SAN PEDRO YEPOCAPA","town":"SANTA SOFIA","bda":"BLOQUEADO"},{"department":"CHIMALTENANGO","municipality":"SAN PEDRO YEPOCAPA","town":"EL PORVENIR","bda":"BLOQUEADO"},{"department":"CHIMALTENANGO","municipality":"SAN PEDRO YEPOCAPA","town":"PANIMICHÉ","bda":"BLOQUEADO"},{"department":"CHIMALTENANGO","municipality":"SAN PEDRO YEPOCAPA","town":"SAN RAFAEL SUMATAN","bda":"BLOQUEADO"},{"department":"CHIMALTENANGO","municipality":"SAN PEDRO YEPOCAPA","town":"CASERÍOS DE INGENIO PANTALEON","bda":"BLOQUEADO"},{"department":"CHIMALTENANGO","municipality":"SAN PEDRO YEPOCAPA","town":"ESTRELLITA","bda":"BLOQUEADO"},{"department":"CHIMALTENANGO","municipality":"SAN PEDRO YEPOCAPA","town":"MORELIA","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"PATULUL","town":"COLONIA LAS MARIAS","bda":"HABILITADO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"PATULUL","town":"ALDEA SANTA LUISIANA","bda":"HABILITADO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"PATULUL","town":"COLONIA LA ESPERANZA 1","bda":"HABILITADO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"PATULUL","town":"COLONIA LA ESPERANZA 2","bda":"HABILITADO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"PATULUL","town":"FINCA SAN JULIÁN","bda":"HABILITADO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTA BARBARA","town":"EL ESFUERZO","bda":"HABILITADO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTA BARBARA","town":"ALDEA LAS ILUSIONES","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTA BARBARA","town":"ALDEA GUAYABAL","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTA BARBARA","town":"ALDEA EL TESORO","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTA BARBARA","town":"FINCA MOCA","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTA BARBARA","town":"ALDEA SANTA ADELAIDA","bda":"HABILITADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTA BARBARA","town":"ALDEA ZONA MIRAMAR","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTA BARBARA","town":"ALDEA SANTA ISABEL","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTA BARBARA","town":"ALDEA SAN JUAN LAS MARGARITAS","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTA BARBARA","town":"CINCO DE ABRIL","bda":"HABILITADO"},{"department":"CHIMALTENANGO","municipality":"SAN MIGUEL POCHUTA","town":"SAN MIGUEL POCHUTA","bda":"HABILITADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTA BÁRBARA","town":"LAS VICTORIAS","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTA BÁRBARA","town":"NUEVA ESPERANZA","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTA BÁRBARA","town":"SAN ANTONIO PAJALES","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"ALDEA MONTE GLORIA","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"PAMPAS LAS FLORES","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"TROCHA 1 O LA FAJA","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"ALDEA MOGOLLON ALREDEDORES","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"ALDEA EL MORA","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"ALDEA SANTA ANA MIXTAN","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"ALDEA JABALÍ","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"ALDEA BRISAS DEL MAR","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"ALDEA EL NOVILLERO","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"ALDEA UJUXTE","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"ALDEA LA SABANA","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"ALDEA COSTA SUR","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"ALDEA CANOÍTAS","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"ALDEA SANTA ODILIA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"ALDEA CEIBA AMELIA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"ALDEA CHIQUE","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"ALDEA COLLOLATE","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"ALDEA EL CHARRO","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"ALDEA EL COCO","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCION","town":"ALDEA ISLA CHICAL","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"NUEVA CONCEPCIÓN","town":"TROCHA 11 A LA 14","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"COLONIA LA PONDEROSA","bda":"HORARIO AM"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"CHAMPAS PINULA","bda":"HORARIO AM"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"LAS BORDAS BARRILES","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"SHALON","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"JUAN JOSÉ","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"COLONIA EL CHORIZO","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"COLONIA 17 DE ENERO","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"COLONIA BENDICIÓN","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"COLONIA JUSTO MOLINA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"COLONIA 25 DE SEPTIEMBRE","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"CAMINO ALDEA MORAZÁN","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"LAS BORDAS BARRILES","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"JUAN JOSÉ","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"PARCELAMIENTO EL ARISCO","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"COLONIA SHALOM","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"COLONIA EL CHORIZO O 17 DE ENERO","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"COLONIA JUSTO MOLINA O 25 DE SEPTIEMBRE","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"COLONIA LA PONDEROSA 1 ZONA 4","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"COMUNIDAD CEIBA HUECA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"CANOGUITAS","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"LA SIERRA","bda":"HABILITADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"ALDEA MORAZÁN","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"CAMINO A ALDEA MORAZÁN","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"FINCA PALO BLANCO","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"FINCA LA CEIBA","bda":"BLOQUEADO"},{"department":"ESCUINTLA","municipality":"TIQUISATE","town":"FINCA PRIMAVERA","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTA BÁRBARA","town":"EL ESFUERZO","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTA BÁRBARA","town":"GUAYABAL","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTA BÁRBARA","town":"LAS ILUSIONES","bda":"HABILITADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTA BÁRBARA","town":"LAS VICTORIAS","bda":"HABILITADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTA BÁRBARA","town":"SANTA ADELAIDA","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"RIO BRAVO","town":"COLONIA LAS VICTORIAS","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"RIO BRAVO","town":"GUATALON ALREDEDORES","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"RIO BRAVO","town":"SANTA ELENA 1","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"RIO BRAVO","town":"SANTA ELENA 2","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"RIO BRAVO","town":"ALDEA SANTA ELENA","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"RIO BRAVO","town":"ALDEA LAS FLORES","bda":"HABILITADO"},{"department":"SUCHITEPÉQUEZ","municipality":"RIO BRAVO","town":"ALDEA EL TRANSITO","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"RIO BRAVO","town":"ALDEA LA CAMPESINA","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"RIO BRAVO","town":"ALDEA EL RECUERDO","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"RIO BRAVO","town":"ALDEA SAN BASILIO","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"RIO BRAVO","town":"ALDEA CANDELARIA","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO","town":"CONRADO DE LA CRUZ","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO","town":"ALDEA BELEN","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO","town":"ALDEA EL COPADO","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO","town":"ALDEA EL COPADITO","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO","town":"SANTA LUCIA","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO","town":"EL COPADO 1","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO","town":"EL COPADO 2","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO","town":"ALDEA MONTE GLORIA","bda":"HABILITADO"},{"department":"TOTONICAPÁN","municipality":"TOTONICAPÁN","town":"CHIMENTE","bda":"BLOQUEADO"},{"department":"TOTONICAPÁN","municipality":"TOTONICAPÁN","town":"CHUIPACHEC","bda":"BLOQUEADO"},{"department":"TOTONICAPÁN","municipality":"TOTONICAPÁN","town":"PACHOC","bda":"BLOQUEADO"},{"department":"TOTONICAPÁN","municipality":"TOTONICAPÁN","town":"PAMACTZUL","bda":"BLOQUEADO"},{"department":"TOTONICAPÁN","municipality":"TOTONICAPÁN","town":"TZANIXNAM","bda":"BLOQUEADO"},{"department":"TOTONICAPÁN","municipality":"MOMOSTENANGO","town":"RACHOQUEL","bda":"BLOQUEADO"},{"department":"TOTONICAPÁN","municipality":"MOMOSTENANGO","town":"JUTACAJ","bda":"BLOQUEADO"},{"department":"TOTONICAPÁN","municipality":"MOMOSTENANGO","town":"SAN LUIS","bda":"BLOQUEADO"},{"department":"TOTONICAPÁN","municipality":"MOMOSTENANGO","town":"SAN JOSÉ SEGUILA","bda":"BLOQUEADO"},{"department":"TOTONICAPÁN","municipality":"MOMOSTENANGO","town":"PANCA","bda":"BLOQUEADO"},{"department":"TOTONICAPÁN","municipality":"SANTA LUCIA LA REFORMA","town":"SAN LUIS Y SAN JOSÉ SEGUILA","bda":"BLOQUEADO"},{"department":"TOTONICAPÁN","municipality":"SANTA MARIA CHIQUIMULA","town":"SANTA MARIA CHIQUIMULA","bda":"BLOQUEADO, SE ATIENDEN ÚNICAMENTE CLIENTES Y EXCLIENTES"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"SACPULUB","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"XABIYAGUACH","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"CHUNIMA","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"MACTZUL 2 Y 4","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"QUIEJEL","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"XECALIBAL","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"CHONTANA","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"CHUCOJOM","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"PAJULIBOY","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"LA CAMA 1 Y 2","bda":"HABILITADO"},{"department":"CHIMALTENANGO","municipality":"CHIMALTENANGO","town":"SOCOBAL SECTOR LAS ANTENAS","bda":"BLOQUEADO"},{"department":"CHIMALTENANGO","municipality":"CHIMALTENANGO","town":"SOCOBAL","bda":"BLOQUEO PARCIAL (Habilitar calle hacia Colonia La Joyita y la joyita , e incluir hasta la 12 calle de la iglesia monte de santidad que esta sobre ese mismo sector de la Joyita.)"},{"department":"CHIMALTENANGO","municipality":"CHIMALTENANGO","town":"LAS ABEJAS","bda":"BLOQUEADO"},{"department":"CHIMALTENANGO","municipality":"CHIMALTENANGO","town":"SAN JACINTO","bda":"BLOQUEADO"},{"department":"CHIMALTENANGO","municipality":"CHIMALTENANGO","town":"TONAJUYU","bda":"BLOQUEADO"},{"department":"CHIMALTENANGO","municipality":"SANTA APOLONIA","town":"XETZAC","bda":"HABILITADO"},{"department":"CHIMALTENANGO","municipality":"SANTA APOLONIA","town":"SANTA APOLONIA","bda":"HABILITADO"},{"department":"CHIMALTENANGO","municipality":"CHIMALTENANGO","town":"COLONIA CARLOS RAMOS","bda":"BLOQUEADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"PARRAXTUT","bda":"HORARIO AM"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"EL JOCOTE","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"EL PAJARITO","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"SALQUIL","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"CHUPACBALAM","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"TURBALYÁ","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"CHACAYÁ","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"CHUPACAY","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"XECATOLOJ","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"CHIBUC","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"EL TESORO","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"CERRO NEGRO","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"EL LLANO GRANDE","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"CHUCANAC","bda":"BLOQUEADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"SALINAS","bda":"BLOQUEADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"MAGDALENA / MAGDALENA LA ABUNDANCIA","bda":"HORARIO AM"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"GUANTAJAU","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"CHIMUXIQUÍN","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"CHUMULCHACÁN","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"TZANABAJ","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"EL NARANJO","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"PASACUL","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"XETABAL","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"CHIRRELLE","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"SAN SEBASTIÁN","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"SICHUJIL","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"XOLJUYUP","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"CUESTA DEL ÁGUILA","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"CHUCHUM","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"PACOXOY","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"PATZAJEL","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"XETZAJEL","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"XOLCHÚN","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"LA MONTAÑA","bda":"HORARIO AM"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"PACHÉ","bda":"BLOQUEADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"PATZÁN","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"TIERRA COLORADA","bda":"HORARIO AM"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"XEQUIAC","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"CAJUYUP","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"CHAOJ","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"PACAGÜEX","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"TZANPOCLAJ","bda":"HABILITADO"},{"department":"CHIMALTENANGO","municipality":"ACATENANGO","town":"PAJALES 1 Y 2","bda":"BLOQUEADO"},{"department":"QUICHÉ","municipality":"CHICHICASTENANGO","town":"LACAMA 1 Y 2","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"PATZITE","town":"CHUICOJONOP","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN ANTONIO ILOTENANGO","town":"TZANCAOJIB","bda":"BLOQUEADO"},{"department":"QUICHÉ","municipality":"SAN ANTONIO ILOTENANGO","town":"CHATIAN","bda":"BLOQUEADO"},{"department":"QUICHÉ","municipality":"SAN ANTONIO ILOTENANGO","town":"SAN ANTONIO ILOTENANGO","bda":"HABILITADO SOLO CENTRO DESDE LA ZONA 1 A LA 6 *ALDEAS ALEDAÑAS BLOQUEADAS *"},{"department":"QUICHÉ","municipality":"SAN ANTONIO ILOTENANGO","town":"CANAMIXTOJ","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN ANTONIO ILOTENANGO","town":"CHIAJ","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN ANTONIO ILOTENANGO","town":"CHOTACAJ","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN ANTONIO ILOTENANGO","town":"SACXAC","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN ANTONIO ILOTENANGO","town":"CHUICACA","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN ANTONIO ILOTENANGO","town":"CANAMIZTOJ","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN ANTONIO ILOTENANGO","town":"CHICHO","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN ANTONIO ILOTENANGO","town":"CHUSICA","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN ANTONIO ILOTENANGO","town":"PATZALA","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN ANTONIO ILOTENANGO","town":"PATULUP","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN ANTONIO ILOTENANGO","town":"XEBAGUIT","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN ANTONIO ILOTENANGO","town":"CHIPACBCLTENA","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN ANTONIO ILOTENANGO","town":"TZACAGUIP","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN ANTONIO ILOTENANGO","town":"SANTA MARIA CHIQUIMULA","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN PEDRO JOCOPILAS","town":"LA MONTAÑA","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN PEDRO JOCOPILAS","town":"LAS TUNAS","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN PEDRO JOCOPILAS","town":"PATZOJOM 1 Y 2","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN PEDRO JOCOPILAS","town":"LA ESTAZUELA","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN PEDRO JOCOPILAS","town":"CAMITANCILLO","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN PEDRO JOCOPILAS","town":"SANTATABAL 1 Y 2","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SANTA CRUZ DEL QUICHE","town":"CHUZCHE","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SANTA CRUZ DEL QUICHE","town":"IXCOMAL","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SANTA CRUZ DEL QUICHE","town":"JORONJA","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SANTA CRUZ DEL QUICHE","town":"LOS TZOC","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SANTA CRUZ DEL QUICHE","town":"CHOYOMCHE","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SANTA CRUZ DEL QUICHE","town":"LOS CERITOS","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SANTA CRUZ DEL QUICHE","town":"CHOCAMAN","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SANTA CRUZ DEL QUICHE","town":"CHUJUYUB","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SANTA CRUZ DEL QUICHE","town":"CHICABRACAM","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"CANILLÁ","town":"CANILLÁ","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"JOYABAJ","town":"OCÓS","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"JOYABAJ","town":"LAS TRES CRUCES","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"JOYABAJ","town":"PATZÁN","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"JOYABAJ","town":"PATIO DE BOLAS","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"JOYABAJ","town":"REJILLERO","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"JOYABAJ","town":"TZALAMÁ","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"JOYABAJ","town":"TZANCHURA","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"JOYABAJ","town":"SAJCUÍN","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"JOYABAJ","town":"CHUXIL","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"JOYABAJ","town":"SALIJ","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"JOYABAJ","town":"LOS MAGUEYES","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"JOYABAJ","town":"CHOTAJ","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"JOYABAJ","town":"CHUCHUCUY","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"JOYABAJ","town":"CHUIJUL","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"JOYABAJ","town":"CHUITZAJ","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"JOYABAJ","town":"EL PORTUGUEZ","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SAN BARTOLOME JOCOTENANGO","town":"SAN BARTOLOMÉ JOCOTENANGO","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"CASCO URBANO DE RIO BLANCO","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"CASCO URBANO DE TZUNUNUL","bda":"HABILITADO"},{"department":"QUICHÉ","municipality":"SACAPULAS","town":"CASCO URBANO DE RANCHO DE TEJA","bda":"HABILITADO"},{"department":"CHIMALTENANGO","municipality":"CHIMALTENANGO","town":"SOCOBAL","bda":"BLOQUEO PARCIAL (Habilitado calles principales (Bloqueando Callejones))"},{"department":"CHIMALTENANGO","municipality":"SAN PEDRO YEPOCAPA","town":"COLONIA MAYA","bda":"BLOQUEADO"},{"department":"QUICHÉ","municipality":"USPANTÁN","town":"UNILLA PACALÁ","bda":"BLOQUEADO"},{"department":"QUICHÉ","municipality":"USPANTÁN","town":"SANTA RITA","bda":"BLOQUEADO"},{"department":"QUICHÉ","municipality":"USPANTÁN","town":"EL VERGEL","bda":"BLOQUEADO"},{"department":"QUICHÉ","municipality":"USPANTÁN","town":"CASERÍO VALDIO VERGEL y/o VERGEL NUEVO","bda":"BLOQUEADO"},{"department":"QUICHÉ","municipality":"USPANTÁN","town":"ALDEA EL VERGEL CHIMAL","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"COBÁN","town":"ALDEA CHAMÁ GRANDE","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"SHUSHO ARRIBA","bda":"HABILITADO AM"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"EL CARRIZAL","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"EL DURAZNO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"EL LIMAR","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"GUAYABILLAS","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"LA PUENTE","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"LAS TABLAS","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"LIMAR","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"MONJON","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"PLAN DEL GUINEO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"RINCON DE SANTA BARBARA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"LOS PELIPES","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"GUIOR","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"SAN MIGUEL","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"SAN ANTONIO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"LAGUNETAS","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"PUERTA DE LA MONTAÑA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"TABLÓN DEL OCOTAL","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"LA ESPERANZA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"SILLÓN ARRIBA, SILLÓN ABAJO, LOS VIDAL Y POTRERIOS","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"HACIENDA EL SANTO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"POTRERIOS","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"EL MAGUEYAL","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"TACÓ ARRIBA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"EL POSHTE","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"EL PATO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"LA CATOCHA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"MATAZANO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"EL SAUCE","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"EL BARRIAL","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"EL PALMAR","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"EL CONACASTE","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"EL GUAYABO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"PINALITO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"MARAXCO","bda":"HABILITADO AM"},{"department":"CHIQUIMULA","municipality":"SAN JACINTO","town":"LAS LOMAS, LOMAS ARRIBA Y LOMAS ABAJO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JACINTO","town":"TIZUBIN","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JACINTO","town":"AGUA ZARCA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JACINTO","town":"CIRACIL","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JACINTO","town":"EL ZAPOTE","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JACINTO","town":"DOLORES","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JACINTO","town":"QUEBRADA SAN NICOLAS","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JACINTO","town":"PUEBLO NUEVO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JACINTO","town":"SANTA CRUZ","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JACINTO","town":"SECTOR LOS HERNANDEZ","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JOSÉ LA ARADA","town":"EL CHUCTE","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JOSÉ LA ARADA","town":"CERRO DE CAL","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JOSÉ LA ARADA","town":"EL RODEO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JOSÉ LA ARADA","town":"EL CHILAR","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JOSÉ LA ARADA","town":"GRANADILLAS","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JOSÉ LA ARADA","town":"EL TAMBOR","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JUAN ERMITA","town":"SAN ANTONIO LAJAS","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JUAN ERMITA","town":"CHISPAN JARAL","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JUAN ERMITA","town":"QUEQUEZQUE","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JUAN ERMITA","town":"MINAS ABAJO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JUAN ERMITA","town":"MINAS ARRIBA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JUAN ERMITA","town":"PEÑASCO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JUAN ERMITA","town":"EL SARZAL","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JUAN ERMITA","town":"LA CEIBA Y LA CEIBITA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JUAN ERMITA","town":"LOS ENCUENTROS","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JUAN ERMITA","town":"CHURISCHAN","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JUAN ERMITA","town":"EL CARRIZAL","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JUAN ERMITA","town":"RIO ARRIBA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JUAN ERMITA","town":"TASHARJA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"SAN JUAN ERMITA","town":"TAXARJA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"COLONIA 14 DE SEPTIEMBRE","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"ALDEA SANTA BARBARA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CHIQUIMULA","town":"ALDEA SANTA BARBARA/BARRIO EL YAJAL","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"SHALAGUA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"EL GUAYABO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"TESORO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"USHÁ","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"USHURAJÁ","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"TIERRA BLANCA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"CAÑON DE TISIPE","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"ALDEA PAJCO","bda":"HABILITADO AM"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"PLAN LA LIMA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"EL ROBLARCITO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"EL VOLCÁN","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"NEAREAR","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"PASHAPA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"CAULOTES","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"PORTEZUELO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"EL RODEO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"PLAN DEL BORDO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"MARIMBA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"CHAGUITON","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"CAJÓN DEL RIO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"DESPOBLADO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"CASERIO EL HATO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"ALDEA GUIOR","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"ALDEA MOROLA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"ALDEA SOTOCO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"CASERIO CARRIZALITO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"DOS QUEBRADAS","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"LIMON","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"MOROLA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"SOCOTOCO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"TACHOCHE","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"TISAMARTE","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"TULAR","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"CAMOTÁN","town":"ALDEA TAPUAN","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"INGENIERO GUARAQUICHE","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"ALDEA OQUEN","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"ALDEA TAPUAN","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"CASERIO EL ESPINAL","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"ALDEA MATAZANO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"CASERIO SUCHIQUER","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"ALDEA EL AMATILLO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"ALDEA PELILLO NEGRO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"ENCUENTRO GUARAQUICHE","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"ALDEA AGUAZARCA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"CASERIO LOS HERNANDEZ","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"TUNUCO ABAJO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"TUNUCO ARRIBA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"PLAN DE LA ARADA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"TESORO ARRIBA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"ALDEA CANAPARA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"EL NARANJO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"EL NANCE","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"GUARERUCHE","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"LA ARADA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"LA MINA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"OCUMBLA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"OREGANO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"PACREN","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"PIEDRA PARADA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"POTRERO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"QUEBRADA SECA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"RODEITO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"TALQUEZAL","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"JOCOTÁN","town":"TONTOLES","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"IPALA","town":"EL JUTE","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"SELICH LOTE 13","bda":"HABILITADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"PATAXTE","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"BOCA ANCHA","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"MANGUITO","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"LOS ÁNGELES PENCALÁ","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"SEMUY I","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"SEMUY II","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"COLONIA SANTIAGUITO","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"CHAPIN ARRIBA","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"CHAPIN ABAJO","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"GUARITAS","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"CHINEBAL","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"RIO SAUCE LOTE 12","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"EL ESTOR","town":"SEMANZAN","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"CHINACHABILCOCH","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"EL ESTOR","town":"QATA TOMASA/INVASIÓN","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"LA UNIÓN","bda":"HABILITADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"3 QUEBRADAS","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"RUBEL HU","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"SAQCHAHILA","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"CADENA SEMUC","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"SEMUC","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"SANTA MARIA SEMUC","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"EL QUETZAL","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"RUBEL PEC ABAJO","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"RUBEL PEC ARRIBA","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"SEXAN LOTE","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"EL ESTOR","town":"SEMUY LOTE 14","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"EL ESTOR","town":"SANTO DOMINGO LOTE 10","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"EL ESTOR","town":"EL BONGO","bda":"HORARIO AM HASTA LAS 14:00 PM"},{"department":"IZABAL","municipality":"EL ESTOR","town":"NIMLANBENQUE","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"EL ESTOR","town":"SEACACAR","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"EL ESTOR","town":"MARCAJAM","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"EL ESTOR","town":"CHINABENQUE","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"EL ESTOR","town":"CERRITOS","bda":"HABILITADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"BARRIO NUEVO","bda":"HABILITADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"SINAI","bda":"HABILITADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"SAPOTILLO","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"EL ESTOR","town":"RIO ZARCO","bda":"HABILITADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"SAUCE","bda":"HABILITADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"CHUPOM","bda":"HABILITADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"INVASIÓN SETAL","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"EL ESTOR","town":"BARRIO RIO VIVO","bda":"HORARIO AM"},{"department":"CHIQUIMULA","municipality":"ESQUIPULAS","town":"PLAN DE LA ARADA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"ESQUIPULAS","town":"LAS TORERAS","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"ESQUIPULAS","town":"EL OLVIDO","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"ESQUIPULAS","town":"EL SALITRE","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"ESQUIPULAS","town":"LAS SOPAS","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"ESQUIPULAS","town":"ALDEA VALLE DE JESUS","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"ESQUIPULAS","town":"ALDEA SAN ISIDRO","bda":"HABILITADO AM"},{"department":"CHIQUIMULA","municipality":"ESQUIPULAS","town":"ALDEA EL CARRIZAL","bda":"HABILITADO"},{"department":"CHIQUIMULA","municipality":"ESQUIPULAS","town":"LLANO DE LOS TOROS","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"ESQUIPULAS","town":"JOYITAS","bda":"HABILITADO AM"},{"department":"CHIQUIMULA","municipality":"ESQUIPULAS","town":"EL MOJÓN","bda":"HABILITADO AM"},{"department":"CHIQUIMULA","municipality":"ESQUIPULAS","town":"EL RINCON DE LEON","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"ESQUIPULAS","town":"CHIRAMAY","bda":"HABILITADO"},{"department":"CHIQUIMULA","municipality":"ESQUIPULAS","town":"LA RUDA / BELEN","bda":"HABILITADO"},{"department":"CHIQUIMULA","municipality":"OLOPA","town":"PIEDRA DEL AMOLAR","bda":"HABILITADO"},{"department":"CHIQUIMULA","municipality":"OLOPA","town":"PIEDRA DE LA CUMBRE","bda":"HABILITADO"},{"department":"CHIQUIMULA","municipality":"OLOPA","town":"LA CUMBRE","bda":"HABILITADO"},{"department":"CHIQUIMULA","municipality":"OLOPA","town":"LA CUMBRITA","bda":"HABILITADO"},{"department":"CHIQUIMULA","municipality":"OLOPA","town":"LOS VASQUEZ","bda":"HABILITADO"},{"department":"CHIQUIMULA","municipality":"OLOPA","town":"EL RODEO","bda":"HABILITADO"},{"department":"CHIQUIMULA","municipality":"OLOPA","town":"LOS LIRIOS","bda":"HABILITADO"},{"department":"CHIQUIMULA","municipality":"OLOPA","town":"VALLE NUEVO","bda":"HABILITADO"},{"department":"CHIQUIMULA","municipality":"OLOPA","town":"LOS RAIREZ","bda":"HABILITADO"},{"department":"CHIQUIMULA","municipality":"OLOPA","town":"LA RINCONADA","bda":"HABILITADO"},{"department":"CHIQUIMULA","municipality":"OLOPA","town":"CARRETERA ANTIGUA A OLOPA","bda":"HABILITADO"},{"department":"CHIQUIMULA","municipality":"QUEZALTEPEQUE","town":"CHIRAMAY","bda":"HABILITADO"},{"department":"CHIQUIMULA","municipality":"QUEZALTEPEQUE","town":"LA CIDRA (PARAJE)","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"QUEZALTEPEQUE","town":"LA RUDA","bda":"HABILITADO"},{"department":"CHIQUIMULA","municipality":"QUEZALTEPEQUE","town":"LOS PLANES","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"QUEZALTEPEQUE","town":"LA CUMBRE (PARAJE)","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"QUEZALTEPEQUE","town":"AGUA FRIA","bda":"BLOQUEADO"},{"department":"CHIQUIMULA","municipality":"QUEZALTEPEQUE","town":"LA MONTAÑA (PARAJE)","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"MORAZÁN","town":"LA MONTAÑA","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"MORAZÁN","town":"SANTA ANA","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"MORAZÁN","town":"SAN CLEMENTE","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"MORAZÁN","town":"LOS ACHIOTES S.C.","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"MORAZÁN","town":"EL JUTILLO","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"MORAZÁN","town":"SAN JUAN","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"MORAZÁN","town":"CACAO VIEJO","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"MORAZÁN","town":"PAN DEL BARRO","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"MORAZÁN","town":"EL VIJAGUAL","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"MORAZÁN","town":"EL MIRADOR","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"MORAZÁN","town":"GUACAMAYAS","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"MORAZÁN","town":"LOS TABLONES","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"MORAZÁN","town":"EL MORAL","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"MORAZÁN","town":"EL PACAYAL","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"MORAZÁN","town":"LOS PLATANILLOS","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"MORAZÁN","town":"PIEDRAS GRANDES","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"MORAZÁN","town":"CRUZ DE PINO","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"MORAZÁN","town":"SACABASTOS","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"MORAZÁN","town":"EL CIPRESAL","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SAN AGUSTÍN ACASAGUASTLAN","town":"PUERTA DE GOLPE","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SAN AGUSTÍN ACASAGUASTLAN","town":"CHANRALLO","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SAN AGUSTÍN ACASAGUASTLAN","town":"EL CONTE","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SAN AGUSTÍN ACASAGUASTLAN","town":"CUCHILLA DE PAJA","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SAN AGUSTÍN ACASAGUASTLAN","town":"AGUA HIEL ARRIBA","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SAN AGUSTÍN ACASAGUASTLAN","town":"EL CIMIENTO","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SAN AGUSTÍN ACASAGUASTLAN","town":"EL MORRO","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SAN AGUSTÍN ACASAGUASTLAN","town":"LAS ESCALERAS","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SAN AGUSTÍN ACASAGUASTLAN","town":"PIEDRA DE ARCO","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SAN AGUSTÍN ACASAGUASTLAN","town":"TECUIS","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SAN AGUSTÍN ACASAGUASTLAN","town":"CONACASTE","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SAN AGUSTÍN ACASAGUASTLAN","town":"COMAJA","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SAN AGUSTÍN ACASAGUASTLAN","town":"EL NANSAL","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SAN AGUSTÍN ACASAGUASTLAN","town":"LA MONTAÑITA","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SAN CRISTÓBAL ACASAGUASTLAN","town":"SAN LUIS BUENA VISTA","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SAN CRISTÓBAL ACASAGUASTLAN","town":"MONTE VIRGEN","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SAN CRISTÓBAL ACASAGUASTLAN","town":"LA ENCARNACION","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"GUASTATOYA","town":"EL NARANJO","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"GUASTATOYA","town":"EL INFIERNILLO","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"GUASTATOYA","town":"SAN RAFAEL","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"GUASTATOYA","town":"FINCA CRUZ","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"GUASTATOYA","town":"PATACHE","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"GUASTATOYA","town":"ANSAHAGUA","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"GUASTATOYA","town":"SUBINAL","bda":"HABILITADO"},{"department":"JALAPA","municipality":"JALAPA","town":"TALPETATE","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"TALQUEZAL","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"LOMA DE EN MEDIO","bda":"HORARIO AM"},{"department":"JALAPA","municipality":"JALAPA","town":"AZUCENAS","bda":"HORARIO AM"},{"department":"JALAPA","municipality":"JALAPA","town":"MIRAFLORES","bda":"HORARIO AM"},{"department":"JALAPA","municipality":"JALAPA","town":"ALTUPE","bda":"HORARIO AM"},{"department":"JALAPA","municipality":"JALAPA","town":"ORCHOJO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"EL GUAJE","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"LOS LIMARES","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"EL JUTE","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"LOS CEBOLLINES","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"ARAYZAPO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"OJO DE AGUA SAN JOSÉ CARRIZAL","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"LA PUENTE","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"EL TOBON","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"CERRO ALCOBA","bda":"HORARIO AM"},{"department":"JALAPA","municipality":"JALAPA","town":"CARRIZAL GRANDE","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"EL INGENIO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"LA PASTORIA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"SAN MIGUEL MONJON","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"SANTA ELENA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"POTRERO CARRILLO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"ALDEA LLANO DE LA PUERTA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"ALDEA LA VENTURA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"ALDEA SANYUYO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"JALAPA","town":"ALDEAS DESPUES DE SANYUYO","bda":"HORARIO AM"},{"department":"JALAPA","municipality":"JALAPA","town":"SANSIRISAY","bda":"HORARIO AM"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"LAVADEROS","bda":"HORARIO AM"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"MOLINO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"SAN MIGUEL","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"PAJAL","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"ÁNIMAS","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"EL MANZANO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"SAMORORO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"LA SIENIGA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"SANSUPO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"JOYA DEL CEDRO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"JOYAS DEL MORA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"LA ESPERANZA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"LAS BRISAS","bda":"HORARIO AM"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"LAS MESAS","bda":"HORARIO AM"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"EL TERRERO","bda":"HORARIO AM"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"EL DURAZNITO","bda":"HORARIO AM"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"EL ESCOBAL","bda":"HORARIO AM"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"JOYA GALANA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"EL REFUGIO BUENA VISTA","bda":"HORARIO AM"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"BUENA VISTA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"ALDEA EL PAJAL","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"ALDEA GRACIAS A DIOS","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"ALDEA EL AGUACATE","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"MATAQUESCUINTLA","town":"EL BOSQUE BUENA VISTA","bda":"HORARIO AM"},{"department":"JALAPA","municipality":"SAN LUIS JILOTEPEQUE","town":"SAN JOSÉ LAS PILAS","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN LUIS JILOTEPEQUE","town":"ALDEA LOS ÁNGELES","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN LUIS JILOTEPEQUE","town":"ALDEA CHAGÜITON","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN LUIS JILOTEPEQUE","town":"ALDEA EL CAMARÓN","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"FLOR DEL CAFÉ","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"LA CANDELARIA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"RIO BLANCO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"EL NARANJO, LAGUNA SECA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"SAN IGNACIO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"EL ARROLLO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"EL CAHULOTE","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"LAGUNILLA, SANSAYO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"EL CUJITO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"EL MORRITO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"ALDEA NUEVA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"LA MONTAÑITA DE LA VIRGEN","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"BUENA VISTA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"PIEDRAS NEGRA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"LA CEIBA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"POTRERO CARRILLO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"LAS CRUCITAS","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"EL CESTIADERO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"EL AGUAMECATE","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"TOBON","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"GUISILTEPEQUE","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"PITAHAYAS","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"LA PASTORIA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"EL CUAJILOTE","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"RIACHUELO SANTO DOMINGO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"LAS PALMAS EL CHAPARRAL","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"EL MANGUITO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"ALDEA EL ZUNZO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"GUAYABITO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"PLAN DE LA CRUZ","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"EL DURAZNO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"ALDEA LA PUERTA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"ALDEA LAS AGUJITAS","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"ALDEA EL PINALON","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"ALDEA EL CUJITO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"ALDEA EL MAESTRILLO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN PEDRO PINULA","town":"ALDEA YERBABUENA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN CARLOS ALZATATE","town":"PINO ZAPOTON","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN CARLOS ALZATATE","town":"TAPALAPA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN CARLOS ALZATATE","town":"ALDEA BUENA VISTA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN CARLOS ALZATATE","town":"EL ZAPOTE","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN CARLOS ALZATATE","town":"INGENIO DE AYARZA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN CARLOS ALZATATE","town":"EL ASTILLERO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN CARLOS ALZATATE","town":"TIERRA COLORADA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN CARLOS ALZATATE","town":"EL MANZANILLO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN CARLOS ALZATATE","town":"EL RETIRO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN CARLOS ALZATATE","town":"INGENIO FIERRO","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN CARLOS ALZATATE","town":"LA VICENTINA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN CARLOS ALZATATE","town":"LAS FLORES","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN MANUEL CHAPARRÓN","town":"LA PALMILLA","bda":"BLOQUEADO"},{"department":"JALAPA","municipality":"SAN MANUEL CHAPARRÓN","town":"ALDEA LAS ÁNIMAS","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LOS AMATES","town":"EL RICO","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LOS AMATES","town":"LAS VIÑAS","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LOS AMATES","town":"PUENTE DIEZ","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LOS AMATES","town":"CHAPULCO","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LOS AMATES","town":"EL REFUGIO","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LOS AMATES","town":"EL AGUACATE","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LOS AMATES","town":"MANACO","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LOS AMATES","town":"NATALIA","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LOS AMATES","town":"BALANDRA","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LOS AMATES","town":"DAKOTA","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LOS AMATES","town":"NAHOA","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LOS AMATES","town":"SEMINOLA","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LOS AMATES","town":"ALDEA CERRO CHINO","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LOS AMATES","town":"SAN JOSÉ ALSACIA","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LOS AMATES","town":"CASERIOS LIMITE HONDURAS","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"MORALES","town":"BUENA VISTA","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"MORALES","town":"MOJANALES 2","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"MORALES","town":"BACADILLA","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"MORALES","town":"PLAYA DORADA","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"MORALES","town":"MARISCOS","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"MORALES","town":"CAMPO 3","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"MORALES","town":"COCACLES","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"MORALES","town":"TRES PINOS","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"MORALES","town":"ALDEA PEÑITAS","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"MORALES","town":"LOS LAURELES","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"MORALES","town":"RIO FRIO","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"MORALES","town":"MONTAÑA DE VALLE NUEVO","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"MORALES","town":"NUEVA JERUSALEN","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"MORALES","town":"LOTE SECTOR A Y B","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"MORALES","town":"LOS ANGELES","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"MORALES","town":"POZA JOSEFINA","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"MORALES","town":"PLAYA ICACAL","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"IZABAL","town":"LA ESPERANZA","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"MODESTO MENDEZ","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"EL CALVARIO","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"PARACAIDISTA","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"ALDEA SETAL","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"CHOCON","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"COCOLI","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"LAGUNITA EL SALVADOR","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"CAYO QUEMADO","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"BLUE CREEK","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"TAMAGAS CREEK","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"GUITARRAS","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"NUEVA TORTUGAS","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"MONTE ALEGRE","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"EL AGUACATE","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"SANTA CRUZ JIQUITI","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"EL CIMARRONCITO","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"LA ESMERALDA","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"CASTULO CREEK","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"LA CEIBITA","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"NIMLASAHAL","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"CAQUICHOCH","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"CAQUI CREEK","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"CHACALTE","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"SEARRANX","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"SEMANZANA","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"SOSELA","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"SEMABILA","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"SECOYUCTE","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"SEMACHACA","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"SEPEMECH","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"SECAR O SECAXTE","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"4 CAYOS","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"COCOS CREEK","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"CHINACADENAS","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"PUNTA DE COCOLI","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"AERCOCHOCH","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"SEBENQUE","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"ALDEA MONTE CARMELO","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"ALDEA SAN JUAN PACAYAL","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"ALDEA SANTO ROSARIO","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"COMUNIDAD DOS ZAPOTILLOS","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"SUMACHITO","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"NUEVA LAS TORTUGAS","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"TAMAGAS","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"COYOUTE","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"SEMOX","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"SAHILÁ","bda":"HABILITADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"PLAN GRANDE","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"PLAN GRANDE QUEHUEQUE","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"PLAN GRANDE TATIN","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"TATIN","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"LA LAGUNA","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"MIRAMAR","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"LIVINGSTON","town":"BARRA LAMPARA","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"MORALES","town":"RIO NEGRO","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"MORALES","town":"LA CEIBA","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"MORALES","town":"LA CEIBITA","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"MORALES","town":"SAN JOAQUIN","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"MORALES","town":"LAS ANIMAS","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"MORALES","town":"TEPEMECHINES","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"MORALES","town":"LAS JARAS","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"MORALES","town":"EL CAFETALITO","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"AMATES","town":"AGUA CALIENTE","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"AMATES","town":"LA UNION","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"AMATES","town":"LA DEMOCRACIA","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"AMATES","town":"MONTAÑA NAHUA","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"AMATES","town":"LA PALMILLA VEGA GRAN","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"AMATES","town":"ALDEA LA PITA","bda":"HORARIO AM"},{"department":"IZABAL","municipality":"AMATES","town":"EL AGUACATE","bda":"BLOQUEADO"},{"department":"IZABAL","municipality":"AMATES","town":"GALLUSER","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SANARATE","town":"CERRO BLANCO","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SANARATE","town":"ALDEA EL JICARO","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SANARATE","town":"PILA ESCONDIDA","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SANARATE","town":"EL FLORIDO","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SANARATE","town":"EL CARMEN","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SANARATE","town":"EL JUTE","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SANARATE","town":"BARRANQUILLO","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SANARATE","town":"LA TABLA","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SANARATE","town":"QUEBRADA GRANDE","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SANARATE","town":"SANTA LUCIA LOS OCOTES","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SANARATE","town":"MONTEPEQUE","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SAN ANTONIO LA PAZ","town":"SANTO DOMINGO LOS OCOTES","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SAN ANTONIO LA PAZ","town":"LOS PLANES","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SAN ANTONIO LA PAZ","town":"LLANO LARGO","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SAN ANTONIO LA PAZ","town":"CUCAJOL","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SAN ANTONIO LA PAZ","town":"LAS MORITAS","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SAN ANTONIO LA PAZ","town":"EL NARANJO","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SAN ANTONIO LA PAZ","town":"LOS ASTALES","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SAN ANTONIO LA PAZ","town":"ENCUENTRO LAS NAVAJAS","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SAN ANTONIO LA PAZ","town":"EL SOYATE","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SAN ANTONIO LA PAZ","town":"LOS GRACIANOS","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SAN ANTONIO LA PAZ","town":"NUEVO SANTO DOMINGO","bda":"BLOQUEADO"},{"department":"EL PROGRESO","municipality":"SANSARE","town":"LA MONTAÑITA","bda":"HABILITADO AM"},{"department":"EL PROGRESO","municipality":"SANSARE","town":"POZA VERDE","bda":"HABILITADO AM"},{"department":"EL PROGRESO","municipality":"SANSARE","town":"LAS CABEZAS","bda":"HABILITADO"},{"department":"EL PROGRESO","municipality":"SANSARE","town":"EL AGUAJE","bda":"HABILITADO"},{"department":"ZACAPA","municipality":"RÍO HONDO","town":"LA PEPESCA","bda":"HORARIO AM"},{"department":"ZACAPA","municipality":"CABAÑAS","town":"LA LAGUNA","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"HUITÉ","town":"LA OSCURANA","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"HUITÉ","town":"ALDEA STA. CRUZ","bda":"HORARIO AM"},{"department":"ZACAPA","municipality":"HUITÉ","town":"EL GUACAMAYO","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"HUITÉ","town":"EL JUTE","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"GUALÁN","town":"BETHEL","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"GUALÁN","town":"LAS CARRETAS","bda":"HORARIO AM"},{"department":"ZACAPA","municipality":"ZACAPA","town":"PUEBLO MODELO","bda":"HORARIO AM"},{"department":"ZACAPA","municipality":"ZACAPA","town":"CEMENTERIO NUEVO","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"ZACAPA","town":"LOMA DEL VIENTO","bda":"HORARIO AM"},{"department":"ZACAPA","municipality":"ZACAPA","town":"STA. ANITA LAJINCO","bda":"HORARIO AM"},{"department":"ZACAPA","municipality":"ZACAPA","town":"CANOGUITAS","bda":"HORARIO AM"},{"department":"ZACAPA","municipality":"ESTANZUELA","town":"EL GUAYABAL","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"EL CAPUCALITO","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"EL VOLCANCITO","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"EL SAUCE","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"LA JIGUA","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"TIMUSHA","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"CARI","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"AGUA FRIA","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"EL PROGRESO","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"ZACAPA","town":"AGUA FRIA","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"ZACAPA","town":"EL VOLCÁN SAMAICA","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"SAN JORGE","town":"PLAN DEL MORRO","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"SAN JORGE","town":"SIMARRON","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"HUITÉ","town":"SAN MIGUELITO","bda":"HORARIO AM"},{"department":"ZACAPA","municipality":"ZACAPA","town":"CERRO CHIQUITO","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"ZACAPA","town":"CERRO GRANDE","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"LAMPOCOY","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"BEJUCAL","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"TASHARTE","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"PACAYALITO","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"COROZAL","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"GUARANJA","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"ESQUIPULITAS","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"CAPUCAL","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"TAGUAYNI","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"PEÑA BLANCA","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"CAMPANARIO EL PROGRESO","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"PESHJA","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"CHAGUITON","bda":"BLOQUEADO"},{"department":"ZACAPA","municipality":"LA UNIÓN","town":"CUMBRE ALTA","bda":"BLOQUEADO"},{"department":"SAN MARCOS","municipality":"EL TUMBADOR","town":"ALDEA EL GUAPINOL","bda":"BLOQUEO PARCIAL (Habilitado Horario Am Solo Casco Urbano Sobre Calle Principal, Sin Ingreso A Callejones)"},{"department":"SAN MARCOS","municipality":"EL TUMBADOR","town":"ALDEA LA DEMOCRACIA","bda":"BLOQUEADO"},{"department":"SAN MARCOS","municipality":"PAJAPITA","town":"CANTÓN LA PLAYA","bda":"BLOQUEADO"},{"department":"SAN MARCOS","municipality":"PAJAPITA","town":"CASERIO EL TAMARINDO","bda":"BLOQUEADO"},{"department":"SAN MARCOS","municipality":"PAJAPITA","town":"SECTOR EL MARAÑÓN","bda":"BLOQUEADO"},{"department":"SAN MARCOS","municipality":"OCOS","town":"OCOS","bda":"BLOQUEADO *EXCEPTO CARRETERA PRINCIPAL DE TECÚN UMÁN A OCOS, SE ATIENDE CALLE PRINCIPAL Y EN CALLEJONES SE ATIENDEN INGRESANDO ÚNICAMENTE HASTA 3 KILÓMETROS, Y EN EL CENTRO DE OCOS SOLO CASCO URBANO"},{"department":"SAN MARCOS","municipality":"EL TUMBADOR","town":"PLAN DE LA GLORIA","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"EL TUMBADOR","town":"EL RETIRO","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"EL TUMBADOR","town":"VILLA VERDE","bda":"BLOQUEADO"},{"department":"SAN MARCOS","municipality":"EL TUMBADOR","town":"PALMA REAL","bda":"BLOQUEADO"},{"department":"SAN MARCOS","municipality":"EL TUMBADOR","town":"ALDEA NUEVA GRANADA","bda":"BLOQUEADO"},{"department":"SAN MARCOS","municipality":"EL TUMBADOR","town":"COMUNIDAD AGRARIA PLAN DE ARENA","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"COATEPEQUE","town":"EL CAMPAMENTO","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"COATEPEQUE","town":"CAMPO SANTO","bda":"HABILITADO HASTA LA PARADA DE BUSES DE MAGNOLIA"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"COLONIA LA FLORIDA","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"COLONIA SAN ANTONIO","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"ALDEA SANTA ROSA","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"COMUNIDAD SANTO DOMINGO","bda":"HABILITADO AM"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"SECTOR EL RETIRO COMUNIDAD AGRARIA MERCEDES","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"COLONIA NUEVO COLOMBA","bda":"BLOQUEO PARCIAL (Habilitado Callejones 1,2 y 3 (horario AM)"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"SECTOR PIEDRA BLANCA COMUNIDAD AGRARIA MERCEDES","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"ALDEA CHUVA","bda":"HABILITADO AM"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"SAN MIGUEL","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"SECTOR LA HORTALIZA MERCEDES","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"SAN FRANCISCO","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"SECTOR LA CIBA","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"EL RETIRO","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"PIEDRA BLANCA","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"SECTOR LA HORTALIZA","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"LA MONTERREAL","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"GALVEZ","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"COLONIA ESQUIPULAS","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"COLONIA SAN MIGUEL","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"COLONIA 1 DE MAYO","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"BUENA VISTA","bda":"HABILITADO"},{"department":"QUETZALTENANGO","municipality":"COLOMBA","town":"SECTOR CAMPO/MERCEDES COLOMBA","bda":"HABILITADO HASTA LA ESCUELA"},{"department":"QUETZALTENANGO","municipality":"FLORES COSTA CUCA","town":"ALDEA JUAREZ","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"FLORES COSTA CUCA","town":"ALDEA GRANADOS 1","bda":"HABITADO AM"},{"department":"QUETZALTENANGO","municipality":"FLORES COSTA CUCA","town":"ALDEA GRANADOS 2","bda":"HABITADO AM"},{"department":"QUETZALTENANGO","municipality":"FLORES COSTA CUCA","town":"LAS BRISAS","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"GENOVA","town":"VALPARAÍSO","bda":"HABITADO AM"},{"department":"QUETZALTENANGO","municipality":"GENOVA","town":"PARCELAMIENTO ARIZONA","bda":"HABITADO AM"},{"department":"QUETZALTENANGO","municipality":"COATEPEQUE","town":"CHUATUJ SECTOR 2","bda":"BLOQUEO PARCIAL (Habilitado 1 cuadra a la derecha de la carretera principal y 1 cuadra a la izquierda de la carretera principal)"},{"department":"QUETZALTENANGO","municipality":"COATEPEQUE","town":"CHUATUJ SECTOR 3","bda":"BLOQUEO PARCIAL (Habilitado 1 cuadra a la derecha de la carretera principal y 1 cuadra a la izquierda de la carretera principal)"},{"department":"QUETZALTENANGO","municipality":"COATEPEQUE","town":"CHUATUJ SECTOR 4","bda":"BLOQUEO PARCIAL (Habilitado 1 cuadra a la derecha de la carretera principal y 1 cuadra a la izquierda de la carretera principal)"},{"department":"QUETZALTENANGO","municipality":"COATEPEQUE","town":"CHUATUJ SECTOR 5","bda":"BLOQUEO PARCIAL (Habilitado 1 cuadra a la derecha de la carretera principal y 1 cuadra a la izquierda de la carretera principal)"},{"department":"SAN MARCOS","municipality":"LA BLANCA","town":"SALINAS L Y LL","bda":"HORARIO AM"},{"department":"SAN MARCOS","municipality":"LA BLANCA","town":"LOS CERRITOS","bda":"HORARIO AM"},{"department":"SAN MARCOS","municipality":"LA BLANCA","town":"LAURELES","bda":"HORARIO AM"},{"department":"SAN MARCOS","municipality":"LA BLANCA","town":"TILAPA","bda":"HORARIO AM"},{"department":"SAN MARCOS","municipality":"LA BLANCA","town":"MADRONALES","bda":"HORARIO AM"},{"department":"SAN MARCOS","municipality":"NUEVO PROGRESO","town":"SANTA CLARA","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"CHICACAO","town":"CONCEPCIÓN CHINAN SECTOR 1","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"CHICACAO","town":"CONCEPCIÓN CHINAN SECTOR 2","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"CHICACAO","town":"CONCEPCIÓN CHINAN SECTOR 3","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"CHICACAO","town":"CONCEPCIÓN CHINAN SECTOR 4","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"CHICACAO","town":"EL PITO","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"CHICACAO","town":"CANTÓN EL PITO","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"CHICACAO","town":"FINCA SAN MIGUEL MOCA","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"CHICACAO","town":"REPOSICIÓN MOCA","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"MAZATENANGO","town":"SALACHE","bda":"BLOQUEO PARCIAL (Habilitado campo Chichomota calle principal (solo horario AM)"},{"department":"SUCHITEPÉQUEZ","municipality":"MAZATENANGO","town":"EL COMPROMISO","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"MAZATENANGO","town":"EL COMPROMISO ÁREA LA LÍNEA","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"MAZATENANGO","town":"SANTA MARTA","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"MAZATENANGO","town":"LAS FLORES","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"MAZATENANGO","town":"BARRIO CANDELARIA","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"MAZATENANGO","town":"CANTON SALACHÉ","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"MAZATENANGO","town":"CHIMULHUA","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"MAZATENANGO","town":"CANTON TABASCO","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"MAZATENANGO","town":"EL PROGREGO","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"MAZATENANGO","town":"LINEA DEL COMPROMISO","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"MAZATENANGO","town":"NARANJALES","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"PUEBLO NUEVO","town":"SAN FRANCISCO PECUL","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN JOSÉ LA MÁQUINA","town":"PARCELAMIENTO BUENOS AIRES","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN JOSÉ LA MÁQUINA","town":"PARCELAMIENTO EL SALTO","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN JOSÉ LA MÁQUINA","town":"ZONA 1","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN JOSÉ LA MÁQUINA","town":"SECTOR SIS","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN JOSÉ LA MÁQUINA","town":"TULATE","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN ANTONIO","town":"CHEQUEZ","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN ANTONIO","town":"ALDEA TRINIDAD","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN ANTONIO","town":"ALDEA CANDELARIA","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN ANTONIO","town":"ALDEA MONTERRAMOS","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN JOSÉ EL ÍDOLO","town":"ALDEA SANTIAGO CABRICAN","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN JOSÉ EL ÍDOLO","town":"NAHUALATE 2","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN JOSÉ EL ÍDOLO","town":"CABRICAN","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN JOSÉ EL ÍDOLO","town":"SAN JUAN LAPAZ","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN MIGUEL PANÁN","town":"SAN RAFAEL BUJIILLA","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN MIGUEL PANÁN","town":"CANTÓN VERACRUZ","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"CONRADO DE LA CRUZ","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"ALDEA BELÉN","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"ALDEA EL COPADO","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"ALDEA EL COPADITO","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"SANTA LUCIA","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"EL COPADO 1","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"EL COPADO 2","bda":"BLOQUEADO"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"ALDEA MONTE GLORIA","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"XIQUINÁ","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"SAN JUAN CERRITOS","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"COMUNIDAD AGRARIA LA ESPERANZA","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"COMUNIDAD CONRADO DE LA CRUZ","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"COMUNIDAD EL GUAJILOTE","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"COMUNIDAD MONTE GLORIA","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"EL TRIUNFO","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"PARCELAMIENTO JAPON","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"PUNTA ARENA","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"SAN MAURICIO","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"SECTOR CANALES","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"CHICAGO","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"TAHUEXCO","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"CHURRIRIN","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"CANTON EL MANGAL","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"COMUNIDAD LA VEGA","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"COMUNIDAD MANELIZ","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"SANTA CRUZ LAREDO","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"SALINAS EL TIGRE","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"LA LIMONADA","bda":"BLOQUEAR"},{"department":"SUCHITEPÉQUEZ","municipality":"SANTO DOMINGO SUCHITEPÉQUEZ","town":"EL POCHAL","bda":"BLOQUEAR"},{"department":"SUCHITEPÉQUEZ","municipality":"CUYOTENANGO","town":"PAJALES LA CUCHILLA","bda":"HORARIO AM"},{"department":"SUCHITEPÉQUEZ","municipality":"SAN FRACISCO ZAPOTITLÁN","town":"CANTON SAN JOSE","bda":"HORARIO AM"},{"department":"SOLOLÁ","municipality":"SANTA CATARINA IXTAHUATAN","town":"CASERIO PAKAWEK","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"SAN CARLOS SIJA","town":"AGUA CALIENTE","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"SAN JUAN OSTUNCALCO","town":"TIZATE","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"CHAMPERICO","town":"BARRIO GUAYACÁN","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"CHAMPERICO","town":"LA LIMONADA","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"CHAMPERICO","town":"VIÑAS DEL MAR","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"CHAMPERICO","town":"COLONIA LA FELICIDAD","bda":"HORARIO AM, SOLO CALLE PRINCIPAL, NO APLICA ULTIMA CUADRA DE LOS CALLEJONES."},{"department":"RETALHULEU","municipality":"CHAMPERICO","town":"20 DE OCTUBRE","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"CHAMPERICO","town":"BELLA VISTA","bda":"HABILITADO ÚNICAMENTE LAS 2 CUADRAS DESPUÉS DE AVENIDA MAZATENANGO EN HORARIO AM, LAS DEMÁS CUADRAS Y TODO LO LO QUE ESTA EN ORILLA DE PLAYA BLOQUEADO"},{"department":"RETALHULEU","municipality":"CHAMPERICO","town":"TODO LO QUE ES PLAYA","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"EL ASINTAL","town":"LA MARINA","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"EL ASINTAL","town":"SECTOR RIVERA","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"EL ASINTAL","town":"SAN RAMON","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"EL ASINTAL","town":"SECTOR BARRIADA /PUENTE SIBANA","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"EL ASINTAL","town":"SECTOR SANTA ELENA","bda":"HABILITADO AM ÁREA POBLADA A ORILLA DE LA CARRETERA"},{"department":"RETALHULEU","municipality":"EL ASINTAL","town":"LOTIFICACIÓN ESPAÑA","bda":"HORARIO AM"},{"department":"RETALHULEU","municipality":"EL ASINTAL","town":"ALDEA SAN RAFAEL","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"CANDELARIA XOLHUITZ / LA FELICIDAD","bda":"HABILITADO"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"CANDELARIA XOLHUITZ / GUARDIANÍA I Y II","bda":"HABILITADO"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"CANDELARIA XOLHUITZ / SAN JUAN","bda":"HABILITADO"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"CANDELARIA XOLHUITZ / EL EDEN","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"CANDELARIA XOLHUITZ / CAMELIAS","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"CANDELARIA XOLHUITZ / SAN SALVADOR","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"MONTUFAR/SECTOR EL COCO","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"CAMINO DE MONTUFAR PARA ALDEA BARRIOS","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"LA LUZ DEL BARRIO","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"ALDEA CANDELARIA XOLHUITZ/SAN SALVADOR","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"CANDELARIA XOLHUITZ/EL ELDEN","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"VERSALLES/SANTO DOMINGO","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"EL HATO","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"ALDEA BARRIOS","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"CANTON GRANADOS/SECTOR 3","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"CANDELARIA XOLHUITZ/CASERIO CAMELIAS","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"SECTOR LOPEZ/SANTO DOMINGO","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"RETALHULEU","town":"CASERIO NUEVA CANDELARIA / AYUTIA","bda":"HABILITADO"},{"department":"RETALHULEU","municipality":"RETALHULEU","town":"NUEVA CANDELARIA","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"RETALHULEU","town":"PARCELAMIENTO CABALLO BANCO/EL INFIERNITO","bda":"HABILITADO"},{"department":"RETALHULEU","municipality":"RETALHULEU","town":"LA CEIBILLA","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"RETALHULEU","town":"LAS CRUCES","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"RETALHULEU","town":"LOTIFICACIÓN RODRIGUEZ","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"RETALHULEU","town":"LOTIFICACIÓN 3 DE ENERO","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"RETALHULEU","town":"SAN JOSÉ LA GLORIA","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"RETALHULEU","town":"FINCA LA RUSIA","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"RETALHULEU","town":"SANTA CECILIA/CAMINO PARA NUEVA CANDELARIA","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"RETALHULEU","town":"CASERIO LA TORTUGA/CAMINO PARA NUEVA CANDELARIA","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"RETALHULEU","town":"FINCA SANTA INES/CAMINO PARA NUEVA CANDELARIA","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"RETALHULEU","town":"PARCELAMIENTO CABALLO BANCO/LA CEIBITA","bda":"HABILITADO"},{"department":"RETALHULEU","municipality":"RETALHULEU","town":"LOTIFICACIÓN NUEVO AMANECER","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"RETALHULEU","town":"LOTIFICACIÓN FLAMENCO","bda":"HABILITADO"},{"department":"RETALHULEU","municipality":"RETALHULEU","town":"PILAS II","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"RETALHULEU","town":"EL PORVENIR","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"RETALHULEU","town":"EL AMANECER","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"SAN ANDRÉS VILLA SECA","town":"ALDEA PAJAS SECTOR LOS CHUNES","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"SAN ANDRÉS VILLA SECA","town":"ALDEA PAJALES CENTRAL","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"SAN ANDRÉS VILLA SECA","town":"CANTON BACAJIA 1","bda":"HABILITADO"},{"department":"RETALHULEU","municipality":"SAN ANDRÉS VILLA SECA","town":"CANTON SUNUCHE 1 Y 2","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"SAN ANDRÉS VILLA SECA","town":"CANTON BACAJIA 2","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"SAN ANDRÉS VILLA SECA","town":"BACAJIA I/SECTOR LA CANTINA","bda":"HABILITADO EN HORARIO AM SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"RETALHULEU","municipality":"SAN ANDRÉS VILLASECA","town":"ALDEA PAJALES ANEXO 1","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"SAN ANDRÉS VILLASECA","town":"ALDEA PAJALES ANEXO 2","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"SAN ANDRÉS VILLASECA","town":"ALDEA PAJALES LA CUCHILLA","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"SAN FELIPE","town":"CANTON LOS ÁNGELES","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"SAN FELIPE","town":"SAN FRANCISCO VELA","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"SAN FELIPE","town":"SAN FRANCISCO VELA/SECTOR GUADALUPE","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"SAN FELIPE","town":"COMUNIDAD LA FRATERNIDAD","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"SAN SEBASTIÁN","town":"ALDEA SAN LUIS","bda":"HABILITADO AM AVENIDA PRINCIPAL ASFALTAD"},{"department":"RETALHULEU","municipality":"SAN SEBASTIÁN","town":"CANTON SAMALA II","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"SAN SEBASTIÁN","town":"ALDEA SAN LUIS/SECTOR LOS MÉNDEZ","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"SAN SEBASTIÁN","town":"ALDEA SAN LUIS/EL ZAPOTE","bda":"HABILITADO AM SOLO CALLE PRINCIPAL, NO APLCIAN CALLEJONES"},{"department":"RETALHULEU","municipality":"SAN SEBASTIAN","town":"ALDEA SAN LUIS/SECTOR RECINOS","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"SAN SEBASTIÁN","town":"ALDEA SAN LUIS/CANTON LA LIBERTAD","bda":"HABILITADO AM SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"RETALHULEU","municipality":"SAN SEBASTIÁN","town":"ALDEA SAN LUIS/SECTOR LA CANTINA O SECTOR GUADALUPE","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"SANTA CRUZ MULUA","town":"ALDEA LOLITA","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"SANTA CRUZ MULUA","town":"ALDEA MANGALES","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"SANTA CRUZ MULUA","town":"CANTON SIGLO I","bda":"HABILITADO"},{"department":"RETALHULEU","municipality":"SANTA CRUZ MULUA","town":"CANTON SIGLO 1 SECTOR DE LEON","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"SANTA CRUZ MULUA","town":"ALDEA LOLITA / SECTOR SÁNCHEZ","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"SANTA CRUZ MULUA","town":"ALDEA LOLITA / SECTOR ALVARADO","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"SANTA CRUZ MULUA","town":"ALDEA LOLITA / SECTOR HERNÁNDEZ","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"SANTA CRUZ MULUA","town":"ALDEA LOLITA / SECTOR EL PITAL","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"SANTA CRUZ MULUA","town":"ALDEA LOLITA / SECTOR CHÁVEZ","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"SANTA CRUZ MULUA","town":"ALDEA LOLITA / SECTOR LA LIMONADA","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"GENOVA","town":"VALPARAÍSO","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"GENOVA","town":"PARCELAMIENTO ARIZONA","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"EL PALMAR","town":"FINCA ALIANZA","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"EL PALMAR","town":"FINCHA ESPERANZA","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"EL PALMAR","town":"FINCA SAN ANTONIO","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"EL PALMAR","town":"ALDEA NIMINÁ","bda":"HABILITADO AM"},{"department":"QUETZALTENANGO","municipality":"EL PALMAR","town":"LA BOTA","bda":"BLOQUEADO"},{"department":"QUETZALTENANGO","municipality":"EL PALMAR","town":"CALAHUACHE","bda":"HABILITADO"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"LA BENDICIÓN / XOLHUITZ","bda":"HABILITADO"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"LA GUARDIANÍA / XOLHUITZ","bda":"HABILITADO"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"SAN JUAN / XOLHUITZ","bda":"HABILITADO"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"EL EDEN / XOLHUITZ","bda":"HABILITADO AM"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"CAMELIAS / XOLHUITZ","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"NUEVO SAN CARLOS","town":"SAN SALVADOR / XOLHUITZ","bda":"BLOQUEADO"},{"department":"RETALHULEU","municipality":"SANTA CRUZ MULUÁ","town":"ALDEA BOXOMÁ","bda":"HABILITADO AM"},{"department":"SOLOLÁ","municipality":"NAHUALÁ","town":"PAQUILA","bda":"BLOQUEADO"},{"department":"SOLOLÁ","municipality":"NAHUALÁ","town":"CHUIGIRONDINA","bda":"BLOQUEADO"},{"department":"SOLOLÁ","municipality":"NAHUALÁ","town":"CHICOCAB","bda":"BLOQUEADO"},{"department":"SOLOLÁ","municipality":"NAHUALÁ","town":"CHIBAQUIB","bda":"HABILITADO HORARIO AM SOLO CENTRO"},{"department":"SOLOLÁ","municipality":"SANTA CATARINA IXTLAHUACÁN","town":"PASAJQUIN","bda":"HABILITADO HORARIO AM SOLO CENTRO"},{"department":"SOLOLÁ","municipality":"SOLOLÁ","town":"PUJUJIL 1,","bda":"BLOQUEADO"},{"department":"SOLOLÁ","municipality":"SOLOLÁ","town":"PUJUJIL 2,","bda":"BLOQUEADO"},{"department":"SOLOLÁ","municipality":"SOLOLÁ","town":"PUJUJIL 3,","bda":"BLOQUEADO"},{"department":"SOLOLÁ","municipality":"CONCEPCION","town":"PUJUJILITO,","bda":"BLOQUEADO"},{"department":"SOLOLÁ","municipality":"SOLOLÁ","town":"CHURUNELES 1,","bda":"BLOQUEADO"},{"department":"SOLOLÁ","municipality":"SOLOLÁ","town":"CHURUNELES 2,","bda":"BLOQUEADO"},{"department":"SOLOLÁ","municipality":"SANTA CATARINA IXTAHUACÁN","town":"CASERIO PAKAWEK","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"HUEHUETENANGO","town":"PANIYA","bda":"BLOQUEADO"},{"department":"TOTONICAPÁN","municipality":"SANTA LUCIA LA REFORMA","town":"SAN LUIS Y SAN JOSÉ SIGUILA","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"LANQUÍN","town":"CHISUBÍN","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"LANQUÍN","town":"SERRA QUICHE","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"LANQUÍN","town":"PECMO","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"CAHABÓN","town":"SANTA MARIA KANAITZAM","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"CAHABÓN","town":"JUANATUX I Y JUANATUX II","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"CAHABÓN","town":"ALDEA EL CARMEN","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"CHIJELIJA","bda":"HABILITADO AM"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"SETEX","bda":"HABILITADO AM"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"CARECHEJ","bda":"HABILITADO AM"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"EL ROSARIO","bda":"HABILITADO AM"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"CECILIA","bda":"HABILITADO AM"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"OQUEDA","bda":"HABILITADO AM"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"XICACAU","bda":"HABILITADO AM"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"PURULA","bda":"HABILITADO AM"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"CHACALTE","bda":"HABILITADO AM, Aldeas después de Chacalte bloqueado"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"CHITAP","bda":"HABILITADO AM"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"CHIYAXUT","bda":"HABILITADO AM"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"CHAIMAL ALDEA ALEDAÑAS","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"CHAJQUEJ CHANYUC","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"CHIJOTOM","bda":"HABILITADO AM"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"CHIGUARROM","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"CHIWOYO","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"CHIMO","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"CHIONON","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"CHIQUELEU","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"CHIQUIC","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"ESPERANZA CHILATZ","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"ESPERANZA CHIZON","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"ESPERANZA SEHUBUB","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"LA UNIÓN POPOLHA","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"SECONTI","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"MUYHA","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"TIPULCAN","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"CHIRREQUICHE / CHIBAX","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"MARIA AUXILIADORA","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"CAQUIGUAL","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN PEDRO CARCHA","town":"CAQUITOM","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"COBÁN","town":"LA NUEVA ESPERANZA TERMINAL DE BUSES SECTOR 3","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"COBÁN","town":"LA REJOYA","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"COBÁN","town":"CHOVAL TERRACERÍA","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"COBÁN","town":"SECHAJ LA UNION ENTRADA POR DISTRITO EL NASARENO DE UCULA","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"COBÁN","town":"SECHAJ LA UNION ENTRADA POR SANTO TOMAS Y CHORAL","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"COBÁN","town":"OSTUA","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"COBÁN","town":"ALDEAS DESPUÉS DE SAMAC","bda":"HABILITADO después de Samac la comunidad Sanimtaq’a únicamente, todas las demás aldeas BLOQUEADAS."},{"department":"ALTA VERAPAZ","municipality":"COBÁN","town":"SAXOC A UN COSTADO DE GASOLINERA CERRO LINDO","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"COBÁN","town":"ALDEA CHIRREMESCHE","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"COBÁN","town":"FINCA SACHA MACH (SECTOR BASURERO Y ORILLAS DEL RIO CAHABÓN, ÁREA INVADIDA)","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"COBÁN","town":"FINCA CUBILGUITZ (ÁREA INVADIDA-RUTA A CHISEC Y RUTA A CANGUINIC)","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"COBAN","town":"CHAJXUCUB O CHAJCHUCUB","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN JUAN CHAMELCO","town":"CAKIXINCHE","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN JUAN CHAMELCO","town":"CHEXENA","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN JUAN CHAMELCO","town":"CHIMOX","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN JUAN CHAMELCO","town":"COJILA","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN JUAN CHAMELCO","town":"PAAPA","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN JUAN CHAMELCO","town":"SACHALIB","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN JUAN CHAMELCO","town":"SAN MARCOS","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN JUAN CHAMELCO","town":"SEOGUIS","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN JUAN CHAMELCO","town":"SAQUIB","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN JUAN CHAMELCO","town":"SOTZIL","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SAN JUAN CHAMELCO","town":"SAN BARTOLOME SECAJ Y ALDEAS UBICADAS DESPUÉS DE ESA ALDEA","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"EL NARANJAL","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"SEACTE I","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"LAS PAVAS","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"LAS PALMAS","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"EL PARAISO","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"SAN SIMÓN LA BOTA","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"SAN LUCAS MALCOTAL","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"SEACTE II","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"SANTA ROSA","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"EL CACAO I","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"SANTA ISABEL LA ISLA","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"SANTA MARTA SEHATZI","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"SANTA MARIA SEBAÑOS","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"LA MOJARRA","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"SEBAÑOS","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"ESPERANZA I LA ISLA","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"ESPERANZA II","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"LA BENDICIÓN","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"ARENAL I","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"ESPERANZA III","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"ARENAL II","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"EL ROSALITO","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"ERIAL DEL PILAR","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"LA CASTELLANA","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"MICROPARCELAMIENTO EL CACAO I","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"ALDEA AL PARAISO","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"ALDEA SANTA ISABEL LA ISLA","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"FRAY BARTOLOMÉ DE LAS CASAS","town":"ALDEA ARENAL I","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"SAN CRISTÓBAL VERAPAZ","town":"REXQUIX","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"SENAHU","town":"CHULAC","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"SENAHU","town":"ALDEA SENARAC","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"SANTA CATARINA LA TINTA","town":"SANTO DOMINGO 2 Y ALDEAS DESPUÉS DE ESTA ALDEA","bda":"BLOQUEADO"},{"department":"ALTA VERAPAZ","municipality":"SANTA CATARINA LA TINTA","town":"ALDEA PALOMAR Y ALDEAS DESPUÉS DE ESTA (SECUACHIL, SOMPOPERO)","bda":"BLOQUEADO"},{"department":"BAJA VERAPAZ","municipality":"RABINAL","town":"SAN RAFAEL","bda":"HABILITADO"},{"department":"BAJA VERAPAZ","municipality":"RABINAL","town":"PACUX","bda":"BLOQUEADO"},{"department":"BAJA VERAPAZ","municipality":"SAN MIGUEL CHICAJ","town":"SANTA RITA","bda":"HABILITADO"},{"department":"BAJA VERAPAZ","municipality":"SAN MIGUEL CHICAJ","town":"SAN RAFAEL","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SANTA CRUZ VERAPAZ","town":"CHICHEN","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SANTA CRUZ VERAPAZ","town":"CHICOYOJ","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SANTA CRUZ VERAPAZ","town":"CHIJOU","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SANTA CRUZ VERAPAZ","town":"CHISACSÍ","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SANTA CRUZ VERAPAZ","town":"HOLANDA","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SANTA CRUZ VERAPAZ","town":"MARIA AUXILIADORA","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SANTA CRUZ VERAPAZ","town":"NAJQUITOB","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SANTA CRUZ VERAPAZ","town":"TIO GUILO","bda":"HABILITADO"},{"department":"ALTA VERAPAZ","municipality":"SANTA CRUZ VERAPAZ","town":"VALPARAÍSO","bda":"HABILITADO"},{"department":"PETÉN","municipality":"LA LIBERTAD","town":"SAN JUAN VILLA NUEVA","bda":"HABILITADO AM"},{"department":"PETÉN","municipality":"LA LIBERTAD","town":"VILLA HERMOSA","bda":"HABILITADO AM"},{"department":"PETÉN","municipality":"LA LIBERTAD","town":"POZO AZUL","bda":"HABILITADO AM"},{"department":"PETÉN","municipality":"LA LIBERTAD","town":"EL BUEN SAMARITANO","bda":"HABILITADO"},{"department":"PETÉN","municipality":"LA LIBERTAD","town":"EL MANANTIALITO","bda":"BLOQUEADO"},{"department":"PETÉN","municipality":"LA LIBERTAD","town":"SANTIAGUITO","bda":"HABILITADO"},{"department":"PETÉN","municipality":"LAS CRUCES","town":"RETALTECO","bda":"HABILITADO"},{"department":"PETÉN","municipality":"LAS CRUCES","town":"BETHEL","bda":"HABILITADO"},{"department":"PETÉN","municipality":"MELCHOR DE MENCOS","town":"LA BLANCA","bda":"HABILITADO"},{"department":"PETÉN","municipality":"LAS CRUCES","town":"SANTA ROSITA","bda":"BLOQUEADO"},{"department":"PETÉN","municipality":"LAS CRUCES","town":"LOS LAURELES","bda":"BLOQUEADO"},{"department":"PETÉN","municipality":"LAS CRUCES","town":"IXMUCANE","bda":"BLOQUEADO"},{"department":"PETÉN","municipality":"POPTUN","town":"SABANETA TANJOB","bda":"HABILITADO"},{"department":"PETÉN","municipality":"POPTUN","town":"EL CARRIZAL","bda":"HABILITADO AM"},{"department":"PETÉN","municipality":"SAN LUIS","town":"NACIMIENTO MACHAQUILAITO","bda":"BLOQUEADO"},{"department":"PETÉN","municipality":"SAN LUIS","town":"EL NARANJAL","bda":"BLOQUEADO"},{"department":"PETÉN","municipality":"SAYAXCHE","town":"ALDEA NUEVA LIBERTAD","bda":"HABILITADO AM"},{"department":"PETÉN","municipality":"SAN LUIS","town":"CHUNACTE","bda":"HABILITADO AM"},{"department":"HUEHUETENANGO","municipality":"SAN MATEO IXTATAN","town":"RIO SECO","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SAN MATEO IXTATAN","town":"BELLA LINDA","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SAN MATEO IXTATAN","town":"FRONTERA","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SAN MATEO IXTATAN","town":"EL RINCON","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SAN MATEO IXTATAN","town":"NUEVO SAN MATEO","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SAN MATEO IXTATAN","town":"YALANHUITZ","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"CUILCO","town":"CANIBAL","bda":"BLOQUEADO / SOLO SE ATIENDE A CLIENTES Y EX CLIENTES"},{"department":"HUEHUETENANGO","municipality":"CUILCO","town":"ALDEAS DESPUÉS DE CANIBAL CUILCO","bda":"HABILITADO"},{"department":"HUEHUETENANGO","municipality":"CUILCO","town":"GUACHIPILIN","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"CUILCO","town":"HORNO DE CAL","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"CUILCO","town":"TABLÓN","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"LA DEMOCRACIA","town":"GUAILA","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"LA DEMOCRACIA","town":"ALDEA GUACAMAYAS","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"LA DEMOCRACIA","town":"LA MESILLA (BARRIO LA UNIÓN)","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"LA DEMOCRACIA","town":"LA MESILLA (BARRIO LA CRUZ)","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"LA DEMOCRACIA","town":"LA MESILLA (ALDEA VUELTAMINA)","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"LA DEMOCRACIA","town":"ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"HUEHUETENANGO","town":"ZONA 2 FINAL","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"HUEHUETENANGO","town":"LOS AGUACATILLOS","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"HUEHUETENANGO","town":"CANFCHAC","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"HUEHUETENANGO","town":"XEPON","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"HUEHUETENANGO","town":"QUILÍN NOVIO","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"HUEHUETENANGO","town":"MIXLAJ","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SANTA BARBARA","town":"XOCONILA J","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SAN SEBASTIÁN HUEHUETENANGO","town":"TUIXAP","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SAN SEBASTIÁN HUEHUETENANGO","town":"QUIAJOLA-TUISCAP","bda":"HABILITADO"},{"department":"HUEHUETENANGO","municipality":"TODOS SANTOS CUCHUMATANES","town":"TODOS SANTOS CUCHUMATANES CENTRO Y ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"CHIANTLA","town":"ALDEAS DE CHIANTLA","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"CUILCO","town":"CANIBAL","bda":"BLOQUEADO / SOLO SE ATIENE A CLIENTES Y EX CLIENTES"},{"department":"HUEHUETENANGO","municipality":"LA DEMOCRACIA","town":"GUAYLA, LOCALIDADES DESPUÉS DEL CEMENTERIO","bda":"BLOQUEADO, SOLO APLICA CALLE PRINCIPAL QUE DIRIGE DE CAMOJÁ A NENTON"},{"department":"HUEHUETENANGO","municipality":"NENTON","town":"ALDEA EL QUETZAL","bda":"BLOQUEADO / SOLO SE ATIENDE A CLIENTES Y EX CLIENTES"},{"department":"HUEHUETENANGO","municipality":"NENTON","town":"ALDEA EL LIMÓN","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"NENTON","town":"ALDEA EL AGUACATE","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"NENTON","town":"BARRIO FLOR DE MAYO","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"NENTON","town":"CHACAJ","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"NENTON","town":"GRACIAS A DIOS","bda":"HABILITADO SOLO CENTRO Y CALLE PRINCIPAL HACIA ALDEA GRACIAS A DIOS, ALDEAS ALEDAÑAS BLOQUEADAS"},{"department":"HUEHUETENANGO","municipality":"NENTON","town":"LA FORTUNA","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"NENTON","town":"LA UNION","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"NENTON","town":"OJO DE AGUA","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"NENTON","town":"SANTA ROSA","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"NENTON","town":"NENTON CENTRO Y ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"NENTON","town":"YALAMBOJOCH","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SANTA ANA HUISTA","town":"EL MORRAL","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SANTA ANA HUISTA","town":"LA LAGUNA","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SANTA ANA HUISTA","town":"RINCON TIGRE","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SANTA ANA HUISTA","town":"TEPEGUAJAL","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SANTA ANA HUISTA","town":"ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"SANTA ANA HUISTA","town":"AGUA ZARCA","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"COLOTENANGO","town":"COLOTENANGO CENTRO Y ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"CONCEPCION HUISTA","town":"CONCEPCION HUISTA CENTRO Y ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"CUILCO","town":"CUILCO CENTRO Y ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"JACALTENANGO","town":"ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"LA LIBERTAD","town":"LA LIBERTAD CENTRO Y ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"PETATAN","town":"PETATAN CENTRO Y ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"SAN ANTONIO HUISTA","town":"ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"SAN ILDEFONSO IXTAHUACÁN","town":"SAN ILDEFONSO IXTAHUACÁN CENTRO Y ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"SAN PEDRO NECTA","town":"SAN PEDRO NECTA CENTRO Y ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"SANTIAGO CHIMALTENANGO","town":"SANTIAGO CHIMALTENANGO CENTRO Y ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"UNION CANTINIL","town":"UNION CANTINIL CENTRO Y ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"SAN MARCOS","municipality":"MALACATÁN","town":"ALDEA SAN JUAN MIRAMAR","bda":"BLOQUEADO"},{"department":"SAN MARCOS","municipality":"MALACATÁN","town":"ALDEA SAN FRANCISCO LA NUEVA REFORMA","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"MALACATÁN","town":"CASERIO BOTRAN","bda":"BLOQUEADO"},{"department":"SAN MARCOS","municipality":"MALACATÁN","town":"GEMBLOUX","bda":"BLOQUEADO"},{"department":"SAN MARCOS","municipality":"MALACATÁN","town":"ALDEA MALACATANCITO","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"MALACATÁN","town":"CASERIO 20 DE AGOSTO","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"MALACATÁN","town":"SANTA ANA","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"SAN RAFAEL PIE DE LA CUESTA / SAN PABLO","town":"EL MATAZANO","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"SAN ANTONIO","town":"7 TAMBORES","bda":"BLOQUEADO"},{"department":"SAN MARCOS","municipality":"SAN PEDRO","town":"PROVINCIA CHIQUITA","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"SAN RAFAEL PIE DE LA CUESTA","town":"EL NARANJO","bda":"HABILITADO, HORARIO AM"},{"department":"SAN MARCOS","municipality":"SAN RAFAEL PIE DE LA CUESTA","town":"LA NUEVA LIBERTAD CHAYEN","bda":"BLOQUEADO"},{"department":"SAN MARCOS","municipality":"SAN RAFAEL PIE DE LA CUESTA","town":"EL PLATANILLO","bda":"BLOQUEADO"},{"department":"SAN MARCOS","municipality":"SAN RAFAEL PIE DE LA CUESTA","town":"EL MILAGO","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"SAN RAFAEL PIE DE LA CUESTA","town":"EL MARISCAL I Y II","bda":"HABILITADO CALLE PRINCIPAL, BLOQUEADO CALLEJONES"},{"department":"SAN MARCOS","municipality":"SAN RAFAEL PIE DE LA CUESTA","town":"LA LIBERTAD","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SAN PEDRO SOLOMÁ","town":"ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"SAN JUAN IXCOY","town":"ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"SANTA EULALIA","town":"ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"SAN MIGUEL ACATÁN","town":"SAN MIGUEL ACATAN CENTRO Y ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"SAN SEBASTIAN COATÁN","town":"SAN SEBASTIAN COATAN CENTRO Y ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"SAN RAFAEL INDEPENDENCIA","town":"SAN RAFAEL INDEPENDENCIA CENTRO Y ALDEAS ALEDAÑAS","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"SAN PEDRO SOLOMÁ","town":"CRINOLINA","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"SAN PEDRO SOLOMÁ","town":"LA FLORESTA","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SAN PEDRO SOLOMÁ","town":"POXLAC","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SAN PEDRO SOLOMÁ","town":"SUYIL","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SAN PEDRO SOLOMÁ","town":"SUYILITO","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SAN PEDRO SOLOMÁ","town":"YACXAP","bda":"BLOQUEADO / APLICA ÚNICAMENTE PARA CLIENTES RECURRENTES"},{"department":"HUEHUETENANGO","municipality":"SANTA EULALIA","town":"MOLNA, ALDEAS DESPUES DE MOLNA BLOQUEADO","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SANTA EULALIA","town":"CHOJZUNIL","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SANTA EULALIA","town":"MOLNA","bda":"HORARIO AM"},{"department":"HUEHUETENANGO","municipality":"SANTA EULALIA","town":"YICHON","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SANTA EULALIA","town":"CAPTZIN","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SANTA EULALIA","town":"LAS BRISAS","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SANTA EULALIA","town":"POSHLAC","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SANTA EULALIA","town":"POYLA","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SANTA EULALIA","town":"WAXACOY","bda":"BLOQUEADO"},{"department":"HUEHUETENANGO","municipality":"SANTA EULALIA","town":"LA CRINOLINA","bda":"BLOQUEADO"},{"department":"SAN MARCOS","municipality":"SAN MIGUEL IXTAHUACÁN","town":"ALDEAS","bda":"BLOQUEADO"},{"department":"SAN MARCOS","municipality":"SAN MIGUEL IXTAHUACÁN","town":"ALDEA SICABE","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"SAN MIGUEL IXTAHUACÁN","town":"ALDEA EL TRIUNFO","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"SAN MIGUEL IXTAHUACÁN","town":"ALDEA MAQUIVIL","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"TACANÁ","town":"TODAS LAS ZONAS Y ALDEAS","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"TAJUMULCO","town":"CHANA","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"TAJUMULCO","town":"TONIMCHUM","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"TAJUMULCO","town":"TOLÁ SECTORES 1,2,3","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"TAJUMULCO","town":"CHANCHICUPE","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"TAJUMULCO","town":"RESTO DE ALDEAS/LOCALIDADES","bda":"BLOQUEADO"},{"department":"SAN MARCOS","municipality":"IXCHIGUÁN","town":"CHOAPEQUEZ","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"IXCHIGUÁN","town":"TUILADRILLO","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"IXCHIGUÁN","town":"BUENOS AIRES","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"IXCHIGUÁN","town":"EL PLAN CALAPTE","bda":"HABILITADO"},{"department":"SAN MARCOS","municipality":"IXCHIGUÁN","town":"RESTO DE ALDEAS/LOCALIDADES","bda":"HABILITADO PARA CLIENTES EN TODOS LOS PERFILES Y NO CLIENTES ÚNICAMENTE PARA PERFIL NORMAL Y PREFERENCIAL"},{"department":"HUEHUETENANGO","municipality":"CUILCO","town":"CANIBAL CUILCO","bda":"BLOQUEADO / SOLO SE ATIENDE A CLIENTES Y EX CLIENTES"},{"department":"SAN MARCOS","municipality":"COMITANCILLO","town":"CHAMAQUE","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"BAJOS DE SAN JORGE","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"CERRO CORADO","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"EL CERRITO","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"EL PROGRESO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"EL PROGRESO II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"EL RELLENO","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"EL RINCÓN","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"EL TRIUNFO I","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"EL TRIUNFO II","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"JIREH","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"LAS TROJES","bda":"HABILITADO AM HASTA LA ESCUELA"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"LLANOS DE ANIMAS","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"LOMA LARGA ALTOS DE LA CRUZ","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"MESILLAS ALTAS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"MESILLAS BAJAS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"EL DURAZNO","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"LAGUNA SECA","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"SAN ANTONIO EL PEPINAL","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"ALDEA SAN JOSÉ HUMITOS","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"SAN JORGE","bda":"HABILITADO HASTA LA TERRACERÍA"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"EL RINCON/EL ARENAL","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"EL RINCON/ LOS CEDROS","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"EL RINCON DE LOS PEREZ PINTO","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"EL RINCONCITO","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"EL RINCON/EL CEDRAL","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"EL RINCON/LA ISLA","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"EL RINCON/LA ESMERALDA","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"EL RINCON/RESIDENCIAL VALLES DEL RINCON","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"EL RINCON/SAN JUAN BAUTISTA 3","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"EL RINCON/EL CAFETALITO","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"LLANO DE ANIMAS/EL CERRO DEL LLANO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"AMATITLÁN","town":"AGUA DE LAS MINAS","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"10 DE FEBRERO TIERRA NUEVA II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"ARNOLDO MEDRANO TIERRA NUEVA II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"ASENTAMIENTO MITCH TIERRA NUEVA II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"CUMBRE DEL DURAZNO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"EL DURAZNO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"LA BENDICIÓN TIERRA NUEVA II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"LA ISLA TIERRA NUEVA II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"LOS EUCALIPTOS TIERRA NUEVA II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"MARANATHA TIERRA NUEVA II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"NUEVO AMANECER TIERRA NUEVA II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"VIDA NUEVA TIERRA NUEVA II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"SAN MARTIN","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"TIERRA NUEVA II ÁREA CENTRAL","bda":"HORARIO AM"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"TRES SABANAS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"ASENTAMIENTO 20 DE OCTUBRE / ASUNCIÓN 20 DE OCTUBRE","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"EL PARAÍSO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"JOYA SAN RAFAEL","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"JOYA TECÚN UMÁN","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"SAN JULIÁN","bda":"BLOQUEADO. EXCEPTO DEL SECTOR 1 AL SECTOR 7 SOLO CALLES PRINCIPALES."},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"SANTA FAZ","bda":"HORARIO AM"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"SANTA MARTA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"SENAHÚ I","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"SENAHÚ II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"EL JOCOTE","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"CHINAUTLA","town":"SAUZAL","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LUZ DE LA MAÑANA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"10 DE MAYO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"5 DE OCTUBRE","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ANEXO LOS ÁNGELES 1 Y 2","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"BARRANQUILLA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLINAS I Y II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL ADMINISTRADOR","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL ROBLE","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL TUERTO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"JIREH","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LOS REYES","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ZONA 1","bda":"BLOQUEO PARCIAL (BLOQUEADO DE LA FINAL DE LA 15 CALLE Y 15 CALLE A, CALLEJONES ALEDAÑOS)"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ZONA 1","bda":"BLOQUEADO ASENTAMIENTOS"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA ISLA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"PLAZA DE TOROS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA SANTA FE","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA LAS VACAS","bda":"HABILITADO CALLE PRINCIPAL SOLO HORARIO AM, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"3 DE MAYO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ALAMEDA NORTE","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ASENT. 3 DE MARZO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ASENT. CANDELARIA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ASENT. CIPRESALES","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ASENT. EL CERRITO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL CERRITO - ANEXO SAN LUIS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL CERRITO - INDEPENDENCIA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL CERRITO - LA LOMA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL CERRITO - LA BOMBA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL CERRITO - LAS VICTORIAS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ASENT. EL ESFUERZO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ASENT. EMANUEL","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ASENT. ESQUIPULAS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ASENT. HOLANDA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ASENT. ITALIA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ASENT. LAS CHAMPAS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ASENT. PARQUECITO COMUNAL","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"BARRIO COLOMBIA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COMUNIDAD ARZU","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL COMUNAL","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL LIMÓN","bda":"HABILITADO AM SOLO LA CALLE PRINCIPAL DEL MERCADO, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL LIMON 2","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA ESPERANZA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA LOMA PARAISO II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ASENTAMIENTO TIERRA PROMETIDA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA RATONERA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LAS CHAMPAS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LAS ILUSIONES","bda":"BLOQUEO PARCIAL SOLO HORARIO AM"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LOMAS DE SANTA FAZ","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LOTIFICACIÓN VILLAS DEL EDEN","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"NUEVA JERUSALÉN","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"PARAÍSO III","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"SAN RAFAEL II","bda":"BLOQUEO PARCIAL (HABILITADO DE LA 12 AV. DE LA 9 CALLE A LA 10 CALLE)"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"SAN RAFAEL LAS COLINAS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"SAN RAFAEL LA LAGUNA II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"NAZARET","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"15 DE DICIEMBRE","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA BOMBA PARAISO II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL EDEN PARAISO II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL MIRADOR PARAISO II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LUZ Y ESPERANZA PARAISO II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LAS LADERAS PARAISO II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LAS MARINAS PARAISO II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LAS PUERTAS DEL JARDIN PARAISO II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ASENT. EL BOSQUE","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA RENACIMIENTO MUNICIPAL","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA LOMAS DE LA BARREDA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LO DE RODRIGUEZ","bda":"BLOQUEO PARCIAL (HABILITADO SECTOR 1, 2 Y 3 (SOLO HORARIO AM))"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ALAMEDA 1","bda":"BLOQUEO PARCIAL HABILITADO EN HORARIO AM, DE LA 17 AVENIDA A LA 25 AVENIDA, 14 CALLE Y 15 CALLE, SOBRE CALLE PRINCIPAL SIN INGRESAR A CALLEJONES ."},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ALAMEDA 2","bda":"BLOQUEO PARCIAL HABILITADO EN HORARIO AM, DE LA 17 AVENIDA A LA 25 AVENIDA, 14 CALLE Y 15 CALLE, SOBRE CALLE PRINCIPAL SIN INGRESAR A CALLEJONES ."},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ALAMEDA 3","bda":"BLOQUEO PARCIAL HABILITADO EN HORARIO AM, DE LA 17 AVENIDA A LA 25 AVENIDA, 14 CALLE Y 15 CALLE, SOBRE CALLE PRINCIPAL SIN INGRESAR A CALLEJONES ."},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ALAMEDA 4","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL CERRITO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL PARAISO 1","bda":"HABILITADO AM SOLO CALLE PRINCIPAL (12 CALLE)"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LAS TAPIAS","bda":"HORARIO AM"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LO DE RODRÍGUEZ","bda":"BLOQUEO PARCIAL (HABILITADO EL SECTOR 1, 2 Y 3 (SOLO HORARIO AM))"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LOMAS LA BARREDA","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL PARAISO 2","bda":"BLOQUEO PARCIAL HABILITADO EN HORARIO AM, SOLO CALLE PRINCIPAL DE LA 8 CALLE A LA 12 CALLE, 25 Y 26 AVENIDA, SIN INGRESAR A CALLEJONES."},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"SAN RAFAEL 3","bda":"BLOQUEO PARCIAL, HORARIO AM (BLOQUEADO COLINAS III ANEXO LAS TORRES)"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL ROSARIO","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ANEXO EL ROSARIO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LAS MONJITAS","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"BARRIO MODERNO","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ASENTAMIENTO LA ARENERA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ASENTAMIENTO NUEVO AMANECER","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"SANTA MARIA DE LA PAZ I","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"SANTA MARIA DE LA PAZ II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"SANTA MARÍA DE LA PAZ III","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LOMA BLANCA","bda":"HABILITADO AM SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LOS BARBEROS/SECTOR BARBEROS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"FINCA RODRIGUEZ","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA HONDONADA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"14 DE OCTUBRE","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COMUNIDAD LA PAZ","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL ESFUERZO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL GALLITO","bda":"HABILITADO AM SOLO 12 Y 13 CALLE PRINCIPAL HASTA EL MERCADO, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL INCIENSO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL PALMAR","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL RECUERDO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL RELLENO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA LIBERTAD","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA RUEDITA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA TRINIDAD","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LAS CALAVERAS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"NUEVO AMANECER","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ORALIA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ZONA 3","bda":"BLOQUEO PARCIAL (BLOQUEADO COLINDANCIAS AL BASURERO Y CALLES ALEDAÑAS)"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA ARGUETA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"15 DE AGOSTO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"5 DE OCTUBRE","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL EDEN","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL ESFUERZO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL LIMONCITO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA FUENTE","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA LIMONADA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA PALMITA","bda":"BLOQUEO PARCIAL (BLOQUEADO DE LA 18 AV. A LA 22 AV. Y CALLES ALEDAÑAS A LA LIMONADA)"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LOURDES","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"19 DE MAYO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"3 DE MAYO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ANEXO BARRIO SAN ANTONIO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ANEXO SAN JUAN DE DIOS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"BERGER I","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"BERGER II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"BUENA VISTA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"DIVINA PASTORA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL BOSQUE BARRIO SAN ANTONIO","bda":"HORARIO AM"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL CARMEN","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL CARMEN 2","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL ESFUERZO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL QUINTANAL","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"JESUS DE LA BUENA ESPERANZA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA PAZ","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LOS POCITOS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"MONROY Y BOSQUE","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"NUEVA JERUSALÉN","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"PROYECTO EL CARMEN","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"SANTIAGO DE LOS CABALLEROS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"TECUN UMAN","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ZONA 6","bda":"BLOQUEADO TODOS LOS ASENTAMIENTOS BAJO EL PUENTE BELICE"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA MARTINICO","bda":"BLOQUEO PARCIAL (HABILITADO DE LA 9 AVENIDA A LA 13 AVENIDA (SOLO HORARIO AM))"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA 30 DE JUNIO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA SAN JUAN DE DIOS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA NORUEGA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"10 D MAYO ANEXO AMPARO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"21 DE NOVIEMBRE","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"24 DE DICIEMBRE","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"26 DE JULIO AMPARO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"28 DE JULIO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"4 DE AGOSTO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"4 DE FEBRERO","bda":"HABILITADO SOLO 30 AVENIDA SOLO CALLES PRINCIPALES EN HORARIO AM"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"6 DE AGOSTO GRANIZO 2","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ALFA NUEVA GENERACIÓN AMPARO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ANEXO 4 DE FEBRERO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ANEXO MARIO JULIO SALAZAR","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"BETHANIA","bda":"SOLO HORARIO AM"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"BETHANIA II","bda":"SOLO HORARIO AM"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"BRISAS DEL CAMPO AMPARO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL CERRITO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL ESFUERZO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL GRANIZO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL GRANIZO I","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL GRANIZO II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL GRANIZO III","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL TANQUE BETHANIA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL UNIVERSO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EMANUEL AMPARO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"JOSUÉ 1:9","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA ESPERANZA LA AMPARO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA JOYITA AMPARO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA VERBENA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA VERBENA LA JOYA 1","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA VERBENA LA JOYA 2","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA VERBENA LA JOYA 3","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA VERBENA LA JOYA 4","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LA VERBENA LA JOYA 5","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LAS MARGARITAS BETHANIA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LAS TORRES","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"LEON DE JUDA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"MADRE DORMIDA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"MARIA TERESA CABALLERO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA MARIO JULIO SALAZAR","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ASENTAMIENTO MARIO JULIO SALAZAR","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"MARTÍNEZ DE LEJARZA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"MIRADOR AMPARO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"NUEVO AMANECER","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"PRIMAVERA AMPARO 2","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"REGALO DE DIOS AMPARO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"SAN FRANCISCO DE ASIS","bda":"SOLO CALLES PRINCIPALES EN HORARIO AM, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"SANTA RITA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"SECTOR LA ISLA GRANIZO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"SHELL","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"VERBENA RANCHERÍA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"WENDY BERGER","bda":"BLOQUEO PARCIAL (HABILITADO CALLES PRINCIPALES (HORARIO AM))"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL AMPARO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA EL AMPARO 1","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA EL AMPARO 2","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA NIÑO DORMIDO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA EL INCIENSO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA OTTEN PRADO","bda":"SOLO HORARIO AM"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA SAKERTY 1","bda":"SOLO HORARIO AM ( SOLO APLICA CALLE PRINCIPAL NO APLICAN CALLEJONES)"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA SAKERTY 2","bda":"SOLO HORARIO AM ( SOLO APLICA CALLE PRINCIPAL NO APLICAN CALLEJONES)"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA TECUN UMAN","bda":"SOLO HORARIO AM"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA TECUN UMAN I","bda":"SOLO HORARIO AM"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA TECUN UMAN II","bda":"SOLO HORARIO AM"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"COLONIA TECUN UMAN III","bda":"SOLO HORARIO AM"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"6 DE OCTUBRE","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"ASENTAMIENTO GALILEA / ANEXO AMPARO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"GUATEMALA","town":"EL INFIERNITO","bda":"BLOQUEO PARCIAL (BLOQUEADO DE LA 36 Y 37 CALLE 8 Y 9 AV.)"},{"department":"GUATEMALA","municipality":"MIXCO","town":"MUNICIPAL","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"MIXCO","town":"TIERRA BLANCA O RÍO SECO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"MIXCO","town":"ASENTAMIENTO EL HOYO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"MIXCO","town":"CAROLINGIA","bda":"HABILITADO AM SOLO CALLE PRINCIPAL QUE DIRIGE A COLONIA EL MILAGRO, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"MIXCO","town":"CAROLINGIA I","bda":"HABILITADO HORARIO AM SOLO 29 CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"MIXCO","town":"CAROLINGIA II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"MIXCO","town":"LO DE BRAN III","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"MIXCO","town":"SACOJ CHIQUITO","bda":"HABILITADO HORARIO AM SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"MIXCO","town":"SACOJ GRANDE","bda":"HABILITADO HORARIO AM SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"MIXCO","town":"SAN JOSECITO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"MIXCO","town":"EL MILAGRO","bda":"BLOQUEO PARCIAL (BLOQUEADO DE LA CH - ZZ - (X ANEXOS AL MILAGRO))"},{"department":"GUATEMALA","municipality":"MIXCO","town":"CIUDAD SATÉLITE","bda":"BLOQUEADO * LA ISLA, LADERAS Y BARRANCOS"},{"department":"GUATEMALA","municipality":"MIXCO","town":"EL AGUACATE","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"MIXCO/CHINAUTLA","town":"VILLAS DEL MILAGRO","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"MIXCO/CHINAUTLA","town":"BRISAS DEL MILAGRO","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"MIXCO/CHINAUTLA","town":"PLANES DEL MILAGRO","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"PALENCIA","town":"ALDEA EL TRIUNFO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"PALENCIA","town":"ALDEA EL SOCORRO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"PALENCIA","town":"ALDEA AGUA TIBIA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"PALENCIA","town":"CANTON AGUA TIBIA","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"SAN JOSÉ PINULA","town":"CARRETERA HACIA MATAQUESCUINTLA","bda":"BLOQUEO PARCIAL (HABILITADO CALLE ASFALTADA - BLOQUEADO TERRACERÍA)"},{"department":"GUATEMALA","municipality":"SAN JOSÉ PINULA","town":"EL CEDRITO ALDE LAS NUBES","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"SAN JOSÉ PINULA","town":"ALDEA CONCEPCION PINULA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"SANTA CATARINA PINULA","town":"SECTOR EL CERRITO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"SAN MIGUEL PETAPA","town":"CALLEJÓN GALIZ","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"SAN MIGUEL PETAPA","town":"CERRITO DE SANTA INES","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"SAN PEDRO AYAMPUC","town":"ALTOS DE SANTA MARÍA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"SAN PEDRO AYAMPUC","town":"BRISAS DE SAN PEDRO I","bda":"HORARIO AM, SE TRABAJARÁ ÚNICAMENTE CALLE PRINCIPAL DEL SUPERMERCADO SUMA Y CALLE DEL MERCADO HASTA LA CUCHILLA DONDE ESTA EL POZO LOMAS DE SAN JOSÉ 1"},{"department":"GUATEMALA","municipality":"SAN PEDRO AYAMPUC","town":"BRISAS DE SAN PEDRO II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"SAN PEDRO AYAMPUC","town":"CHAN 1 Y 2","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"SAN PEDRO AYAMPUC","town":"CUMBRE DEL GUAYABO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"SAN PEDRO AYAMPUC","town":"JUAN GERARDI","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"SAN PEDRO AYAMPUC","town":"LOS ALTARCITOS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"SAN PEDRO AYAMPUC","town":"SAN JOSÉ NACAHUIL","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"SAN PEDRO AYAMPUC","town":"PRADOS DE LA LAGUNILLA","bda":"HABILITADO EN HORARIO AM, 1 CUADRA ANTES DE LA BOMBA DE AGUA. (HASTA LA 8AV. MANZANA 15)"},{"department":"GUATEMALA","municipality":"SAN PEDRO AYAMPUC","town":"LA LEYENDA SECTOR 1 Y SECTOR 2","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"SAN PEDRO AYAMPUC","town":"LOMAS DE SAN JOSÉ","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"SAN PEDRO AYAMPUC","town":"EL CARRIZAL","bda":"HABILITADO, SE ATIENDEN VERIFICACIONES HASTA LAS 15:00 PM"},{"department":"GUATEMALA","municipality":"SAN PEDRO AYAMPUC","town":"VISTAS DE SAN LUIS SECTOR 1 Y 2","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"SAN PEDRO AYAMPUC","town":"LLANOS DE SANTA MARIA 1","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"SAN PEDRO AYAMPUC","town":"LA JULIETA","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"SAN PEDRO AYAMPUC","town":"LOTIFICACIÓN CANAÁN","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"SAN PEDRO AYAMPUC","town":"LOS VADOS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"SAN PEDRO AYAMPUC","town":"LA CRUZ DE LOS VADOS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"SANTA ELENA BARILLAS EL JOCOTILLO","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"SANTA ELENA BARILLAS ALDEA LOS DOLORES","bda":"HABILITADO"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"CERRITOS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"EL ZAPOTE","bda":"HABILITADO HORARIO AM, SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"EL ARENAL","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"MONJA BLANCA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"RUSTRIÁN","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"CERRITOS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"PORVENIR EL CENTRO","bda":"HABILITADO AM SOLO CALLE PRINCIPAL HASTA LA ESTACIÓN DE BUSES, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"EL PORVENIR","bda":"HABILITADO HORARIO AM, SOLO CALLE PRINCIPAL HASTA LA ESTACIÓN DE BUSES, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"BOCA DEL MONTE COLONIA SANTA ANITA","bda":"BLOQUEO PARCIAL (HABILITADO DE LA 1 CALLE A 4 CALLE Y 4 AVENIDA A 6 AVENIDA SOBRE CALLES PRINCIPALES, NO CALLEJONES (HORARIO AM)"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"BOCA DEL MONTE COLONIA EL ROSARIO","bda":"HABILITADO AM SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"EL PORVENIR","bda":"HABILITADO AM SOLO CALLE PRINCIPAL HASTA LA ESTACIÓN DE BUSES, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"EL PORVENIR SECTOR LA PEDRERA Y EL CEMENTERIO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"SANTA GERTRUDIS 2","bda":"HABILITADO AM SOLO CALLE PRINCIPAL ASFALTADA, NO APLICAN CALLEJONES Y CALLES DE TERRACERÍA"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"BELLO ATARDECER/CHICHIMECAS","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"ALDEA CHICHIMECAS","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"CALLEJONES DE LÍNEA FÉRREA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"ALDEA EL PORVENIR SECTOR LA PEDRERA Y EL CEMENTERIO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"SANTA GERTRUDIS 1","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"BELLO ATARDECER/CHICHIMECAS","bda":"BLOQUEO PARCIAL (HABILITADO EL SECTOR LA BOMBA EN HORARIO AM)"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"EL ZAPOTE","bda":"BLOQUEO PARCIAL (HABILITADO CALLE PRINCIPAL ASFALTADA)"},{"department":"GUATEMALA","municipality":"VILLA CANALES","town":"ALDEA EL PORVENIR CENTRO","bda":"HABILITADO AM SOLO CALLE PRINCIPAL HASTA LA ESTACIÓN DE BUSES, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"PLAN GRANDE","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"8 DE MARZO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"ANEXO EL ESFUERZO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"ANEXO MEZQUITAL","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"CIUDAD REAL II","bda":"HABILITADO AM HASTA EL CAMPO DE FUTBOL, (BLOQUEADO LÍNEA FÉRREA, SECTORES Y LOTES)"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"EL BÚCARO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"EL ESFUERZO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"EL MEZQUITAL","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"GRANJA GUTIÉRREZ","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"JOYA DEL MEZQUITAL","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"LA ESPERANZA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"LA ISLA VILLA LOBOS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"LAS MARGARITAS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"MONTE DE LOS OLIVOS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"NUEVA ESPERANZA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"TIERRA SANTA 1 Y 2","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"TRES BANDERAS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"UNIDOS POR LA PAZ","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"VISTA AZUL VILLA LOBOS II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"VILLA LOBOS III","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"VILLA LOBOS I","bda":"HABILITADO AM SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"ANEXO VILLALOBOS 2","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"EL ÉXODO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"LUZ DE CRISTO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"ANEXO EL ÉXODO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"ASENTAMIENTO LA UNION","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"ASENTAMIENTO PATRICIA DE ARZU","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"LOMAS DE VILLA LOBOS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"VILLA LOBOS 2","bda":"BLOQUEO PARCIAL (EXCEPTO CALLE PRINCIPAL HASTA 3 AVENIDA Y 54 CALLE, SOLO CALLE PRINCIPAL NO CALLEJONES, HORARIO AM)"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"COLONIA CANDELARIA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"AMPLIACIÓN SOLANO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"ANIBAL ARCHILA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"CARMEN DEL MONTE","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"SANTA ISABEL 2","bda":"BLOQUEADO * ANEXOS ALEDAÑOS, ANEXO EMANUEL, SECTOR DEL 21 AL 24 Y NO CALLEJONES"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"SANTA ISABEL 1","bda":"BLOQUEADO CALLEJONES Y CALLES SIN ASFALTO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"ANEXO EL ESFUERZO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"LAS VICTORIAS - PARTE ALTA MARIO ALIOTO","bda":"HABILITADO AM SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"LAS VICTORIAS","bda":"HABILITADO AM SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"ALTOS DE PRIMAVERA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"BRISAS DEL LAGO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"LA PAZ","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"MÁRTIRES DEL PUEBLO","bda":"HABILITADO AM SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"VALLE DE NAZARETH","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"COLONIA MARIO ALIOTO PLANTA ALTA","bda":"HABILITADO AM SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"ASENTAMIENTO PRIMAVERA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"MARIANITA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"14 DE JUNIO CIUDAD PERONIA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"15 DE JULIO CIUDAD PERONIA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"26 DE JUNIO CIUDAD PERONIA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"30 DE JUNIO CIUDAD PERONIA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"30 DE NOVIEMBRE CIUDAD PERONIA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"EL GRAN MIRADOR","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"LA ROTONDA TERRAZAS III","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"NUEVA ESPERANZA PERONIA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"NUEVO AMANECER","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"OASIS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"TERRAZAS DE SAN CRISTÓBAL II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"TERRAZAS II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"EL MIRADOR DE SAN CRISTÓBAL","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"TERRAZAS DE SAN CRISTÓBAL I","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"TERRAZAS DE SAN CRISTÓBAL III","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"VILLAS DEL AMANECER","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"VILLAS DEL AMANECER I","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"VILLAS DEL AMANECER II","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"CIUDAD PERONIA","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"RESIDENCIALES JERUSALÉN","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"ALDEA EL TABLÓN","bda":"HORARIO AM"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"BRISAS DE BÁRCENAS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"LAS NUBES BÁRCENAS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"ASENTAMIENTO PLATANITO BÁRCENAS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"LOS OLIVOS BÁRCENAS","bda":"HABILITADO AM SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"LA BENDICIÓN DE DIOS 1 Y 2","bda":"HABILITADO AM"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"REGALITO DE DIOS /LOS CEDROS","bda":"HABILITADO AM SOLO CALLE PRINCIPAL, NO APLICAN CALLEJONES"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"El TABLÓN","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"HUERTAS","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"JARDIN DEL EDEN","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"FINCA PARAISO","bda":"BLOQUEADO"},{"department":"GUATEMALA","municipality":"VILLA NUEVA","town":"CASERIO EL CALVARIO","bda":"BLOQUEADO"}]};




// -----------------------------
// RESOLUCIÓN DE UBICACIÓN GOOGLE MAPS
// Acepta enlaces completos o cortos maps.app.goo.gl y devuelve lat/lng.
// Solo se siguen hosts de Google para evitar SSRF.
// -----------------------------
function parseCoordinatesFromText(value) {
  const text = String(value || "");
  const patterns = [
    /@(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)(?:,|\b)/,
    /!3d(-?\d{1,2}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/,
    /(?:[?&](?:q|query|ll|center)=)(-?\d{1,2}(?:\.\d+)?)(?:,|%2C)(-?\d{1,3}(?:\.\d+)?)/i,
    /"(?:lat|latitude)"\s*:\s*(-?\d{1,2}(?:\.\d+)?)[\s\S]{0,120}?"(?:lng|lon|longitude)"\s*:\s*(-?\d{1,3}(?:\.\d+)?)/i,
    /(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})/
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (!m) continue;
    const lat = Number(m[1]), lng = Number(m[2]);
    if (Number.isFinite(lat) && lat >= -90 && lat <= 90 && Number.isFinite(lng) && lng >= -180 && lng <= 180) return { lat, lng };
  }
  return null;
}
function allowedMapsHost(hostname) {
  const h = String(hostname || "").toLowerCase();
  return h === "maps.app.goo.gl" || h === "goo.gl" || h === "maps.google.com" || h === "www.google.com" || h === "google.com" || h.endsWith(".google.com") || h.endsWith(".google.com.gt");
}
async function resolveGoogleMapsLocation(input) {
  const raw = String(input || "").trim();
  if (!raw) throw new Error("Ingresa el enlace de ubicación de Google Maps.");
  const direct = parseCoordinatesFromText(raw);
  if (direct) return { ...direct, url: raw, resolved_url: raw };
  let current;
  try { current = new URL(raw).toString(); } catch { throw new Error("El enlace de ubicación no es válido."); }
  let parsed = new URL(current);
  if (!allowedMapsHost(parsed.hostname)) throw new Error("Usa un enlace de Google Maps.");
  const headers = { "user-agent": "Mozilla/5.0 (compatible; CrediZas/1.0)", "accept": "text/html,application/xhtml+xml" };
  for (let i = 0; i < 6; i++) {
    parsed = new URL(current);
    if (!allowedMapsHost(parsed.hostname)) throw new Error("La redirección salió de Google Maps.");
    let res;
    try { res = await fetch(current, { redirect: "manual", headers }); } catch { break; }
    const loc = res.headers.get("location");
    if (loc) {
      current = new URL(loc, current).toString();
      const c = parseCoordinatesFromText(current);
      if (c) return { ...c, url: raw, resolved_url: current };
      continue;
    }
    try {
      const text = (await res.text()).slice(0, 1_500_000);
      const c = parseCoordinatesFromText(current + "\n" + text);
      if (c) return { ...c, url: raw, resolved_url: current };
    } catch {}
    break;
  }
  try {
    const res = await fetch(raw, { redirect: "follow", headers });
    const finalUrl = res.url || current;
    let c = parseCoordinatesFromText(finalUrl);
    if (c) return { ...c, url: raw, resolved_url: finalUrl };
    const text = (await res.text()).slice(0, 1_500_000);
    c = parseCoordinatesFromText(finalUrl + "\n" + text);
    if (c) return { ...c, url: raw, resolved_url: finalUrl };
  } catch {}
  throw new Error("No se pudieron obtener latitud y longitud desde ese enlace. Abre el lugar en Google Maps y usa Compartir → Copiar enlace.");
}

// -----------------------------
// PROTECCIÓN DE CUOTA R2
// Cortacircuito interno al 80% del nivel gratuito de R2 Standard.
// Se usa una ventana móvil de 31 días para operaciones y un contador
// conservador de bytes almacenados por esta aplicación.
// -----------------------------
const R2_QUOTA_DEFAULTS = {
  storage_bytes: 8_000_000_000, // 80% de 10 GB
  class_a_31d: 800_000,         // 80% de 1,000,000
  class_b_31d: 8_000_000        // 80% de 10,000,000
};
const R2_QUOTA_PREFIX = "quota:r2:";

function r2QuotaLimits(env) {
  const num = (v, fallback) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : fallback; };
  return {
    storage_bytes: num(env.R2_MAX_STORAGE_BYTES, R2_QUOTA_DEFAULTS.storage_bytes),
    class_a_31d: num(env.R2_MAX_CLASS_A_31D, R2_QUOTA_DEFAULTS.class_a_31d),
    class_b_31d: num(env.R2_MAX_CLASS_B_31D, R2_QUOTA_DEFAULTS.class_b_31d)
  };
}

function r2QuotaEnabled(env) {
  return String(env.R2_QUOTA_ENABLED ?? "true").toLowerCase() !== "false";
}

function utcDayKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function recentUtcDays(count = 31) {
  const out = [];
  const now = new Date();
  now.setUTCHours(0,0,0,0);
  for (let i = 0; i < count; i++) {
    const d = new Date(now.getTime() - i * 86400000);
    out.push(utcDayKey(d));
  }
  return out;
}

async function getR2QuotaUsage(env) {
  const limits = r2QuotaLimits(env);
  if (!env.CREDIZAS_KV) {
    return { ok:false, blocked:true, reason:"CREDIZAS_KV no disponible para controlar la cuota R2.", limits, storage_bytes:0, class_a_31d:0, class_b_31d:0 };
  }
  const storage = await kvGetJson(env, R2_QUOTA_PREFIX + "storage") || { bytes:0 };
  const days=recentUtcDays(31),dayKey=R2_QUOTA_PREFIX+"day:"+days[0];
  // Only past days are cached; the current counter and storage are read for every reservation.
  const historical=await cachedRead(env,"r2-history:"+days[0],300000,async()=>{
    const rows=await kvReadMany(env,days.slice(1).map(d=>R2_QUOTA_PREFIX+"day:"+d));
    return {a:rows.reduce((n,r)=>n+Number(r?.class_a||0),0),b:rows.reduce((n,r)=>n+Number(r?.class_b||0),0)};
  });
  const day=await kvGetJson(env,dayKey)||{class_a:0,class_b:0};
  const classA=historical.a+Number(day.class_a||0),classB=historical.b+Number(day.class_b||0);
  const storageBytes = Math.max(0, Number(storage.bytes || 0));
  const blocked = storageBytes >= limits.storage_bytes || classA >= limits.class_a_31d || classB >= limits.class_b_31d;
  const result = {
    ok:true, blocked,
    reason: blocked ? "R2 bloqueado preventivamente: se alcanzó el límite interno de seguridad (80%)." : null,
    storage_bytes: storageBytes,
    class_a_31d: classA,
    class_b_31d: classB,
    pct_storage: Math.min(100, storageBytes / limits.storage_bytes * 80),
    pct_class_a: Math.min(100, classA / limits.class_a_31d * 80),
    pct_class_b: Math.min(100, classB / limits.class_b_31d * 80),
    limits
  };
  Object.defineProperty(result,"dayCounter",{value:day});Object.defineProperty(result,"counterKey",{value:dayKey});return result;
}

async function reserveR2Usage(env, { class_a = 0, class_b = 0, storage_delta = 0 } = {}) {
  if (!r2QuotaEnabled(env)) return { ok:true, disabled:true };
  const usage = await getR2QuotaUsage(env);
  if (!usage.ok) return usage;
  const next = {
    storage_bytes: Math.max(0, usage.storage_bytes + Number(storage_delta || 0)),
    class_a_31d: usage.class_a_31d + Number(class_a || 0),
    class_b_31d: usage.class_b_31d + Number(class_b || 0)
  };
  if (next.storage_bytes > usage.limits.storage_bytes) return { ok:false, blocked:true, reason:"R2 detenido: el almacenamiento alcanzaría el 80% de la cuota gratuita.", usage, next };
  if (next.class_a_31d > usage.limits.class_a_31d) return { ok:false, blocked:true, reason:"R2 detenido: las operaciones Clase A alcanzarían el 80% de la cuota gratuita.", usage, next };
  if (next.class_b_31d > usage.limits.class_b_31d) return { ok:false, blocked:true, reason:"R2 detenido: las operaciones Clase B alcanzarían el 80% de la cuota gratuita.", usage, next };

  const dayKey = R2_QUOTA_PREFIX + "day:" + utcDayKey();
  const day = usage.counterKey===dayKey?usage.dayCounter:(await kvGetJson(env,dayKey)||{class_a:0,class_b:0});
  day.class_a = Number(day.class_a || 0) + Number(class_a || 0);
  day.class_b = Number(day.class_b || 0) + Number(class_b || 0);
  day.updated_at = new Date().toISOString();
  await kvPutJson(env, dayKey, day, { expirationTtl: 40 * 86400 });

  if (storage_delta) {
    await kvPutJson(env, R2_QUOTA_PREFIX + "storage", { bytes:next.storage_bytes, updated_at:new Date().toISOString() });
  }
  return { ok:true, usage:next, limits:usage.limits };
}

function r2QuotaBlockedResponse(result) {
  return json({
    ok:false,
    error: result?.reason || "R2 bloqueado por protección de cuota.",
    code:"R2_QUOTA_GUARD",
    quota: result?.usage || result?.next || null
  }, 507);
}

// -----------------------------
// CAMPOS ETAPA 1: PRECALIFICACIÓN
// Solo identidad extraíble del DPI.
// Los demás datos se completan/revisan manualmente en la interfaz.
// -----------------------------
const STAGE1_FIELDS = [
  ["datos_basicos.nombre_completo", "Nombre completo"],
  ["datos_basicos.numero_dpi", "Número de DPI"],
  ["datos_basicos.fecha_nacimiento", "Fecha de nacimiento"],
  ["datos_basicos.nit", "NIT, solo si aparece explícitamente"],
  ["datos_basicos.estado_civil", "Estado civil, solo si aparece explícitamente en el DPI"],
  ["datos_basicos.nombre_conyuge", "Nombre del cónyuge (si aplica), solo si aparece explícitamente"],
  ["datos_basicos.genero", "Género, únicamente si aparece escrito explícitamente en el DPI"]
];

const STAGE1_KEYS = STAGE1_FIELDS.map(x => x[0]);

const STAGE1_SCHEMA = {
  type: "object",
  properties: {
    documents: {
      type: "array",
      items: {
        type: "object",
        properties: {
          file_index: { type: "integer" },
          side: { type: "string", enum: ["anverso", "reverso", "no_determinado"] },
          confidence: { type: "number", minimum: 0, maximum: 1 }
        },
        required: ["file_index", "side", "confidence"],
        additionalProperties: false
      }
    },
    dpi_quality: {
      type: "object",
      properties: {
        anverso_legible: { type: "boolean" },
        reverso_legible: { type: "boolean" },
        vigencia: {
          type: "string",
          enum: ["vigente", "vencido", "no_determinado"]
        },
        estado_visual: {
          type: "string",
          enum: ["adecuado", "danado", "no_determinado"]
        },
        notes: { type: "array", items: { type: "string" } }
      },
      required: ["anverso_legible", "reverso_legible", "vigencia", "estado_visual", "notes"],
      additionalProperties: false
    },
    fields: {
      type: "array",
      items: {
        type: "object",
        properties: {
          key: { type: "string", enum: STAGE1_KEYS },
          value: { type: ["string", "null"] },
          normalized_value: { type: ["string", "null"] },
          confidence: { type: "number", minimum: 0, maximum: 1 },
          source_files: { type: "array", items: { type: "integer" } },
          status: { type: "string", enum: ["found", "uncertain", "conflict"] },
          notes: { type: ["string", "null"] }
        },
        required: [
          "key","value","normalized_value","confidence",
          "source_files","status","notes"
        ],
        additionalProperties: false
      }
    },
    warnings: { type: "array", items: { type: "string" } }
  },
  required: ["documents", "dpi_quality", "fields", "warnings"],
  additionalProperties: false
};

// -----------------------------
// CAMPOS ETAPA 2: DOCUMENTOS + RESTO DEL FORMULARIO
// No repetir campos ya capturados en la Etapa 1.
// -----------------------------
const STAGE2_FIELDS = [
  ["domicilio.direccion_completa", "Dirección completa del domicilio"],
  ["digitacion.nombre_empresa", "Nombre de empresa / institución"],
  ["digitacion.giro_oficio", "Giro comercial / actividad / oficio"],
  ["digitacion.direccion_empresa", "Dirección de empresa / negocio / actividad"],
  ["digitacion.telefono_empresa", "Teléfono de empresa / negocio / actividad"],
  ["digitacion.antiguedad", "Antigüedad laboral / negocio / oficio / remesas"]
];

const STAGE2_KEYS = STAGE2_FIELDS.map(x => x[0]);

const STAGE2_SCHEMA = {
  type: "object",
  properties: {
    documents: {
      type: "array",
      items: {
        type: "object",
        properties: {
          file_index: { type: "integer" },
          group: { type: "string", enum: ["selfie", "domicilio", "ingresos"] },
          document_type: {
            type: "string",
            enum: [
              "selfie_con_dpi",
              "recibo_luz",
              "recibo_agua",
              "constancia_municipal",
              "constancia_laboral",
              "carta_ingresos",
              "boleta_pago",
              "constancia_jubilacion",
              "constancia_ingresos_independiente",
              "otro",
              "no_identificado"
            ]
          },
          confidence: { type: "number", minimum: 0, maximum: 1 }
        },
        required: ["file_index", "group", "document_type", "confidence"],
        additionalProperties: false
      }
    },
    selfie_check: {
      type: "object",
      properties: {
        persona_visible: { type: "boolean" },
        dpi_visible_junto_al_rostro: { type: "boolean" },
        texto_dpi_comparable: {
          type: "string",
          enum: ["coincide", "no_coincide", "insuficiente"]
        },
        notes: { type: "array", items: { type: "string" } }
      },
      required: ["persona_visible", "dpi_visible_junto_al_rostro", "texto_dpi_comparable", "notes"],
      additionalProperties: false
    },
    domicile_consistency: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["consistent", "possible_conflict", "insufficient"] },
        notes: { type: "array", items: { type: "string" } }
      },
      required: ["status", "notes"],
      additionalProperties: false
    },
    income_consistency: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["consistent", "possible_conflict", "insufficient", "not_applicable"] },
        notes: { type: "array", items: { type: "string" } }
      },
      required: ["status", "notes"],
      additionalProperties: false
    },
    fields: {
      type: "array",
      items: {
        type: "object",
        properties: {
          key: { type: "string", enum: STAGE2_KEYS },
          value: { type: ["string", "null"] },
          normalized_value: { type: ["string", "null"] },
          confidence: { type: "number", minimum: 0, maximum: 1 },
          source_files: { type: "array", items: { type: "integer" } },
          status: { type: "string", enum: ["found", "uncertain", "conflict"] },
          notes: { type: ["string", "null"] }
        },
        required: ["key", "value", "normalized_value", "confidence", "source_files", "status", "notes"],
        additionalProperties: false
      }
    },
    warnings: { type: "array", items: { type: "string" } }
  },
  required: ["documents", "selfie_check", "domicile_consistency", "income_consistency", "fields", "warnings"],
  additionalProperties: false
};

// -----------------------------
// UTILIDADES HTTP / ARCHIVOS
// -----------------------------
function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

function html(body) {
  return new Response(body, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin"
    }
  });
}

function getOpenAIKey(env) {
  let key = String(env.OPENAI_API_KEY || "").trim();
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1).trim();
  }
  key = key.replace(/^Bearer\s+/i, "").trim();
  if (!key) throw new Error("OPENAI_API_KEY no está configurada.");
  return key;
}

function bytesToBase64(bytes) {
  let out = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(out);
}

function extensionOf(name) {
  const m = String(name || "").toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : "";
}

function inferMime(file) {
  if (file.type) return file.type;
  const ext = extensionOf(file.name);
  const map = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
    pdf: "application/pdf", doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    rtf: "application/rtf", odt: "application/vnd.oasis.opendocument.text", txt: "text/plain"
  };
  return map[ext] || "application/octet-stream";
}

function isDirectImage(file) {
  return ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(inferMime(file));
}

function isPdf(file) {
  return inferMime(file) === "application/pdf";
}

async function fileToDataUrl(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return `data:${inferMime(file)};base64,${bytesToBase64(bytes)}`;
}

async function appendFileToOpenAIContent(content, file, label, env) {
  content.push({
    type: "input_text",
    text: label
  });

  const dataUrl = await fileToDataUrl(file);
  const mime = inferMime(file);

  if (
    mime === "image/jpeg" ||
    mime === "image/png" ||
    mime === "image/webp" ||
    mime === "image/gif"
  ) {
    const imageDetail =
      env && env.IMAGE_DETAIL
        ? env.IMAGE_DETAIL
        : "high";

    content.push({
      type: "input_image",
      image_url: dataUrl,
      detail: imageDetail
    });

    return;
  }

  const fileItem = {
    type: "input_file",
    filename: file && file.name ? file.name : "documento",
    file_data: dataUrl
  };

  if (mime === "application/pdf") {
    fileItem.detail =
      env && (env.PDF_DETAIL || env.IMAGE_DETAIL)
        ? (env.PDF_DETAIL || env.IMAGE_DETAIL)
        : "high";
  }

  content.push(fileItem);
}

function extractOutputText(apiResult) {
  const parts = [];
  for (const item of apiResult.output || []) {
    if (item.type !== "message") continue;
    for (const c of item.content || []) {
      if (c.type === "output_text" && typeof c.text === "string") parts.push(c.text);
    }
  }
  return parts.join("\n").trim();
}

function assertSupportedFiles(files, { imagesOnly = false, maxFiles = 6, maxEachMB = 12, maxTotalMB = 30 } = {}) {
  if (!files.length) throw new Error("No se recibieron archivos.");
  if (files.length > maxFiles) throw new Error(`Máximo ${maxFiles} archivos.`);

  const allowedMime = new Set([
    "image/jpeg", "image/png", "image/webp", "image/gif",
    "application/pdf", "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/rtf", "text/rtf", "application/vnd.oasis.opendocument.text", "text/plain"
  ]);
  const allowedExt = new Set(["jpg", "jpeg", "png", "webp", "gif", "pdf", "doc", "docx", "rtf", "odt", "txt"]);

  let total = 0;
  for (const f of files) {
    const mime = inferMime(f);
    const ext = extensionOf(f.name);
    if (imagesOnly && !isDirectImage(f)) throw new Error(`${f.name}: para DPI utiliza una imagen JPG, PNG, WEBP o GIF.`);
    if (!allowedMime.has(mime) && !allowedExt.has(ext)) throw new Error(`Formato no permitido: ${f.name}`);
    if (f.size > maxEachMB * 1024 * 1024) throw new Error(`${f.name} supera ${maxEachMB} MB.`);
    total += f.size;
  }
  if (total > maxTotalMB * 1024 * 1024) throw new Error(`La carga total supera ${maxTotalMB} MB.`);
}

// -----------------------------
// OPENAI RESPONSES
// -----------------------------
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function safeJsonParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function fetchOpenAIWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort("timeout"), timeoutMs);

  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function callStructuredOpenAI({
  env,
  content,
  schema,
  schemaName,
  maxOutputTokens = 2500,
  timeoutMs = 90000
}) {
  const body = {
    model: env.OPENAI_MODEL || MODEL_DEFAULT,
    store: false,
    reasoning: { effort: "none" },
    input: [{ role: "user", content }],
    text: {
      format: {
        type: "json_schema",
        name: schemaName,
        strict: true,
        schema
      }
    },
    max_output_tokens: maxOutputTokens
  };

  const requestOptions = {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${getOpenAIKey(env)}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  };

  const retryableStatuses = new Set([408, 409, 500, 502, 503, 504, 520, 522, 524]);
  let lastError = null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    let r;

    try {
      r = await fetchOpenAIWithTimeout(
        "https://api.openai.com/v1/responses",
        requestOptions,
        timeoutMs
      );
    } catch (err) {
      const timedOut =
        err?.name === "AbortError" ||
        String(err?.message || err || "").toLowerCase().includes("timeout");

      lastError = new Error(
        timedOut
          ? `OpenAI tardó más de ${Math.round(timeoutMs / 1000)} segundos.`
          : `No se pudo conectar con OpenAI: ${err?.message || err}`
      );

      if (attempt < 2) {
        await sleep(800);
        continue;
      }

      throw lastError;
    }

    const raw = await r.text();
    const data = safeJsonParse(raw);
    const requestId = r.headers.get("x-request-id") || null;

    if (r.ok) {
      if (!data) {
        throw new Error(
          `OpenAI respondió HTTP ${r.status}, pero la respuesta no era JSON.` +
          (requestId ? ` Request ID: ${requestId}.` : "")
        );
      }

      const out = extractOutputText(data);
      if (!out) {
        throw new Error(
          "OpenAI no devolvió datos estructurados." +
          (requestId ? ` Request ID: ${requestId}.` : "")
        );
      }

      let parsed;
      try {
        parsed = JSON.parse(out);
      } catch {
        throw new Error(
          "OpenAI respondió, pero el contenido estructurado no pudo convertirse a JSON." +
          (requestId ? ` Request ID: ${requestId}.` : "")
        );
      }

      return {
        parsed,
        request_id: requestId
      };
    }

    const apiMessage =
      data?.error?.message ||
      data?.message ||
      raw?.trim()?.slice(0, 500) ||
      `HTTP ${r.status}`;

    if (r.status === 401) {
      throw new Error("OpenAI rechazó la API key. " + apiMessage);
    }

    if (r.status === 429) {
      throw new Error("OpenAI reportó límite/cuota. " + apiMessage);
    }

    lastError = new Error(
      `OpenAI devolvió HTTP ${r.status}: ${apiMessage}` +
      (requestId ? ` | Request ID: ${requestId}` : "")
    );

    if (attempt < 2 && retryableStatuses.has(r.status)) {
      await sleep(1000);
      continue;
    }

    throw lastError;
  }

  throw lastError || new Error("Error desconocido consultando OpenAI.");
}


function getIncomeSupportPolicy(source, origin, subtype) {
  const s = String(source || "").trim().toUpperCase();
  const o = String(origin || "").trim().toUpperCase();

  if (s === "SALARIO" && o === "SALARIO FORMAL") {
    return {
      required: true,
      code: "SALARIO_FORMAL_REQUIERE_SUSTENTO",
      title: "Debes pedir sustento de ingresos",
      guidance: "Pide constancia o carta laboral, boleta de pago u otro documento que confirme el empleo y el ingreso."
    };
  }

  if (s === "SALARIO" && o === "SALARIO INFORMAL") {
    return {
      required: false,
      code: "SALARIO_INFORMAL_SIN_CONSTANCIA",
      title: "No necesitas pedir constancia de ingresos",
      guidance: "Continúa con los datos de actividad/oficio, dirección, teléfono y antigüedad."
    };
  }

  if (s === "RENTAS" && o === "REMESAS") {
    return {
      required: false,
      code: "REMESAS_SIN_CONSTANCIA",
      title: "No necesitas pedir constancia de ingresos",
      guidance: "Continúa con los datos de la actividad/remesas y antigüedad."
    };
  }

  if (s === "RENTAS" && o === "JUBILADO") {
    return {
      required: true,
      code: "JUBILADO_REQUIERE_SUSTENTO",
      title: "Debes pedir sustento de jubilación",
      guidance: "Pide constancia, comprobante o documento que confirme la jubilación/pensión y el ingreso."
    };
  }

  if (s === "VENTAS" && o === "INDEPENDIENTE FORMAL") {
    return {
      required: true,
      code: "INDEPENDIENTE_FORMAL_REQUIERE_CONSTANCIA",
      title: "Constancia de ingresos obligatoria",
      guidance: "Pide una constancia de ingresos o documento equivalente del cliente independiente formal."
    };
  }

  if (s === "VENTAS" && o === "INDEPENDIENTE INFORMAL") {
    return {
      required: false,
      code: "INDEPENDIENTE_INFORMAL_SIN_SUSTENTO",
      title: "No presenta sustento de ingresos",
      guidance: "No pidas constancia. Completa giro/oficio, dirección, teléfono y antigüedad."
    };
  }

  return {
    required: false,
    code: "SIN_REGLA",
    title: "Sin regla definida",
    guidance: "Revisa la clasificación de ingresos del Paso 1."
  };
}

async function extractStage1({
  dpiFront,
  dpiBack,
  env
}) {
  const prompt = `
TAREA: EXTRAER DATOS DE IDENTIDAD PARA UNA PRECALIFICACIÓN.

ARCHIVOS:
1. DPI ANVERSO.
2. DPI REVERSO.

EXTRAE ÚNICAMENTE CUANDO APAREZCA DE FORMA EXPLÍCITA:
- Nombre completo.
- Número de DPI.
- Fecha de nacimiento.
- NIT, solo si está impreso.
- Estado civil. Solo devuelve SOLTERO, CASADO o VIUDO cuando aparezca explícitamente. Si aparece otro estado o no es claro, omite el campo.
- Nombre del cónyuge (si aplica), solo si está impreso.
- Género, solo si está escrito explícitamente.

REGLAS:
- No inventes información.
- No infieras género, estado civil, edad ni ninguna característica a partir de la fotografía.
- Fecha inequívoca: YYYY-MM-DD.
- Número DPI: conserva todos los dígitos y ceros.
- NIT: no lo derives del DPI. Solo devolverlo si existe impreso explícitamente.
- Evalúa legibilidad de ambos lados, vigencia cuando pueda determinarse y estado visual.
- Si un dato no aparece, no lo incluyas.
- Si existe conflicto entre lados, usa status="conflict".
- confidence mide confianza de lectura, no calidad crediticia.
`.trim();

  const content = [];
  content.push({
    type: "input_text",
    text: prompt
  });

  await appendFileToOpenAIContent(
    content,
    dpiFront,
    "ARCHIVO 1: DPI ANVERSO",
    env
  );

  await appendFileToOpenAIContent(
    content,
    dpiBack,
    "ARCHIVO 2: DPI REVERSO",
    env
  );

  return callStructuredOpenAI({
    env: env,
    content: content,
    schema: STAGE1_SCHEMA,
    schemaName: "credit_stage1_prequalification",
    maxOutputTokens: 1800,
    timeoutMs: 90000
  });
}

async function addFileContent(content, file, label, env) {
  await appendFileToOpenAIContent(
    content,
    file,
    label,
    env
  );
}

async function extractStage2({ selfieFile, utilityFiles, incomeFiles, stage1Data, env }) {
  const source = stage1Data?.informacion_complementaria?.fuente_ingresos || "";
  const origin = stage1Data?.informacion_complementaria?.origen_ingresos || "";
  const subtype = stage1Data?.informacion_complementaria?.subtipo_ingreso || "";
  const policy = getIncomeSupportPolicy(source, origin, subtype);

  const prompt = `
TAREA: COMPLETAR LA ETAPA 2 DE UNA SOLICITUD YA PRECALIFICADA.

DATOS DEL PASO 1 (YA CAPTURADOS; NO LOS REPITAS COMO CAMPOS NUEVOS):
${JSON.stringify(stage1Data || {}, null, 2)}

CLASIFICACIÓN DE INGRESOS:
- Fuente: ${source}
- Origen: ${origin}
- Subtipo: ${subtype}
- Regla documental: ${policy.code}

ARCHIVOS:
1. Selfie del cliente sosteniendo el DPI a la altura del rostro.
2 en adelante. Recibo de luz, agua o constancia municipal.
Después, si fueron solicitados, documentos de sustento de ingresos.

OBJETIVOS:
1. SELFIE: no hagas reconocimiento facial ni comparación biométrica. Solo verifica:
   - que exista una persona visible;
   - que sostenga un DPI junto al rostro;
   - que el texto/número visible del DPI permita comparar con el DPI del Paso 1.
2. DOMICILIO: extrae únicamente la dirección completa.
   - Compara departamento/municipio del documento contra los ya capturados en Paso 1, pero NO los vuelvas a generar como campos.
3. INGRESOS/DIGITACIÓN: extrae únicamente los datos necesarios según la clasificación:
   - empresa/institución cuando corresponda;
   - giro/actividad/oficio cuando corresponda;
   - dirección de empresa/negocio/actividad;
   - teléfono;
   - antigüedad.
4. No repitas nombre, DPI, nacimiento, NIT personal, celular, estado civil, género, producto, monto solicitado,
   clasificación de ingresos, tipo de vivienda, departamento, municipio ni educación: ya vienen del Paso 1.
5. No inventes información. Si no aparece, omite el campo.
6. Si un documento contradice el Paso 1, reporta conflicto/advertencia, no lo reemplaces silenciosamente.
7. file_index inicia en 1: primero selfie, luego domicilio, luego ingresos.
`.trim();

  const content = [{ type: "input_text", text: prompt }];
  let idx = 1;

  await addFileContent(content, selfieFile, "ARCHIVO " + idx + " - SELFIE CON DPI", env);
  idx++;

  for (let i = 0; i < utilityFiles.length; i++) {
    await addFileContent(
      content,
      utilityFiles[i],
      "ARCHIVO " + idx + " - DOMICILIO - " + utilityFiles[i].name,
      env
    );
    idx++;
  }

  for (let i = 0; i < incomeFiles.length; i++) {
    await addFileContent(
      content,
      incomeFiles[i],
      "ARCHIVO " + idx + " - SUSTENTO DE INGRESOS - " + incomeFiles[i].name,
      env
    );
    idx++;
  }

  return callStructuredOpenAI({
    env: env,
    content: content,
    schema: STAGE2_SCHEMA,
    schemaName: "credit_stage2_completion",
    maxOutputTokens: 3200,
    timeoutMs: 90000
  });
}


// -----------------------------
// CATÁLOGO ZASHOME / PERSISTENCIA
// -----------------------------
function normalizeCatalogItem(x) {
  return {
    producto_id: x?.producto_id || null,
    sku: x?.sku || "",
    nombre: x?.nombre || x?.descripcion || "",
    descripcion: x?.descripcion || x?.nombre || "",
    categoria: x?.categoria || "",
    tipo_producto: x?.tipo_producto || "",
    precio: Number(x?.precio || 0),
    imagen_principal_url: x?.imagen_principal_url || x?.imagen_producto_url || "",
    activo: x?.activo !== false
  };
}

const CATALOG_CACHE_KEY = "cache:zashome:catalog:index:v1";
const CATALOG_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 horas
const CATALOG_CACHE_RETENTION_SECONDS = 7 * 24 * 60 * 60; // 7 días
const CATALOG_CACHE_MAX_PRODUCTS = 1500;

function catalogText(v) {
  return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

async function readCatalogCache(env) {
  const data = await cachedRead(env,CATALOG_CACHE_KEY,60000,()=>kvGetJson(env,CATALOG_CACHE_KEY));
  if (!data || typeof data !== "object" || !data.products || typeof data.products !== "object") {
    return { updated_at:null, products:{} };
  }
  return data;
}

async function mergeCatalogCache(env, items) {
  if (!env.CREDIZAS_KV || !Array.isArray(items) || !items.length) return;
  try {
    const now = Date.now();
    const cache = await readCatalogCache(env);
    let changed=false;
    for (const item of items) {
      const key = String(item.producto_id || item.sku || `${item.nombre}|${item.precio}`);
      if (!key) continue;
      const previous=cache.products[key];if(previous&&now-Number(previous.saved_at||0)<6*3600000&&JSON.stringify(previous.item)===JSON.stringify(item))continue;
      cache.products[key] = { saved_at:now, item };changed=true;
    }
    if(!changed)return;
    const rows = Object.entries(cache.products)
      .filter(([,row]) => row && row.item && Number(row.saved_at || 0) > 0)
      .sort((a,b) => Number(b[1].saved_at || 0) - Number(a[1].saved_at || 0))
      .slice(0, CATALOG_CACHE_MAX_PRODUCTS);
    cache.products = Object.fromEntries(rows);
    cache.updated_at = new Date(now).toISOString();
    await kvPutJson(env, CATALOG_CACHE_KEY, cache, { expirationTtl: CATALOG_CACHE_RETENTION_SECONDS });
  } catch (e) {
    console.warn("catalog cache write failed", e?.message || e);
  }
}

async function cachedCatalogSearch(env, params = {}) {
  const cache = await readCatalogCache(env);
  const now = Date.now();
  const q = catalogText(params.q);
  const category = catalogText(params.category);
  const type = catalogText(params.type);
  const out = [];
  for (const row of Object.values(cache.products || {})) {
    if (!row?.item) continue;
    if (now - Number(row.saved_at || 0) > CATALOG_CACHE_MAX_AGE_MS) continue;
    const item = normalizeCatalogItem(row.item);
    if (!item.activo || !item.precio || !item.nombre) continue;
    const haystack = catalogText([item.sku,item.nombre,item.descripcion,item.categoria,item.tipo_producto].join(" "));
    if (q && !haystack.includes(q)) continue;
    if (category && !catalogText(item.categoria).includes(category)) continue;
    if (type && !catalogText(item.tipo_producto).includes(type)) continue;
    out.push(item);
  }
  out.sort((a,b) => a.nombre.localeCompare(b.nombre, "es"));
  out._source = "cache";
  out._warning = out.length ? "ZasHome está temporalmente fuera de línea. Se muestran datos recientes guardados en CrediZas (máximo 24 horas)." : "";
  return out;
}

function isZasHomeTunnelError(status, raw) {
  return Number(status) === 530 && /(?:error\s*code\s*:\s*1033|\b1033\b)/i.test(String(raw || ""));
}

async function fetchCatalogFromZasHome(env, params = {}) {
  const url = new URL(ZASHOME_CATALOG_URL);
  for (const key of ["q", "category", "type"]) {
    if (params[key]) url.searchParams.set(key, String(params[key]));
  }

  const headers = { Accept: "application/json" };
  if (env.ZASHOME_API_KEY) headers.Authorization = `Bearer ${env.ZASHOME_API_KEY}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort("timeout"), 15000);
    let r;
    try {
      r = await fetch(url.toString(), { method: "GET", headers, signal:controller.signal });
    } finally {
      clearTimeout(timer);
    }
    const raw = await r.text();
    if (!r.ok) {
      if (isZasHomeTunnelError(r.status, raw)) {
        const err = new Error("ZasHome no está disponible porque su túnel Cloudflare está desconectado (error 1033).");
        err.code = "ZASHOME_TUNNEL_1033";
        err.retryAfter = Number(r.headers.get("retry-after") || 120);
        throw err;
      }
      throw new Error(`ZasHome catálogo HTTP ${r.status}: ${raw.slice(0, 500)}`);
    }

    let data;
    try { data = JSON.parse(raw); } catch { throw new Error("ZasHome devolvió catálogo no válido."); }
    const source = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];

    const seen = new Set();
    const out = [];
    for (const row of source) {
      const item = normalizeCatalogItem(row);
      if (!item.activo || !item.precio || !item.nombre) continue;
      const key = item.producto_id || `${item.sku}|${item.nombre}|${item.precio}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
    out.sort((a,b) => a.nombre.localeCompare(b.nombre, "es"));
    out._source = "live";
    out._warning = "";
    await mergeCatalogCache(env, out);
    return out;
  } catch (e) {
    const cached = await cachedCatalogSearch(env, params);
    if (cached.length) return cached;
    if (e?.name === "AbortError" || e === "timeout") {
      const err = new Error("ZasHome tardó demasiado en responder y no existe una copia reciente del catálogo para esta búsqueda.");
      err.code = "ZASHOME_TIMEOUT";
      throw err;
    }
    throw e;
  }
}

async function findCatalogProduct(env, productId, sku) {
  const query = sku || productId || "";
  try {
    const list = await fetchCatalogFromZasHome(env, { q: query });
    let item = list.find(x => productId && x.producto_id === productId);
    if (!item) item = list.find(x => sku && x.sku === sku);
    return item || null;
  } catch (e) {
    const cache = await readCatalogCache(env);
    const now = Date.now();
    for (const row of Object.values(cache.products || {})) {
      if (!row?.item || now - Number(row.saved_at || 0) > CATALOG_CACHE_MAX_AGE_MS) continue;
      const item = normalizeCatalogItem(row.item);
      if ((productId && item.producto_id === productId) || (sku && item.sku === sku)) return item;
    }
    throw e;
  }
}

function requestedAmountFromCatalogPrice(price) {
  const n = Number(price);
  if (!Number.isFinite(n) || n <= 0) return null;
  // Regla comercial: precio de catálogo + 10%.
  // Se conserva la aproximación comercial hacia arriba al siguiente múltiplo de Q50.
  const raw = n * 1.10;
  return Math.ceil(raw / 50) * 50;
}

function prequalificationDownPayment(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round((n * 0.05) * 100) / 100;
}

const ESTIMATED_INSTALLMENT_RATES = {6:0.1673,8:0.2346,10:0.3023,12:0.3746,18:0.5995};
function estimatedInstallmentsFromAmount(amount) {
  const total = Number(amount);
  if (!Number.isFinite(total) || total <= 0) return [];
  return Object.entries(ESTIMATED_INSTALLMENT_RATES).map(([months,rate]) => ({
    months:Number(months),
    rate,
    payment:Math.round((((total * rate) + total) / Number(months)) * 100) / 100,
    restriction:Number(months) === 18 ? "Aplica restricciones por récord crediticio del cliente" : ""
  }));
}

const readCaches = new WeakMap();
function readCache(env) {
  const binding=env.CREDIZAS_KV;
  if(!binding)return null;
  let c=readCaches.get(binding);if(!c){c={epoch:0,values:new Map()};readCaches.set(binding,c)}return c;
}
function invalidateReadCache(env,key){if(key.startsWith(CASE_PREFIX)||key.startsWith(SELLER_PREFIX))invalidateZasControlSnapshot(env.CREDIZAS_KV);const c=readCache(env);if(!c)return;c.epoch++;if(key.startsWith(CASE_PREFIX)){c.values.delete("cases");c.values.delete("case-directory");for(const k of c.values.keys())if(k.startsWith("seller-case-search:"))c.values.delete(k);}if(key.startsWith(SELLER_PREFIX))c.values.delete("sellers");c.values.delete(key);}
async function cachedRead(env,key,ttl,loader){
  const c=readCache(env);if(!c)return loader();const hit=c.values.get(key);
  if(hit&&hit.until>Date.now())return structuredClone(hit.value);
  const epoch=c.epoch,value=await loader();
  if(epoch===c.epoch){if(c.values.size>=24&&!c.values.has(key))c.values.delete(c.values.keys().next().value);c.values.set(key,{until:Date.now()+ttl,value:structuredClone(value)})}return value;
}
async function kvReadMany(env,keys){
  const out=[];for(let i=0;i<keys.length;i+=25){const batch=keys.slice(i,i+25);const values=await env.CREDIZAS_KV.get(batch,{type:"json"});
    if(values instanceof Map){for(const key of batch)out.push(values.get(key)??null)}else if(values===null||values===undefined){ // legacy local test doubles
      out.push(...await Promise.all(batch.map(key=>kvGetJson(env,key))));
    }else throw new Error("Respuesta KV múltiple inválida.");
  }return out;
}
async function kvGetJson(env, key) {
  if (!env.CREDIZAS_KV) return null;
  const raw = await env.CREDIZAS_KV.get(key);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

async function kvPutJson(env, key, value, options = {}) {
  if (!env.CREDIZAS_KV) return false;
  await env.CREDIZAS_KV.put(key, JSON.stringify(value), options);
  invalidateReadCache(env,key);
  return true;
}


function coverageNorm(value) {
  return String(value || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toUpperCase().replace(/[^A-Z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

function coverageLooseTown(value) {
  let s = coverageNorm(value);
  s = s.replace(/^(ALDEA|CASERIO|CASERÍO|COLONIA|CANTON|CANTÓN|BARRIO|FINCA|SECTOR|COMUNIDAD|LOTIFICACION|LOTIFICACIÓN|PARCELAMIENTO)\s+/, "");
  return s.trim();
}

async function getCoverageData(env) {
  let data = await cachedRead(env,COVERAGE_KV_KEY,300000,()=>kvGetJson(env,COVERAGE_KV_KEY));
  if (data) return data;
  data = COVERAGE_SEED;
  // Semilla no destructiva: solo se crea si aún no existe.
  if (env.CREDIZAS_KV) {
    try { await kvPutJson(env, COVERAGE_KV_KEY, data); } catch {}
  }
  return data;
}

function coverageRowsFor(data, department, municipality) {
  const d = coverageNorm(department), m = coverageNorm(municipality);
  const areas = (data?.areas || []).filter(r => coverageNorm(r.department) === d && coverageNorm(r.municipality) === m);
  const bda = (data?.bda || []).filter(r => coverageNorm(r.department) === d && coverageNorm(r.municipality) === m);
  return { areas, bda };
}

function classifyCoverageTexts(texts) {
  const clean = [...new Set((texts || []).map(x => String(x || "").trim()).filter(Boolean))];
  if (!clean.length) return { level:"unknown", label:"Cobertura no determinada", blocked:false };
  const u = clean.map(x => coverageNorm(x));
  const partial = u.some(x => x.includes("BLOQUEO PARCIAL"));
  const blocked = u.some(x => x.includes("BLOQUEADO") || x.includes("BOQUEADO"));
  const enabled = u.some(x => x.includes("HABILIT") || x.includes("HABITAD") || x.includes("HORARIO"));
  const restricted = partial || u.some(x =>
    x.includes("HORARIO") || x.includes("SOLO") || x.includes("PARCIAL") ||
    x.includes("HASTA") || x.includes("CALLE PRINCIPAL") || x.includes("CASCO URBANO") ||
    x.includes("CLIENTES") || x.includes("CENTRO")
  );
  if (partial || (blocked && enabled)) return { level:"restricted", label:"Cobertura con condición", blocked:false };
  if (blocked) return { level:"blocked", label:"Sin cobertura de crédito por ubicación", blocked:true };
  if (restricted) return { level:"restricted", label:"Cobertura con condición", blocked:false };
  if (enabled) return { level:"enabled", label:"Cobertura BDA disponible", blocked:false };
  return { level:"unknown", label:"Cobertura no determinada", blocked:false };
}

function bdaZonesFor(department,municipality,town){
  const d=coverageNorm(department),m=coverageNorm(municipality),t=coverageLooseTown(town);
  if(!d||!m)return [];
  return BDA_ZONES_V233.filter(r=>coverageNorm(r.department)===d&&coverageNorm(r.municipality)===m&&(!t||coverageLooseTown(r.town)===t));
}
function applyCoverageZone(coverage,department,municipality,town,zone){
  if(!town)return coverage;
  const entries=bdaZonesFor(department,municipality,town);
  const known=[...new Set(entries.map(e=>String(e.zone||"").trim()).filter(Boolean))].sort((a,b)=>Number(a)-Number(b));
  const z=String(zone||"").trim().replace(/^ZONA\s*/i,"");
  if(!entries.length)return {...coverage,zone:z||null,zones_known:[],zone_source:"BDA_SIN_ZONA_DETALLADA"};
  if(z){
    const chosen=entries.filter(e=>e.zone===z);
    if(!chosen.length)return {...coverage,zone:z,zones_known:known,level:"restricted",blocked:false,label:"Zona sin clasificación específica BDA",detail:"La zona "+z+" no aparece en las reglas registradas de este poblado. Zonas mencionadas: "+known.join(", ")+". Continuar y solicitar revisión manual; no asumir cobertura."};
    const rules=[...new Set(chosen.map(e=>e.bda).filter(Boolean))];const cl=classifyCoverageTexts(rules);
    return {...coverage,zone:z,zones_known:known,level:cl.level,blocked:cl.blocked,label:cl.label,detail:"Zona "+z+": "+rules.join(" · "),rules,match_type:"zone_exact",zone_source:"PDF_BDA"};
  }
  const rules=[...new Set(entries.map(e=>"Zona "+e.zone+": "+e.bda))];
  const statuses=entries.map(e=>classifyCoverageTexts([e.bda]).level);
  const conflicts=new Set(statuses).size>1;
  return {...coverage,zone:null,zones_known:known,level:conflicts?"restricted":coverage.level,blocked:conflicts?false:coverage.blocked,
    label:conflicts?"Cobertura variable por zona · confirma zona exacta":coverage.label,
    detail:rules.join(" · "),rules:entries.map(e=>e.bda),zone_source:"PDF_BDA"};
}
function evaluateCoverage(data, department, municipality, town, zone="") {
  const departmentText = String(department || "").trim();
  const municipalityText = String(municipality || "").trim();
  const townText = String(town || "").trim();
  if (!departmentText || !municipalityText) {
    return {
      source_version:COVERAGE_SOURCE_VERSION,
      level:"unknown", blocked:false, label:"Selecciona departamento y municipio",
      detail:"La cobertura se evaluará cuando completes la ubicación."
    };
  }
  const {areas,bda} = coverageRowsFor(data, departmentText, municipalityText);
  const municipalityInArea = areas.length > 0;

  if (!townText) {
    const municipalZones=bdaZonesFor(departmentText,municipalityText,"");
    const zoneSummaries=[...new Set(municipalZones.filter(r=>r.zone!=="0"||/PARCIAL|SOLO|CALLE|SECTOR|BLOQUEAD/.test(coverageNorm(r.bda))).slice(0,6).map(r=>r.town+" · Zona "+r.zone+": "+r.bda))];
    if (municipalityInArea) {
      return {
        source_version:COVERAGE_SOURCE_VERSION,
        level:zoneSummaries.length?"restricted":"enabled", blocked:false, label:zoneSummaries.length?"Municipio con restricciones de zona: comprueba el barrio/colonia":"Municipio dentro del área de atención",
        detail:zoneSummaries.length?"Observaciones BDA (ejemplos; selecciona colonia o barrio y zona para verificar): "+zoneSummaries.join(" · "):"Puedes continuar. Si conoces el nombre del poblado, agrégalo para validar restricciones específicas de BDA.",
        municipality_covered:true, matched_town:null, rules:[]
      };
    }
    if (bda.length) {
      return {
        source_version:COVERAGE_SOURCE_VERSION,
        level:"restricted", blocked:false, label:"Municipio con reglas BDA registradas",
        detail:"Agrega el nombre del poblado para validar la cobertura exacta.",
        municipality_covered:false, matched_town:null, rules:[]
      };
    }
    return {
      source_version:COVERAGE_SOURCE_VERSION,
      level:"blocked", blocked:true, label:"Sin cobertura de crédito registrada para este municipio",
      detail:"El municipio no aparece dentro de las áreas de atención del documento. Puedes continuar con la solicitud, pero la ubicación requiere validación.",
      municipality_covered:false, matched_town:null, rules:[]
    };
  }

  const townKey = coverageNorm(townText);
  const loose = coverageLooseTown(townText);
  let matches = bda.filter(r => coverageNorm(r.town) === townKey);
  let matchType = "exact";
  if (!matches.length && loose) {
    matches = bda.filter(r => coverageLooseTown(r.town) === loose);
    matchType = "normalized";
  }
  if (!matches.length && townKey.length >= 5) {
    const candidates = bda.filter(r => {
      const rk = coverageNorm(r.town);
      return rk.includes(townKey) || townKey.includes(rk);
    });
    const towns = [...new Set(candidates.map(r => coverageNorm(r.town)))];
    if (towns.length === 1) {
      matches = candidates;
      matchType = "approximate";
    }
  }

  if (!matches.length) {
    const areaTown = areas.find(r => r.town && (coverageNorm(r.town) === townKey || coverageLooseTown(r.town) === loose));
    if (areaTown) {
      return {
        source_version:COVERAGE_SOURCE_VERSION,
        level:"enabled", blocked:false, label:"Poblado dentro del área de atención",
        detail:"No se encontró una restricción específica en la columna BDA para este poblado.",
        municipality_covered:municipalityInArea, matched_town:areaTown.town, match_type:"area", rules:[]
      };
    }
    return municipalityInArea ? {
      source_version:COVERAGE_SOURCE_VERSION,
      level:"restricted", blocked:false, label:"Poblado no encontrado en la lista BDA",
      detail:"El municipio sí aparece como área de atención, pero este poblado no tiene una regla BDA identificada. Puedes continuar y validar manualmente.",
      municipality_covered:true, matched_town:null, match_type:"none", rules:[]
    } : {
      source_version:COVERAGE_SOURCE_VERSION,
      level:"blocked", blocked:true, label:"Sin cobertura de crédito registrada para esta ubicación",
      detail:"No se encontró el municipio ni el poblado dentro de la cobertura disponible en el documento. Puedes continuar, pero debe revisarse la ubicación.",
      municipality_covered:false, matched_town:null, match_type:"none", rules:[]
    };
  }

  const rules = [...new Set(matches.map(r => String(r.bda || "").trim()).filter(Boolean))];
  const c = classifyCoverageTexts(rules);
  return applyCoverageZone({
    source_version:COVERAGE_SOURCE_VERSION,
    level:c.level, blocked:c.blocked, label:c.label,
    detail:rules.join(" · "),
    municipality_covered:municipalityInArea,
    matched_town:matches[0]?.town || townText,
    match_type:matchType, rules
  },departmentText,municipalityText,townText,zone);
}

// Directorio territorial ZasHome: departamento/municipio. No altera ni reemplaza la matriz BDA.
// Endpoint oficial confirmado para V23.2. Puede sobreescribirse desde el Worker si cambia el servicio.
const ZASHOME_COVERAGE_DEFAULT_URL = "https://api.zashome.com.gt/api/integrations/excel/coverage";
let zashomeCoverageCache = null;
function zasText(v) { return String(v ?? "").trim(); }
function zasDirectoryFromApi(payload) {
  const rows=[];const add=(department,municipality)=>{department=zasText(department);municipality=zasText(municipality);if(department && municipality)rows.push({department,municipality})};
  const parse=(arr,parent="")=>{if(!Array.isArray(arr))return;for(const r of arr){
    if(typeof r==="string"){if(parent)add(parent,r);continue}
    if(!r||typeof r!=="object")continue;
    const dep=zasText(r.departamento?.nombre||r.departamento?.name||r.departamento||r.department?.name||r.department||r.departamento_nombre||r.departamentoName||parent);
    const mun=zasText(r.municipio?.nombre||r.municipio?.name||r.municipio||r.municipality?.name||r.municipality||r.municipio_nombre||r.municipioName);
    if(dep&&mun)add(dep,mun);
    for(const k of ["municipios","municipalities","children"])if(Array.isArray(r[k]))parse(r[k],dep);
  }};
  const sources=[payload,payload?.data,payload?.coberturas,payload?.coverage,payload?.results,payload?.departamentos,payload?.departments,payload?.items];
  for(const o of sources){if(Array.isArray(o))parse(o);else if(o&&typeof o==="object"){
    for(const k of ["coberturas","coverage","departamentos","departments","municipios","municipalities","items","results","data"])if(Array.isArray(o[k]))parse(o[k]);
  }}
  const seen=new Set();return rows.filter(r=>{const key=coverageNorm(r.department)+"|"+coverageNorm(r.municipality);if(seen.has(key))return false;seen.add(key);return true});
}
// Cloudflare Workers acepta redirect:"manual" o "follow" (no "error").
// Seguimiento manual: conservar Authorization únicamente si el destino HTTPS
// permanece dentro del host oficial de cada integración.
async function fetchOfficialJsonEndpoint(target,init,expectedHost){
  let current=new URL(target);
  for(let hops=0;hops<=3;hops++){
    if(current.protocol!=="https:"||current.hostname!==expectedHost||current.username||current.password||
       (current.port&&current.port!=="443"))throw Error("Redirección rechazada: el destino no es el dominio HTTPS autorizado.");
    const response=await fetch(current.toString(),{...init,redirect:"manual"});
    if(![301,302,303,307,308].includes(response.status))return response;
    if(hops===3)throw Error("La API respondió con demasiadas redirecciones.");
    const location=response.headers.get("location");
    if(!location)throw Error("La API respondió con una redirección sin destino.");
    current=new URL(location,current);
  }
  throw Error("No se pudo completar la conexión segura.");
}
async function getZasHomeCoverageDirectory(env, options={}) {
  const target=String(env.ZASHOME_COVERAGE_URL||ZASHOME_COVERAGE_DEFAULT_URL).trim();
  // Solo HTTPS y host oficial: nunca enviar credenciales a un destino arbitrario.
  let url;try{url=new URL(target);if(url.protocol!=="https:"||url.hostname!=="api.zashome.com.gt"||url.username||url.password)throw Error("La URL debe usar api.zashome.com.gt por HTTPS")}catch{return {available:false,rows:[],reason:"URL_INVALIDA"}};
  const now=Date.now();if(!options.fresh&&zashomeCoverageCache?.url===target&&zashomeCoverageCache.expires>now)return zashomeCoverageCache.data;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),9000);
  try {
    // Ruta de lectura pública: empezar sin Bearer. Si exige autenticación,
    // reintentar desde el Worker con el secret, nunca desde el navegador.
    let r=await fetchOfficialJsonEndpoint(url.toString(),{headers:{Accept:"application/json"},signal:controller.signal,cache:"no-store"},"api.zashome.com.gt");
    if((r.status===401||r.status===403)&&env.ZASHOME_API_KEY){
      r=await fetchOfficialJsonEndpoint(url.toString(),{headers:{Accept:"application/json",Authorization:"Bearer "+env.ZASHOME_API_KEY},signal:controller.signal,cache:"no-store"},"api.zashome.com.gt");
    }
    if(!r.ok)throw Error("ZasHome HTTP "+r.status+(r.status===401||r.status===403?" (verifica permisos de la API key)":""));
    let payload;try{payload=await r.json()}catch{throw Error("ZasHome no devolvió JSON válido.")}
    const rows=zasDirectoryFromApi(payload);if(!rows.length)throw Error("La API respondió sin departamentos y municipios válidos.");
    const data={available:true,rows,source:"ZASHOME_API"};zashomeCoverageCache={url:target,expires:now+600000,data};return data;
  } catch(e) {const data={available:false,rows:[],reason:String(e?.message||"ERROR_CONEXION").slice(0,80)};zashomeCoverageCache={url:target,expires:now+45000,data};return data;}
  finally{clearTimeout(timer)}
}

// FCB/DUPAZA: inventario por bodega; el costo interno nunca se publica al vendedor.
const FCB_DEFAULT_URL="https://n8n.lauinc.dpdns.org/webhook/dupaza-inventario-publico";
const FCB_PERMISSIONS_PREFIX="config:fcb_permissions:";
let fcbInventoryCache=null;
function fcbInventoryEndpoint(env){const u=new URL(String(env.FCB_INVENTORY_URL||FCB_DEFAULT_URL));
  if(u.protocol!=="https:"||u.hostname!=="n8n.lauinc.dpdns.org"||u.username||u.password)throw Error("URL FCB no autorizada");return u.toString()}
function basicCredentials(username,password){const bytes=new TextEncoder().encode(username+":"+password);let s="";for(const b of bytes)s+=String.fromCharCode(b);return "Basic "+btoa(s)}
async function fetchFcbInventory(env, options={}){
  const url=fcbInventoryEndpoint(env),user=String(env.FCB_API_USER||""),password=String(env.FCB_API_PASSWORD||"");
  if(!user||!password)throw Error("Falta configurar secrets FCB_API_USER y FCB_API_PASSWORD en Cloudflare.");
  if(!options.fresh&&fcbInventoryCache?.url===url&&fcbInventoryCache.expires>Date.now())return fcbInventoryCache.rows;
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),14000);
  try{const response=await fetchOfficialJsonEndpoint(url,{method:"GET",headers:{Accept:"application/json",Authorization:basicCredentials(user,password),"Cache-Control":"no-cache"},cache:"no-store",signal:ctrl.signal},"n8n.lauinc.dpdns.org");
    if(!response.ok){const hint=(response.status===401||response.status===403)?" (revisa usuario/contraseña FCB y permisos del webhook)":response.status===404?" (verifica que el webhook esté activo)":response.status===304?" (respuesta de caché sin inventario; revisa el webhook)":"";throw Error("FCB API HTTP "+response.status+hint)}
    let parsed;try{parsed=await response.json()}catch{throw Error("FCB devolvió una respuesta que no es JSON. Revisa la autenticación y el webhook.")}
    const data=Array.isArray(parsed)?parsed:(Array.isArray(parsed?.data)?parsed.data:null);
    if(!Array.isArray(data))throw Error("FCB no devolvió un inventario JSON en arreglo.");
    const rows=data.map(r=>({item_code:String(r.item_code||"").trim(),sku:String(r.sku||"").trim(),whs_code:String(r.whs_code||"").trim(),bodega:String(r.bodega||"").trim(),disp:Number(r.disp||0),sku_tipo:String(r.sku_tipo||"").trim()}))
      .filter(r=>r.item_code&&r.whs_code&&Number.isFinite(r.disp)&&r.disp>=0).slice(0,45000);
    fcbInventoryCache={url,expires:Date.now()+120000,rows};return rows;
  }finally{clearTimeout(timer)}
}
async function fcbSellerPermission(env,sellerId){const d=await kvGetJson(env,FCB_PERMISSIONS_PREFIX+String(sellerId||""));
  return {enabled:d?.enabled===true,warehouses:Array.isArray(d?.warehouses)?[...new Set(d.warehouses.map(String))]:[]}}
function fcbWhs(rows){const m=new Map();for(const r of rows)if(!m.has(r.whs_code))m.set(r.whs_code,{code:r.whs_code,name:r.bodega||r.whs_code});return [...m.values()].sort((a,b)=>a.name.localeCompare(b.name,"es"))}
function catalogModeOf(p){const vals=[p.tipo_producto,p.categoria,p.nombre,p.descripcion].map(catalogText);
  return (/(^|[\s/_-])combos?([\s/_-]|$)/i.test(vals[0])||/(^|[\s/_-])combos?([\s/_-]|$)/i.test(vals[1])||vals[2].startsWith("combo ")||vals[3].startsWith("combo "))?"combo":"individual"}
function safeCatalogItem(p){const monto=requestedAmountFromCatalogPrice(p.precio);return {producto_id:p.producto_id,sku:p.sku,nombre:p.nombre,descripcion:p.descripcion,categoria:p.categoria,tipo_producto:p.tipo_producto,imagen_principal_url:p.imagen_principal_url,precio_catalogo:Number(p.precio||0),monto_solicitado:monto,enganche_precalificacion:prequalificationDownPayment(monto),cuotas_estimadas:estimatedInstallmentsFromAmount(monto)}}
async function effectiveFcbSeller(request,env,url){const seller=await verifySeller(request,env),admin=await verifyAdmin(request,env);
  if(!seller&&!admin)return null;
  if(admin){const sid=url.searchParams.get("seller_id")||seller?.id;if(!sid)return null;const row=await kvGetJson(env,SELLER_PREFIX+sid);return row?.active!==false&&row?.id?{id:row.id,name:row.name}:null}
  return seller;
}

function territoryDepartments(rows) { return [...new Map(rows.map(r=>[coverageNorm(r.department),r.department])).values()].sort((a,b)=>a.localeCompare(b,"es")); }
function territoryMunicipalities(rows,department) { const d=coverageNorm(department);return [...new Map(rows.filter(r=>coverageNorm(r.department)===d).map(r=>[coverageNorm(r.municipality),r.municipality])).values()].sort((a,b)=>a.localeCompare(b,"es")); }

function coverageMunicipalities(data, department) {
  const d = coverageNorm(department);
  const values = [];
  for (const r of [...(data?.areas || []), ...(data?.bda || [])]) {
    if (coverageNorm(r.department) === d && r.municipality) values.push(String(r.municipality).trim());
  }
  const map = new Map();
  for (const v of values) {
    const k = coverageNorm(v);
    const old = map.get(k);
    if (!old || v.length > old.length) map.set(k, v);
  }
  return [...map.values()].sort((a,b)=>a.localeCompare(b,"es"));
}

function coverageTowns(data, department, municipality) {
  const {areas,bda} = coverageRowsFor(data, department, municipality);
  const values = [...bda.map(r=>r.town), ...areas.map(r=>r.town).filter(Boolean)];
  const map = new Map();
  for (const v of values) {
    const k = coverageNorm(v);
    const old = map.get(k);
    if (!old || v.length > old.length) map.set(k, v);
  }
  return [...map.values()].sort((a,b)=>a.localeCompare(b,"es"));
}

async function getVendors(env) {
  const fromKv = await kvGetJson(env, VENDORS_KEY);
  if (Array.isArray(fromKv)) return fromKv;
  if (env.VENDEDORES_JSON) {
    try {
      const list = JSON.parse(env.VENDEDORES_JSON);
      if (Array.isArray(list)) return list;
    } catch {}
  }
  return [];
}


function stage1State(record) {
  return record?.stage1?.control?.estado || (record?.stage1 ? (record?.proceso === "PRECALIFICACION" ? (record?.estado || "SUBIDA") : "APROBADA") : "");
}

function formalizationControl(record) {
  if (record?.stage2?.control) return record.stage2.control;
  if (record?.formalizacion_control) return record.formalizacion_control;
  return null;
}

function formalizationState(record) {
  if (stage1State(record) !== "APROBADA") return "";
  const ratified = Boolean(record?.stage3?.seller_ratification?.confirmed);
  if (!ratified && !record?.stage2) return "";
  const ctl = formalizationControl(record);
  if (ctl?.estado) return ctl.estado;
  if (record?.stage2) return record?.estado || "SUBIDA";
  return "REQUIERE DATOS";
}

function derivedCaseProcess(record) {
  return stage1State(record) === "APROBADA" && Boolean(record?.stage3?.seller_ratification?.confirmed)
    ? "FORMALIZACION DE CREDITO"
    : "PRECALIFICACION";
}

function activeCaseState(record) {
  return derivedCaseProcess(record) === "FORMALIZACION DE CREDITO"
    ? (formalizationState(record) || "REQUIERE DATOS")
    : (stage1State(record) || "SUBIDA");
}

function syncLegacyCaseControl(record) {
  record.proceso = derivedCaseProcess(record);
  record.estado = activeCaseState(record);
  if (record.proceso === "FORMALIZACION DE CREDITO" && !record.formalizacion_control) {
    record.formalizacion_control = { proceso:"FORMALIZACION DE CREDITO", estado:record.estado, detalle:null };
  }
  return record;
}

function stageDetail(record, stage) {
  if (stage === "FORMALIZACION DE CREDITO") {
    return record?.stage2?.control?.detalle || record?.formalizacion_control?.detalle || "";
  }
  return record?.stage1?.control?.detalle || "";
}

function canResumeRejectedOffer(record) {
  const s3=record?.stage3||{},docs=record?.stage3_documents||{};
  return stage1State(record)==="APROBADA"&&formalizationState(record)!=="RECHAZADA"&&record?.formalizacion_control?.estado!=="RECHAZADA"&&s3.status==="CREDITO NO ACEPTADO POR CLIENTE"&&!record.stage2&&!s3.seller_ratification?.confirmed&&!s3.bank_approval&&!s3.delivery&&!s3.finalized_at&&!Object.values(docs).some(v=>Array.isArray(v)&&v.length);
}
function pendingForCase(record) {
  const p1=stage1State(record)||"SUBIDA",p2=formalizationState(record)||"",s3=record?.stage3||{};
  if(p1==="RECHAZADA"||p2==="RECHAZADA"||["CREDITO NO ACEPTADO POR CLIENTE","CREDITO FINALIZADO CON EXITO"].includes(s3.status))return {role:"CERRADO",detail:"Expediente cerrado"};
  if(["SUBIDA","REINGRESADO","EN REVISION"].includes(p1))return {role:"ADMINISTRADOR",detail:s3.status==="SOLICITUD RETOMADA"?"Solicitud retomada por el vendedor · Revisar Precalificación":"Revisar Precalificación"};
  if(p1==="REQUIERE DATOS"||p1==="REQUIERE INFORMACION")return {role:"VENDEDOR",detail:"Corregir Precalificación"};
  if(p1!=="APROBADA")return {role:"ADMINISTRADOR",detail:"Validar Precalificación"};
  if(!Array.isArray(s3.quotes?.options)||!s3.quotes.options.length)return {role:"ADMINISTRADOR",detail:s3.status==="SOLICITUD RETOMADA"?"Solicitud retomada · Enviar nuevas cuotas bancarias":"Enviar cuotas bancarias"};
  if(s3.status==="CLIENTE NO ENVIA DATOS")return {role:"VENDEDOR",detail:"Esperando selfie y documento de domicilio del cliente"};
  if(!s3.seller_ratification?.confirmed)return {role:"VENDEDOR",detail:s3.status==="CLIENTE NO CONTESTA"?"Volver a contactar al cliente":"Consultar y ratificar condiciones con cliente"};
  if(!record.stage2)return {role:"VENDEDOR",detail:"Subir documentos de Formalización"};
  if(p2==="REQUIERE DATOS"||p2==="REQUIERE INFORMACION")return {role:"VENDEDOR",detail:"Corregir Formalización"};
  if(["SUBIDA","REINGRESADO","EN REVISION"].includes(p2))return {role:"ADMINISTRADOR",detail:"Revisar Formalización"};
  if(p2!=="APROBADA")return {role:"ADMINISTRADOR",detail:"Resolver Formalización"};
  if(!s3.bank_approval)return {role:"ADMINISTRADOR",detail:"Registrar aprobación bancaria"};
  if((record?.stage3_documents?.approval_pdfs||[]).length<3)return {role:"ADMINISTRADOR",detail:"Cargar los tres PDF de firma"};
  if(!s3.delivery)return {role:"VENDEDOR",detail:"Firmas y evidencia final"};
  return {role:"ADMINISTRADOR",detail:"Revisar evidencia y finalizar crédito"};
}
function visibleCaseHistory(record) {
  const entries=Array.isArray(record?.history)?record.history.filter(h=>h?.at).map(h=>({at:h.at,event:h.event||"ACTUALIZACION",actor:h.actor||"sistema",pending_for:h.pending_for||null,from_state:h.from_state||null,to_state:h.to_state||null,detail:h.detail||null,note:h.note||null})):[];
  if(record?.created_at&&!entries.some(h=>h.event==="EXPEDIENTE_CREADO"))entries.push({at:record.created_at,event:"EXPEDIENTE_CREADO",actor:"seller",pending_for:null});
  for(const [at,event,actor] of [[record?.stage1?.submitted_at,"STAGE1_REGISTRADA","seller"],[record?.stage2?.submitted_at,"STAGE2_REGISTRADA","seller"],[record?.stage3?.quotes?.sent_at,"STAGE3_CUOTAS_FECHA","admin"],[record?.stage3?.seller_ratification?.confirmed_at,"STAGE3_RATIFICACION_FECHA","seller"],[record?.stage3?.bank_approval?.recorded_at,"STAGE3_BANCO_FECHA","admin"],[record?.stage3?.documents_ready_at,"STAGE3_DOCUMENTOS_FECHA","admin"],[record?.stage3?.delivery?.received_at,"STAGE3_EVIDENCIA_FECHA","seller"],[record?.stage3?.finalized_at,"STAGE3_FIN_FECHA","admin"]]){
    if(at&&!entries.some(h=>h.at===at))entries.push({at,event,actor,pending_for:null});
  }
  for(const old of Array.isArray(record?.stage3?.offer_resumptions)?record.stage3.offer_resumptions:[]){
    const rejection=old?.previous_rejection,quote=old?.previous_quotes;
    if(rejection?.rejected_at&&!entries.some(h=>h.event==="STAGE3_RECHAZADO_CLIENTE"&&h.at===rejection.rejected_at))entries.push({at:rejection.rejected_at,event:"STAGE3_RECHAZADO_CLIENTE",actor:"seller",note:rejection.note||null});
    if(quote?.sent_at&&!entries.some(h=>h.at===quote.sent_at&&["STAGE3_CUOTAS_ENVIADAS","STAGE3_CUOTAS_FECHA"].includes(h.event)))entries.push({at:quote.sent_at,event:"STAGE3_CUOTAS_FECHA",actor:"admin"});
  }
  return entries.sort((a,b)=>String(a.at).localeCompare(String(b.at))).slice(-80);
}

// Mostrar únicamente motivos de rechazos vigentes, nunca requerimientos antiguos.
function caseRejections(record){
  const reasons=[];
  const historical=(event)=>[...(Array.isArray(record.history)?record.history:[])].reverse().find(h=>h?.event===event&&h.to_state==="RECHAZADA")?.detail;
  if(stage1State(record)==="RECHAZADA")reasons.push({etapa:"Precalificación",motivo:String(stageDetail(record,"PRECALIFICACION")||historical("ADMIN_CONTROL_PRECALIFICACION")||"").trim()});
  if(formalizationState(record)==="RECHAZADA")reasons.push({etapa:"Formalización",motivo:String(stageDetail(record,"FORMALIZACION DE CREDITO")||historical("ADMIN_CONTROL_FORMALIZACION")||"").trim()});
  if(record?.stage3?.status==="CREDITO NO ACEPTADO POR CLIENTE")reasons.push({etapa:"Cliente",motivo:String(record.stage3.client_rejection?.note||[...(Array.isArray(record.history)?record.history:[])].reverse().find(h=>h?.event==="STAGE3_RECHAZADO_CLIENTE")?.note||"").trim()});
  return reasons;
}
function caseSummary(record) {
  syncLegacyCaseControl(record);
  const s1 = record?.stage1?.data || {};
  const b = s1?.datos_basicos || {};
  const sol = s1?.solicitud || {};
  const comp = s1?.informacion_complementaria || {};
  const p1 = stage1State(record) || "SUBIDA";
  const p2 = formalizationState(record) || "";
  const process = derivedCaseProcess(record);
  const currentControl = process === "FORMALIZACION DE CREDITO"
    ? (formalizationControl(record) || {})
    : (record?.stage1?.control || {});
  return {
    id: record?.id,
    vendedor_id: record?.vendedor_id || "",
    vendedor: record?.vendedor || "",
    nombre: b?.nombre_completo || "",
    dpi: b?.numero_dpi || "",
    nit: b?.nit || "",
    telefono: b?.numero_celular || "",
    producto: sol?.producto_solicitado || "",
    producto_sku: sol?.producto_sku || "",
    precio_catalogo: Number(sol?.producto_precio_catalogo || 0),
    monto: Number(sol?.monto_total_solicitado || 0),
    ingreso: Number(comp?.ingreso_promedio_mensual || 0),
    // Los datos territoriales ya están persistidos en Paso 1; exponerlos también en el listado.
    departamento: comp?.departamento || "",
    municipio: comp?.municipio || "",
    poblado: comp?.poblado || "",
    tipo_vivienda: comp?.tipo_vivienda || "",
    fuente_ingresos: comp?.fuente_ingresos || "",
    origen_ingresos: comp?.origen_ingresos || "",
    subtipo_ingreso: comp?.subtipo_ingreso || "",
    nivel_educacion: comp?.nivel_educacion || "",
    estado_civil: b?.estado_civil || "",
    fecha_nacimiento: b?.fecha_nacimiento || "",
    cobertura_bda: comp?.cobertura_bda?.label || comp?.cobertura_bda?.status || "",
    zona:comp?.zona||"",
    proceso: process,
    estado: activeCaseState(record),
    estado_precalificacion: p1,
    estado_formalizacion: p2,
    estado_formalizacion_guardado: formalizationControl(record)?.estado || "",
    detalle_precalificacion: stageDetail(record, "PRECALIFICACION"),
    detalle_formalizacion: stageDetail(record, "FORMALIZACION DE CREDITO"),
    detalle: currentControl?.detalle || record?.ultimo_requerimiento || "",
    rechazos:caseRejections(record),
    puede_retomar_oferta:canResumeRejectedOffer(record),
    oferta_retomada_at:record?.stage3?.offer_resumptions?.at(-1)?.resumed_at||null,
    procede: record?.procede_cliente || "",
    cerrado: activeCaseState(record) === "RECHAZADA" || ["CREDITO NO ACEPTADO POR CLIENTE","CREDITO FINALIZADO CON EXITO"].includes(String(record?.stage3?.status || "")),
    pending_for:pendingForCase(record).role,
    pending_detail:pendingForCase(record).detail,
    history_tail:visibleCaseHistory(record),
    updated_at: record?.updated_at || record?.created_at || null,
    created_at: record?.created_at || null,
    stage1_submitted_at: record?.stage1?.submitted_at || null,
    stage2_submitted_at: record?.stage2?.submitted_at || null,
    tiene_paso1: Boolean(record?.stage1),
    tiene_paso2: Boolean(record?.stage2),
    pdf_stage1: Boolean(record?.pdfs?.stage1),
    pdf_final: Boolean(record?.pdfs?.final),
    tiene_paso3: Boolean(record?.stage3),
    estado_paso3: record?.stage3?.status || (p2 === "APROBADA" ? "PENDIENTE CUOTAS" : ""),
    paso3_ratificado: Boolean(record?.stage3?.seller_ratification?.confirmed),
    paso3_banco: Boolean(record?.stage3?.bank_approval),
    paso3_documentos: Boolean((record?.stage3_documents?.approval_pdfs||[]).length >= 3),
    paso3_evidencia: Boolean(record?.stage3?.delivery),
    paso3_finalizado: String(record?.stage3?.status||"") === "CREDITO FINALIZADO CON EXITO",
    respuesta_vendedor_precalificacion: record?.stage1?.control?.respuesta_vendedor || "",
    respuesta_vendedor_formalizacion: record?.stage2?.control?.respuesta_vendedor || record?.formalizacion_control?.respuesta_vendedor || ""
  };
}

async function loadCaseRecord(env, id) {
  return kvGetJson(env, CASE_PREFIX + id);
}

async function saveCaseRecord(env, record) {
  if (!env.CREDIZAS_KV) return false;
  syncLegacyCaseControl(record);
  record.updated_at = new Date().toISOString();
  if (!record.created_at) record.created_at = record.updated_at;
  // La metadata se escribe junto con el expediente: no añade otra operación PUT.
  const metadata=caseDirectoryMetadata(record);
  await kvPutJson(env, CASE_PREFIX + record.id, record, metadata?{metadata}:{});
  return true;
}

// Índice compacto en metadata de la misma clave KV; sin DNI, teléfono, nombre del cliente ni documentos.
function caseDirectoryMetadata(record){
  const m={v:1,sid:String(record.vendedor_id||""),seller:record.vendedor_id?"":String(record.vendedor||""),updated:String(record.updated_at||record.created_at||"")};
  // KV admite 1024 bytes de metadata; si un dato histórico excede ese tamaño, usar lectura compatible.
  return new TextEncoder().encode(JSON.stringify(m)).length<=1000?m:null;
}
function validCaseDirectoryMetadata(m){return m?.v===1&&typeof m.sid==="string"&&typeof m.seller==="string"&&typeof m.updated==="string";}
async function listCaseDirectory(env){
  if(!env.CREDIZAS_KV)throw new Error("Cloudflare KV no está configurado.");
  return cachedRead(env,"case-directory",60000,async()=>{
    const entries=[];let cursor,iterations=0,scanned=0;
    do{
      const page=await env.CREDIZAS_KV.list({prefix:CASE_PREFIX,limit:1000,...(cursor?{cursor}:{})});
      const keys=page.keys||[];scanned+=keys.length;if(scanned>8000)throw new Error("El volumen supera el límite temporal del listado. No se mostrarán cifras parciales.");
      const legacyKeys=keys.filter(k=>!validCaseDirectoryMetadata(k.metadata)).map(k=>k.name);
      const legacyValues=await kvReadMany(env,legacyKeys),legacy=new Map(legacyKeys.map((k,i)=>[k,legacyValues[i]]));
      for(const k of keys){
        if(validCaseDirectoryMetadata(k.metadata)){entries.push({key:k.name,meta:k.metadata});continue;}
        const rec=legacy.get(k.name);if(rec)entries.push({key:k.name,meta:{sid:String(rec.vendedor_id||""),seller:String(rec.vendedor||""),updated:String(rec.updated_at||rec.created_at||"")},legacy:rec});
      }
      cursor=page.list_complete===false?page.cursor:null;
      if(page.list_complete===false&&!cursor)throw new Error("KV no proporcionó cursor para completar el listado.");
      if((++iterations>=40||scanned>=8000)&&cursor)throw new Error("El volumen supera el límite temporal del listado. No se mostrarán cifras parciales.");
    }while(cursor);
    return entries;
  });
}
async function readDirectoryRecords(env,entries){
  const missing=entries.filter(e=>!e.legacy),values=await kvReadMany(env,missing.map(e=>e.key));
  const map=new Map(missing.map((e,i)=>[e.key,values[i]]));
  return entries.map(e=>e.legacy||map.get(e.key)).filter(Boolean);
}
// El panel y Excel requieren datos completos; comparten el directorio, no se ejecutan al abrir el listado del vendedor.
async function listAnalyticsCaseRecords(env){
  return cachedRead(env,"cases",60000,async()=>readDirectoryRecords(env,await listCaseDirectory(env)));
}
async function sellerCasePage(env,seller,params){
  const size=Number(params.get("page_size")||20),page=Number(params.get("page")||1);
  if(!Number.isInteger(size)||size<1||size>100||!Number.isInteger(page)||page<1)return null;
  const needle=String(params.get("q")||"").trim().toLowerCase();
  const directory=await listCaseDirectory(env);
  const owned=directory.filter(e=>sellerOwnsCase({vendedor_id:e.meta.sid,vendedor:e.meta.seller},seller)).sort((a,b)=>b.meta.updated.localeCompare(a.meta.updated)||a.key.localeCompare(b.key));
  if(needle){
    // Solo una búsqueda explícita consulta los demás expedientes de ESTE vendedor.
    // Caché breve para navegar entre páginas de la misma búsqueda.
    const key="seller-case-search:"+JSON.stringify([seller.id,seller.name,needle]);
    const matches=await cachedRead(env,key,60000,async()=>{
      const records=(await readDirectoryRecords(env,owned)).filter(r=>sellerOwnsCase(r,seller));
      return records.filter(r=>{const b=r.stage1?.data?.datos_basicos||{};return [b.nombre_completo,b.numero_dpi,b.nit,b.numero_celular].join(" ").toLowerCase().includes(needle);});
    });
    return paginateCases(matches,params);
  }
  const total=owned.length,pages=Math.max(1,Math.ceil(total/size)),current=Math.min(page,pages);
  const records=(await readDirectoryRecords(env,owned.slice((current-1)*size,current*size))).filter(r=>sellerOwnsCase(r,seller));
  // Revalidar la propiedad del expediente leído, incluso si el índice se quedó temporalmente desactualizado.
  return {cases:records.map(caseSummary),pagination:{page:current,page_size:size,total,pages}};
}

function paginateCases(records,params){
  const size=Number(params.get("page_size")||20),page=Number(params.get("page")||1);
  if(!Number.isInteger(size)||size<1||size>100||!Number.isInteger(page)||page<1)return null;
  const total=records.length,pages=Math.max(1,Math.ceil(total/size)),current=Math.min(page,pages);
  return {cases:records.slice((current-1)*size,current*size).map(caseSummary),pagination:{page:current,page_size:size,total,pages}};
}
async function listCaseRecords(env, { q = "", seller = "", status = "", process = "", sort = "updated_desc" } = {}) {
  if (!env.CREDIZAS_KV) return [];
  const records = await listAnalyticsCaseRecords(env);
  const needle = String(q || "").trim().toLowerCase();
  let out = records.filter(rec => {
    const s = caseSummary(rec);
    if (seller && String(s.vendedor) !== String(seller)) return false;
    if (status && String(s.estado) !== String(status)) return false;
    if (process && String(s.proceso) !== String(process)) return false;
    if (needle) {
      const hay = [s.nombre, s.dpi, s.nit, s.telefono].join(" ").toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
  out.sort((a,b) => {
    const A = caseSummary(a), B = caseSummary(b);
    if (sort === "name_asc") return A.nombre.localeCompare(B.nombre, "es");
    if (sort === "nit_asc") return A.nit.localeCompare(B.nit, "es");
    if (sort === "date_asc") return String(A.updated_at||"").localeCompare(String(B.updated_at||""));
    return String(B.updated_at||"").localeCompare(String(A.updated_at||""));
  });
  return out;
}


function safeR2FileName(name) {
  return String(name || "archivo")
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 120) || "archivo";
}


function stage1DocumentEntries(record) {
  const groups = record?.stage1_documents || {};
  return ["front","back"].flatMap(k => Array.isArray(groups[k]) ? groups[k] : []);
}

async function persistStage1Documents(env, record, caseId, groups) {
  if (!env.CREDIZAS_FILES) throw new Error("R2 no está configurado para conservar las fotos del DPI.");
  const current = record.stage1_documents || { front:[], back:[] };
  const changed = [];
  let oldBytes = 0, newBytes = 0, classA = 0;
  for (const category of ["front","back"]) {
    const files = Array.isArray(groups[category]) ? groups[category] : [];
    const old = Array.isArray(current[category]) ? current[category] : [];
    if (sameStoredGroup(old, files)) continue;
    changed.push({ category, files, old });
    oldBytes += old.reduce((a, x) => a + Number(x?.size || 0), 0);
    newBytes += files.reduce((a, x) => a + Number(x?.size || 0), 0);
    classA += old.length + files.length;
  }
  if (!changed.length) return current;
  const quota = await reserveR2Usage(env, { class_a:classA, storage_delta:newBytes-oldBytes });
  if (!quota.ok) throw new Error(quota.reason || "R2 bloqueado por protección de cuota.");
  const next = { front:[...(current.front||[])], back:[...(current.back||[])] };
  for (const item of changed) {
    for (const old of item.old) if (old?.key) await env.CREDIZAS_FILES.delete(old.key);
    const metas = [];
    for (let i=0;i<item.files.length;i++) {
      const file=item.files[i];
      const id=`stage1-${item.category}-${i}`;
      const key=`cases/${caseId}/documents/stage1/${item.category}/${i}-${safeR2FileName(file.name)}`;
      await env.CREDIZAS_FILES.put(key,file.stream(),{
        httpMetadata:{contentType:file.type||"application/octet-stream"},
        customMetadata:{case_id:String(caseId),category:`stage1-${item.category}`,original_name:String(file.name||"archivo")}
      });
      metas.push({id,category:`stage1-${item.category}`,key,name:file.name||"archivo",type:file.type||"application/octet-stream",size:Number(file.size||0),uploaded_at:new Date().toISOString()});
    }
    next[item.category]=metas;
  }
  record.stage1_documents=next;
  return next;
}

function stage3DocumentEntries(record) {
  const groups = record?.stage3_documents || {};
  return ["quote_evidence","bank_approval_image","approval_pdfs","delivery_photo","signed_documents"].flatMap(k => Array.isArray(groups[k]) ? groups[k] : []);
}

function findCaseDocument(record, docId) {
  return [...stage1DocumentEntries(record), ...stage2DocumentEntries(record), ...stage3DocumentEntries(record)].find(x => String(x?.id || "") === String(docId || "")) || null;
}

function locateCaseDocument(record, docId) {
  const scopes=[
    ["stage1_documents",["front","back"]],
    ["stage2_documents",["selfie","utility","income"]],
    ["stage3_documents",["quote_evidence","bank_approval_image","approval_pdfs","delivery_photo","signed_documents"]]
  ];
  for(const [scope,groups] of scopes){
    for(const group of groups){
      const arr=Array.isArray(record?.[scope]?.[group])?record[scope][group]:[];
      const index=arr.findIndex(x=>String(x?.id||"")===String(docId||""));
      if(index>=0)return{scope,group,index,meta:arr[index]};
    }
  }
  return null;
}
async function deleteR2Metas(env, metas){
  const list=(metas||[]).filter(x=>x?.key); if(!list.length)return;
  const bytes=list.reduce((a,x)=>a+Number(x?.size||0),0);
  const quota=await reserveR2Usage(env,{class_a:list.length,storage_delta:-bytes});
  if(!quota.ok)throw new Error(quota.reason||"R2 bloqueado por protección de cuota.");
  for(const m of list)await env.CREDIZAS_FILES.delete(m.key);
}
async function clearDocumentGroup(env,record,scope,group){
  const arr=Array.isArray(record?.[scope]?.[group])?record[scope][group]:[];
  if(arr.length)await deleteR2Metas(env,arr);
  record[scope]=record[scope]||{};record[scope][group]=[];
}
async function resetStage3AfterQuoteChange(env,record){
  record.stage3=record.stage3||{};
  if(record.stage3.status==="CLIENTE NO ENVIA DATOS"&&record.stage3.documents_followup)record.stage3.documents_followup.status="ACTUALIZADO POR ADMINISTRADOR";
  delete record.stage3.seller_ratification;delete record.stage3.bank_approval;delete record.stage3.delivery;
  delete record.stage3.documents_ready_at;delete record.stage3.finalized_at;delete record.stage3.finalized_by;
  for(const g of ["bank_approval_image","approval_pdfs","delivery_photo","signed_documents"])await clearDocumentGroup(env,record,"stage3_documents",g);
}
async function deleteCaseDocumentAsAdmin(env,record,docId){
  const loc=locateCaseDocument(record,docId);if(!loc)throw new Error("Documento no encontrado.");
  await deleteR2Metas(env,[loc.meta]);
  record[loc.scope]=record[loc.scope]||{};const arr=[...(record[loc.scope][loc.group]||[])];arr.splice(loc.index,1);record[loc.scope][loc.group]=arr;
  if(loc.scope==="stage2_documents"){if(record.stage2)delete record.stage2.extraction;if(record.stage2_draft)delete record.stage2_draft.extraction;}
  if(loc.scope==="stage3_documents"){
    record.stage3=record.stage3||{};
    if(loc.group==="bank_approval_image"){
      delete record.stage3.bank_approval;delete record.stage3.delivery;delete record.stage3.documents_ready_at;delete record.stage3.finalized_at;delete record.stage3.finalized_by;
      for(const g of ["approval_pdfs","delivery_photo","signed_documents"])await clearDocumentGroup(env,record,"stage3_documents",g);
      record.stage3.status=record.stage3?.seller_ratification?.confirmed?"RATIFICADO":"PENDIENTE RATIFICACION";
    } else if(loc.group==="approval_pdfs"){
      delete record.stage3.delivery;delete record.stage3.finalized_at;delete record.stage3.finalized_by;
      for(const g of ["delivery_photo","signed_documents"])await clearDocumentGroup(env,record,"stage3_documents",g);
      record.stage3.status=record.stage3?.bank_approval?"RESPUESTA BANCO":"RATIFICADO";
    } else if(loc.group==="delivery_photo"||loc.group==="signed_documents"){
      delete record.stage3.delivery;delete record.stage3.finalized_at;delete record.stage3.finalized_by;
      record.stage3.status=(record?.stage3_documents?.approval_pdfs||[]).length>=3?"DOCUMENTOS LISTOS":"RESPUESTA BANCO";
    }
  }
  addCaseHistory(record,"DOCUMENTO_ELIMINADO_ADMIN","admin",{scope:loc.scope,group:loc.group,name:loc.meta?.name||""});
  await saveCaseRecord(env,record);return loc;
}

function stage2DocumentEntries(record) {
  const groups = record?.stage2_documents || {};
  return ["selfie","utility","income"].flatMap(k => Array.isArray(groups[k]) ? groups[k] : []);
}

function sameStoredGroup(existing, files) {
  const old = Array.isArray(existing) ? existing : [];
  if (old.length !== files.length) return false;
  return old.every((m, i) => {
    const f = files[i];
    return String(m?.name || "") === String(f?.name || "") &&
      Number(m?.size || 0) === Number(f?.size || 0) &&
      String(m?.type || "") === String(f?.type || "");
  });
}

async function persistStage2Documents(env, record, caseId, groups) {
  if (!env.CREDIZAS_FILES) throw new Error("R2 no está configurado para conservar los documentos del Paso 2.");
  const current = record.stage2_documents || { selfie:[], utility:[], income:[] };
  const changed = [];
  let oldBytes = 0, newBytes = 0, classA = 0;
  for (const category of ["selfie","utility","income"]) {
    const files = Array.isArray(groups[category]) ? groups[category] : [];
    const old = Array.isArray(current[category]) ? current[category] : [];
    if (sameStoredGroup(old, files)) continue;
    changed.push({ category, files, old });
    oldBytes += old.reduce((a, x) => a + Number(x?.size || 0), 0);
    newBytes += files.reduce((a, x) => a + Number(x?.size || 0), 0);
    classA += old.length + files.length;
  }
  if (!changed.length) return current;

  const quota = await reserveR2Usage(env, { class_a:classA, storage_delta:newBytes-oldBytes });
  if (!quota.ok) throw new Error(quota.reason || "R2 bloqueado por protección de cuota.");

  const next = { selfie:[...(current.selfie||[])], utility:[...(current.utility||[])], income:[...(current.income||[])] };
  for (const item of changed) {
    for (const old of item.old) {
      if (old?.key) await env.CREDIZAS_FILES.delete(old.key);
    }
    const metas = [];
    for (let i = 0; i < item.files.length; i++) {
      const file = item.files[i];
      const id = item.category + "-" + i;
      const key = `cases/${caseId}/documents/${item.category}/${i}-${safeR2FileName(file.name)}`;
      await env.CREDIZAS_FILES.put(key, file.stream(), {
        httpMetadata:{ contentType:file.type || "application/octet-stream" },
        customMetadata:{ case_id:String(caseId), category:item.category, original_name:String(file.name || "archivo") }
      });
      metas.push({ id, category:item.category, key, name:file.name || "archivo", type:file.type || "application/octet-stream", size:Number(file.size || 0), uploaded_at:new Date().toISOString() });
    }
    next[item.category] = metas;
  }
  record.stage2_documents = next;
  return next;
}

function findStage2Document(record, docId) {
  return stage2DocumentEntries(record).find(x => String(x?.id || "") === String(docId || "")) || null;
}

async function persistStage3Documents(env, record, caseId, groups) {
  if (!env.CREDIZAS_FILES) throw new Error("R2 no está configurado para conservar documentos del Paso 3.");
  const categories=["quote_evidence","bank_approval_image","approval_pdfs","delivery_photo","signed_documents"];
  const current = record.stage3_documents || { quote_evidence:[], bank_approval_image:[], approval_pdfs:[], delivery_photo:[], signed_documents:[] };
  const changed=[]; let oldBytes=0,newBytes=0,classA=0;
  for (const category of categories) {
    if(!Object.prototype.hasOwnProperty.call(groups||{},category)) continue;
    const files=Array.isArray(groups[category])?groups[category]:[];
    const old=Array.isArray(current[category])?current[category]:[];
    if (sameStoredGroup(old,files)) continue;
    changed.push({category,files,old});
    oldBytes += old.reduce((a,x)=>a+Number(x?.size||0),0);
    newBytes += files.reduce((a,x)=>a+Number(x?.size||0),0);
    classA += old.length + files.length;
  }
  if(!changed.length) return current;
  const quota=await reserveR2Usage(env,{class_a:classA,storage_delta:newBytes-oldBytes});
  if(!quota.ok) throw new Error(quota.reason||"R2 bloqueado por protección de cuota.");
  const next={}; for(const category of categories) next[category]=[...(current[category]||[])];
  for(const item of changed){
    for(const old of item.old) if(old?.key) await env.CREDIZAS_FILES.delete(old.key);
    const metas=[];
    for(let i=0;i<item.files.length;i++){
      const file=item.files[i];
      const id=`stage3-${item.category}-${Date.now()}-${i}`;
      const key=`cases/${caseId}/documents/stage3/${item.category}/${Date.now()}-${i}-${safeR2FileName(file.name)}`;
      await env.CREDIZAS_FILES.put(key,file.stream(),{httpMetadata:{contentType:file.type||"application/octet-stream"},customMetadata:{case_id:String(caseId),category:`stage3-${item.category}`,original_name:String(file.name||"archivo")}});
      metas.push({id,category:`stage3-${item.category}`,key,name:file.name||"archivo",type:file.type||"application/octet-stream",size:Number(file.size||0),uploaded_at:new Date().toISOString()});
    }
    next[item.category]=metas;
  }
  record.stage3_documents=next;
  return next;
}

async function getExampleConfig(env){ return (await kvGetJson(env,EXAMPLES_KV_KEY)) || {}; }
async function saveExampleFile(env,type,file){
  if(!EXAMPLE_TYPES.includes(type)) throw new Error("Tipo de ejemplo inválido.");
  if(!(file instanceof File)) throw new Error("Selecciona un archivo de ejemplo.");
  if(!String(file.type||"").startsWith("image/") && file.type!=="application/pdf") throw new Error("El ejemplo debe ser imagen o PDF.");
  if(file.size>8*1024*1024) throw new Error("El ejemplo no puede superar 8 MB.");
  if(!env.CREDIZAS_FILES) throw new Error("R2 no configurado.");
  const current=await getExampleConfig(env),old=current[type],oldBytes=Number(old?.size||0),newBytes=Number(file.size||0);
  const quota=await reserveR2Usage(env,{class_a:(old?.key?1:0)+1,storage_delta:newBytes-oldBytes});if(!quota.ok)throw new Error(quota.reason||"R2 bloqueado por cuota.");
  if(old?.key)await env.CREDIZAS_FILES.delete(old.key);
  const key=`config/examples/${type}/${Date.now()}-${safeR2FileName(file.name)}`;
  await env.CREDIZAS_FILES.put(key,file.stream(),{httpMetadata:{contentType:file.type||"application/octet-stream"},customMetadata:{type,original_name:String(file.name||"ejemplo")}});
  current[type]={type,key,name:file.name||"ejemplo",mime:file.type||"application/octet-stream",size:newBytes,updated_at:new Date().toISOString()};
  await kvPutJson(env,EXAMPLES_KV_KEY,current);return current[type];
}

function cookieMap(request) {
  const out = {};
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0,i).trim()] = decodeURIComponent(part.slice(i+1).trim());
  }
  return out;
}

function bytesToBase64Url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
}

async function hmacHex(secret, data) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name:"HMAC", hash:"SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
  return bytesToBase64Url(sig);
}

async function createAdminToken(env, user) {
  const secret = env.ADMIN_SESSION_SECRET || env.ADMIN_PASSWORD || "";
  if (!secret) throw new Error("Configura ADMIN_SESSION_SECRET o ADMIN_PASSWORD.");
  const payload = btoa(JSON.stringify({ u:user, exp:Date.now()+8*60*60*1000 })).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
  return payload + "." + await hmacHex(secret, payload);
}

async function verifyAdmin(request, env) {
  const identity=integrationIdentity(request); if(identity)return identity.role==="admin";
  const token = cookieMap(request).credizas_admin;
  if (!token) return false;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return false;
  const secret = env.ADMIN_SESSION_SECRET || env.ADMIN_PASSWORD || "";
  if (!secret) return false;
  if (await hmacHex(secret, payload) !== sig) return false;
  try {
    const padded = payload.replace(/-/g,"+").replace(/_/g,"/") + "===".slice((payload.length+3)%4);
    const data = JSON.parse(atob(padded));
    return data.exp > Date.now() && data.u === (env.ADMIN_USER || "admin");
  } catch { return false; }
}


function normalizeSellerName(v) {
  return String(v || "").trim().replace(/\s+/g, " ");
}

async function listSellers(env) {
  if (!env.CREDIZAS_KV) return [];
  return cachedRead(env,"sellers",120000,async()=>{const out=[];let cursor,iterations=0;do{const page=await env.CREDIZAS_KV.list({prefix:SELLER_PREFIX,limit:500,...(cursor?{cursor}:{})});for(const row of await kvReadMany(env,(page.keys||[]).map(k=>k.name)))if(row?.id&&row?.name&&row.active!==false)out.push({id:row.id,name:row.name,created_at:row.created_at||null});cursor=page.list_complete===false?page.cursor:null;if(page.list_complete===false&&(!cursor||++iterations>=20))throw new Error("No se pudo completar el directorio de vendedores.");}while(cursor);out.sort((a,b)=>a.name.localeCompare(b.name,"es"));return out;});
}

async function sellerPinHash(env, sellerId, pin) {
  const secret = env.ADMIN_SESSION_SECRET || env.ADMIN_PASSWORD || "credizas-local-secret";
  return hmacHex(secret, `seller:${sellerId}:${pin}`);
}

async function createSellerToken(env, seller) {
  const secret = env.ADMIN_SESSION_SECRET || env.ADMIN_PASSWORD || "";
  if (!secret) throw new Error("Configura ADMIN_SESSION_SECRET.");
  const payload = btoa(JSON.stringify({ sid:seller.id, n:seller.name, exp:Date.now()+12*60*60*1000 })).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
  return payload + "." + await hmacHex(secret, payload);
}

async function verifySeller(request, env) {
  const identity=integrationIdentity(request); if(identity)return identity.role==="seller"?identity.seller:null;
  const token = cookieMap(request)[SELLER_COOKIE];
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const secret = env.ADMIN_SESSION_SECRET || env.ADMIN_PASSWORD || "";
  if (!secret || await hmacHex(secret, payload) !== sig) return null;
  try {
    const padded = payload.replace(/-/g,"+").replace(/_/g,"/") + "===".slice((payload.length+3)%4);
    const data = JSON.parse(atob(padded));
    if (!(data.exp > Date.now()) || !data.sid) return null;
    const seller = await kvGetJson(env, SELLER_PREFIX + data.sid);
    if (!seller || seller.active === false) return null;
    return { id:seller.id, name:seller.name };
  } catch { return null; }
}

function sellerOwnsCase(record, seller) {
  if (!record || !seller) return false;
  if (record.vendedor_id) return String(record.vendedor_id) === String(seller.id);
  return normalizeSellerName(record.vendedor).toLowerCase() === normalizeSellerName(seller.name).toLowerCase();
}

function sellerCasePermissions(record) {
  syncLegacyCaseControl(record);
  const process = derivedCaseProcess(record);
  const p1 = stage1State(record) || "SUBIDA";
  const p2 = formalizationState(record) || "";
  const has1 = Boolean(record?.stage1);
  const has2 = Boolean(record?.stage2);
  const termsRatified = Boolean(record?.stage3?.seller_ratification?.confirmed);
  const current = process === "FORMALIZACION DE CREDITO" ? p2 : p1;
  const clientRejected = String(record?.stage3?.status || "") === "CREDITO NO ACEPTADO POR CLIENTE";
  const closed = p1 === "RECHAZADA" || p2 === "RECHAZADA" || clientRejected;
  const waitingDocuments=record?.stage3?.status==="CLIENTE NO ENVIA DATOS";
  return {
    edit_stage1: !closed && process === "PRECALIFICACION" && has1 && p1 === "REQUIERE DATOS",
    start_stage2: !closed && !waitingDocuments && p1 === "APROBADA" && termsRatified && has1 && !has2 && (p2 === "REQUIERE DATOS" || !p2),
    edit_stage2: !closed && !waitingDocuments && has2 && p2 === "REQUIERE DATOS",
    view_stage1: has1,
    view_stage2: p1 === "APROBADA" && termsRatified,
    view_stage3: p1 === "APROBADA",
    start_stage3: p1 === "APROBADA" && !closed && !termsRatified && !waitingDocuments,
    resume_rejected_offer:canResumeRejectedOffer(record),
    terms_ratified: termsRatified,
    stage3_status: record?.stage3?.status || (p1 === "APROBADA" ? "PENDIENTE CUOTAS" : ""),
    closed,
    requirement: current === "REQUIERE DATOS"
      ? (process === "FORMALIZACION DE CREDITO"
          ? (stageDetail(record,"FORMALIZACION DE CREDITO") || record?.ultimo_requerimiento || "")
          : (stageDetail(record,"PRECALIFICACION") || record?.ultimo_requerimiento || ""))
      : ""
  };
}

function addCaseHistory(record, event, actor, detail = {}) {
  record.history = Array.isArray(record.history) ? record.history : [];
  record.history.push({ at:new Date().toISOString(), event, actor, pending_for:pendingForCase(record).role, ...detail });
  if (record.history.length > 80) record.history = record.history.slice(-80);
}

function currentControlForRecord(record) {
  syncLegacyCaseControl(record);
  if (derivedCaseProcess(record) === "FORMALIZACION DE CREDITO") {
    if (record?.stage2) return record.stage2.control || (record.stage2.control = record.formalizacion_control || { proceso:"FORMALIZACION DE CREDITO", estado:formalizationState(record) || "REQUIERE DATOS", detalle:null });
    return record.formalizacion_control || (record.formalizacion_control = { proceso:"FORMALIZACION DE CREDITO", estado:formalizationState(record) || "REQUIERE DATOS", detalle:null });
  }
  if (record?.stage1) return record.stage1.control || (record.stage1.control = { proceso:"PRECALIFICACION", estado:stage1State(record) || "SUBIDA", detalle:null });
  return null;
}

// Orden explícito del Excel completo. Independiente de las columnas visibles en la tabla.
// Los datos provienen de los expedientes ya almacenados en KV; no se consultan ni alteran las fuentes externas.
const ADMIN_EXPORT_FIELDS = {
  id: "ID expediente",
  created_at: "Fecha creación",
  updated_at: "Última actualización",
  stage1_submitted_at: "Fecha envío Precalificación",
  stage2_submitted_at: "Fecha envío Formalización",
  vendedor: "Vendedor",
  vendedor_id: "ID vendedor",
  nombre: "Nombre completo cliente",
  dpi: "DPI",
  nit: "NIT",
  fecha_nacimiento: "Fecha nacimiento",
  telefono: "Teléfono cliente",
  estado_civil: "Estado civil",
  nombre_conyuge: "Cónyuge",
  genero: "Género",
  nacionalidad: "Nacionalidad",
  producto_interes: "Producto interés / línea",
  producto: "Producto solicitado",
  producto_id: "ID producto",
  producto_sku: "SKU",
  productos_detalle: "Productos seleccionados (cantidad, tipo, bodega, precio)",
  productos_cantidad: "Número de líneas de productos",
  precio_catalogo: "Precio catálogo interno (Q)",
  monto: "Monto solicitado (Q)",
  enganche_precalificacion: "Enganche estimado 5% (Q)",
  cuota_estimada: "Cuota estimada seleccionada",
  ingreso: "Ingreso promedio mensual (Q)",
  fuente_ingresos: "Fuente de ingresos",
  origen_ingresos: "Origen de ingresos",
  subtipo_ingreso: "Subtipo de ingreso",
  tipo_vivienda: "Tipo de vivienda",
  departamento: "Departamento cliente",
  municipio: "Municipio cliente",
  poblado: "Aldea / caserío / poblado",
  zona: "Zona del domicilio",
  cobertura_bda: "Cobertura BDA",
  cobertura_detalle: "Detalle cobertura BDA",
  nivel_educacion: "Nivel educación",
  direccion_completa: "Dirección completa domicilio",
  nombre_empresa: "Empresa / institución",
  giro_oficio: "Giro / actividad / oficio",
  direccion_empresa: "Dirección empresa / actividad",
  telefono_empresa: "Teléfono empresa / actividad",
  antiguedad: "Antigüedad laboral / actividad",
  referencia_1_nombre: "Referencia 1 nombre",
  referencia_1_parentesco: "Referencia 1 parentesco",
  referencia_1_celular: "Referencia 1 celular",
  referencia_2_nombre: "Referencia 2 nombre",
  referencia_2_parentesco: "Referencia 2 parentesco",
  referencia_2_celular: "Referencia 2 celular",
  referencia_3_nombre: "Referencia 3 nombre",
  referencia_3_parentesco: "Referencia 3 parentesco",
  referencia_3_celular: "Referencia 3 celular",
  proceso: "Proceso actual",
  estado: "Estado actual",
  estado_precalificacion: "Estado Precalificación",
  estado_formalizacion: "Estado Formalización",
  estado_paso3: "Estado Paso 3",
  detalle: "Detalle / información requerida",
  procede: "Qué procede con el cliente",
  pending_for: "Pendiente de",
  pending_detail: "Siguiente acción",
  respuesta_vendedor_precalificacion: "Respuesta vendedor P1",
  respuesta_vendedor_formalizacion: "Respuesta vendedor P2",
  cotizaciones_banco: "Cuotas reales propuestas (plazo y cuota)",
  enganche_real_cotizado: "Enganche real propuesto (Q)",
  cuotas_enviadas_at: "Fecha envío cuotas",
  cliente_no_contesta_at: "Fecha cliente no contesta",
  cliente_retomado_at: "Fecha retomar contacto",
  cliente_rechazo_at: "Fecha rechazo cliente",
  cliente_rechazo_nota: "Motivo rechazo cliente",
  plazo_ratificado: "Plazo ratificado (meses)",
  cuota_ratificada: "Cuota ratificada (Q)",
  enganche_ratificado: "Enganche ratificado (Q)",
  fecha_ratificacion: "Fecha ratificación",
  numero_autorizacion: "Autorización bancaria",
  cupo_aprobado: "Cupo aprobado banco (Q)",
  enganche_aprobado: "Enganche aprobado banco (Q)",
  plazo_aprobado: "Plazo aprobado banco (meses)",
  cuota_aprobada: "Cuota aprobada banco (Q)",
  fecha_respuesta_banco: "Fecha respuesta banco",
  fecha_registro_aprobacion: "Fecha registro aprobación",
  fecha_documentos_firma: "Fecha documentos para firma",
  documentos_firma_cantidad: "PDF firma cargados",
  evidencia_entrega_at: "Fecha evidencia final",
  ubicacion_entrega: "Ubicación Google Maps",
  fecha_finalizacion: "Fecha cierre crédito",
  closed_at: "Fecha cierre / rechazo",
  eventos_registrados: "Cantidad eventos bitácora",
  ultimo_evento: "Último evento bitácora"
};

const ADMIN_EXPORT_NUMBERS = new Set([
  "precio_catalogo","monto","enganche_precalificacion","ingreso",
  "enganche_real_cotizado","plazo_ratificado","cuota_ratificada","enganche_ratificado",
  "cupo_aprobado","enganche_aprobado","plazo_aprobado","cuota_aprobada",
  "documentos_firma_cantidad","eventos_registrados","productos_cantidad"
]);
const ADMIN_EXPORT_DATES = new Set([
  "created_at","updated_at","stage1_submitted_at","stage2_submitted_at",
  "cuotas_enviadas_at","cliente_no_contesta_at","cliente_retomado_at","cliente_rechazo_at",
  "fecha_ratificacion","fecha_respuesta_banco","fecha_registro_aprobacion","fecha_documentos_firma",
  "evidencia_entrega_at","fecha_finalizacion","closed_at"
]);

function exportCaseRow(rec) {
  const summary=caseSummary(rec);
  const s1=rec?.stage1?.data||{};
  const basic=s1?.datos_basicos||{};
  const sol=s1?.solicitud||{};
  const comp=s1?.informacion_complementaria||{};
  const s2=rec?.stage2?.data||{};
  const dom=s2?.domicilio||{};
  const dig=s2?.digitacion||{};
  const refs=Array.isArray(s2?.referencias)?s2.referencias:[];
  const stage3=rec?.stage3||{};
  const quotes=stage3?.quotes||{};
  const rat=stage3?.seller_ratification||{};
  const bank=stage3?.bank_approval||{};
  const delivery=stage3?.delivery||{};
  const followup=stage3?.client_followup||{};
  const rejection=stage3?.client_rejection||{};
  const history=visibleCaseHistory(rec);
  const result={...summary,
    nombre_conyuge:basic?.nombre_conyuge||"", genero:basic?.genero||"",
    nacionalidad:comp?.tipo_nacionalidad||"", producto_interes:basic?.producto_interes||"",
    producto_id:sol?.producto_id||"",
    productos_detalle:Array.isArray(sol?.productos)?sol.productos.map(p=>[p.cantidad+"×",p.nombre,"("+p.tipo+")",p.bodega||"", "Q"+p.precio_unitario].filter(Boolean).join(" ")).join(" | "):(sol?.producto_solicitado||""),
    productos_cantidad:Array.isArray(sol?.productos)?sol.productos.length:(sol?.producto_solicitado?1:0),
    enganche_precalificacion:sol?.enganche_precalificacion??"",
    cuota_estimada:sol?.cuota_estimada_seleccion||"",
    cobertura_detalle:comp?.cobertura_bda?.detail||"",
    direccion_completa:dom?.direccion_completa||"",
    nombre_empresa:dig?.nombre_empresa||"", giro_oficio:dig?.giro_oficio||"",
    direccion_empresa:dig?.direccion_empresa||"", telefono_empresa:dig?.telefono_empresa||"",
    antiguedad:dig?.antiguedad||"",
    cotizaciones_banco:Array.isArray(quotes.options)?quotes.options.map(o=>`${o.term_months??""} meses: Q${o.monthly_payment??""}`).join(" | "):"",
    enganche_real_cotizado:quotes?.down_payment??"",
    cuotas_enviadas_at:quotes?.sent_at||"",
    cliente_no_contesta_at:followup?.started_at||"",
    cliente_retomado_at:followup?.resumed_at||"",
    cliente_rechazo_at:rejection?.rejected_at||"",
    cliente_rechazo_nota:rejection?.note||"",
    plazo_ratificado:rat?.term_months??"", cuota_ratificada:rat?.monthly_payment??"",
    enganche_ratificado:rat?.down_payment??"",fecha_ratificacion:rat?.confirmed_at||"",
    numero_autorizacion:bank?.authorization_number||"",cupo_aprobado:bank?.approved_amount??"",
    enganche_aprobado:bank?.down_payment??"",plazo_aprobado:bank?.term_months??"",
    cuota_aprobada:bank?.monthly_payment??"",fecha_respuesta_banco:bank?.response_date||"",
    fecha_registro_aprobacion:bank?.recorded_at||"",
    fecha_documentos_firma:stage3?.documents_ready_at||"",
    documentos_firma_cantidad:rec?.stage3_documents?.approval_pdfs?.length??"",
    evidencia_entrega_at:delivery?.delivered_at||delivery?.received_at||"",
    ubicacion_entrega:delivery?.location_url||"",
    fecha_finalizacion:stage3?.finalized_at||"",closed_at:rec?.closed_at||"",
    eventos_registrados:history.length,
    ultimo_evento:history.length?history[history.length-1].event||"":""
  };
  for(let i=0;i<3;i++){
    const r=refs[i]||{};
    result[`referencia_${i+1}_nombre`]=r?.nombre_completo||"";
    result[`referencia_${i+1}_parentesco`]=r?.parentesco||"";
    result[`referencia_${i+1}_celular`]=r?.celular||"";
  }
  return result;
}

function xmlEscape(v) {
  // En XML 1.0 no son válidos los caracteres de control, aun si se escapan con entidades.
  return String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,"")
    .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\"/g,"&quot;").replace(/'/g,"&apos;");
}

function exportDate(v) {
  if(!v)return "";
  // Mantener las fechas de solo calendario tal como las digitó el usuario.
  const raw=String(v);
  const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if(match)return `${match[3]}/${match[2]}/${match[1]}`;
  const parsed=new Date(raw);
  if(Number.isNaN(parsed.getTime()))return raw;
  return new Intl.DateTimeFormat("es-GT",{timeZone:"America/Guatemala",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(parsed);
}

function makeExcelXml(records, fields) {
  const cols=fields.filter(f=>Object.hasOwn(ADMIN_EXPORT_FIELDS,f));
  const cell=(value,type="String")=>`<Cell><Data ss:Type="${type}">${xmlEscape(value)}</Data></Cell>`;
  const rows=[`<Row>${cols.map(f=>cell(ADMIN_EXPORT_FIELDS[f])).join("")}</Row>`];
  for (const rec of records) {
    const row=exportCaseRow(rec);
    rows.push(`<Row>${cols.map(f=>{
      let v=row[f]??"";
      if(ADMIN_EXPORT_DATES.has(f))v=exportDate(v);
      if(ADMIN_EXPORT_NUMBERS.has(f)&&v!==""&&v!==null&&Number.isFinite(Number(v)))return cell(Number(v),"Number");
      return cell(v);
    }).join("")}</Row>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Expedientes CrediZas"><Table>${rows.join("")}</Table></Worksheet></Workbook>`;
}

// -----------------------------
// INTEGRACIONES / SIMULACIÓN
// -----------------------------
async function postJsonToExternal(url, token, payload) {
  const headers = { "content-type": "application/json" };
  if (token) headers["authorization"] = `Bearer ${token}`;

  const r = await fetch(url, { method: "POST", headers, body: JSON.stringify(payload) });
  const text = await r.text();
  let responseBody;
  try { responseBody = JSON.parse(text); } catch { responseBody = text; }

  if (!r.ok) throw new Error(`Endpoint externo HTTP ${r.status}: ${String(text).slice(0, 800)}`);
  return { status: r.status, response: responseBody };
}

function deriveStage2IncomeRule(source, origin) {
  const s = String(source || "").trim().toUpperCase();
  const o = String(origin || "").trim().toUpperCase();

  if (s === "SALARIO" && o === "SALARIO FORMAL") {
    return { required: true, code: "SALARIO_FORMAL_REQUIERE_SUSTENTO" };
  }
  if (s === "SALARIO" && o === "SALARIO INFORMAL") {
    return { required: false, code: "SALARIO_INFORMAL_SIN_CONSTANCIA" };
  }
  if (s === "RENTAS" && o === "REMESAS") {
    return { required: false, code: "REMESAS_SIN_CONSTANCIA" };
  }
  if (s === "RENTAS" && o === "JUBILADO") {
    return { required: true, code: "JUBILADO_REQUIERE_SUSTENTO" };
  }
  if (s === "VENTAS" && o === "INDEPENDIENTE FORMAL") {
    return { required: true, code: "INDEPENDIENTE_FORMAL_REQUIERE_CONSTANCIA" };
  }
  if (s === "VENTAS" && o === "INDEPENDIENTE INFORMAL") {
    return { required: false, code: "INDEPENDIENTE_INFORMAL_SIN_SUSTENTO" };
  }
  return { required: false, code: "SIN_REGLA" };
}

async function submitInitialValidation(payload, env) {
  if (!env.INITIAL_VALIDATION_URL) {
    return {
      forwarded: false,
      mode: "simulation",
      status: "pending",
      request_id: crypto.randomUUID(),
      message: "No hay endpoint de validación inicial configurado. Usa los botones de simulación.",
      sent_payload: payload
    };
  }

  const out = await postJsonToExternal(env.INITIAL_VALIDATION_URL, env.INITIAL_VALIDATION_TOKEN, payload);
  return {
    forwarded: true,
    mode: "real",
    status: "received",
    request_id: crypto.randomUUID(),
    external: out
  };
}

async function submitFinal(payload, env) {
  if (!env.FINAL_SYSTEM_URL) {
    return {
      forwarded: false,
      mode: "preview",
      message: "FINAL_SYSTEM_URL no está configurado. JSON consolidado listo para integración.",
      payload
    };
  }

  const out = await postJsonToExternal(env.FINAL_SYSTEM_URL, env.FINAL_SYSTEM_TOKEN, payload);
  return { forwarded: true, mode: "real", external: out };
}

// -----------------------------
// HTML / UI
// -----------------------------
function textField(name, label, type = "text", extra = "") {
  return `<div class="field" data-field="${name}"><label>${label}</label><input name="${name}" type="${type}" autocomplete="off" ${extra}><span class="field-meta"></span></div>`;
}

function selectField(name, label, options) {
  return `<div class="field" data-field="${name}"><label>${label}</label><select name="${name}">${options.map(x => `<option value="${x}">${x || "Seleccionar"}</option>`).join("")}</select><span class="field-meta"></span></div>`;
}

function yesNo(name, label) {
  return selectField(name, label, ["", "SI", "NO"]);
}

const APP_HTML = String.raw`<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Solicitud fácil de crédito</title>
<style>
:root{--bg:#f5f7fb;--card:#fff;--line:#dce3ee;--text:#172033;--muted:#667085;--blue:#14577a;--yellow:#ffc400;--ok:#16a36a;--warn:#e99a18;--bad:#e5483d}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-family:Inter,system-ui,Segoe UI,Arial,sans-serif}header{background:#fff;border-bottom:1px solid var(--line);padding:18px}.header{max-width:1280px;margin:auto;display:flex;justify-content:space-between;gap:16px;align-items:center}.brand{font-size:13px;color:var(--blue);font-weight:900}.brand b{color:#d49f00}h1{font-size:21px;margin:3px 0}.subtitle{color:var(--muted);font-size:12px}main{max-width:1280px;margin:22px auto;padding:0 18px 60px}.screen.hidden,.hidden{display:none!important}.progress{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:18px}.pstep{border:1px solid var(--line);background:#edf1f6;color:#718096;padding:12px;border-radius:12px;font-weight:800;font-size:13px}.pstep.active{background:#e8f5fb;color:var(--blue);border-color:#9bd2e4}.pstep.done{background:#eaf8f1;color:#11734b;border-color:#a9e3c7}.pstep.blocked{background:#fff0ef;color:#b42318;border-color:#f6bbb7}.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px;margin-bottom:18px;box-shadow:0 5px 18px rgba(25,41,70,.04)}.card h2{font-size:18px;margin:0 0 8px}.card h3{font-size:14px;margin:22px 0 10px}.muted{color:var(--muted)}.notice{padding:12px 14px;border-radius:10px;background:#edf7fc;color:#175f7c;font-size:13px;margin:12px 0}.notice.success{background:#eaf8f1;color:#11734b}.notice.warning{background:#fff7e8;color:#945d00}.notice.bad{background:#fff0ef;color:#b42318}.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:13px}.grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:13px}.two{display:grid;grid-template-columns:1fr 1fr;gap:14px}@media(max-width:950px){.grid{grid-template-columns:repeat(2,1fr)}.grid3{grid-template-columns:repeat(2,1fr)}}@media(max-width:650px){.grid,.grid3,.two,.progress{grid-template-columns:1fr}}.section-title{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--line);padding-bottom:9px;margin-bottom:13px}.badge{display:inline-flex;border-radius:999px;padding:4px 8px;background:#e8eef5;color:#526277;font-size:10px;font-weight:800}.badge.ok{background:#dcfce7;color:#166534}.badge.warn{background:#ffedd5;color:#9a3412}.badge.bad{background:#fee2e2;color:#991b1b}.upload-card{border:1px solid var(--line);border-radius:14px;padding:13px;background:#fbfcfe}.upload-title{font-size:12px;font-weight:900;margin-bottom:8px;color:#43506a}.file-input{width:100%;border:1px solid #cbd5e1;border-radius:10px;padding:8px;background:#fff}.file-input::file-selector-button{border:0;border-radius:8px;padding:9px 12px;margin-right:9px;background:var(--blue);color:#fff;font-weight:800;cursor:pointer}.preview{height:230px;border:1px solid #d8e0ea;border-radius:10px;background:#fff;display:flex;align-items:center;justify-content:center;overflow:hidden;margin-top:10px}.preview img{width:100%;height:100%;object-fit:contain}.preview-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px;margin-top:12px}.doc-preview-card{border:1px solid #d8e0ea;border-radius:12px;background:#fff;overflow:hidden}.doc-preview-head{padding:8px 10px;border-bottom:1px solid #e7ecf2;font-size:11px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.doc-preview-body{height:230px;background:#f8fafc;display:flex;align-items:center;justify-content:center;overflow:hidden}.doc-preview-body img{width:100%;height:100%;object-fit:contain}.doc-preview-body iframe{width:100%;height:100%;border:0}.doc-preview-foot{padding:7px 10px;border-top:1px solid #e7ecf2;font-size:10px;color:var(--muted)}.file-meta{font-size:11px;color:var(--muted);margin-top:7px}.field{display:flex;flex-direction:column;gap:5px}.field label{font-size:12px;font-weight:750;color:#43506a}.field input,.field select,.field textarea{width:100%;border:1px solid #cbd5e1;background:#fff;border-radius:9px;padding:10px 11px;font:inherit}.field textarea{min-height:78px;resize:vertical}.field input[readonly]{background:#f3f6f9;color:#475467;font-weight:700}.field-meta{font-size:10px;color:#718096;min-height:13px}.field.ai-found input,.field.ai-found select,.field.ai-found textarea{border-color:#79d8ac;background:#f2fbf6}.field.ai-uncertain input,.field.ai-uncertain select,.field.ai-uncertain textarea{border-color:#f1bd65;background:#fffaf0}.field.ai-conflict input,.field.ai-conflict select,.field.ai-conflict textarea{border-color:#ef8d86;background:#fff5f4}.field.invalid-state input,.field.invalid-state select,.field.invalid-state textarea{border-color:#ef4444!important;background:#fff1f2!important;box-shadow:0 0 0 1px rgba(239,68,68,.08)}.field.valid-state input,.field.valid-state select,.field.valid-state textarea{border-color:#22a06b!important;background:#effaf4!important}.validation-box{border:1px solid #ef4444;background:#fff1f2;color:#991b1b;border-radius:12px;padding:12px 14px;margin-top:16px;font-size:12px}.validation-box.ok{border-color:#22a06b;background:#effaf4;color:#166534}.fixed-rule{border:1px solid #86d3aa;background:#effaf4;color:#166534;border-radius:9px;padding:10px 11px;font-size:12px;font-weight:800;min-height:42px;display:flex;align-items:center}.word-preview{height:100%;width:100%;overflow:hidden;background:#fff;padding:10px;font-size:9px;line-height:1.25;color:#172033}.word-preview h1,.word-preview h2,.word-preview h3{font-size:11px;margin:5px 0}.word-preview p{margin:3px 0}.word-preview table{font-size:8px;border-collapse:collapse;width:100%}.word-preview td,.word-preview th{border:1px solid #dde4ec;padding:2px}.word-fallback{text-align:center;padding:20px;color:#14577a}.word-fallback strong{display:block;font-size:16px;margin-bottom:8px}.result-accordion{padding:0!important;overflow:hidden}.result-accordion summary{list-style:none;cursor:pointer;padding:18px 20px;display:flex;gap:10px;align-items:center;justify-content:space-between;font-weight:900}.result-accordion summary::-webkit-details-marker{display:none}.result-accordion .accordion-body{padding:0 20px 20px}.expand-hint{font-size:11px;color:#667085;font-weight:700}.result-accordion[open] .expand-hint::after{content:" · Ocultar"}.result-accordion:not([open]) .expand-hint::after{content:" · Expandir"}.actions{display:flex;gap:9px;flex-wrap:wrap;margin-top:15px}button{border:0;border-radius:10px;padding:11px 15px;font-weight:800;cursor:pointer}button:disabled{opacity:.5;cursor:not-allowed}.primary{background:var(--blue);color:#fff}.yellow{background:var(--yellow);color:#2f2a00}.secondary{background:#e9eef5;color:#334155}.positive{background:var(--ok);color:#fff}.negative{background:var(--bad);color:#fff}.spinner{display:inline-block;width:14px;height:14px;border:2px solid rgba(255,255,255,.45);border-top-color:#fff;border-radius:50%;animation:spin .8s linear infinite;vertical-align:-2px}@keyframes spin{to{transform:rotate(360deg)}}pre{white-space:pre-wrap;word-break:break-word;background:#101827;color:#dbe7f3;border-radius:12px;padding:14px;font-size:11px;max-height:440px;overflow:auto}.tablebox{overflow:auto;border:1px solid var(--line);border-radius:10px}.rules{width:100%;border-collapse:collapse;font-size:12px}.rules th,.rules td{padding:9px 10px;border-bottom:1px solid var(--line);text-align:left}.rules th{background:#f8fafc}.step-summary{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.summary-chip{border:1px solid var(--line);border-radius:10px;padding:10px;background:#fafcff;font-size:12px}.reference-list{display:grid;gap:14px}.reference-card{border:1px solid #cfd9e6;border-radius:14px;background:#fbfcfe;padding:15px}.reference-card-title{font-size:14px;font-weight:900;color:var(--blue);padding-bottom:8px;margin-bottom:12px;border-bottom:1px solid #dfe6ef}.reference-card .grid{grid-template-columns:repeat(5,minmax(0,1fr))}.product-search-wrap{position:relative}.product-results{position:static;max-height:340px;overflow-y:auto;overflow-x:hidden;background:#fff;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 12px 28px rgba(15,23,42,.16);margin-top:4px}.product-option{display:grid;grid-template-columns:54px 1fr auto;gap:10px;align-items:center;padding:9px;border-bottom:1px solid #edf1f5;cursor:pointer}.product-option:hover{background:#f2f8fb}.product-option img{width:54px;height:54px;object-fit:cover;border-radius:8px;background:#eef2f6}.product-option .po-name{font-size:11px;font-weight:800}.product-option .po-meta{font-size:10px;color:#667085}.product-option .po-price{font-weight:900;color:#14577a;font-size:12px}.selected-product{border:1px solid #86d3aa;background:#effaf4;border-radius:14px;padding:12px;margin-top:10px;font-size:11px}.selected-product-card{display:grid;grid-template-columns:92px 1fr;gap:14px;align-items:center}.selected-product-card img{width:92px;height:92px;object-fit:contain;border-radius:10px;background:#fff;border:1px solid #d8e5dc}.selected-product-card .sp-name{font-size:15px;font-weight:900;color:#153f55;margin-bottom:4px}.selected-product-card .sp-sku{font-size:11px;color:#667085}.selected-product-card .sp-amount{font-size:14px;font-weight:900;color:#11734b;margin-top:7px}.installment-grid{display:grid;grid-template-columns:repeat(5,minmax(130px,1fr));gap:9px}.installment-card{border:1px solid #dce3ee;border-radius:11px;background:#fafcff;padding:10px}.installment-card strong{display:block;color:#14577a;font-size:13px}.installment-card span{display:block;font-size:15px;font-weight:900;margin-top:3px}.installment-card small{display:block;color:#9a3412;margin-top:4px;font-size:9px}@media(max-width:850px){.installment-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}.seller-login-grid{display:grid;grid-template-columns:1fr 180px auto;gap:10px;align-items:end}.seller-bar{display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap}.lock-note{border:1px solid #f0c36b;background:#fff8e8;color:#7b5100;border-radius:10px;padding:11px 13px;margin-bottom:12px}.case-row .case-actions{display:flex;gap:7px;align-items:center;flex-wrap:wrap}@media(max-width:700px){.seller-login-grid{grid-template-columns:1fr}}.home-actions{display:grid;grid-template-columns:1fr 1fr;gap:16px}.home-panel{border:1px solid var(--line);border-radius:14px;padding:16px;background:#fff}.case-results{display:grid;gap:8px;margin-top:12px}.case-row{border:1px solid var(--line);border-radius:10px;padding:11px;background:#fafcff;display:flex;justify-content:space-between;gap:12px;align-items:center}.case-row strong{display:block}.case-meta{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}.seller-state{font-size:12px;font-weight:900;border-radius:999px;padding:7px 11px;background:#e8eef5;color:#475467;line-height:1.1}.seller-state.review{background:#e0f2fe;color:#075985}.seller-state.ok{background:#dcfce7;color:#166534}.seller-state.bad{background:#fee2e2;color:#991b1b}.seller-state.warn{background:#ffedd5;color:#9a3412}.seller-process{font-size:11px;font-weight:900;border-radius:999px;padding:6px 10px;background:#f1f5f9;color:#475569}.seller-stage-card{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.seller-stage-name{font-size:10px;font-weight:900;color:#64748b;text-transform:uppercase;letter-spacing:.02em}.status-row{display:grid;grid-template-columns:180px 1fr;gap:12px;align-items:end}.state-detail.hidden{display:none!important}.top-nav{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.draft-banner{border:1px solid #f4c56d;background:#fff8e8;color:#805400;padding:10px 12px;border-radius:10px;margin-top:10px}.catalog-price-note{font-size:10px;color:#667085;margin-top:4px}@media(max-width:700px){.home-actions,.status-row{grid-template-columns:1fr}}@media(max-width:1050px){.reference-card .grid{grid-template-columns:repeat(2,1fr)}}@media(max-width:700px){.step-summary,.reference-card .grid{grid-template-columns:1fr}}
.stage3-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.quote-row{display:grid;grid-template-columns:1fr 1fr auto;gap:8px;align-items:end;margin-bottom:8px}.quote-card{border:2px solid #dce3ee;border-radius:13px;padding:12px;background:#fff;cursor:pointer}.quote-card.selected{border-color:#16a36a;background:#effaf4}.quote-card strong{font-size:16px}.reply-box{border:1px solid #f0c36b;background:#fff8e8;border-radius:12px;padding:12px;margin:12px 0}.example-link{display:inline-flex;margin-top:7px;font-size:11px;font-weight:800;color:#14577a;text-decoration:none}.stage3-doc-list{display:grid;gap:8px;margin-top:10px}.stage3-doc-list a{display:block;padding:9px 11px;border:1px solid #dce3ee;border-radius:9px;background:#fff;text-decoration:none;color:#14577a;font-weight:800}.quote-evidence-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:10px 0}.quote-evidence-item{border:1px solid #dce3ee;border-radius:11px;padding:7px;background:#fff}.quote-evidence-item img{display:block;width:100%;height:130px;object-fit:contain;border-radius:8px;background:#f8fafc}.quote-evidence-item span{display:block;font-size:10px;color:#667085;margin-top:5px;overflow-wrap:anywhere}.ocr-box{border:1px dashed #8fb6c7;background:#f7fbfd;border-radius:13px;padding:13px;margin:12px 0}.ocr-progress{height:9px;border-radius:999px;background:#e5edf3;overflow:hidden;margin-top:8px}.ocr-progress span{display:block;height:100%;background:#14577a;width:0;transition:width .2s}.quote-select{width:100%;padding:11px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;font-weight:800}.credit-track{display:flex;gap:0;margin-top:10px;overflow:auto;padding:4px 0}.track-step{min-width:92px;position:relative;padding:8px 9px 8px 25px;background:#eef2f6;color:#667085;font-size:10px;font-weight:850;border-top:1px solid #dbe4ec;border-bottom:1px solid #dbe4ec}.track-step:before{content:"";position:absolute;left:9px;top:50%;width:9px;height:9px;border-radius:50%;background:#aab7c4;transform:translateY(-50%)}.track-step.done{background:#eaf8f1;color:#166534}.track-step.done:before{background:#22a06b}.track-step.current{background:#e0f2fe;color:#075985}.track-step.current:before{background:#0ea5e9}.track-step.bad{background:#fee2e2;color:#991b1b}.track-step.bad:before{background:#dc2626}.track-step:first-child{border-radius:9px 0 0 9px;border-left:1px solid #dbe4ec}.track-step:last-child{border-radius:0 9px 9px 0;border-right:1px solid #dbe4ec}.finalize-box{border:1px solid #86d3aa;background:#effaf4;border-radius:12px;padding:13px;margin-top:16px}.signed-doc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:9px;margin-top:9px}.signed-doc-grid a{display:block;border:1px solid #dce3ee;border-radius:10px;padding:7px;background:#fff}.signed-doc-grid img{width:100%;height:120px;object-fit:contain;background:#f8fafc;border-radius:7px}.geo-grid{display:grid;grid-template-columns:1fr 1fr auto;gap:9px;align-items:end}.admin-files{border:1px solid #d7e0e8;background:#f8fafc;border-radius:12px;padding:12px;margin:12px 0}.admin-file-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid #e5eaf0}.admin-file-row:last-child{border-bottom:0}.admin-file-name{min-width:0;overflow-wrap:anywhere;font-size:11px}.mini-danger{border:0;border-radius:8px;background:#b42318;color:white;font-weight:850;padding:7px 9px;cursor:pointer}.bank-ocr-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;margin-top:10px}.bank-ocr-value{border:1px solid #dce3ee;border-radius:10px;background:#fff;padding:10px}.bank-ocr-value strong{display:block;font-size:10px;color:#667085;margin-bottom:4px}.bank-ocr-value span{font-weight:850}.ocr-raw{max-height:130px;overflow:auto;font-size:10px;white-space:pre-wrap;background:#111827;color:#f8fafc;border-radius:9px;padding:9px}.temp-file-note{border:1px solid #b8d8e8;background:#f0f9ff;border-radius:10px;padding:10px;font-size:11px;margin-top:8px}@media(max-width:700px){.stage3-grid,.quote-row,.geo-grid,.bank-ocr-grid{grid-template-columns:1fr}}
</style>
<style>
/* V23.6: un solo desplegable propio dentro de cada cuadro, sin flecha nativa datalist. */
.location-picker{position:relative;width:100%;min-width:0;z-index:1}
.location-picker:focus-within{z-index:50}
.field .location-picker input{display:block;width:100%;min-width:0;padding-right:44px}
.location-picker .location-toggle{position:absolute;top:50%;right:6px;transform:translateY(-50%);width:32px;height:calc(100% - 12px);padding:0;display:grid;place-items:center;min-width:0;border:0;border-radius:7px;background:transparent;color:#14577a;font-size:20px;font-weight:800;line-height:1;cursor:pointer}
.location-picker .location-toggle:hover,.location-picker .location-toggle[aria-expanded="true"]{background:#eaf3f8}
.location-picker .location-toggle:focus-visible{outline:2px solid #14577a;outline-offset:1px}
.location-menu{position:absolute;top:calc(100% + 4px);left:0;right:0;z-index:250;background:#fff;border:1px solid #cbd5e1;border-radius:9px;max-height:245px;overflow-y:auto;padding:5px;box-shadow:0 12px 25px #0002}
.location-menu.hidden{display:none!important}
.location-choice{display:block;width:100%;text-align:left;margin:0 0 3px;padding:9px;border:0;border-radius:6px;background:#f1f5f9;color:#172033;font:inherit;cursor:pointer;overflow-wrap:anywhere}
.location-choice:hover,.location-choice.active,.location-choice:focus-visible{background:#dbeafe;color:#16466a}
.location-clear-choice{background:#fff5e9;color:#9a3412}
.selected-product [data-selected-line]{background:#fff;border:1px solid #dce3ee;padding:9px;border-radius:9px;margin-top:7px}.selected-product [data-selected-line] input{max-width:100px}.fcb-price-prompt{font-size:12px;color:#9a3412}
</style></head>
<body>
<div id="globalSendProgress" style="display:none;position:fixed;right:18px;bottom:18px;z-index:99999;width:min(360px,calc(100vw - 36px));"><div style="background:#fff;border:1px solid #dce3ee;border-radius:14px;padding:14px;box-shadow:0 16px 45px rgba(15,23,42,.24)"><div id="globalSendTitle" style="font-weight:900;font-size:14px;margin-bottom:5px;color:#172033">Procesando información…</div><div style="height:9px;border-radius:999px;background:#e2e8f0;overflow:hidden;margin-top:9px"><div id="globalSendBar" style="height:100%;width:6%;background:linear-gradient(90deg,#14577a,#22c55e);transition:width .3s ease"></div></div><div id="globalSendPct" style="text-align:right;font-size:11px;font-weight:800;margin-top:4px;color:#475569">6%</div><div style="font-size:11px;color:#64748b;margin-top:5px">No cierres esta ventana hasta que termine.</div></div></div>
<header>
<div class="header">
  <div><div class="brand">Zas<b>Home</b> · Centro Inteligente de Información</div><h1 id="pageTitle">Solicitud fácil de crédito · Paso 1</h1><div class="subtitle" id="pageSubtitle">Sube el DPI, revisa los datos y completa lo que falta.</div></div>
  <div class="top-nav"><button type="button" class="secondary" id="homeBtn">Inicio</button><a href="/admin" style="text-decoration:none"><button type="button" class="secondary">Ir a administrador</button></a><span class="badge">Fácil y guiado</span></div>
</div>
</header>
<main>

<section id="screenLogin" class="screen">
  <section class="card">
    <div class="section-title"><h2>Ingreso de vendedor</h2><span class="badge">Acceso</span></div>
    <div class="notice">Selecciona tu nombre e ingresa tu PIN de 4 números. Si eres vendedor nuevo, crea tu acceso una sola vez.</div>
    <div class="seller-login-grid">
      <div class="field"><label>Vendedor</label><select id="sellerLoginSelect"><option value="">Cargando vendedores...</option></select></div>
      <div class="field"><label>PIN de 4 números</label><input id="sellerLoginPin" type="password" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" placeholder="••••"></div>
      <button type="button" class="primary" id="sellerLoginBtn">Ingresar</button>
    </div>
    <div id="sellerLoginMsg"></div>
    <details style="margin-top:18px"><summary style="cursor:pointer;font-weight:900;color:#14577a">Soy vendedor nuevo · Crear acceso</summary>
      <div class="grid3" style="margin-top:12px">
        <div class="field"><label>Nombre completo *</label><input id="newSellerName" placeholder="Ej. MARÍA LÓPEZ"></div>
        <div class="field"><label>Crear PIN *</label><input id="newSellerPin" type="password" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" placeholder="4 números"></div>
        <div class="field"><label>Confirmar PIN *</label><input id="newSellerPin2" type="password" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" placeholder="Repite el PIN"></div>
      </div>
      <button type="button" class="yellow" id="registerSellerBtn" style="margin-top:12px">Crear mi acceso</button><div id="registerSellerMsg"></div>
    </details>
  </section>
</section>

<section id="screenHome" class="screen hidden">
  <section class="card">
    <div class="seller-bar"><div><div class="section-title" style="border:0;margin:0;padding:0"><h2>Mis solicitudes</h2></div><div class="muted" id="sellerGreeting"></div></div><button type="button" class="secondary" id="sellerLogoutBtn">Cerrar sesión</button></div>
    <div id="draftBanner" class="draft-banner hidden"><strong>Hay un borrador guardado en este equipo.</strong><br><div class="actions" style="margin-top:8px"><button type="button" id="resumeDraftBtn" class="yellow">Retomar borrador</button><button type="button" id="deleteDraftBtn" class="secondary">Borrar borrador</button></div></div>
    <div class="home-actions" style="margin-top:14px">
      <div class="home-panel"><h3 style="margin-top:0">Nueva solicitud</h3><p class="muted">Crea una nueva precalificación para un cliente.</p><button type="button" class="primary" id="newCaseBtn">Nueva solicitud</button></div>
      <div class="home-panel"><h3 style="margin-top:0">Buscar mis solicitudes</h3><div class="field"><label>Nombre, DPI, NIT o teléfono</label><input id="caseSearchInput" placeholder="Buscar cliente"></div><button type="button" class="secondary" id="caseSearchBtn" style="margin-top:12px">Buscar</button></div>
    </div>
    <div class="actions" style="margin-top:12px"><button type="button" class="secondary" id="sellerRefreshBtn">Actualizar solicitudes</button><span class="muted">Consulta solo al abrir, buscar, cambiar de página o actualizar.</span></div><div id="sellerListStatus" class="muted" role="status"></div>
    <div id="caseSearchResults" class="case-results" style="margin-top:16px"></div><div class="actions"><button type="button" class="secondary" id="sellerPrevPage" disabled>Anterior</button><span id="sellerPageInfo" class="muted"></span><button type="button" class="secondary" id="sellerNextPage" disabled>Siguiente</button><label>Por página <select id="sellerPageSize"><option>10</option><option selected>20</option><option>50</option></select></label></div>
  </section>
</section>

<section id="screen1" class="screen hidden">
  <div class="progress"><div class="pstep active" id="p1">1 · Subir DPI</div><div class="pstep" id="p2">2 · Revisar datos</div><div class="pstep" id="p3">3 · Enviar solicitud</div><div class="pstep" id="p4">4 · Resultado</div></div>

  <section class="card" id="stage1UploadCard">
    <div class="section-title"><h2>1. Sube el DPI del cliente</h2><span class="badge">Solo esto para empezar</span></div>
    <div class="notice">Sube una foto clara del DPI por enfrente y por atrás. El sistema leerá automáticamente lo que pueda y luego te pedirá completar únicamente lo que falte.</div>
    <div class="two">
      <div class="upload-card"><div class="upload-title">Foto 1: DPI de enfrente *</div><input id="dpiFront" class="file-input" type="file" accept="image/*"><div class="preview" id="prevDpiFront"><span class="muted">Pendiente</span></div><div class="file-meta" id="metaDpiFront">Sin archivo</div></div>
      <div class="upload-card"><div class="upload-title">Foto 2: DPI de atrás *</div><input id="dpiBack" class="file-input" type="file" accept="image/*"><div class="preview" id="prevDpiBack"><span class="muted">Pendiente</span></div><div class="file-meta" id="metaDpiBack">Sin archivo</div></div>
    </div>
    <div id="uploadStatus" class="notice warning">Sube primero las dos fotos del DPI: enfrente y atrás.</div>
    <div class="actions"><button type="button" class="primary" id="analyzeBtn" disabled>Leer datos del DPI</button><button type="button" class="secondary" id="stage1ManualBtn" disabled>Completar manualmente</button><button type="button" class="secondary" id="resetBtn">Reiniciar</button></div><div id="extractMsg"></div>
  </section>

  <section class="card hidden" id="formCard">
    <div class="section-title"><h2>2. Revisa y completa los datos del cliente</h2><span class="badge" id="qualityBadge">Revisar</span></div><div id="qualityBox"></div>
    <form id="preForm">
      <div class="grid">
        ${textField("datos_basicos.nombre_completo","Nombre completo *")}
        ${textField("datos_basicos.numero_dpi","Número de DPI *")}
        ${textField("datos_basicos.fecha_nacimiento","Fecha de nacimiento *","date")}
        ${textField("datos_basicos.nit","NIT *")}
        ${textField("datos_basicos.numero_celular","Celular del cliente *","tel")}
        ${selectField("datos_basicos.estado_civil","Estado civil *",["","SOLTERO","CASADO","VIUDO"])}
        ${textField("datos_basicos.nombre_conyuge","Nombre del cónyuge (si aplica)")}
        ${selectField("datos_basicos.genero","Género *",["","MASCULINO","FEMENINO"])}
        ${textField("datos_basicos.producto_interes","Producto de interés","text",'readonly value="CCO ELECTRO"')}
        <div class="field product-search-wrap" data-field="solicitud.producto_solicitado" style="grid-column:1/-1"><label>¿Qué productos quiere el cliente? * (puedes agregar varios)</label>
          <div class="actions" style="margin:8px 0" id="catalogModeButtons"><button type="button" data-catalog-mode="combo" class="secondary">Combos</button><button type="button" data-catalog-mode="individual" class="yellow">Individual</button><button type="button" data-catalog-mode="fcb" class="secondary" id="fcbModeBtn" style="display:none">FCB</button></div>
          <select id="fcbWarehouse" class="hidden" style="margin-bottom:8px"><option value="">Todas mis bodegas autorizadas</option></select>
          <input id="productSearch" type="text" autocomplete="off" placeholder="Buscar nombre o SKU y pulsar Enter"><button type="button" class="secondary" id="productSearchBtn" style="margin-top:5px">Buscar</button>
          <input type="hidden" name="solicitud.producto_solicitado"><input type="hidden" name="solicitud.producto_id"><input type="hidden" name="solicitud.producto_sku"><input type="hidden" name="solicitud.producto_imagen_url"><input type="hidden" name="solicitud.producto_precio_catalogo">
          <div id="productResults" class="product-results hidden"></div><div id="selectedProduct" class="selected-product hidden"></div><span class="field-meta">Selecciona Combo, Individual o FCB. En FCB se exige precio comercial: el costo del inventario no se usa como precio de venta. El monto de la solicitud suma todos los productos y aplica +10%, redondeando a Q50.</span></div>
        ${textField("solicitud.monto_total_solicitado","¿Cuánto desea solicitar el cliente?","number",'readonly step="50"')}
        ${textField("solicitud.enganche_precalificacion","Enganche de precalificación · 5%","number",'readonly step="0.01"')}
        <div class="notice warning" style="grid-column:1/-1;margin:0"><strong>Enganche de precalificación:</strong> se muestra el 5% como referencia inicial. <strong>Puede ser Q0.00</strong>, sujeto al récord crediticio del cliente.</div>
        <div class="field" style="grid-column:1/-1"><label>Cuotas estimadas por plazo</label><select id="estimatedInstallments" name="solicitud.cuota_estimada_seleccion"><option value="">Selecciona una opción</option></select><span class="field-meta">Referencia inicial. <strong>La cuota puede ser más baja dependiendo del récord crediticio del cliente.</strong> Las cuotas reales serán enviadas posteriormente por el administrador antes de Formalización.</span></div>
        ${textField("informacion_complementaria.ingreso_promedio_mensual","Ingreso promedio mensual del cliente *","number",'min="0" step="0.01"')}
        ${textField("datos_basicos.dpi_foto","DPI FOTO","text","readonly")}
      </div>

      <h3>¿Cómo obtiene sus ingresos?</h3>
      <div class="notice warning"><strong>Guía sencilla:</strong> elige primero la Fuente. El sistema te mostrará solo los Orígenes correctos y luego colocará el Subtipo correspondiente.</div>
      <div class="grid3">
        ${selectField("informacion_complementaria.fuente_ingresos","Fuente de ingresos *",["","SALARIO","RENTAS","VENTAS"])}
        ${selectField("informacion_complementaria.origen_ingresos","Origen de ingresos *",[""])}
        ${selectField("informacion_complementaria.subtipo_ingreso","Subtipo de ingreso *",[""])}
      </div>

      <h3>Información complementaria</h3>
      <div class="grid">
        ${textField("informacion_complementaria.tipo_nacionalidad","Tipo de nacionalidad","text",'readonly value="GUATEMALA"')}
        ${selectField("informacion_complementaria.tipo_vivienda","Tipo de vivienda *",["","PROPIA","VIVE CON FAMILIARES","ARRENDADA","PRESTADA"])}
        <div class="field" data-field="informacion_complementaria.departamento"><label>Departamento del domicilio *</label><div class="location-picker"><input id="coverageDepartment" name="informacion_complementaria.departamento" data-options-id="coverageDepartments" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="coverageDepartmentMenu" placeholder="Busca o despliega departamentos"><button id="coverageDeptDrop" type="button" class="location-toggle" aria-label="Abrir lista de departamentos" aria-haspopup="listbox" aria-expanded="false" title="Mostrar departamentos">▾</button></div><datalist id="coverageDepartments"></datalist><span class="field-meta">Pulsa la flecha dentro del campo o escribe para buscar; también puedes ingresar un departamento manualmente.</span><span class="field-meta" id="coverageDirectorySource"></span></div>
        <div class="field" data-field="informacion_complementaria.municipio"><label>Municipio del domicilio *</label><div class="location-picker"><input id="coverageMunicipality" name="informacion_complementaria.municipio" data-options-id="coverageMunicipalities" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="coverageMunicipalityMenu" placeholder="Busca o despliega municipios"><button id="coverageMunDrop" type="button" class="location-toggle" aria-label="Abrir lista de municipios" aria-haspopup="listbox" aria-expanded="false" title="Mostrar municipios">▾</button></div><datalist id="coverageMunicipalities"></datalist><span class="field-meta">Pulsa la flecha dentro del campo o escribe para buscar; también puedes ingresar un municipio manualmente.</span></div>
        <div class="field" data-field="informacion_complementaria.poblado"><label>Aldea / colonia / barrio / caserío (opcional)</label><div class="location-picker"><input id="coverageTown" name="informacion_complementaria.poblado" data-options-id="coverageTowns" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="coverageTownMenu" placeholder="Aldea, colonia, caserío, barrio, finca..."><button id="coverageTownDrop" type="button" class="location-toggle" aria-label="Abrir lista de aldeas, colonias y barrios" aria-haspopup="listbox" aria-expanded="false" title="Mostrar localidades">▾</button></div><datalist id="coverageTowns"></datalist><span class="field-meta">Pulsa la flecha dentro del campo o escribe libremente si no aparece; se verificará la observación BDA.</span></div>
        <div class="field" data-field="informacion_complementaria.zona"><label>Zona del domicilio (si aplica)</label><div class="location-picker"><input id="coverageZone" name="informacion_complementaria.zona" data-options-id="coverageZones" placeholder="Ej. 3" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="coverageZoneMenu"><button type="button" id="coverageZoneDrop" class="location-toggle" aria-label="Abrir lista de zonas" aria-haspopup="listbox" aria-expanded="false" title="Mostrar zonas">▾</button></div><datalist id="coverageZones"></datalist><span class="field-meta">Pulsa la flecha para ver las zonas BDA; también puedes escribir una zona manualmente.</span></div>
        ${selectField("informacion_complementaria.nivel_educacion","Nivel de educación *",["","PRIMARIA","BÁSICOS","DIVERSIFICADO","UNIVERSIDAD","OTRO"])}
      </div>
      <div id="coverageNotice" class="notice" style="margin-top:12px"><strong>Cobertura BDA:</strong> selecciona departamento y municipio.</div>
      <div id="stage1AdminNotice" class="hidden"></div>
      <div id="stage1ReplyBox" class="reply-box hidden"><strong>Respuesta al administrador</strong><div class="muted" style="margin:5px 0 8px">Explica qué corregiste o responde lo solicitado antes de reenviar.</div><textarea id="stage1SellerReply" rows="3" placeholder="Ej. Se corrigió el NIT y se confirmó el domicilio."></textarea></div>

      <div id="stage1ValidationBox" class="validation-box">Completa los campos obligatorios marcados en rojo.</div>
      <label style="display:flex;gap:9px;align-items:flex-start;margin-top:18px"><input id="verified" type="checkbox" style="margin-top:4px"><span>Confirmo que revisé los datos del cliente y completé lo que hacía falta.</span></label>
      <div class="actions"><button type="submit" class="yellow" id="submitBtn">Enviar solicitud del paso 1</button><button type="button" class="secondary hidden" id="cancelEditStage1">Cancelar edición</button><button type="button" class="secondary" id="showJsonBtn">Ver datos enviados</button><button type="button" class="primary" id="stage1PdfBtnForm" disabled>Descargar PDF del Paso 1</button></div><div class="muted" id="stage1PdfHint" style="margin-top:8px">El PDF se habilita después de enviar correctamente el Paso 1.</div><div id="submitMsg"></div><pre id="jsonPreview" class="hidden"></pre>
    </form>
  </section>

  <section class="card hidden" id="decisionCard"><div class="section-title"><h2>Precalificación enviada</h2><span class="badge ok" id="decisionBadge">Subida</span></div><div id="decisionBody"></div><div class="actions"><button type="button" class="secondary" id="stage1PdfBtn" disabled>Descargar expediente del Paso 1 (PDF)</button><button type="button" class="primary" id="backHomeAfterStage1">Volver a mis solicitudes</button></div></section>
</section>

<section id="screen2" class="screen hidden">
  <div class="progress"><div class="pstep done">1 · Precalificación</div><div class="pstep active">2 · Documentos</div><div class="pstep">3 · Completar datos</div><div class="pstep">4 · Envío final</div></div>

  <section class="card" id="stage2IntroCard">
    <div class="section-title"><h2>Paso 2 · Documentos y datos restantes</h2><span class="badge ok">Paso 1 aprobado</span></div>
    <div class="notice success">No volveremos a pedir los datos del Paso 1. Aquí solo debes solicitar al cliente lo que falta para completar el expediente.</div><div id="stage2AccessNotice"></div>
    <div class="step-summary" id="stage2Summary"></div><div class="actions"><button type="button" class="secondary" id="stage1PdfBtn2">Descargar PDF del Paso 1</button><button type="button" class="primary" id="finalPdfBtnTop" disabled>Descargar expediente completo (PDF)</button></div><div class="muted" id="finalPdfHint" style="margin-top:8px">El expediente completo se habilita después de enviar correctamente el Paso 2.</div>
  </section>

  <section class="card" id="stage2DocsCard">
    <div class="section-title"><h2>1. Primero sube los documentos</h2><span class="badge">Luego la IA completa datos</span></div><div class="notice">En este momento solo debes cargar los documentos indicados. Después pulsa <strong>Leer documentos y completar datos</strong>; entonces aparecerá el formulario con únicamente la información que falte.</div>
    <div class="grid3">
      <div class="upload-card"><div class="upload-title">SELFIE CON DPI *</div><div class="muted">Foto del cliente sosteniendo el DPI a la altura del rostro.</div><a class="example-link hidden" id="exampleSelfieLink" target="_blank">Ver ejemplo correcto</a><input id="stage2Selfie" class="file-input" type="file" accept="image/*"><div class="preview" id="prevStage2Selfie"><span class="muted">Pendiente</span></div><div class="file-meta" id="metaStage2Selfie">Sin archivo</div></div>
      <div class="upload-card"><div class="upload-title">DOCUMENTO DE DOMICILIO *</div><div class="muted">Recibo de luz, agua o constancia municipal.</div><a class="example-link hidden" id="exampleUtilityLink" target="_blank">Ver ejemplo</a><input id="stage2Utility" class="file-input" type="file" accept="image/*,.pdf,.doc,.docx,.rtf,.odt,.txt,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" multiple><div class="file-meta" id="metaStage2Utility">Sin archivo</div><div class="preview-grid" id="previewStage2Utility"></div></div>
      <div class="upload-card" id="stage2IncomeCard"><div class="upload-title" id="stage2IncomeTitle">SUSTENTO DE INGRESOS</div><div class="muted" id="stage2IncomeHelp"></div><input id="stage2Income" class="file-input" type="file" accept="image/*,.pdf,.doc,.docx,.rtf,.odt,.txt,application/pdf" multiple><div class="file-meta" id="metaStage2Income">Sin archivo</div><div class="preview-grid" id="previewStage2Income"></div></div>
    </div>
    <div id="stage2DocsStatus" class="notice warning">Completa los documentos indicados.</div>
    <div class="actions"><button type="button" class="primary" id="stage2AnalyzeBtn" disabled>Leer documentos y completar datos</button><button type="button" class="secondary" id="stage2ManualBtn" disabled>Completar manualmente</button><button type="button" class="secondary hidden" id="stage2NoDocumentsBtn">No envía datos</button></div><div id="stage2ExtractMsg"></div>
  </section>

  <section class="card hidden" id="stage2FormCard">
    <div class="section-title"><h2>2. Completa únicamente lo que falta</h2><span class="badge" id="stage2QualityBadge">Revisar</span></div>
    <div id="stage2QualityBox"></div>
    <form id="stage2Form">
      <h3>Domicilio</h3>
      <div class="notice">El departamento y municipio ya vienen del Paso 1. Solo pedimos la dirección completa porque es el dato necesario para terminar esta sección.</div>
      <div class="grid">
        ${textField("domicilio.direccion_completa","Dirección completa *")}
      </div>

      <div id="companyGroup" class="hidden">
        <h3 id="companyGroupTitle">Datos de empresa / institución</h3>
        <div class="notice" id="companyGuide"></div>
        <div class="grid">
          ${textField("digitacion.nombre_empresa","Nombre de empresa / institución *")}
          ${textField("digitacion.direccion_empresa","Dirección completa *")}
          ${textField("digitacion.telefono_empresa","Teléfono *","tel")}
          ${textField("digitacion.antiguedad","Antigüedad *")}
        </div>
      </div>

      <div id="activityGroup" class="hidden">
        <h3>Datos de actividad / oficio / remesas</h3>
        <div class="notice">Pregunta al cliente qué actividad realiza. Si no tiene local, usa su domicilio. Si no tiene teléfono comercial, usa su celular. La antigüedad es el tiempo que lleva realizando la actividad, oficio o recibiendo remesas.</div>
        <div class="grid">
          ${textField("digitacion.giro_oficio","Giro, actividad u oficio *")}
          ${textField("digitacion.direccion_empresa","Dirección de la actividad *")}
          ${textField("digitacion.telefono_empresa","Teléfono de la actividad *","tel")}
          ${textField("digitacion.antiguedad","Tiempo realizando la actividad *")}
        </div>
      </div>

      <h3>3 referencias personales o familiares</h3>
      <div class="notice warning">Completa una ficha por persona. Debe ser familiar o amistad que no viva con el cliente, ser mayor de edad, ser localizable y poder confirmar el lugar de vivienda del cliente y sus datos laborales. El cónyuge no aplica como referencia.</div>
      <div class="reference-list">
        <div class="reference-card">
          <div class="reference-card-title">Referencia 1</div>
          <div class="grid">
            ${textField("referencias.0.nombre_completo","Nombre completo *")}
            ${textField("referencias.0.parentesco","Parentesco *")}
            ${textField("referencias.0.celular","Celular *","tel")}
            <input type="hidden" name="referencias.0.mayor_edad_confirmado" value="SI"><div class="field"><label>Mayor de edad</label><div class="fixed-rule">✓ SÍ · requisito fijo</div><div class="field-meta">Toda referencia debe ser mayor de edad.</div></div>
            <input type="hidden" name="referencias.0.mismo_domicilio" value="NO"><div class="field"><label>Vive con el cliente</label><div class="fixed-rule">✓ NO · requisito fijo</div><div class="field-meta">Debe ser familiar o amistad que no viva con el cliente.</div></div>
            <input type="hidden" name="referencias.0.certifica_datos" value="SI"><div class="field"><label>Puede confirmar información</label><div class="fixed-rule">✓ SÍ · requisito</div><div class="field-meta">Debe certificar lugar de vivienda del cliente y confirmar datos laborales.</div></div>
            <input type="hidden" name="referencias.0.localizable" value="SI"><div class="field"><label>Localizable</label><div class="fixed-rule">✓ SÍ · requisito</div><div class="field-meta">La referencia debe poder ser localizada.</div></div>
          </div>
        </div>
        <div class="reference-card">
          <div class="reference-card-title">Referencia 2</div>
          <div class="grid">
            ${textField("referencias.1.nombre_completo","Nombre completo *")}
            ${textField("referencias.1.parentesco","Parentesco *")}
            ${textField("referencias.1.celular","Celular *","tel")}
            <input type="hidden" name="referencias.1.mayor_edad_confirmado" value="SI"><div class="field"><label>Mayor de edad</label><div class="fixed-rule">✓ SÍ · requisito fijo</div><div class="field-meta">Toda referencia debe ser mayor de edad.</div></div>
            <input type="hidden" name="referencias.1.mismo_domicilio" value="NO"><div class="field"><label>Vive con el cliente</label><div class="fixed-rule">✓ NO · requisito fijo</div><div class="field-meta">Debe ser familiar o amistad que no viva con el cliente.</div></div>
            <input type="hidden" name="referencias.1.certifica_datos" value="SI"><div class="field"><label>Puede confirmar información</label><div class="fixed-rule">✓ SÍ · requisito</div><div class="field-meta">Debe certificar lugar de vivienda del cliente y confirmar datos laborales.</div></div>
            <input type="hidden" name="referencias.1.localizable" value="SI"><div class="field"><label>Localizable</label><div class="fixed-rule">✓ SÍ · requisito</div><div class="field-meta">La referencia debe poder ser localizada.</div></div>
          </div>
        </div>
        <div class="reference-card">
          <div class="reference-card-title">Referencia 3</div>
          <div class="grid">
            ${textField("referencias.2.nombre_completo","Nombre completo *")}
            ${textField("referencias.2.parentesco","Parentesco *")}
            ${textField("referencias.2.celular","Celular *","tel")}
            <input type="hidden" name="referencias.2.mayor_edad_confirmado" value="SI"><div class="field"><label>Mayor de edad</label><div class="fixed-rule">✓ SÍ · requisito fijo</div><div class="field-meta">Toda referencia debe ser mayor de edad.</div></div>
            <input type="hidden" name="referencias.2.mismo_domicilio" value="NO"><div class="field"><label>Vive con el cliente</label><div class="fixed-rule">✓ NO · requisito fijo</div><div class="field-meta">Debe ser familiar o amistad que no viva con el cliente.</div></div>
            <input type="hidden" name="referencias.2.certifica_datos" value="SI"><div class="field"><label>Puede confirmar información</label><div class="fixed-rule">✓ SÍ · requisito</div><div class="field-meta">Debe certificar lugar de vivienda del cliente y confirmar datos laborales.</div></div>
            <input type="hidden" name="referencias.2.localizable" value="SI"><div class="field"><label>Localizable</label><div class="fixed-rule">✓ SÍ · requisito</div><div class="field-meta">La referencia debe poder ser localizada.</div></div>
          </div>
        </div>
      </div>
      <div id="stage2AdminNotice" class="hidden"></div>
      <div id="stage2ReplyBox" class="reply-box hidden"><strong>Respuesta al administrador</strong><div class="muted" style="margin:5px 0 8px">Indica qué información corregiste o aclaraste.</div><textarea id="stage2SellerReply" rows="3" placeholder="Respuesta para el administrador"></textarea></div>

      <div id="stage2ValidationBox" class="validation-box">Completa los campos obligatorios marcados en rojo.</div>
      <label style="display:flex;gap:9px;align-items:flex-start;margin-top:18px"><input id="stage2Verified" type="checkbox" style="margin-top:4px"><span>Confirmo que revisé los documentos y completé los datos faltantes con el cliente.</span></label>
      <div class="actions"><button type="submit" class="yellow" id="finalSubmitBtn">Enviar expediente completo</button><button type="button" class="secondary hidden" id="cancelEditStage2">Cancelar edición</button><button type="button" class="secondary" id="stage2JsonBtn">Ver expediente</button><button type="button" class="primary" id="finalPdfBtn" disabled>Descargar expediente completo (PDF)</button></div><div id="finalMsg"></div><pre id="stage2JsonPreview" class="hidden"></pre>
    </form>
  </section>

  <details class="card result-accordion hidden" id="finalResultCard"><summary><span>Expediente terminado</span><span class="badge ok">Completo</span><span class="expand-hint">Resultado</span></summary><div class="accordion-body" id="finalResultBody"></div></details>
</section>

<section id="screen3" class="screen hidden">
  <div class="progress"><div class="pstep done" id="s3p1">1 · Precalificación</div><div class="pstep active" id="s3p2">2 · Cuotas</div><div class="pstep" id="s3p3">3 · Formalización</div><div class="pstep" id="s3p4">4 · Cierre</div></div>
  <section class="card"><div class="section-title"><h2 id="stage3MainTitle">Condiciones de crédito</h2><span class="badge" id="stage3MainBadge">Proceso</span></div><div id="stage3StatusBox" class="notice">Cargando estado...</div><div class="actions"><button type="button" class="secondary" id="stage3BackBtn">Volver</button></div></section>
  <section class="card hidden" id="stage3AdminCard"><div class="section-title"><h2>Administración del Paso 3</h2><span class="badge">Administrador</span></div><div id="stage3AdminBody"></div></section>
  <section class="card" id="stage3SellerQuoteCard"><div class="section-title"><h2>1. Ratifica con el cliente el plazo y la cuota</h2><span class="badge">Cliente confirma</span></div><div class="notice">El administrador enviará las opciones de plazo y cuota obtenidas del OCR. Confirma con el cliente cuál acepta y selecciona una sola opción.</div><div id="stage3QuoteEvidence" class="hidden"></div><div id="stage3QuoteOptions" class="stage3-grid"></div><div class="field" style="margin-top:12px"><label>Comentario del vendedor (opcional)</label><textarea id="stage3RatifyNote" placeholder="Ej. Cliente confirma plazo de 12 meses."></textarea></div><label style="display:flex;gap:9px;align-items:flex-start;margin-top:12px"><input id="stage3RatifyConfirm" type="checkbox"><span>Confirmo que ratifiqué con el cliente el plazo y el monto de la cuota seleccionada.</span></label><div class="actions"><button type="button" class="yellow" id="stage3RatifyBtn">Confirmar condiciones con el cliente</button></div><div id="stage3RatifyMsg"></div></section>
  <section class="card hidden" id="stage3BankResultCard"><div class="section-title"><h2>2. Respuesta final del banco</h2><span class="badge ok">Crédito formalizado</span></div><div id="stage3BankResult"></div></section>
  <section class="card hidden" id="stage3DocsSellerCard"><div class="section-title"><h2>3. Documentos para firma y huella</h2><span class="badge">Descargar</span></div><div class="notice">Descarga los documentos cargados por el administrador. Deben acompañar la factura para que el cliente firme y coloque la huella del pulgar derecho donde corresponda.</div><a class="example-link hidden" id="exampleSignatureLink" target="_blank">Ver ejemplo de firma y huella</a><div id="stage3ApprovalDocs" class="stage3-doc-list"></div></section>
  <section class="card hidden" id="stage3DeliveryCard"><div class="section-title"><h2>4. Evidencia final del cliente</h2><span class="badge">Último paso del vendedor</span></div><div class="notice">Cuando el cliente ya firmó, sube una selfie/evidencia final del cliente, los documentos firmados (foto o PDF) y pega el enlace de ubicación de Google Maps.</div><a class="example-link hidden" id="exampleDeliveryLink" target="_blank">Ver ejemplo de evidencia final</a><div class="two" style="margin-top:12px"><div class="upload-card"><div class="upload-title">SELFIE / FOTO FINAL DEL CLIENTE *</div><input id="stage3DeliveryPhoto" class="file-input" type="file" accept="image/*"><div class="preview" id="stage3DeliveryPreview"><span class="muted">Pendiente</span></div><div class="file-meta" id="stage3DeliveryMeta">Sin archivo</div></div><div class="upload-card"><div class="upload-title">DOCUMENTOS FIRMADOS · FOTO O PDF *</div><input id="stage3SignedDocs" class="file-input" type="file" accept="image/*,application/pdf,.pdf" multiple><div class="preview-grid" id="stage3SignedDocsPreview"></div><div class="file-meta" id="stage3SignedDocsMeta">Sin archivos</div></div></div><h3>Geolocalización del cliente</h3><div class="field"><label>Ubicación de Google Maps *</label><input id="stage3LocationLink" type="url" placeholder="https://maps.app.goo.gl/..."><div class="field-meta">Pega el enlace compartido de Google Maps. CrediZas obtendrá latitud y longitud automáticamente.</div></div><div id="stage3LocationStatus" class="muted" style="margin-top:8px">Pendiente de ubicación.</div><input id="stage3Lat" type="hidden"><input id="stage3Lng" type="hidden"><div class="actions"><button type="button" class="positive" id="stage3DeliveryBtn">Enviar evidencia final al administrador</button></div><div id="stage3DeliveryMsg"></div></section>
</section>

</main>
<script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/mammoth@1.10.0/mammoth.browser.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js"></script>
<script>
const q=s=>document.querySelector(s);

// Helpers de estado disponibles también en el navegador.
// Mantienen la misma lógica que el backend para expedientes nuevos y heredados.
function stage1State(record){
  return record?.stage1?.control?.estado || (record?.stage1 ? (record?.proceso === "PRECALIFICACION" ? (record?.estado || "SUBIDA") : "APROBADA") : "");
}
function formalizationControl(record){
  if(record?.stage2?.control) return record.stage2.control;
  if(record?.formalizacion_control) return record.formalizacion_control;
  return null;
}
function formalizationState(record){
  if(stage1State(record) !== "APROBADA") return "";
  const ratified=Boolean(record?.stage3?.seller_ratification?.confirmed);
  if(!ratified && !record?.stage2) return "";
  const ctl=formalizationControl(record);
  if(ctl?.estado) return ctl.estado;
  if(record?.stage2) return record?.estado || "SUBIDA";
  return "REQUIERE DATOS";
}

let __sendProgressCount=0,__sendProgressTimer=null,__sendProgressValue=6;
function showGlobalSendProgress(title="Procesando información…"){const box=document.getElementById("globalSendProgress"),bar=document.getElementById("globalSendBar"),pct=document.getElementById("globalSendPct"),ttl=document.getElementById("globalSendTitle");__sendProgressCount++;if(!box)return;if(ttl)ttl.textContent=title;box.style.display="block";__sendProgressValue=6;if(bar)bar.style.width="6%";if(pct)pct.textContent="6%";clearInterval(__sendProgressTimer);__sendProgressTimer=setInterval(()=>{__sendProgressValue=Math.min(94,__sendProgressValue+Math.max(1,Math.round((96-__sendProgressValue)*.08)));if(bar)bar.style.width=__sendProgressValue+"%";if(pct)pct.textContent=__sendProgressValue+"%"},500)}
function hideGlobalSendProgress(ok=true){__sendProgressCount=Math.max(0,__sendProgressCount-1);if(__sendProgressCount>0)return;clearInterval(__sendProgressTimer);const box=document.getElementById("globalSendProgress"),bar=document.getElementById("globalSendBar"),pct=document.getElementById("globalSendPct");if(bar)bar.style.width="100%";if(pct)pct.textContent="100%";setTimeout(()=>{if(box)box.style.display="none"},ok?350:800)}
function installGlobalSendProgress(){if(window.__credizasProgressFetch)return;window.__credizasProgressFetch=true;const nativeFetch=window.fetch.bind(window);window.fetch=async function(input,init){const method=String(init?.method||"GET").toUpperCase(),url=String(typeof input==="string"?input:(input?.url||"")),importantGet=method==="GET"&&(/\/documents\//.test(url)||/\/api\/(admin|seller)\/cases\/[^/?]+/.test(url)),track=!(["GET","HEAD"].includes(method))||importantGet;if(track)showGlobalSendProgress(method==="GET"?"Cargando información…":"Procesando información…");try{const r=await nativeFetch(input,init);if(track)hideGlobalSendProgress(r.ok);return r}catch(e){if(track)hideGlobalSendProgress(false);throw e}}}
installGlobalSendProgress();
let extracted=null,sentPayload=null,requestId=null,stage2Extraction=null,stage1Decision=null,finalPayloadCache=null,currentCaseId=null,currentSeller="",currentSellerId="",sellerSession=null,currentPermissions={},currentRecordState=null,stage2AnalyzedSignature="",coverageLastResult=null,coverageTimer=null,stage3Record=null,selectedStage3QuoteIndex=-1;
const pageParams=new URLSearchParams(location.search);const adminMode=pageParams.get("admin")==="1";const adminCaseId=pageParams.get("case_id")||"";const adminSellerId=pageParams.get("seller_id")||"";const adminStage=pageParams.get("stage")||"";
const preparedUploads={dpiFront:[],dpiBack:[],stage2Selfie:[],stage2Utility:[],stage2Income:[]};

const DRAFT_KEY="credizas_draft_v19";
const FILE_DB="credizas_files_v19";

function digits8(v){return String(v||"").replace(/\D/g,"").slice(0,8)}
function validPhone(v){return /^\d{8}$/.test(String(v||""))}
function setupPhoneInputs(){document.querySelectorAll('input[type="tel"]').forEach(el=>{el.inputMode="numeric";el.maxLength=8;el.pattern="[0-9]{8}";el.addEventListener("input",()=>{el.value=digits8(el.value);saveDraftSoon()})})}
function stage2Signature(){return [preparedUploads.stage2Selfie,...preparedUploads.stage2Utility,...preparedUploads.stage2Income].map(f=>[f.name,f.size,f.lastModified].join(":" )).join("|")}
function invalidateStage2Analysis(){stage2AnalyzedSignature="";q("#stage2ExtractMsg").innerHTML=""}
function selectedSeller(){return currentSeller||sellerSession?.name||""}
function showOnly(id){for(const x of ["screenLogin","screenHome","screen1","screen2","screen3"])q("#"+x)?.classList.toggle("hidden",x!==id)}

function setStageEditable(stage,editable,reason=""){
  const is1=stage==="stage1",form=is1?q("#preForm"):q("#stage2Form");
  if(form){
    form.querySelectorAll("input,select,textarea,button").forEach(el=>{
      const keep=is1
        ? ["showJsonBtn","stage1PdfBtnForm","cancelEditStage1"].includes(el.id)
        : ["stage2JsonBtn","finalPdfBtn","cancelEditStage2"].includes(el.id);
      if(!keep)el.disabled=!editable;
    });
  }
  const ids=is1?["dpiFront","dpiBack","analyzeBtn","stage1ManualBtn","resetBtn"]:["stage2Selfie","stage2Utility","stage2Income","stage2AnalyzeBtn","stage2ManualBtn"];
  ids.forEach(id=>{const el=q("#"+id);if(el)el.disabled=!editable});
  const reply=is1?q("#stage1ReplyBox"):q("#stage2ReplyBox");
  if(reply)reply.classList.toggle("hidden",!(editable&&!adminMode&&Boolean(currentPermissions?.requirement)));
  const submit=is1?q("#submitBtn"):q("#finalSubmitBtn");
  if(submit){
    if(is1)submit.textContent=(!adminMode&&currentPermissions?.requirement)?"Ratificar datos":"Enviar solicitud del paso 1";
    else submit.textContent=(!adminMode&&currentPermissions?.requirement)?"Ratificar datos":"Enviar expediente completo";
  }
  if(reason){
    const target=is1?q("#stage1AdminNotice"):q("#stage2AccessNotice");
    if(target&&!adminMode){target.classList.remove("hidden");target.innerHTML='<div class="notice warning"><strong>Información solicitada:</strong> '+esc(reason)+'</div>';}
  }
  updateButtons();
}

function showStage1Submitted(rec,state){
  showOnly("screen1");
  q("#stage1UploadCard")?.classList.add("hidden");
  q("#formCard")?.classList.add("hidden");
  const card=q("#decisionCard");if(card)card.classList.remove("hidden");
  const status=state||stage1State(rec)||"SUBIDA";
  q("#decisionBadge").textContent=sellerStateLabel(status);
  q("#decisionBody").innerHTML='<div class="notice success"><strong>PRECALIFICACIÓN ENVIADA</strong><br>La información fue enviada al administrador para revisión.</div>';
  q("#stage1PdfBtn").disabled=false;
  q("#pageTitle").textContent="Solicitud fácil de crédito · Paso 1";
  q("#pageSubtitle").textContent="Precalificación enviada.";
  setProgress(4);
}

function showStage2Submitted(rec){
  showOnly("screen2");
  q("#stage2IntroCard")?.classList.add("hidden");
  q("#stage2DocsCard")?.classList.add("hidden");
  q("#stage2FormCard")?.classList.add("hidden");
  const card=q("#finalResultCard");if(card){card.classList.remove("hidden");card.open=true}
  q("#finalResultBody").innerHTML='<div class="notice success"><strong>Expediente completo enviado.</strong><br>El expediente fue enviado al administrador para revisión.</div>';
  q("#pageTitle").textContent="Solicitud fácil de crédito · Paso 2";
  q("#pageSubtitle").textContent="Expediente enviado.";
}
let sellerPage=1,sellerListBusy=false,sellerRetryAt=0,sellerFailures=0,sellerSearchPending=false,sellerSearchTerm="";
function goHome(){if(adminMode){location.href="/admin";return}if(!sellerSession){showOnly("screenLogin");return}showOnly("screenHome");q("#pageTitle").textContent="CrediZas · Mis solicitudes";q("#pageSubtitle").textContent="Consulta el estado de tus clientes o crea una nueva solicitud.";q("#sellerGreeting").textContent="Vendedor: "+sellerSession.name;sellerPage=1;sellerSearchTerm="";q("#caseSearchInput").value="";if(sellerListBusy){sellerSearchPending=true;return}loadSellerCases()}
function sellerStateLabel(v){return v==="REQUIERE DATOS"?"REQUIERE INFORMACIÓN":v==="EN REVISION"?"EN REVISIÓN":v}
function sellerProcessLabel(v){return v==="FORMALIZACION DE CREDITO"?"Formalización de crédito":"Precalificación"}
function sellerStateClass(v){return v==="APROBADA"?"ok":v==="RECHAZADA"?"bad":v==="REQUIERE DATOS"||v==="REINGRESADO"?"warn":v==="EN REVISION"?"review":""}

const locationPickerUpdates=Object.create(null);
function setDatalist(id, values){const dl=q("#"+id);if(!dl)return;dl.innerHTML=(values||[]).map(v=>'<option value="'+esc(v)+'"></option>').join("");locationPickerUpdates[id]?.()}
function coverageNoticeClass(level){return level==="blocked"?"notice bad":level==="enabled"?"notice success":level==="restricted"?"notice warning":"notice"}
function renderCoverageNotice(result){coverageLastResult=result||null;const box=q("#coverageNotice");if(!box)return;if(!result){box.className="notice";box.innerHTML="<strong>Cobertura BDA:</strong> selecciona departamento y municipio.";return}box.className=coverageNoticeClass(result.level);const title=result.blocked?"⚠ SIN COBERTURA DE CRÉDITO POR UBICACIÓN":result.level==="restricted"?"⚠ "+(result.label||"Cobertura con condición"):"✓ "+(result.label||"Cobertura disponible");box.innerHTML="<strong>"+esc(title)+"</strong><br>"+esc(result.detail||"")+(result.matched_town?'<br><span class="muted">Poblado validado: '+esc(result.matched_town)+'</span>':"")+(result.zones_known?.length?'<br><span class="muted">Zonas BDA encontradas: '+esc(result.zones_known.join(", "))+'</span>':"")}
async function loadCoverageDepartments(){try{const r=await fetch("/api/coverage/departments",{cache:"no-store"}),d=await r.json();if(r.ok&&d.ok){setDatalist("coverageDepartments",d.departments||[]);const src=q("#coverageDirectorySource");if(src)src.textContent=d.source==="ZASHOME_API"?"Departamentos y municipios: ZasHome Coberturas.":"Directorio ZasHome no disponible; listado temporal de respaldo BDA. La cobertura se sigue comprobando con BDA."}}catch{}}
async function loadCoverageMunicipalities(){const dep=q("#coverageDepartment")?.value.trim()||"";setDatalist("coverageMunicipalities",[]);setDatalist("coverageTowns",[]);if(!dep)return;try{const u=new URL("/api/coverage/municipalities",location.origin);u.searchParams.set("department",dep);const r=await fetch(u,{cache:"no-store"}),d=await r.json();if(r.ok&&d.ok&&dep===(q("#coverageDepartment")?.value.trim()||""))setDatalist("coverageMunicipalities",d.municipalities||[])}catch{}}
async function loadCoverageTowns(){const dep=q("#coverageDepartment")?.value.trim()||"",mun=q("#coverageMunicipality")?.value.trim()||"";setDatalist("coverageTowns",[]);if(!dep||!mun)return;try{const u=new URL("/api/coverage/towns",location.origin);u.searchParams.set("department",dep);u.searchParams.set("municipality",mun);const r=await fetch(u,{cache:"no-store"}),d=await r.json();if(r.ok&&d.ok&&dep===(q("#coverageDepartment")?.value.trim()||"")&&mun===(q("#coverageMunicipality")?.value.trim()||""))setDatalist("coverageTowns",d.towns||[])}catch{}}
async function checkCoverageNow(){const dep=q("#coverageDepartment")?.value.trim()||"",mun=q("#coverageMunicipality")?.value.trim()||"",town=q("#coverageTown")?.value.trim()||"";if(!dep||!mun){renderCoverageNotice(null);return null}try{const u=new URL("/api/coverage/check",location.origin);u.searchParams.set("department",dep);u.searchParams.set("municipality",mun);if(town)u.searchParams.set("town",town);if(q("#coverageZone")?.value)u.searchParams.set("zone",q("#coverageZone").value);const r=await fetch(u,{cache:"no-store"}),d=await r.json();if(r.ok&&d.ok){renderCoverageNotice(d.coverage);return d.coverage}}catch{}renderCoverageNotice({level:"unknown",blocked:false,label:"Cobertura no disponible",detail:"No se pudo consultar la tabla de cobertura en este momento. Puedes continuar con la solicitud."});return null}
function scheduleCoverageCheck(){clearTimeout(coverageTimer);coverageTimer=setTimeout(()=>{checkCoverageNow().catch(()=>{})},350)}
async function loadCoverageZones(){const dep=q("#coverageDepartment")?.value||"",mun=q("#coverageMunicipality")?.value||"",town=q("#coverageTown")?.value||"";setDatalist("coverageZones",[]);if(!dep||!mun||!town)return;const u=new URL("/api/coverage/zones",location.origin);u.searchParams.set("department",dep);u.searchParams.set("municipality",mun);u.searchParams.set("town",town);try{const r=await fetch(u),d=await r.json();if(r.ok&&dep===(q("#coverageDepartment")?.value||"")&&mun===(q("#coverageMunicipality")?.value||"")&&town===(q("#coverageTown")?.value||""))setDatalist("coverageZones",d.zones||[])}catch{}}
function wireLocationPicker(inputId,dropId){
  const input=q('#'+inputId),drop=q('#'+dropId);if(!input||!drop)return;
  const wrapper=input.closest('.location-picker'),menu=document.createElement('div'),dataId=input.dataset.optionsId;
  menu.id=inputId+'Menu';menu.className='location-menu hidden';menu.setAttribute('role','listbox');wrapper.appendChild(menu);
  const options=()=>[...(q('#'+dataId)?.options||[])].map(o=>o.value).filter(Boolean);
  let showAll=true,choosing=false;
  const isOpen=()=>!menu.classList.contains('hidden');
  function close(){menu.classList.add('hidden');input.setAttribute('aria-expanded','false');drop.setAttribute('aria-expanded','false')}
  function choose(value){const changed=input.value!==value;input.value=value;close();if(changed){choosing=true;try{input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}finally{choosing=false;close()}}input.focus()}
  function updateMenu(all=showAll){
    showAll=all;
    const term=all?'':String(input.value||'').toLocaleLowerCase('es').trim();
    const items=options().filter(v=>!term||v.toLocaleLowerCase('es').includes(term)).slice(0,300);
    const clearOption=input.value?'<button type="button" class="location-choice location-clear-choice" data-clear-choice="1">Borrar selección</button>':'';
    menu.innerHTML=clearOption+(items.length?items.map(v=>'<button type="button" role="option" class="location-choice" data-choice="'+esc(v)+'">'+esc(v)+'</button>').join(''):'<div class="muted" style="padding:9px">No hay opciones coincidentes. Puedes escribir el lugar manualmente.</div>');
    menu.classList.remove('hidden');input.setAttribute('aria-expanded','true');drop.setAttribute('aria-expanded','true');
    menu.querySelector('[data-clear-choice]')?.addEventListener('click',()=>choose(''));
    menu.querySelectorAll('[data-choice]').forEach(button=>button.addEventListener('click',()=>choose(button.dataset.choice)));
  }
  drop.addEventListener('click',()=>{if(isOpen()){close();return}updateMenu(true);input.focus()});
  input.addEventListener('click',()=>updateMenu(true));
  input.addEventListener('input',()=>{if(!choosing)updateMenu(false)});
  input.addEventListener('keydown',e=>{
    if(e.key==='Escape'){close();return}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();if(!isOpen())updateMenu(true);
      const choices=[...menu.querySelectorAll('[data-choice]')];if(!choices.length)return;
      const current=choices.findIndex(x=>x.classList.contains('active'));
      const next=e.key==='ArrowDown'?(current+1)%choices.length:(current<0?choices.length-1:(current-1+choices.length)%choices.length);
      choices.forEach(x=>x.classList.remove('active'));choices[next].classList.add('active');choices[next].scrollIntoView({block:'nearest'});
      return;
    }
    if(e.key==='Enter'&&isOpen()){
      const current=menu.querySelector('[data-choice].active')||menu.querySelector('[data-choice]');
      if(current){e.preventDefault();choose(current.dataset.choice)}else close();
    }
  });
  document.addEventListener('click',e=>{if(!wrapper.contains(e.target))close()});
  document.addEventListener('focusin',e=>{if(!wrapper.contains(e.target))close()});
  locationPickerUpdates[dataId]=()=>{if(isOpen())updateMenu(showAll)};
}
function setupCoverageInputs(){
  loadCoverageDepartments();
  const dep=q('#coverageDepartment'),mun=q('#coverageMunicipality'),town=q('#coverageTown'),zone=q('#coverageZone');
  // Al cambiar la ubicación manualmente, vaciar los campos dependientes para evitar cruces de municipios/zonas.
  dep?.addEventListener('input',()=>{if(mun)mun.value='';if(town)town.value='';if(zone)zone.value='';setDatalist('coverageMunicipalities',[]);setDatalist('coverageTowns',[]);setDatalist('coverageZones',[]);scheduleCoverageCheck();saveDraftSoon()});
  dep?.addEventListener('change',async()=>{await loadCoverageMunicipalities();scheduleCoverageCheck();saveDraftSoon()});
  mun?.addEventListener('input',()=>{if(town)town.value='';if(zone)zone.value='';setDatalist('coverageTowns',[]);setDatalist('coverageZones',[]);scheduleCoverageCheck();saveDraftSoon()});
  mun?.addEventListener('change',async()=>{await loadCoverageTowns();scheduleCoverageCheck();saveDraftSoon()});
  town?.addEventListener('input',()=>{if(zone)zone.value='';setDatalist('coverageZones',[]);loadCoverageZones();scheduleCoverageCheck();saveDraftSoon()});
  town?.addEventListener('change',()=>{loadCoverageZones();scheduleCoverageCheck();saveDraftSoon()});
  zone?.addEventListener('input',()=>{scheduleCoverageCheck();saveDraftSoon()});
  wireLocationPicker('coverageDepartment','coverageDeptDrop');
  wireLocationPicker('coverageMunicipality','coverageMunDrop');
  wireLocationPicker('coverageTown','coverageTownDrop');
  wireLocationPicker('coverageZone','coverageZoneDrop');
}
async function refreshCoverageFromForm(){await loadCoverageDepartments();await loadCoverageMunicipalities();await loadCoverageTowns();await loadCoverageZones();return checkCoverageNow()}


function flattenObject(obj,prefix="",out={}){if(obj===null||obj===undefined)return out;for(const [k,v] of Object.entries(obj)){const path=prefix?prefix+"."+k:k;if(Array.isArray(v)){v.forEach((x,i)=>flattenObject(x,path+"."+i,out))}else if(v&&typeof v==="object")flattenObject(v,path,out);else out[path]=v}return out}
function visibleNamedField(form,name){const els=[...form.querySelectorAll('[name="'+CSS.escape(name)+'"]')];return els.find(el=>!el.closest(".hidden"))||els[0]||null}
function fillForm(form,data){const flat=flattenObject(data);for(const [name,value] of Object.entries(flat)){const el=visibleNamedField(form,name);if(el&&value!==null&&value!==undefined){el.value=String(value);el.dispatchEvent(new Event("change",{bubbles:true}))}}}

let draftTimer=null;
function saveDraftSoon(){clearTimeout(draftTimer);draftTimer=setTimeout(saveDraft,250)}
function saveDraft(){if(adminMode)return;try{const data={case_id:currentCaseId,seller:currentSeller||selectedSeller(),seller_id:currentSellerId||sellerSession?.id||"",screen:q("#screen2")&&!q("#screen2").classList.contains("hidden")?"screen2":"screen1",stage1:collect(q("#preForm")),stage1_products:selectedProducts,stage2:collect(q("#stage2Form")),sentPayload,requestId,stage1Decision};localStorage.setItem(DRAFT_KEY,JSON.stringify(data));q("#draftBanner")?.classList.remove("hidden")}catch{}}
function clearDraft(clearFiles=true){localStorage.removeItem(DRAFT_KEY);q("#draftBanner")?.classList.add("hidden");if(clearFiles)clearCachedFiles().catch(()=>{})}
async function deleteServerStage2Draft(caseId){if(!caseId)return;const r=await fetch("/api/cases/"+encodeURIComponent(caseId)+"/draft",{method:"DELETE",cache:"no-store"}),d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||"No se pudo borrar el borrador del Paso 2.");if(currentRecordState)delete currentRecordState.stage2_draft;stage2Extraction=currentRecordState?.stage2?.extraction||null;return d}
function serverDraftControlHtml(rec){return rec?.stage2_draft?'<div class="notice warning"><strong>Borrador de análisis activo.</strong> Puedes borrarlo si deseas volver a leer los documentos desde cero.<div class="actions"><button type="button" class="secondary" id="deleteServerDraftBtn">Borrar borrador del Paso 2</button></div></div>':''}

function openFileDb(){return new Promise((resolve,reject)=>{const r=indexedDB.open(FILE_DB,1);r.onupgradeneeded=()=>{const db=r.result;if(!db.objectStoreNames.contains("files"))db.createObjectStore("files")};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
function localFileKey(key){return String(currentCaseId||"draft")+":"+key}
async function cacheFiles(key,files){try{const db=await openFileDb();await new Promise((resolve,reject)=>{const tx=db.transaction("files","readwrite");tx.objectStore("files").put(files,localFileKey(key));tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});db.close()}catch{}}
async function readCachedFiles(key){try{const db=await openFileDb();const value=await new Promise((resolve,reject)=>{const tx=db.transaction("files","readonly");const r=tx.objectStore("files").get(localFileKey(key));r.onsuccess=()=>resolve(r.result||[]);r.onerror=()=>reject(r.error)});db.close();return value}catch{return []}}
async function clearCachedFiles(){try{const db=await openFileDb();await new Promise((resolve,reject)=>{const tx=db.transaction("files","readwrite");tx.objectStore("files").clear();tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});db.close()}catch{}}

async function restorePreparedFiles(){for(const key of Object.keys(preparedUploads)){const fs=await readCachedFiles(key);if(Array.isArray(fs)&&fs.length)preparedUploads[key]=fs}if(preparedUploads.dpiFront[0]){q("#prevDpiFront").innerHTML='<img src="'+objUrl(preparedUploads.dpiFront[0])+'">';q("#metaDpiFront").textContent=preparedUploads.dpiFront[0].name}if(preparedUploads.dpiBack[0]){q("#prevDpiBack").innerHTML='<img src="'+objUrl(preparedUploads.dpiBack[0])+'">';q("#metaDpiBack").textContent=preparedUploads.dpiBack[0].name}if(preparedUploads.stage2Selfie[0]){q("#prevStage2Selfie").innerHTML='<img src="'+objUrl(preparedUploads.stage2Selfie[0])+'">';q("#metaStage2Selfie").textContent=preparedUploads.stage2Selfie[0].name}await renderMulti(q("#previewStage2Utility"),preparedUploads.stage2Utility);await renderMulti(q("#previewStage2Income"),preparedUploads.stage2Income);updateButtons()}


function stage1StoredGroups(rec){return rec?.stage1_documents||{front:[],back:[]}}
async function storedCaseDocToFile(meta){const u="/api/cases/"+encodeURIComponent(currentCaseId)+"/documents/"+encodeURIComponent(meta.id);const r=await fetch(u,{cache:"no-store"});if(!r.ok){let msg="No se pudo recuperar "+(meta.name||"documento");try{const d=await r.json();msg=d.error||msg}catch{}throw new Error(msg)}const blob=await r.blob();return new File([blob],meta.name||"documento",{type:meta.type||blob.type||"application/octet-stream",lastModified:Date.parse(meta.uploaded_at||"")||Date.now()})}
async function restoreServerStage1Documents(rec){const groups=stage1StoredGroups(rec),errors=[];for(const [dest,src] of [["dpiFront","front"],["dpiBack","back"]]){const metas=Array.isArray(groups[src])?groups[src]:[];if(metas.length){try{const file=await storedCaseDocToFile(metas[0]);preparedUploads[dest]=[file];await cacheFiles(dest,[file])}catch(e){errors.push(e.message)}}else{const local=await readCachedFiles(dest);preparedUploads[dest]=Array.isArray(local)&&local.length?local:[]}}
if(preparedUploads.dpiFront[0]){q("#prevDpiFront").innerHTML='<img src="'+objUrl(preparedUploads.dpiFront[0])+'">';q("#metaDpiFront").textContent="Guardado: "+preparedUploads.dpiFront[0].name}else{q("#prevDpiFront").innerHTML='<span class="muted">DPI frente no almacenado</span>';q("#metaDpiFront").textContent="Sin archivo guardado · vuelve a subirlo si necesitas editar"}
if(preparedUploads.dpiBack[0]){q("#prevDpiBack").innerHTML='<img src="'+objUrl(preparedUploads.dpiBack[0])+'">';q("#metaDpiBack").textContent="Guardado: "+preparedUploads.dpiBack[0].name}else{q("#prevDpiBack").innerHTML='<span class="muted">DPI reverso no almacenado</span>';q("#metaDpiBack").textContent="Sin archivo guardado · vuelve a subirlo si necesitas editar"}
if(errors.length)q("#extractMsg").innerHTML='<div class="notice warning"><strong>Algunas fotos del DPI no pudieron recuperarse:</strong><br>'+errors.map(esc).join("<br>")+'</div>';updateButtons()}
function stage2StoredGroups(rec){return rec?.stage2_documents||{selfie:[],utility:[],income:[]}}
async function storedDocToFile(meta){return storedCaseDocToFile(meta)}
async function restoreServerStage2Documents(rec){const groups=stage2StoredGroups(rec),errors=[],policy=stage2Policy();for(const [dest,src] of [["stage2Selfie","selfie"],["stage2Utility","utility"],["stage2Income","income"]]){if(src==="income"&&!policy.required){preparedUploads[dest]=[];continue}const metas=Array.isArray(groups[src])?groups[src]:[];if(!metas.length){preparedUploads[dest]=[];continue}const files=[];for(const meta of metas){try{files.push(await storedDocToFile(meta))}catch(e){errors.push(e.message)}}preparedUploads[dest]=files;if(files.length)await cacheFiles(dest,files)}if(preparedUploads.stage2Selfie[0]){q("#prevStage2Selfie").innerHTML='<img src="'+objUrl(preparedUploads.stage2Selfie[0])+'">';q("#metaStage2Selfie").textContent=preparedUploads.stage2Selfie[0].name}else{q("#prevStage2Selfie").innerHTML='<span class="muted">Pendiente</span>';q("#metaStage2Selfie").textContent="Sin archivo"}await renderMulti(q("#previewStage2Utility"),preparedUploads.stage2Utility);await renderMulti(q("#previewStage2Income"),preparedUploads.stage2Income);q("#metaStage2Utility").textContent=preparedUploads.stage2Utility.length?preparedUploads.stage2Utility.map(f=>f.name).join(" · "):"Sin archivo";q("#metaStage2Income").textContent=preparedUploads.stage2Income.length?preparedUploads.stage2Income.map(f=>f.name).join(" · "):"Sin archivo";if((rec?.stage2_draft?.extraction||rec?.stage2?.extraction)&&stage2Signature())stage2AnalyzedSignature=stage2Signature();if(errors.length)q("#stage2ExtractMsg").innerHTML='<div class="notice warning"><strong>Algunos documentos no pudieron recuperarse:</strong><br>'+errors.map(esc).join("<br>")+'</div>';updateButtons()}
function applyStoredStage2Extraction(rec){const ex=rec?.stage2_draft?.extraction||rec?.stage2?.extraction||null;if(!ex)return;stage2Extraction=ex;if(ex.extraction_mode&&ex.extraction_mode!=="openai"){q("#stage2QualityBadge").className="badge warn";q("#stage2QualityBadge").textContent="Revisión manual";q("#stage2QualityBox").innerHTML='<div class="notice warning">Documentos guardados. Revisión humana necesaria; no existe validación automática.</div>';return}if(!rec?.stage2?.data)applyExtraction(ex.fields||[],q("#stage2Form"));const sc=ex.selfie_check,dc=ex.domicile_consistency,ic=ex.income_consistency,problem=!sc?.persona_visible||!sc?.dpi_visible_junto_al_rostro||sc?.texto_dpi_comparable==="no_coincide"||dc?.status==="possible_conflict"||ic?.status==="possible_conflict";q("#stage2QualityBadge").className="badge "+(problem?"warn":"ok");q("#stage2QualityBadge").textContent=problem?"Revisar":"Documentos revisados";q("#stage2QualityBox").innerHTML='<div class="notice '+(problem?'warning':'success')+'"><strong>Revisión automática guardada</strong><br>Selfie con DPI: '+(sc?.dpi_visible_junto_al_rostro?'Correcta':'Revisar')+' · Domicilio: '+esc(dc?.status||'insufficient')+' · Ingresos: '+esc(ic?.status||'not_applicable')+'</div>'}

async function resumeDraft(){const raw=localStorage.getItem(DRAFT_KEY);if(!raw||!sellerSession)return;try{const d=JSON.parse(raw);if(d.seller_id&&d.seller_id!==sellerSession.id){alert("Este borrador pertenece a otro vendedor.");return}currentCaseId=d.case_id||crypto.randomUUID();currentSeller=sellerSession.name;currentSellerId=sellerSession.id;if(d.stage1){fillForm(q("#preForm"),d.stage1);if(Array.isArray(d.stage1_products)&&d.stage1_products.length){selectedProducts=d.stage1_products;renderSelectedProducts();updateProductTotal()}else syncProductUiFromForm();coverageLastResult=d.stage1?.informacion_complementaria?.cobertura_bda||null;refreshCoverageFromForm().catch(()=>{})}if(d.stage2)fillForm(q("#stage2Form"),d.stage2);sentPayload=d.sentPayload||null;requestId=d.requestId||null;stage1Decision=d.stage1Decision||null;await restorePreparedFiles();currentPermissions=d.screen==="screen2"?{edit_stage2:true}:{edit_stage1:true};if(d.screen==="screen2"&&sentPayload){showOnly("screen2");configureStage2();q("#stage2FormCard").classList.toggle("hidden",!stage2Extraction);setStageEditable("stage2",true,"")}else{showOnly("screen1");q("#formCard").classList.remove("hidden");setStageEditable("stage1",true,"")}q("#pageTitle").textContent=d.screen==="screen2"?"Solicitud fácil de crédito · Paso 2":"Solicitud fácil de crédito · Paso 1";updateStage1ValidationUI();updateStage2ValidationUI()}catch(e){alert("No se pudo recuperar el borrador: "+e.message)}}

function only4(el){el.value=String(el.value||"").replace(/\D/g,"").slice(0,4)}
async function loadSellerOptions(){try{const r=await fetch("/api/sellers/public"),d=await r.json(),sel=q("#sellerLoginSelect");sel.innerHTML='<option value="">Seleccionar vendedor</option>';for(const v of d.sellers||[]){const o=document.createElement("option");o.value=v.id;o.textContent=v.name;sel.appendChild(o)}}catch{q("#sellerLoginSelect").innerHTML='<option value="">No se pudo cargar</option>'}}
async function checkSellerSession(){try{const r=await fetch("/api/seller/me"),d=await r.json();if(r.ok&&d.ok&&d.seller){sellerSession=d.seller;currentSeller=d.seller.name;currentSellerId=d.seller.id;goHome();return true}}catch{}sellerSession=null;currentSeller="";currentSellerId="";showOnly("screenLogin");return false}
async function sellerLogin(){const seller_id=q("#sellerLoginSelect").value,pin=q("#sellerLoginPin").value;const msg=q("#sellerLoginMsg");if(!seller_id||!/^[0-9]{4}$/.test(pin)){msg.innerHTML='<div class="notice warning">Selecciona vendedor e ingresa un PIN de 4 números.</div>';return}const r=await fetch("/api/seller/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({seller_id,pin})}),d=await r.json();if(!r.ok||!d.ok){msg.innerHTML='<div class="notice bad">'+esc(d.error||"No autorizado")+'</div>';return}sellerSession=d.seller;sellerFailures=0;sellerRetryAt=0;currentSeller=d.seller.name;currentSellerId=d.seller.id;q("#sellerLoginPin").value="";goHome()}
async function registerSeller(){const name=q("#newSellerName").value.trim(),pin=q("#newSellerPin").value,pin2=q("#newSellerPin2").value,msg=q("#registerSellerMsg");if(name.length<3){msg.innerHTML='<div class="notice warning">Escribe tu nombre completo.</div>';return}if(!/^[0-9]{4}$/.test(pin)||pin!==pin2){msg.innerHTML='<div class="notice warning">El PIN debe tener exactamente 4 números y coincidir.</div>';return}const r=await fetch("/api/seller/register",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name,pin})}),d=await r.json();if(!r.ok||!d.ok){msg.innerHTML='<div class="notice bad">'+esc(d.error||"No se pudo crear el vendedor")+'</div>';return}sellerSession=d.seller;sellerFailures=0;sellerRetryAt=0;currentSeller=d.seller.name;currentSellerId=d.seller.id;await loadSellerOptions();goHome()}
async function sellerLogout(){await fetch("/api/seller/logout",{method:"POST"});sellerSession=null;sellerSearchTerm="";sellerPage=1;sellerRetryAt=0;sellerFailures=0;q("#caseSearchResults").innerHTML="";q("#caseSearchInput").value="";q("#sellerPageInfo").textContent="";q("#sellerListStatus").textContent="";currentSeller="";currentSellerId="";currentCaseId=null;showOnly("screenLogin");q("#pageTitle").textContent="CrediZas · Acceso de vendedor";q("#pageSubtitle").textContent="Ingresa con tu nombre y PIN.";await loadSellerOptions()}
function rejectionHtml(c){const reasons=Array.isArray(c.rechazos)?c.rechazos:[];return reasons.map(r=>'<div class="notice bad" style="margin:7px 0 0;overflow-wrap:anywhere;white-space:pre-wrap"><strong>Motivo de rechazo · '+esc(r.etapa)+'</strong><br>'+esc(r.motivo||(r.etapa==="Cliente"?"El cliente rechazó las condiciones; no registró un comentario adicional.":"Sin motivo registrado en este expediente."))+'</div>').join("")}
function actionForCase(c){if(c.estado_precalificacion==="REQUIERE DATOS"&&!c.cerrado)return{label:"Corregir Precalificación",edit:true};if(c.puede_retomar_oferta)return{label:"Retomar solicitud",edit:false,followup:true,rejectedOffer:true};if(c.estado_paso3==="CLIENTE NO ENVIA DATOS"&&!c.cerrado&&c.estado_precalificacion==="APROBADA")return{label:"En espera · No envía datos",edit:false,followup:true,documents:true};if(c.estado_paso3==="CLIENTE NO CONTESTA")return{label:"En espera · Cliente no contesta",edit:false,followup:true};if(c.estado_precalificacion==="RECHAZADA"||c.estado_formalizacion==="RECHAZADA"||c.estado_paso3==="CREDITO NO ACEPTADO POR CLIENTE")return{label:"Ver · Cerrada",edit:false,stage3:c.estado_paso3==="CREDITO NO ACEPTADO POR CLIENTE"};if(c.estado_precalificacion==="APROBADA"&&!c.paso3_ratificado)return{label:c.estado_paso3==="PENDIENTE RATIFICACION"?"Ratificar cuotas":"Esperando cuotas",edit:true,stage3:true};if(c.estado_precalificacion==="APROBADA"&&c.paso3_ratificado&&!c.tiene_paso2)return{label:"Completar Paso 2",edit:true};if(c.estado_formalizacion==="APROBADA")return{label:c.estado_paso3==="CREDITO FINALIZADO CON EXITO"?"Ver · Finalizado":"Continuar Paso 3",edit:true,stage3:true};if(c.estado==="REQUIERE DATOS")return{label:"Editar información",edit:true};return{label:"Ver",edit:false}}
function trackingRank(c){if(c.estado_precalificacion==="RECHAZADA"||c.estado_formalizacion==="RECHAZADA"||c.estado_paso3==="CREDITO NO ACEPTADO POR CLIENTE")return-1;const st=String(c.estado_paso3||"");if(st==="CREDITO FINALIZADO CON EXITO")return 8;if(c.paso3_evidencia||st==="EVIDENCIA RECIBIDA")return 8;if(c.paso3_documentos||st==="DOCUMENTOS LISTOS")return 7;if(c.paso3_banco||st==="RESPUESTA BANCO")return 6;if(c.estado_formalizacion==="APROBADA")return 5;if(c.estado_precalificacion!=="APROBADA")return 1;if(c.tiene_paso2)return 4;if(c.paso3_ratificado||st==="RATIFICADO")return 4;if(st==="PENDIENTE RATIFICACION"||c.estado_precalificacion==="APROBADA")return 2;if(c.estado_precalificacion==="APROBADA")return 1;return 0}
function formatLogDate(v){if(!v)return "Sin fecha";const d=new Date(v);return Number.isNaN(d.getTime())?String(v):d.toLocaleString("es-GT",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"})}
function logEventLabel(e){const map={STAGE3_OFERTA_RETOMADA:"Solicitud retomada · Enviada a revisión administrativa",EXPEDIENTE_CREADO:"Expediente creado",STAGE1_SUBIDA:"Precalificación enviada",STAGE1_REINGRESADO:"Precalificación corregida",STAGE1_REGISTRADA:"Precalificación registrada",ADMIN_CONTROL_PRECALIFICACION:"Administrador revisó Precalificación",STAGE3_CUOTAS_ENVIADAS:"Cuotas bancarias enviadas",STAGE3_CUOTAS_FECHA:"Cuotas enviadas",STAGE3_RATIFICADO:"Cliente confirmó las cuotas",STAGE3_RATIFICACION_FECHA:"Cuotas ratificadas",STAGE3_RECHAZADO_CLIENTE:"Cliente rechazó condiciones",STAGE3_CLIENTE_NO_CONTESTA:"Cliente no contesta",STAGE2_CLIENTE_NO_ENVIA_DATOS:"Cliente no envía datos",STAGE2_DOCUMENTOS_RETOMADOS:"Documentos retomados",STAGE2_REVISION_MANUAL_REQUERIDA:"Documentos pendientes de revisión manual",STAGE3_CONTACTO_RETOMADO:"Contacto retomado",STAGE2_DOCUMENTOS_SUBIDOS:"Documentos de Formalización subidos",STAGE2_DOCUMENTOS_LEIDOS:"Documentos de Formalización leídos",STAGE2_SUBIDA:"Formalización enviada",STAGE2_REINGRESADO:"Formalización corregida",STAGE2_REGISTRADA:"Formalización registrada",ADMIN_CONTROL_FORMALIZACION:"Administrador revisó Formalización",STAGE3_BANCO_APROBADO:"Respuesta bancaria registrada",STAGE3_BANCO_FECHA:"Respuesta bancaria registrada",STAGE3_DOCUMENTOS_LISTOS:"Tres PDF disponibles",STAGE3_EVIDENCIA_FINAL:"Evidencia final enviada",STAGE3_FINALIZADO:"Crédito finalizado",PDF_PASO1_GUARDADO:"PDF Paso 1 guardado",PDF_PASO2_GUARDADO:"PDF Paso 2 guardado"};return map[e]||String(e||"Actualización").replace(/_/g," ")}
function caseLogHtml(c){const h=Array.isArray(c.history_tail)?c.history_tail:[];return '<details class="credit-log" style="margin-top:9px;border-top:1px solid #dde3ed;padding-top:6px"><summary style="cursor:pointer">Ver bitácora de fechas ('+h.length+')</summary><div class="credit-log-content" style="margin:7px 0;max-height:200px;overflow:auto;font-size:12px">'+(h.length?h.map(e=>'<div><strong>'+esc(formatLogDate(e.at))+'</strong> · '+esc(logEventLabel(e.event))+' <span class="muted">('+esc(e.actor==="admin"?"Administrador":e.actor==="seller"?"Vendedor":"Sistema")+')</span>'+(e.to_state?' · '+esc(e.to_state):'')+(e.pending_for?' · Pendiente: '+esc(e.pending_for):'')+'</div>').join(""):'<div>Sin eventos registrados en el historial.</div>')+'</div></details>'}
function trackingHtml(c){
 const labels=["Ingresado","Precalificación","Cuotas","Ratificado","Formalización","Banco","Firma","Evidencia","Finalizado"],rank=trackingRank(c),rejected=rank<0,h=Array.isArray(c.history_tail)?c.history_tail:[];
 const dateOf=(events,fallback)=>{const match=[...h].reverse().find(e=>events.includes(e.event)&&(!c.oferta_retomada_at||String(e.at)>=String(c.oferta_retomada_at)));return match?.at||fallback||null};
 const dates=[c.created_at,c.oferta_retomada_at||c.stage1_submitted_at,dateOf(["STAGE3_CUOTAS_ENVIADAS","STAGE3_CUOTAS_FECHA"]),dateOf(["STAGE3_RATIFICADO","STAGE3_RATIFICACION_FECHA"]),c.stage2_submitted_at,dateOf(["STAGE3_APROBACION_BANCO","STAGE3_BANCO_FECHA"]),dateOf(["STAGE3_DOCUMENTOS_LISTOS","STAGE3_DOCUMENTOS_FECHA"]),dateOf(["STAGE3_EVIDENCIA_FINAL","STAGE3_EVIDENCIA_FECHA"]),dateOf(["STAGE3_FINALIZADO","STAGE3_FIN_FECHA"])];
 return '<div class="credit-track">'+labels.map((x,i)=>'<div class="track-step '+(rejected&&i<=1?'bad':(!rejected&&i<rank?'done':(!rejected&&i===rank?'current':'')))+'">'+esc(x)+(dates[i]?'<div style="font-size:10px;opacity:.85">'+esc(formatLogDate(dates[i]))+'</div>':'')+'</div>').join("")+'</div>'}
async function loadSellerCases(requestedPage=sellerPage){if(!sellerSession||sellerListBusy||Date.now()<sellerRetryAt)return;sellerListBusy=true;const activeSession=sellerSession;try{const term=sellerSearchTerm,u=new URL("/api/seller/cases",location.origin);if(term)u.searchParams.set("q",term);u.searchParams.set("page",String(requestedPage));u.searchParams.set("page_size",q("#sellerPageSize").value);const r=await fetch(u,{cache:"no-store"}),d=await r.json(),box=q("#caseSearchResults");if(sellerSession!==activeSession)return;if(r.status===401){await sellerLogout();return}if(!r.ok)throw new Error(d.error||"No se pudo cargar");sellerFailures=0;sellerRetryAt=0;if(sellerSearchPending)return;const pg=d.pagination;sellerPage=pg.page;q("#sellerPageInfo").textContent="Página "+pg.page+" de "+pg.pages+" · "+pg.total+" solicitudes";q("#sellerPrevPage").disabled=pg.page<=1;q("#sellerNextPage").disabled=pg.page>=pg.pages;q("#sellerListStatus").textContent="Actualizado: "+new Date().toLocaleTimeString("es-GT");box.innerHTML=(d.cases||[]).length?(d.cases||[]).map(c=>{const a=actionForCase(c),detail=c.estado==="REQUIERE DATOS"&&c.detalle?'<div class="notice warning" style="margin:7px 0 0"><strong>Información solicitada:</strong> '+esc(c.detalle)+'</div>':'';const p1=c.estado_precalificacion||"SUBIDA",p2=c.estado_formalizacion||"";const statuses='<div class="case-meta"><div class="seller-stage-card"><span class="seller-stage-name">Precalificación</span><span class="seller-state '+sellerStateClass(p1)+'">'+esc(sellerStateLabel(p1))+'</span></div>'+(p2?'<div class="seller-stage-card"><span class="seller-stage-name">Formalización</span><span class="seller-state '+sellerStateClass(p2)+'">'+esc(sellerStateLabel(p2))+'</span></div>':'')+(c.estado_paso3?'<div class="seller-stage-card"><span class="seller-stage-name">Paso 3</span><span class="seller-state '+(c.estado_paso3==="CREDITO FINALIZADO CON EXITO"?'ok':c.estado_paso3==="CREDITO NO ACEPTADO POR CLIENTE"?'bad':'review')+'">'+esc(c.estado_paso3)+'</span></div>':'')+'</div>';return '<div class="case-row"><div style="min-width:0;flex:1"><strong>'+esc(c.nombre||"Sin nombre")+'</strong><span class="muted">DPI '+esc(c.dpi||"")+'</span>'+statuses+trackingHtml(c)+rejectionHtml(c)+detail+'<div class="msg"><strong>Fecha:</strong> '+esc(formatLogDate(c.updated_at))+' · <strong>Pendiente:</strong> '+esc(c.pending_for||'—')+' · '+esc(c.pending_detail||'')+'</div>'+caseLogHtml(c)+'</div><div class="case-actions">'+(a.followup?'<button type="button" class="yellow" data-resume-contact="'+esc(c.id)+'"'+(a.rejectedOffer?' data-rejected-offer="1"':'')+'>'+(a.rejectedOffer?"Retomar solicitud":a.documents?"Retomar documentos":"Retomar contacto")+'</button>'+(a.rejectedOffer?'<button type="button" class="secondary" data-open-case="'+esc(c.id)+'">Ver expediente</button>':''):'<button type="button" class="'+(a.edit?'yellow':'secondary')+'" data-open-case="'+esc(c.id)+'">'+a.label+'</button>')+'</div></div>'}).join(""):(term?'<div class="muted">No se encontraron solicitudes con esa búsqueda.</div>':'<div class="muted">Todavía no tienes solicitudes.</div>');box.querySelectorAll("[data-open-case]").forEach(b=>b.addEventListener("click",()=>openExistingCase(b.dataset.openCase)));box.querySelectorAll("[data-resume-contact]").forEach(b=>b.addEventListener("click",()=>resumeClientContact(b.dataset.resumeContact,b)))}catch(e){if(sellerSession!==activeSession)return;sellerFailures++;sellerRetryAt=Date.now()+Math.min(900000,60000*2**Math.min(sellerFailures-1,4));q("#sellerListStatus").textContent="No se pudo actualizar: "+e.message+". Se conservan los datos anteriores; reintenta después de la pausa."}finally{sellerListBusy=false;if(sellerSearchPending){sellerSearchPending=false;sellerPage=1;loadSellerCases()}}}
async function resumeClientContact(id,btn){const rejectedOffer=btn.dataset.rejectedOffer==="1";if(rejectedOffer&&!confirm("¿Retomar esta solicitud? Regresará al administrador como SUBIDA para revisar y enviar nuevamente las condiciones. No se creará otro expediente."))return;btn.disabled=true;try{const r=await fetch("/api/stage3/resume",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({case_id:id})}),d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||"No se pudo retomar el expediente.");if(rejectedOffer){sellerRetryAt=0;sellerPage=1;await loadSellerCases(1);alert("Solicitud retomada y enviada al administrador para revisión.");return}await openExistingCase(id)}catch(e){alert(e.message);btn.disabled=false}}
function searchCases(){sellerSearchTerm=q("#caseSearchInput")?.value.trim()||"";sellerPage=1;if(sellerListBusy){sellerSearchPending=true;return}return loadSellerCases()}
q("#sellerPrevPage")?.addEventListener("click",()=>{if(!sellerListBusy&&Date.now()>=sellerRetryAt){loadSellerCases(Math.max(1,sellerPage-1))}});q("#sellerNextPage")?.addEventListener("click",()=>{if(!sellerListBusy&&Date.now()>=sellerRetryAt){loadSellerCases(sellerPage+1)}});q("#sellerPageSize")?.addEventListener("change",()=>{sellerPage=1;if(sellerListBusy){sellerSearchPending=true;return}loadSellerCases()});q("#sellerRefreshBtn")?.addEventListener("click",()=>loadSellerCases());
async function openExistingCase(id){
  const endpoint=adminMode?"/api/admin/cases/"+encodeURIComponent(id):"/api/seller/cases/"+encodeURIComponent(id);
  const r=await fetch(endpoint,{cache:"no-store"}),d=await r.json();
  if(!r.ok||!d.case){alert(d.error||"No se pudo abrir");if(adminMode&&r.status===401)location.href="/admin";return}
  const rec=d.case;stage2AnalyzedSignature="";for(const k of ["stage2Selfie","stage2Utility","stage2Income"])preparedUploads[k]=[];currentRecordState=rec;currentPermissions=adminMode?{edit_stage1:rec.estado!=="RECHAZADA",start_stage2:rec.estado!=="RECHAZADA",edit_stage2:rec.estado!=="RECHAZADA",requirement:rec.ultimo_requerimiento||"",closed:rec.estado==="RECHAZADA"}:(d.permissions||{});currentCaseId=rec.id;currentSeller=rec.vendedor||sellerSession?.name||"";currentSellerId=rec.vendedor_id||sellerSession?.id||"";loadFcbAccess().catch(()=>{});if(adminMode)sellerSession={id:currentSellerId,name:currentSeller};sentPayload=rec.stage1?.data||null;requestId=rec.stage1?.request_id||null;stage1Decision=rec.stage1?.decision||null;
  const forceStage1=adminMode&&adminStage==="1",forceStage2=adminMode&&adminStage==="2";
  if(!adminMode&&rec?.stage3?.status==="CLIENTE NO ENVIA DATOS"&&stage1State(rec)==="APROBADA"&&formalizationState(rec)!=="RECHAZADA"){await openStage3(rec);return}
  if((adminMode&&adminStage==="3")||(!adminMode&&stage1State(rec)==="APROBADA"&&((rec.stage3&&!rec?.stage3?.seller_ratification?.confirmed)||formalizationState(rec)==="APROBADA"))){await openStage3(rec);return}
  if(sentPayload){fillForm(q("#preForm"),sentPayload);syncProductUiFromForm();coverageLastResult=sentPayload?.informacion_complementaria?.cobertura_bda||null;refreshCoverageFromForm().catch(()=>{})}
  const closed=rec.estado==="RECHAZADA";

  if(!adminMode&&!forceStage2&&rec.proceso!=="FORMALIZACION DE CREDITO"&&rec.stage1&&!currentPermissions.edit_stage1){
    showStage1Submitted(rec,stage1State(rec));return;
  }
  if(!adminMode&&rec.proceso==="FORMALIZACION DE CREDITO"&&rec.stage2&&!currentPermissions.edit_stage2){
    showStage2Submitted(rec);return;
  }

  if(forceStage2||(!forceStage1&&rec.proceso==="FORMALIZACION DE CREDITO")){
    showOnly("screen2");q("#stage2IntroCard")?.classList.remove("hidden");q("#stage2DocsCard")?.classList.remove("hidden");q("#finalResultCard")?.classList.add("hidden");configureStage2();q("#stage2FormCard").classList.add("hidden");
    if(rec.stage2?.data){fillForm(q("#stage2Form"),rec.stage2.data);q("#stage2Verified").checked=Boolean(rec.stage2.data?.control?.revision_humana)}
    const hasStoredStage2Read=Boolean(rec?.stage2?.extraction||rec?.stage2_draft?.extraction);
    applyStoredStage2Extraction(rec);
    await restoreServerStage2Documents(rec);
    if(hasStoredStage2Read||rec.stage2?.data)q("#stage2FormCard").classList.remove("hidden");
    setStageEditable("stage2",adminMode?!closed:Boolean(currentPermissions.start_stage2||currentPermissions.edit_stage2),adminMode?(closed?"Expediente rechazado y cerrado. Cambia el estado desde Administración para reabrirlo.":"Edición administrativa habilitada."):(currentPermissions.requirement||""));
    q("#pageTitle").textContent=adminMode?"CrediZas · Editar Formalización":"Solicitud fácil de crédito · Paso 2";q("#stage2AccessNotice").innerHTML=(currentPermissions.requirement?'<div class="notice warning"><strong>Corrección solicitada:</strong> '+esc(currentPermissions.requirement)+'</div>':'')+serverDraftControlHtml(rec)+(adminMode?adminDocManagerHtml(rec,2):'');if(adminMode)wireAdminDocDelete(rec,q("#stage2AccessNotice"));q("#deleteServerDraftBtn")?.addEventListener("click",async()=>{if(!confirm("¿Borrar el borrador de análisis del Paso 2? Los documentos guardados no se eliminarán."))return;try{await deleteServerStage2Draft(rec.id);q("#deleteServerDraftBtn")?.closest(".notice")?.remove();q("#stage2FormCard")?.classList.add("hidden");stage2AnalyzedSignature="";q("#stage2ExtractMsg").innerHTML='<div class="notice success">Borrador eliminado. Puedes volver a leer los documentos.</div>'}catch(e){alert(e.message)}});
  }else{
    showOnly("screen1");q("#stage1UploadCard")?.classList.remove("hidden");q("#formCard").classList.remove("hidden");q("#decisionCard")?.classList.add("hidden");await restoreServerStage1Documents(rec);setStageEditable("stage1",adminMode?!closed:Boolean(currentPermissions.edit_stage1),adminMode?(closed?"Expediente rechazado y cerrado. Cambia el estado desde Administración para reabrirlo.":"Edición administrativa habilitada."):(currentPermissions.requirement||""));q("#pageTitle").textContent=adminMode?"CrediZas · Editar Precalificación":"Solicitud fácil de crédito · Paso 1";if(adminMode){q("#stage1AdminNotice").classList.remove("hidden");q("#stage1AdminNotice").innerHTML=adminDocManagerHtml(rec,1);wireAdminDocDelete(rec,q("#stage1AdminNotice"))}
  }
  q("#pageSubtitle").textContent=adminMode?"Administración · "+currentSeller:"Revisa los datos del expediente.";updateStage1ValidationUI();updateStage2ValidationUI();
}

async function checkAdminWorkspace(){if(!adminMode)return false;const me=await fetch("/api/admin/me");if(!me.ok){location.href="/admin";return true}const sellersRes=await fetch("/api/admin/sellers"),sellersData=await sellersRes.json();if(adminCaseId){await openExistingCase(adminCaseId);q("#backHomeAfterStage1").textContent="Volver a Administración";return true}const seller=(sellersData.sellers||[]).find(x=>String(x.id)===String(adminSellerId));if(!seller){alert("Selecciona un vendedor desde el panel administrador.");location.href="/admin";return true}sellerSession=seller;currentSeller=seller.name;currentSellerId=seller.id;await clearCachedFiles();q("#preForm").reset();q("#stage2Form")?.reset();selectedProducts=[];renderSelectedProducts();q("#productSearch").value="";for(const k of Object.keys(preparedUploads))preparedUploads[k]=[];currentCaseId=crypto.randomUUID();sentPayload=null;requestId=null;stage1Decision=null;stage2Extraction=null;coverageLastResult=null;renderCoverageNotice(null);currentRecordState=null;currentPermissions={edit_stage1:true};showOnly("screen1");q("#stage1UploadCard")?.classList.remove("hidden");q("#formCard")?.classList.add("hidden");q("#decisionCard")?.classList.add("hidden");q("#cancelEditStage1")?.classList.add("hidden");q("#cancelEditStage2")?.classList.add("hidden");setStageEditable("stage1",true,"Edición administrativa habilitada.");q("#pageTitle").textContent="CrediZas · Nueva solicitud";q("#pageSubtitle").textContent="Administrador · Vendedor: "+seller.name;q("#backHomeAfterStage1").textContent="Volver a Administración";loadCoverageDepartments().catch(()=>{});loadFcbAccess().catch(()=>{});return true}

function productCardHtml(name,sku,image,amount){const img=image?'<img src="'+esc(image)+'" alt="Producto">':'<div style="width:92px;height:92px;border:1px solid #d8e5dc;border-radius:10px;background:#fff;display:flex;align-items:center;justify-content:center;color:#98a2b3;font-weight:800">Sin imagen</div>';return '<div class="selected-product-card">'+img+'<div><div class="sp-name">'+esc(name||"")+'</div><div class="sp-sku">SKU: '+esc(sku||"N/D")+'</div><div class="sp-amount">Monto solicitado: '+catalogMoney(amount)+'</div></div></div>'}
let selectedProducts=[],catalogMode="individual",catalogTimer=null,catalogSearchSeq=0;
const ESTIMATED_RATES_UI={6:.1673,8:.2346,10:.3023,12:.3746,18:.5995};
function catalogMoney(v){return "Q "+Number(v||0).toLocaleString("es-GT",{minimumFractionDigits:2,maximumFractionDigits:2})}
function money(v){return catalogMoney(v)}
function renderEstimatedInstallments(amount){const box=q("#estimatedInstallments");if(!box)return;const total=Number(amount||0),previous=String(box.value||"");if(!Number.isFinite(total)||total<=0){box.innerHTML='<option value="">Selecciona una opción</option>';return}const opts=Object.entries(ESTIMATED_RATES_UI).map(([months,rate])=>{const cuota=Math.round((((total*rate)+total)/Number(months))*100)/100;const value=months+"|"+cuota.toFixed(2);const suffix=Number(months)===18?" · Aplica restricciones por récord crediticio":"";return '<option value="'+esc(value)+'">'+months+' meses — '+catalogMoney(cuota)+suffix+'</option>'}).join("");box.innerHTML='<option value="">Selecciona una opción</option>'+opts;if(previous&&[...box.options].some(o=>o.value===previous))box.value=previous}
function calculateSelectedTotal(){const base=selectedProducts.reduce((s,p)=>s+Number(p.precio_unitario||0)*Number(p.cantidad||1),0);return {base,amount:base>0?Math.ceil(base*1.1/50)*50:0}}
function updateProductTotal(){const sol=(name)=>q('[name="solicitud.'+name+'"]'),first=selectedProducts[0]||{},tot=calculateSelectedTotal();
  sol("producto_solicitado").value=selectedProducts.map(p=>p.cantidad+"× "+p.nombre).join(" + ");
  sol("producto_id").value=first.producto_id||"";sol("producto_sku").value=first.sku||"";sol("producto_imagen_url").value=first.imagen_principal_url||"";sol("producto_precio_catalogo").value=tot.base.toFixed(2);
  sol("monto_total_solicitado").value=tot.amount?tot.amount.toFixed(2):"";sol("enganche_precalificacion").value=tot.amount?(tot.amount*.05).toFixed(2):"";
  renderEstimatedInstallments(tot.amount);refreshSelectedProductsSummary();updateStage1ValidationUI();saveDraftSoon()}
function renderSelectedProducts(){const box=q("#selectedProduct");if(!box)return;box.classList.toggle("hidden",!selectedProducts.length);
  box.innerHTML=selectedProducts.map((p,i)=>'<div data-selected-line="'+i+'"><strong>'+esc(p.nombre)+'</strong><div class="muted">'+esc(p.tipo||"")+' · '+esc(p.sku||"")+(p.bodega?' · '+esc(p.bodega):'')+'</div><div class="actions" style="margin-top:6px;align-items:center"><label>Cantidad <input data-line-qty="'+i+'" type="number" min="1" max="99" value="'+Number(p.cantidad||1)+'"></label>'+(p.fuente==='FCB'?'<label>Precio de venta unitario Q <input data-line-price="'+i+'" type="number" min="0.01" max="10000000" step="0.01" inputmode="decimal" value="'+(Number(p.precio_unitario||0)||'')+'" placeholder="Escribe el precio de venta"></label>':'<span>Precio catálogo: '+catalogMoney(p.precio_unitario)+'</span>')+'<span data-line-subtotal="'+i+'" class="muted">Subtotal: '+catalogMoney(Number(p.precio_unitario||0)*Number(p.cantidad||1))+'</span><button type="button" data-line-remove="'+i+'" class="secondary">Quitar</button></div>'+(p.fuente==='FCB'?'<div class="fcb-price-prompt">Existencias: '+esc(p.stock??'')+' · El vendedor autorizado establece el precio de venta; el costo FCB no se muestra ni se usa para calcular el crédito.</div>':'')+'</div>').join('')+'<div class="notice success" style="margin-top:6px" data-products-total></div>';
  box.querySelectorAll('[data-line-remove]').forEach(b=>b.onclick=()=>{selectedProducts.splice(Number(b.dataset.lineRemove),1);renderSelectedProducts();updateProductTotal()});
  box.querySelectorAll('[data-line-qty]').forEach(el=>el.addEventListener('input',()=>{const i=Number(el.dataset.lineQty),n=Number(el.value);if(!Number.isSafeInteger(n)||n<1||n>99)return;selectedProducts[i].cantidad=n;updateProductTotal()}));
  box.querySelectorAll('[data-line-qty]').forEach(el=>el.addEventListener('change',()=>{const i=Number(el.dataset.lineQty),n=Number(el.value);if(!Number.isSafeInteger(n)||n<1||n>99){el.value=selectedProducts[i].cantidad;return}selectedProducts[i].cantidad=n;updateProductTotal()}));
  box.querySelectorAll('[data-line-price]').forEach(el=>el.addEventListener('input',()=>{const i=Number(el.dataset.linePrice),value=Number(el.value);selectedProducts[i].precio_unitario=(el.value!==''&&Number.isFinite(value)&&value>0)?value:0;updateProductTotal()}));
  refreshSelectedProductsSummary();
}
function refreshSelectedProductsSummary(){const box=q('#selectedProduct');if(!box)return;for(const [i,p] of selectedProducts.entries()){const subtotal=box.querySelector('[data-line-subtotal="'+i+'"]');if(subtotal)subtotal.textContent='Subtotal: '+catalogMoney(Number(p.precio_unitario||0)*Number(p.cantidad||1))}
  const summary=box.querySelector('[data-products-total]');if(summary){const t=calculateSelectedTotal(),missing=selectedProducts.filter(p=>p.fuente==='FCB'&&!(Number(p.precio_unitario)>0)).length;summary.innerHTML='<strong>'+selectedProducts.length+' artículo(s) · Suma de precios de venta: '+catalogMoney(t.base)+' · Monto para solicitar al banco (+10%, siguiente Q50): '+catalogMoney(t.amount)+'</strong>'+(missing?'<div class="fcb-price-prompt">Falta asignar precio de venta a '+missing+' artículo(s) FCB. No se puede enviar hasta completarlo.</div>':'')}
}
function syncProductUiFromForm(){const s=sentPayload?.solicitud||{};
  if(Array.isArray(s.productos)&&s.productos.length){selectedProducts=s.productos.map(p=>({...p,precio_unitario:Number(p.precio_unitario||p.precio_unitario_venta||0),cantidad:Number(p.cantidad||1)}))}
  else if(s.producto_solicitado||q('[name="solicitud.producto_solicitado"]')?.value){const name=s.producto_solicitado||q('[name="solicitud.producto_solicitado"]').value,price=Number(s.producto_precio_catalogo||q('[name="solicitud.producto_precio_catalogo"]')?.value||0);selectedProducts=[{fuente:"ZASHOME",tipo:"LEGACY",producto_id:s.producto_id||"",sku:s.producto_sku||"",nombre:name,imagen_principal_url:s.producto_imagen_url||"",cantidad:1,precio_unitario:price}]}
  else selectedProducts=[];
  renderSelectedProducts();const amount=Number(s.monto_total_solicitado||q('[name="solicitud.monto_total_solicitado"]')?.value||0),save=s.cuota_estimada_seleccion||q('#estimatedInstallments')?.value||"";renderEstimatedInstallments(amount);if(save&&[...q('#estimatedInstallments').options].some(x=>x.value===save))q('#estimatedInstallments').value=save;
}
function setCatalogMode(mode){catalogSearchSeq++;catalogMode=mode;q('#productSearch').value='';q('#productResults').classList.add('hidden');q('#fcbWarehouse')?.classList.toggle('hidden',mode!=='fcb');q('#catalogModeButtons')?.querySelectorAll('[data-catalog-mode]').forEach(b=>{b.className=b.dataset.catalogMode===mode?'yellow':'secondary'});q('#productSearch').placeholder=mode==='fcb'?'Buscar FCB por SKU o descripción':'Buscar '+(mode==='combo'?'combos':'productos individuales')+' por SKU o nombre';q('#productSearch').focus()}
async function loadFcbAccess(){const seller=adminMode?currentSellerId:sellerSession?.id;if(!seller)return;const u=new URL('/api/fcb/access',location.origin);if(adminMode)u.searchParams.set('seller_id',seller);try{const r=await fetch(u),d=await r.json(),btn=q('#fcbModeBtn');if(btn)btn.style.display=r.ok&&d.enabled?'inline-flex':'none';if(!r.ok||!d.enabled){if(catalogMode==='fcb')setCatalogMode('individual');return}const select=q('#fcbWarehouse');if(select){select.innerHTML='<option value="">Todas mis bodegas</option>'+d.warehouses.map(w=>'<option value="'+esc(w)+'">'+esc(w)+'</option>').join('')}}catch{}}
async function searchCatalog(qry){const seq=++catalogSearchSeq,box=q('#productResults');if(!qry||qry.length<2){box.classList.add('hidden');return}const u=new URL(catalogMode==='fcb'?'/api/fcb/products':'/api/catalog',location.origin);u.searchParams.set('q',qry);if(catalogMode!=='fcb')u.searchParams.set('mode',catalogMode);if(catalogMode==='fcb'&&q('#fcbWarehouse')?.value)u.searchParams.set('warehouse',q('#fcbWarehouse').value);if(adminMode)u.searchParams.set('seller_id',currentSellerId);
  try{const r=await fetch(u,{cache:'no-store'}),d=await r.json();if(seq!==catalogSearchSeq)return;if(!r.ok)throw Error(d.error||'Error de catálogo');const items=(d.data||[]).slice(0,40);const warn=d.warning?'<div class="notice warning">'+esc(d.warning)+'</div>':'';box.innerHTML=warn+(items.length?items.map((p,i)=>'<button type="button" class="product-option" style="width:100%;text-align:left" data-product-index="'+i+'">'+(p.imagen_principal_url?'<img src="'+esc(p.imagen_principal_url)+'" alt="">':'<div></div>')+'<div><div class="po-name">'+esc(p.nombre)+'</div><div class="po-meta">'+esc(p.sku||'')+' · '+esc(p.bodega||p.categoria||'')+(catalogMode==='fcb'?' · Stock: '+esc(p.disp):'')+'</div></div></button>').join(''):'<div class="notice">No se encontraron productos en '+esc(catalogMode)+'.</div>');box.classList.remove('hidden');box.querySelectorAll('[data-product-index]').forEach(el=>el.onclick=()=>selectCatalogProduct(items[Number(el.dataset.productIndex)]))}catch(e){if(seq!==catalogSearchSeq)return;box.innerHTML='<div class="notice bad">'+esc(e.message)+'</div>';box.classList.remove('hidden')}}
function selectCatalogProduct(p){const isFcb=catalogMode==='fcb';const sku=String(p.sku||''),whs=String(p.whs_code||''),source=isFcb?'FCB':'ZASHOME';const key=(isFcb?sku+'|'+whs:sku);
  const prev=selectedProducts.find(x=>x.fuente===source&&x.sku===sku&&String(x.whs_code||'')===whs);
  if(!prev&&selectedProducts.length>=20){alert('Máximo 20 productos por expediente.');return}if(prev)prev.cantidad=Math.min(99,Number(prev.cantidad||1)+1);else selectedProducts.push({fuente:source,tipo:isFcb?'FCB':catalogMode.toUpperCase(),producto_id:p.producto_id||key,sku,nombre:p.nombre||p.descripcion||'',imagen_principal_url:p.imagen_principal_url||'',whs_code:whs,bodega:p.bodega||'',stock:p.disp||0,cantidad:1,precio_unitario:isFcb?0:Number(p.precio_catalogo||0)});
  renderSelectedProducts();updateProductTotal();q('#productSearch').value='';q('#productResults').classList.add('hidden');if(isFcb){const at=selectedProducts.findIndex(x=>x.fuente==='FCB'&&x.sku===sku&&String(x.whs_code||'')===whs);q('#selectedProduct [data-line-price="'+at+'"]')?.focus()}
}
const objectUrls=[];
function esc(v){return String(v??"").replace(/[&<>"']/g,s=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[s]));}
function setProgress(n,state){for(let i=1;i<=4;i++){const e=q("#p"+i);if(!e)continue;e.className="pstep";if(i<n)e.classList.add("done");if(i===n)e.classList.add(state==="blocked"?"blocked":"active");}}
function goScreen2(){q("#screen1").classList.add("hidden");q("#screen2").classList.remove("hidden");q("#pageTitle").textContent="Solicitud fácil de crédito · Paso 2";q("#pageSubtitle").textContent="Ahora pide solo los documentos y datos que faltan.";configureStage2();window.scrollTo({top:0,behavior:"smooth"});}
function ext(name){const m=String(name||"").toLowerCase().match(/\.([a-z0-9]+)$/);return m?m[1]:"";}
function isPdf(file){return file?.type==="application/pdf"||ext(file?.name)==="pdf";}
function isImage(file){return String(file?.type||"").startsWith("image/")||["jpg","jpeg","png","webp","gif","bmp","tif","tiff","heic","heif","avif","jxl"].includes(ext(file?.name));}
async function decodeImage(file){try{const b=await createImageBitmap(file);return{width:b.width,height:b.height,draw(c,w,h){c.drawImage(b,0,0,w,h)},close(){b.close?.()}}}catch{}return await new Promise((resolve,reject)=>{const u=URL.createObjectURL(file),img=new Image();img.onload=()=>resolve({width:img.naturalWidth||img.width,height:img.naturalHeight||img.height,draw(c,w,h){c.drawImage(img,0,0,w,h)},close(){URL.revokeObjectURL(u)}});img.onerror=()=>{URL.revokeObjectURL(u);reject(new Error("El navegador no pudo abrir "+file.name+". Usa JPG, PNG, WEBP o PDF."))};img.src=u})}
async function prepareImage(file){const d=await decodeImage(file),max=2200,scale=Math.min(1,max/Math.max(d.width,d.height)),w=Math.max(1,Math.round(d.width*scale)),h=Math.max(1,Math.round(d.height*scale)),c=document.createElement("canvas");c.width=w;c.height=h;const ctx=c.getContext("2d",{alpha:false});if(!ctx){d.close();throw new Error("No se pudo preparar la imagen.")}ctx.fillStyle="#fff";ctx.fillRect(0,0,w,h);d.draw(ctx,w,h);d.close();const blob=await new Promise(r=>c.toBlob(r,"image/jpeg",.9));if(!blob)throw new Error("No se pudo convertir "+file.name);const base=(file.name||"imagen").replace(/\.[^.]+$/,"" )||"imagen";return new File([blob],base+".jpg",{type:"image/jpeg",lastModified:Date.now()})}
async function prepareFiles(files){const out=[];for(const f of files){out.push(isImage(f)?await prepareImage(f):f)}return out;}
function objUrl(f){const u=URL.createObjectURL(f);objectUrls.push(u);return u;}
function isWord(f){return ["doc","docx"].includes(ext(f?.name))||["application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document"].includes(String(f?.type||""));}
const wordHtmlCache=new Map();
async function wordHtml(f){if(wordHtmlCache.has(f))return wordHtmlCache.get(f);let value="";if(ext(f?.name)==="docx"&&window.mammoth){try{const arrayBuffer=await f.arrayBuffer();const result=await window.mammoth.convertToHtml({arrayBuffer:arrayBuffer});value=result.value||""}catch(e){value=""}}wordHtmlCache.set(f,value);return value;}
async function previewCard(f){const name=esc(f.name);if(String(f.type||"").startsWith("image/")){return '<div class="doc-preview-card"><div class="doc-preview-head">'+name+'</div><div class="doc-preview-body"><img src="'+objUrl(f)+'"></div><div class="doc-preview-foot">Imagen</div></div>'}if(isPdf(f)){return '<div class="doc-preview-card"><div class="doc-preview-head">'+name+'</div><div class="doc-preview-body"><iframe src="'+objUrl(f)+'#toolbar=0"></iframe></div><div class="doc-preview-foot">PDF</div></div>'}if(isWord(f)){const wh=await wordHtml(f);const body=wh?'<div class="word-preview">'+wh+'</div>':'<div class="word-fallback"><strong>WORD</strong><span>'+name+'</span></div>';return '<div class="doc-preview-card"><div class="doc-preview-head">'+name+'</div><div class="doc-preview-body">'+body+'</div><div class="doc-preview-foot">Documento Word</div></div>'}return '<div class="doc-preview-card"><div class="doc-preview-head">'+name+'</div><div class="doc-preview-body"><div class="word-fallback"><strong>DOCUMENTO</strong><span>'+name+'</span></div></div><div class="doc-preview-foot">Documento</div></div>'}
async function renderMulti(container,files){if(!files.length){container.innerHTML='<span class="muted">Sin archivos</span>';return}const cards=[];for(const f of files)cards.push(await previewCard(f));container.innerHTML=cards.join("");}
async function handleSingleImage(input,key,box,meta){const f=input.files?.[0];if(!f){preparedUploads[key]=[];await cacheFiles(key,[]);if(key.startsWith("stage2"))invalidateStage2Analysis();box.innerHTML='<span class="muted">Pendiente</span>';meta.textContent="Sin archivo";updateButtons();saveDraftSoon();return}const track=key.startsWith("stage2");if(track)showGlobalSendProgress("Preparando archivo…");meta.textContent="Preparando...";try{const p=await prepareImage(f);preparedUploads[key]=[p];await cacheFiles(key,[p]);if(track)invalidateStage2Analysis();box.innerHTML='<img src="'+objUrl(p)+'">';meta.textContent=f.name}catch(e){preparedUploads[key]=[];box.innerHTML='<div class="notice bad">'+esc(e.message)+'</div>'}finally{if(track)hideGlobalSendProgress(true)}updateButtons();saveDraftSoon();}
async function handleMulti(input,key,meta,container){const fs=[...(input.files||[])];if(!fs.length){preparedUploads[key]=[];await cacheFiles(key,[]);if(key.startsWith("stage2"))invalidateStage2Analysis();meta.textContent="Sin archivo";await renderMulti(container,[]);updateButtons();saveDraftSoon();return}const track=key.startsWith("stage2");if(track)showGlobalSendProgress("Preparando documentos…");meta.textContent="Preparando...";try{const ps=await prepareFiles(fs);preparedUploads[key]=ps;await cacheFiles(key,ps);if(track)invalidateStage2Analysis();meta.textContent=ps.map(f=>f.name).join(", ");await renderMulti(container,ps)}catch(e){preparedUploads[key]=[];container.innerHTML='<div class="notice bad">'+esc(e.message)+'</div>'}finally{if(track)hideGlobalSendProgress(true)}updateButtons();saveDraftSoon();}
q("#dpiFront").addEventListener("change",e=>handleSingleImage(e.target,"dpiFront",q("#prevDpiFront"),q("#metaDpiFront")));
q("#dpiBack").addEventListener("change",e=>handleSingleImage(e.target,"dpiBack",q("#prevDpiBack"),q("#metaDpiBack")));
q("#stage2Selfie").addEventListener("change",e=>handleSingleImage(e.target,"stage2Selfie",q("#prevStage2Selfie"),q("#metaStage2Selfie")));
q("#stage2Utility").addEventListener("change",e=>handleMulti(e.target,"stage2Utility",q("#metaStage2Utility"),q("#previewStage2Utility")));
q("#stage2Income").addEventListener("change",e=>handleMulti(e.target,"stage2Income",q("#metaStage2Income"),q("#previewStage2Income")));

q("#homeBtn")?.addEventListener("click",goHome);
q("#sellerLoginPin")?.addEventListener("input",e=>only4(e.target));q("#newSellerPin")?.addEventListener("input",e=>only4(e.target));q("#newSellerPin2")?.addEventListener("input",e=>only4(e.target));
q("#sellerLoginBtn")?.addEventListener("click",sellerLogin);q("#registerSellerBtn")?.addEventListener("click",registerSeller);q("#sellerLogoutBtn")?.addEventListener("click",sellerLogout);
q("#newCaseBtn")?.addEventListener("click",async()=>{if(!sellerSession)return;await clearCachedFiles();q("#preForm").reset();q("#stage2Form")?.reset();selectedProducts=[];renderSelectedProducts();q("#productSearch").value="";for(const k of Object.keys(preparedUploads))preparedUploads[k]=[];currentCaseId=crypto.randomUUID();currentSeller=sellerSession.name;currentSellerId=sellerSession.id;sentPayload=null;requestId=null;stage1Decision=null;stage2Extraction=null;coverageLastResult=null;renderCoverageNotice(null);currentRecordState=null;currentPermissions={edit_stage1:true};stage2AnalyzedSignature="";showOnly("screen1");q("#stage1UploadCard")?.classList.remove("hidden");q("#formCard")?.classList.add("hidden");q("#decisionCard")?.classList.add("hidden");q("#cancelEditStage1")?.classList.add("hidden");q("#cancelEditStage2")?.classList.add("hidden");setStageEditable("stage1",true,"");q("#pageTitle").textContent="Solicitud fácil de crédito · Paso 1";q("#pageSubtitle").textContent="Sube el DPI, revisa los datos y completa lo que falta.";loadCoverageDepartments().catch(()=>{});loadFcbAccess().catch(()=>{});saveDraftSoon()});
q("#caseSearchBtn")?.addEventListener("click",searchCases);q("#caseSearchInput")?.addEventListener("keydown",e=>{if(e.key==="Enter")searchCases()});q("#resumeDraftBtn")?.addEventListener("click",resumeDraft);q("#deleteDraftBtn")?.addEventListener("click",()=>{if(confirm("¿Borrar el borrador guardado en este equipo?"))clearDraft(true)});q("#backHomeAfterStage1")?.addEventListener("click",goHome);
q("#productSearch")?.addEventListener("input",e=>{clearTimeout(catalogTimer);catalogTimer=setTimeout(()=>searchCatalog(e.target.value.trim()),300)});
q("#productSearch")?.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();clearTimeout(catalogTimer);searchCatalog(e.target.value.trim())}});
q("#productSearchBtn")?.addEventListener("click",()=>searchCatalog(q("#productSearch").value.trim()));
q("#fcbWarehouse")?.addEventListener("change",()=>{if(q("#productSearch").value.length>1)searchCatalog(q("#productSearch").value.trim())});
q("#catalogModeButtons")?.querySelectorAll("[data-catalog-mode]").forEach(b=>b.addEventListener("click",()=>setCatalogMode(b.dataset.catalogMode)));
q("#sellerLoginPin")?.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();sellerLogin()}});q("#sellerLoginSelect")?.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();sellerLogin()}});
document.addEventListener("click",e=>{if(!e.target.closest(".product-search-wrap"))q("#productResults")?.classList.add("hidden")});
q("#preForm")?.addEventListener("input",saveDraftSoon);q("#preForm")?.addEventListener("change",saveDraftSoon);q("#stage2Form")?.addEventListener("input",saveDraftSoon);q("#stage2Form")?.addEventListener("change",saveDraftSoon);

function canWorkOnStage2(){
  if(currentRecordState?.stage3?.status==="CLIENTE NO ENVIA DATOS")return false;
  if(adminMode)return currentRecordState?.estado!=="RECHAZADA";
  if(currentPermissions?.start_stage2||currentPermissions?.edit_stage2)return true;
  const rec=currentRecordState;
  return Boolean(rec&&stage1State(rec)==="APROBADA"&&rec.stage3?.seller_ratification?.confirmed&&!rec.closed_at&&(!rec.stage2||formalizationState(rec)==="REQUIERE DATOS"));
}
function updateButtons(){const ready1=preparedUploads.dpiFront.length===1&&preparedUploads.dpiBack.length===1,canEdit1=!currentRecordState||Boolean(currentPermissions.edit_stage1);q("#analyzeBtn").disabled=!ready1||!canEdit1;if(q("#stage1ManualBtn"))q("#stage1ManualBtn").disabled=!ready1||!canEdit1;q("#uploadStatus").className="notice "+(ready1?"success":"warning");q("#uploadStatus").innerHTML=ready1?"<strong>¡Muy bien!</strong> Ya puedes leer los datos del DPI.":"Sube primero las dos fotos del DPI: enfrente y atrás.";if(sentPayload){const pol=stage2Policy(),ready2=preparedUploads.stage2Selfie.length===1&&preparedUploads.stage2Utility.length>=1&&(!pol.required||preparedUploads.stage2Income.length>=1),same=ready2&&stage2AnalyzedSignature&&stage2AnalyzedSignature===stage2Signature(),canEdit2=canWorkOnStage2();q("#stage2AnalyzeBtn").disabled=!ready2||same||!canEdit2;if(q("#stage2ManualBtn"))q("#stage2ManualBtn").disabled=!ready2||same||!canEdit2;const noDocs=q("#stage2NoDocumentsBtn");if(noDocs?.classList)noDocs.classList.toggle("hidden",adminMode||!canEdit2||Boolean(currentRecordState?.stage2)||Boolean(preparedUploads.stage2Selfie.length&&preparedUploads.stage2Utility.length));const missing=[];if(!preparedUploads.stage2Selfie.length)missing.push("selfie con DPI");if(!preparedUploads.stage2Utility.length)missing.push("documento de domicilio");if(pol.required&&!preparedUploads.stage2Income.length)missing.push("sustento de ingresos");q("#stage2DocsStatus").className="notice "+(ready2?"success":"warning");q("#stage2DocsStatus").innerHTML=same?"<strong>Documentos ya leídos.</strong> Continúa con los datos del formulario.":ready2&&!canEdit2?"<strong>Documentos listos.</strong> Para leerlos primero debe estar habilitada Formalización y ratificadas las cuotas reales.":ready2?"<strong>Documentos completos.</strong> Ya puedes leerlos con IA.":"<strong>Falta:</strong> "+missing.join(" · ");}}
const incomeRules={SALARIO:{origins:["SALARIO FORMAL","SALARIO INFORMAL"],subtype:{"SALARIO FORMAL":"CON DESCUENTO IGSS","SALARIO INFORMAL":"SIN DESCUENTO IGSS"}},RENTAS:{origins:["REMESAS","JUBILADO"],subtype:{REMESAS:"REMESAS",JUBILADO:"JUBILADO"}},VENTAS:{origins:["INDEPENDIENTE FORMAL","INDEPENDIENTE INFORMAL"],subtype:{"INDEPENDIENTE FORMAL":"AMBULANTE","INDEPENDIENTE INFORMAL":"OFICIO MENOR"}}};
function rebuildIncomeOrigin(){const s=q('[name="informacion_complementaria.fuente_ingresos"]'),o=q('[name="informacion_complementaria.origen_ingresos"]'),t=q('[name="informacion_complementaria.subtipo_ingreso"]');o.innerHTML='<option value="">Seleccionar</option>';t.innerHTML='<option value="">Seleccionar origen primero</option>';const r=incomeRules[s.value];r?.origins.forEach(v=>{const x=document.createElement("option");x.value=v;x.textContent=v;o.appendChild(x)})}
function rebuildIncomeSubtype(){const s=q('[name="informacion_complementaria.fuente_ingresos"]').value,o=q('[name="informacion_complementaria.origen_ingresos"]').value,t=q('[name="informacion_complementaria.subtipo_ingreso"]');t.innerHTML='<option value="">Seleccionar</option>';const v=incomeRules[s]?.subtype?.[o];if(v){const x=document.createElement("option");x.value=v;x.textContent=v;t.appendChild(x);t.value=v}}
q('[name="informacion_complementaria.fuente_ingresos"]').addEventListener("change",rebuildIncomeOrigin);q('[name="informacion_complementaria.origen_ingresos"]').addEventListener("change",rebuildIncomeSubtype);
q("#preForm").addEventListener("input",updateStage1ValidationUI);q("#preForm").addEventListener("change",updateStage1ValidationUI);q("#stage2Form").addEventListener("input",updateStage2ValidationUI);q("#stage2Form").addEventListener("change",updateStage2ValidationUI);
function setDeep(obj,path,value){const parts=path.split(".");let cur=obj;for(let i=0;i<parts.length;i++){const k=parts[i],last=i===parts.length-1,next=parts[i+1],nextIndex=next!==undefined&&/^\d+$/.test(next);if(last){cur[k]=value;return}if(cur[k]===undefined)cur[k]=nextIndex?[]:{};if(nextIndex){const n=Number(next);if(!cur[k][n])cur[k][n]={};cur=cur[k][n];i++}else cur=cur[k]}}
function collect(form){const out={};form.querySelectorAll("[name]").forEach(el=>{if(el.closest(".hidden"))return;let v=el.value;if(v==="")v=null;else if(el.type==="number")v=Number(v);setDeep(out,el.name,v)});return out;}
function applyExtraction(fields,form){for(const item of fields||[]){const el=visibleNamedField(form,item.key);if(!el)continue;const v=item.normalized_value??item.value??"";if(v!==null&&v!==undefined)el.value=el.type==="tel"?digits8(v):v;const wrap=el.closest(".field");if(wrap){wrap.classList.remove("ai-found","ai-uncertain","ai-conflict");wrap.classList.add(item.status==="conflict"?"ai-conflict":item.status==="uncertain"?"ai-uncertain":"ai-found");const m=wrap.querySelector(".field-meta");if(m)m.textContent=(item.status==="found"?"IA ":"Revisar ")+Math.round((item.confidence||0)*100)+"%"}}}
const STAGE1_REQUIRED=[
  "datos_basicos.nombre_completo","datos_basicos.numero_dpi","datos_basicos.fecha_nacimiento","datos_basicos.nit","datos_basicos.numero_celular","datos_basicos.estado_civil","datos_basicos.genero",
  "solicitud.producto_solicitado","solicitud.monto_total_solicitado","informacion_complementaria.ingreso_promedio_mensual","informacion_complementaria.fuente_ingresos","informacion_complementaria.origen_ingresos","informacion_complementaria.subtipo_ingreso","informacion_complementaria.tipo_vivienda","informacion_complementaria.departamento","informacion_complementaria.municipio","informacion_complementaria.nivel_educacion"
];
function fieldLabel(el){return el?.closest(".field")?.querySelector("label")?.textContent?.replace(/\s*\*\s*$/,"" ).trim()||el?.name||"Campo";}
function fieldValid(el,name){if(!el)return false;const v=String(el.value??"").trim();if(!v)return false;if(el.type==="number")return Number(v)>0;if(el.type==="tel")return validPhone(v);return true;}
function paintField(el,valid){const f=el?.closest(".field");if(!f)return;f.classList.toggle("valid-state",!!valid);f.classList.toggle("invalid-state",!valid);}
function updateStage1ValidationUI(){const missing=[];if(selectedProducts.some(p=>p.fuente==='FCB'&&!(Number(p.precio_unitario)>0)))missing.push('Precio de venta de cada producto FCB');if(selectedProducts.some(p=>!(Number(p.cantidad)>=1)))missing.push('Cantidad de producto');for(const name of STAGE1_REQUIRED){const el=q('[name="'+CSS.escape(name)+'"]'),ok=fieldValid(el,name);paintField(el,ok);if(!ok)missing.push(fieldLabel(el))}const estado=q('[name="datos_basicos.estado_civil"]')?.value||"",spouse=q('[name="datos_basicos.nombre_conyuge"]');if(estado==="CASADO"){const ok=fieldValid(spouse,"datos_basicos.nombre_conyuge");paintField(spouse,ok);if(!ok)missing.push("Nombre del cónyuge")}else if(spouse){spouse.closest(".field")?.classList.remove("invalid-state","valid-state")}const box=q("#stage1ValidationBox");if(box){box.className="validation-box"+(missing.length?"":" ok");box.innerHTML=missing.length?"<strong>Información faltante:</strong> "+missing.map(esc).join(" · "):("<strong>✓ Datos completos.</strong> "+((!adminMode&&currentPermissions?.requirement)?"Ya puedes ratificar los datos corregidos.":"Ya puedes enviar el Paso 1."))}return missing;}
function stage2RequiredNames(){const base=["domicilio.direccion_completa"];const work=stage2Group()==="company"?["digitacion.nombre_empresa","digitacion.direccion_empresa","digitacion.telefono_empresa","digitacion.antiguedad"]:["digitacion.giro_oficio","digitacion.direccion_empresa","digitacion.telefono_empresa","digitacion.antiguedad"];const refs=[];for(let i=0;i<3;i++)refs.push("referencias."+i+".nombre_completo","referencias."+i+".parentesco","referencias."+i+".celular");return base.concat(work,refs);}
function updateStage2ValidationUI(){const missing=[];for(const name of stage2RequiredNames()){const el=visibleNamedField(q("#stage2Form"),name),ok=fieldValid(el,name);paintField(el,ok);if(!ok)missing.push(fieldLabel(el))}const box=q("#stage2ValidationBox");if(box){box.className="validation-box"+(missing.length?"":" ok");box.innerHTML=missing.length?"<strong>Información faltante:</strong> "+missing.map(esc).join(" · "):("<strong>✓ Datos completos.</strong> "+((!adminMode&&currentPermissions?.requirement)?"El expediente está listo para ratificar la corrección.":"El expediente está listo para revisar y enviar."))}return missing;}
function stage2Policy(){const s=sentPayload?.informacion_complementaria?.fuente_ingresos,o=sentPayload?.informacion_complementaria?.origen_ingresos;if(s==="SALARIO"&&o==="SALARIO FORMAL")return{required:true,label:"Pide constancia/carta laboral, boleta u otro respaldo."};if(s==="RENTAS"&&o==="JUBILADO")return{required:true,label:"Pide constancia o comprobante de jubilación/pensión."};if(s==="VENTAS"&&o==="INDEPENDIENTE FORMAL")return{required:true,label:"Constancia de ingresos obligatoria."};if(s==="VENTAS"&&o==="INDEPENDIENTE INFORMAL")return{required:false,label:"No presenta sustento de ingresos."};if(s==="SALARIO"&&o==="SALARIO INFORMAL")return{required:false,label:"No requiere constancia de ingresos."};if(s==="RENTAS"&&o==="REMESAS")return{required:false,label:"No requiere constancia de ingresos."};return{required:false,label:"No se requiere sustento."}}
function stage2Group(){const s=sentPayload?.informacion_complementaria?.fuente_ingresos,o=sentPayload?.informacion_complementaria?.origen_ingresos;return (s==="SALARIO"&&o==="SALARIO FORMAL")||(s==="RENTAS"&&o==="JUBILADO")?"company":"activity";}
function configureStage2(){loadExamples();const c=sentPayload?.informacion_complementaria||{},p=stage2Policy(),g=stage2Group();let summary='<div class="summary-chip"><strong>Ingresos</strong><br>'+esc(c.fuente_ingresos||"")+" → "+esc(c.origen_ingresos||"")+" → "+esc(c.subtipo_ingreso||"")+'</div><div class="summary-chip"><strong>Ingreso promedio mensual</strong><br>Q '+esc(c.ingreso_promedio_mensual??"")+'</div>';if(p.required)summary+='<div class="summary-chip"><strong>Sustento requerido</strong><br>'+esc(p.label)+'</div>';q("#stage2Summary").innerHTML=summary;q("#stage2IncomeCard").classList.toggle("hidden",!p.required);q("#stage2IncomeTitle").textContent="SUSTENTO DE INGRESOS *";q("#stage2IncomeHelp").textContent=p.required?p.label:"";if(!p.required){preparedUploads.stage2Income=[];q("#stage2Income").value="";q("#metaStage2Income").textContent="";q("#previewStage2Income").innerHTML=""}q("#companyGroup").classList.toggle("hidden",g!=="company");q("#activityGroup").classList.toggle("hidden",g!=="activity");if(g==="company"){const o=c.origen_ingresos;q("#companyGroupTitle").textContent=o==="JUBILADO"?"Datos de institución / jubilación":"Datos de la empresa";q("#companyGuide").textContent=o==="JUBILADO"?"Pregunta nombre de institución/entidad, dirección, teléfono y tiempo como jubilado.":"Pregunta nombre de empresa, dirección, teléfono y antigüedad laboral."}if(g==="activity"){const d=q('[name="digitacion.direccion_empresa"]'),t=q('[name="digitacion.telefono_empresa"]');if(d&&!d.value)d.placeholder="Si no tiene local, usa el domicilio del cliente";if(t&&!t.value)t.value=sentPayload?.datos_basicos?.numero_celular||""}updateButtons();updateStage2ValidationUI();}
function buildStage1Payload(){const p=collect(q("#preForm"));p.solicitud=p.solicitud||{};p.solicitud.productos=selectedProducts.map(x=>({fuente:x.fuente,tipo:x.tipo,producto_id:x.producto_id,sku:x.sku,nombre:x.nombre,whs_code:x.whs_code||"",cantidad:Number(x.cantidad),precio_unitario_venta:x.fuente==="FCB"?Number(x.precio_unitario):undefined}));p.expediente={id:currentCaseId||crypto.randomUUID(),vendedor:currentSeller||sellerSession?.name||"",vendedor_id:currentSellerId||sellerSession?.id||""};delete p.control_etapa1;currentCaseId=p.expediente.id;currentSeller=p.expediente.vendedor;p.documentos={dpi_foto:preparedUploads.dpiFront[0]?.name||null,dpi_reverso:preparedUploads.dpiBack[0]?.name||null};p.informacion_complementaria=p.informacion_complementaria||{};p.informacion_complementaria.cobertura_bda=coverageLastResult||p.informacion_complementaria.cobertura_bda||null;p.control={revision_humana:q("#verified").checked,dpi_calidad:extracted?.dpi_quality||null,advertencias_ia:extracted?.warnings||[],respuesta_vendedor:q("#stage1SellerReply")?.value.trim()||""};return p;}
function validateRefs(p){const refs=p.referencias||[];if(refs.length<3)return"Debes completar las 3 referencias.";for(let i=0;i<3;i++){const r=refs[i]||{},n=i+1;if(!r.nombre_completo||!r.parentesco||!r.celular)return"Referencia "+n+": completa nombre, parentesco y celular.";if(!validPhone(r.celular))return"Referencia "+n+": el celular debe tener exactamente 8 dígitos.";const rel=String(r.parentesco).toUpperCase();if(rel.includes("CONYUGE")||rel.includes("CÓNYUGE")||rel.includes("ESPOS"))return"Referencia "+n+": el cónyuge no puede ser referencia.";if(r.mayor_edad_confirmado!=="SI"||r.mismo_domicilio!=="NO"||r.certifica_datos!=="SI"||r.localizable!=="SI")return"Referencia "+n+": no cumple las reglas obligatorias de referencia."}return null;}
function buildStage2Payload(){const p=collect(q("#stage2Form"));const addressEl=visibleNamedField(q("#stage2Form"),"domicilio.direccion_completa");const addressValue=String(addressEl?.value||"").trim();p.domicilio=p.domicilio||{};if(addressValue)p.domicilio.direccion_completa=addressValue;p.expediente={id:currentCaseId,vendedor:currentSeller||sellerSession?.name||"",vendedor_id:currentSellerId||sellerSession?.id||""};delete p.control_etapa2;p.documentos={selfie_con_dpi:preparedUploads.stage2Selfie[0]?.name||null,domicilio:preparedUploads.stage2Utility.map(f=>f.name),sustento_ingresos:stage2Policy().required?preparedUploads.stage2Income.map(f=>f.name):[]};p.control={revision_humana:q("#stage2Verified").checked,selfie_check:stage2Extraction?.selfie_check||null,domicile_consistency:stage2Extraction?.domicile_consistency||null,income_consistency:stage2Extraction?.income_consistency||null,advertencias_ia:stage2Extraction?.warnings||[],respuesta_vendedor:q("#stage2SellerReply")?.value.trim()||""};return p;}
function requirePdfLibraries(){if(!window.jspdf||!window.jspdf.jsPDF)throw new Error("No se pudo cargar el generador PDF. Revisa la conexión a Internet e intenta de nuevo.");if(window.pdfjsLib)window.pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";}
function pdfValue(v){if(v===null||v===undefined||v==="")return "No indicado";return String(v);}
function pdfMoney(v){const n=Number(v);return Number.isFinite(n)?"Q "+n.toLocaleString("es-GT",{minimumFractionDigits:2,maximumFractionDigits:2}):pdfValue(v);}
function pdfClientName(v){return String(v||"cliente").replace(/[<>:"/\\|?*\u0000-\u001F]/g," ").replace(/\s+/g," ").trim()||"cliente";}
function pdfToday(){const d=new Date(),p=n=>String(n).padStart(2,"0");return p(d.getDate())+"/"+p(d.getMonth()+1)+"/"+d.getFullYear();}
function pdfHeader(doc,title){doc.setFillColor(24,111,122);doc.rect(0,0,210,25,"F");doc.setTextColor(255,255,255);doc.setFont("helvetica","bold");doc.setFontSize(19);doc.text("CrediZas",12,10);doc.setFont("helvetica","normal");doc.setFontSize(8.5);doc.text(title,12,17);doc.text("Fecha: "+pdfToday(),198,10,{align:"right"});doc.setTextColor(23,32,51);return 31;}
function pdfCompactText(doc,value,w){doc.setFont("helvetica","normal");doc.setFontSize(7.2);let lines=doc.splitTextToSize(pdfValue(value),w-6);if(lines.length>3){lines=lines.slice(0,3);let last=String(lines[2]);if(last.length>3)last=last.slice(0,-3)+"...";lines[2]=last}return lines;}
function pdfCompactCard(doc,label,value,x,y,w,h=13){doc.setFillColor(247,250,252);doc.setDrawColor(211,222,230);doc.roundedRect(x,y,w,h,1.2,1.2,"FD");doc.setFont("helvetica","bold");doc.setFontSize(5.8);doc.setTextColor(99,115,129);doc.text(String(label).toUpperCase(),x+3,y+3.8);doc.setTextColor(23,32,51);const lines=pdfCompactText(doc,value,w);doc.text(lines,x+3,y+7.2,{lineHeightFactor:1});}
function pdfCompactSection(doc,title,fields,y){doc.setFont("helvetica","bold");doc.setFontSize(8.6);doc.setTextColor(24,111,122);doc.text(title,12,y);doc.setDrawColor(200,214,224);doc.line(12,y+1.8,198,y+1.8);y+=4.5;const xs=[12,75.5,139],w=59;for(let i=0;i<fields.length;i+=3){let h=13;for(let j=0;j<3;j++){const f=fields[i+j];if(!f)continue;const lines=pdfCompactText(doc,f[1],w);if(lines.length>=3)h=15}for(let j=0;j<3;j++){const f=fields[i+j];if(f)pdfCompactCard(doc,f[0],f[1],xs[j],y,w,h)}y+=h+2}return y+2;}
function pdfFooterOne(doc,page,total){doc.setFont("helvetica","normal");doc.setFontSize(6.5);doc.setTextColor(110,120,130);doc.text("Documento confidencial - Uso interno",12,290);doc.text("Página "+page+" de "+total,198,290,{align:"right"});}
function fileDataUrl(file){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(new Error("No se pudo leer "+file.name));r.readAsDataURL(file)})}
async function remoteImageDataUrl(url){if(!url)return null;try{const r=await fetch(String(url),{cache:"force-cache",mode:"cors"});if(!r.ok)return null;const blob=await r.blob(),objectUrl=URL.createObjectURL(blob);try{const img=await new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=reject;im.src=objectUrl});const max=900,scale=Math.min(1,max/Math.max(img.naturalWidth||img.width,img.naturalHeight||img.height)),canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round((img.naturalWidth||img.width)*scale));canvas.height=Math.max(1,Math.round((img.naturalHeight||img.height)*scale));canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);return canvas.toDataURL("image/jpeg",.88)}finally{URL.revokeObjectURL(objectUrl)}}catch{return null}}
async function pdfProductSummary(doc,s,y){const h=32,x=12,w=186;doc.setFillColor(247,250,252);doc.setDrawColor(211,222,230);doc.roundedRect(x,y,w,h,1.5,1.5,"FD");let tx=x+5;const data=await remoteImageDataUrl(s?.producto_imagen_url);if(data){try{const props=doc.getImageProperties(data),maxW=27,maxH=24,ratio=Math.min(maxW/props.width,maxH/props.height),iw=props.width*ratio,ih=props.height*ratio;doc.addImage(data,undefined,x+4,y+4+(maxH-ih)/2,iw,ih,undefined,"FAST");tx=x+35}catch{}}doc.setFont("helvetica","bold");doc.setFontSize(7);doc.setTextColor(24,111,122);doc.text(Array.isArray(s?.productos)&&s.productos.length>1?"PRODUCTOS SELECCIONADOS":"PRODUCTO SELECCIONADO",tx,y+6);doc.setTextColor(23,32,51);doc.setFontSize(8.4);const name=doc.splitTextToSize(pdfValue(s?.producto_solicitado),w-(tx-x)-5);doc.text(name.slice(0,2),tx,y+11,{lineHeightFactor:1.05});doc.setFont("helvetica","normal");doc.setFontSize(7);doc.setTextColor(71,85,105);doc.text("SKU principal: "+pdfValue(s?.producto_sku),tx,y+21);doc.text((s?.productos?.some?.(p=>p.fuente==="FCB")?"Total base precios de venta: ":"Total precios catálogo: ")+pdfMoney(s?.producto_precio_catalogo),tx,y+25);doc.setFont("helvetica","bold");doc.setTextColor(17,115,75);doc.text("Monto solicitado: "+pdfMoney(s?.monto_total_solicitado)+" · Enganche precalificación 5%: "+pdfMoney(s?.enganche_precalificacion),tx,y+29);return y+h+4}
async function pdfImageBox(doc,file,label,x,y,w,h){doc.setFillColor(247,250,252);doc.setDrawColor(211,222,230);doc.roundedRect(x,y,w,h,1.5,1.5,"FD");doc.setFont("helvetica","bold");doc.setFontSize(8);doc.setTextColor(99,115,129);doc.text(label,x+4,y+6);if(!file){doc.setFont("helvetica","normal");doc.text("No disponible",x+4,y+14);return}try{const data=await fileDataUrl(file);const props=doc.getImageProperties(data);const maxW=w-8,maxH=h-16,ratio=Math.min(maxW/props.width,maxH/props.height);const iw=props.width*ratio,ih=props.height*ratio;doc.addImage(data,"JPEG",x+(w-iw)/2,y+10+(maxH-ih)/2,iw,ih,undefined,"FAST")}catch(e){doc.setFont("helvetica","normal");doc.setTextColor(180,50,40);doc.text("No se pudo insertar: "+file.name,x+4,y+14)}}
async function pdfAddDpiPage(doc,title){doc.addPage();pdfHeader(doc,title);doc.setFont("helvetica","bold");doc.setFontSize(11);doc.setTextColor(24,111,122);doc.text("Documento Personal de Identificación",12,34);await pdfImageBox(doc,preparedUploads.dpiFront[0],"DPI - frente",12,40,88,130);await pdfImageBox(doc,preparedUploads.dpiBack[0],"DPI - reverso",110,40,88,130);}
async function renderSourcePdf(file){if(!window.pdfjsLib)return[];const bytes=new Uint8Array(await file.arrayBuffer());const pdf=await window.pdfjsLib.getDocument({data:bytes}).promise;const out=[];for(let i=1;i<=pdf.numPages;i++){const page=await pdf.getPage(i);const viewport=page.getViewport({scale:1.35});const canvas=document.createElement("canvas");canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);await page.render({canvasContext:canvas.getContext("2d"),viewport:viewport}).promise;out.push(canvas.toDataURL("image/jpeg",.9))}return out;}
function pdfAddRenderedPage(doc,data,title,pageLabel){doc.addPage();pdfHeader(doc,title);doc.setFont("helvetica","bold");doc.setFontSize(10);doc.setTextColor(24,111,122);doc.text(pageLabel,12,34);const props=doc.getImageProperties(data),maxW=186,maxH=244,ratio=Math.min(maxW/props.width,maxH/props.height),w=props.width*ratio,h=props.height*ratio;doc.addImage(data,"JPEG",12+(186-w)/2,39,w,h,undefined,"FAST");}
function htmlToPlainText(html){const d=document.createElement("div");d.innerHTML=html||"";return (d.innerText||d.textContent||"").replace(/\n{3,}/g,"\n\n").trim();}
async function pdfAddWordDocument(doc,file,title,label){doc.addPage();pdfHeader(doc,title);doc.setFont("helvetica","bold");doc.setFontSize(11);doc.setTextColor(24,111,122);doc.text(label,12,34);doc.setFillColor(236,244,255);doc.setDrawColor(95,145,210);doc.roundedRect(12,39,186,18,2,2,"FD");doc.setFontSize(13);doc.setTextColor(35,90,160);doc.text("WORD",18,50);doc.setFontSize(8);doc.setTextColor(23,32,51);doc.text(file.name,42,49);let body="";if(ext(file.name)==="docx")body=htmlToPlainText(await wordHtml(file));if(!body){doc.setFontSize(8.5);doc.setTextColor(90,100,115);doc.text("Documento Word cargado. El formato legado .doc se representa en el expediente por su ficha y nombre de archivo.",12,66,{maxWidth:186});return}doc.setFont("helvetica","normal");doc.setFontSize(8);doc.setTextColor(23,32,51);const lines=doc.splitTextToSize(body,184);let y=65;for(let i=0;i<lines.length;i++){if(y>282){doc.addPage();pdfHeader(doc,title);doc.setFont("helvetica","normal");doc.setFontSize(8);doc.setTextColor(23,32,51);y=34}doc.text(lines[i],13,y);y+=3.6}}
async function pdfAddUploadedDocument(doc,file,title,label){if(!file)return;if(isImage(file)){const data=await fileDataUrl(file);pdfAddRenderedPage(doc,data,title,label);return}if(isPdf(file)){try{const pages=await renderSourcePdf(file);if(pages.length){for(let i=0;i<pages.length;i++)pdfAddRenderedPage(doc,pages[i],title,label+" · página "+(i+1));return}}catch(e){}doc.addPage();pdfHeader(doc,title);doc.setFontSize(10);doc.text(label+": "+file.name,12,38);return}if(isWord(file)){await pdfAddWordDocument(doc,file,title,label);return}doc.addPage();pdfHeader(doc,title);doc.setFontSize(10);doc.text(label+": "+file.name,12,38);doc.setFontSize(8);doc.setTextColor(100,110,120);doc.text("Documento adjunto. Este formato se identifica por nombre dentro del expediente.",12,46);}
function pdfFooters(doc){const total=doc.getNumberOfPages();for(let i=1;i<=total;i++){doc.setPage(i);pdfFooterOne(doc,i,total)}}
function stage1PdfStatus(){return stage1Decision?.status?String(stage1Decision.status).toUpperCase():"PENDING";}
async function persistPdf(kind,doc){if(!currentCaseId)return;try{const blob=doc.output("blob");await fetch("/api/cases/"+encodeURIComponent(currentCaseId)+"/pdf/"+kind,{method:"PUT",headers:{"content-type":"application/pdf"},body:blob})}catch{}}
async function downloadStage1Pdf(onlyPersist=false){requirePdfLibraries();const p=sentPayload||buildStage1Payload(),b=p.datos_basicos||{},c=p.informacion_complementaria||{},s=p.solicitud||{},doc=new window.jspdf.jsPDF({unit:"mm",format:"a4"}),title="Expediente de precalificación de crédito - Paso 1";let y=pdfHeader(doc,title);y=await pdfProductSummary(doc,s,y);y=pdfCompactSection(doc,"PASO 1 - DATOS BÁSICOS",[["Nombres y apellidos",b.nombre_completo],["DPI",b.numero_dpi],["NIT",b.nit],["Fecha de nacimiento",b.fecha_nacimiento],["Celular",b.numero_celular],["Estado civil",b.estado_civil],["Cónyuge",b.nombre_conyuge],["Género",b.genero]],y);y=pdfCompactSection(doc,"SOLICITUD",[["Producto de interés",b.producto_interes],["Producto solicitado",s.producto_solicitado],["Productos / bodegas",Array.isArray(s.productos)?s.productos.map(p=>p.cantidad+'× '+p.nombre+' ('+p.tipo+')'+(p.bodega?' · '+p.bodega:'')+' · Unitario '+pdfMoney(p.precio_unitario)+' · Subtotal '+pdfMoney(Number(p.cantidad||1)*Number(p.precio_unitario||0))).join(' | '):'Producto único'],["Total precios base / venta",pdfMoney(s.total_venta_productos??s.producto_precio_catalogo)],["Monto total solicitado",pdfMoney(s.monto_total_solicitado)],["Enganche precalificación 5%",pdfMoney(s.enganche_precalificacion)],["Cuota estimada seleccionada",s.cuota_estimada_seleccion||"No seleccionada"],["Cuotas estimadas",Array.isArray(s.cuotas_estimadas)?s.cuotas_estimadas.map(x=>x.months+"m "+pdfMoney(x.payment)).join(" · "):"No calculadas"],["Ingreso promedio mensual",pdfMoney(c.ingreso_promedio_mensual)]],y);y=pdfCompactSection(doc,"INFORMACIÓN COMPLEMENTARIA",[["Fuente de ingresos",c.fuente_ingresos],["Origen de ingresos",c.origen_ingresos],["Subtipo de ingreso",c.subtipo_ingreso],["Nacionalidad",c.tipo_nacionalidad],["Tipo de vivienda",c.tipo_vivienda],["Departamento",c.departamento],["Municipio",c.municipio],["Poblado",c.poblado||"No indicado"],["Zona",c.zona||"No indicada"],["Cobertura BDA",c.cobertura_bda?.label||"No evaluada"],["Regla BDA",c.cobertura_bda?.detail||"Sin detalle"],["Nivel de educación",c.nivel_educacion]],y);y=pdfCompactSection(doc,"RESULTADO / CONTROL",[["Estado",stage1PdfStatus()],["Solicitud",requestId||"No asignada"]],y);await pdfAddDpiPage(doc,title);pdfFooters(doc);await persistPdf("stage1",doc);if(!onlyPersist)doc.save(pdfClientName(b.nombre_completo)+".pdf");}
function validateStage2ForPdf(){if(!sentPayload)return"Primero completa el Paso 1.";const s2=buildStage2Payload(),g=stage2Group(),d=s2.domicilio||{},dig=s2.digitacion||{};if(!d.direccion_completa)return"Hace falta la dirección completa.";if(g==="company"){for(const k of ["nombre_empresa","direccion_empresa","telefono_empresa","antiguedad"])if(!dig[k])return"Completa todos los datos de empresa/institución."}else{for(const k of ["giro_oficio","direccion_empresa","telefono_empresa","antiguedad"])if(!dig[k])return"Completa todos los datos de la actividad/oficio."}const refErr=validateRefs(s2);if(refErr)return refErr;if(!q("#stage2Verified").checked)return"Marca la confirmación de revisión antes de generar el PDF.";return null;}
async function downloadFinalPdf(onlyPersist=false){const err=validateStage2ForPdf();if(err){alert(err);return}requirePdfLibraries();const s1=sentPayload,s2=buildStage2Payload(),b=s1.datos_basicos||{},c=s1.informacion_complementaria||{},s=s1.solicitud||{},d=s2.domicilio||{},dig=s2.digitacion||{},doc=new window.jspdf.jsPDF({unit:"mm",format:"a4"}),title="Expediente completo de crédito";let y=pdfHeader(doc,title);y=pdfCompactSection(doc,"PASO 1 - PRECALIFICACIÓN",[["Nombres y apellidos",b.nombre_completo],["DPI",b.numero_dpi],["NIT",b.nit],["Fecha nacimiento",b.fecha_nacimiento],["Celular",b.numero_celular],["Estado civil",b.estado_civil],["Cónyuge",b.nombre_conyuge],["Género",b.genero],["Producto solicitado",s.producto_solicitado],["Productos / bodegas",Array.isArray(s.productos)?s.productos.map(p=>p.cantidad+'× '+p.nombre+' ('+p.tipo+')'+(p.bodega?' · '+p.bodega:'')+' · Unitario '+pdfMoney(p.precio_unitario)+' · Subtotal '+pdfMoney(Number(p.cantidad||1)*Number(p.precio_unitario||0))).join(' | '):'Producto único'],["Total precios base / venta",pdfMoney(s.total_venta_productos??s.producto_precio_catalogo)],["Monto solicitado",pdfMoney(s.monto_total_solicitado)],["Enganche precalificación 5%",pdfMoney(s.enganche_precalificacion)],["Cuotas estimadas",Array.isArray(s.cuotas_estimadas)?s.cuotas_estimadas.map(x=>x.months+"m "+pdfMoney(x.payment)).join(" · "):"No calculadas"],["Ingreso promedio",pdfMoney(c.ingreso_promedio_mensual)],["Vivienda",c.tipo_vivienda],["Ingresos",pdfValue(c.fuente_ingresos)+" / "+pdfValue(c.origen_ingresos)+" / "+pdfValue(c.subtipo_ingreso)],["Departamento",c.departamento],["Municipio",c.municipio],["Poblado",c.poblado||"No indicado"],["Zona",c.zona||"No indicada"],["Cobertura BDA",c.cobertura_bda?.label||"No evaluada"],["Regla BDA",c.cobertura_bda?.detail||"Sin detalle"],["Educación",c.nivel_educacion]],y);y=pdfCompactSection(doc,"PASO 2 - DOMICILIO",[["Dirección completa",d.direccion_completa]],y);const workFields=stage2Group()==="company"?[["Empresa / institución",dig.nombre_empresa],["Dirección",dig.direccion_empresa],["Teléfono",dig.telefono_empresa],["Antigüedad",dig.antiguedad]]:[["Giro / actividad / oficio",dig.giro_oficio],["Dirección de actividad",dig.direccion_empresa],["Teléfono de actividad",dig.telefono_empresa],["Antigüedad",dig.antiguedad]];y=pdfCompactSection(doc,"PASO 2 - ACTIVIDAD / INGRESOS",workFields,y);const refs=s2.referencias||[];for(let i=0;i<3;i++){const r=refs[i]||{};y=pdfCompactSection(doc,"REFERENCIA "+(i+1),[["Nombre completo",r.nombre_completo],["Parentesco",r.parentesco],["Celular",r.celular],["Mayor de edad","SI"],["Vive con el cliente","NO"],["Confirma domicilio/datos laborales","SI"],["Localizable","SI"]],y)}await pdfAddDpiPage(doc,title);await pdfAddUploadedDocument(doc,preparedUploads.stage2Selfie[0],title,"Selfie del cliente sosteniendo DPI");for(let i=0;i<preparedUploads.stage2Utility.length;i++)await pdfAddUploadedDocument(doc,preparedUploads.stage2Utility[i],title,"Documento de domicilio "+(i+1));if(stage2Policy().required)for(let i=0;i<preparedUploads.stage2Income.length;i++)await pdfAddUploadedDocument(doc,preparedUploads.stage2Income[i],title,"Sustento de ingresos "+(i+1));pdfFooters(doc);await persistPdf("final",doc);finalPayloadCache={workflow:{initial_validation:{result:"approved_by_admin",request_id:requestId},reviewed_by_user:true,submitted_at:new Date().toISOString()},stage1:s1,stage2:s2};if(!onlyPersist)doc.save(pdfClientName(b.nombre_completo)+".pdf");}
let documentOcrBusy=false;
async function localDocumentOcr(files){
  if(!window.Tesseract)throw new Error("Tesseract no disponible.");let worker,expired=false,timer;
  const job=async()=>{worker=await Tesseract.createWorker("spa",1);if(expired){await worker.terminate();throw new Error("Tiempo OCR agotado.")}const parts=[];for(const f of files.slice(0,5)){if(expired)break;let input=f;if(f.type==="application/pdf"||String(f.name).toLowerCase().endsWith(".pdf")){if(!window.pdfjsLib)continue;pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";const pdf=await pdfjsLib.getDocument({data:new Uint8Array(await f.arrayBuffer())}).promise;try{const page=await pdf.getPage(1),viewport=page.getViewport({scale:1.5}),canvas=document.createElement("canvas");canvas.width=viewport.width;canvas.height=viewport.height;await page.render({canvasContext:canvas.getContext("2d"),viewport}).promise;input=canvas;const result=await worker.recognize(input);parts.push(f.name+" (página 1): "+String(result.data.text||""));}finally{await pdf.destroy()}continue}if(!String(f.type).startsWith("image/"))continue;const result=await worker.recognize(input);parts.push(f.name+": "+String(result.data.text||""))}return parts.join(" | ").slice(0,16000)};
  try{return await Promise.race([job(),new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;reject(new Error("Tiempo OCR agotado."))},45000)})])}finally{clearTimeout(timer);if(worker&&!expired)await worker.terminate().catch(()=>{});else if(worker)worker.terminate().catch(()=>{})}
}
async function showLocalOcr(files,target,stage){const box=q(target),caseId=currentCaseId,signature=stage===1?[...preparedUploads.dpiFront,...preparedUploads.dpiBack].map(f=>f.name+":"+f.size+":"+f.lastModified).join("|"):stage2Signature();const stillCurrent=()=>currentCaseId===caseId&&(stage===1?[...preparedUploads.dpiFront,...preparedUploads.dpiBack].map(f=>f.name+":"+f.size+":"+f.lastModified).join("|"):stage2Signature())===signature;if(!box)return;box.innerHTML='<div class="notice warning">OpenAI no está disponible. El formulario está habilitado. Intentando Tesseract en este equipo…</div>';try{const text=await localDocumentOcr(files);if(!stillCurrent())return;if(!text.trim())throw new Error("No se detectó texto");box.innerHTML='<div class="notice warning">Tesseract obtuvo texto de referencia. Confirma visualmente los documentos y completa los campos manualmente.</div><details><summary>Texto detectado (no verificado)</summary><pre style="white-space:pre-wrap;max-height:260px;overflow:auto">'+esc(text)+'</pre></details>';if(stage===1){const matches=[...new Set((text.match(/(?:^|[^0-9])(?:[0-9]{4}[ ]+[0-9]{5}[ ]+[0-9]{4}|[0-9]{13})(?![0-9])/g)||[]).map(x=>x.replace(/[^0-9]/g,"")))];const el=q('[name="datos_basicos.numero_dpi"]');if(matches.length===1&&el&&!el.value){el.value=matches[0];updateStage1ValidationUI()}}}catch(e){if(!stillCurrent())return;box.innerHTML='<div class="notice warning">Tesseract no pudo completar la lectura. Continúa manualmente con los documentos originales.</div>'}}
async function analyzeStage1(manual=false){if(documentOcrBusy||q("#analyzeBtn").disabled)return;documentOcrBusy=true;q("#stage1ManualBtn").disabled=true;const b=q("#analyzeBtn");b.disabled=true;b.innerHTML='<span class="spinner"></span> Leyendo los datos del DPI...';q("#extractMsg").innerHTML="";try{const fd=new FormData();fd.append("dpi_front",preparedUploads.dpiFront[0],preparedUploads.dpiFront[0].name);fd.append("dpi_back",preparedUploads.dpiBack[0],preparedUploads.dpiBack[0].name);if(manual)fd.append("extraction_mode","manual");const r=await fetch("/api/stage1/extract",{method:"POST",body:fd}),raw=await r.text();let data;try{data=JSON.parse(raw)}catch{throw new Error("El servidor devolvió una respuesta no válida: "+raw.slice(0,250))}if(!r.ok||!data.ok)throw new Error(data.error||"No se pudieron leer los datos del DPI.");extracted=data.extraction;q("#formCard").classList.remove("hidden");applyExtraction(extracted.fields,q("#preForm"));q('[name="datos_basicos.producto_interes"]').value="CCO ELECTRO";q('[name="datos_basicos.dpi_foto"]').value=preparedUploads.dpiFront[0]?.name||"";q('[name="informacion_complementaria.tipo_nacionalidad"]').value="GUATEMALA";const fallback=data.meta?.extraction_mode!==undefined&&data.meta.extraction_mode!=="openai";const dq=extracted.dpi_quality,problems=fallback||!dq?.anverso_legible||!dq?.reverso_legible||dq?.vigencia==="vencido";q("#qualityBadge").className="badge "+(problems?"warn":"ok");q("#qualityBadge").textContent=fallback?"Revisión manual":problems?"Revisar DPI":"DPI verificado";q("#qualityBox").innerHTML='<div class="notice '+(problems?'warning':'success')+'"><strong>Revisión del DPI</strong><br>Anverso legible: '+(dq?.anverso_legible?'Sí':'No')+' · Reverso legible: '+(dq?.reverso_legible?'Sí':'No')+' · Vigencia: '+esc(dq?.vigencia||'no_determinado')+'</div>';q("#extractMsg").innerHTML='<div class="notice success"><strong>¡Listo!</strong> Revisa los datos y completa lo que falte.</div>';updateStage1ValidationUI();setProgress(2);q("#formCard").scrollIntoView({behavior:"smooth"});if(fallback){q("#qualityBox").innerHTML='<div class="notice warning">Sin validación automática. Revisa ambos lados del DPI.</div>';if(manual)q("#extractMsg").innerHTML='<div class="notice warning">Captura manual habilitada.</div>';else await showLocalOcr([preparedUploads.dpiFront[0],preparedUploads.dpiBack[0]],"#extractMsg",1)}}catch(e){q("#extractMsg").innerHTML='<div class="notice bad">'+esc(e.message)+' · Puedes elegir Completar manualmente.</div>';if(manual&&preparedUploads.dpiFront.length===1&&preparedUploads.dpiBack.length===1){q("#formCard").classList.remove("hidden");q("#qualityBadge").textContent="Revisión manual";q("#qualityBox").innerHTML='<div class="notice warning">Revisa los documentos; el envío comprobará los archivos y permisos.</div>';q('[name="datos_basicos.producto_interes"]').value="CCO ELECTRO";q('[name="datos_basicos.dpi_foto"]').value=preparedUploads.dpiFront[0]?.name||"";q('[name="informacion_complementaria.tipo_nacionalidad"]').value="GUATEMALA";updateStage1ValidationUI();setProgress(2)}}finally{documentOcrBusy=false;b.textContent="Leer datos del DPI";updateButtons()}}
q("#analyzeBtn").addEventListener("click",()=>analyzeStage1());q("#stage1ManualBtn").addEventListener("click",()=>analyzeStage1(true));
q("#showJsonBtn").addEventListener("click",()=>{q("#jsonPreview").textContent=JSON.stringify(buildStage1Payload(),null,2);q("#jsonPreview").classList.toggle("hidden")});
q("#preForm").addEventListener("submit",async e=>{e.preventDefault();await checkCoverageNow();const p=buildStage1Payload(),b=p.datos_basicos||{},c=p.informacion_complementaria||{},s=p.solicitud||{};for(const [k,l] of [["nombre_completo","Nombre completo"],["numero_dpi","Número de DPI"],["fecha_nacimiento","Fecha de nacimiento"],["nit","NIT"],["numero_celular","Celular"],["estado_civil","Estado civil"],["genero","Género"]])if(!b[k]){q("#submitMsg").innerHTML='<div class="notice bad">Hace falta: '+esc(l)+'.</div>';return}if(!validPhone(b.numero_celular)){q("#submitMsg").innerHTML='<div class="notice bad">El celular del cliente debe tener exactamente 8 dígitos.</div>';return}if(b.estado_civil==="CASADO"&&!b.nombre_conyuge){q("#submitMsg").innerHTML='<div class="notice bad">Ingresa el nombre del cónyuge.</div>';return}if(!s.producto_solicitado||!s.producto_sku){q("#submitMsg").innerHTML='<div class="notice bad">Selecciona al menos un producto Combo, Individual o FCB.</div>';return}if(selectedProducts.some(x=>x.fuente==="FCB"&&!(Number(x.precio_unitario)>0))){q("#submitMsg").innerHTML='<div class="notice bad">Indica el precio de venta de cada artículo FCB para calcular el total.</div>';return}if(!(Number(s.monto_total_solicitado)>0)){q("#submitMsg").innerHTML='<div class="notice bad">Ingresa un monto solicitado válido.</div>';return}if(!(Number(c.ingreso_promedio_mensual)>0)){q("#submitMsg").innerHTML='<div class="notice bad">Ingresa el ingreso promedio mensual del cliente.</div>';return}for(const [k,l] of [["fuente_ingresos","Fuente de ingresos"],["origen_ingresos","Origen de ingresos"],["subtipo_ingreso","Subtipo de ingreso"],["tipo_vivienda","Tipo de vivienda"],["departamento","Departamento"],["municipio","Municipio"],["nivel_educacion","Nivel de educación"]])if(!c[k]){q("#submitMsg").innerHTML='<div class="notice bad">Hace falta: '+esc(l)+'.</div>';return}if(!q("#verified").checked){q("#submitMsg").innerHTML='<div class="notice warning">Marca la casilla de confirmación.</div>';return}if(currentPermissions?.requirement&&!String(q("#stage1SellerReply")?.value||"").trim()){q("#submitMsg").innerHTML='<div class="notice warning">Responde al administrador qué información corregiste o aclaraste.</div>';return}sentPayload=p;const btn=q("#submitBtn");btn.disabled=true;btn.textContent="Enviando...";try{const fd=new FormData();fd.append("payload_json",JSON.stringify(p));if(preparedUploads.dpiFront[0])fd.append("dpi_front",preparedUploads.dpiFront[0],preparedUploads.dpiFront[0].name);if(preparedUploads.dpiBack[0])fd.append("dpi_back",preparedUploads.dpiBack[0],preparedUploads.dpiBack[0].name);const r=await fetch("/api/stage1/submit",{method:"POST",body:fd}),data=await r.json();if(!r.ok||!data.ok)throw new Error(data.error||"No se pudo enviar el Paso 1.");requestId=data.result.request_id;currentCaseId=data.result.case_id||currentCaseId;sentPayload=data.result.stage1_data||p;fillForm(q("#preForm"),sentPayload);syncProductUiFromForm();stage1Decision={status:data.result.status||"pending",message:data.result.message||""};downloadStage1Pdf(true).catch(e=>console.warn("No se pudo persistir PDF Paso 1",e));q("#stage1PdfBtn").disabled=false;q("#stage1PdfBtn2").disabled=false;q("#stage1PdfBtnForm").disabled=false;q("#stage1PdfHint").textContent="PDF del Paso 1 listo para descargar.";clearDraft(false);currentPermissions={...currentPermissions,edit_stage1:false,requirement:""};if(currentRecordState){currentRecordState.stage1=currentRecordState.stage1||{};currentRecordState.stage1.control={...(currentRecordState.stage1.control||{}),estado:data.result.estado||"SUBIDA"}}showStage1Submitted(currentRecordState||{},data.result.estado||"SUBIDA");q("#decisionCard").scrollIntoView({behavior:"smooth"})}catch(err){q("#submitMsg").innerHTML='<div class="notice bad">'+esc(err.message)+'</div>'}finally{btn.disabled=false;btn.textContent=(!adminMode&&currentPermissions?.requirement)?"Ratificar datos":"Enviar solicitud del paso 1"}});
q("#stage1PdfBtn").addEventListener("click",()=>downloadStage1Pdf().catch(e=>alert(e.message)));q("#stage1PdfBtn2").addEventListener("click",()=>downloadStage1Pdf().catch(e=>alert(e.message)));q("#stage1PdfBtnForm").addEventListener("click",()=>downloadStage1Pdf().catch(e=>alert(e.message)));q("#finalPdfBtn").addEventListener("click",()=>downloadFinalPdf().catch(e=>alert(e.message)));q("#finalPdfBtnTop").addEventListener("click",()=>downloadFinalPdf().catch(e=>alert(e.message)));
async function analyzeStage2(manual=false){if(documentOcrBusy||q("#stage2AnalyzeBtn").disabled)return;documentOcrBusy=true;q("#stage2ManualBtn").disabled=true;showGlobalSendProgress("Leyendo documentos con IA…");const btn=q("#stage2AnalyzeBtn");btn.disabled=true;btn.innerHTML='<span class="spinner"></span> Leyendo documentos...';q("#stage2ExtractMsg").innerHTML="";try{const fd=new FormData();fd.append("selfie",preparedUploads.stage2Selfie[0],preparedUploads.stage2Selfie[0].name);preparedUploads.stage2Utility.forEach(f=>fd.append("utility_files",f,f.name));preparedUploads.stage2Income.forEach(f=>fd.append("income_files",f,f.name));fd.append("stage1_json",JSON.stringify(sentPayload));fd.append("case_id",currentCaseId||"");if(manual)fd.append("extraction_mode","manual");const r=await fetch("/api/stage2/extract",{method:"POST",body:fd}),raw=await r.text();let data;try{data=JSON.parse(raw)}catch{throw new Error("Respuesta no válida: "+raw.slice(0,250))}if(!r.ok||!data.ok)throw new Error(data.error||"No se pudieron analizar los documentos.");stage2Extraction=data.extraction;const fallback=data.meta?.extraction_mode!==undefined&&data.meta.extraction_mode!=="openai";if(currentRecordState&&data.documents)currentRecordState.stage2_documents=data.documents;q("#stage2FormCard").classList.remove("hidden");applyExtraction(stage2Extraction.fields,q("#stage2Form"));const g=stage2Group();if(g==="activity"){const d=q('[name="digitacion.direccion_empresa"]'),t=q('[name="digitacion.telefono_empresa"]');if(!d.value)d.value=q('[name="domicilio.direccion_completa"]')?.value||"";if(!t.value)t.value=sentPayload?.datos_basicos?.numero_celular||""}const sc=stage2Extraction.selfie_check,dc=stage2Extraction.domicile_consistency,ic=stage2Extraction.income_consistency;const problem=!sc?.persona_visible||!sc?.dpi_visible_junto_al_rostro||sc?.texto_dpi_comparable==="no_coincide"||dc?.status==="possible_conflict"||ic?.status==="possible_conflict";q("#stage2QualityBadge").className="badge "+(problem?"warn":"ok");q("#stage2QualityBadge").textContent=fallback?"Revisión manual":problem?"Revisar":"Documentos revisados";q("#stage2QualityBox").innerHTML='<div class="notice '+(problem?'warning':'success')+'"><strong>Revisión automática</strong><br>Selfie con DPI: '+(sc?.dpi_visible_junto_al_rostro?'Correcta':'Revisar')+' · Domicilio: '+esc(dc?.status||'insufficient')+' · Ingresos: '+esc(ic?.status||'not_applicable')+'</div>';stage2AnalyzedSignature=stage2Signature();q("#stage2ExtractMsg").innerHTML='<div class="notice success"><strong>Documentos leídos.</strong> Revisa y completa únicamente lo que falte. Si cambias un archivo, podrás analizarlos de nuevo.</div>';updateStage2ValidationUI();q("#stage2FormCard").scrollIntoView({behavior:"smooth"});if(fallback){q("#stage2QualityBox").innerHTML='<div class="notice warning">Documentos guardados. Selfie, domicilio e ingresos requieren revisión humana.</div>';hideGlobalSendProgress(true);if(manual)q("#stage2ExtractMsg").innerHTML='<div class="notice warning">Captura manual habilitada; documentos guardados.</div>';else await showLocalOcr([...preparedUploads.stage2Utility,...preparedUploads.stage2Income],"#stage2ExtractMsg",2)}}catch(e){q("#stage2ExtractMsg").innerHTML='<div class="notice bad">'+esc(e.message)+' · Si falló la lectura, prueba Completar manualmente. Los documentos deben guardarse antes de enviar.</div>'}finally{documentOcrBusy=false;btn.textContent="Leer documentos y completar datos";updateButtons();hideGlobalSendProgress(true)}}
q("#stage2AnalyzeBtn").addEventListener("click",()=>analyzeStage2());q("#stage2ManualBtn").addEventListener("click",()=>analyzeStage2(true));
q("#stage2JsonBtn").addEventListener("click",()=>{const final={stage1:sentPayload,stage2:buildStage2Payload()};q("#stage2JsonPreview").textContent=JSON.stringify(final,null,2);q("#stage2JsonPreview").classList.toggle("hidden")});
q("#stage2Form").addEventListener("submit",async e=>{e.preventDefault();const s2=buildStage2Payload(),g=stage2Group(),d=s2.domicilio||{},dig=s2.digitacion||{};if(!d.direccion_completa){q("#finalMsg").innerHTML='<div class="notice bad">Hace falta la dirección completa.</div>';return}if(g==="company"){for(const [k,l] of [["nombre_empresa","nombre de empresa/institución"],["direccion_empresa","dirección"],["telefono_empresa","teléfono"],["antiguedad","antigüedad"]])if(!dig[k]){q("#finalMsg").innerHTML='<div class="notice bad">Hace falta '+l+'.</div>';return}}else{for(const [k,l] of [["giro_oficio","giro/actividad/oficio"],["direccion_empresa","dirección de actividad"],["telefono_empresa","teléfono"],["antiguedad","antigüedad"]])if(!dig[k]){q("#finalMsg").innerHTML='<div class="notice bad">Hace falta '+l+'.</div>';return}}if(s2.digitacion?.telefono_empresa&&!validPhone(s2.digitacion.telefono_empresa)){q("#finalMsg").innerHTML='<div class="notice bad">El teléfono de empresa/actividad debe tener exactamente 8 dígitos.</div>';return}const refErr=validateRefs(s2);if(refErr){q("#finalMsg").innerHTML='<div class="notice bad">'+esc(refErr)+'</div>';return}if(!q("#stage2Verified").checked){q("#finalMsg").innerHTML='<div class="notice warning">Marca la confirmación antes de enviar.</div>';return}if(currentPermissions?.requirement&&!String(q("#stage2SellerReply")?.value||"").trim()){q("#finalMsg").innerHTML='<div class="notice warning">Responde al administrador qué información corregiste o aclaraste.</div>';return}const finalPayload={workflow:{initial_validation:{result:"approved_by_admin",request_id:requestId},reviewed_by_user:true,submitted_at:new Date().toISOString()},stage1:sentPayload,stage2:s2};finalPayloadCache=finalPayload;const btn=q("#finalSubmitBtn");btn.disabled=true;btn.textContent="Enviando expediente...";try{const r=await fetch("/api/final/submit",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(finalPayload)}),data=await r.json();if(!r.ok||!data.ok)throw new Error(data.error||"No se pudo enviar el expediente.");q("#finalPdfBtn").disabled=false;q("#finalPdfBtnTop").disabled=false;q("#finalPdfHint").textContent="Generando y guardando expediente completo…";let pdfSaved=true;try{await downloadFinalPdf(true);q("#finalPdfHint").textContent="Expediente completo listo para descargar."}catch(pdfErr){pdfSaved=false;q("#finalPdfHint").textContent="El Paso 2 fue enviado, pero el PDF no pudo guardarse: "+(pdfErr?.message||"error desconocido")}clearDraft();currentPermissions={...currentPermissions,edit_stage2:false,start_stage2:false,requirement:""};showStage2Submitted(currentRecordState||{});if(!pdfSaved)q("#finalResultBody").insertAdjacentHTML("beforeend",'<div class="notice warning">El expediente fue enviado correctamente, pero el PDF completo debe regenerarse desde Administración.</div>')}catch(err){q("#finalMsg").innerHTML='<div class="notice bad">'+esc(err.message)+'</div>'}finally{btn.disabled=false;btn.textContent=(!adminMode&&currentPermissions?.requirement)?"Ratificar datos":"Enviar expediente completo"}});

async function loadExamples(){try{const r=await fetch("/api/examples",{cache:"no-store"}),d=await r.json();if(!r.ok||!d.ok)return;const map={selfie_dpi:"exampleSelfieLink",recibo_domicilio:"exampleUtilityLink",firma_huella:"exampleSignatureLink",entrega_producto:"exampleDeliveryLink"};for(const [type,id] of Object.entries(map)){const a=q("#"+id);if(a&&d.examples?.[type]){a.href="/api/examples/"+encodeURIComponent(type);a.classList.remove("hidden")}}}catch{}}
function numericLikeOcrToken(v){
  let t=String(v||"").trim().toUpperCase().replace(/[Q$]/g,"").replace(/,/g,"");
  if(!t||!/^[0-9OILSB|.\s]+$/.test(t))return null;
  t=t.replace(/O/g,"0").replace(/[IL|]/g,"1").replace(/S/g,"5").replace(/B/g,"8").replace(/\s/g,"").replace(/[^0-9.]/g,"");
  if(!t||!/^\d+(?:\.\d+)?$/.test(t))return null;
  const n=Number(t);return Number.isFinite(n)?n:null;
}
function ocrNumber(v){return numericLikeOcrToken(v)}
function parseMoneyOcr(v){const n=numericLikeOcrToken(String(v||"").replace(/Q/gi,""));return n===null?null:Number(n.toFixed(2))}
function normalizeOcrLabel(v){return String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/0/g,"O").replace(/1/g,"I").replace(/[^A-Z]/g,"")}
function ocrWordsFromResult(ret){
  const data=ret?.data||{},out=[];
  const add=w=>{if(!w||typeof w!=="object")return;const b=w.bbox||{};out.push({text:String(w.text||""),bbox:{x0:Number(b.x0||0),y0:Number(b.y0||0),x1:Number(b.x1||0),y1:Number(b.y1||0)}})};
  if(Array.isArray(data.words))data.words.forEach(add);
  if(Array.isArray(data.blocks))for(const block of data.blocks||[])for(const par of block?.paragraphs||[])for(const line of par?.lines||[])for(const word of line?.words||[])add(word);
  const seen=new Set();return out.filter(w=>{const k=[w.text,w.bbox.x0,w.bbox.y0,w.bbox.x1,w.bbox.y1].join("|");if(seen.has(k))return false;seen.add(k);return true})
}
function bankApprovalFromOcrText(text){
  const raw=String(text||"");const norm=raw.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase();
  const pick=(re)=>{const m=norm.match(re);return m?String(m[1]||"").trim():""};
  const auth=pick(/NUMERO\s+DE\s+AUTORIZA(?:CI|C1)[O06]N\s*:?\s*([0-9OIL]{8,22})/).replace(/[O]/g,"0").replace(/[IL]/g,"1").replace(/\D/g,"");
  const amount=parseMoneyOcr(pick(/CUPO\s+AUTORIZADO\s*:?\s*Q?\.?\s*([0-9OILSB.,]+)/));
  const down=parseMoneyOcr(pick(/ENGANCHE\s*:?\s*Q?\.?\s*([0-9OILSB.,]+)/));
  const termToken=pick(/P[L1I]A[Z2]O[^0-9OILSB]{0,35}([0-9OILSB]{1,2})/);
  const termVal=numericLikeOcrToken(termToken);const term=termVal!==null&&termVal>=1&&termVal<=60?Number(termVal):null;
  const payment=parseMoneyOcr(pick(/CUOTA\s*:?\s*Q?\.?\s*([0-9OILSB.,]+)/));
  const dateRaw=pick(/\b([0-3]?[0-9]\/[01]?[0-9]\/20[0-9]{2})\b/);let response_date="";
  if(dateRaw){const a=dateRaw.split("/");response_date=a.length===3?(a[2]+"-"+String(a[1]).padStart(2,"0")+"-"+String(a[0]).padStart(2,"0")):""}
  return {authorization_number:auth,approved_amount:amount,down_payment:down,term_months:term,monthly_payment:payment,response_date,raw_text:raw};
}
function bankApprovalFromOcrResult(ret){
  const v=bankApprovalFromOcrText(ret?.data?.text||"");
  if(!v.term_months){
    const words=ocrWordsFromResult(ret);const labels=words.filter(w=>normalizeOcrLabel(w.text).includes("PLAZO"));
    for(const label of labels){const ly=(label.bbox.y0+label.bbox.y1)/2,lx=label.bbox.x1;let best=null,bestScore=1e9;for(const w of words){const n=numericLikeOcrToken(w.text);if(n===null||!Number.isInteger(n)||n<1||n>60)continue;const wy=(w.bbox.y0+w.bbox.y1)/2,dx=w.bbox.x0-lx,dy=Math.abs(wy-ly);if(dx<-15||dx>700||dy>55)continue;const score=dy+Math.max(0,dx)*0.015;if(score<bestScore){bestScore=score;best=n}}if(best!==null){v.term_months=Number(best);break}}
  }
  return v;
}
function bankApprovalComplete(v){return Boolean(v&&String(v.approved_amount??"").trim()!==""&&String(v.down_payment??"").trim()!==""&&/^\d{8,22}$/.test(String(v.authorization_number||""))&&Number(v.approved_amount)>=0&&Number(v.down_payment)>=0&&Number(v.term_months)>0&&Number(v.monthly_payment)>0&&/^20\d{2}-\d{2}-\d{2}$/.test(String(v.response_date||"")))}
async function runBankApprovalOcr(file,progressEl,msgEl){if(!window.Tesseract)throw new Error("No se pudo cargar Tesseract OCR.");const worker=await Tesseract.createWorker("eng",1,{logger:m=>{if(msgEl&&m.status)msgEl.textContent="OCR: "+m.status+(m.progress?" · "+Math.round(m.progress*100)+"%":"");if(progressEl&&m.progress)progressEl.style.width=Math.max(2,Math.round(m.progress*100))+"%"}});try{await worker.setParameters({tessedit_pageseg_mode:"6",preserve_interword_spaces:"1"});const ret=await worker.recognize(file,{}, {text:true,blocks:true});return bankApprovalFromOcrResult(ret)}finally{await worker.terminate()}}
function bankApprovalPreviewHtml(v){if(!v)return'<div class="muted">Aún no se ha leído la imagen.</div>';const val=x=>x===null||x===undefined?"":String(x);return '<div class="notice warning"><strong>Revisa los datos detectados.</strong> Puedes corregir cualquier valor antes de guardar.</div><div class="bank-ocr-grid">'+
'<div class="field"><label>Número de autorización *</label><input id="bankOcrAuth" inputmode="numeric" value="'+esc(val(v.authorization_number))+'"></div>'+ 
'<div class="field"><label>Cupo autorizado *</label><input id="bankOcrAmount" type="number" min="0" step="0.01" value="'+esc(val(v.approved_amount))+'"></div>'+ 
'<div class="field"><label>Enganche *</label><input id="bankOcrDown" type="number" min="0" step="0.01" value="'+esc(val(v.down_payment))+'"></div>'+ 
'<div class="field"><label>Plazo (meses) *</label><input id="bankOcrTerm" type="number" min="1" max="60" step="1" value="'+esc(val(v.term_months))+'"></div>'+ 
'<div class="field"><label>Cuota *</label><input id="bankOcrPayment" type="number" min="0" step="0.01" value="'+esc(val(v.monthly_payment))+'"></div>'+ 
'<div class="field"><label>Fecha respuesta *</label><input id="bankOcrDate" type="date" value="'+esc(val(v.response_date))+'"></div></div>'}
function bankApprovalFromEditor(fallback){const v={...(fallback||{})};const read=(id)=>q("#"+id)?.value;v.authorization_number=String(read("bankOcrAuth")||"").replace(/\D/g,"");v.approved_amount=String(read("bankOcrAmount")??"").trim()===""?null:Number(read("bankOcrAmount"));v.down_payment=String(read("bankOcrDown")??"").trim()===""?null:Number(read("bankOcrDown"));v.term_months=Number(read("bankOcrTerm"));v.monthly_payment=Number(read("bankOcrPayment"));v.response_date=String(read("bankOcrDate")||"");return v}
function quotePairsFromOcr(ret){
  const words=ocrWordsFromResult(ret);const nums=words.map(w=>{const n=numericLikeOcrToken(w.text),b=w.bbox||{};return{n,text:String(w.text||""),x0:Number(b.x0||0),x1:Number(b.x1||0),y:(Number(b.y0||0)+Number(b.y1||0))/2,h:Math.max(1,Number(b.y1||0)-Number(b.y0||0))}}).filter(x=>x.n!==null);
  const terms=nums.filter(x=>Number.isInteger(x.n)&&x.n>=6&&x.n<=60),pays=nums.filter(x=>x.n>=50&&x.n<=100000);const out=[];
  for(const t of terms){let best=null,bestScore=1e9;for(const m of pays){if(m===t||m.x0<=t.x1+40)continue;const dy=Math.abs(m.y-t.y);if(dy>Math.max(45,t.h*3.2))continue;const score=dy+(m.x0-t.x1)*0.002;if(score<bestScore){bestScore=score;best=m}}if(best)out.push({term_months:Number(t.n),monthly_payment:Number(best.n.toFixed(2))})}
  const lines=String(ret?.data?.text||"").split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  for(const line of lines){let m=line.match(/\b([0-9OILSB]{1,2})\b[^0-9OILSB]{0,40}([0-9OILSB]{2,5}(?:[.,][0-9OILSB]{1,2})?)\b/i);if(m){const term=numericLikeOcrToken(m[1]),pay=parseMoneyOcr(m[2]);if(term!==null&&term>=6&&term<=60&&pay!==null&&pay>=50)out.push({term_months:Number(term),monthly_payment:Number(pay)})}
    m=line.match(/\b([0-9OILSB]{2,5}(?:[.,][0-9OILSB]{1,2})?)\b[^0-9OILSB]{0,40}([0-9OILSB]{1,2})\b/i);if(m){const pay=parseMoneyOcr(m[1]),term=numericLikeOcrToken(m[2]);if(term!==null&&term>=6&&term<=60&&pay!==null&&pay>=50)out.push({term_months:Number(term),monthly_payment:Number(pay)})}}
  const byTerm=new Map();for(const x of out){if(!byTerm.has(x.term_months))byTerm.set(x.term_months,x)}return [...byTerm.values()].sort((a,b)=>b.term_months-a.term_months)
}
async function runQuotesOcr(files,progressEl,msgEl){if(!window.Tesseract)throw new Error("No se pudo cargar Tesseract OCR.");const all=[];let current=0;const worker=await Tesseract.createWorker("eng",1,{logger:m=>{if(m.status&&msgEl)msgEl.textContent="OCR: "+m.status+(m.progress?" · "+Math.round(m.progress*100)+"%":"");if(progressEl&&m.progress)progressEl.style.width=Math.max(2,Math.round(((current+m.progress)/files.length)*100))+"%"}});try{for(current=0;current<files.length;current++){await worker.setParameters({tessedit_pageseg_mode:"6",preserve_interword_spaces:"1"});let ret=await worker.recognize(files[current],{}, {text:true,blocks:true});let pairs=quotePairsFromOcr(ret);const visibleAmounts=(String(ret?.data?.text||"").match(/\b\d{2,5}[.,]\d{2}\b/g)||[]).length;if(visibleAmounts&&pairs.length<Math.min(10,visibleAmounts)){await worker.setParameters({tessedit_pageseg_mode:"11",preserve_interword_spaces:"1"});const ret2=await worker.recognize(files[current],{}, {text:true,blocks:true});pairs=[...pairs,...quotePairsFromOcr(ret2)]}all.push(...pairs)}}finally{await worker.terminate()}const byTerm=new Map();for(const x of all){if(!byTerm.has(x.term_months))byTerm.set(x.term_months,x)}return [...byTerm.values()].sort((a,b)=>b.term_months-a.term_months)}
function quoteEvidenceFilesForOcr(){return [...(q("#quoteEvidenceFiles")?.files||[])]}
function quoteRowsHtml(options){const arr=options?.length?options:[{term_months:"",monthly_payment:""}];return arr.map(o=>'<div class="quote-row" data-quote-row><div class="field"><label>Plazo (meses)</label><input type="number" min="1" data-term value="'+esc(o.term_months||"")+'"></div><div class="field"><label>Cuota</label><input type="number" min="0" step="0.01" data-payment value="'+esc(o.monthly_payment||"")+'"></div><button type="button" class="secondary" data-remove-quote>Quitar</button></div>').join("")}
function normalizeBrowserDocument(d){if(!d||typeof d!=="object")return null;const id=String(d.id||"").trim();if(!id)return null;return{id,name:String(d.name||"archivo"),category:String(d.category||""),type:String(d.type||""),size:Number(d.size||0),uploaded_at:d.uploaded_at||null}}
function browserStage1Documents(rec){const g=stage1StoredGroups(rec)||{};return [...(Array.isArray(g.front)?g.front:[]),...(Array.isArray(g.back)?g.back:[])].map(normalizeBrowserDocument).filter(Boolean)}
function browserStage2Documents(rec){const g=stage2StoredGroups(rec)||{};return [...(Array.isArray(g.selfie)?g.selfie:[]),...(Array.isArray(g.utility)?g.utility:[]),...(Array.isArray(g.income)?g.income:[])].map(normalizeBrowserDocument).filter(Boolean)}
function browserStage3Documents(rec){const g=rec?.stage3_documents||{};return ["quote_evidence","bank_approval_image","approval_pdfs","delivery_photo","signed_documents"].flatMap(k=>Array.isArray(g[k])?g[k]:[]).map(normalizeBrowserDocument).filter(Boolean)}
function adminDocManagerHtml(rec,stage){if(!adminMode)return"";try{const caseId=String(rec?.id||currentCaseId||"").trim();if(!caseId)return'<div class="admin-files"><strong>Archivos guardados</strong><div class="notice warning" style="margin-top:6px">No se pudo identificar el expediente para administrar archivos.</div></div>';const d1=browserStage1Documents(rec),d2=browserStage2Documents(rec),d3=browserStage3Documents(rec);const docs=(stage===1?d1:stage===2?d2:stage===3?d3:[...d1,...d2,...d3]).filter(Boolean);if(!docs.length)return'<div class="admin-files"><strong>Archivos guardados</strong><div class="muted" style="margin-top:5px">No hay archivos persistentes en esta etapa.</div></div>';return'<div class="admin-files"><strong>Archivos guardados · Administrador</strong><div class="muted" style="margin:4px 0 8px">Puedes eliminar un archivo incorrecto. Después podrás sustituirlo desde el cargador correspondiente.</div>'+docs.map(d=>'<div class="admin-file-row"><div class="admin-file-name"><strong>'+esc(d.name)+'</strong><br><span class="muted">'+esc(d.category)+'</span></div><div class="actions"><a class="secondary" target="_blank" rel="noopener" href="/api/cases/'+encodeURIComponent(caseId)+'/documents/'+encodeURIComponent(d.id)+'">Ver</a><button type="button" class="mini-danger" data-admin-delete-doc="'+esc(d.id)+'">Eliminar</button></div></div>').join("")+'</div>'}catch(err){console.error("adminDocManagerHtml",err);return'<div class="admin-files"><strong>Archivos guardados</strong><div class="notice warning" style="margin-top:6px">El administrador de archivos no pudo cargarse, pero puedes continuar con el Paso 3.</div></div>'}}
function wireAdminDocDelete(rec,root=document){if(!adminMode)return;try{if(!root||typeof root.querySelectorAll!=="function")return;const caseId=String(rec?.id||currentCaseId||"").trim();if(!caseId)return;root.querySelectorAll("[data-admin-delete-doc]").forEach(b=>b.onclick=async()=>{const id=String(b.dataset.adminDeleteDoc||"").trim();if(!id)return;if(!confirm("¿Eliminar este archivo del expediente? Esta acción también puede reiniciar pasos posteriores si el archivo es requisito de una etapa."))return;b.disabled=true;try{const r=await fetch("/api/admin/cases/"+encodeURIComponent(caseId)+"/documents/"+encodeURIComponent(id),{method:"DELETE",cache:"no-store"});const d=await r.json().catch(()=>({}));if(!r.ok){alert(d.error||"No se pudo eliminar");b.disabled=false;return}await openExistingCase(caseId)}catch(err){console.error("delete document",err);alert("No se pudo eliminar el archivo. Intenta nuevamente.");b.disabled=false}})}catch(err){console.error("wireAdminDocDelete",err)}}
function renderStage3Admin(rec){
  const box=q("#stage3AdminCard"),body=q("#stage3AdminBody");
  if(!adminMode){box.classList.add("hidden");return}
  box.classList.remove("hidden");
  ["stage3SellerQuoteCard","stage3BankResultCard","stage3DocsSellerCard","stage3DeliveryCard"].forEach(id=>q("#"+id)?.classList.add("hidden"));
  const s3=rec.stage3||{},opts=s3?.quotes?.options||[],rat=s3?.seller_ratification||null,ba=s3?.bank_approval||null,docs=rec?.stage3_documents?.approval_pdfs||[],signed=rec?.stage3_documents?.signed_documents||[],deliveryPhoto=rec?.stage3_documents?.delivery_photo||[],bankImages=rec?.stage3_documents?.bank_approval_image||[],down=s3?.quotes?.down_payment??"",delivery=s3?.delivery||null,finalized=String(s3.status||"")==="CREDITO FINALIZADO CON EXITO";
  const fileManager='<details style="margin-top:16px"><summary>Administrar todos los archivos del expediente</summary>'+adminDocManagerHtml(rec,0)+'</details>';
  let main="";
  if(s3.status==="CLIENTE NO ENVIA DATOS"){main='<div class="notice warning"><strong>No envía datos</strong><br>El vendedor espera los documentos del cliente. La solicitud permanece abierta.</div>';
  }else if(String(s3.status||"")==="CREDITO NO ACEPTADO POR CLIENTE"){
    const rejection=s3?.client_rejection||{};
    main='<div class="notice bad"><strong>CRÉDITO NO ACEPTADO POR EL CLIENTE</strong><br>El cliente rechazó las condiciones de cuota y/o enganche.'+(rejection.note?'<br><strong>Comentario:</strong> '+esc(rejection.note):'')+'</div>';
  }else if(finalized){
    main='<div class="notice success"><strong>Crédito finalizado con éxito.</strong><br>El flujo administrativo del crédito terminó.</div>';
  }else if(delivery){
    main='<div class="finalize-box"><strong>6. Cierre administrativo</strong><p style="margin:6px 0">La evidencia final del vendedor ya fue recibida. Verifica los documentos y la geolocalización antes de cerrar.</p><div class="notice success"><strong>Ubicación registrada:</strong> '+esc(delivery.lat)+', '+esc(delivery.lng)+(delivery.location_url?'<br><a target="_blank" rel="noopener" href="'+esc(delivery.location_url)+'">Abrir ubicación en Google Maps</a>':'')+'</div>'+(deliveryPhoto.length?'<div class="stage3-doc-list">'+deliveryPhoto.map(d=>'<a target="_blank" href="/api/cases/'+encodeURIComponent(rec.id)+'/documents/'+encodeURIComponent(d.id)+'">Ver selfie / foto final · '+esc(d.name||"imagen")+'</a>').join("")+'</div>':'')+(signed.length?'<div class="signed-doc-grid">'+signed.map((d,i)=>{const isPdf=String(d.type||"").toLowerCase()==="application/pdf"||String(d.name||"").toLowerCase().endsWith(".pdf");return '<a target="_blank" href="/api/cases/'+encodeURIComponent(rec.id)+'/documents/'+encodeURIComponent(d.id)+'">'+(isPdf?'<div style="padding:24px;text-align:center;background:#f8fafc"><strong>PDF</strong></div>':'<img src="/api/cases/'+encodeURIComponent(rec.id)+'/documents/'+encodeURIComponent(d.id)+'">')+'<span>Documento firmado '+(i+1)+' · '+esc(d.name||"archivo")+'</span></a>'}).join("")+'</div>':'')+'<button type="button" class="positive" id="finalizeCreditBtn">Crédito finalizado con éxito</button><div id="finalizeCreditMsg"></div></div>';
  }else if(docs.length>=3){
    main='<h3>5. Evidencia final del vendedor</h3><div class="notice warning"><strong>Documentos enviados al vendedor.</strong><br>Pendiente de selfie/evidencia final del cliente, fotos de documentos firmados y geolocalización.</div>';
  }else if(ba?.authorization_number){
    main='<h3>4. Documentos PDF para firma y huella</h3><div class="notice success"><strong>Respuesta final del banco guardada.</strong><br>Autorización '+esc(ba.authorization_number)+' · '+esc(ba.term_months)+' meses · Cuota '+money(ba.monthly_payment)+' · Enganche '+money(ba.down_payment)+'</div><div class="notice">Carga exactamente tres PDF que acompañarán la factura para firma y huella del pulgar derecho.</div><div class="grid3"><div class="field"><label>Documento PDF 1</label><input id="approvalPdf1" type="file" accept="application/pdf,.pdf"></div><div class="field"><label>Documento PDF 2</label><input id="approvalPdf2" type="file" accept="application/pdf,.pdf"></div><div class="field"><label>Documento PDF 3</label><input id="approvalPdf3" type="file" accept="application/pdf,.pdf"></div></div><div class="stage3-doc-list">'+docs.map((d,i)=>'<div class="admin-file-row"><a target="_blank" href="/api/cases/'+encodeURIComponent(rec.id)+'/documents/'+encodeURIComponent(d.id)+'">Guardado '+(i+1)+' · '+esc(d.name)+'</a><button type="button" class="mini-danger" data-admin-delete-doc="'+esc(d.id)+'">Eliminar</button></div>').join("")+'</div><div class="actions"><button type="button" class="primary" id="uploadApprovalDocsBtn">Guardar documentos para el vendedor</button></div><div id="approvalDocsMsg"></div>';
  }else if(rat?.confirmed && formalizationState(rec)!=="APROBADA"){
    main='<h3>Cuotas ratificadas</h3><div class="notice success"><strong>El vendedor confirmó '+esc(rat.term_months)+' meses · '+money(rat.monthly_payment)+' · Enganche '+money(rat.down_payment??down)+'.</strong><br>Ahora corresponde que el vendedor complete el Paso 2 · Formalización. La respuesta final del banco se habilitará cuando Formalización sea aprobada.</div>';
  }else if(rat?.confirmed){
    const savedImage=bankImages[0];
    main='<h3>3. Solicitud / respuesta final del banco</h3><div class="notice success"><strong>Cliente ratificó:</strong> '+esc(rat.term_months)+' meses · '+money(rat.monthly_payment)+' · Enganche '+money(rat.down_payment??down)+(rat.note?'<br>'+esc(rat.note):'')+'</div><div class="grid"><div class="field"><label>Correo destinatario</label><input id="bankEmailTo" type="email" value="'+esc(s3?.bank_request?.email_to||'')+'" placeholder="correo@ejemplo.com"></div><div class="field"><label>Fecha de envío</label><input id="bankEmailDate" type="date" value="'+esc(s3?.bank_request?.sent_date||'')+'"></div></div><div class="actions"><button type="button" class="secondary" id="prepareBankEmail">Preparar correo</button></div><div class="notice" style="margin-top:14px"><strong>Sube la imagen de aprobación del banco.</strong> El OCR se ejecutará automáticamente y detectará autorización, cupo, enganche, plazo, cuota y fecha. Revisa los valores y corrige cualquier error antes de guardar.</div><div class="field"><label>Imagen de aprobación del banco *</label><input id="bankApprovalImage" type="file" accept="image/*"><div class="field-meta">La imagen se conserva como respaldo del expediente. Máximo 10 MB.</div></div><div id="bankApprovalImagePreview" class="quote-evidence-grid">'+(savedImage?'<div class="quote-evidence-item"><img src="/api/cases/'+encodeURIComponent(rec.id)+'/documents/'+encodeURIComponent(savedImage.id)+'"><span>'+esc(savedImage.name||"Aprobación banco")+'</span></div>':'')+'</div><div class="ocr-box"><div id="ocrBankText" class="muted">Selecciona la imagen; la lectura comenzará automáticamente.</div><div class="ocr-progress"><span id="ocrBankProgress"></span></div><div id="bankOcrPreview"></div><button type="button" class="secondary" id="bankManualBtn">Completar respuesta manualmente</button><details style="margin-top:10px"><summary>Ver texto OCR detectado</summary><pre id="bankOcrRaw" class="ocr-raw"></pre></details></div><div class="actions"><button type="button" class="positive" id="saveBankApprovalBtn" disabled>Guardar respuesta revisada del banco</button></div><div id="bankApprovalMsg"></div>';
  }else if(opts.length){
    main='<h3>2. Ratificación del vendedor</h3><div class="notice warning"><strong>Pendiente de ratificación del vendedor con el cliente.</strong><br>Las cuotas ya fueron enviadas. Cuando el vendedor confirme una opción, esta pantalla avanzará automáticamente a la respuesta final del banco.</div>';
  }else{
    main='<h3>1. Leer listado de cuotas con OCR</h3><div class="notice"><strong>Las fotos de cuotas son temporales.</strong> Al seleccionarlas, Tesseract las leerá automáticamente, generará el listado Plazo/Cuota y luego podrás descartarlas. <strong>No se guardan en R2.</strong></div><div class="field"><label>Fotos temporales del listado de cuotas/plazos</label><input id="quoteEvidenceFiles" type="file" accept="image/*" multiple><div class="field-meta">Puedes usar una o varias imágenes. Máximo 8. El OCR comienza inmediatamente al seleccionarlas.</div></div><div id="quoteEvidencePreview" class="quote-evidence-grid"></div><div class="actions"><button type="button" class="secondary" id="clearQuoteImagesBtn">Quitar fotos temporales</button><button type="button" class="secondary" id="addQuoteRow">Agregar opción manual</button></div><div class="ocr-box"><div id="ocrQuotesText" class="muted">Selecciona las imágenes para iniciar OCR automáticamente.</div><div class="ocr-progress"><span id="ocrQuotesProgress"></span></div></div><div id="adminQuoteRows">'+quoteRowsHtml([])+'</div><div class="field" style="max-width:260px;margin-top:12px"><label>Enganche para estas cuotas *</label><input id="quoteDownPayment" type="number" min="0" step="0.01" value="0" placeholder="0.00"><div class="field-meta">Puede ser Q0.00.</div></div><div class="actions"><button type="button" class="primary" id="saveQuotesBtn">Enviar cuotas al vendedor</button></div><div id="adminQuotesMsg"></div>';
  }
  body.innerHTML=main+fileManager;
  wireAdminDocDelete(rec,body);
  const wireRemove=()=>body.querySelectorAll("[data-remove-quote]").forEach(b=>b.onclick=()=>b.closest("[data-quote-row]")?.remove());wireRemove();
  q("#addQuoteRow")?.addEventListener("click",()=>{q("#adminQuoteRows").insertAdjacentHTML("beforeend",quoteRowsHtml([{term_months:"",monthly_payment:""}]));wireRemove()});
  const performQuoteOcr=async()=>{const msg=q("#ocrQuotesText"),bar=q("#ocrQuotesProgress"),input=q("#quoteEvidenceFiles");if(!msg||!bar||!input)return;try{const files=[...(input.files||[])];if(!files.length){msg.textContent="Selecciona al menos una foto del listado.";return}if(files.length>8){msg.textContent="Puedes procesar máximo 8 imágenes.";return}input.disabled=true;bar.style.width="2%";msg.textContent="Preparando OCR...";const pairs=await runQuotesOcr(files,bar,msg);if(!pairs.length)throw new Error("No se pudieron identificar pares Plazo/Cuota. Puedes agregarlos manualmente.");q("#adminQuoteRows").innerHTML=quoteRowsHtml(pairs);wireRemove();bar.style.width="100%";msg.textContent="OCR completado: "+pairs.length+" opciones detectadas. Revisa que coincidan con la imagen antes de enviarlas."}catch(e){msg.textContent=e.message||"No se pudo leer la imagen."}finally{input.disabled=false}};
  q("#quoteEvidenceFiles")?.addEventListener("change",async()=>{const input=q("#quoteEvidenceFiles"),files=[...(input.files||[])];q("#quoteEvidencePreview").innerHTML=files.map((f,i)=>'<div class="quote-evidence-item"><img src="'+URL.createObjectURL(f)+'" alt="Vista previa '+(i+1)+'"><span>'+esc(f.name)+'</span></div>').join("");if(files.length)await performQuoteOcr()});
  q("#clearQuoteImagesBtn")?.addEventListener("click",()=>{q("#quoteEvidenceFiles").value="";q("#quoteEvidencePreview").innerHTML="";q("#ocrQuotesText").textContent="Fotos temporales descartadas.";q("#ocrQuotesProgress").style.width="0"});
  q("#saveQuotesBtn")?.addEventListener("click",async()=>{const options=[...q("#adminQuoteRows").querySelectorAll("[data-quote-row]")].map(r=>({term_months:Number(r.querySelector("[data-term]").value),monthly_payment:Number(r.querySelector("[data-payment]").value)})).filter(x=>x.term_months>0&&x.monthly_payment>0),downPayment=Number(q("#quoteDownPayment").value);if(!options.length){q("#adminQuotesMsg").innerHTML='<div class="notice bad">No hay opciones válidas para enviar.</div>';return}if(!Number.isFinite(downPayment)||downPayment<0){q("#adminQuotesMsg").innerHTML='<div class="notice bad">Indica el enganche. Puede ser 0.</div>';return}const rr=await fetch("/api/admin/stage3/"+encodeURIComponent(rec.id)+"/quotes",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({options,down_payment:downPayment})}),d=await rr.json();if(!rr.ok){q("#adminQuotesMsg").innerHTML='<div class="notice bad">'+esc(d.error||"Error")+'</div>';return}q("#quoteEvidenceFiles")&&(q("#quoteEvidenceFiles").value="");renderStage3(d.case)});
  if(rat?.confirmed&&!ba?.authorization_number){
    q("#prepareBankEmail")?.addEventListener("click",async()=>{const email=q("#bankEmailTo").value.trim(),date=q("#bankEmailDate").value;if(!email){alert("Ingresa el correo destinatario.");return}await fetch("/api/admin/stage3/"+encodeURIComponent(rec.id)+"/bank-request",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email_to:email,sent_date:date})});const subject=encodeURIComponent("Solicitud formalización crédito · "+(rec.stage1?.data?.datos_basicos?.nombre_completo||rec.id));const bodyMail=encodeURIComponent("Cliente: "+(rec.stage1?.data?.datos_basicos?.nombre_completo||"")+"\nDPI: "+(rec.stage1?.data?.datos_basicos?.numero_dpi||"")+"\nCondición ratificada: "+(rat.term_months||"")+" meses / cuota "+(rat.monthly_payment||"")+" / enganche "+(rat.down_payment??down));location.href="mailto:"+encodeURIComponent(email)+"?subject="+subject+"&body="+bodyMail});
    let detectedBank=null,bankReadVersion=0;
    const bankManual=()=>{bankReadVersion++;detectedBank={authorization_number:"",approved_amount:"",down_payment:"",term_months:"",monthly_payment:"",response_date:"",raw_text:"",extraction_mode:"manual"};q("#bankOcrPreview").innerHTML=bankApprovalPreviewHtml(detectedBank);q("#saveBankApprovalBtn").disabled=false;q("#ocrBankText").textContent="Captura manual: verifica los seis datos con la imagen original.";};
    q("#bankManualBtn")?.addEventListener("click",bankManual);
    const performBankOcr=async f=>{const msg=q("#ocrBankText"),bar=q("#ocrBankProgress"),save=q("#saveBankApprovalBtn");if(!f||!msg||!bar||!save)return;if(f.size>10*1024*1024){msg.textContent="La imagen no puede superar 10 MB.";return}const version=++bankReadVersion;try{q("#bankApprovalImage").disabled=true;bar.style.width="2%";msg.textContent="Leyendo aprobación automáticamente...";const result=await runBankApprovalOcr(f,bar,msg);if(version!==bankReadVersion)return;detectedBank=result;q("#bankOcrPreview").innerHTML=bankApprovalPreviewHtml(detectedBank);q("#bankOcrRaw").textContent=detectedBank.raw_text||"";bar.style.width="100%";const ok=bankApprovalComplete(detectedBank);save.disabled=false;msg.textContent=ok?"OCR completo. Revisa los seis datos y corrige cualquier valor antes de guardar.":"OCR parcial. Completa o corrige manualmente los campos marcados antes de guardar."}catch(e){if(version===bankReadVersion){bankManual();msg.textContent="No se pudo leer la aprobación. Completa los seis campos manualmente."}}finally{const input=q("#bankApprovalImage");if(input)input.disabled=false}};
    q("#bankApprovalImage")?.addEventListener("change",async()=>{const f=q("#bankApprovalImage").files?.[0];if(!f)return;q("#bankApprovalImagePreview").innerHTML='<div class="quote-evidence-item"><img src="'+URL.createObjectURL(f)+'"><span>'+esc(f.name)+'</span></div>';q("#bankOcrPreview").innerHTML='<div class="muted">Procesando imagen...</div>';q("#saveBankApprovalBtn").disabled=true;await performBankOcr(f)});
    q("#saveBankApprovalBtn")?.addEventListener("click",async()=>{if(!detectedBank){q("#bankApprovalMsg").innerHTML='<div class="notice bad">Primero selecciona y lee la imagen de aprobación.</div>';return}const reviewed=bankApprovalFromEditor(detectedBank);reviewed.raw_text=detectedBank.raw_text||"";if(!bankApprovalComplete(reviewed)){q("#bankApprovalMsg").innerHTML='<div class="notice bad">Revisa y completa los seis datos antes de guardar.</div>';return}const f=q("#bankApprovalImage").files?.[0];if(!f){q("#bankApprovalMsg").innerHTML='<div class="notice bad">Selecciona la imagen de aprobación del banco.</div>';return}const fd=new FormData();fd.append("image",f);fd.append("data",JSON.stringify(reviewed));const rr=await fetch("/api/admin/stage3/"+encodeURIComponent(rec.id)+"/bank-approval-ocr",{method:"POST",body:fd}),d=await rr.json();if(!rr.ok){q("#bankApprovalMsg").innerHTML='<div class="notice bad">'+esc(d.error||"Error")+'</div>';return}renderStage3(d.case)})
  }
  if(ba?.authorization_number&&docs.length<3){q("#uploadApprovalDocsBtn")?.addEventListener("click",async()=>{const f1=q("#approvalPdf1").files?.[0],f2=q("#approvalPdf2").files?.[0],f3=q("#approvalPdf3").files?.[0];if(!f1||!f2||!f3){q("#approvalDocsMsg").innerHTML='<div class="notice bad">Selecciona los tres PDF.</div>';return}const fd=new FormData();fd.append("file1",f1);fd.append("file2",f2);fd.append("file3",f3);const rr=await fetch("/api/admin/stage3/"+encodeURIComponent(rec.id)+"/documents",{method:"POST",body:fd}),d=await rr.json();if(!rr.ok){q("#approvalDocsMsg").innerHTML='<div class="notice bad">'+esc(d.error||"Error")+'</div>';return}renderStage3(d.case)})}
  q("#finalizeCreditBtn")?.addEventListener("click",async()=>{if(!confirm("¿Confirmas que el crédito fue finalizado con éxito?"))return;const rr=await fetch("/api/admin/stage3/"+encodeURIComponent(rec.id)+"/finalize",{method:"POST"}),d=await rr.json();if(!rr.ok){q("#finalizeCreditMsg").innerHTML='<div class="notice bad">'+esc(d.error||"Error")+'</div>';return}renderStage3(d.case)});
}
function renderStage3(rec){
  stage3Record=rec;currentRecordState=rec;if(rec?.stage3?.seller_ratification?.confirmed&&!rec?.stage2&&!adminMode)currentPermissions={...currentPermissions,start_stage2:true,view_stage2:true,terms_ratified:true};renderStage3Admin(rec);const s3=rec?.stage3||{status:"PENDIENTE CUOTAS"},options=s3?.quotes?.options||[],down=s3?.quotes?.down_payment??0,rat=s3?.seller_ratification||null,ba=s3?.bank_approval||null,docs=rec?.stage3_documents?.approval_pdfs||[],delivery=s3?.delivery||null,finalized=String(s3.status||"")==="CREDITO FINALIZADO CON EXITO";
  const clientRejected=String(s3.status||"")==="CREDITO NO ACEPTADO POR CLIENTE";const formalApproved=formalizationState(rec)==="APROBADA";const termsDone=Boolean(rat?.confirmed);const p2el=q("#s3p2"),p3el=q("#s3p3"),p4el=q("#s3p4");if(p2el)p2el.className="pstep "+(termsDone?"done":"active");if(p3el)p3el.className="pstep "+(formalApproved?"done":(termsDone?"active":""));if(p4el)p4el.className="pstep "+(formalApproved?"active":"");let label="PENDIENTE DE CUOTAS";if(options.length&&!rat?.confirmed)label="CUOTAS ENVIADAS · PENDIENTE DE RATIFICACIÓN";if(rat?.confirmed&&!formalApproved)label="CUOTA RATIFICADA · CONTINUAR A FORMALIZACIÓN";if(rat?.confirmed&&formalApproved&&!ba)label="FORMALIZACIÓN APROBADA · ESPERANDO RESPUESTA DEL BANCO";if(ba&&docs.length<3)label="RESPUESTA DEL BANCO RECIBIDA · PENDIENTE DE DOCUMENTOS";if(docs.length>=3&&!delivery)label="DOCUMENTOS LISTOS · PENDIENTE DE EVIDENCIA FINAL";if(delivery&&!finalized)label="EVIDENCIA RECIBIDA · PENDIENTE DE CIERRE";if(finalized)label="CRÉDITO FINALIZADO CON ÉXITO";q("#stage3StatusBox").innerHTML='<strong>Estado:</strong> '+esc(label);const t=q("#stage3MainTitle"),b=q("#stage3MainBadge");if(t)t.textContent=formalApproved?"Paso 3 · Respuesta final, firma y entrega":"Condiciones previas · Cuotas y ratificación";if(b){b.textContent=formalApproved?"Formalización aprobada":"Antes de Formalización";b.className="badge "+(formalApproved?"ok":"warn")};
  if(s3.status==="CLIENTE NO ENVIA DATOS"){q("#stage3StatusBox").innerHTML='<div class="notice warning"><strong>CLIENTE NO ENVÍA DATOS</strong><br>Pendiente de selfie o documento de domicilio. El expediente sigue abierto; usa «Retomar documentos» en Mis solicitudes cuando el cliente los envíe.</div>';["stage3SellerQuoteCard","stage3BankResultCard","stage3DocsSellerCard","stage3DeliveryCard"].forEach(id=>q("#"+id)?.classList.add("hidden"));return}
  if(s3.status==="CLIENTE NO CONTESTA"){q("#stage3StatusBox").innerHTML='<div class="notice warning"><strong>CLIENTE NO CONTESTA</strong><br>El expediente sigue abierto. Usa «Retomar contacto» junto al cliente en Mis solicitudes cuando responda.</div>';["stage3SellerQuoteCard","stage3BankResultCard","stage3DocsSellerCard","stage3DeliveryCard"].forEach(id=>q("#"+id)?.classList.add("hidden"));return}
  if(clientRejected){q("#stage3StatusBox").innerHTML='<div class="notice bad"><strong>CRÉDITO NO ACEPTADO POR EL CLIENTE</strong><br>El cliente rechazó las condiciones de cuota y/o enganche. El expediente quedó cerrado.</div>';["stage3SellerQuoteCard","stage3BankResultCard","stage3DocsSellerCard","stage3DeliveryCard"].forEach(id=>q("#"+id)?.classList.add("hidden"));if(adminMode){loadExamples();return}return}
  if(adminMode){["stage3SellerQuoteCard","stage3BankResultCard","stage3DocsSellerCard","stage3DeliveryCard"].forEach(id=>q("#"+id)?.classList.add("hidden"));loadExamples();return}
  const quoteCard=q("#stage3SellerQuoteCard"),bankCard=q("#stage3BankResultCard"),docsCard=q("#stage3DocsSellerCard"),deliveryCard=q("#stage3DeliveryCard");
  quoteCard?.classList.toggle("hidden",!options.length||Boolean(rat?.confirmed));bankCard?.classList.toggle("hidden",!formalApproved||!ba||docs.length>=3||Boolean(delivery));docsCard?.classList.toggle("hidden",!formalApproved||docs.length<3||Boolean(delivery));deliveryCard?.classList.toggle("hidden",!formalApproved||docs.length<3||Boolean(delivery));
  if(rat?.confirmed&&!formalApproved){q("#stage3StatusBox").innerHTML='<strong>Cuota ratificada:</strong> '+esc(rat.term_months)+' meses · '+money(rat.monthly_payment)+' · Enganche '+money(rat.down_payment??down)+'<br><span class="muted">Ahora continúa con el Paso 2 · Formalización.</span><div class="actions"><button type="button" class="yellow" id="continueToStage2Btn">Completar Paso 2</button></div>';setTimeout(()=>q("#continueToStage2Btn")?.addEventListener("click",()=>{currentPermissions={...currentPermissions,start_stage2:true,view_stage2:true,terms_ratified:true};showOnly("screen2");q("#stage2DocsCard")?.classList.remove("hidden");q("#stage2IntroCard")?.classList.remove("hidden");configureStage2();setStageEditable("stage2",true,"");updateButtons();q("#pageTitle").textContent="Solicitud fácil de crédito · Paso 2";q("#pageSubtitle").textContent="Cuota ratificada. Completa ahora los documentos de Formalización."}),0)}
  selectedStage3QuoteIndex=Number.isInteger(rat?.selected_index)?rat.selected_index:-1;
  const qbox=q("#stage3QuoteOptions");if(qbox&&options.length&&!rat?.confirmed){qbox.innerHTML='<div class="field"><label>Plazo y cuota aceptados *</label><select id="stage3QuoteSelect" class="quote-select"><option value="">Selecciona una opción</option>'+options.map((o,i)=>'<option value="'+i+'">'+esc(o.term_months)+' meses — '+money(o.monthly_payment)+'</option>').join("")+'</select><div class="notice warning" style="margin-top:12px;text-align:center;border:2px solid #f3c51d"><div style="font-size:12px;font-weight:900;letter-spacing:.04em">ENGANCHE INDICADO POR EL BANCO</div><div style="font-size:28px;font-weight:950;color:#8a5a00;margin-top:4px">'+money(down)+'</div></div></div>';q("#stage3QuoteSelect")?.addEventListener("change",e=>{selectedStage3QuoteIndex=e.target.value===""?-1:Number(e.target.value)});q("#stage3RatifyConfirm").checked=false;q("#stage3RatifyNote").value="";q("#stage3RatifyBtn").disabled=false;q("#stage3RatifyMsg").innerHTML="";if(!q("#stage3RejectBtn")){q("#stage3RatifyBtn")?.insertAdjacentHTML("afterend",'<button type="button" class="negative" id="stage3RejectBtn">Cliente rechaza el crédito</button>');q("#stage3RejectBtn")?.addEventListener("click",rejectStage3Conditions)}if(!q("#stage3NoAnswerBtn")){q("#stage3RejectBtn")?.insertAdjacentHTML("afterend",'<button type="button" class="secondary" id="stage3NoAnswerBtn">El cliente no responde</button>');q("#stage3NoAnswerBtn")?.addEventListener("click",markStage3NoAnswer)}if(!q("#stage3NoDocumentsBtn")){q("#stage3NoAnswerBtn")?.insertAdjacentHTML("afterend",'<button type="button" class="secondary" id="stage3NoDocumentsBtn">No envía datos</button>');q("#stage3NoDocumentsBtn")?.addEventListener("click",markStage2NoDocuments)}}
  if(ba&&bankCard&&!bankCard.classList.contains("hidden"))q("#stage3BankResult").innerHTML='<div class="grid"><div><strong>Número de autorización</strong><br>'+esc(ba.authorization_number||"")+'</div><div><strong>Cupo autorizado</strong><br>'+money(ba.approved_amount)+'</div><div><strong>Enganche</strong><br>'+money(ba.down_payment)+'</div><div><strong>Plazo</strong><br>'+esc(ba.term_months||"")+' meses</div><div><strong>Cuota</strong><br>'+money(ba.monthly_payment)+'</div><div><strong>Fecha</strong><br>'+esc(ba.response_date||"")+'</div></div>';
  if(docs.length>=3&&!delivery){q("#stage3ApprovalDocs").innerHTML=docs.map((d,i)=>'<a target="_blank" href="/api/cases/'+encodeURIComponent(rec.id)+'/documents/'+encodeURIComponent(d.id)+'">Documento '+(i+1)+' · '+esc(d.name||"PDF")+'</a>').join("");q("#stage3DeliveryBtn").disabled=false;q("#stage3DeliveryMsg").innerHTML=""}
  loadExamples();
}
async function openStage3(rec){currentCaseId=rec.id;showOnly("screen3");const formalApproved=formalizationState(rec)==="APROBADA";q("#pageTitle").textContent=formalApproved?"Solicitud fácil de crédito · Paso 3":"Solicitud fácil de crédito · Condiciones previas";q("#pageSubtitle").textContent=formalApproved?"Respuesta final del banco, documentos para firma y entrega.":"El administrador envía las cuotas reales y el vendedor ratifica con el cliente antes de Formalización.";renderStage3(rec)}
q("#stage3BackBtn")?.addEventListener("click",goHome);
async function markStage2NoDocuments(e){if(!confirm("¿Registrar que el cliente no ha enviado la selfie o el documento de domicilio? No se rechazará ni cerrará el crédito."))return;const btn=e?.currentTarget;if(btn)btn.disabled=true;try{const r=await fetch("/api/stage3/no-documents",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({case_id:currentCaseId,note:btn?.id==="stage3NoDocumentsBtn"?String(q("#stage3RatifyNote")?.value||"").trim():""})}),d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||"No se pudo registrar la falta de documentos.");currentRecordState=d.case;goHome()}catch(err){alert(err.message);if(btn)btn.disabled=false}}
q("#stage2NoDocumentsBtn")?.addEventListener("click",markStage2NoDocuments);
async function markStage3NoAnswer(){if(!confirm("¿Marcar este expediente para contactar al cliente posteriormente? No se rechazará ni eliminará."))return;const note=String(q("#stage3RatifyNote")?.value||"").trim();try{const r=await fetch("/api/stage3/no-answer",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({case_id:currentCaseId,note})}),d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||"No se pudo registrar el seguimiento.");renderStage3(d.case);goHome()}catch(e){q("#stage3RatifyMsg").innerHTML='<div class="notice bad">'+esc(e.message)+'</div>'}}
async function rejectStage3Conditions(){if(!confirm("¿Confirmas que el cliente NO acepta las condiciones de cuota y enganche? El expediente quedará cerrado como no aceptado por el cliente."))return;const note=String(q("#stage3RatifyNote")?.value||"").trim();const r=await fetch("/api/stage3/reject",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({case_id:currentCaseId,note})}),d=await r.json().catch(()=>({}));if(!r.ok||!d.ok){q("#stage3RatifyMsg").innerHTML='<div class="notice bad">'+esc(d.error||"No se pudo registrar el rechazo")+'</div>';return}renderStage3(d.case)}
q("#stage3RatifyBtn")?.addEventListener("click",async()=>{if(selectedStage3QuoteIndex<0){q("#stage3RatifyMsg").innerHTML='<div class="notice bad">Selecciona una opción de plazo y cuota.</div>';return}if(!q("#stage3RatifyConfirm").checked){q("#stage3RatifyMsg").innerHTML='<div class="notice warning">Confirma que lo ratificaste con el cliente.</div>';return}const r=await fetch("/api/stage3/ratify",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({case_id:currentCaseId,selected_index:selectedStage3QuoteIndex,note:q("#stage3RatifyNote").value.trim()})}),d=await r.json();if(!r.ok||!d.ok){q("#stage3RatifyMsg").innerHTML='<div class="notice bad">'+esc(d.error||"No se pudo guardar")+'</div>';return}renderStage3(d.case);q("#stage3RatifyMsg").innerHTML='<div class="notice success"><strong>Ratificación enviada al administrador.</strong></div>'});
let stage3LocationTimer=null;
async function resolveStage3Location(showError=true){const input=q("#stage3LocationLink"),status=q("#stage3LocationStatus");const value=String(input?.value||"").trim();if(!value){q("#stage3Lat").value="";q("#stage3Lng").value="";if(status)status.innerHTML="Pendiente de ubicación.";return false}if(status)status.innerHTML='<span class="spinner"></span> Obteniendo coordenadas desde Google Maps...';try{const r=await fetch("/api/location/resolve?url="+encodeURIComponent(value),{cache:"no-store"}),d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||"No se pudo obtener la ubicación.");q("#stage3Lat").value=String(d.lat);q("#stage3Lng").value=String(d.lng);if(status)status.innerHTML='<div class="notice success"><strong>Ubicación detectada.</strong><br>Latitud: '+esc(d.lat)+' · Longitud: '+esc(d.lng)+'</div>';return true}catch(e){q("#stage3Lat").value="";q("#stage3Lng").value="";if(status)status.innerHTML='<div class="notice bad">'+esc(e.message||"No se pudo leer el enlace")+'</div>';if(showError){}return false}}
q("#stage3LocationLink")?.addEventListener("input",()=>{clearTimeout(stage3LocationTimer);q("#stage3Lat").value="";q("#stage3Lng").value="";stage3LocationTimer=setTimeout(()=>resolveStage3Location(false),650)});
q("#stage3LocationLink")?.addEventListener("blur",()=>resolveStage3Location(false));
q("#stage3DeliveryPhoto")?.addEventListener("change",()=>{const f=q("#stage3DeliveryPhoto").files?.[0];q("#stage3DeliveryMeta").textContent=f?f.name:"Sin archivo";if(f&&f.type.startsWith("image/")){q("#stage3DeliveryPreview").innerHTML='<img src="'+URL.createObjectURL(f)+'">'}});
q("#stage3SignedDocs")?.addEventListener("change",()=>{const files=[...(q("#stage3SignedDocs").files||[])];q("#stage3SignedDocsMeta").textContent=files.length?files.length+" archivo(s) seleccionado(s)":"Sin archivos";q("#stage3SignedDocsPreview").innerHTML=files.map((f,i)=>'<div class="doc-preview-card"><div class="doc-preview-head">Documento firmado '+(i+1)+'</div><div class="doc-preview-body">'+(String(f.type||"").startsWith("image/")?'<img src="'+URL.createObjectURL(f)+'">':'<div style="padding:18px;text-align:center"><strong>PDF</strong><br>'+esc(f.name)+'</div>')+'</div></div>').join("")});
q("#stage3DeliveryBtn")?.addEventListener("click",async()=>{const file=q("#stage3DeliveryPhoto").files?.[0],signed=[...(q("#stage3SignedDocs").files||[])],locationUrl=String(q("#stage3LocationLink")?.value||"").trim();if(!file){q("#stage3DeliveryMsg").innerHTML='<div class="notice bad">Sube la selfie o foto final del cliente.</div>';return}if(!signed.length){q("#stage3DeliveryMsg").innerHTML='<div class="notice bad">Sube al menos un documento firmado (foto o PDF).</div>';return}if(signed.length>8){q("#stage3DeliveryMsg").innerHTML='<div class="notice bad">Puedes subir máximo 8 documentos firmados.</div>';return}if(!locationUrl){q("#stage3DeliveryMsg").innerHTML='<div class="notice bad">Pega el enlace de ubicación de Google Maps.</div>';return}let lat=Number(q("#stage3Lat").value),lng=Number(q("#stage3Lng").value);if(!Number.isFinite(lat)||!Number.isFinite(lng)){const ok=await resolveStage3Location(true);if(!ok){q("#stage3DeliveryMsg").innerHTML='<div class="notice bad">No se pudo obtener latitud y longitud desde el enlace de Google Maps.</div>';return}lat=Number(q("#stage3Lat").value);lng=Number(q("#stage3Lng").value)}const fd=new FormData();fd.append("case_id",currentCaseId);fd.append("photo",file);signed.forEach(f=>fd.append("signed_documents",f));fd.append("lat",String(lat));fd.append("lng",String(lng));fd.append("location_url",locationUrl);const r=await fetch("/api/stage3/delivery",{method:"POST",body:fd}),d=await r.json();if(!r.ok||!d.ok){q("#stage3DeliveryMsg").innerHTML='<div class="notice bad">'+esc(d.error||"No se pudo registrar la evidencia")+'</div>';return}renderStage3(d.case);q("#stage3DeliveryMsg").innerHTML='<div class="notice success"><strong>Evidencia final enviada al administrador.</strong></div>'});

q("#cancelEditStage1")?.addEventListener("click",()=>{if(confirm("¿Cancelar la edición y volver sin guardar los cambios?"))goHome()});q("#cancelEditStage2")?.addEventListener("click",()=>{if(confirm("¿Cancelar la edición y volver sin guardar los cambios?"))goHome()});
q("#resetBtn").addEventListener("click",()=>location.reload());updateButtons();updateStage1ValidationUI();

setupPhoneInputs();setupCoverageInputs();loadExamples();
if(adminMode){checkAdminWorkspace()}else{loadSellerOptions();if(localStorage.getItem(DRAFT_KEY))q("#draftBanner")?.classList.remove("hidden");checkSellerSession()}
</script>
</body>
</html>`;


const ADMIN_HTML = String.raw`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CrediZas Admin · V23.22</title><style>
:root{--blue:#14577a;--yellow:#f3c51d;--line:#dce3ee;--muted:#667085;--bad:#c62828}*{box-sizing:border-box}body{font-family:Inter,system-ui,Arial;margin:0;background:#f5f7fb;color:#172033}.wrap{max-width:1560px;margin:18px auto;padding:0 14px}.card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:15px;margin-bottom:12px}h1{font-size:22px;margin:0 0 14px}input,select,button{font:inherit;padding:8px;border:1px solid #cbd5e1;border-radius:8px;min-width:0}button{background:var(--blue);color:#fff;border:0;font-weight:800;cursor:pointer}.secondary{background:#e9eef5;color:#334155}.yellow{background:var(--yellow);color:#292300}.danger{background:#c62828}.grid{display:grid;grid-template-columns:minmax(180px,2fr) repeat(4,minmax(125px,1fr));gap:7px}.newbar{display:grid;grid-template-columns:minmax(220px,1fr) auto;gap:8px;align-items:end}.hidden{display:none!important}.table{overflow:auto;padding:0}table{width:100%;border-collapse:collapse;font-size:11px;table-layout:auto}th,td{padding:6px 7px;border-bottom:1px solid #e7ecf2;text-align:left;vertical-align:top}th{background:#f8fafc;position:sticky;top:0;z-index:2;white-space:nowrap}td{max-width:220px;overflow-wrap:anywhere}.compact{white-space:nowrap;width:1%}.client{min-width:145px}.control-cell{min-width:285px;max-width:340px}.control-cell select{padding:7px 8px;font-size:11px;max-width:175px}.actions{display:flex;gap:5px;flex-wrap:wrap}.actions button{padding:6px 8px;font-size:10px}.fields{display:flex;gap:10px;flex-wrap:wrap}.fields label{font-size:11px}.pdfs{white-space:nowrap}.pdfs a{margin-right:6px}.msg{font-size:10px;margin-top:4px;color:#475467}.procede{color:#166534;font-weight:700}.closed{color:#991b1b;font-weight:800}.status-pill{display:inline-flex;align-items:center;border-radius:999px;padding:7px 11px;font-size:11px;font-weight:900;line-height:1.1;background:#eef2f6;color:#475467;white-space:nowrap}.status-pill.review{background:#e0f2fe;color:#075985}.status-pill.ok{background:#dcfce7;color:#166534}.status-pill.bad{background:#fee2e2;color:#991b1b}.status-pill.warn{background:#ffedd5;color:#9a3412}.stage-control{border:1px solid #e2e8f0;border-radius:10px;padding:8px;background:#fafcff;margin-bottom:7px}.stage-control:last-child{margin-bottom:0}.stage-control-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:7px}.stage-control-title{font-size:11px;font-weight:900;color:#334155}.stage-control-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.process-label{font-size:11px;font-weight:900;color:#475569;background:#f1f5f9;border-radius:999px;padding:6px 9px;display:inline-flex}.stage-wait{font-size:10px;color:#64748b;padding:6px 0}.config-menu summary{cursor:pointer;list-style:none;background:#eef2f6;color:#334155;border-radius:8px;padding:7px 9px;font-size:10px;font-weight:850;white-space:nowrap}.config-menu summary::-webkit-details-marker{display:none}@media(max-width:980px){.grid{grid-template-columns:1fr 1fr}.newbar{grid-template-columns:1fr}.table{overflow:auto}table{min-width:900px}}.send-progress-overlay{position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:99999;display:none;align-items:center;justify-content:center;padding:20px}.send-progress-overlay.show{display:flex}.send-progress-card{width:min(460px,94vw);background:#fff;border-radius:16px;padding:20px;box-shadow:0 20px 60px rgba(0,0,0,.25)}.send-progress-title{font-weight:900;font-size:17px;margin-bottom:6px}.send-progress-note{font-size:13px;color:#64748b;margin-top:8px}.send-progress-track{height:12px;border-radius:999px;background:#e2e8f0;overflow:hidden;margin-top:12px}.send-progress-bar{height:100%;width:6%;background:linear-gradient(90deg,#14577a,#22c55e);transition:width .35s ease}.send-progress-pct{text-align:right;font-size:12px;font-weight:800;margin-top:5px;color:#475569}
.credit-report h2{font-size:18px;margin:0 0 4px;color:#172033}.credit-report-header{display:flex;align-items:end;justify-content:space-between;gap:14px;flex-wrap:wrap}.credit-report-header p{font-size:12px;color:#64748b;margin:0 0 10px}.credit-report-controls{display:flex;align-items:end;gap:8px;flex-wrap:wrap}.credit-report-controls label{font-size:11px;font-weight:800;color:#475569;display:grid;gap:4px}.credit-report-controls input,.credit-report-controls select{font-size:12px;height:36px;min-width:122px}.credit-report-controls button{font-size:12px;height:36px}.credit-range-group{display:flex;align-items:end;gap:8px;border:1px solid #cbd5e1;padding:8px 10px 10px;border-radius:10px;min-width:240px;margin:0}.credit-range-group legend{padding:0 5px;font-size:12px;font-weight:900;color:#1e4263}.credit-range-group label{flex:1;min-width:112px}.credit-range-group input{min-width:112px;width:100%}.report-kpis{display:grid;grid-template-columns:repeat(4,minmax(140px,1fr));gap:10px;margin:14px 0}.report-kpi{border:1px solid #e0e6ef;border-radius:11px;padding:12px;background:#f8fafc}.report-kpi span{display:block;font-size:11px;color:#64748b;font-weight:700}.report-kpi strong{display:block;font-size:22px;line-height:1.5;font-variant-numeric:tabular-nums}.report-kpi.highlight{background:#e9f8f1;border-color:#bfecd6}.report-kpi.pending{background:#fff7e2;border-color:#ffe9b2}.credit-report-table{overflow-x:auto;max-height:560px;overflow-y:auto;margin-top:12px;border:1px solid #e2e8f0;border-radius:10px}.credit-report-table table{min-width:640px;width:max-content;max-width:none;font-size:12px;border-collapse:separate;border-spacing:0}.credit-report-table td.num,.credit-report-table th.num{text-align:right;min-width:84px}.credit-report-table .credit-section-row td{background:#e9eef5;color:#334155;font-weight:900;text-align:left;position:static!important}.credit-report-table th,.credit-report-table td{padding:10px 12px;border-bottom:1px solid #edf2f7;white-space:nowrap;max-width:none}.credit-report-table th{background:#e9eef5;color:#334155;font-weight:800;position:sticky;top:0;z-index:2}.credit-report-table td:first-child,.credit-report-table th:first-child{position:sticky;left:0;background:#fff;z-index:1;min-width:220px;text-align:left}.credit-report-table thead th:first-child{background:#e9eef5;z-index:3}.credit-report-table tfoot td{font-weight:900;background:#e8f3f9}.credit-report-table tfoot td:first-child{background:#e8f3f9}.credit-report-table td.num{text-align:right;font-variant-numeric:tabular-nums}.credit-report-table td.selected{background:#e7f7ec;font-weight:900}.credit-report-table td.chg-good{color:#166534;font-weight:800}.credit-report-table td.chg-bad{color:#b42318;font-weight:800}.credit-report-note{font-size:11px;color:#64748b;margin-top:10px;line-height:1.6}.report-empty{padding:20px;color:#64748b}.report-cell-bar{height:4px;margin-top:5px;background:#e6edf4;border-radius:4px;overflow:hidden}.report-cell-bar i{display:block;height:100%;background:#16a34a}@media(max-width:890px){.report-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.credit-report-header{display:block}.credit-report-controls{margin-top:10px}.credit-report-table td:first-child,.credit-report-table th:first-child{min-width:175px}}@media(max-width:440px){.report-kpis{grid-template-columns:1fr 1fr}.report-kpi strong{font-size:18px}.credit-report-controls label{flex:1;min-width:130px}.credit-report-controls select,.credit-report-controls input{width:100%}}
.admin-tabs{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:9px 12px}.admin-tabs .admin-tab{background:#edf2f8;color:#41536b;border:1px solid #cbd5e1;border-radius:9px;padding:11px 22px;font-weight:900;font-size:14px}.admin-tabs .admin-tab.active{background:#14577a;color:#fff;border-color:#14577a;box-shadow:0 3px 12px rgba(20,87,122,.15)}.admin-tabs .admin-tab:focus-visible{outline:3px solid #f3c51d;outline-offset:2px}.admin-tabs-hint{font-size:12px;color:#64748b;margin-left:auto}@media(max-width:730px){.admin-tabs .admin-tab{flex:1}.admin-tabs-hint{width:100%;text-align:center;margin-left:0;font-size:11px}}

#processTimingPanel [hidden]{display:none!important}#processTimingPanel .timing-headline{background:#f1f5f9;border-left:4px solid #64748b;padding:14px 16px;border-radius:8px;margin:12px 0;font-size:15px;color:#17324a}#processTimingPanel .timing-headline.late{background:#fff1f0;border-color:#b42318;color:#8b2218}#processTimingPanel .timing-headline.clear{background:#ecfdf3;border-color:#15803d;color:#14532d}#processTimingPanel .timing-filters{flex-wrap:wrap;gap:7px;margin:10px 0}#processTimingPanel .timing-filters button[aria-pressed="true"]{background:#174e70;color:#fff;border-color:#174e70}#processTimingPanel .timing-priority td{white-space:normal;vertical-align:middle}#processTimingPanel .timing-priority th{white-space:normal}#processTimingPanel .timing-priority td small{display:block;color:#64748b;margin-top:4px}#processTimingPanel .timing-late{color:#b42318;font-weight:700}#processTimingPanel .timing-good{color:#166534;font-weight:600}#processTimingPanel .timing-muted{color:#64748b}#processTimingPanel details{margin-top:18px;border-top:1px solid #dce4eb;padding-top:12px}#processTimingPanel details summary{cursor:pointer;font-weight:700;color:#174e70}#processTimingPanel .timing-priority tr:first-child td{border-top:0}
</style></head><body><div id="globalSendProgress" style="display:none;position:fixed;right:18px;bottom:18px;z-index:99999;width:min(360px,calc(100vw - 36px));"><div style="background:#fff;border:1px solid #dce3ee;border-radius:14px;padding:14px;box-shadow:0 16px 45px rgba(15,23,42,.24)"><div id="globalSendTitle" style="font-weight:900;font-size:14px;margin-bottom:5px;color:#172033">Procesando información…</div><div style="height:9px;border-radius:999px;background:#e2e8f0;overflow:hidden;margin-top:9px"><div id="globalSendBar" style="height:100%;width:6%;background:linear-gradient(90deg,#14577a,#22c55e);transition:width .3s ease"></div></div><div id="globalSendPct" style="text-align:right;font-size:11px;font-weight:800;margin-top:4px;color:#475569">6%</div><div style="font-size:11px;color:#64748b;margin-top:5px">No cierres esta ventana hasta que termine.</div></div></div><div class="wrap"><h1>CrediZas · Administración</h1>
<div class="card" id="loginCard"><h3>Ingreso de administrador</h3><div class="actions"><input id="adminUser" placeholder="Usuario"><input id="adminPass" type="password" placeholder="Contraseña"><button id="loginBtn">Ingresar</button><button id="exitLoginBtn" class="secondary">Salir a usuarios</button></div><div id="loginMsg" class="msg"></div></div>
<div id="adminApp" class="hidden">
<nav class="card admin-tabs" role="tablist" aria-label="Secciones de administración">
<button type="button" class="admin-tab active" id="adminCasesTab" role="tab" aria-controls="adminCasesPanel" aria-selected="true">Casos</button>
<button type="button" class="admin-tab" id="adminAnalysisTab" role="tab" aria-controls="adminAnalysisPanel" aria-selected="false">Análisis</button>
<span class="admin-tabs-hint">Casos para gestionar expedientes · Análisis para revisar resultados · <strong>V23.22</strong></span>
</nav>
<div id="adminCasesPanel" role="tabpanel" aria-labelledby="adminCasesTab">
<div class="card"><details><summary style="cursor:pointer;font-weight:900">Configuración · Ejemplos para vendedores</summary><div class="msg" style="margin-top:8px">Sube ejemplos visuales que los vendedores podrán consultar.</div><div class="fields" id="exampleConfig" style="margin-top:10px"><label>Selfie con DPI <input type="file" data-example="selfie_dpi" accept="image/*,.pdf"><button type="button" data-upload-example="selfie_dpi">Guardar</button></label><label>Recibo / domicilio <input type="file" data-example="recibo_domicilio" accept="image/*,.pdf"><button type="button" data-upload-example="recibo_domicilio">Guardar</button></label><label>Firma y huella <input type="file" data-example="firma_huella" accept="image/*,.pdf"><button type="button" data-upload-example="firma_huella">Guardar</button></label><label>Entrega con producto <input type="file" data-example="entrega_producto" accept="image/*,.pdf"><button type="button" data-upload-example="entrega_producto">Guardar</button></label></div><div id="exampleAdminMsg" class="msg"></div></details></div>
<div class="card"><div class="newbar"><div><strong>Nueva solicitud desde administración</strong><div class="msg">Selecciona el vendedor al que quedará vinculada.</div><select id="newSeller"><option value="">Seleccionar vendedor</option></select></div><button id="newCaseAdminBtn" class="yellow">Nueva solicitud</button></div></div>
<div class="card"><div class="grid"><input id="fQ" placeholder="Nombre, DPI, NIT o teléfono"><select id="fStatus"><option value="">Todos los estados</option><option>SUBIDA</option><option value="EN REVISION">EN REVISIÓN</option><option value="REQUIERE DATOS">REQUIERE INFORMACIÓN</option><option>REINGRESADO</option><option>APROBADA</option><option>RECHAZADA</option></select><select id="fProcess"><option value="">Todos los procesos</option><option value="PRECALIFICACION">PRECALIFICACIÓN</option><option value="FORMALIZACION DE CREDITO">FORMALIZACIÓN DE CRÉDITO</option></select><select id="fSeller"><option value="">Todos los vendedores</option></select><select id="fSort"><option value="updated_desc">Más recientes</option><option value="date_asc">Más antiguos</option><option value="name_asc">Nombre A-Z</option><option value="nit_asc">NIT</option></select></div><div class="actions" style="margin-top:9px"><button id="searchBtn">Buscar</button><button id="exportBtn" class="yellow">Descargar Excel completo</button><button id="exportVisibleBtn" class="secondary">Excel · columnas visibles</button><button id="switchSellerBtn" class="secondary">Ir a vendedores</button><button id="logoutBtn" class="secondary">Cerrar sesión</button></div><div id="adminActionMsg" class="msg" role="status" aria-live="polite"></div></div>
<div class="card"><details><summary style="cursor:pointer;font-weight:800">Conexiones y permisos FCB</summary>
  <div class="actions" style="margin-top:12px"><button type="button" class="secondary" id="testZasCoverageBtn">Probar conexión ZasHome · Departamentos y municipios</button><button type="button" class="secondary" id="testFcbBtn">Probar FCB y cargar bodegas</button></div>
  <div id="integrationsTestStatus" class="msg"></div>
  <div class="grid" style="margin-top:10px"><label>Asesor<select id="fcbAccessSeller"><option value="">Seleccionar asesor</option></select></label><label><input type="checkbox" id="fcbAccessEnabled"> Habilitar acceso FCB</label></div>
  <div id="fcbWarehousePermissions" class="fields" style="margin-top:10px"></div><div class="actions" style="margin-top:10px"><button id="saveFcbAccessBtn" type="button">Guardar bodegas del asesor</button></div><div id="fcbAccessMsg" class="msg"></div>
  </details></div>
<div class="card"><details><summary style="cursor:pointer;font-weight:800">Seleccionar columnas visibles</summary><div id="fieldChooser" class="fields" style="margin-top:10px"></div></details></div>
<div class="card table"><table><thead><tr id="headRow"></tr></thead><tbody id="rows"></tbody></table></div><div class="card actions"><button type="button" class="secondary" id="adminPrevPage" disabled>Anterior</button><span id="adminPageInfo" class="msg"></span><button type="button" class="secondary" id="adminNextPage" disabled>Siguiente</button><label>Por página <select id="adminPageSize"><option>10</option><option selected>20</option><option>50</option></select></label><span id="adminListStatus" class="msg" role="status"></span></div>
</div>
<div id="adminAnalysisPanel" class="hidden" role="tabpanel" aria-labelledby="adminAnalysisTab">
<section class="card credit-report" id="creditReport">
  <div class="credit-report-header"><div><h2>Resultados y embudo de créditos</h2><p>Comparación de dos rangos independientes · Fechas de eventos en Guatemala · Un expediente por indicador en cada rango</p></div><div class="credit-report-controls"><label>Vista<select id="creditPeriodType"><option value="day">Por día</option><option value="month" selected>Por mes</option><option value="year">Por año</option></select></label><fieldset class="credit-range-group"><legend>Período A · analizar</legend><label>Desde<input id="creditStartA" type="month" aria-label="Período A desde"></label><label>Hasta<input id="creditEndA" type="month" aria-label="Período A hasta"></label></fieldset><fieldset class="credit-range-group"><legend>Período B · comparar</legend><label>Desde<input id="creditStartB" type="month" aria-label="Período B desde"></label><label>Hasta<input id="creditEndB" type="month" aria-label="Período B hasta"></label></fieldset><input id="creditPeriodValue" type="hidden" value="" aria-hidden="true"><label>Asesor<select id="creditReportSeller"><option value="">Todos los asesores</option></select></label><button id="creditReportRefresh" type="button" class="secondary">Actualizar métricas</button></div></div>
  <div id="creditReportStatus" class="msg" role="status" aria-live="polite">Preparando métricas…</div>
  <div class="report-kpis" id="creditReportKpis"></div>
  <div class="credit-report-table"><table id="creditFunnelTable"><thead><tr><th>Indicador</th><th id="creditCompareCurrent">Período actual</th><th id="creditComparePrevious">Anterior</th><th>Variación</th></tr></thead><tbody id="creditFunnelRows"></tbody></table></div>
  <div class="credit-report-note">Las solicitudes enviadas se contabilizan por el primer envío del Paso 1 y no por su última modificación. “Expedientes con actividad” contabiliza movimientos, no solicitudes nuevas. Las demás etapas usan sus fechas de evento. Los rechazos administrativos se miden por Precalificación y Formalización; se distinguen de los rechazos del cliente. El total de rechazadas reúne los tres motivos sin duplicar casos en un mismo rango. Cada expediente cuenta como máximo una vez por indicador dentro de cada rango. Las tasas corresponden a cohortes de solicitudes enviadas dentro de cada rango. El monto de créditos finalizados es el cupo bancario aprobado, no el precio de catálogo. Los casos históricos sin fecha de envío se señalan de forma explícita.</div>
</section>
<section class="card credit-report" id="creditDepartmentPanel">
  <div class="credit-report-header"><div><h2>Créditos finalizados por departamento</h2><p id="creditDepartmentSubtitle">Solo expedientes con estado CREDITO FINALIZADO CON EXITO, según fecha de cierre administrativo.</p></div></div>
  <div class="credit-report-table"><table><thead id="creditDeptHead"></thead><tbody id="creditDeptRows"></tbody><tfoot id="creditDeptFoot"></tfoot></table></div>
  <div class="credit-report-note" id="creditDeptNote">Los cambios de estado preliminares, ofertas aceptadas y resoluciones bancarias sin cierre no suman créditos finalizados.</div>
</section>
<section class="card credit-report" id="creditSubmissionPanel">
  <div class="credit-report-header"><div><h2>Solicitudes ingresadas por departamento</h2><p id="creditSubmissionSubtitle">Primer envío del Paso 1 · Comparación de períodos A y B</p></div></div>
  <div class="admin-tabs" role="group" aria-label="Reporte de solicitudes por departamento"><button type="button" class="admin-tab active" aria-pressed="true" id="creditSubmittedTab">Ingresadas</button><button type="button" class="admin-tab" aria-pressed="false" id="creditRejectedTab">Rechazadas de las ingresadas</button></div>
  <div class="credit-report-table"><table><thead id="creditSubmissionHead"></thead><tbody id="creditSubmissionRows"></tbody><tfoot id="creditSubmissionFoot"></tfoot></table></div>
  <div class="credit-report-note" id="creditSubmissionNote">Selecciona los rangos y el asesor en Resultados y embudo de créditos.</div>
</section>
<section class="card credit-report" id="processTimingPanel">
  <div class="credit-report-header"><div><h2>¿Dónde se están atrasando los créditos?</h2><p>Diagnóstico de tiempos de proceso · Atención del administrador</p></div></div>
  <div class="credit-report-controls"><label>Desde<input id="timingFrom" type="date"></label><label>Hasta<input id="timingTo" type="date"></label><label>Asesor<select id="timingSeller"><option value="">Todos los asesores</option></select></label><label>Tiempo máximo de referencia (horas)<input id="timingTarget" type="number" min="1" max="720" value="24"></label><button type="button" id="timingLoad">Consultar tiempos</button><button type="button" id="timingExport" class="yellow" disabled>Descargar Excel</button></div>
  <div id="timingStatus" class="msg" role="status" aria-live="polite">Pulsa Consultar tiempos para ver los atrasos.</div>
  <div id="timingSimple" hidden>
  <div id="timingHeadline" class="timing-headline" role="status"></div>
  <div class="report-kpis" id="timingKpis"></div>
  <h3>¿Qué debe atender el administrador primero?</h3>
  <p class="msg" id="timingPriorityNote"></p>
  <div class="actions timing-filters" role="group" aria-label="Filtrar atención administrativa">
    <button type="button" class="secondary" data-timing-view="late" aria-pressed="true">Pendientes atrasados</button>
    <button type="button" class="secondary" data-timing-view="done">Respondidas tarde</button>
    <button type="button" class="secondary" data-timing-view="pending">Todos los pendientes</button>
    <button type="button" class="secondary" data-timing-view="unknown">Sin fecha verificable</button>
    <button type="button" class="secondary" data-timing-view="shared">Banco / cuotas</button>
  </div>
  <div class="credit-report-table timing-priority"><table><thead><tr><th>Cliente / asesor</th><th>Acción pendiente o realizada</th><th>Desde</th><th>Tiempo total</th><th>Atraso sobre referencia</th><th>Situación</th></tr></thead><tbody id="timingPriorityRows"></tbody></table></div>
  <div class="actions"><button type="button" class="secondary" id="timingPriorityPrev">Anterior</button><span id="timingPriorityPage" class="msg"></span><button type="button" class="secondary" id="timingPriorityNext">Siguiente</button></div>
  <h3>¿En qué paso se acumula el atraso?</h3>
  <div class="credit-report-table timing-priority"><table><thead><tr><th>Acción del administrador</th><th>Pendientes</th><th>Ya atrasados</th><th>Mayor espera</th><th>Respondidas tarde</th><th>Tiempo promedio de respuesta</th></tr></thead><tbody id="timingSimpleSummary"></tbody></table></div>
  <p class="credit-report-note">Banco y envío de cuotas se muestran por separado porque incluyen espera externa. El tiempo del vendedor o cliente no se atribuye al administrador. La referencia es editable; se cuentan horas calendario, no horas laborales.</p>
  <details id="timingTechnical"><summary>Ver detalle completo y metodología</summary><p id="timingQuality" class="msg"></p>
  <div class="credit-report-table"><table><thead><tr><th>Procedimiento</th><th>Responsable</th><th>Atenciones</th><th>Promedio h</th><th>P90 h</th><th>Máximo h</th><th>Atendidas fuera de referencia</th><th>Pendientes con fecha</th><th>Pendientes sin fecha</th><th>Pendientes fuera de referencia</th><th>Mayor espera h</th><th>Turnos sin fecha suficiente</th><th>Interrumpidas</th></tr></thead><tbody id="timingSummary"></tbody></table></div>
  <h3>Detalle por expediente y procedimiento</h3><div class="actions"><label>Responsable<select id="timingOwner"><option value="">Todos</option><option>Administrador</option><option>Administrador / banco</option><option>Vendedor / cliente</option></select></label><label>Estado<select id="timingState"><option value="">Todos</option><option>Pendiente</option><option>Atendido</option><option>Interrumpido</option><option>Sin fecha suficiente</option><option>Pendiente sin fecha</option></select></label><button type="button" class="secondary" id="timingPrev">Anterior</button><span id="timingPage" class="msg"></span><button type="button" class="secondary" id="timingNext">Siguiente</button></div>
  <div class="credit-report-table"><table><thead><tr><th>Expediente</th><th>Cliente</th><th>Asesor</th><th>Departamento</th><th>Procedimiento</th><th>Responsable</th><th>Inicio</th><th>Atención</th><th>Horas</th><th>Estado</th><th>Resultado</th><th>Referencia</th></tr></thead><tbody id="timingDetail"></tbody></table></div>
  <div class="credit-report-note">Horas calendario transcurridas (incluyen noches y fines de semana), no horas trabajadas. Se incluyen turnos que coinciden con el rango, con duración desde su inicio real hasta atención o corte. Los pendientes se miden al corte; las consultas históricas reconstruyen la bitácora. P90: 90% de atenciones demoraron como máximo ese tiempo. La referencia de 24 horas es editable y no constituye una meta oficial. Cuotas y respuesta bancaria incluyen espera externa sin fechas separadas; no atribuir todo ese tiempo al administrador. Las correcciones y reingresos abren turnos independientes. Interrupciones y fechas desconocidas no entran en promedios. Excel exporta todo el diagnóstico consultado, no solo la página visible.</div>
  </details></div>
</section>
</div>
</div></div>
<script>
const q=s=>document.querySelector(s);
let __sendProgressCount=0,__sendProgressTimer=null,__sendProgressValue=6;
function showGlobalSendProgress(title="Procesando información…"){const box=document.getElementById("globalSendProgress"),bar=document.getElementById("globalSendBar"),pct=document.getElementById("globalSendPct"),ttl=document.getElementById("globalSendTitle");__sendProgressCount++;if(!box)return;if(ttl)ttl.textContent=title;box.style.display="block";__sendProgressValue=6;if(bar)bar.style.width="6%";if(pct)pct.textContent="6%";clearInterval(__sendProgressTimer);__sendProgressTimer=setInterval(()=>{__sendProgressValue=Math.min(94,__sendProgressValue+Math.max(1,Math.round((96-__sendProgressValue)*.08)));if(bar)bar.style.width=__sendProgressValue+"%";if(pct)pct.textContent=__sendProgressValue+"%"},500)}
function hideGlobalSendProgress(ok=true){__sendProgressCount=Math.max(0,__sendProgressCount-1);if(__sendProgressCount>0)return;clearInterval(__sendProgressTimer);const box=document.getElementById("globalSendProgress"),bar=document.getElementById("globalSendBar"),pct=document.getElementById("globalSendPct");if(bar)bar.style.width="100%";if(pct)pct.textContent="100%";setTimeout(()=>{if(box)box.style.display="none"},ok?350:800)}
function installGlobalSendProgress(){if(window.__credizasProgressFetch)return;window.__credizasProgressFetch=true;const nativeFetch=window.fetch.bind(window);window.fetch=async function(input,init){const method=String(init?.method||"GET").toUpperCase(),url=String(typeof input==="string"?input:(input?.url||"")),importantGet=method==="GET"&&(/\/documents\//.test(url)||/\/api\/(admin|seller)\/cases\/[^/?]+/.test(url)),track=!(["GET","HEAD"].includes(method))||importantGet;if(track)showGlobalSendProgress(method==="GET"?"Cargando información…":"Procesando información…");try{const r=await nativeFetch(input,init);if(track)hideGlobalSendProgress(r.ok);return r}catch(e){if(track)hideGlobalSendProgress(false);throw e}}}
installGlobalSendProgress();
const defs={departamento:"Departamento",municipio:"Municipio",poblado:"Aldea / caserío",tipo_vivienda:"Vivienda",fuente_ingresos:"Fuente ingresos",origen_ingresos:"Origen ingresos",subtipo_ingreso:"Subtipo ingresos",nivel_educacion:"Educación",estado_civil:"Estado civil",fecha_nacimiento:"Fecha nacimiento",cobertura_bda:"Cobertura BDA",pending_for:"Pendiente de",pending_detail:"Siguiente acción",created_at:"Fecha de ingreso",stage1_submitted_at:"Fecha Paso 1",stage2_submitted_at:"Fecha Paso 2",updated_at:"Fecha",nombre:"Cliente",dpi:"DPI",nit:"NIT",telefono:"Teléfono",vendedor:"Vendedor",producto:"Producto",monto:"Monto",ingreso:"Ingreso",proceso:"Proceso actual",estado_precalificacion:"Precalificación",estado_formalizacion:"Formalización",estado_paso3:"Paso 3",detalle:"Detalle",procede:"Qué procede"};let dataRows=[];let visible=["updated_at","nombre","dpi","telefono","vendedor","pending_for","estado_precalificacion","estado_formalizacion","estado_paso3"];const deletedIds=new Set();
function esc(v){return String(v??"").replace(/[&<>\"']/g,s=>({"&":"&amp;","<":"&lt;",">":"&gt;",'\"':"&quot;","'":"&#039;"}[s]))}function money(v){return "Q "+Number(v||0).toLocaleString("es-GT",{minimumFractionDigits:2,maximumFractionDigits:2})}function labelState(v){return v==="REQUIERE DATOS"?"REQUIERE INFORMACIÓN":v==="EN REVISION"?"EN REVISIÓN":v}function labelProcess(v){return v==="FORMALIZACION DE CREDITO"?"Formalización":"Precalificación"}
function initFields(){const box=q("#fieldChooser");box.innerHTML=Object.entries(defs).map(([k,l])=>'<label><input type="checkbox" data-field="'+k+'" '+(visible.includes(k)?'checked':'')+'> '+l+'</label>').join("");box.querySelectorAll("input").forEach(x=>x.onchange=()=>{visible=[...box.querySelectorAll("input:checked")].map(i=>i.dataset.field);render()})}
function display(c,k){if(["updated_at","created_at","stage1_submitted_at","stage2_submitted_at"].includes(k))return c[k]?new Date(c[k]).toLocaleString("es-GT"):"";if(k==="monto"||k==="ingreso")return money(c[k]);if(k==="proceso")return labelProcess(c[k]);if(k==="estado_precalificacion"||k==="estado_formalizacion")return c[k]?labelState(c[k]):"—";return c[k]??""}
function tdClass(k){return ["updated_at","dpi","nit","telefono","proceso","estado_precalificacion","estado_formalizacion","estado_paso3"].includes(k)?"compact":k==="nombre"?"client":""}
function stateClass(v){return v==="APROBADA"?"ok":v==="RECHAZADA"?"bad":v==="REQUIERE DATOS"||v==="REINGRESADO"?"warn":v==="EN REVISION"?"review":""}
function cellHtml(c,k){if(k==="estado_precalificacion"||k==="estado_formalizacion"){const v=c[k]||"";return v?'<span class="status-pill '+stateClass(v)+'">'+esc(labelState(v))+'</span>':'<span class="stage-wait">—</span>'}if(k==="estado_paso3"){const v=c[k]||"";return v?'<span class="status-pill '+(v==="CREDITO FINALIZADO CON EXITO"?"ok":(v==="EVIDENCIA RECIBIDA"?"warn":"review"))+'">'+esc(v)+'</span>':'<span class="stage-wait">—</span>'}return esc(display(c,k))}
function statusOptions(value){return ["SUBIDA","EN REVISION","REQUIERE DATOS","REINGRESADO","APROBADA","RECHAZADA"].map(v=>'<option value="'+v+'" '+(value===v?"selected":"")+'>'+esc(labelState(v))+'</option>').join("")}
function stageEditDetail(value){return '<div class="stage-edit-detail hidden" style="flex-basis:100%;min-width:170px"><label style="display:block;font-size:11px;font-weight:700">Información que debe corregir el vendedor / motivo<textarea data-stage-detail rows="3" style="width:100%;box-sizing:border-box;margin-top:4px" placeholder="Escribe el parámetro que debe corregir">'+esc(value||"")+'</textarea></label></div><div data-stage-error role="alert" style="flex-basis:100%;color:#b91c1c;font-size:12px;white-space:normal"></div>'}
function stageControlView(c){
  const p1=c.estado_precalificacion||"SUBIDA",p2=c.estado_formalizacion||"",formalEnabled=(p1==="APROBADA"&&Boolean(c.paso3_ratificado))||Boolean(c.tiene_paso2),p1Detail=c.detalle_precalificacion||"",p2Detail=c.detalle_formalizacion||"";
  const activeStage=p1==="APROBADA"&&Boolean(c.paso3_ratificado)?"FORMALIZACION DE CREDITO":"PRECALIFICACION";
  const activeTitle=activeStage==="PRECALIFICACION"?"Precalificación":"Formalización";
  const activeValue=activeStage==="PRECALIFICACION"?p1:(p2||"REQUIERE DATOS");
  const activeDetail=activeStage==="PRECALIFICACION"?p1Detail:p2Detail;
  const activeReply=activeStage==="PRECALIFICACION"?c.respuesta_vendedor_precalificacion:c.respuesta_vendedor_formalizacion;
  const selector=activeStage==="PRECALIFICACION"?"data-state-p1":"data-state-p2";
  const historical='<div class="all-stage-editor hidden" data-all-stage-editor="'+esc(c.id)+'" style="margin-top:8px;border-top:1px dashed #cbd5e1;padding-top:8px">'+
    '<div class="stage-control-title">Editar pasos / estados anteriores</div>'+
    '<div class="stage-control-row" style="margin-top:6px"><span class="process-label">Precalificación</span><select data-state-p1-all="'+esc(c.id)+'">'+statusOptions(p1)+'</select>'+stageEditDetail(p1Detail)+'<button data-save-stage-all="PRECALIFICACION" data-save-id="'+esc(c.id)+'">Guardar</button><button type="button" class="secondary" data-open-step="1" data-open-id="'+esc(c.id)+'">Abrir Paso 1</button></div>'+
    (formalEnabled?'<div class="stage-control-row" style="margin-top:6px"><span class="process-label">Formalización</span><select data-state-p2-all="'+esc(c.id)+'">'+statusOptions(p2||c.estado_formalizacion_guardado||"REQUIERE DATOS")+'</select>'+stageEditDetail(p2Detail)+'<button data-save-stage-all="FORMALIZACION DE CREDITO" data-save-id="'+esc(c.id)+'">Guardar</button><button type="button" class="secondary" data-open-step="2" data-open-id="'+esc(c.id)+'">Abrir Paso 2</button></div>':'')+
    '</div>';
  return '<td class="control-cell"><div class="stage-control"><div class="stage-control-head"><span class="stage-control-title">'+activeTitle+'</span><span class="status-pill '+stateClass(activeValue)+'">'+esc(labelState(activeValue))+'</span></div>'+
    '<div class="stage-control-row state-editor hidden" data-active-editor="'+esc(c.id)+'"><select '+selector+'="'+esc(c.id)+'">'+statusOptions(activeValue)+'</select>'+stageEditDetail(activeDetail)+'<button data-save-stage="'+activeStage+'" data-save-id="'+esc(c.id)+'">Guardar</button></div>'+
    (activeDetail?'<div class="msg"><strong>Detalle:</strong> '+esc(activeDetail)+'</div>':'')+
    (activeReply?'<div class="procede"><strong>Respuesta vendedor:</strong> '+esc(activeReply)+'</div>':'')+
    '<button type="button" class="secondary" data-toggle-state-edit="'+esc(c.id)+'" style="margin-top:6px">Editar estado</button>'+((p1==="APROBADA"&&!c.cerrado&&!c.paso3_banco&&!c.paso3_evidencia&&!c.paso3_finalizado)?'<button type="button" class="yellow" data-return-p1="'+esc(c.id)+'" style="margin-top:6px">Solicitar corrección de Precalificación</button>':'')+'</div>'+(p1!=="APROBADA"&&c.tiene_paso2?'<div class="stage-wait">Formalización en pausa · Documentos conservados</div>':'')+historical+(c.cerrado?'<div class="closed">Expediente cerrado</div>':'')+'</td>';
}
function nextAdminAction(c){
  if(c.estado_precalificacion==="REQUIERE DATOS")return '<span class="stage-wait"><strong>Esperando corrección de Precalificación por el vendedor</strong></span>';
  if(["SUBIDA","REINGRESADO","EN REVISION"].includes(c.estado_precalificacion)&&c.estado_paso3!=="SOLICITUD RETOMADA")return '<button data-open-step="1" data-open-id="'+esc(c.id)+'" class="yellow">Revisar Precalificación</button>';
  if(c.estado_paso3==="SOLICITUD RETOMADA"&&["SUBIDA","REINGRESADO","EN REVISION"].includes(c.estado_precalificacion))return '<div class="stage-wait"><strong>Solicitud retomada por vendedor</strong></div><button data-open-step="1" data-open-id="'+esc(c.id)+'" class="yellow">Revisar solicitud retomada</button>';
  if(c.estado_precalificacion==="RECHAZADA"||c.estado_formalizacion==="RECHAZADA"||c.estado_paso3==="CREDITO NO ACEPTADO POR CLIENTE")return '';
  if(c.estado_paso3==="CLIENTE NO ENVIA DATOS")return '<span class="stage-wait"><strong>No envía datos · Pendiente del vendedor</strong></span>';
  if(c.estado_paso3==="CLIENTE NO CONTESTA")return '<span class="stage-wait"><strong>Esperando contacto del vendedor</strong></span>';
  if(c.estado_precalificacion==="APROBADA"&&!c.paso3_ratificado)return '<button data-stage3="'+esc(c.id)+'" class="yellow" style="font-size:11px;padding:9px 12px">⚡ Enviar / revisar cuotas</button>';
  if(c.estado_precalificacion==="APROBADA"&&c.paso3_ratificado&&!c.tiene_paso2)return '<button data-stage3="'+esc(c.id)+'" class="secondary" style="font-size:11px;padding:9px 12px">✓ Cuotas ratificadas</button>';
  if(c.tiene_paso2&&["SUBIDA","REINGRESADO"].includes(c.estado_formalizacion))return '<button data-open-step="2" data-open-id="'+esc(c.id)+'" class="yellow" style="font-size:11px;padding:9px 12px">⚡ Revisar Formalización</button>';
  if(c.tiene_paso2&&c.estado_formalizacion==="EN REVISION")return '<span class="stage-wait"><strong>Formalización en revisión</strong></span>';
  if(c.tiene_paso2&&c.estado_formalizacion==="REQUIERE DATOS")return '<span class="stage-wait"><strong>Esperando corrección del vendedor</strong></span>';
  if(c.estado_formalizacion==="APROBADA")return '<button data-stage3="'+esc(c.id)+'" class="yellow" style="font-size:11px;padding:9px 12px">⚡ Paso 3 · Banco y firma</button>';
  return '';
}
function render(){
  q("#headRow").innerHTML=visible.map(k=>'<th>'+esc(defs[k])+'</th>').join("")+'<th>Estados</th><th>PDF</th><th>Qué hacer ahora</th><th>Configuración</th>';
  q("#rows").innerHTML=dataRows.map(c=>{
    const controls=stageControlView(c);
    const next=nextAdminAction(c)||'<span class="stage-wait">'+esc(c.pending_detail||"Sin acción pendiente")+'</span>';
    const config='<details class="config-menu"><summary>⚙ Configuración</summary><div class="actions" style="margin-top:7px"><button data-edit-steps="'+esc(c.id)+'" class="secondary">Editar pasos / estados</button><button data-edit="'+esc(c.id)+'" class="secondary">Editar paso activo</button><button data-delete="'+esc(c.id)+'" class="danger">Eliminar</button></div><details style="margin-top:10px"><summary>Bitácora y fechas ('+((c.history_tail||[]).length)+')</summary><div style="max-height:270px;overflow:auto;padding:9px 2px">'+(c.history_tail||[]).map(h=>'<div class="msg" style="border-bottom:1px solid #ddd;padding:5px 0"><strong>'+esc(display({updated_at:h.at},"updated_at"))+'</strong> · '+esc(h.event||"ACTUALIZACION").replace(/_/g," ")+' · '+esc(h.actor==="admin"?"Administrador":h.actor==="seller"?"Vendedor":"Sistema")+(h.to_state?' · '+esc(h.to_state):'')+(h.pending_for?' · Pendiente: '+esc(h.pending_for):'')+'</div>').join("")+'</div></details></details>';
    return '<tr>'+visible.map(k=>'<td class="'+tdClass(k)+'">'+cellHtml(c,k)+'</td>').join("")+controls+'<td class="pdfs">'+(c.pdf_stage1?'<a href="/api/admin/pdf/'+encodeURIComponent(c.id)+'/stage1" target="_blank">P1</a>':'')+(c.pdf_final?'<a href="/api/admin/pdf/'+encodeURIComponent(c.id)+'/final" target="_blank">P2</a>':'')+'</td><td>'+next+'</td><td>'+config+'</td></tr>';
  }).join("");
  q("#rows").querySelectorAll("[data-toggle-state-edit]").forEach(b=>b.onclick=()=>{const tr=b.closest("tr"),ed=tr?.querySelector("[data-active-editor]");if(!ed)return;const opening=ed.classList.contains("hidden");ed.classList.toggle("hidden",!opening);b.textContent=opening?"Cancelar edición":"Editar estado"});
  q("#rows").querySelectorAll(".stage-control-row select").forEach(el=>{el.onchange=()=>updateStageDetailEditor(el);updateStageDetailEditor(el)});
  q("#rows").querySelectorAll("[data-return-p1]").forEach(b=>b.onclick=()=>{const tr=b.closest("tr"),panel=tr?.querySelector("[data-all-stage-editor]"),select=panel?.querySelector("[data-state-p1-all]");if(!panel||!select)return;panel.classList.remove("hidden");select.value="REQUIERE DATOS";updateStageDetailEditor(select);const input=select.closest(".stage-control-row").querySelector("[data-stage-detail]");if(input){input.value="";input.focus()}});
  q("#rows").querySelectorAll("[data-save-stage]").forEach(b=>b.onclick=()=>saveStageState(b.dataset.saveId,b.dataset.saveStage,b));
  q("#rows").querySelectorAll("[data-save-stage-all]").forEach(b=>b.onclick=()=>saveStageState(b.dataset.saveId,b.dataset.saveStageAll,b,true));
  q("#rows").querySelectorAll("[data-edit-steps]").forEach(b=>b.onclick=()=>{const tr=b.closest("tr"),panel=tr?.querySelector("[data-all-stage-editor]");if(panel)panel.classList.toggle("hidden")});
  q("#rows").querySelectorAll("[data-open-step]").forEach(b=>b.onclick=()=>location.href="/?admin=1&case_id="+encodeURIComponent(b.dataset.openId)+"&stage="+encodeURIComponent(b.dataset.openStep));
  q("#rows").querySelectorAll("[data-edit]").forEach(b=>b.onclick=()=>location.href="/?admin=1&case_id="+encodeURIComponent(b.dataset.edit));
  q("#rows").querySelectorAll("[data-delete]").forEach(b=>b.onclick=()=>deleteCase(b.dataset.delete));
  q("#rows").querySelectorAll("[data-stage3]").forEach(b=>b.onclick=()=>location.href="/?admin=1&case_id="+encodeURIComponent(b.dataset.stage3)+"&stage=3");
}
let creditDashboardInitialized=false,creditDashboardReq=0;
const creditMetricOrder=['actividad','ingresadas','precalificacion_aprobada','precalificacion_rechazada','cuotas_enviadas','cliente_acepta','cliente_no_responde','cliente_no_envia_datos','documentos_retomados','contacto_retomado','cliente_rechaza','formalizacion_enviada','formalizacion_aprobada','formalizacion_rechazada','rechazo_administrativo','rechazadas_total','banco_registrado','finalizados','monto_finalizado'];
function creditGTToday(){const pieces=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Guatemala',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));return pieces.year+'-'+pieces.month+'-'+pieces.day}
function creditPeriodLabel(key,type){if(type==='year')return String(key);const d=new Date((type==='month'?key+'-01':key)+'T12:00:00Z');return new Intl.DateTimeFormat('es-GT',{timeZone:'UTC',year:type==='month'?'numeric':undefined,month:type==='month'?'short':'short',day:type==='day'?'numeric':undefined}).format(d)}
function creditFmtCount(n){return Number(n||0).toLocaleString('es-GT')}
function creditFmtMoney(n){return 'Q'+Number(n||0).toLocaleString('es-GT',{minimumFractionDigits:2,maximumFractionDigits:2})}
function creditDifference(current,previous,bad=false){if(!previous)return current?'Nuevo':'—';const d=100*(current-previous)/previous;return (d>0?'+':'')+d.toFixed(1)+'%'}
function creditDeltaClass(current,previous,bad=false){if(current===previous)return '';const positive=current>previous;return (bad?positive:!positive)?'chg-bad':'chg-good'}
function creditRangeLabel(range,type){return range.start===range.end?creditPeriodLabel(range.start,type):creditPeriodLabel(range.start,type)+' al '+creditPeriodLabel(range.end,type)}
let creditSubmissionData=null,creditSubmissionView='ingresadas';
function selectCreditSubmission(view){
  creditSubmissionView=view==='rechazadas'?'rechazadas':'ingresadas';
  for(const [id,kind] of [['#creditSubmittedTab','ingresadas'],['#creditRejectedTab','rechazadas']]){
    const el=q(id);el?.classList?.toggle('active',creditSubmissionView===kind);el?.setAttribute?.('aria-pressed',String(creditSubmissionView===kind));
  }
  renderCreditSubmission();
}
function renderCreditSubmission(){
  const data=creditSubmissionData;if(!data)return;
  const rejected=creditSubmissionView==='rechazadas',base=data.department_submissions,report=rejected?data.department_rejections:base;
  if(!base||!report)return;
  const keys=data.periods,kind=rejected?'Rechazadas':'Ingresadas',period=creditRangeLabel(data.range_a,data.type),unit=data.type==='day'?'día':data.type==='month'?'mes':'año';
  q('#creditSubmissionSubtitle').textContent=(rejected?'Solicitudes del rango de ingreso que actualmente están rechazadas':'Solicitudes ingresadas por primer envío del Paso 1')+' · '+unit+' de ingreso · A: '+period+' · B: '+creditRangeLabel(data.range_b,data.type);
  const headings=[kind+' A',kind+' B','Variación',...(rejected?['Ingresadas A','% rechazo A','Ingresadas B','% rechazo B']:[]),'Monto solicitado A','Monto solicitado B'];
  q('#creditSubmissionHead').innerHTML='<tr><th scope="col">Departamento</th>'+keys.map(k=>'<th scope="col" class="num">'+esc(creditPeriodLabel(k,data.type))+'</th>').join('')+headings.map(h=>'<th scope="col" class="num">'+esc(h)+'</th>').join('')+'</tr>';
  const baseByDep=new Map(base.rows.map(row=>[row.department,row]));
  const percent=(n,d)=>d?(100*n/d).toFixed(1)+'%':'—';
  const cell=(value)=>'<td class="num">'+esc(value)+'</td>';
  const rowCells=(a,b,amountA,amountB,baseA,baseB)=>cell(creditFmtCount(a))+cell(creditFmtCount(b))+'<td class="num '+creditDeltaClass(a,b,rejected)+'">'+esc(creditDifference(a,b))+'</td>'+(rejected?cell(creditFmtCount(baseA))+cell(percent(a,baseA))+cell(creditFmtCount(baseB))+cell(percent(b,baseB)):'')+cell(creditFmtMoney(amountA))+cell(creditFmtMoney(amountB));
  q('#creditSubmissionRows').innerHTML=report.rows.length?report.rows.map(row=>{const all=baseByDep.get(row.department)||{};return '<tr><th scope="row">'+esc(row.department)+'</th>'+row.counts.map(v=>cell(creditFmtCount(v))).join('')+rowCells(row.current,row.previous,row.current_amount,row.previous_amount,all.current||0,all.previous||0)+'</tr>'}).join(''):'<tr><td colspan="'+(1+keys.length+headings.length)+'" class="report-empty">Sin solicitudes para los filtros seleccionados.</td></tr>';
  q('#creditSubmissionFoot').innerHTML='<tr><th scope="row">TOTAL</th>'+report.totals.map(v=>cell(creditFmtCount(v))).join('')+rowCells(report.total_a,report.total_b,report.amount_a,report.amount_b,base.total_a,base.total_b)+'</tr>';
  q('#creditSubmissionNote').textContent=(rejected?'Incluye rechazos administrativos y del cliente de las solicitudes ingresadas en cada rango que siguen rechazadas. No incluye solicitudes reabiertas ni las que esperan documentos o respuesta. Cada expediente cuenta una vez. La fecha es la de ingreso, no la de rechazo. Los rechazos por fecha de evento se conservan en el embudo. ':'Cada expediente cuenta una vez, en la fecha del primer envío. ')+ 'El monto es el total solicitado registrado en Paso 1 (no el cupo aprobado). '+((report.unknown_a||report.unknown_b)?'Solicitudes sin monto válido: A='+report.unknown_a+', B='+report.unknown_b+'; se cuentan, pero no se suman al monto. ':'')+((data.legacy_submissions_current||data.legacy_submissions_previous)?'Incluye fechas históricas de ingreso aproximadas, indicadas en el resumen de Análisis. ':'')+'Se aplican los rangos y el filtro de asesor del panel superior.';
}
function creditReportRender(data){
  const type=data.type,labels=data.metric_labels,m=data.metrics,labA=creditRangeLabel(data.range_a,type),labB=creditRangeLabel(data.range_b,type);
  q('#creditReportStatus').textContent='✓ Período A: '+labA+' · Período B: '+labB+' · '+creditFmtCount(data.records_scanned)+' expedientes en base analizados · '+data.timezone+' · Enviados A: '+creditFmtCount(m.ingresadas.current)+' · Enviados B: '+creditFmtCount(m.ingresadas.previous);
  q('#creditCompareCurrent').textContent='A · '+labA;
  q('#creditComparePrevious').textContent='B · '+labB;
  const kpis=[['ingresadas','Solicitudes enviadas · A',''],['actividad','Expedientes con actividad · A',''],['rechazadas_total','Solicitudes rechazadas · A','pending'],['rechazo_administrativo','Rechazadas por administrador · A','pending'],['finalizados','Créditos finalizados · A','highlight'],['monto_finalizado','Monto autorizado finalizado · A','highlight'],['cliente_no_responde','Clientes sin respuesta registrada · A','pending'],['cliente_no_envia_datos','Clientes que no envían datos · A','pending']];
  q('#creditReportKpis').innerHTML=kpis.map(([k,l,style])=>'<div class="report-kpi '+style+'"><span>'+esc(l)+'</span><strong>'+esc(k==='monto_finalizado'?creditFmtMoney(m[k].current):creditFmtCount(m[k].current))+'</strong><span>Período B: '+esc(k==='monto_finalizado'?creditFmtMoney(m[k].previous):creditFmtCount(m[k].previous))+'</span></div>').join('');
  const eventRows=creditMetricOrder.map(key=>{const x=m[key],isMoney=key==='monto_finalizado',bad=['cliente_no_responde','cliente_no_envia_datos','cliente_rechaza','precalificacion_rechazada','formalizacion_rechazada','rechazo_administrativo','rechazadas_total'].includes(key);return '<tr><td>'+esc(labels[key])+'</td><td class="num">'+esc(isMoney?creditFmtMoney(x.current):creditFmtCount(x.current))+'</td><td class="num">'+esc(isMoney?creditFmtMoney(x.previous):creditFmtCount(x.previous))+'</td><td class="num '+creditDeltaClass(x.current,x.previous,bad)+'">'+esc(creditDifference(x.current,x.previous,bad))+'</td></tr>'}).join('');
  const efficiency=[['% Precalificación aprobada','aprobadas','ingresadas'],['% Aceptación de oferta','aceptadas','con_oferta'],['% Formalización enviada','formalizadas','aceptadas'],['% Crédito finalizado','finalizadas','formalizadas']];
  const rate=(n,d)=>d?(100*n/d).toFixed(1)+'%':'—';
  const efficiencyRows='<tr class="credit-section-row"><td colspan="4">Eficiencia · Cohortes enviadas en cada rango (avance acumulado a la fecha)</td></tr>'+efficiency.map(([name,num,den])=>'<tr><td>'+esc(name)+'</td><td class="num">'+rate(data.cohorts.current[num],data.cohorts.current[den])+'</td><td class="num">'+rate(data.cohorts.previous[num],data.cohorts.previous[den])+'</td><td class="num">—</td></tr>').join('');
  q('#creditFunnelRows').innerHTML=eventRows+efficiencyRows;
  const keys=data.periods,max=Math.max(1,...data.departments.flatMap(r=>r.counts));
  q('#creditDepartmentSubtitle').textContent='Cierres reales por '+(type==='day'?'día':type==='month'?'mes':'año')+' del rango A ('+labA+'). Totales A y B comparables por departamento.';
  q('#creditDeptHead').innerHTML='<tr><th scope="col">Departamento</th>'+keys.map(k=>'<th scope="col" class="num">'+esc(creditPeriodLabel(k,type))+'</th>').join('')+'<th scope="col" class="num">Total A</th><th scope="col" class="num">Total B</th><th scope="col" class="num">Variación</th><th scope="col" class="num">Monto A</th></tr>';
  const cellClass=(value,idx)=>'num'+(idx===keys.length-1?' selected':'');
  q('#creditDeptRows').innerHTML=data.departments.length?data.departments.map(row=>'<tr><th scope="row">'+esc(row.department)+'</th>'+row.counts.map((v,i)=>'<td class="'+cellClass(v,i)+'">'+creditFmtCount(v)+(v?'<div class="report-cell-bar"><i style="width:'+Math.round(v/max*100)+'%"></i></div>':'')+'</td>').join('')+'<td class="num">'+creditFmtCount(row.current)+'</td><td class="num">'+creditFmtCount(row.previous)+'</td><td class="num '+creditDeltaClass(row.current,row.previous)+'">'+esc(creditDifference(row.current,row.previous))+'</td><td class="num">'+esc(creditFmtMoney(row.current_amount))+'</td></tr>').join(''):'<tr><td colspan="'+(keys.length+5)+'" class="report-empty">No se encontraron departamentos para las solicitudes registradas.</td></tr>';
  q('#creditDeptFoot').innerHTML='<tr><th scope="row">TOTAL</th>'+data.totals.map(v=>'<td class="num">'+creditFmtCount(v)+'</td>').join('')+'<td class="num">'+creditFmtCount(data.total_a)+'</td><td class="num">'+creditFmtCount(data.total_b)+'</td><td class="num">'+esc(creditDifference(data.total_a,data.total_b))+'</td><td class="num">'+esc(creditFmtMoney(m.monto_finalizado.current))+'</td></tr>';
  const warnings=[];if(data.undated_finalized)warnings.push(data.undated_finalized+' créditos finalizados históricos sin fecha fiable de cierre (no asignados a períodos)');if(data.undated_submissions)warnings.push(data.undated_submissions+' expedientes Paso 1 sin fecha de envío ni creación válida');if(data.legacy_submissions_current||data.legacy_submissions_previous)warnings.push('fechas estimadas de envío con fecha de creación por faltar registro histórico: A='+data.legacy_submissions_current+', B='+data.legacy_submissions_previous);if(data.unknown_amount)warnings.push(data.unknown_amount+' créditos cerrados en A sin monto bancario registrado');if(data.undated_rejections)warnings.push(data.undated_rejections+' expedientes rechazados sin fecha fiable de rechazo');if(data.estimated_rejections_current||data.estimated_rejections_previous)warnings.push('rechazos históricos fechados mediante última actualización (fecha aproximada): A='+data.estimated_rejections_current+', B='+data.estimated_rejections_previous);
  q('#creditDeptNote').textContent='Estado requerido: CREDITO FINALIZADO CON EXITO. Se contabilizan por fecha de cierre administrativo. '+(warnings.length?'Advertencias: '+warnings.join('; ')+'.':'Fechas de envío y cierre registradas para los casos mostrados.')+' Rechazadas actualmente: '+creditFmtCount(data.currently_rejected)+'; en espera de respuesta actualmente: '+creditFmtCount(data.active_no_answer)+'; en espera de documentos actualmente: '+creditFmtCount(data.active_no_documents)+' (total de base del asesor elegido).';
  creditSubmissionData=data;renderCreditSubmission();
}
async function refreshCreditAnalytics(){
  const type=q('#creditPeriodType').value,seller=q('#creditReportSeller').value,seq=++creditDashboardReq;
  const startA=q('#creditStartA').value,endA=q('#creditEndA').value,startB=q('#creditStartB').value,endB=q('#creditEndB').value;
  q('#creditReportStatus').textContent='Calculando métricas de los dos rangos…';
  try{const url=new URL('/api/admin/analytics',location.origin);url.searchParams.set('type',type);for(const [k,v] of [['start_a',startA],['end_a',endA],['start_b',startB],['end_b',endB]])url.searchParams.set(k,v);if(seller)url.searchParams.set('seller_id',seller);
    const r=await fetch(url,{cache:'no-store'}),d=await r.json();if(seq!==creditDashboardReq)return;if(!r.ok)throw Error(d.error||'No se pudieron obtener las métricas');creditReportRender(d);
  }catch(e){if(seq!==creditDashboardReq)return;q('#creditReportStatus').textContent='⚠ '+e.message;q('#creditReportKpis').innerHTML='';q('#creditFunnelRows').innerHTML='';q('#creditDeptRows').innerHTML='';q('#creditDeptFoot').innerHTML='';creditSubmissionData=null;for(const id of ['#creditSubmissionHead','#creditSubmissionRows','#creditSubmissionFoot'])q(id).innerHTML='';q('#creditSubmissionNote').textContent='No se pudieron actualizar las solicitudes.';}
}
function creditChangePeriod(){
  const type=q('#creditPeriodType').value,today=creditGTToday(),key=type==='day'?today:type==='year'?today.slice(0,4):today.slice(0,7);
  function previousKey(){const d=new Date(today+'T12:00:00Z');if(type==='day')d.setUTCDate(d.getUTCDate()-1);if(type==='month')d.setUTCMonth(d.getUTCMonth()-1);if(type==='year')d.setUTCFullYear(d.getUTCFullYear()-1);const v=d.toISOString().slice(0,10);return type==='day'?v:type==='month'?v.slice(0,7):v.slice(0,4)}
  const prev=previousKey();
  for(const [id,value] of [['#creditStartA',key],['#creditEndA',key],['#creditStartB',prev],['#creditEndB',prev]]){
    const el=q(id);el.type=type==='day'?'date':type==='year'?'number':'month';el.min=type==='year'?'2000':'';el.max=type==='year'?'2100':'';el.value=value;
  }
  q('#creditPeriodValue').value=key;
  refreshCreditAnalytics();
}
let timingData=null,timingPage=1,timingSeq=0,timingView="late",timingPriorityPage=1;
const timingNum=v=>v===null||v===undefined?'—':Number(v).toLocaleString('es-GT',{maximumFractionDigits:2});
const timingDate=v=>v?new Date(v).toLocaleString('es-GT',{timeZone:'America/Guatemala'}):'—';
// Plain-language presentation only; the V23.21 measurement engine remains unchanged.
const timingActions={p1:'Revisar solicitud inicial (Precalificación)',p2:'Revisar documentos del cliente (Formalización)',pdf:'Subir los documentos para firmar',final:'Revisar evidencia y finalizar crédito',quotes:'Gestionar y enviar cuotas',bank:'Registrar respuesta del banco'};
function timingAction(r){return timingActions[r.procedure]||r.label;}
function timingDuration(v){if(v===null||v===undefined||!Number.isFinite(v))return 'Sin fecha';const mins=Math.round(Math.max(0,v)*60),days=Math.floor(mins/1440),h=Math.floor(mins%1440/60),m=mins%60;return [days?days+' d':'',h?h+' h':'',m?m+' min':''].filter(Boolean).join(' ')||(v>0?'Menos de 1 min':'0 min');}
function timingIsOpen(r){return r.status==='Pendiente'||r.status==='Pendiente sin fecha';}
function timingSituation(r){if(r.status==='Pendiente sin fecha'||r.status==='Sin fecha suficiente')return 'No se puede medir';if(r.status==='Interrumpido')return 'Interrumpida';if(r.status==='Pendiente')return r.over_target?'Atrasada':'Dentro del plazo';return r.over_target?'Respondida tarde':'Respondida a tiempo';}
function timingDelay(r,d){return r.hours===null||r.over_target===null||r.status==='Interrumpido'?null:r.over_target?Math.max(0,r.hours-d.target_hours):0;}
function timingDelayText(r,d){const delay=timingDelay(r,d);return delay===null?'No medible':r.over_target&&delay===0?'Menos de 1 min':timingDuration(delay);}
function timingPriorityRows(d,view){const rows=d.rows.filter(r=>view==='shared'?r.owner==='Administrador / banco'&&(timingIsOpen(r)||r.status==='Atendido'&&r.over_target===true):r.owner==='Administrador'&&(view==='late'?r.status==='Pendiente'&&r.over_target===true:view==='done'?r.status==='Atendido'&&r.over_target===true:view==='pending'?timingIsOpen(r):view==='unknown'?r.hours===null:false));return rows.sort((a,b)=>Number(timingIsOpen(b))-Number(timingIsOpen(a))||(b.hours??-1)-(a.hours??-1)||a.case_id.localeCompare(b.case_id));}
function timingRenderPriority(){if(!timingData)return;const d=timingData,rows=timingPriorityRows(d,timingView),pages=Math.max(1,Math.ceil(rows.length/20));timingPriorityPage=Math.min(pages,Math.max(1,timingPriorityPage));
 document.querySelectorAll('[data-timing-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.timingView===timingView)));
 const notes={late:'Solicitudes sin respuesta que ya superaron '+d.target_hours+' horas. Las más antiguas primero.',done:'Gestiones que ya se resolvieron, pero tardaron más de '+d.target_hours+' horas.',pending:'Todas las gestiones que esperaban al administrador al corte, incluso si aún están dentro del plazo.',unknown:'No hay fechas suficientes para calcular el tiempo. No se consideran a tiempo ni atrasadas.',shared:'Gestiones de cuotas y banco pendientes o respondidas tarde. No es posible separar la espera del banco.'};q('#timingPriorityNote').textContent=notes[timingView];
 q('#timingPriorityRows').innerHTML=rows.slice((timingPriorityPage-1)*20,timingPriorityPage*20).map(r=>'<tr><td><strong>'+esc(r.customer||'Cliente sin nombre')+'</strong><small>Asesor: '+esc(r.seller||'Sin asesor')+'</small></td><td>'+esc(timingAction(r))+(r.status==='Atendido'?'<small>Resultado: '+esc(r.outcome)+'</small>':'')+'</td><td>'+esc(timingDate(r.start_at))+(r.end_at?'<small>Atendida: '+esc(timingDate(r.end_at))+'</small>':'')+'</td><td>'+esc(timingDuration(r.hours))+'</td><td class="'+(r.over_target===true?'timing-late':'timing-muted')+'">'+esc(timingDelayText(r,d))+'</td><td>'+esc(timingSituation(r))+'</td></tr>').join('')||'<tr><td colspan="6">'+esc(timingView==='late'?'No hay pendientes con atraso medible en este corte.':'No hay gestiones en esta vista.')+'</td></tr>';
 q('#timingPriorityPage').textContent=rows.length+' gestiones · Página '+timingPriorityPage+' de '+pages;q('#timingPriorityPrev').disabled=timingPriorityPage===1;q('#timingPriorityNext').disabled=timingPriorityPage===pages;
}
function timingRenderSimple(d){const admin=d.summary.filter(r=>r.owner==='Administrador'),sum=k=>admin.reduce((n,r)=>n+r[k],0),late=sum('pending_over'),doneLate=sum('completed_over'),pending=sum('pending')+sum('pending_unknown'),unknown=sum('pending_unknown'),longest=timingPriorityRows(d,'pending').find(r=>r.hours!==null),top=[...admin].sort((a,b)=>b.pending_over-a.pending_over||(b.pending_max_hours??-1)-(a.pending_max_hours??-1))[0];
 const head=q('#timingHeadline');head.className='timing-headline '+(late?'late':unknown?'':'clear');head.textContent=late?'Hay '+late+' gestiones atrasadas de '+pending+' pendientes de Administración al corte. Prioridad: '+timingAction({procedure:top.id,label:top.label})+'.':unknown?'No hay atrasos medibles, pero '+unknown+' pendientes no tienen fecha verificable.':'No hay pendientes administrativos atrasados con las fechas disponibles al corte.';
 q('#timingKpis').innerHTML=[['Pendientes de respuesta',pending,'Esperando al administrador'],['Pendientes atrasados',late,'Requieren atención prioritaria'],['Respondidas tarde',doneLate,'Ya atendidas, fuera del plazo'],['Mayor espera pendiente',longest?timingDuration(longest.hours):'—',unknown?unknown+' pendientes sin fecha verificable':'Tiempo total transcurrido']].map(([k,v,n],i)=>'<div class="report-kpi '+(i===1&&late?'pending':'')+'"><span>'+esc(k)+'</span><strong>'+esc(v)+'</strong><small>'+esc(n)+'</small></div>').join('');
 q('#timingSimpleSummary').innerHTML=[...admin].sort((a,b)=>b.pending_over-a.pending_over||b.completed_over-a.completed_over).map(r=>'<tr>'+[timingAction({procedure:r.id,label:r.label}),r.pending+r.pending_unknown,r.pending_over,r.pending_max_hours===null?'—':timingDuration(r.pending_max_hours),r.completed_over,r.average_hours===null?'—':timingDuration(r.average_hours)].map((v,i)=>'<td'+(i===2&&r.pending_over||i===4&&r.completed_over?' class="timing-late"':'')+'>'+esc(v)+'</td>').join('')+'</tr>').join('');q('#timingSimple').hidden=false;timingRenderPriority();}
function timingRenderDetail(){
 const rows=(timingData?.rows||[]).filter(r=>(!q('#timingOwner').value||r.owner===q('#timingOwner').value)&&(!q('#timingState').value||r.status===q('#timingState').value));
 const pages=Math.max(1,Math.ceil(rows.length/20));timingPage=Math.min(pages,Math.max(1,timingPage));
 q('#timingPage').textContent=rows.length+' turnos · Página '+timingPage+' de '+pages;q('#timingPrev').disabled=timingPage===1;q('#timingNext').disabled=timingPage===pages;
 q('#timingDetail').innerHTML=rows.slice((timingPage-1)*20,timingPage*20).map(r=>'<tr>'+[r.case_id,r.customer,r.seller,r.department,r.label,r.owner,timingDate(r.start_at),timingDate(r.end_at),timingNum(r.hours),r.status,r.outcome,r.over_target===null?'Sin fecha':r.over_target?'Supera referencia':'Dentro de referencia'].map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('');
}
function timingRender(d){timingData=d;timingPage=1;
 timingView="late";timingPriorityPage=1;timingRenderSimple(d);
 q('#timingSummary').innerHTML=d.summary.map(r=>'<tr'+(r.pending_over>0&&r.owner==='Administrador'?' style="background:#fff1df"':'')+'>'+[r.label,r.owner,r.completed,timingNum(r.average_hours),timingNum(r.p90_hours),timingNum(r.max_hours),r.completed_over,r.pending,r.pending_unknown,r.pending_over,timingNum(r.pending_max_hours),r.unknown,r.interrupted].map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('');
 q('#timingStatus').textContent='Datos al '+timingDate(d.as_of)+' · '+d.records_scanned+' expedientes revisados · Referencia: '+d.target_hours+' h'+(d.quality.historical_reconstruction?' · Consulta histórica (no es el pendiente actual)':'')+'.'+(d.quality.unknown_intervals||d.quality.truncated_histories||d.quality.invalid_timestamps||d.quality.undated_current_milestones?' Atención: hay información histórica incompleta; consulta el detalle y las advertencias.':'');q('#timingQuality').textContent=d.quality.unknown_intervals+' turnos sin fecha suficiente · '+d.quality.truncated_histories+' bitácoras posiblemente truncadas · '+d.quality.invalid_timestamps+' fechas inválidas · '+d.quality.undated_current_milestones+' hitos sin fecha asignable.';q('#timingExport').disabled=false;timingRenderDetail();
}
async function timingLoad(){const seq=++timingSeq;q('#timingLoad').disabled=true;q('#timingExport').disabled=true;q('#timingStatus').textContent='Calculando diagnóstico…';timingData=null;q('#timingSimple').hidden=true;q('#timingSummary').innerHTML='';q('#timingDetail').innerHTML='';q('#timingKpis').innerHTML='';
 try{const url=new URL('/api/admin/process-timing',location.origin);for(const [k,id] of [['from','#timingFrom'],['to','#timingTo'],['seller_id','#timingSeller'],['target_hours','#timingTarget']])url.searchParams.set(k,q(id).value);const r=await fetch(url,{cache:'no-store'}),d=await r.json();if(seq!==timingSeq)return;if(!r.ok)throw Error(d.error||'No se pudo calcular');timingRender(d);}catch(e){if(seq===timingSeq)q('#timingStatus').textContent='⚠ '+e.message;}finally{if(seq===timingSeq)q('#timingLoad').disabled=false;}}
function timingDownload(){if(!timingData)return;const d=timingData;
 const x=v=>String(v??'').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
 const sheet=(name,rows)=>'<Worksheet ss:Name="'+x(name)+'"><Table>'+rows.map(row=>'<Row>'+row.map(v=>'<Cell><Data ss:Type="'+(typeof v==='number'?'Number':'String')+'">'+x(v)+'</Data></Cell>').join('')+'</Row>').join('')+'</Table></Worksheet>';
 const priority=[['Diagnóstico de atención administrativa','Corte '+timingDate(d.as_of),'Referencia: '+d.target_hours+' h'],['Cliente','Asesor','Expediente','Acción','Responsable','Desde Guatemala','Atendida Guatemala','Tiempo total','Horas calendario','Atraso sobre referencia','Horas de atraso','Situación'],...[...timingPriorityRows(d,'late'),...timingPriorityRows(d,'done'),...timingPriorityRows(d,'pending').filter(r=>r.over_target!==true),...timingPriorityRows(d,'unknown').filter(r=>!timingIsOpen(r)),...timingPriorityRows(d,'shared')].map(r=>[r.customer,r.seller,r.case_id,timingAction(r),r.owner,timingDate(r.start_at),timingDate(r.end_at),timingDuration(r.hours),r.hours,timingDelayText(r,d),timingDelay(r,d),timingSituation(r)])];
 const summary=[['Procedimiento','Responsable','Atenciones','Promedio h','P90 h','Máximo h','Atendidas fuera de referencia','Pendientes con fecha','Pendientes sin fecha','Pendientes fuera de referencia','Mayor espera h','Sin fecha suficiente','Interrumpidas'],...d.summary.map(r=>[r.label,r.owner,r.completed,r.average_hours,r.p90_hours,r.max_hours,r.completed_over,r.pending,r.pending_unknown,r.pending_over,r.pending_max_hours,r.unknown,r.interrupted])];
 const detail=[['Expediente','Cliente','Asesor ID','Asesor','Departamento','Procedimiento','Responsable','Inicio Guatemala','Atención Guatemala','Horas calendario','Estado','Resultado','Fuente','Supera referencia'],...d.rows.map(r=>[r.case_id,r.customer,r.seller_id,r.seller,r.department,r.label,r.owner,r.start_at?timingDate(r.start_at):null,r.end_at?timingDate(r.end_at):null,r.hours,r.status,r.outcome,r.source,r.over_target===null?'Sin fecha':r.over_target?'Sí':'No'])];
 const criteria=[['Criterio','Valor'],['Desde',d.from],['Hasta',d.to],['Corte Guatemala',timingDate(d.as_of)],['Asesor',d.seller_id||'Todos'],['Referencia horas',d.target_hours],['Expedientes consultados',d.records_scanned],['Turnos sin fecha suficiente',d.quality.unknown_intervals],['Bitácoras posiblemente truncadas',d.quality.truncated_histories],['Fechas inválidas',d.quality.invalid_timestamps],['Hitos vigentes sin fecha asignable',d.quality.undated_current_milestones],['Reconstrucción histórica',d.quality.historical_reconstruction?'Sí':'No'],['Cómputo','Horas calendario desde inicio real hasta atención o corte; incluye turnos que coinciden con el rango.'],['Responsabilidad','Cuotas y banco incluyen tiempos externos no separables.'],['Promedios','Solo atenciones con ambas fechas; se excluyen interrupciones y pendientes.'],['Referencia','Editable, no es un SLA oficial.']];
 const xml='<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">'+sheet('Prioridades',priority)+sheet('Resumen',summary)+sheet('Detalle',detail)+sheet('Criterios',criteria)+'</Workbook>';
 const href=URL.createObjectURL(new Blob([xml],{type:'application/vnd.ms-excel;charset=utf-8'})),a=document.createElement('a');a.href=href;a.download='CrediZas_Tiempos_'+d.from+'_'+d.to+'.xls';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),1000);
}
function initProcessTiming(){const today=creditGTToday();q('#timingFrom').value=today.slice(0,7)+'-01';q('#timingTo').value=today;
 q('#timingSeller').innerHTML=q('#creditReportSeller').innerHTML;
 q('#timingLoad').onclick=timingLoad;q('#timingExport').onclick=timingDownload;q('#timingPrev').onclick=()=>{timingPage--;timingRenderDetail()};q('#timingNext').onclick=()=>{timingPage++;timingRenderDetail()};
 document.querySelectorAll('[data-timing-view]').forEach(b=>b.onclick=()=>{timingView=b.dataset.timingView;timingPriorityPage=1;timingRenderPriority()});q('#timingPriorityPrev').onclick=()=>{timingPriorityPage--;timingRenderPriority()};q('#timingPriorityNext').onclick=()=>{timingPriorityPage++;timingRenderPriority()};
 for(const id of ['#timingOwner','#timingState'])q(id).onchange=()=>{timingPage=1;timingRenderDetail()};
 for(const id of ['#timingFrom','#timingTo','#timingSeller','#timingTarget'])q(id).onchange=()=>{timingSeq++;timingData=null;q('#timingSimple').hidden=true;q('#timingLoad').disabled=false;q('#timingExport').disabled=true;q('#timingStatus').textContent='Filtros modificados. Pulsa Consultar tiempos para actualizar.'};
}

function initCreditAnalytics(){if(creditDashboardInitialized)return;creditDashboardInitialized=true;
  q('#creditPeriodType').addEventListener('change',creditChangePeriod);
  for(const id of ['#creditStartA','#creditEndA','#creditStartB','#creditEndB'])q(id).addEventListener('change',refreshCreditAnalytics);
  q('#creditReportSeller').addEventListener('change',refreshCreditAnalytics);
  q('#creditReportRefresh').addEventListener('click',refreshCreditAnalytics);
  q('#creditSubmittedTab').addEventListener('click',()=>selectCreditSubmission('ingresadas'));
  q('#creditRejectedTab').addEventListener('click',()=>selectCreditSubmission('rechazadas'));
  initProcessTiming();
  creditChangePeriod();
}

let fcbWarehouseList=[];
async function adminCoverageTest(){const box=q('#integrationsTestStatus');box.textContent='Consultando ZasHome en tiempo real…';try{const r=await fetch('/api/admin/coverage/test',{cache:'no-store'}),d=await r.json();box.textContent=r.ok?'✓ ZasHome conectado: '+d.departments+' departamentos y '+d.municipalities+' registros de municipios.':'⚠ '+(d.detail||d.error||'No disponible')+'; se mantiene directorio BDA de respaldo.'}catch(e){box.textContent='Error: '+e.message}}
async function loadFcbWarehouseOptions(){const box=q('#integrationsTestStatus');box.textContent='Consultando bodegas DUPAZA FCB…';try{const r=await fetch('/api/admin/fcb/warehouses?fresh=1',{cache:'no-store'}),d=await r.json();if(!r.ok)throw Error(d.error||'Sin conexión');fcbWarehouseList=d.warehouses||[];box.textContent='✓ FCB conectado: '+fcbWarehouseList.length+' bodegas con '+d.records+' registros disponibles.';await loadFcbPermissionForSelected()}catch(e){box.textContent='⚠ FCB: '+e.message}}
async function loadFcbPermissionForSelected(){const seller=q('#fcbAccessSeller').value,box=q('#fcbWarehousePermissions');box.innerHTML='';if(!seller)return;try{const u=new URL('/api/admin/fcb/access',location.origin);u.searchParams.set('seller_id',seller);const r=await fetch(u),d=await r.json();if(!r.ok)throw Error(d.error||'No se cargaron permisos');q('#fcbAccessEnabled').checked=d.enabled;box.innerHTML=fcbWarehouseList.length?fcbWarehouseList.map(w=>'<label><input type="checkbox" data-fcb-whs="'+esc(w.code)+'" '+(d.warehouses||[]).includes(w.code?'checked':'')+'> '+esc(w.name)+' ('+esc(w.code)+')</label>').join(''):'<span>Primero pulsa «Probar FCB y cargar bodegas».</span>'}catch(e){q('#fcbAccessMsg').textContent=e.message}}
async function saveFcbPermission(){const seller=q('#fcbAccessSeller').value,enabled=q('#fcbAccessEnabled').checked,warehouses=[...document.querySelectorAll('[data-fcb-whs]:checked')].map(i=>i.dataset.fcbWhs),msg=q('#fcbAccessMsg');if(!seller){msg.textContent='Selecciona asesor.';return}try{const r=await fetch('/api/admin/fcb/access',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({seller_id:seller,enabled,warehouses})}),d=await r.json();if(!r.ok)throw Error(d.error||'Error guardando permisos');msg.textContent='✓ Permiso guardado. FCB '+(d.enabled?'habilitado para '+d.warehouses.length+' bodega(s)':'deshabilitado')+'.'}catch(e){msg.textContent=e.message}}
q('#testZasCoverageBtn')?.addEventListener('click',adminCoverageTest);q('#testFcbBtn')?.addEventListener('click',loadFcbWarehouseOptions);q('#fcbAccessSeller')?.addEventListener('change',loadFcbPermissionForSelected);q('#saveFcbAccessBtn')?.addEventListener('click',saveFcbPermission);
async function loadSellers(){const r=await fetch("/api/admin/sellers"),d=await r.json();if(!r.ok)return;const fcbsel=q('#fcbAccessSeller');if(fcbsel)fcbsel.innerHTML='<option value="">Seleccionar asesor</option>'+(d.sellers||[]).map(v=>'<option value="'+esc(v.id)+'">'+esc(v.name)+'</option>').join('');const cr=q('#creditReportSeller');if(cr){const old=cr.value;cr.innerHTML='<option value="">Todos los asesores</option>'+(d.sellers||[]).map(v=>'<option value="'+esc(v.id)+'">'+esc(v.name)+'</option>').join('');cr.value=old;const ts=q('#timingSeller');if(ts){const oldTiming=ts.value;ts.innerHTML=cr.innerHTML;ts.value=oldTiming;}}for(const sel of [q("#fSeller"),q("#newSeller")]){const first=sel.options[0]?.outerHTML||'<option value="">Seleccionar vendedor</option>';sel.innerHTML=first;for(const v of d.sellers||[]){const o=document.createElement("option");o.value=v.id;o.textContent=v.name;sel.appendChild(o)}}}
function queryUrl(path){const u=new URL(path,location.origin);[["q","#fQ"],["status","#fStatus"],["process","#fProcess"],["seller_id","#fSeller"],["sort","#fSort"]].forEach(([k,s])=>{const v=q(s).value;if(v)u.searchParams.set(k,v)});return u}
let adminTabsInitialized=false,activeAdminTab="";
function selectedAdminTabFromHash(){return location.hash==="#analisis"?"analysis":"cases"}
function showAdminTab(view,updateHash=true){
  if(q("#adminApp").classList.contains("hidden"))return;
  const tab=view==="analysis"?"analysis":"cases",changed=tab!==activeAdminTab;
  activeAdminTab=tab;
  q("#adminCasesPanel").classList.toggle("hidden",tab!=="cases");
  q("#adminAnalysisPanel").classList.toggle("hidden",tab!=="analysis");
  for(const [id,selected] of [["#adminCasesTab",tab==="cases"],["#adminAnalysisTab",tab==="analysis"]]){
    const el=q(id);el.classList.toggle("active",selected);el.setAttribute("aria-selected",String(selected));el.tabIndex=selected?0:-1;
  }
  if(updateHash&&location.hash!==(tab==="analysis"?"#analisis":"#casos"))location.hash=tab==="analysis"?"analisis":"casos";
  if(tab==="analysis"&&changed){if(!creditDashboardInitialized)initCreditAnalytics();else refreshCreditAnalytics()}
}
q("#adminCasesTab").addEventListener("click",()=>showAdminTab("cases"));
q("#adminAnalysisTab").addEventListener("click",()=>showAdminTab("analysis"));
window.addEventListener("hashchange",()=>{if(adminTabsInitialized)showAdminTab(selectedAdminTabFromHash(),false)});
let adminPage=1,adminListBusy=false,adminRetryAt=0,adminFailures=0,adminSaveBusy=false,adminListSeq=0;
const adminRecentSaves=new Map();
function updateStageDetailEditor(select){const editor=select.closest(".stage-control-row");if(!editor)return;const needs=["REQUIERE DATOS","RECHAZADA"].includes(select.value);editor.querySelector(".stage-edit-detail")?.classList.toggle("hidden",!needs);const error=editor.querySelector("[data-stage-error]");if(error)error.textContent="";}
function reconcileAdminList(rows){let delayed=false;for(const [id,saved] of adminRecentSaves){if(saved.until<=Date.now())adminRecentSaves.delete(id)}const result=rows.map(row=>{const saved=adminRecentSaves.get(String(row.id));if(!saved)return row;if(String(row.updated_at||"")<String(saved.row.updated_at||"")){delayed=true;return {...row,...saved.row}}adminRecentSaves.delete(String(row.id));return row});if(delayed)q("#adminListStatus").textContent="KV aún devuelve una versión anterior de un cambio confirmado. Se conserva la respuesta guardada en esta pantalla; vuelve a consultar en un minuto.";return result;}

async function search(){if(adminSaveBusy||adminListBusy||Date.now()<adminRetryAt)return;adminListBusy=true;const seq=++adminListSeq;try{const u=queryUrl("/api/admin/cases");u.searchParams.set("page",String(adminPage));u.searchParams.set("page_size",q("#adminPageSize").value);const r=await fetch(u,{cache:"no-store"}),d=await r.json();if(seq!==adminListSeq)return;if(r.status===401){q("#loginCard").classList.remove("hidden");q("#adminApp").classList.add("hidden");adminTabsInitialized=false;activeAdminTab="";return}if(!r.ok)throw new Error(d.error||"No se pudo cargar");adminFailures=0;adminRetryAt=0;const pg=d.pagination;adminPage=pg.page;q("#adminPageInfo").textContent="Página "+pg.page+" de "+pg.pages+" · "+pg.total+" solicitudes";q("#adminPrevPage").disabled=pg.page<=1;q("#adminNextPage").disabled=pg.page>=pg.pages;q("#adminListStatus").textContent="";q("#loginCard").classList.add("hidden");q("#adminApp").classList.remove("hidden");dataRows=reconcileAdminList((d.cases||[]).filter(x=>!deletedIds.has(String(x.id))));render();if(!adminTabsInitialized){adminTabsInitialized=true;showAdminTab(selectedAdminTabFromHash(),false)}}catch(e){if(seq!==adminListSeq)return;adminFailures++;adminRetryAt=Date.now()+Math.min(900000,60000*2**Math.min(adminFailures-1,4));q("#adminListStatus").textContent="No se pudo actualizar: "+e.message+". Reintenta después de la pausa.";q("#loginMsg").textContent=e.message}finally{adminListBusy=false}}
function searchFirstPage(){adminPage=1;return search()}
q("#adminPrevPage").onclick=()=>{if(!adminListBusy&&Date.now()>=adminRetryAt){adminPage=Math.max(1,adminPage-1);search()}};q("#adminNextPage").onclick=()=>{if(!adminListBusy&&Date.now()>=adminRetryAt){adminPage++;search()}};q("#adminPageSize").onchange=searchFirstPage;
async function saveStageState(id,stage,btn,allMode=false){
  if(adminSaveBusy)return;
  const editor=btn?.closest(".stage-control-row"),selector=allMode?(stage==="PRECALIFICACION"?"[data-state-p1-all]":"[data-state-p2-all]"):(stage==="PRECALIFICACION"?"[data-state-p1]":"[data-state-p2]"),stateEl=editor?.querySelector(selector),input=editor?.querySelector("[data-stage-detail]"),error=editor?.querySelector("[data-stage-error]"),msg=q("#adminActionMsg");
  const fail=(message)=>{if(error)error.textContent=message;if(msg){msg.className="msg notice";msg.textContent=message}};
  if(!["PRECALIFICACION","FORMALIZACION DE CREDITO"].includes(stage)||!stateEl||String(stateEl.getAttribute(selector.slice(1,-1)))!==String(id)){fail("No se encontró el control de la etapa solicitada. Recarga la página.");return}
  const state=stateEl.value,needs=["REQUIERE DATOS","RECHAZADA"].includes(state),detail=needs?String(input?.value||"").trim():"",procede=stage==="FORMALIZACION DE CREDITO"&&state==="APROBADA"?"Paso 3 · Respuesta final del banco, firma y entrega":"";
  if(needs&&!detail){updateStageDetailEditor(stateEl);fail("Escribe el detalle de la información solicitada o motivo de rechazo antes de guardar.");input?.focus();return}
  const original=btn.textContent;adminSaveBusy=true;++adminListSeq;btn.disabled=true;stateEl.disabled=true;if(input)input.disabled=true;btn.textContent="Guardando…";if(error)error.textContent="";
  try{const r=await fetch("/api/admin/cases/"+encodeURIComponent(id)+"/control",{method:"PATCH",cache:"no-store",headers:{"content-type":"application/json"},body:JSON.stringify({etapa:stage,estado:state,detalle:detail,procede})}),raw=await r.text();let d;try{d=JSON.parse(raw)}catch{throw new Error("Respuesta no válida del servidor (HTTP "+r.status+"). Revisa el despliegue o las cuotas de Cloudflare.")}
    if(!r.ok||!d.ok)throw new Error((d.error||"No se pudo guardar")+" (HTTP "+r.status+")");
    const key=stage==="PRECALIFICACION"?"estado_precalificacion":"estado_formalizacion";
    if(!d.case||String(d.case.id)!==String(id)||d.case[key]!==state)throw new Error("El servidor no confirmó el estado solicitado. No se mostrará como guardado. Revisa la versión desplegada.");
    const i=dataRows.findIndex(x=>String(x.id)===String(id));if(i>=0)dataRows[i]={...dataRows[i],...d.case};adminRecentSaves.set(String(id),{row:d.case,until:Date.now()+90000});render();
    if(msg){msg.className="msg notice success";msg.textContent="Estado guardado: "+labelProcess(stage)+" → "+labelState(state)+". "+(d.case.pending_detail||"")}
  }catch(e){fail(e.message||"No se pudo actualizar");btn.disabled=false;stateEl.disabled=false;if(input)input.disabled=false;btn.textContent=original}finally{adminSaveBusy=false}
}
async function deleteCase(id){const c=dataRows.find(x=>x.id===id);if(!confirm("¿Eliminar definitivamente el expediente de "+(c?.nombre||"este cliente")+"? También se eliminarán sus PDFs y documentos guardados."))return;const r=await fetch("/api/admin/cases/"+encodeURIComponent(id),{method:"DELETE",cache:"no-store"}),raw=await r.text();let d={};try{d=raw?JSON.parse(raw):{}}catch{}if(!r.ok){alert(d.error||"No se pudo eliminar");return}deletedIds.add(String(id));dataRows=dataRows.filter(x=>String(x.id)!==String(id));render();const msg=q("#adminActionMsg");if(msg){msg.className="msg notice success";msg.innerHTML="<strong>Expediente eliminado.</strong> El registro, PDFs y documentos asociados fueron enviados a eliminación."}}
async function uploadExample(type){const input=document.querySelector('[data-example="'+type+'"]'),file=input?.files?.[0];if(!file){alert("Selecciona un archivo.");return}const fd=new FormData();fd.append("file",file);const r=await fetch("/api/admin/examples/"+encodeURIComponent(type),{method:"POST",body:fd}),d=await r.json();q("#exampleAdminMsg").textContent=r.ok?"Ejemplo guardado: "+file.name:(d.error||"No se pudo guardar")}document.querySelectorAll("[data-upload-example]").forEach(b=>b.onclick=()=>uploadExample(b.dataset.uploadExample));
q('#adminPass')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();q('#loginBtn').click()}});q('#fQ')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();searchFirstPage()}});
q("#loginBtn").onclick=async()=>{const r=await fetch("/api/admin/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({user:q("#adminUser").value,password:q("#adminPass").value})}),d=await r.json();q("#loginMsg").textContent=d.ok?"Ingreso correcto":(d.error||"No autorizado");if(d.ok){await loadSellers();search()}};q("#exitLoginBtn").onclick=()=>location.href="/";q("#switchSellerBtn").onclick=()=>location.href="/";q("#newCaseAdminBtn").onclick=()=>{const sid=q("#newSeller").value;if(!sid){alert("Selecciona un vendedor.");return}location.href="/?admin=1&seller_id="+encodeURIComponent(sid)};q("#searchBtn").onclick=searchFirstPage;q("#exportBtn").onclick=()=>{location.href=queryUrl("/api/admin/export.xls")};q("#exportVisibleBtn").onclick=()=>{const u=queryUrl("/api/admin/export.xls");u.searchParams.set("fields",visible.join(","));location.href=u};q("#logoutBtn").onclick=async()=>{await fetch("/api/admin/logout",{method:"POST"});location.reload()};["#fQ","#fStatus","#fProcess","#fSeller","#fSort"].forEach(s=>q(s).addEventListener("change",searchFirstPage));initFields();search().then(()=>loadSellers());
</script></body></html>`;

// -----------------------------
// WORKER ROUTER
// -----------------------------
export default { fetch: async(request,env)=>{try{return await routeRequest(request,env)}catch(e){console.error("CrediZas request failed",String(e?.message||e));const res=json({ok:false,error:"Servicio temporalmente no disponible. No se pudo completar la consulta; reintenta más tarde.",code:"TEMPORARY_SERVICE_FAILURE"},503);res.headers.set("retry-after","60");return res}} };
async function routeRequest(request, env) {
    const url = new URL(request.url);
    if(url.pathname.startsWith("/api/v1/")||url.pathname==="/api/v1")return handleIntegration(request,env,routeRequest,{
      getSeller:id=>kvGetJson(env,SELLER_PREFIX+id),
      zascontrol:(u,path)=>handleZasControl(u,env,path),
      rules:()=>({ok:true,states:CASE_STATUSES,processes:CASE_PROCESSES,estado_civil:["SOLTERO","CASADO","VIUDO"],genero:["MASCULINO","FEMENINO"],tipo_vivienda:["PROPIA","VIVE CON FAMILIARES","ARRENDADA","PRESTADA"],nivel_educacion:["PRIMARIA","BÁSICOS","DIVERSIFICADO","UNIVERSIDAD","OTRO"],tipo_nacionalidad:"GUATEMALA",producto_interes:"CCO ELECTRO",ingresos:[...[ ["SALARIO","SALARIO FORMAL","CON DESCUENTO IGSS"],["SALARIO","SALARIO INFORMAL","SIN DESCUENTO IGSS"],["RENTAS","REMESAS","REMESAS"],["RENTAS","JUBILADO","JUBILADO"],["VENTAS","INDEPENDIENTE FORMAL","AMBULANTE"],["VENTAS","INDEPENDIENTE INFORMAL","OFICIO MENOR"] ].map(([fuente,origen,subtipo])=>({fuente,origen,subtipo,sustento:getIncomeSupportPolicy(fuente,origen,subtipo)}))],max_productos:20,max_cantidad_por_linea:99,referencias:3,pdfs_firma:3,cuotas_estimadas:ESTIMATED_INSTALLMENT_RATES,margen:0.10,redondeo:50,enganche_estimado:0.05}),
      estimate:u=>{const total=Number(u.searchParams.get("total"));const monto=requestedAmountFromCatalogPrice(total);if(!monto||total>20000000000)return json({ok:false,error:"Total comercial inválido."},400);return json({ok:true,total_venta_productos:total,monto_total_solicitado:monto,enganche_precalificacion:prequalificationDownPayment(monto),cuotas_estimadas:estimatedInstallmentsFromAmount(monto),estimado:true});},
      getCase:async(id,identity)=>{const rec=await loadCaseRecord(env,id);if(!rec)return json({ok:false,error:"Expediente no encontrado."},404);if(identity.role==="seller"&&!sellerOwnsCase(rec,identity.seller))return json({ok:false,error:"Expediente no autorizado."},403);syncLegacyCaseControl(rec);return json({ok:true,case:rec,summary:caseSummary(rec),permissions:{...sellerCasePermissions(rec),closed:caseSummary(rec).cerrado}});},
      listCases:async(u,identity)=>{if(!env.CREDIZAS_KV)return json({ok:false,error:"KV no configurado."},503);const q=u.searchParams,limit=Number(q.get("limit")||50),cursor=q.get("cursor")||"";if(!Number.isInteger(limit)||limit<1||limit>100)return json({ok:false,error:"limit debe estar entre 1 y 100."},400);
        const needle=(q.get("q")||"").trim().toLowerCase(),since=q.get("updated_since")||"";if(since&&!Number.isFinite(Date.parse(since)))return json({ok:false,error:"updated_since debe ser una fecha ISO válida."},400);
        const matches=r=>(identity.role!=="seller"||sellerOwnsCase(r,identity.seller))&&(!since||Date.parse(r.updated_at||r.created_at||"")>=Date.parse(since));
        const filter=s=>(!q.get("status")||s.estado===q.get("status"))&&(!q.get("process")||s.proceso===q.get("process"))&&(identity.role!=="admin"||!q.get("seller_id")||s.vendedor_id===q.get("seller_id"))&&(!needle||[s.nombre,s.dpi,s.nit,s.telefono].join(" ").toLowerCase().includes(needle));
        if(cursor&&!cursor.startsWith("v2313:")){const page=await env.CREDIZAS_KV.list({prefix:CASE_PREFIX,limit,cursor});const rows=await kvReadMany(env,(page.keys||[]).map(k=>k.name));return json({ok:true,cases:rows.filter(r=>r&&matches(r)).map(caseSummary).filter(filter),next_cursor:page.list_complete===false?page.cursor:null,list_complete:page.list_complete!==false});}
        const rows=(await listAnalyticsCaseRecords(env)).filter(matches).map(caseSummary).filter(filter).sort((a,b)=>String(a.id).localeCompare(String(b.id),"en"));
        const after=cursor.slice(6);const remaining=cursor?rows.filter(r=>String(r.id).localeCompare(after,"en")>0):rows;const cases=remaining.slice(0,limit),more=remaining.length>limit;return json({ok:true,cases,next_cursor:more?"v2313:"+cases[cases.length-1].id:null,list_complete:!more});}
    });

    if (request.method === "GET" && url.pathname === "/admin") return html(ADMIN_HTML);

    if (request.method === "GET" && url.pathname === "/api/admin/coverage/test") {
      if (!(await verifyAdmin(request,env)))return json({ok:false,error:"Solo administrador."},401);
      const d=await getZasHomeCoverageDirectory(env,{fresh:true});
      return json({ok:d.available,connected:d.available,endpoint:ZASHOME_COVERAGE_DEFAULT_URL,source:d.available?"ZASHOME_API":"BDA_RESPALDO",municipalities:d.rows.length,departments:d.available?territoryDepartments(d.rows).length:0,sample:d.rows.slice(0,3),detail:d.available?"Conexión verificada y formato de departamentos/municipios válido.":String(d.reason||"No disponible")},d.available?200:503);
    }
    if (url.pathname === "/api/admin/fcb/warehouses" && request.method === "GET") {
      if(!(await verifyAdmin(request,env)))return json({ok:false,error:"Solo administrador."},401);
      try{const rows=await fetchFcbInventory(env,{fresh:url.searchParams.get("fresh")==="1"});return json({ok:true,warehouses:fcbWhs(rows),records:rows.length})}catch(e){return json({ok:false,error:e.message},502)}
    }
    if (url.pathname === "/api/admin/fcb/access" && ["GET","POST"].includes(request.method)) {
      if(!(await verifyAdmin(request,env)))return json({ok:false,error:"Solo administrador."},401);
      const body=request.method==="POST"?await request.json():null,sellerId=String(body?.seller_id||url.searchParams.get("seller_id")||"");
      const sr=sellerId?await kvGetJson(env,SELLER_PREFIX+sellerId):null;
      if(!sr?.id||sr.active===false)return json({ok:false,error:"Selecciona un asesor válido."},400);
      if(request.method==="GET")return json({ok:true,seller_id:sellerId,...await fcbSellerPermission(env,sellerId)});
      if(!env.CREDIZAS_KV)return json({ok:false,error:"KV no configurado."},503);
      const warehouses=Array.isArray(body.warehouses)?[...new Set(body.warehouses.map(String))]:[];
      try {const inventory=await fetchFcbInventory(env),valid=new Set(fcbWhs(inventory).map(w=>w.code));
        if(warehouses.some(w=>!valid.has(w)))return json({ok:false,error:"Hay bodegas no válidas para el inventario FCB actual."},400);
        const enabled=body.enabled===true&&warehouses.length>0;
        await kvPutJson(env,FCB_PERMISSIONS_PREFIX+sellerId,{enabled,warehouses:enabled?warehouses:[],updated_at:new Date().toISOString()});
        return json({ok:true,seller_id:sellerId,enabled,warehouses:enabled?warehouses:[]});
      }catch(e){return json({ok:false,error:e.message},502)}
    }
    if (request.method==="GET" && url.pathname==="/api/fcb/access") {
      const s=await effectiveFcbSeller(request,env,url);if(!s)return json({ok:false,error:"Ingresa como asesor o administrador con asesor seleccionado."},401);
      const p=await fcbSellerPermission(env,s.id);return json({ok:true,enabled:p.enabled&&p.warehouses.length>0,warehouses:p.warehouses});
    }
    if (request.method==="GET" && url.pathname==="/api/fcb/products") {
      const s=await effectiveFcbSeller(request,env,url);if(!s)return json({ok:false,error:"Sin acceso."},401);
      const perm=await fcbSellerPermission(env,s.id);if(!perm.enabled||!perm.warehouses.length)return json({ok:false,error:"FCB no está habilitado para este asesor."},403);
      try{const inventory=await fetchFcbInventory(env),allowed=new Set(perm.warehouses),query=catalogText(url.searchParams.get("q")||""),whs=url.searchParams.get("warehouse")||"";
        if(whs&&!allowed.has(whs))return json({ok:false,error:"Bodega no autorizada."},403);
        const data=inventory.filter(r=>r.disp>0&&allowed.has(r.whs_code)&&(!whs||r.whs_code===whs)&&(!query||catalogText(r.sku+" "+r.item_code+" "+r.bodega).includes(query)))
          .filter((r,i,arr)=>arr.findIndex(x=>x.item_code===r.item_code&&x.whs_code===r.whs_code)===i).slice(0,60)
          .map(r=>({producto_id:r.item_code+"|"+r.whs_code,sku:r.item_code,nombre:r.sku.replace(/^\s*[^-]+\s+-\s+/,"")||r.sku,descripcion:r.sku,tipo_producto:"FCB",bodega:r.bodega,whs_code:r.whs_code,disp:r.disp}));
        return json({ok:true,data,warehouses:fcbWhs(inventory).filter(w=>allowed.has(w.code))});
      }catch(e){return json({ok:false,error:e.message},502)}
    }
    if (request.method === "GET" && url.pathname.startsWith("/api/coverage/")) {
      const seller = await verifySeller(request, env);
      if (!seller && !(await verifyAdmin(request, env))) return json({ok:false,error:"Inicia sesión."},401);
      const data = await getCoverageData(env);
      if (url.pathname === "/api/coverage/departments" || url.pathname === "/api/coverage/municipalities") {
        const directory=await getZasHomeCoverageDirectory(env);
        const source=directory.available?"ZASHOME_API":"BDA_RESPALDO";
        if(url.pathname === "/api/coverage/departments")return json({ok:true,version:data.version||COVERAGE_SOURCE_VERSION,source,api_status:directory.available?"OK":directory.reason,departments:directory.available?territoryDepartments(directory.rows):data.departments||[]});
        return json({ok:true,version:data.version||COVERAGE_SOURCE_VERSION,source,api_status:directory.available?"OK":directory.reason,municipalities:directory.available?territoryMunicipalities(directory.rows,url.searchParams.get("department")||""):coverageMunicipalities(data,url.searchParams.get("department")||"")});
      }
      if (url.pathname === "/api/coverage/zones") {
        const rows=bdaZonesFor(url.searchParams.get("department")||"",url.searchParams.get("municipality")||"",url.searchParams.get("town")||"");
        return json({ok:true,zones:[...new Set(rows.map(r=>r.zone))].sort((a,b)=>Number(a)-Number(b)),rules:rows.map(r=>({zone:r.zone,town:r.town,comment:r.bda}))});
      }
      if (url.pathname === "/api/coverage/towns") {
        return json({ok:true,version:data.version||COVERAGE_SOURCE_VERSION,towns:coverageTowns(data,url.searchParams.get("department")||"",url.searchParams.get("municipality")||"")});
      }
      if (url.pathname === "/api/coverage/check") {
        const coverage=evaluateCoverage(data,url.searchParams.get("department")||"",url.searchParams.get("municipality")||"",url.searchParams.get("town")||"",url.searchParams.get("zone")||"");
        return json({ok:true,coverage});
      }
      return json({ok:false,error:"Ruta de cobertura no encontrada."},404);
    }

    if (request.method === "GET" && url.pathname === "/api/catalog") {
      try {
        const seller = await verifySeller(request, env);
        if (!seller && !(await verifyAdmin(request, env))) return json({ ok:false, error:"Inicia sesión." }, 401);
        const data = await fetchCatalogFromZasHome(env, {
          q: url.searchParams.get("q") || "",
          category: url.searchParams.get("category") || "",
          type: url.searchParams.get("type") || ""
        });
        const mode=String(url.searchParams.get("mode")||"individual").toLowerCase();
        const query=catalogText(url.searchParams.get("q")||"");
        const filtered=data.filter(p=>(mode!=="combo"&&mode!=="individual"||catalogModeOf(p)===mode)&&(!query||catalogText([p.sku,p.nombre,p.descripcion,p.categoria].join(" ")).includes(query)));
        return json({ ok:true, source:data._source || "live", warning:data._warning || "", mode, data:filtered.slice(0,50).map(safeCatalogItem) });
      } catch (e) {
        const tunnel = e?.code === "ZASHOME_TUNNEL_1033";
        return json({ ok:false, code:e?.code || "ZASHOME_CATALOG_ERROR", retry_after:tunnel ? Number(e.retryAfter || 120) : undefined, error:e?.message || "Error consultando catálogo." }, tunnel ? 503 : 502);
      }
    }

    if (request.method === "GET" && url.pathname === "/api/sellers/public") {
      return json({ ok:true, sellers:await listSellers(env) });
    }

    if (request.method === "POST" && url.pathname === "/api/seller/register") {
      try {
        if (!env.CREDIZAS_KV) return json({ok:false,error:"CREDIZAS_KV no está configurado."},503);
        const body = await request.json();
        const name = normalizeSellerName(body?.name);
        const pin = String(body?.pin || "");
        if (name.length < 3 || name.length > 100) return json({ok:false,error:"Escribe el nombre completo del vendedor."},400);
        if (!/^\d{4}$/.test(pin)) return json({ok:false,error:"El PIN debe tener exactamente 4 números."},400);
        const sellers = await listSellers(env);
        if (sellers.some(x => normalizeSellerName(x.name).toLowerCase() === name.toLowerCase())) return json({ok:false,error:"Ese vendedor ya existe. Selecciónalo para ingresar."},409);
        const seller = { id:crypto.randomUUID(), name, active:true, created_at:new Date().toISOString() };
        seller.pin_hash = await sellerPinHash(env, seller.id, pin);
        await kvPutJson(env, SELLER_PREFIX + seller.id, seller);
        const token = await createSellerToken(env, seller);
        const res = json({ok:true,seller:{id:seller.id,name:seller.name}});
        res.headers.append("set-cookie", `${SELLER_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200`);
        return res;
      } catch(e) { return json({ok:false,error:e?.message||"No se pudo crear el vendedor."},400); }
    }

    if (request.method === "POST" && url.pathname === "/api/seller/login") {
      try {
        const body = await request.json();
        const sellerId = String(body?.seller_id || "");
        const pin = String(body?.pin || "");
        if (!sellerId || !/^\d{4}$/.test(pin)) return json({ok:false,error:"Vendedor o PIN inválido."},400);
        const seller = await kvGetJson(env, SELLER_PREFIX + sellerId);
        if (!seller || seller.active === false) return json({ok:false,error:"Vendedor no encontrado."},404);
        const ip = request.headers.get("CF-Connecting-IP") || "unknown";
        const failKey = SELLER_FAIL_PREFIX + sellerId + ":" + ip;
        const fails = Number(await env.CREDIZAS_KV?.get(failKey) || 0);
        if (fails >= 5) return json({ok:false,error:"Demasiados intentos. Intenta nuevamente en unos minutos."},429);
        const expected = await sellerPinHash(env, seller.id, pin);
        if (expected !== seller.pin_hash) {
          if (env.CREDIZAS_KV) await env.CREDIZAS_KV.put(failKey, String(fails+1), {expirationTtl:600});
          return json({ok:false,error:"PIN incorrecto."},401);
        }
        if (env.CREDIZAS_KV && fails>0) await env.CREDIZAS_KV.delete(failKey);
        const token = await createSellerToken(env, seller);
        const res = json({ok:true,seller:{id:seller.id,name:seller.name}});
        res.headers.append("set-cookie", `${SELLER_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200`);
        return res;
      } catch(e) { return json({ok:false,error:e?.message||"Error de ingreso."},400); }
    }

    if (request.method === "GET" && url.pathname === "/api/seller/me") {
      const seller = await verifySeller(request, env);
      return seller ? json({ok:true,seller}) : json({ok:false,error:"Sin sesión."},401);
    }

    if (request.method === "POST" && url.pathname === "/api/seller/logout") {
      const res=json({ok:true});res.headers.append("set-cookie",`${SELLER_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`);return res;
    }

    if (request.method === "GET" && url.pathname === "/api/seller/cases") {
      const seller = await verifySeller(request, env); if(!seller)return json({ok:false,error:"No autorizado."},401);
      const page=await sellerCasePage(env,seller,url.searchParams);if(!page)return json({ok:false,error:"Paginación inválida."},400);
      return json({ok:true,...page});
    }

    if (request.method === "GET" && url.pathname.startsWith("/api/seller/cases/")) {
      const seller=await verifySeller(request,env);if(!seller)return json({ok:false,error:"No autorizado."},401);
      const id=decodeURIComponent(url.pathname.split("/").filter(Boolean)[3]||"");const rec=await loadCaseRecord(env,id);
      if(!rec)return json({ok:false,error:"Expediente no encontrado."},404);if(!sellerOwnsCase(rec,seller))return json({ok:false,error:"Este expediente pertenece a otro vendedor."},403);
      syncLegacyCaseControl(rec);
      return json({ok:true,case:rec,permissions:sellerCasePermissions(rec)});
    }

    if (request.method === "GET" && /^\/api\/cases\/[^/]+\/documents\/[^/]+$/.test(url.pathname)) {
      const seller=await verifySeller(request,env);const isAdmin=await verifyAdmin(request,env);if(!seller&&!isAdmin)return json({ok:false,error:"No autorizado."},401);
      const parts=url.pathname.split("/").filter(Boolean),id=decodeURIComponent(parts[2]||""),docId=decodeURIComponent(parts[4]||"");const rec=await loadCaseRecord(env,id);if(!rec)return json({ok:false,error:"Expediente no encontrado."},404);if(!isAdmin&&!sellerOwnsCase(rec,seller))return json({ok:false,error:"Expediente no autorizado."},403);const meta=findCaseDocument(rec,docId);if(!meta)return json({ok:false,error:"Documento no encontrado."},404);if(!env.CREDIZAS_FILES)return json({ok:false,error:"R2 no configurado."},503);const quota=await reserveR2Usage(env,{class_b:1});if(!quota.ok)return r2QuotaBlockedResponse(quota);const obj=await env.CREDIZAS_FILES.get(meta.key);if(!obj)return json({ok:false,error:"Archivo no encontrado en R2."},404);const headers=new Headers();obj.writeHttpMetadata(headers);headers.set("content-type",meta.type||headers.get("content-type")||"application/octet-stream");headers.set("content-disposition",`inline; filename*=UTF-8''${encodeURIComponent(meta.name||"documento")}`);headers.set("cache-control","private, no-store");return new Response(obj.body,{headers});
    }

    if (request.method === "DELETE" && /^\/api\/admin\/cases\/[^/]+\/documents\/[^/]+$/.test(url.pathname)) {
      if(!(await verifyAdmin(request,env)))return json({ok:false,error:"No autorizado."},401);
      try{const parts=url.pathname.split("/").filter(Boolean),id=decodeURIComponent(parts[3]||""),docId=decodeURIComponent(parts[5]||""),rec=await loadCaseRecord(env,id);if(!rec)return json({ok:false,error:"Expediente no encontrado."},404);const loc=await deleteCaseDocumentAsAdmin(env,rec,docId);return json({ok:true,deleted:docId,group:loc.group,case:rec,summary:caseSummary(rec)})}catch(e){return json({ok:false,error:e?.message||"No se pudo eliminar el archivo."},400)}
    }

    if (request.method === "DELETE" && /^\/api\/cases\/[^/]+\/draft$/.test(url.pathname)) {
      const seller=await verifySeller(request,env);const isAdmin=await verifyAdmin(request,env);if(!seller&&!isAdmin)return json({ok:false,error:"No autorizado."},401);
      const id=decodeURIComponent(url.pathname.split("/").filter(Boolean)[2]||"");const rec=await loadCaseRecord(env,id);if(!rec)return json({ok:false,error:"Expediente no encontrado."},404);if(!isAdmin&&!sellerOwnsCase(rec,seller))return json({ok:false,error:"Expediente no autorizado."},403);
      delete rec.stage2_draft;addCaseHistory(rec,"STAGE2_DRAFT_DELETED",isAdmin?"admin":"seller",{});await saveCaseRecord(env,rec);return json({ok:true,case:rec,summary:caseSummary(rec)});
    }

    if (request.method === "GET" && url.pathname === "/api/examples") {
      const seller=await verifySeller(request,env);const isAdmin=await verifyAdmin(request,env);if(!seller&&!isAdmin)return json({ok:false,error:"No autorizado."},401);const cfg=await getExampleConfig(env);const pub={};for(const t of EXAMPLE_TYPES)if(cfg[t])pub[t]={name:cfg[t].name,mime:cfg[t].mime,updated_at:cfg[t].updated_at};return json({ok:true,examples:pub});
    }
    if (request.method === "GET" && /^\/api\/examples\/[^/]+$/.test(url.pathname)) {
      const seller=await verifySeller(request,env);const isAdmin=await verifyAdmin(request,env);if(!seller&&!isAdmin)return json({ok:false,error:"No autorizado."},401);const type=decodeURIComponent(url.pathname.split("/").filter(Boolean)[2]||"");const cfg=await getExampleConfig(env),m=cfg[type];if(!m?.key)return json({ok:false,error:"Ejemplo no configurado."},404);if(!env.CREDIZAS_FILES)return json({ok:false,error:"R2 no configurado."},503);const quota=await reserveR2Usage(env,{class_b:1});if(!quota.ok)return r2QuotaBlockedResponse(quota);const obj=await env.CREDIZAS_FILES.get(m.key);if(!obj)return json({ok:false,error:"Archivo no encontrado."},404);return new Response(obj.body,{headers:{"content-type":m.mime||"application/octet-stream","content-disposition":`inline; filename*=UTF-8''${encodeURIComponent(m.name||"ejemplo")}`,"cache-control":"private, no-store"}});
    }
    if (request.method === "POST" && /^\/api\/admin\/examples\/[^/]+$/.test(url.pathname)) {
      if(!(await verifyAdmin(request,env)))return json({ok:false,error:"No autorizado."},401);try{const type=decodeURIComponent(url.pathname.split("/").filter(Boolean)[3]||""),fd=await request.formData(),file=fd.get("file"),meta=await saveExampleFile(env,type,file);return json({ok:true,example:meta})}catch(e){return json({ok:false,error:e?.message||"No se pudo guardar ejemplo."},400)}
    }
    if (request.method === "GET" && url.pathname === "/api/location/resolve") {
      const seller=await verifySeller(request,env);const isAdmin=await verifyAdmin(request,env);if(!seller&&!isAdmin)return json({ok:false,error:"No autorizado."},401);
      try{const result=await resolveGoogleMapsLocation(url.searchParams.get("url")||"");return json({ok:true,...result});}catch(e){return json({ok:false,error:e?.message||"No se pudo resolver la ubicación."},400)}
    }
    if (request.method === "POST" && url.pathname === "/api/stage3/no-documents") {
      const seller=await verifySeller(request,env);if(!seller)return json({ok:false,error:"No autorizado."},401);
      const body=await request.json(),rec=await loadCaseRecord(env,String(body?.case_id||""));
      if(!rec||!sellerOwnsCase(rec,seller))return json({ok:false,error:"Expediente no autorizado."},403);
      const s3=rec.stage3||{},docs=rec.stage2_documents||{};
      if(stage1State(rec)!=="APROBADA"||formalizationState(rec)==="RECHAZADA"||rec.closed_at||rec.stage2||s3.bank_approval||s3.delivery||!["PENDIENTE RATIFICACION","RATIFICADO"].includes(s3.status)||!(s3.quotes?.options||[]).length)return json({ok:false,error:"Solo se puede registrar falta de documentos antes de enviar Formalización y con cuotas disponibles."},400);
      if(docs.selfie?.length&&docs.utility?.length)return json({ok:false,error:"El expediente ya tiene selfie y documento de domicilio guardados."},400);
      const now=new Date().toISOString(),old=s3.documents_followup||{};
      s3.documents_followup={...old,status:"PENDIENTE",previous_status:s3.status,started_at:now,first_at:old.first_at||now,last_at:now,note:String(body?.note||"").trim().slice(0,500),seller_id:seller.id};
      s3.status="CLIENTE NO ENVIA DATOS";rec.stage3=s3;
      addCaseHistory(rec,"STAGE2_CLIENTE_NO_ENVIA_DATOS","seller",{note:s3.documents_followup.note});await saveCaseRecord(env,rec);
      return json({ok:true,case:rec,summary:caseSummary(rec)});
    }
    if (request.method === "POST" && url.pathname === "/api/stage3/no-answer") {
      const seller=await verifySeller(request,env);if(!seller)return json({ok:false,error:"No autorizado."},401);
      const body=await request.json(),rec=await loadCaseRecord(env,String(body?.case_id||""));
      if(!rec||!sellerOwnsCase(rec,seller))return json({ok:false,error:"Expediente no autorizado."},403);
      if(stage1State(rec)!=="APROBADA"||!(rec?.stage3?.quotes?.options||[]).length)return json({ok:false,error:"Primero deben estar disponibles las cuotas reales."},400);
      if(rec?.stage3?.seller_ratification?.confirmed||["CREDITO NO ACEPTADO POR CLIENTE","CREDITO FINALIZADO CON EXITO","CLIENTE NO ENVIA DATOS"].includes(rec.stage3?.status))return json({ok:false,error:"Este expediente ya no puede marcarse como cliente sin respuesta."},400);
      rec.stage3.status="CLIENTE NO CONTESTA";
      rec.stage3.client_followup={...(rec.stage3.client_followup||{}),status:"PENDIENTE",started_at:rec.stage3.client_followup?.started_at||new Date().toISOString(),last_at:new Date().toISOString(),seller_id:seller.id,seller:seller.name,note:String(body?.note||"").trim().slice(0,500)};
      addCaseHistory(rec,"STAGE3_CLIENTE_NO_CONTESTA","seller",{note:rec.stage3.client_followup.note});await saveCaseRecord(env,rec);
      return json({ok:true,case:rec,summary:caseSummary(rec)});
    }
    if (request.method === "POST" && url.pathname === "/api/stage3/resume") {
      const seller=await verifySeller(request,env);if(!seller)return json({ok:false,error:"No autorizado."},401);
      const body=await request.json(),rec=await loadCaseRecord(env,String(body?.case_id||""));
      if(!rec||!sellerOwnsCase(rec,seller))return json({ok:false,error:"Expediente no autorizado."},403);
      if(rec?.stage3?.status==="CREDITO NO ACEPTADO POR CLIENTE"){
        if(!canResumeRejectedOffer(rec))return json({ok:false,error:"Solo se puede retomar una oferta rechazada por el cliente antes de la Formalización, sin rechazo administrativo ni cierre final."},400);
        const s3=rec.stage3,now=new Date().toISOString(),oldRejection=s3.client_rejection||{},rejectionEvent=[...(Array.isArray(rec.history)?rec.history:[])].reverse().find(h=>h?.event==="STAGE3_RECHAZADO_CLIENTE");
        const previousRejection={...oldRejection,note:oldRejection.note||rejectionEvent?.note||"",rejected_at:oldRejection.rejected_at||rejectionEvent?.at||rec.closed_at||null};
        s3.offer_resumptions=[...(Array.isArray(s3.offer_resumptions)?s3.offer_resumptions:[]),{resumed_at:now,seller_id:seller.id,seller:seller.name,previous_quotes:s3.quotes||null,previous_rejection:previousRejection,previous_control:{...rec.stage1.control},previous_closed_at:rec.closed_at||null}];
        delete s3.quotes;delete s3.client_rejection;delete rec.closed_at;
        s3.status="SOLICITUD RETOMADA";
        rec.stage1.control={...(rec.stage1.control||{}),proceso:"PRECALIFICACION",estado:"SUBIDA",detalle:null,respuesta_vendedor:null};
        rec.proceso="PRECALIFICACION";rec.estado="SUBIDA";rec.ultimo_requerimiento="";
        addCaseHistory(rec,"STAGE3_OFERTA_RETOMADA","seller",{from_state:"CREDITO NO ACEPTADO POR CLIENTE",to_state:"SUBIDA",note:"Solicitud retomada por el vendedor. Revisión y nuevas cuotas requeridas."});
        await saveCaseRecord(env,rec);return json({ok:true,case:rec,summary:caseSummary(rec)});
      }
      if(rec?.stage3?.status==="CLIENTE NO ENVIA DATOS"){
        if(stage1State(rec)!=="APROBADA"||formalizationState(rec)==="RECHAZADA"||rec.closed_at||rec.stage2)return json({ok:false,error:"El expediente ya no está disponible para retomar documentos."},400);
        rec.stage3.status=rec.stage3.seller_ratification?.confirmed?"RATIFICADO":"PENDIENTE RATIFICACION";
        rec.stage3.documents_followup={...(rec.stage3.documents_followup||{}),status:"RETOMADO",resumed_at:new Date().toISOString()};
        addCaseHistory(rec,"STAGE2_DOCUMENTOS_RETOMADOS","seller",{});await saveCaseRecord(env,rec);return json({ok:true,case:rec,summary:caseSummary(rec)});
      }
      if(stage1State(rec)!=="APROBADA"||rec?.stage3?.status!=="CLIENTE NO CONTESTA"||rec.stage3?.seller_ratification?.confirmed)return json({ok:false,error:"Este expediente no está pendiente de contacto."},400);
      rec.stage3.status="PENDIENTE RATIFICACION";
      rec.stage3.client_followup={...(rec.stage3.client_followup||{}),status:"RETOMADO",resumed_at:new Date().toISOString()};
      addCaseHistory(rec,"STAGE3_CONTACTO_RETOMADO","seller",{});await saveCaseRecord(env,rec);
      return json({ok:true,case:rec,summary:caseSummary(rec)});
    }
    if (request.method === "POST" && url.pathname === "/api/stage3/reject") {
      const seller=await verifySeller(request,env);if(!seller)return json({ok:false,error:"No autorizado."},401);const body=await request.json(),rec=await loadCaseRecord(env,String(body?.case_id||""));if(!rec||!sellerOwnsCase(rec,seller))return json({ok:false,error:"Expediente no autorizado."},403);if(stage1State(rec)!=="APROBADA")return json({ok:false,error:"Las condiciones todavía no están habilitadas."},403);if(rec?.stage3?.status==="SOLICITUD RETOMADA"||rec?.stage3?.status==="CREDITO NO ACEPTADO POR CLIENTE"||rec?.stage3?.status==="CREDITO FINALIZADO CON EXITO")return json({ok:false,error:"No hay una oferta vigente pendiente de rechazo."},409);if(rec?.stage3?.seller_ratification?.confirmed)return json({ok:false,error:"Las condiciones ya fueron ratificadas. Solicita al administrador una revisión antes de rechazarlas."},400);if(["CLIENTE NO CONTESTA","CLIENTE NO ENVIA DATOS"].includes(rec?.stage3?.status))return json({ok:false,error:"Primero retoma el contacto desde el listado de clientes."},400);rec.stage3=rec.stage3||{};rec.stage3.status="CREDITO NO ACEPTADO POR CLIENTE";rec.stage3.client_rejection={rejected:true,note:String(body?.note||"").trim(),seller_id:seller.id,seller:seller.name,rejected_at:new Date().toISOString()};rec.closed_at=new Date().toISOString();addCaseHistory(rec,"STAGE3_RECHAZADO_CLIENTE","seller",{note:rec.stage3.client_rejection.note});await saveCaseRecord(env,rec);return json({ok:true,case:rec,summary:caseSummary(rec)});
    }

    if (request.method === "POST" && url.pathname === "/api/stage3/ratify") {
      const seller=await verifySeller(request,env);if(!seller)return json({ok:false,error:"No autorizado."},401);const body=await request.json(),rec=await loadCaseRecord(env,String(body?.case_id||""));if(!rec||!sellerOwnsCase(rec,seller))return json({ok:false,error:"Expediente no autorizado."},403);if(integrationIdentity(request)&&(rec.closed_at||(rec.stage2&&!(rec.stage3?.prequalification_revisions?.length&&rec.stage2?.control?.estado==="REQUIERE DATOS"&&!rec.stage3?.bank_approval&&!rec.stage3?.delivery))||rec.stage3?.seller_ratification?.confirmed||rec.stage3?.status!=="PENDIENTE RATIFICACION"))return json({ok:false,error:"La oferta no está pendiente de ratificación."},409);if(stage1State(rec)!=="APROBADA")return json({ok:false,error:"Las cuotas todavía no están habilitadas."},403);rec.stage3=rec.stage3||{status:"PENDIENTE CUOTAS"};if(["SOLICITUD RETOMADA","CREDITO NO ACEPTADO POR CLIENTE","CREDITO FINALIZADO CON EXITO"].includes(rec.stage3.status))return json({ok:false,error:"No hay una oferta vigente para ratificar."},409);if(["CLIENTE NO CONTESTA","CLIENTE NO ENVIA DATOS"].includes(rec.stage3?.status))return json({ok:false,error:"Primero retoma el contacto desde el listado de clientes."},400);const opts=rec.stage3?.quotes?.options||[],idx=Number(body?.selected_index);if(!Number.isInteger(idx)||!opts[idx])return json({ok:false,error:"Selecciona una opción válida."},400);const o=opts[idx];rec.stage3.seller_ratification={confirmed:true,selected_index:idx,term_months:Number(o.term_months),monthly_payment:Number(o.monthly_payment),down_payment:Number(rec.stage3?.quotes?.down_payment||0),note:String(body?.note||"").trim(),seller_id:seller.id,seller:seller.name,confirmed_at:new Date().toISOString()};rec.stage3.status="RATIFICADO";rec.formalizacion_control={...(rec.formalizacion_control||{}),proceso:"FORMALIZACION DE CREDITO",estado:rec.formalizacion_control?.estado||"REQUIERE DATOS",detalle:null};rec.proceso="FORMALIZACION DE CREDITO";rec.estado=rec.formalizacion_control.estado||"REQUIERE DATOS";rec.ultimo_requerimiento="";addCaseHistory(rec,"STAGE3_RATIFICADO","seller",{term_months:o.term_months,monthly_payment:o.monthly_payment,down_payment:Number(rec.stage3?.quotes?.down_payment||0)});await saveCaseRecord(env,rec);return json({ok:true,case:rec,summary:caseSummary(rec)});
    }
    if (request.method === "POST" && url.pathname === "/api/stage3/delivery") {
      const seller=await verifySeller(request,env);if(!seller)return json({ok:false,error:"No autorizado."},401);
      try{
        const fd=await request.formData(),id=String(fd.get("case_id")||""),rec=await loadCaseRecord(env,id);
        if(!rec||!sellerOwnsCase(rec,seller))return json({ok:false,error:"Expediente no autorizado."},403);
        if(integrationIdentity(request)&&rec?.stage3?.status!=="DOCUMENTOS LISTOS")return json({ok:false,error:"El expediente no está pendiente de entrega."},409);
        if((rec?.stage3_documents?.approval_pdfs||[]).length<3)return json({ok:false,error:"El administrador todavía no ha cargado los tres documentos para firma."},403);
        const photo=fd.get("photo"),signed=fd.getAll("signed_documents").filter(x=>x instanceof File&&x.size>0),lat=Number(fd.get("lat")),lng=Number(fd.get("lng"));
        if(!(photo instanceof File)||!String(photo.type||"").startsWith("image/"))return json({ok:false,error:"Sube una selfie o foto final válida del cliente."},400);
        if(!signed.length)return json({ok:false,error:"Sube al menos un documento firmado (foto o PDF)."},400);
        if(signed.length>8)return json({ok:false,error:"Puedes subir máximo 8 documentos firmados."},400);
        for(const f of signed){const type=String(f.type||"").toLowerCase(),name=String(f.name||"").toLowerCase(),ok=type.startsWith("image/")||type==="application/pdf"||name.endsWith(".pdf");if(!ok)return json({ok:false,error:"Los documentos firmados deben ser imágenes o PDF."},400);if(f.size>15*1024*1024)return json({ok:false,error:"Cada documento firmado puede pesar máximo 15 MB."},400)}
        if(!Number.isFinite(lat)||lat<-90||lat>90||!Number.isFinite(lng)||lng<-180||lng>180)return json({ok:false,error:"Geolocalización inválida."},400);
        const locationUrl=String(fd.get("location_url")||"").trim();if(!locationUrl)return json({ok:false,error:"Falta el enlace de ubicación de Google Maps."},400);
        await persistStage3Documents(env,rec,id,{delivery_photo:[photo],signed_documents:signed});
        rec.stage3=rec.stage3||{};rec.stage3.delivery={lat,lng,location_url:locationUrl,seller_id:seller.id,seller:seller.name,delivered_at:new Date().toISOString()};rec.stage3.status="EVIDENCIA RECIBIDA";
        addCaseHistory(rec,"STAGE3_EVIDENCIA_FINAL","seller",{lat,lng,location_url:locationUrl,signed_documents:signed.length});await saveCaseRecord(env,rec);return json({ok:true,case:rec,summary:caseSummary(rec)});
      }catch(e){return json({ok:false,error:e?.message||"No se pudo registrar la evidencia final."},400)}
    }
    if (request.method === "POST" && /^\/api\/admin\/stage3\/[^/]+\/quotes$/.test(url.pathname)) {
      if(!(await verifyAdmin(request,env)))return json({ok:false,error:"No autorizado."},401);const id=decodeURIComponent(url.pathname.split("/").filter(Boolean)[3]||""),rec=await loadCaseRecord(env,id);if(!rec)return json({ok:false,error:"Expediente no encontrado."},404);if(stage1State(rec)!=="APROBADA")return json({ok:false,error:"Aprueba primero la Precalificación."},400);const body=await request.json(),opts=Array.isArray(body?.options)?body.options:[],down=Number(body?.down_payment);if(!opts.length||opts.length>10)return json({ok:false,error:"Carga entre 1 y 10 opciones."},400);if(!Number.isFinite(down)||down<0)return json({ok:false,error:"Indica un enganche válido. Puede ser 0."},400);for(const o of opts)if(!(Number(o.term_months)>0&&Number(o.monthly_payment)>0))return json({ok:false,error:"Todas las opciones requieren plazo y cuota válidos."},400);rec.stage3=rec.stage3||{};await resetStage3AfterQuoteChange(env,rec);await clearDocumentGroup(env,rec,"stage3_documents","quote_evidence");rec.stage3.quotes={options:opts.map(o=>({term_months:Number(o.term_months),monthly_payment:Number(o.monthly_payment)})),down_payment:down,sent_at:new Date().toISOString(),source:"OCR_TEMPORAL"};rec.stage3.status="PENDIENTE RATIFICACION";addCaseHistory(rec,"STAGE3_CUOTAS_ENVIADAS","admin",{count:opts.length,down_payment:down,images_stored:false});await saveCaseRecord(env,rec);return json({ok:true,case:rec,summary:caseSummary(rec)});
    }
    if (request.method === "POST" && /^\/api\/admin\/stage3\/[^/]+\/quote-evidence$/.test(url.pathname)) {
      if(!(await verifyAdmin(request,env)))return json({ok:false,error:"No autorizado."},401);
      return json({ok:false,error:"V22.3 no almacena fotos de cuotas. El OCR se ejecuta localmente en el navegador para ahorrar R2."},410);
    }
    if (request.method === "POST" && /^\/api\/admin\/stage3\/[^/]+\/bank-request$/.test(url.pathname)) {
      if(!(await verifyAdmin(request,env)))return json({ok:false,error:"No autorizado."},401);const id=decodeURIComponent(url.pathname.split("/").filter(Boolean)[3]||""),rec=await loadCaseRecord(env,id);if(!rec)return json({ok:false,error:"Expediente no encontrado."},404);if(formalizationState(rec)!=="APROBADA")return json({ok:false,error:"Aprueba primero la Formalización."},400);const body=await request.json();rec.stage3=rec.stage3||{};rec.stage3.bank_request={email_to:String(body?.email_to||"").trim(),sent_date:String(body?.sent_date||""),recorded_at:new Date().toISOString()};await saveCaseRecord(env,rec);return json({ok:true,case:rec});
    }
    if (request.method === "POST" && /^\/api\/admin\/stage3\/[^/]+\/bank-approval-ocr$/.test(url.pathname)) {
      if(!(await verifyAdmin(request,env)))return json({ok:false,error:"No autorizado."},401);
      try{
        const id=decodeURIComponent(url.pathname.split("/").filter(Boolean)[3]||""),rec=await loadCaseRecord(env,id);if(!rec)return json({ok:false,error:"Expediente no encontrado."},404);if(formalizationState(rec)!=="APROBADA")return json({ok:false,error:"Aprueba primero la Formalización."},400);if(!rec?.stage3?.seller_ratification?.confirmed)return json({ok:false,error:"El vendedor todavía no ha ratificado las condiciones con el cliente."},400);
        const fd=await request.formData(),raw=String(fd.get("data")||""),b=raw?JSON.parse(raw):{},image=fd.get("image");
        const required=["authorization_number","approved_amount","down_payment","term_months","monthly_payment","response_date"];for(const k of required)if(b?.[k]===undefined||b?.[k]===null||String(b[k]).trim()==="")return json({ok:false,error:"Completa los seis datos obligatorios de la respuesta del banco; puedes ingresarlos manualmente."},400);
        if(![b.approved_amount,b.down_payment,b.term_months,b.monthly_payment].every(x=>Number.isFinite(Number(x)))||Number(b.approved_amount)<0||Number(b.down_payment)<0||!Number.isInteger(Number(b.term_months))||Number(b.term_months)<=0||Number(b.monthly_payment)<=0||!/^20\d{2}-\d{2}-\d{2}$/.test(String(b.response_date)))return json({ok:false,error:"Revisa los montos, plazo, cuota y fecha de respuesta del banco."},400);
        if(!/^\d{8,22}$/.test(String(b.authorization_number)))return json({ok:false,error:"El número de autorización detectado no es válido."},400);
        const oldApproval=rec?.stage3?.bank_approval||null;const changedApproval=oldApproval&&["authorization_number","approved_amount","down_payment","term_months","monthly_payment","response_date"].some(k=>String(oldApproval[k]??"")!==String(b[k]??""));
        if(changedApproval){delete rec.stage3.delivery;delete rec.stage3.documents_ready_at;delete rec.stage3.finalized_at;delete rec.stage3.finalized_by;for(const g of ["approval_pdfs","delivery_photo","signed_documents"])await clearDocumentGroup(env,rec,"stage3_documents",g)}
        if(image instanceof File&&image.size>0){if(!String(image.type||"").startsWith("image/"))return json({ok:false,error:"La aprobación debe subirse como imagen."},400);if(image.size>10*1024*1024)return json({ok:false,error:"La imagen de aprobación no puede superar 10 MB."},400);await persistStage3Documents(env,rec,id,{bank_approval_image:[image]})}
        else if(!(rec?.stage3_documents?.bank_approval_image||[]).length)return json({ok:false,error:"Falta la imagen de aprobación del banco."},400);
        rec.stage3=rec.stage3||{};rec.stage3.bank_approval={authorization_number:String(b.authorization_number),approved_amount:Number(b.approved_amount),down_payment:Number(b.down_payment),term_months:Number(b.term_months),monthly_payment:Number(b.monthly_payment),response_date:String(b.response_date),ocr_text:String(b.raw_text||"").slice(0,12000),source:b.extraction_mode==="manual"?"MANUAL_REVIEW":"TESSERACT_OCR",recorded_at:new Date().toISOString()};rec.stage3.status="RESPUESTA BANCO";addCaseHistory(rec,b.extraction_mode==="manual"?"STAGE3_BANCO_APROBADO":"STAGE3_BANCO_APROBADO_OCR","admin",{authorization_number:String(b.authorization_number),extraction_mode:b.extraction_mode==="manual"?"manual":"tesseract"});await saveCaseRecord(env,rec);return json({ok:true,case:rec,summary:caseSummary(rec)});
      }catch(e){return json({ok:false,error:e?.message||"No se pudo guardar la aprobación leída por OCR."},400)}
    }
    if (request.method === "POST" && /^\/api\/admin\/stage3\/[^/]+\/bank-approval$/.test(url.pathname)) {
      if(!(await verifyAdmin(request,env)))return json({ok:false,error:"No autorizado."},401);const id=decodeURIComponent(url.pathname.split("/").filter(Boolean)[3]||""),rec=await loadCaseRecord(env,id);if(!rec)return json({ok:false,error:"Expediente no encontrado."},404);if(formalizationState(rec)!=="APROBADA")return json({ok:false,error:"Aprueba primero la Formalización."},400);if(!rec?.stage3?.seller_ratification?.confirmed)return json({ok:false,error:"El vendedor todavía no ha ratificado las condiciones con el cliente."},400);const b=await request.json();const required=["authorization_number","approved_amount","down_payment","term_months","monthly_payment","response_date"];for(const k of required)if(b?.[k]===undefined||b?.[k]===null||String(b[k]).trim()==="")return json({ok:false,error:"Completa todos los datos de aprobación del banco."},400);rec.stage3.bank_approval={authorization_number:String(b.authorization_number),approved_amount:Number(b.approved_amount),down_payment:Number(b.down_payment),term_months:Number(b.term_months),monthly_payment:Number(b.monthly_payment),response_date:String(b.response_date),recorded_at:new Date().toISOString()};rec.stage3.status="RESPUESTA BANCO";addCaseHistory(rec,"STAGE3_BANCO_APROBADO","admin",{authorization_number:String(b.authorization_number)});await saveCaseRecord(env,rec);return json({ok:true,case:rec,summary:caseSummary(rec)});
    }
    if (request.method === "POST" && /^\/api\/admin\/stage3\/[^/]+\/documents$/.test(url.pathname)) {
      if(!(await verifyAdmin(request,env)))return json({ok:false,error:"No autorizado."},401);try{const id=decodeURIComponent(url.pathname.split("/").filter(Boolean)[3]||""),rec=await loadCaseRecord(env,id);if(!rec)return json({ok:false,error:"Expediente no encontrado."},404);if(!rec?.stage3?.bank_approval)return json({ok:false,error:"Guarda primero la respuesta final del banco."},400);const fd=await request.formData(),f1=fd.get("file1"),f2=fd.get("file2"),f3=fd.get("file3");if(!(f1 instanceof File)||!(f2 instanceof File)||!(f3 instanceof File)||f1.type!=="application/pdf"||f2.type!=="application/pdf"||f3.type!=="application/pdf")return json({ok:false,error:"Debes cargar exactamente tres archivos PDF."},400);if(f1.size>15*1024*1024||f2.size>15*1024*1024||f3.size>15*1024*1024)return json({ok:false,error:"Cada PDF debe pesar máximo 15 MB."},400);await persistStage3Documents(env,rec,id,{approval_pdfs:[f1,f2,f3]});rec.stage3.status="DOCUMENTOS LISTOS";rec.stage3.documents_ready_at=new Date().toISOString();addCaseHistory(rec,"STAGE3_DOCUMENTOS_LISTOS","admin",{count:3});await saveCaseRecord(env,rec);return json({ok:true,case:rec,summary:caseSummary(rec)})}catch(e){return json({ok:false,error:e?.message||"No se pudieron guardar los documentos."},400)}
    }

    if (request.method === "POST" && /^\/api\/admin\/stage3\/[^/]+\/finalize$/.test(url.pathname)) {
      if(!(await verifyAdmin(request,env)))return json({ok:false,error:"No autorizado."},401);
      const id=decodeURIComponent(url.pathname.split("/").filter(Boolean)[3]||""),rec=await loadCaseRecord(env,id);if(!rec)return json({ok:false,error:"Expediente no encontrado."},404);
      if(integrationIdentity(request)&&rec?.stage3?.status!=="EVIDENCIA RECIBIDA")return json({ok:false,error:"El expediente no está pendiente de cierre."},409);
      if(!rec?.stage3?.delivery||(rec?.stage3_documents?.signed_documents||[]).length<1)return json({ok:false,error:"Falta la evidencia final del vendedor."},400);
      rec.stage3.status="CREDITO FINALIZADO CON EXITO";rec.stage3.finalized_at=new Date().toISOString();rec.stage3.finalized_by="admin";addCaseHistory(rec,"STAGE3_FINALIZADO","admin",{});await saveCaseRecord(env,rec);return json({ok:true,case:rec,summary:caseSummary(rec)});
    }

    if (request.method === "POST" && url.pathname === "/api/admin/login") {
      try {
        const body = await request.json();
        if (!env.ADMIN_USER || !env.ADMIN_PASSWORD) return json({ ok:false, error:"Configura ADMIN_USER y ADMIN_PASSWORD." }, 503);
        if (body?.user !== env.ADMIN_USER || body?.password !== env.ADMIN_PASSWORD) return json({ ok:false, error:"Credenciales incorrectas." }, 401);
        const token = await createAdminToken(env, body.user);
        const res = json({ ok:true });
        res.headers.append("set-cookie", `credizas_admin=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800`);
        return res;
      } catch (e) { return json({ ok:false, error:e?.message || "Error de login." }, 400); }
    }

    if (request.method === "POST" && url.pathname === "/api/admin/logout") {
      const res = json({ ok:true });
      res.headers.append("set-cookie", "credizas_admin=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0");
      return res;
    }

    if (request.method === "GET" && url.pathname === "/api/admin/me") {
      return (await verifyAdmin(request, env)) ? json({ok:true,admin:true}) : json({ok:false,error:"No autorizado."},401);
    }

    if (request.method === "GET" && /^\/api\/admin\/cases\/[^/]+$/.test(url.pathname)) {
      if (!(await verifyAdmin(request, env))) return json({ok:false,error:"No autorizado."},401);
      const id=decodeURIComponent(url.pathname.split("/").filter(Boolean)[3]||"");const rec=await loadCaseRecord(env,id);if(!rec)return json({ok:false,error:"Expediente no encontrado."},404);
      syncLegacyCaseControl(rec);
      return json({ok:true,case:rec,summary:caseSummary(rec)});
    }

    if (request.method === "DELETE" && /^\/api\/admin\/cases\/[^/]+$/.test(url.pathname)) {
      if (!(await verifyAdmin(request, env))) return json({ok:false,error:"No autorizado."},401);
      const id=decodeURIComponent(url.pathname.split("/").filter(Boolean)[3]||"");const rec=await loadCaseRecord(env,id);if(!rec)return json({ok:false,error:"Expediente no encontrado."},404);
      if (env.CREDIZAS_FILES) {
        const objects=[];
        for (const kind of ["stage1","final"].filter(k=>rec?.pdfs?.[k])) objects.push({key:`cases/${id}/${kind}.pdf`,size:Number(rec?.pdf_sizes?.[kind]||0)});
        for (const doc of [...stage1DocumentEntries(rec), ...stage2DocumentEntries(rec), ...stage3DocumentEntries(rec)]) if(doc?.key) objects.push({key:doc.key,size:Number(doc?.size||0)});
        if(objects.length){const total=objects.reduce((a,x)=>a+Number(x.size||0),0),quota=await reserveR2Usage(env,{class_a:objects.length,storage_delta:-total});if(!quota.ok)return r2QuotaBlockedResponse(quota);for(const obj of objects)await env.CREDIZAS_FILES.delete(obj.key)}
      }
      if(!env.CREDIZAS_KV)return json({ok:false,error:"KV no configurado."},503);
      await env.CREDIZAS_KV.delete(CASE_PREFIX+id);invalidateReadCache(env,CASE_PREFIX+id);
      return json({ok:true,deleted:id});
    }

    if (request.method === "GET" && url.pathname === "/api/admin/r2-quota") {
      if (!(await verifyAdmin(request, env))) return json({ ok:false, error:"No autorizado." }, 401);
      const usage = await getR2QuotaUsage(env);
      return json({ ok:true, quota_enabled:r2QuotaEnabled(env), ...usage });
    }

    if (request.method === "GET" && url.pathname === "/api/admin/sellers") {
      if (!(await verifyAdmin(request, env))) return json({ ok:false, error:"No autorizado." }, 401);
      return json({ok:true,sellers:await listSellers(env)});
    }

    if (request.method === "GET" && url.pathname === "/api/admin/process-timing") {
      if (!(await verifyAdmin(request,env))) return json({ok:false,error:"Solo administrador."},401);
      const params=Object.fromEntries(url.searchParams),now=new Date();
      try { timingRange(params,now); } catch(e) {return json({ok:false,error:e.message},400);}
      try {const records=await listAnalyticsCaseRecords(env),directory=await listCaseDirectory(env);if(records.length!==directory.length)throw Error('Hay expedientes no disponibles en la lectura; reintenta.');return json(buildProcessTiming(records,params,now,pendingForCase));}
      catch(e){return json({ok:false,error:"No se pudo calcular el diagnóstico completo: "+String(e?.message||e)},503);}
    }

    if (request.method === "GET" && url.pathname === "/api/admin/analytics") {
      if (!(await verifyAdmin(request,env))) return json({ok:false,error:"Solo administrador."},401);
      try {
        const records=await listAnalyticsCaseRecords(env);
        return json(buildCreditDashboardComparison(records,{
          start_a:url.searchParams.get("start_a")||"",end_a:url.searchParams.get("end_a")||"",
          start_b:url.searchParams.get("start_b")||"",end_b:url.searchParams.get("end_b")||"",
          type:url.searchParams.get("type")||"month",
          period:url.searchParams.get("period")||"",
          seller_id:url.searchParams.get("seller_id")||""
        }));
      } catch(e) {return json({ok:false,error:"No se pudieron calcular todas las métricas: "+String(e?.message||e)},503)}
    }

    if (request.method === "GET" && url.pathname === "/api/admin/cases") {
      if (!(await verifyAdmin(request, env))) return json({ ok:false, error:"No autorizado." }, 401);
      const records = await listCaseRecords(env, { q:url.searchParams.get("q")||"", status:url.searchParams.get("status")||"", process:url.searchParams.get("process")||"", sort:url.searchParams.get("sort")||"updated_desc" });
      const sellerId=url.searchParams.get("seller_id")||"";const filtered=sellerId?records.filter(r=>String(r.vendedor_id||"")===sellerId):records;
      const page=paginateCases(filtered,url.searchParams);if(!page)return json({ok:false,error:"Paginación inválida."},400);
      return json({ok:true,...page});
    }

    if (request.method === "PATCH" && /^\/api\/admin\/cases\/[^/]+\/control$/.test(url.pathname)) {
      if (!(await verifyAdmin(request, env))) return json({ok:false,error:"No autorizado."},401);
      const parts=url.pathname.split("/").filter(Boolean),id=decodeURIComponent(parts[3]||"");
      const rec=await loadCaseRecord(env,id);if(!rec)return json({ok:false,error:"Expediente no encontrado."},404);
      syncLegacyCaseControl(rec);
      const body=await request.json(),estado=String(body?.estado||""),etapa=String(body?.etapa||derivedCaseProcess(rec));
      let detalle=String(body?.detalle||"").trim(),procede=String(body?.procede||"").trim();
      if(!CASE_STATUSES.includes(estado))return json({ok:false,error:"Estado inválido."},400);
      if(!CASE_PROCESSES.includes(etapa))return json({ok:false,error:"Etapa inválida."},400);
      if(["REQUIERE DATOS","RECHAZADA"].includes(estado)&&!detalle)return json({ok:false,error:"Este estado requiere un detalle."},400);

      if(etapa==="PRECALIFICACION"){
        if(!rec.stage1)return json({ok:false,error:"El expediente no tiene Paso 1."},400);
        const ctl=rec.stage1.control||(rec.stage1.control={proceso:"PRECALIFICACION",estado:stage1State(rec)||"SUBIDA",detalle:null});
        const prevEstado=ctl.estado||stage1State(rec)||"SUBIDA";
        if(estado==="REQUIERE DATOS"&&prevEstado==="APROBADA"&&(rec.stage3?.bank_approval||rec.stage3?.delivery||rec.stage3?.finalized_at||["CREDITO FINALIZADO CON EXITO","CREDITO NO ACEPTADO POR CLIENTE"].includes(rec.stage3?.status)))return json({ok:false,error:"El expediente ya tiene resolución bancaria o cierre. Esta devolución simple no está disponible en esa etapa."},409);
        if(estado==="REQUIERE DATOS"){
          ctl.respuesta_vendedor=null;ctl.responded_at=null;
          if(prevEstado==="APROBADA"&&rec.stage2&&(rec.stage2.control||rec.formalizacion_control)?.estado==="APROBADA"){
            rec.stage2.control={...(rec.stage2.control||rec.formalizacion_control),estado:"SUBIDA",detalle:null};rec.formalizacion_control={...rec.stage2.control};
            addCaseHistory(rec,"FORMALIZACION_PAUSADA_POR_CORRECCION_P1","admin",{from_state:"APROBADA",to_state:"SUBIDA"});
          }
        }
        ctl.proceso="PRECALIFICACION";ctl.estado=estado;ctl.detalle=detalle||null;
        if(estado==="APROBADA"){
          rec.stage3=rec.stage3||{status:"PENDIENTE CUOTAS",created_at:new Date().toISOString()};
          if(!rec.stage3.status)rec.stage3.status="PENDIENTE CUOTAS";
          rec.proceso="PRECALIFICACION";rec.estado="APROBADA";
          rec.ultimo_requerimiento="";
          delete rec.closed_at;
        }else{
          rec.proceso="PRECALIFICACION";rec.estado=estado;
          rec.ultimo_requerimiento=estado==="REQUIERE DATOS"?detalle:"";
          if(estado==="RECHAZADA")rec.closed_at=new Date().toISOString();else delete rec.closed_at;
        }
        addCaseHistory(rec,"ADMIN_CONTROL_PRECALIFICACION","admin",{from_state:prevEstado,to_state:estado,detail:detalle||null});
      }else{
        if(stage1State(rec)!=="APROBADA")return json({ok:false,error:"La Formalización solo puede gestionarse después de aprobar la Precalificación."},400);
        if(!rec?.stage3?.seller_ratification?.confirmed)return json({ok:false,error:"Primero deben enviarse las cuotas reales y el vendedor debe ratificar una opción con el cliente."},400);
        if(integrationIdentity(request)&&estado==="APROBADA"&&!rec.stage2)return json({ok:false,error:"Primero debe enviarse la Formalización."},409);
        const formal=rec.stage2?.control || rec.formalizacion_control || {proceso:"FORMALIZACION DE CREDITO",estado:"REQUIERE DATOS",detalle:null};
        const prevEstado=formal.estado||"REQUIERE DATOS";
        if(estado==="APROBADA"&&!procede)procede="Paso 3 · Respuesta final del banco, firma y entrega";
        formal.proceso="FORMALIZACION DE CREDITO";formal.estado=estado;formal.detalle=detalle||null;
        if(estado==="APROBADA")formal.procede=procede;
        rec.formalizacion_control={...formal};
        if(rec.stage2)rec.stage2.control={...formal};
        rec.proceso="FORMALIZACION DE CREDITO";rec.estado=estado;
        rec.ultimo_requerimiento=estado==="REQUIERE DATOS"?detalle:"";
        if(estado==="RECHAZADA")rec.closed_at=new Date().toISOString();else delete rec.closed_at;
        if(estado==="APROBADA"){rec.procede_cliente=procede||"Paso 3 · Respuesta final del banco, firma y entrega";rec.stage3=rec.stage3||{status:"RATIFICADO",created_at:new Date().toISOString()};if(rec.stage3?.seller_ratification?.confirmed&&!rec.stage3.bank_approval)rec.stage3.status="RATIFICADO";}
        addCaseHistory(rec,"ADMIN_CONTROL_FORMALIZACION","admin",{from_state:prevEstado,to_state:estado,detail:detalle||null,procede:estado==="APROBADA"?procede:null});
      }
      try{if(!await saveCaseRecord(env,rec))return json({ok:false,error:"KV no configurado. El estado no fue guardado."},503)}catch(e){return json({ok:false,error:"No se pudo escribir el estado en KV. Revisa la cuota de escrituras o reintenta: "+String(e?.message||e)},503)}
      const saved=caseSummary(rec);
      return json({ok:true,case:saved,release:"23.21"});
    }

    if (request.method === "GET" && url.pathname === "/api/admin/export.xls") {
      if (!(await verifyAdmin(request, env))) return json({ok:false,error:"No autorizado."},401);
      const records=await listCaseRecords(env,{q:url.searchParams.get("q")||"",status:url.searchParams.get("status")||"",process:url.searchParams.get("process")||"",sort:url.searchParams.get("sort")||"updated_desc"});
      const sellerId=url.searchParams.get("seller_id")||"",filtered=sellerId?records.filter(r=>String(r.vendedor_id||"")===sellerId):records;const requested=(url.searchParams.get("fields")||"").split(",").filter(Boolean);const fields=requested.length?requested:Object.keys(ADMIN_EXPORT_FIELDS);const xml=makeExcelXml(filtered,fields);
      return new Response(xml,{headers:{"content-type":"application/vnd.ms-excel; charset=utf-8","content-disposition":`attachment; filename="CrediZas-${new Date().toISOString().slice(0,10)}.xls"`}});
    }

    if (request.method === "GET" && url.pathname.startsWith("/api/seller/pdf/")) {
      const seller=await verifySeller(request,env);if(!seller)return json({ok:false,error:"No autorizado."},401);if(!env.CREDIZAS_FILES)return json({ok:false,error:"R2 no configurado."},503);const parts=url.pathname.split("/").filter(Boolean),id=decodeURIComponent(parts[3]||""),kind=parts[4]==="final"?"final":"stage1",rec=await loadCaseRecord(env,id);if(!rec||!sellerOwnsCase(rec,seller))return json({ok:false,error:"Expediente no autorizado."},403);const quota=await reserveR2Usage(env,{class_b:1});if(!quota.ok)return r2QuotaBlockedResponse(quota);const obj=await env.CREDIZAS_FILES.get(`cases/${id}/${kind}.pdf`);if(!obj)return json({ok:false,error:"PDF no encontrado."},404);const name=String(rec?.stage1?.data?.datos_basicos?.nombre_completo||id).replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ _.-]/g," ").replace(/\s+/g," ").trim();return new Response(obj.body,{headers:{"content-type":"application/pdf","content-disposition":`attachment; filename="${name}.pdf"`}});
    }

    if (request.method === "GET" && url.pathname.startsWith("/api/admin/pdf/")) {
      if (!(await verifyAdmin(request, env))) return json({ ok:false, error:"No autorizado." }, 401);
      if (!env.CREDIZAS_FILES) return json({ ok:false, error:"Configura el binding R2 CREDIZAS_FILES." }, 503);
      const parts = url.pathname.split("/").filter(Boolean);
      const id = decodeURIComponent(parts[3]||"");
      const kind = parts[4] === "final" ? "final" : "stage1";
      const quota = await reserveR2Usage(env, { class_b:1 });
      if (!quota.ok) return r2QuotaBlockedResponse(quota);
      const obj = await env.CREDIZAS_FILES.get(`cases/${id}/${kind}.pdf`);
      if (!obj) return json({ ok:false, error:"PDF no encontrado." }, 404);
      const rec = await loadCaseRecord(env,id); const name = String(rec?.stage1?.data?.datos_basicos?.nombre_completo || id).replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ _.-]/g," ").replace(/\s+/g," ").trim();
      return new Response(obj.body, { headers:{ "content-type":"application/pdf", "content-disposition":`attachment; filename="${name}.pdf"` } });
    }

    if (request.method === "PUT" && url.pathname.startsWith("/api/cases/") && url.pathname.includes("/pdf/")) {
      const seller=await verifySeller(request,env);const isAdmin=await verifyAdmin(request,env);if(!seller&&!isAdmin)return json({ok:false,error:"No autorizado."},401);
      if (!env.CREDIZAS_FILES) return json({ ok:false, error:"Configura CREDIZAS_FILES para almacenar PDFs." }, 503);
      const parts = url.pathname.split("/").filter(Boolean);
      const id = decodeURIComponent(parts[2]||"");
      const kind = parts[4] === "final" ? "final" : "stage1";
      const pdfBytes = await request.arrayBuffer();
      if(integrationIdentity(request)&&(pdfBytes.byteLength>15*1024*1024||new TextDecoder().decode(pdfBytes.slice(0,5))!=="%PDF-"))return json({ok:false,error:"PDF inválido o supera 15 MB."},400);
      const rec = await loadCaseRecord(env,id);
      if(!rec)return json({ok:false,error:"Expediente no encontrado."},404);if(!isAdmin&&!sellerOwnsCase(rec,seller))return json({ok:false,error:"Expediente no autorizado."},403);
      if(!isAdmin&&!["SUBIDA","REINGRESADO"].includes(rec.estado))return json({ok:false,error:"El PDF está bloqueado porque el expediente ya está en revisión administrativa."},403);
      const oldSize = Number(rec?.pdf_sizes?.[kind] || 0);
      const newSize = pdfBytes.byteLength;
      const storageDelta = Math.max(0, newSize - oldSize);
      const quota = await reserveR2Usage(env, { class_a:1, storage_delta:storageDelta });
      if (!quota.ok) return r2QuotaBlockedResponse(quota);
      await env.CREDIZAS_FILES.put(`cases/${id}/${kind}.pdf`, pdfBytes, { httpMetadata:{ contentType:"application/pdf" } });
      if (rec) {
        rec.pdfs = rec.pdfs || {};
        rec.pdf_sizes = rec.pdf_sizes || {};
        rec.pdfs[kind] = true;
        rec.pdf_sizes[kind] = newSize;
        addCaseHistory(rec,kind==="stage1"?"PDF_PASO1_GUARDADO":"PDF_PASO2_GUARDADO",isAdmin?"admin":"seller",{bytes:newSize});
        await saveCaseRecord(env,rec);
      }
      return json({ ok:true, stored_bytes:newSize });
    }

    if (request.method === "GET" && url.pathname === "/") return html(APP_HTML);

    if (request.method === "GET" && url.pathname === "/api/health") {
      return json({
        ok: true,
        service: "credizas-worker-v20-sellers-admin",
        model: env.OPENAI_MODEL || MODEL_DEFAULT,
        openai_key_configured: Boolean(String(env.OPENAI_API_KEY || "").trim()),
        initial_endpoint_configured: Boolean(env.INITIAL_VALIDATION_URL),
        final_endpoint_configured: Boolean(env.FINAL_SYSTEM_URL),
        image_detail: env.IMAGE_DETAIL || "high",
        r2_quota_guard_enabled: r2QuotaEnabled(env),
        r2_quota_guard_storage_bytes: r2QuotaLimits(env).storage_bytes,
        stage1_client_conversion: "jpeg-1800px"
      });
    }

    if (request.method === "POST" && url.pathname === "/api/stage1/extract") {
      try {
        const seller=await verifySeller(request,env);const isAdmin=await verifyAdmin(request,env);if(!seller&&!isAdmin)return json({ok:false,error:"Inicia sesión."},401);
        const fd = await request.formData();

        const dpiFront = fd.get("dpi_front");
        const dpiBack = fd.get("dpi_back");

        if (!(dpiFront instanceof File)) {
          return json({ ok: false, error: "Falta DPI anverso." }, 400);
        }

        if (!(dpiBack instanceof File)) {
          return json({ ok: false, error: "Falta DPI reverso." }, 400);
        }

        assertSupportedFiles([dpiFront, dpiBack], {
          imagesOnly: true,
          maxFiles: 2,
          maxEachMB: 8,
          maxTotalMB: 16
        });

        let result,mode="openai";
        if(fd.get("extraction_mode")==="manual")mode="manual";
        else try{result=await extractStage1({dpiFront,dpiBack,env});}catch(e){mode="local_ocr";console.warn("stage1 OCR unavailable",String(e?.message||e));}
        if(!result)result={parsed:{fields:[],dpi_quality:{anverso_legible:null,reverso_legible:null,vigencia:"no_determinado"},warnings:["Lectura automática no disponible. Revisión humana necesaria."],extraction_mode:mode},request_id:null};

        return json({
          ok: true,
          extraction: result.parsed,
          meta: {
            model: env.OPENAI_MODEL || MODEL_DEFAULT,
            openai_request_id: result.request_id,
            files_received: 2, extraction_mode:mode, human_review_required:true
          }
        });
      } catch (e) {
        console.error("stage1/extract:", e?.message || "unknown");
        return json({
          ok: false,
          error: e?.message || "Error procesando DPI."
        }, 500);
      }
    }

    if (request.method === "POST" && url.pathname === "/api/stage1/submit") {
      try {
        const seller=await verifySeller(request,env);const isAdmin=await verifyAdmin(request,env);if(!seller&&!isAdmin)return json({ok:false,error:"Inicia sesión."},401);
        const contentType=String(request.headers.get("content-type")||"");
        let payload,dpiFrontFile=null,dpiBackFile=null;
        if(contentType.includes("multipart/form-data")){
          const fd=await request.formData();
          try{payload=JSON.parse(String(fd.get("payload_json")||"{}"))}catch{return json({ok:false,error:"Payload del Paso 1 inválido."},400)}
          const f1=fd.get("dpi_front"),f2=fd.get("dpi_back");
          if(f1 instanceof File)dpiFrontFile=f1;if(f2 instanceof File)dpiBackFile=f2;
        }else{payload=await request.json()}

        const basic = payload?.datos_basicos || {};
        const comp = payload?.informacion_complementaria || {};
        const solicitud = payload?.solicitud || {};

        const requiredBasic = [
          ["nombre_completo", "Nombre completo"],
          ["numero_dpi", "Número de DPI"],
          ["fecha_nacimiento", "Fecha de nacimiento"],
          ["nit", "NIT"],
          ["numero_celular", "Número de celular"],
          ["estado_civil", "Estado civil"],
          ["genero", "Género"]
        ];

        for (const [key, label] of requiredBasic) {
          if (!basic[key]) {
            return json({ ok: false, error: "Falta: " + label + "." }, 400);
          }
        }

        if (!["SOLTERO","CASADO","VIUDO"].includes(String(basic.estado_civil || "").toUpperCase())) {
          return json({ ok:false, error:"Estado civil inválido. Usa SOLTERO, CASADO o VIUDO." }, 400);
        }
        if (!/^\d{8}$/.test(String(basic.numero_celular || ""))) {
          return json({ ok:false, error:"El celular del cliente debe tener exactamente 8 dígitos." }, 400);
        }

        if (
          basic.estado_civil === "CASADO" &&
          !basic.nombre_conyuge
        ) {
          return json({
            ok: false,
            error: "El nombre del cónyuge es obligatorio para estado civil CASADO o UNIDO."
          }, 400);
        }

        // Compatible con solicitudes históricas de un solo producto.
        const hasNewProducts=Array.isArray(solicitud.productos)&&solicitud.productos.length>0;
        const submittedProducts=hasNewProducts?solicitud.productos:[{fuente:"ZASHOME",tipo:"LEGACY",producto_id:solicitud.producto_id,sku:solicitud.producto_sku,nombre:solicitud.producto_solicitado,cantidad:1}];
        if(!submittedProducts.length||submittedProducts.length>20)return json({ok:false,error:"Selecciona entre 1 y 20 productos."},400);
        const actorId=isAdmin?String(payload?.expediente?.vendedor_id||""):seller?.id;
        const fcbPermit=await fcbSellerPermission(env,actorId),validated=[],fcbItems=submittedProducts.filter(p=>p.fuente==="FCB");
        let fcbRows=[];
        if(fcbItems.length){if(!fcbPermit.enabled||!fcbPermit.warehouses.length)return json({ok:false,error:"El asesor no tiene acceso a FCB."},403);
          try{fcbRows=await fetchFcbInventory(env)}catch(e){return json({ok:false,error:"No se pudo validar inventario FCB: "+e.message},502)}}
        let sumBase=0;const fcbQtyByWarehouseSku=new Map();
        for(const item of submittedProducts){const qty=Number(item.cantidad||1);if(!Number.isSafeInteger(qty)||qty<1||qty>99)return json({ok:false,error:"Cantidad inválida para un producto."},400);
          if(item.fuente==="FCB"){
            const whs=String(item.whs_code||"");if(!fcbPermit.warehouses.includes(whs))return json({ok:false,error:"Bodega FCB no autorizada."},403);
            const hit=fcbRows.find(r=>r.item_code===String(item.sku||"")&&r.whs_code===whs);
            const inventoryKey=whs+"|"+String(item.sku||"");const totalQty=(fcbQtyByWarehouseSku.get(inventoryKey)||0)+qty;
            if(!hit||hit.disp<totalQty)return json({ok:false,error:"No hay inventario suficiente en la bodega FCB seleccionada para la cantidad total solicitada."},400);
            fcbQtyByWarehouseSku.set(inventoryKey,totalQty);
            const sale=Number(item.precio_unitario_venta);if(!Number.isFinite(sale)||sale<=0||sale>10000000||Math.abs(sale*100-Math.round(sale*100))>0.00001)return json({ok:false,error:"Ingresa un precio de venta FCB válido, con máximo 2 decimales (no se utiliza el costo del inventario)."},400);
            sumBase+=sale*qty;validated.push({fuente:"FCB",tipo:"FCB",producto_id:hit.item_code+"|"+whs,sku:hit.item_code,nombre:hit.sku.replace(/^\s*[^-]+\s+-\s+/,"")||hit.sku,imagen_principal_url:"",whs_code:whs,bodega:hit.bodega,stock_validado:hit.disp,cantidad:qty,precio_unitario:Math.round(sale*100)/100,precio_fuente:"MANUAL_VENTA"});
          }else{
            const cp=await findCatalogProduct(env,String(item.producto_id||""),String(item.sku||""));
            if(!cp)return json({ok:false,error:"No se encontró un producto de ZasHome en el catálogo activo."},400);
            const expectedMode=catalogModeOf(cp),mode=String(item.tipo||"INDIVIDUAL").toLowerCase();
            if(mode!==expectedMode&&mode!=="legacy")return json({ok:false,error:"El tipo de producto no coincide con el catálogo (Combo/Individual)."},400);
            sumBase+=cp.precio*qty;validated.push({fuente:"ZASHOME",tipo:expectedMode.toUpperCase(),producto_id:cp.producto_id,sku:cp.sku,nombre:cp.nombre,imagen_principal_url:cp.imagen_principal_url,cantidad:qty,precio_unitario:cp.precio,precio_fuente:"CATALOGO_ZASHOME"});
          }
        }
        const amount=requestedAmountFromCatalogPrice(sumBase);
        if(!amount)return json({ok:false,error:"No se pudo calcular el monto de los productos."},400);
        const first=validated[0];
        payload.solicitud.productos=validated;
        payload.solicitud.producto_id=first.producto_id;
        payload.solicitud.producto_sku=first.sku;
        payload.solicitud.producto_solicitado=validated.length===1?first.nombre:validated.map(p=>p.cantidad+"× "+p.nombre).join(" + ");
        payload.solicitud.producto_precio_catalogo=Math.round(sumBase*100)/100; // compatibilidad con reportes históricos
        payload.solicitud.total_venta_productos=Math.round(sumBase*100)/100;
        payload.solicitud.producto_imagen_url=first.imagen_principal_url;
        payload.solicitud.formula_monto="Suma de productos + 10%; redondeo superior a múltiplos de Q50";
        payload.solicitud.margen_aplicado=0.10;
        payload.solicitud.monto_total_solicitado=amount;
        payload.solicitud.enganche_precalificacion=prequalificationDownPayment(amount);
        payload.solicitud.cuotas_estimadas=estimatedInstallmentsFromAmount(amount);

        const ingresoPromedio = Number(comp.ingreso_promedio_mensual);
        if (!Number.isFinite(ingresoPromedio) || ingresoPromedio <= 0) {
          return json({ ok: false, error: "Ingreso promedio mensual inválido." }, 400);
        }
        payload.informacion_complementaria.ingreso_promedio_mensual = ingresoPromedio;

        const requiredComp = [
          ["fuente_ingresos", "Fuente de ingresos"],
          ["origen_ingresos", "Origen de ingresos"],
          ["subtipo_ingreso", "Subtipo de ingreso"],
          ["tipo_vivienda", "Tipo de vivienda"],
          ["departamento", "Departamento"],
          ["municipio", "Municipio"],
          ["nivel_educacion", "Nivel de educación"]
        ];

        for (const [key, label] of requiredComp) {
          if (!comp[key]) {
            return json({ ok: false, error: "Falta: " + label + "." }, 400);
          }
        }

        payload.datos_basicos.producto_interes = "CCO ELECTRO";
        payload.informacion_complementaria =
          payload.informacion_complementaria || {};
        payload.informacion_complementaria.tipo_nacionalidad = "GUATEMALA";
        const coverageData = await getCoverageData(env);
        payload.informacion_complementaria.poblado = String(payload.informacion_complementaria.poblado || "").trim();
        payload.informacion_complementaria.cobertura_bda = evaluateCoverage(
          coverageData,
          payload.informacion_complementaria.departamento,
          payload.informacion_complementaria.municipio,
          payload.informacion_complementaria.poblado,
          payload.informacion_complementaria.zona || ""
        );

        payload.reglas_etapa_2 = payload.reglas_etapa_2 || {};
        payload.reglas_etapa_2.sustento_ingresos = deriveStage2IncomeRule(
          payload.informacion_complementaria.fuente_ingresos,
          payload.informacion_complementaria.origen_ingresos
        );

        const caseId = payload?.expediente?.id || crypto.randomUUID();
        if(integrationIdentity(request)&&(!/^[A-Za-z0-9_-]{1,128}$/.test(String(caseId))||payload?.control?.revision_humana!==true))return json({ok:false,error:"ID inválido o falta confirmar revisión humana."},400);
        payload.expediente = payload.expediente || {};payload.expediente.id=caseId;
        const existing=await loadCaseRecord(env,caseId);
        if(integrationIdentity(request)&&!existing&&(!(dpiFrontFile instanceof File)||!(dpiBackFile instanceof File)))return json({ok:false,error:"Envía ambos lados del DPI en multipart."},400);
        let actorSeller=seller;
        if(isAdmin){const sid=String(payload.expediente.vendedor_id||existing?.vendedor_id||"");const sr=sid?await kvGetJson(env,SELLER_PREFIX+sid):null;if(!sr)return json({ok:false,error:"Selecciona un vendedor válido."},400);actorSeller={id:sr.id,name:sr.name}}
        payload.expediente.vendedor=actorSeller.name;payload.expediente.vendedor_id=actorSeller.id;
        if(existing)syncLegacyCaseControl(existing);
        if(existing&&!isAdmin&&!sellerOwnsCase(existing,actorSeller))return json({ok:false,error:"Expediente no autorizado."},403);
        if(existing&&existing.estado==="RECHAZADA")return json({ok:false,error:"El expediente está rechazado y cerrado. El administrador debe reabrirlo antes de editar."},403);
        if(existing&&!isAdmin&&(existing.proceso!=="PRECALIFICACION"||existing.estado!=="REQUIERE DATOS"))return json({ok:false,error:"Este expediente está bloqueado. El administrador debe marcar Requiere información para habilitar correcciones."},403);
        const result=await submitInitialValidation(payload,env),isCorrection=Boolean(existing);let estado=isAdmin&&existing?(stage1State(existing)||"SUBIDA"):(isCorrection?"REINGRESADO":"SUBIDA");const proceso="PRECALIFICACION";const control1={proceso,estado,detalle:null,respuesta_vendedor:String(payload?.control?.respuesta_vendedor||"").trim()||null,responded_at:String(payload?.control?.respuesta_vendedor||"").trim()?new Date().toISOString():null};payload.control_etapa1=control1;
        const rec=existing||{id:caseId,created_at:new Date().toISOString()};
        const oldAmount=Number(existing?.stage1?.data?.solicitud?.monto_total_solicitado||0);
        if(existing&&stage1State(existing)==="REQUIERE DATOS"&&existing.stage3?.seller_ratification?.confirmed&&oldAmount!==amount){
          const s3=existing.stage3;
          if(s3.bank_approval||s3.delivery||s3.finalized_at)return json({ok:false,error:"No se puede cambiar el monto después de la respuesta bancaria o evidencia final."},409);
          s3.prequalification_revisions=[...(s3.prequalification_revisions||[]),{at:new Date().toISOString(),previous_amount:oldAmount,new_amount:amount,previous_quotes:s3.quotes||null,previous_ratification:s3.seller_ratification}];
          delete s3.quotes;delete s3.seller_ratification;s3.status="PENDIENTE CUOTAS";
          if(existing.stage2){const ctl={...(existing.stage2.control||existing.formalizacion_control||{}),proceso:"FORMALIZACION DE CREDITO",estado:"REQUIERE DATOS",detalle:"El monto cambió. Revisar Formalización después de ratificar las nuevas cuotas."};existing.stage2.control=ctl;existing.formalizacion_control={...ctl};}
          addCaseHistory(existing,"CUOTAS_REQUIEREN_ACTUALIZACION_POR_CORRECCION_P1",isAdmin?"admin":"seller",{previous_amount:oldAmount,new_amount:amount});
        }
        rec.vendedor=actorSeller.name;rec.vendedor_id=actorSeller.id;rec.stage1={data:payload,control:control1,request_id:result.request_id,decision:{status:result.status,message:result.message||""},submitted_at:new Date().toISOString()};if(estado==="REINGRESADO")rec.ultimo_requerimiento="";if(dpiFrontFile&&dpiBackFile){assertSupportedFiles([dpiFrontFile,dpiBackFile],{imagesOnly:true,maxFiles:2,maxEachMB:8,maxTotalMB:16});await persistStage1Documents(env,rec,caseId,{front:[dpiFrontFile],back:[dpiBackFile]})}syncLegacyCaseControl(rec);addCaseHistory(rec,isAdmin?(isCorrection?"ADMIN_EDIT_STAGE1":"ADMIN_CREATE_STAGE1"):(isCorrection?"STAGE1_REINGRESADO":"STAGE1_SUBIDA"),isAdmin?"admin":"seller",{seller_id:actorSeller.id,seller:actorSeller.name});await saveCaseRecord(env,rec);
        return json({ok:true,result:{...result,case_id:caseId,estado,persisted:Boolean(env.CREDIZAS_KV),stage1_data:payload}});
      } catch (e) {
        return json({
          ok: false,
          error: e?.message || "Error en precalificación inicial."
        }, 500);
      }
    }

    if (request.method === "POST" && url.pathname === "/api/stage1/simulate") {
      try {
        if(!(await verifyAdmin(request,env)))return json({ok:false,error:"Solo administrador."},401);
        const body = await request.json();
        if (!body?.request_id) return json({ ok: false, error: "Falta request_id." }, 400);
        if (!["positive", "negative"].includes(body.result)) return json({ ok: false, error: "result debe ser positive o negative." }, 400);
        const positive = body.result === "positive";
        if (body.case_id) { const rec = await loadCaseRecord(env, body.case_id); if (rec) { if (rec.stage1) { rec.stage1.control = rec.stage1.control || {proceso:"PRECALIFICACION"}; rec.stage1.control.proceso="PRECALIFICACION"; rec.stage1.control.estado = positive ? "APROBADA" : "RECHAZADA"; rec.stage1.decision = { status: positive ? "VALIDACION_POSITIVA" : "VALIDACION_NEGATIVA", message: positive ? "Aprobada" : "Rechazada" }; } if(positive){rec.formalizacion_control=rec.formalizacion_control||{proceso:"FORMALIZACION DE CREDITO",estado:"REQUIERE DATOS",detalle:"Pendiente de ratificar cuotas antes de completar documentos de Formalización."};rec.stage3=rec.stage3||{status:"PENDIENTE CUOTAS",created_at:new Date().toISOString()};delete rec.closed_at}else{rec.closed_at=new Date().toISOString()} syncLegacyCaseControl(rec); await saveCaseRecord(env, rec); } }
        return json({
          ok: true,
          response: {
            simulation: true,
            request_id: body.request_id,
            status: positive ? "VALIDACION_POSITIVA" : "VALIDACION_NEGATIVA",
            can_continue: positive,
            message: positive ? "Precalificación positiva. Cliente habilitado para continuar al proceso 2." : "Precalificación negativa. El flujo se detiene en esta simulación.",
            simulated_at: new Date().toISOString()
          }
        });
      } catch (e) {
        return json({ ok: false, error: e?.message || "Error de simulación." }, 400);
      }
    }

    if (request.method === "POST" && url.pathname === "/api/stage2/extract") {
      try {
        const seller=await verifySeller(request,env);const isAdmin=await verifyAdmin(request,env);if(!seller&&!isAdmin)return json({ok:false,error:"Inicia sesión."},401);
        const fd = await request.formData();
        const selfieFile = fd.get("selfie");
        const utilityFiles = fd.getAll("utility_files").filter(v => v instanceof File);
        const incomeFiles = fd.getAll("income_files").filter(v => v instanceof File);

        if (!(selfieFile instanceof File)) {
          return json({ ok: false, error: "Falta la selfie del cliente sosteniendo su DPI." }, 400);
        }
        if (!utilityFiles.length) {
          return json({ ok: false, error: "Sube recibo de luz, agua o constancia municipal." }, 400);
        }

        const caseId=String(fd.get("case_id")||"");const rec=await loadCaseRecord(env,caseId);if(!rec)return json({ok:false,error:"Expediente no encontrado."},404);syncLegacyCaseControl(rec);if(!isAdmin&&!sellerOwnsCase(rec,seller))return json({ok:false,error:"Expediente no autorizado."},403);if(rec.estado==="RECHAZADA")return json({ok:false,error:"El expediente está rechazado y cerrado."},403);if(stage1State(rec)!=="APROBADA")return json({ok:false,error:"La Precalificación todavía no está aprobada."},403);if(!rec?.stage3?.seller_ratification?.confirmed)return json({ok:false,error:"Primero el administrador debe enviar las cuotas reales y el vendedor debe ratificar una opción con el cliente."},403);if(rec.proceso!=="FORMALIZACION DE CREDITO")return json({ok:false,error:"El administrador todavía no ha habilitado la Formalización de crédito."},403);if(rec?.stage3?.status==="CLIENTE NO ENVIA DATOS")return json({ok:false,error:"Retoma los documentos desde Mis solicitudes antes de continuar."},400);if(!isAdmin&&rec.stage2&&rec.estado!=="REQUIERE DATOS")return json({ok:false,error:"El Paso 2 está bloqueado. El administrador debe marcar Requiere información para corregirlo."},403);
        const stage1Data = rec.stage1?.data || {};

        const source = stage1Data?.informacion_complementaria?.fuente_ingresos;
        const origin = stage1Data?.informacion_complementaria?.origen_ingresos;
        const subtype = stage1Data?.informacion_complementaria?.subtipo_ingreso;
        const policy = getIncomeSupportPolicy(source, origin, subtype);

        if (policy.required && !incomeFiles.length) {
          return json({ ok: false, error: policy.title + ". " + policy.guidance }, 400);
        }

        assertSupportedFiles([selfieFile], { imagesOnly: true, maxFiles: 1, maxEachMB: 8, maxTotalMB: 8 });
        assertSupportedFiles(utilityFiles, { maxFiles: 3, maxEachMB: 12, maxTotalMB: 24 });
        if (incomeFiles.length) {
          assertSupportedFiles(incomeFiles, { maxFiles: 4, maxEachMB: 12, maxTotalMB: 30 });
        }

        let result,mode="openai";
        if(fd.get("extraction_mode")==="manual")mode="manual";
        else try{result=await extractStage2({selfieFile,utilityFiles,incomeFiles,stage1Data,env});}catch(e){mode="local_ocr";console.warn("stage2 OCR unavailable",String(e?.message||e));}
        if(!result)result={parsed:{fields:[],selfie_check:{persona_visible:null,dpi_visible_junto_al_rostro:null,texto_dpi_comparable:"no_determinado"},domicile_consistency:{status:"insufficient"},income_consistency:{status:policy.required?"insufficient":"not_applicable"},warnings:["Lectura automática no disponible. Revisión humana necesaria."],extraction_mode:mode},request_id:null};
        await persistStage2Documents(env, rec, caseId, { selfie:[selfieFile], utility:utilityFiles, income:incomeFiles });
        addCaseHistory(rec,"STAGE2_DOCUMENTOS_SUBIDOS",isAdmin?"admin":"seller",{selfie:1,domicilio:utilityFiles.length,sustento:incomeFiles.length});
        rec.stage2_draft = { extraction:result.parsed, analyzed_at:new Date().toISOString(), extraction_mode:mode };
        addCaseHistory(rec,mode==="openai"?"STAGE2_DOCUMENTOS_LEIDOS":"STAGE2_REVISION_MANUAL_REQUERIDA",isAdmin?"admin":"seller",{extraction_mode:mode});
        await saveCaseRecord(env, rec);
        return json({
          ok: true,
          extraction: result.parsed,
          documents: rec.stage2_documents || null,
          meta: {
            model: env.OPENAI_MODEL || MODEL_DEFAULT,
            openai_request_id: result.request_id,
            income_support_required: policy.required,
            income_support_rule: policy.code, extraction_mode:mode, human_review_required:true
          }
        });
      } catch (e) {
        console.error("stage2/extract:", e?.message || "unknown");
        return json({ ok: false, error: e?.message || "Error procesando documentos del Paso 2." }, 500);
      }
    }

    if (request.method === "POST" && url.pathname === "/api/final/submit") {
      try {
        const seller=await verifySeller(request,env);const isAdmin=await verifyAdmin(request,env);if(!seller&&!isAdmin)return json({ok:false,error:"Inicia sesión."},401);
        const payload = await request.json();
        if (!payload?.workflow?.reviewed_by_user) return json({ ok: false, error: "Falta confirmación de revisión humana." }, 400);
        const caseId=payload?.stage1?.expediente?.id||payload?.stage2?.expediente?.id;const existing=await loadCaseRecord(env,caseId);if(!existing)return json({ok:false,error:"Expediente no encontrado."},404);syncLegacyCaseControl(existing);if(!isAdmin&&!sellerOwnsCase(existing,seller))return json({ok:false,error:"Expediente no autorizado."},403);if(existing.estado==="RECHAZADA")return json({ok:false,error:"El expediente está rechazado y cerrado."},403);if(stage1State(existing)!=="APROBADA")return json({ok:false,error:"La Precalificación todavía no está aprobada."},403);if(!existing?.stage3?.seller_ratification?.confirmed)return json({ok:false,error:"Debes ratificar una de las cuotas reales antes de completar la Formalización."},403);if(existing.proceso!=="FORMALIZACION DE CREDITO")return json({ok:false,error:"El administrador todavía no habilita el Paso 2."},403);if(existing?.stage3?.status==="CLIENTE NO ENVIA DATOS")return json({ok:false,error:"Retoma los documentos desde Mis solicitudes antes de continuar."},400);if(!isAdmin&&existing.stage2&&existing.estado!=="REQUIERE DATOS")return json({ok:false,error:"El Paso 2 está bloqueado hasta que el administrador solicite información."},403);
        const s2data=payload?.stage2||{},s1data=existing?.stage1?.data||{},dom=s2data.domicilio||{},dig=s2data.digitacion||{};
        if(integrationIdentity(request)){const refs=s2data.referencias;if(!Array.isArray(refs)||refs.length!==3||refs.some(r=>!r?.nombre_completo||!r?.parentesco||!/^\d{8}$/.test(String(r.celular||""))||/CONYUGE|CÓNYUGE|ESPOS/i.test(r.parentesco)||r.mayor_edad_confirmado!=="SI"||r.mismo_domicilio!=="NO"||r.certifica_datos!=="SI"||r.localizable!=="SI"))return json({ok:false,error:"Completa tres referencias que cumplan las reglas."},400);payload.stage1=s1data;}
        if(!dom.direccion_completa)return json({ok:false,error:"Hace falta la dirección completa del domicilio."},400);
        const source=s1data?.informacion_complementaria?.fuente_ingresos||"",origin=s1data?.informacion_complementaria?.origen_ingresos||"";
        const companyGroup=(source==="SALARIO"&&origin==="SALARIO FORMAL")||(source==="RENTAS"&&origin==="JUBILADO");
        const requiredWork=companyGroup?["nombre_empresa","direccion_empresa","telefono_empresa","antiguedad"]:["giro_oficio","direccion_empresa","telefono_empresa","antiguedad"];
        for(const k of requiredWork)if(!String(dig?.[k]??"").trim())return json({ok:false,error:"Falta completar un dato obligatorio de "+(companyGroup?"empresa/institución":"actividad/oficio/remesas")+"."},400);
        const storedDocs=existing.stage2_documents||{},policy=getIncomeSupportPolicy(source,origin,s1data?.informacion_complementaria?.subtipo_ingreso||"");
        if(!(storedDocs.selfie||[]).length)return json({ok:false,error:"Falta la selfie con DPI guardada en el expediente."},400);
        if(!(storedDocs.utility||[]).length)return json({ok:false,error:"Falta el documento de domicilio guardado en el expediente."},400);
        if(policy.required&&!(storedDocs.income||[]).length)return json({ok:false,error:"Falta el sustento de ingresos obligatorio guardado en el expediente."},400);
        const phone = s2data?.digitacion?.telefono_empresa;
        if (phone && !/^\d{8}$/.test(String(phone))) return json({ ok:false, error:"El teléfono de empresa/actividad debe tener exactamente 8 dígitos." }, 400);
        for (const [i, ref] of (payload?.stage2?.referencias || []).entries()) {
          if (!/^\d{8}$/.test(String(ref?.celular || ""))) return json({ ok:false, error:`Referencia ${i+1}: el celular debe tener exactamente 8 dígitos.` }, 400);
        }
        const actorSeller=isAdmin?{id:existing.vendedor_id,name:existing.vendedor}:seller;payload.stage2.expediente={id:caseId,vendedor:actorSeller.name,vendedor_id:actorSeller.id};const isCorrection=Boolean(existing.stage2);let estado=isAdmin&&isCorrection?(formalizationState(existing)||"SUBIDA"):(isCorrection?"REINGRESADO":"SUBIDA"),control2={proceso:"FORMALIZACION DE CREDITO",estado,detalle:null,respuesta_vendedor:String(payload?.stage2?.control?.respuesta_vendedor||"").trim()||null,responded_at:String(payload?.stage2?.control?.respuesta_vendedor||"").trim()?new Date().toISOString():null};payload.stage2.control_etapa2=control2;const result=await submitFinal(payload,env);existing.formalizacion_control={...control2};existing.stage2={data:payload.stage2,control:control2,extraction:existing.stage2_draft?.extraction||existing.stage2?.extraction||null,submitted_at:new Date().toISOString()};delete existing.stage2_draft;syncLegacyCaseControl(existing);addCaseHistory(existing,isAdmin?(isCorrection?"ADMIN_EDIT_STAGE2":"ADMIN_CREATE_STAGE2"):(isCorrection?"STAGE2_REINGRESADO":"STAGE2_SUBIDA"),isAdmin?"admin":"seller",{seller_id:actorSeller.id,seller:actorSeller.name});await saveCaseRecord(env,existing);return json({ok:true,result:{...result,case_id:caseId,estado,persisted:Boolean(env.CREDIZAS_KV)}});
      } catch (e) {
        return json({ ok: false, error: e?.message || "Error en envío final." }, 500);
      }
    }

    return json({ ok: false, error: "Not found" }, 404);
  }
