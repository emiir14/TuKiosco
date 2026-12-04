export interface LegalSection {
  title: string;
  body: string;
}

export const TERMS_SECTIONS: LegalSection[] = [
  {
    title: '1. Objeto y alcance del servicio',
    body: 'TuKiosco es una plataforma digital diseñada para que kioscos, almacenes, despensas y comercios de cercanía registren sus ventas diarias mediante mensajes escritos o notas de voz enviadas por WhatsApp o desde el navegador web. El servicio no incluye ni reemplaza sistemas de control de stock físico.',
  },
  {
    title: '2. Registro por WhatsApp silencioso',
    body: 'Para mantener una operatoria ágil y sin interrupciones en el mostrador, el canal de WhatsApp recibe los mensajes y audios de ventas del dueño y los cajeros autorizados y actualiza el tablero en tiempo real sin enviar respuestas automáticas de vuelta.',
  },
  {
    title: '3. Perfiles de empleados y candado de 1 hora',
    body: 'Cada comercio titular puede crear cuentas de cajero para sus empleados. Los cajeros pueden registrar ventas nuevas y corregir únicamente ítems cargados en los últimos sesenta (60) minutos. Pasado ese tiempo, los registros quedan bloqueados y solo el dueño puede modificarlos o desactivar una cuenta.',
  },
  {
    title: '4. Módulo de Facturación ARCA (Próximamente)',
    body: 'La sección de Facturación ARCA es una vista previa de una función actualmente en desarrollo. Hasta tanto se habilite la conexión directa oficial, TuKiosco no emite comprobantes fiscales válidos ni CAE, siendo responsabilidad del titular cumplir con su facturación habitual.',
  },
  {
    title: '5. Propiedad de los datos, pausa del servicio y exportación a Excel',
    body: 'Toda la información cargada pertenece al comercio titular. Si decidís pausar tu suscripción o dejar de abonar el servicio, tus registros históricos permanecen disponibles para descargar de forma completa en una planilla Excel y podés reactivar la operación cuando lo desees.',
  },
  {
    title: '6. Limitación de responsabilidad',
    body: 'Dado que el dictado por voz puede presentar variaciones ante ruido ambiente o dicción poco clara, el titular del comercio es responsable de revisar sus totales diarios al realizar el cierre de caja.',
  },
];

export const PRIVACY_SECTIONS: LegalSection[] = [
  {
    title: '1. Datos recopilados',
    body: 'Guardamos el nombre de tu comercio, nombre y correo de contacto, números de WhatsApp autorizados para el dueño y sus cajeros, y los movimientos de ventas, fiados y gastos de caja chica cargados. Las contraseñas se almacenan cifradas de forma irreversible.',
  },
  {
    title: '2. Tratamiento de audios',
    body: 'Las notas de voz se utilizan exclusivamente para convertir lo hablado en renglones de venta dentro de tu planilla. No conservamos archivos de audio brutos después de procesar cada registro.',
  },
  {
    title: '3. Aislamiento entre comercios',
    body: 'Cada kiosco opera en su propio entorno privado y aislado. Ningún usuario ni empleado de otro comercio puede consultar, editar ni descargar tus ventas o listados de clientes.',
  },
  {
    title: '4. Conservación y descarga en Excel tras baja o pausa',
    body: 'Incluso cuando un comercio pausa su suscripción, conservamos sus planillas de forma segura en modo solo lectura para que pueda descargar el respaldo completo en Excel cuando lo necesite o solicitar la eliminación definitiva a soporte.',
  },
];
