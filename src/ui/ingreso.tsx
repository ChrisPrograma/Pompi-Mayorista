/**
 * Entrar, crear la cuenta y recuperar la contraseña.
 *
 * Una sola pantalla con dos solapas, no dos pantallas: quien llega la primera
 * vez no tiene cuenta y tiene que ver "Crear mi cuenta" sin buscarlo; quien ya
 * la tiene no tiene que salir de ningún lado para entrar.
 *
 * "Olvidé mi contraseña" y "Elegir contraseña nueva" no son solapas: se llega a
 * ellas desde un enlace, no se eligen. Por eso viven en la misma pantalla pero
 * con las solapas escondidas.
 *
 * Solo aparece cuando hay backend configurado. Sin backend la app entra directa
 * y guarda todo en el dispositivo — no tiene sentido pedirle una contraseña a
 * alguien para después guardarle los datos en su propio teléfono.
 */

import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  cambiarContrasena, contrasenaValida, entrar, ErrorIngreso, pedirRecuperacion, registrarse,
  reglasContrasena, type Recuperacion, type Sesion,
} from '../data/sesion.ts';
import { Icono } from './componentes.tsx';

type Modo = 'entrar' | 'registro' | 'olvide' | 'nueva';

/** Lo mismo que se le dice en cualquier pantalla cuando falla la conexión. */
const SIN_SENAL = 'No se pudo conectar. Fijate que tengas señal y probá de nuevo.';

/** Segundos que tiene que esperar para pedir otro mail: Supabase no deja antes. */
const ESPERA_REENVIO = 60;

/** La contraseña con el botón "Ver", igual en las tres pantallas que la piden. */
const CampoContrasena = ({
  valor, alCambiar, nueva,
}: { valor: string; alCambiar: (v: string) => void; nueva: boolean }) => {
  const [ver, setVer] = useState(false);
  return (
    <label className="campo">
      <span>{nueva ? 'Tu contraseña nueva' : 'Tu contraseña'}</span>
      <span className="campo-con-boton">
        <input className="texto" type={ver ? 'text' : 'password'}
          autoComplete={nueva ? 'new-password' : 'current-password'} value={valor}
          onChange={(ev: ChangeEvent<HTMLInputElement>) => alCambiar(ev.target.value)} />
        {/* Poder verla importa: escribir a ciegas en un celular, en la calle
            y con el sol de frente, es la causa número uno de "no me deja entrar". */}
        <button type="button" className="ver-clave" onClick={() => setVer((v) => !v)}>
          {ver ? 'Ocultar' : 'Ver'}
        </button>
      </span>
    </label>
  );
};

/** Las reglas se tildan mientras escribe. Decirle después de apretar "no cumple
 *  los requisitos" obliga a adivinar cuál. */
const ReglasContrasena = ({ contrasena }: { contrasena: string }) => (
  <ul className="reglas">
    {reglasContrasena.map((r) => {
      const ok = r.cumple(contrasena);
      return (
        <li key={r.texto} className={ok ? 'ok' : ''}>
          <Icono id={ok ? 'i-check' : 'i-minus'} clase="ico-s" /> {r.texto}
        </li>
      );
    })}
  </ul>
);

const Aviso = ({ error }: { error: string | null }) => error ? (
  <div className="ingreso-error" role="alert">
    <Icono id="i-alert" clase="ico-s" /> <span>{error}</span>
  </div>
) : null;

/**
 * Pedir el enlace al mail.
 *
 * La confirmación dice lo mismo exista o no la cuenta: si dijera "ese mail no
 * está registrado", el formulario serviría para averiguar quién tiene cuenta.
 */
