import { useEffect, useState } from 'react';
import { errorMessage } from '../api';
import { useToast } from './Toast';
import { currentSubscription, disablePush, enablePush, isIos, pushSupport, testPush } from '../push';

type State = 'loading' | 'on' | 'off' | 'denied' | 'ios_needs_home_screen' | 'unsupported';

/** Activar los avisos en este dispositivo, con las instrucciones para iPhone (pantalla de inicio). */
export function PushSettings() {
  const toast = useToast();
  const [state, setState] = useState<State>('loading');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const s = pushSupport();
    if (s !== 'ok') { setState(s); return; }
    if (Notification.permission === 'denied') { setState('denied'); return; }
    void currentSubscription().then((sub) => setState(sub ? 'on' : 'off')).catch(() => setState('off'));
  }, []);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e) { toast.show(errorMessage(e), 'error'); } finally { setBusy(false); }
  };

  return (
    <section className="panel stack" aria-labelledby="push-h" data-testid="push-settings">
      <h2 id="push-h">Avisos en este dispositivo</h2>
      <p className="small muted">Te llegan aunque no tengas SkiTrip abierta: invitaciones, solicitudes de amistad, fechas propuestas para votar y nevadas previstas en el destino de un viaje próximo. Se activan en cada móvil u ordenador por separado.</p>
      {state === 'ios_needs_home_screen' && (
        <div className="notice notice-info stack-s" data-testid="push-ios">
          <p><strong>En iPhone o iPad, primero añade SkiTrip a la pantalla de inicio:</strong></p>
          <ol className="push-steps">
            <li>Abre esta web en Safari.</li>
            <li>Toca el botón Compartir (el cuadrado con la flecha hacia arriba).</li>
            <li>Elige «Añadir a pantalla de inicio» y confirma.</li>
            <li>Abre SkiTrip desde el icono nuevo, entra en tu perfil y vuelve aquí para activar los avisos.</li>
          </ol>
          <p className="small muted">Apple solo permite avisos de webs añadidas a la pantalla de inicio (iOS 16.4 o posterior).</p>
        </div>
      )}
      {state === 'unsupported' && <p className="notice notice-warn">Este navegador no admite avisos. Prueba con Chrome, Edge, Firefox o Safari actualizados.</p>}
      {state === 'denied' && <p className="notice notice-warn">Has bloqueado los avisos de SkiTrip en este navegador. Para activarlos, permite las notificaciones de este sitio en los ajustes del navegador{isIos() ? ' (Ajustes › Notificaciones › SkiTrip)' : ''} y vuelve a cargar la página.</p>}
      {state === 'off' && (
        <div><button type="button" className="btn btn-primary" disabled={busy} onClick={() => void act(async () => {
          const ok = await enablePush();
          setState(ok ? 'on' : Notification.permission === 'denied' ? 'denied' : 'off');
          if (ok) toast.show('Avisos activados en este dispositivo.');
        })}>{busy ? 'Activando…' : 'Activar avisos'}</button></div>
      )}
      {state === 'on' && (
        <div className="stack-s">
          <p data-testid="push-on"><strong>Activados en este dispositivo.</strong></p>
          <div className="cluster">
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void act(async () => {
              const r = await testPush();
              toast.show(r.result === 'ok' ? 'Aviso de prueba enviado: debería llegarte en unos segundos.' : r.result === 'gone' ? 'El dispositivo ya no acepta avisos: vuelve a activarlos.' : 'El servicio de avisos no ha respondido. Prueba en un rato.', r.result === 'ok' ? 'ok' : 'error');
              if (r.result === 'gone') setState('off');
            })}>Enviar aviso de prueba</button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void act(async () => { await disablePush(); setState('off'); toast.show('Avisos desactivados en este dispositivo.'); })}>Desactivar</button>
          </div>
        </div>
      )}
    </section>
  );
}
