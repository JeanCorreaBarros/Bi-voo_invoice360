// Entidades de la planilla de aportes con el código que usa el Ministerio de
// Salud. La lista cambia de vez en cuando: si falta una, la empresa escribe su
// código en Nómina → Planilla y Bi360 lo recuerda.

const EPS = [
  ['EPS001', 'Aliansalud', /aliansalud/], ['EPS002', 'Salud Total', /salud ?total/], ['EPS005', 'Sanitas', /sanitas/], ['EPS008', 'Compensar', /compensar/], ['EPS010', 'Sura', /\bsura\b|suramericana/],
  ['EPS012', 'Comfenalco Valle', /comfenalco( eps)? valle|comfenalco$/], ['EPS017', 'Famisanar', /famisanar/], ['EPS018', 'SOS', /\bs\.?o\.?s\b|servicio occidental/], ['EPS037', 'Nueva EPS', /nueva eps|^nueva$/],
  ['EPS040', 'Savia Salud', /savia/], ['EPS046', 'Salud Mía', /salud ?mia/], ['EPS047', 'Salud Bolívar', /salud ?bolivar/], ['EPSC34', 'Capital Salud', /capital salud/], ['EPSC25', 'Capresoca', /capresoca/],
  ['EPSIC1', 'Dusakawi', /dusakawi/], ['EPSIC3', 'AIC', /\baic\b|asociacion indigena/], ['EPSIC4', 'Anas Wayuu', /anas ?wayuu/], ['EPSIC5', 'Mallamas', /mallamas/], ['EPSIC6', 'Pijaos Salud', /pijaos/],
  ['ESSC07', 'Mutual Ser', /mutual ?ser/], ['ESSC18', 'Emssanar', /emss?anar/], ['ESSC24', 'Coosalud', /coosalud/], ['ESSC62', 'Asmet Salud', /asmet/], ['CCFC20', 'Comfachocó', /comfachoco/],
  ['CCFC33', 'Familiar de Colombia', /familiar de colombia/], ['CCFC50', 'Comfaoriente', /comfaoriente/], ['CCFC55', 'Cajacopi', /cajacopi/]
]
const AFP = [
  ['25-14', 'Colpensiones', /colpensiones|\biss\b/], ['230301', 'Porvenir', /porvenir/], ['230201', 'Protección', /proteccion/], ['231001', 'Colfondos', /colfondos/], ['230901', 'Skandia', /skandia|old ?mutual/],
  ['25-2', 'Caxdac', /caxdac/], ['25-3', 'Fonprecon', /fonprecon/]
]
const ARL = [
  ['14-28', 'Sura', /\bsura\b|suramericana|suratep/], ['14-23', 'Positiva', /positiva/], ['14-4', 'AXA Colpatria', /colpatria|\baxa\b/], ['14-7', 'Bolívar', /bolivar/], ['14-25', 'Colmena', /colmena/],
  ['14-29', 'La Equidad', /equidad/], ['14-30', 'Mapfre', /mapfre/], ['14-17', 'Alfa', /\balfa\b/], ['14-8', 'Aurora', /aurora/]
]
const CCF = [
  ['CCF24', 'Compensar', /compensar/], ['CCF22', 'Colsubsidio', /colsubsidio/], ['CCF21', 'Cafam', /cafam$/], ['CCF04', 'Comfama', /comfama$/], ['CCF03', 'Comfenalco Antioquia', /comfenalco antioquia/], ['CCF57', 'Comfandi', /comfandi/],
  ['CCF56', 'Comfenalco Valle', /comfenalco( del)? valle/], ['CCF39', 'Cajasan', /cajasan/], ['CCF40', 'Comfenalco Santander', /comfenalco santander/], ['CCF06', 'Combarranquilla', /combarranquilla/], ['CCF07', 'Comfamiliar Atlántico', /comfamiliar( del)? atlantico/],
  ['CCF05', 'Cajacopi', /cajacopi/], ['CCF08', 'Comfenalco Cartagena', /comfenalco (cartagena|bolivar)/], ['CCF09', 'Comfamiliar Cartagena', /comfamiliar (cartagena|bolivar)/], ['CCF10', 'Comfaboy', /comfaboy/], ['CCF11', 'Confa Caldas', /confa|comfamiliar(es)?( de)? caldas/],
  ['CCF13', 'Comfaca', /comfaca$/], ['CCF14', 'Comfacauca', /comfacauca/], ['CCF15', 'Comfacesar', /comfacesar/], ['CCF16', 'Comfacor', /comfacor/], ['CCF26', 'Comfacundi', /comfacundi/], ['CCF29', 'Comfachocó', /comfachoco/],
  ['CCF30', 'Comfaguajira', /comfaguajira|comfamiliar( de la)? guajira/], ['CCF32', 'Comfamiliar Huila', /comfamiliar( del)? huila/], ['CCF33', 'Cajamag', /cajamag/], ['CCF34', 'Cofrem', /cofrem/], ['CCF35', 'Comfamiliar Nariño', /comfamiliar( de)? nari/],
  ['CCF36', 'Comfaoriente', /comfaoriente/], ['CCF37', 'Comfanorte', /comfanorte/], ['CCF38', 'Cafaba', /cafaba/], ['CCF41', 'Comfasucre', /comfasucre/], ['CCF43', 'Comfenalco Quindío', /comfenalco quindio/], ['CCF44', 'Comfamiliar Risaralda', /comfamiliar( de)? risaralda/],
  ['CCF46', 'Cafasur', /cafasur/], ['CCF48', 'Comfatolima', /comfatolima/], ['CCF50', 'Comfenalco Tolima', /comfenalco tolima/], ['CCF63', 'Comfamiliar Putumayo', /comfamiliar( del)? putumayo/], ['CCF64', 'Cajasai', /cajasai/], ['CCF65', 'Cafamaz', /cafamaz/],
  ['CCF67', 'Comfiar', /comfiar/], ['CCF68', 'Comcaja', /comcaja/], ['CCF69', 'Comfacasanare', /comfacasanare/]
]
const LISTS = { EPS, AFP, ARL, CCF }
export const ENTITY_NAMES = { EPS: 'EPS', AFP: 'Fondo de pensiones', ARL: 'ARL', CCF: 'Caja de compensación' }
export const ENTITIES = Object.fromEntries(Object.entries(LISTS).map(([kind, list]) => [kind, list.map(([code, name]) => ({ code, name }))]))

export const plain = (value) => String(value ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.,]/g, '').replace(/\s+/g, ' ').trim()
export const entityKey = (kind, name) => `${kind}|${plain(name)}`

/** El código de una entidad por su nombre: el que eligió la empresa o el que Bi360 reconoce. */
export function codeOf(kind, name, chosen = {}) {
  if (!plain(name)) return null
  return chosen[entityKey(kind, name)] ?? LISTS[kind].find(([, , pattern]) => pattern.test(plain(name)))?.[0] ?? null
}
export const isEntityCode = (value) => /^[A-Z0-9][A-Z0-9-]{3,5}$/.test(value)