const PedirEnlace = ({
  emailInicial, aviso, alVolver,
}: { emailInicial: string; aviso: string | null; alVolver: () => void }) => {
  const [mail, setMail] = useState(emailInicial);
  const [error, setError] = useState<string | null>(aviso);
  const [trabajando, setTrabajando] = useState(false);
  const [enviadoA, setEnviadoA] = useState<string | null>(null);
  const [espera, setEspera] = useState(0);

  useEffect(() => {
    if (espera <= 0) return;
    const t = setTimeout(() => setEspera((e) => e - 1), 1000);
    return () => clearTimeout(t);
  }, [espera]);

  const enviar = async (ev: FormEvent) => {
    ev.preventDefault();
    if (trabajando || espera > 0 || !mail.trim()) return;
    setError(null);
    setTrabajando(true);
    try {
      await pedirRecuperacion(mail);
      setEnviadoA(mail.trim());
      setEspera(ESPERA_REENVIO);
    } catch (e) {
      setError(e instanceof ErrorIngreso ? e.message : SIN_SENAL);
    } finally {
      setTrabajando(false);
    }
  };

  return (
    <form className="ingreso-form" onSubmit={enviar}>
      {enviadoA ? (
        <div className="ingreso-aviso" role="status">
          <Icono id="i-check" clase="ico-s" />
          <span>
            Si <b>{enviadoA}</b> tiene una cuenta, te mandamos un mail con un enlace para
            elegir una contraseña nueva. Puede tardar unos minutos; si no aparece, mirá
            en Spam.
          </span>
        </div>
      ) : (
        <label className="campo">
          <span>Tu mail</span>
          <input className="texto" type="email" inputMode="email" autoComplete="username"
            autoCapitalize="none" autoCorrect="off" value={mail} placeholder="nombre@mail.com"
            onChange={(ev: ChangeEvent<HTMLInputElement>) => setMail(ev.target.value)} />
        </label>
      )}

      <Aviso error={error} />

      <button className="btn lg block" type="submit"
        disabled={trabajando || espera > 0 || !mail.trim()}>
        {trabajando
          ? 'Enviando…'
          : espera > 0
            ? `Volver a enviar en ${espera} s`
            : enviadoA ? 'Volver a enviar el mail' : 'Mandame el enlace'}
      </button>

      <p className="ingreso-pie">
        <button type="button" className="ingreso-link" onClick={alVolver}>Volver a entrar</button>
      </p>
    </form>
  );
};

/** La pantalla a la que llega desde el enlace del mail. */
const ElegirContrasenaNueva = ({
  recuperacion, alReclamar, alEntrar,
}: {
  recuperacion: Extract<Recuperacion, { ok: true }>;
  alReclamar?: () => Promise<string | null>;
  alEntrar: (s: Sesion) => void;
}) => {
  const [contrasena, setContrasena] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [trabajando, setTrabajando] = useState(false);
  const listo = contrasenaValida(contrasena);

  const guardar = async (ev: FormEvent) => {
    ev.preventDefault();
    if (trabajando || !listo) return;
    setError(null);
    setTrabajando(true);
    try {
      const s = await cambiarContrasena(recuperacion, contrasena);
      const problema = alReclamar ? await alReclamar() : null;
      if (problema) { setError(problema); setTrabajando(false); return; }
      alEntrar(s);
    } catch (e) {
      setError(e instanceof ErrorIngreso ? e.message : SIN_SENAL);
      setTrabajando(false);
    }
  };

  return (
    <form className="ingreso-form" onSubmit={guardar}>
      <CampoContrasena valor={contrasena} alCambiar={setContrasena} nueva />
      <ReglasContrasena contrasena={contrasena} />
      <Aviso error={error} />
      <button className="btn lg block" type="submit" disabled={trabajando || !listo}>
        {trabajando ? 'Guardando…' : 'Guardar y entrar'}
      </button>
    </form>
  );
};

