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
  {
    title: '7. Anotador por voz y transcripción',
    body: 'Al usar el anotador por voz aceptás que el audio se envíe al servicio de transcripción Groq Whisper (servidores en Estados Unidos) con el único fin de convertirlo en operaciones de venta. Según las condiciones del proveedor, esos audios no se utilizan para entrenar modelos. Ninguna operación se guarda sola: siempre vas a ver una tarjeta para confirmar, editar o descartar. Podés dejar de usar el micrófono cuando quieras y seguir cargando operaciones por texto o WhatsApp.',
  },
];

export const PRIVACY_SECTIONS: LegalSection[] = [
  {
    title: '1. Datos recopilados',
    body: 'Guardamos el nombre de tu comercio, nombre y correo de contacto, números de WhatsApp autorizados para el dueño y sus cajeros, y los movimientos de ventas, fiados y gastos de caja chica cargados. Las contraseñas se almacenan cifradas de forma irreversible.',
  },
  {
    title: '2. Tratamiento de audios y transcripción con Groq',
    body: 'Las notas de voz se usan exclusivamente para convertir lo hablado en renglones de venta. El audio se envía a Groq Whisper (servidores en Estados Unidos) solo para transcribirlo y, según las condiciones del proveedor, no se utiliza para entrenar modelos. No almacenamos archivos de audio crudos en nuestros servidores: el audio permanece en tu navegador solo hasta que se procesa o descartás la operación. El permiso de micrófono lo administra tu navegador y podés revocarlo cuando quieras.',
  },
  {
    title: '3. Aislamiento entre comercios',
    body: 'Cada kiosco opera en su propio entorno privado y aislado. Ningún usuario ni empleado de otro comercio puede consultar, editar ni descargar tus ventas o listados de clientes.',
  },
  {
    title: '4. Conservación y descarga en Excel tras baja o pausa',
    body: 'Incluso cuando un comercio pausa su suscripción, conservamos sus planillas de forma segura en modo solo lectura para que pueda descargar el respaldo completo en Excel cuando lo necesite o solicitar la eliminación definitiva a soporte.',
  },
  {
    title: '5. Preferencias de voz, retención y datos de clientes',
    body: 'Desde Configuración → Voz y glosario podés elegir el medio de pago por defecto para cuando no lo dictás, ajustar la retención de los registros de uso de voz y exportar o eliminar los datos de un cliente fiado. La retención configurada aplica a los logs de uso, no a archivos de audio crudos, que no conservamos en el servidor.',
  },
];
