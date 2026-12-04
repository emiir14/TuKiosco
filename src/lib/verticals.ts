export type VerticalKey = 'kiosco' | 'maxikioscos' | 'despensas' | 'polirrubros';

export interface VerticalConfig {
  key: VerticalKey;
  path: '/' | '/maxikioscos' | '/despensas' | '/polirrubros';
  shortLabel: string;
  tradeNoun: string;
  seoTitle: string;
  seoDescription: string;
  eyebrow: string;
  h1: string;
  heroSubtitle: string;
  exampleTranscript: string;
  exampleItems: Array<{ label: string; amount: string }>;
  exampleTotal: string;
  problemHeadline: string;
  problemSubtitle: string;
  howHeadline: string;
  howFeatureHeadline: string;
  howFeatureBody: string;
}

export const VERTICAL_LIST: VerticalConfig[] = [
  {
    key: 'kiosco',
    path: '/',
    shortLabel: 'Kioscos',
    tradeNoun: 'kiosco',
    seoTitle: 'TuKiosco — Anotá ventas, proveedores, pagos, fiados y envases en un solo panel',
    seoDescription:
      'Dejá el cuaderno en tu kiosco: anotá ventas, cuánto le debés a cada proveedor, qué pagaste a quién, fiados y envases por audio de WhatsApp o web y bajá todo a Excel.',
    eyebrow: 'Todo tu mostrador ordenado sin cargar listas de precios',
    h1: 'Dejá el cuaderno: anotá ventas, proveedores, fiados y envases hablando',
    heroSubtitle:
      'Mandás un audio por WhatsApp o web y ordenás al instante qué vendiste, qué pagaste, cuánto debés al proveedor y quién te debe un envase.',
    exampleTranscript:
      '“2 Coca Cola 500ml efectivo, anotá 1 Coca fiado a Juan y un envase prestado a Marta”',
    exampleItems: [
      { label: '2x Coca Cola 500ml · Efectivo', amount: '$ 3.600' },
      { label: 'Fiado a Juan · 1x Coca Cola 500ml', amount: 'Debe $1.800' },
      { label: 'Envase prestado · Marta (1x 1.25L)', amount: 'Pendiente' },
    ],
    exampleTotal: 'En el panel al instante',
    problemHeadline: 'Cuando anotás ventas, proveedores, fiados y envases en hojas sueltas, siempre se pierde plata',
    problemSubtitle:
      'Un papel con lo que te dejó el distribuidor, otro con lo que ya pagaste, el cuaderno de fiados y una nota con quién se llevó el envase retornable. TuKiosco junta todo eso en un solo panel vivo para que cierres el día sin dudas.',
    howHeadline: 'El panel donde anotás todo lo que pasa en tu mostrador',
    howFeatureHeadline: 'Una sola pantalla para saber qué entró, qué pagaste y qué te deben',
    howFeatureBody:
      'Dictás por WhatsApp o desde la caja sin cargar listas ni códigos de barras. Todo queda ordenado al instante para revisar por hoy, semana, mes o bajarlo completo a Excel.',
  },
  {
    key: 'maxikioscos',
    path: '/maxikioscos',
    shortLabel: 'Maxikioscos 24h',
    tradeNoun: 'maxikiosco',
    seoTitle: 'Sistema sin stock para maxikiosco | Anotá ventas por voz — TuKiosco',
    seoDescription:
      'Sistema sin stock obligatorio para maxikioscos 24 horas: controlá turno mañana, tarde y noche con apertura real, candado de 1 hora para cajeros y cierre en Excel.',
    eyebrow: 'Sistema sin stock para maxikioscos 24 horas y drugstores',
    h1: 'Controlá los 3 turnos de tu maxikiosco sin perder tiempo cargando miles de códigos',
    heroSubtitle:
      'En un maxikiosco con fila y turnos rotativos, nadie escanea 2.000 caramelos ni carga listas eternas. Tus cajeros dictan por WhatsApp o web en 3 segundos y vos ves hora real de apertura, cierre y ventas al instante.',
    exampleTranscript:
      '“Vendí 2 Marlboro Box a 4300 transferencia y 2 Speed lata a 2100 Mercado Pago”',
    exampleItems: [
      { label: '2x Marlboro Box · Transferencia', amount: '$ 8.600' },
      { label: '2x Speed Lata · Mercado Pago', amount: '$ 4.200' },
    ],
    exampleTotal: '+$ 12.800',
    problemHeadline: 'Cuando rotan los turnos, el cuaderno no alcanza para saber qué pasó en el mostrador',
    problemSubtitle:
      'En un maxikiosco abierto todo el día necesitás saber a qué hora arrancó cada turno, qué medio de pago entró de madrugada y asegurar que nadie cambie números del turno anterior.',
    howHeadline: 'Control total para maxikioscos con múltiples cajeros',
    howFeatureHeadline: 'Audios al instante, hora real de apertura y candado de 1 hora',
    howFeatureBody:
      'Creás un perfil para cada cajero en 10 segundos con su horario pactado. Pueden corregir errores propios durante la primera hora; después queda bloqueado y el sistema marca a qué hora vendieron el primer producto.',
  },
  {
    key: 'despensas',
    path: '/despensas',
    shortLabel: 'Despensas de barrio',
    tradeNoun: 'despensa',
    seoTitle: 'Control de caja para despensa de barrio por voz y WhatsApp — TuKiosco',
    seoDescription:
      'Control de caja simple para despensas y almacenes de barrio: anotá ventas, fiado de vecinos y gastos de caja chica hablando por WhatsApp. Descargá tu cierre en Excel.',
    eyebrow: 'Control de caja para despensas y almacenes de barrio',
    h1: 'Ordená la caja de tu despensa y el fiado de los vecinos hablando por WhatsApp',
    heroSubtitle:
      'Olvidate de los papelitos sueltos con lo que te debe cada vecino o lo que pagaste al repartidor. Decí “1 yerba Playadito fiado a Marta 3100” o “pagué 15.000 de hielo en efectivo” y se ordena solo.',
    exampleTranscript:
      '“Anotá 1 yerba Playadito 500g fiado a Marta a 3100 y 2 panes lactal a 2400 efectivo”',
    exampleItems: [
      { label: '1x Yerba Playadito 500g · Fiado (Marta)', amount: '$ 3.100' },
      { label: '2x Pan Lactal · Efectivo', amount: '$ 4.800' },
    ],
    exampleTotal: '+$ 7.900',
    problemHeadline: 'Entre vecinos fiados, pagos al proveedor y caja diaria, los papeles se pierden',
    problemSubtitle:
      'En una despensa de barrio atendés rápido entre balanza, heladera y mostrador. Si anotás el fiado en un papel y los gastos en otro, al final de la semana nunca te cierra el efectivo.',
    howHeadline: 'Pensado para el día a día real de una despensa de barrio',
    howFeatureHeadline: 'Ventas, fiados por cliente y gastos de caja chica en un solo tablero',
    howFeatureBody:
      'Cuando te pagan una cuenta pendiente tocás “Cobrado” en efectivo o Mercado Pago y se suma directo a la caja del día. Sin planillas raras ni control de stock.',
  },
  {
    key: 'polirrubros',
    path: '/polirrubros',
    shortLabel: 'Polirrubros',
    tradeNoun: 'polirrubro',
    seoTitle: 'Anotar ventas por voz para polirrubro | Caja sin catálogo — TuKiosco',
    seoDescription:
      'Anotá ventas por voz para tu polirrubro sin armar catálogos infinitos: pilas, librería, bazar, regalería y golosinas directo por audio de WhatsApp y descarga en Excel.',
    eyebrow: 'Anotar ventas por voz para polirrubros y regalerías de barrio',
    h1: 'Anotá ventas de cientos de rubros distintos hablando en 3 segundos, sin catálogo previo',
    heroSubtitle:
      'En un polirrubro vendés desde pilas y cuadernos hasta termos o artículos de bazar que cambian de precio todas las semanas. Hablás natural por WhatsApp o web y el ítem queda registrado al instante.',
    exampleTranscript:
      '“Vendí 1 par de pilas AA a 2500 efectivo y 1 cuaderno tapa dura a 4800 Mercado Pago”',
    exampleItems: [
      { label: '1x Par de pilas AA · Efectivo', amount: '$ 2.500' },
      { label: '1x Cuaderno tapa dura · Mercado Pago', amount: '$ 4.800' },
    ],
    exampleTotal: '+$ 7.300',
    problemHeadline: 'Armar código de barras para cada artículo suelto de bazar o librería es imposible',
    problemSubtitle:
      'Los sistemas tradicionales te exigen cargar miles de precios que en un polirrubro cambian todo el tiempo. Con TuKiosco dictás el producto y el precio del momento en segundos.',
    howHeadline: 'Simple para locales con mercadería variada todo el año',
    howFeatureHeadline: 'Sin códigos de barras, pero con ranking real y descarga Excel',
    howFeatureBody:
      'Aunque vendas cosas distintas todos los días, el tablero agrupa los artículos que más salen, separa efectivo de transferencias y te deja bajar la planilla Excel completa con un clic.',
  },
];

export function getVerticalByPath(pathname: string): VerticalConfig {
  const clean = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
  return (
    VERTICAL_LIST.find((v) => v.path === clean) || VERTICAL_LIST[0]
  );
}