export const PantallaAcceso = ({
  alEntrar, alCerrar, alReclamar, modoInicial = 'entrar', recuperacion = null,
}: {
  alEntrar: (s: Sesion) => void;
  /** Sin esto no habría forma de volver a la app sin cuenta. */
  alCerrar?: () => void;
  /** Asocia al usuario con el negocio. Devuelve el motivo si no se pudo. */
  alReclamar?: () => Promise<string | null>;
  modoInicial?: 'entrar' | 'registro';
  /** Lo que dejó el enlace del mail, si se llegó desde uno. */
  recuperacion?: Recuperacion | null;
}) => {
  const [modo, setModo] = useState<Modo>(
    recuperacion ? (recuperacion.ok ? 'nueva' : 'olvide') : modoInicial,
  );
  const [email, setEmail] = useState('');
  const [contrasena, setContrasena] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [trabajando, setTrabajando] = useState(false);

  const registrando = modo === 'registro';
  const entrando = modo === 'entrar' || modo === 'registro';
  const listo = Boolean(email.trim()) && (registrando ? contrasenaValida(contrasena) : Boolean(contrasena));

  const cambiarModo = (m: Modo) => {
    setModo(m);
    setError(null);
    setContrasena('');
  };

  const enviar = async (ev: FormEvent) => {
    ev.preventDefault();
    if (trabajando || !listo) return;
    setError(null);
    setTrabajando(true);
    try {
      const s = registrando ? await registrarse(email, contrasena) : await entrar(email, contrasena);
      const problema = alReclamar ? await alReclamar() : null;
      if (problema) { setError(problema); setTrabajando(false); return; }
      alEntrar(s);
    } catch (e) {
      setError(e instanceof ErrorIngreso
        ? e.message
        // Un fallo de red acá casi siempre es falta de señal, no datos mal puestos.
        : SIN_SENAL);
      setTrabajando(false);
    }
  };

  const bajada =
    modo === 'registro' ? 'Creá tu cuenta para que tus ventas se guarden y las veas desde cualquier teléfono.'
    : modo === 'olvide' ? 'Poné el mail con el que te registraste y te mandamos un enlace para elegir una contraseña nueva.'
    : modo === 'nueva' ? 'Elegí tu contraseña nueva. Con eso ya entrás.'
    : 'Entrá para que tus ventas se guarden y las veas desde cualquier teléfono.';

  return (
    <div className="app">
      <div className="ingreso">
        {alCerrar && (
          <button className="ingreso-volver" onClick={alCerrar} aria-label="Volver a la app">
            <Icono id="i-back" clase="ico-s" /> Volver
          </button>
        )}

        <div className="ingreso-marca">
          <div className="brand-mark grande"><Icono id="i-paw" /></div>
          <h1>Pompi Mayorista</h1>
          <p>{bajada}</p>
        </div>

        {entrando && (
          <div className="solapas" role="tablist">
            <button role="tab" aria-selected={!registrando} onClick={() => cambiarModo('entrar')}>
              Ya tengo cuenta
            </button>
            <button role="tab" aria-selected={registrando} onClick={() => cambiarModo('registro')}>
              Crear mi cuenta
            </button>
          </div>
        )}

        {modo === 'olvide' && (
          <PedirEnlace emailInicial={email}
            aviso={recuperacion && !recuperacion.ok ? recuperacion.motivo : null}
            alVolver={() => cambiarModo('entrar')} />
        )}

        {modo === 'nueva' && recuperacion?.ok && (
          <ElegirContrasenaNueva recuperacion={recuperacion}
            {...(alReclamar ? { alReclamar } : {})} alEntrar={alEntrar} />
        )}

        {entrando && (
          <>
            <form className="ingreso-form" onSubmit={enviar}>
              <label className="campo">
                <span>Tu mail</span>
                <input className="texto" type="email" inputMode="email"
                  autoComplete={registrando ? 'email' : 'username'}
                  autoCapitalize="none" autoCorrect="off" value={email} placeholder="nombre@mail.com"
                  onChange={(ev: ChangeEvent<HTMLInputElement>) => setEmail(ev.target.value)} />
              </label>

              <CampoContrasena valor={contrasena} alCambiar={setContrasena} nueva={registrando} />

              {registrando && <ReglasContrasena contrasena={contrasena} />}

              <Aviso error={error} />

              <button className="btn lg block" type="submit" disabled={trabajando || !listo}>
                {trabajando
                  ? (registrando ? 'Creando…' : 'Entrando…')
                  : (registrando ? 'Crear mi cuenta' : 'Entrar')}
              </button>
            </form>

            <p className="ingreso-pie">
              {registrando
                ? 'Con mayúsculas y números alcanza. No hacen falta símbolos raros.'
                : (
                  <button type="button" className="ingreso-link" onClick={() => cambiarModo('olvide')}>
                    ¿No te acordás la contraseña? Cambiala desde tu mail
                  </button>
                )}
            </p>
          </>
        )}
      </div>
    </div>
  );
};
