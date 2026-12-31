// Copia cada hora las fechas del calendario de Google «Fechas LFdC» a la colección calendario_google (31/12/2026).
// Las muestra el calendario de Inicio, solo al admin. No toca calendario_eventos ni ninguna otra colección.
// Se publica desde la computadora de Gabriel: firebase deploy --only functions
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineString } from 'firebase-functions/params';
import { logger } from 'firebase-functions';
import { GoogleAuth } from 'google-auth-library';
import { ZONA, leerEventos, ventana, sincronizar } from './copia.js';

initializeApp();

// El id no va en el código (el repo es público): firebase deploy lo pregunta y lo guarda en functions/.env.<proyecto>, ignorado por git
const calendarioId = defineString('CALENDARIO_GOOGLE_ID', { description: 'ID del calendario «Fechas LFdC» (Google Calendar > Configuración > Integrar el calendario)' });

export const copiarCalendarioGoogle = onSchedule({
    schedule: '0 * * * *', timeZone: ZONA, region: 'us-east1',
    memory: '256MiB', timeoutSeconds: 120, maxInstances: 1, retryCount: 0
}, async () => {
    const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/calendar.events.readonly'] });
    const rango = ventana(new Date());
    // Si Google falla, leerEventos lanza el error y no se cambia ni se borra nada
    const eventos = await leerEventos({ calendarioId: calendarioId.value().trim(), token: await auth.getAccessToken(), ...rango });
    const r = await sincronizar({ db: getFirestore(), eventos, desde: rango.desde, sello: () => FieldValue.serverTimestamp() });
    logger.info('Calendario de Google copiado', r);
});
