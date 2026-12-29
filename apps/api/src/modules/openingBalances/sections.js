// Definición única de las secciones de Saldos Iniciales. De aquí salen la
// plantilla de Excel, la lectura del archivo, la validación y las tablas de la
// pantalla: agregar una columna es agregarla aquí.
//
// type: text | code (texto sin puntos ni espacios) | money | quantity |
//       integer | date | option

export const SECTIONS = [
  {
    key: 'accounts',
    title: 'Cuentas contables',
    help: 'Balance de prueba a la fecha de corte. Las cuentas en cero se ignoran.',
    columns: [
      { key: 'code', label: 'Cuenta', type: 'code', required: true, width: 14 },
      { key: 'name', label: 'Nombre de la cuenta', type: 'text', width: 44, hint: 'Solo es obligatorio si la cuenta no existe en el plan de cuentas' },
      { key: 'debit', label: 'Débito', type: 'money', width: 18 },
      { key: 'credit', label: 'Crédito', type: 'money', width: 18 },
      { key: 'nit', label: 'NIT del tercero', type: 'code', width: 18 },
      { key: 'thirdName', label: 'Nombre del tercero', type: 'text', width: 32 }
    ]
  },
  {
    key: 'receivables',
    title: 'Por cobrar',
    help: 'Una fila por cada factura que un cliente te debe, con el saldo pendiente.',
    columns: [
      { key: 'nit', label: 'NIT o cédula', type: 'code', required: true, width: 18 },
      { key: 'name', label: 'Cliente', type: 'text', required: true, width: 36 },
      { key: 'number', label: 'Factura', type: 'text', required: true, width: 16, hint: 'Con su prefijo, por ejemplo FE-1520' },
      { key: 'date', label: 'Fecha', type: 'date', required: true, width: 14 },
      { key: 'dueDate', label: 'Vencimiento', type: 'date', width: 14 },
      { key: 'balance', label: 'Saldo pendiente', type: 'money', required: true, width: 18 },
      { key: 'phone', label: 'Teléfono', type: 'text', width: 16 },
      { key: 'email', label: 'Correo', type: 'text', width: 28 },
      { key: 'address', label: 'Dirección', type: 'text', width: 30 }
    ]
  },
  {
    key: 'payables',
    title: 'Por pagar',
    help: 'Una fila por cada factura que le debes a un proveedor, con el saldo pendiente.',
    columns: [
      { key: 'nit', label: 'NIT o cédula', type: 'code', required: true, width: 18 },
      { key: 'name', label: 'Proveedor', type: 'text', required: true, width: 36 },
      { key: 'number', label: 'Factura', type: 'text', required: true, width: 16 },
      { key: 'date', label: 'Fecha', type: 'date', required: true, width: 14 },
      { key: 'dueDate', label: 'Vencimiento', type: 'date', width: 14 },
      { key: 'balance', label: 'Saldo pendiente', type: 'money', required: true, width: 18 },
      { key: 'phone', label: 'Teléfono', type: 'text', width: 16 },
      { key: 'email', label: 'Correo', type: 'text', width: 28 },
      { key: 'address', label: 'Dirección', type: 'text', width: 30 }
    ]
  },
  {
    key: 'inventory',
    title: 'Inventario',
    help: 'Una fila por producto. Si está en varias bodegas o lotes, repite el producto en otra fila.',
    columns: [
      { key: 'sku', label: 'SKU', type: 'text', required: true, width: 18 },
      { key: 'name', label: 'Producto', type: 'text', width: 40, hint: 'Obligatorio si el producto es nuevo' },
      { key: 'quantity', label: 'Cantidad', type: 'quantity', width: 12 },
      { key: 'cost', label: 'Costo unitario', type: 'money', width: 16 },
      { key: 'price', label: 'Precio de venta', type: 'money', width: 16 },
      { key: 'warehouse', label: 'Bodega', type: 'text', width: 22, hint: 'Vacío = bodega principal' },
      { key: 'unit', label: 'Unidad', type: 'text', width: 10 },
      { key: 'allowsDecimals', label: 'Permite decimales', type: 'option', options: ['NO', 'SI'], width: 18 },
      { key: 'type', label: 'Tipo', type: 'option', options: ['Producto', 'Servicio', 'Materia prima', 'Producto terminado'], width: 18 },
      { key: 'category', label: 'Categoría', type: 'text', width: 20 },
      { key: 'batch', label: 'Lote', type: 'text', width: 14 },
      { key: 'expiryDate', label: 'Vence', type: 'date', width: 14 },
      { key: 'accountCode', label: 'Cuenta contable', type: 'code', width: 16, hint: 'Vacío = cuenta de inventario configurada' }
    ]
  },
  {
    key: 'banks',
    title: 'Bancos',
    help: 'Una fila por cuenta bancaria. El efectivo en caja va en Cuentas contables. Un sobregiro va en negativo.',
    columns: [
      { key: 'bankName', label: 'Banco', type: 'text', required: true, width: 26 },
      { key: 'accountNumber', label: 'Número de cuenta', type: 'code', required: true, width: 22 },
      { key: 'accountType', label: 'Tipo de cuenta', type: 'option', options: ['Ahorros', 'Corriente'], required: true, width: 16 },
      { key: 'balance', label: 'Saldo', type: 'money', required: true, width: 18 },
      { key: 'accountCode', label: 'Cuenta contable', type: 'code', width: 16, hint: 'Vacío = cuenta de bancos configurada' }
    ]
  },
  {
    key: 'assets',
    title: 'Activos fijos',
    help: 'Costo de compra y depreciación acumulada a la fecha de corte.',
    columns: [
      { key: 'code', label: 'Código', type: 'text', required: true, width: 14 },
      { key: 'name', label: 'Activo', type: 'text', required: true, width: 36 },
      { key: 'accountCode', label: 'Cuenta contable', type: 'code', required: true, width: 16 },
      { key: 'purchaseDate', label: 'Fecha de compra', type: 'date', required: true, width: 16 },
      { key: 'cost', label: 'Costo', type: 'money', required: true, width: 18 },
      { key: 'lifeMonths', label: 'Vida útil (meses)', type: 'integer', required: true, width: 18 },
      { key: 'accumulated', label: 'Depreciación acumulada', type: 'money', width: 24 }
    ]
  },
  {
    key: 'numbering',
    title: 'Consecutivos',
    help: 'Último número de factura que usaste con cada prefijo: la siguiente factura sigue desde ahí.',
    columns: [
      { key: 'prefix', label: 'Prefijo', type: 'code', required: true, width: 12 },
      { key: 'lastNumber', label: 'Último número usado', type: 'integer', required: true, width: 22 },
      { key: 'fromNumber', label: 'Autorizado desde', type: 'integer', width: 18, hint: 'Obligatorio si el prefijo es nuevo' },
      { key: 'toNumber', label: 'Autorizado hasta', type: 'integer', width: 18, hint: 'Obligatorio si el prefijo es nuevo' }
    ]
  }
]

export const SECTION_BY_KEY = Object.fromEntries(SECTIONS.map((s) => [s.key, s]))

export const MAX_ROWS = 20000

export const emptyData = () => Object.fromEntries(SECTIONS.map((s) => [s.key, []]))

export const normalizeText = (value) =>
  String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
