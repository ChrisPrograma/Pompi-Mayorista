/**
 * Tests de "Olvidé mi contraseña".
 *
 * No prueban que Supabase mande un mail —eso solo se prueba mandando uno—, sino
 * lo que sí es nuestro y se puede romper sin que nadie lo note: leer bien lo que
 * deja el enlace en la URL, no mostrarle la pantalla de contraseña nueva a quien
 * no viene de una recuperación, y no mandar nada a la red con datos inválidos.
 */

import { afterEach, describe, expect, it } from 'vitest';
import {
  cambiarContrasena, enCastellano, leerRecuperacion, pedirRecuperacion,
} from '../sesion.ts';

const AHORA = 1_000_000;

/**
 * El mensaje con el que falla una promesa, o '' si no falla.
 *
 * El shim de vitest con el que corre `node scripts/tests.mjs` no trae
 * `.rejects`; esto anda igual en los dos runners.
 */
const mensajeDe = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return ''; } catch (e) { return e instanceof Error ? e.message : String(e); }
};

describe('leerRecuperacion: lo que deja el enlace del mail', () => {
  it('lee la sesión de recuperación del # de la URL', () => {
    const r = leerRecuperacion(
      '#access_token=AAA&expires_in=3600&refresh_token=RRR&token_type=bearer&type=recovery', AHORA);
    expect(r).toEqual({ ok: true, accessToken: 'AAA', refreshToken: 'RRR', venceEn: AHORA + 3_600_000 - 60_000 });
  });

  it('acepta el # con o sin el signo', () => {
    expect(leerRecuperacion('access_token=A&refresh_token=R&type=recovery', AHORA)?.ok).toBe(true);
  });

  it('un enlace vencido o ya usado vuelve como error, no como sesión', () => {
    const r = leerRecuperacion(
      '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired', AHORA);
    expect(r?.ok).toBe(false);
    expect(r && !r.ok ? r.motivo : '').toContain('venció');
  });

  it('una URL común no es una recuperación', () => {
    expect(leerRecuperacion('', AHORA)).toBeNull();
    expect(leerRecuperacion('#', AHORA)).toBeNull();
    expect(leerRecuperacion('#/vender', AHORA)).toBeNull();
  });

  it('un token de otra cosa (confirmar el mail, por ejemplo) no abre la pantalla de contraseña', () => {
    expect(leerRecuperacion('#access_token=A&refresh_token=R&type=signup', AHORA)).toBeNull();
  });

  it('una recuperación sin los dos tokens es un enlace roto, no una sesión', () => {
    const r = leerRecuperacion('#access_token=A&type=recovery', AHORA);
    expect(r?.ok).toBe(false);
  });
});

describe('los mensajes en castellano', () => {
  it('traduce lo que hace falta para recuperar la contraseña', () => {
    expect(enCastellano(422, 'New password should be different from the old password.')).toContain('distinta');
    expect(enCastellano(422, '{"error_code":"weak_password"}')).toContain('fácil de adivinar');
    expect(enCastellano(401, '{"msg":"invalid JWT"}')).toContain('Pedí uno nuevo');
    expect(enCastellano(429, '{"error_code":"over_email_send_rate_limit"}')).toContain('Esperá un minuto');
    expect(enCastellano(500, '{"msg":"Error sending recovery email"}')).toContain('No se pudo enviar el mail');
  });

  it('el mail de prueba de Supabase no se presenta como un error del usuario', () => {
    const m = enCastellano(400, '{"error_code":"email_address_not_authorized"}');
    expect(m).toContain('avisale a quien administra');
  });
});

/** Reemplaza `fetch` por uno que anota los pedidos y responde lo que se le diga. */
const original = globalThis.fetch;
const pedidos: { url: string; init: RequestInit }[] = [];
const respondiendo = (status: number, cuerpo: unknown) => {
  pedidos.length = 0;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    pedidos.push({ url: String(url), init });
    return new Response(JSON.stringify(cuerpo), { status });
  }) as typeof fetch;
};
afterEach(() => { globalThis.fetch = original; });

describe('pedirRecuperacion', () => {
  it('pide el enlace con el mail limpio y en minúsculas', async () => {
    respondiendo(200, {});
    await pedirRecuperacion('  Pablo@Mail.COM ');
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0]!.url).toContain('/auth/v1/recover');
    expect(pedidos[0]!.init.method).toBe('POST');
    expect(JSON.parse(String(pedidos[0]!.init.body))).toEqual({ email: 'pablo@mail.com' });
  });

  it('un mail que no parece mail no llega a la red', async () => {
    respondiendo(200, {});
    expect(await mensajeDe(pedirRecuperacion('pablo'))).toContain('no parece un mail');
    expect(pedidos).toHaveLength(0);
  });

  it('si el servidor rechaza, el error sale en castellano', async () => {
    respondiendo(429, { error_code: 'over_email_send_rate_limit' });
    expect(await mensajeDe(pedirRecuperacion('a@b.com'))).toContain('Esperá un minuto');
  });
});

describe('cambiarContrasena', () => {
  const recup = { accessToken: 'TOK', refreshToken: 'REF', venceEn: 5 };

  it('guarda la contraseña con el token del enlace y devuelve la sesión', async () => {
    respondiendo(200, { id: 'u-1', email: 'pablo@mail.com' });
    const s = await cambiarContrasena(recup, 'Clave1234');
    expect(pedidos[0]!.url).toContain('/auth/v1/user');
    expect(pedidos[0]!.init.method).toBe('PUT');
    expect((pedidos[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer TOK');
    expect(JSON.parse(String(pedidos[0]!.init.body))).toEqual({ password: 'Clave1234' });
    expect(s).toEqual({ accessToken: 'TOK', refreshToken: 'REF', venceEn: 5, usuarioId: 'u-1', email: 'pablo@mail.com' });
  });

  it('una contraseña que no cumple las reglas no llega a la red', async () => {
    respondiendo(200, {});
    expect(await mensajeDe(cambiarContrasena(recup, 'corta'))).toContain('necesita 8 caracteres');
    expect(pedidos).toHaveLength(0);
  });

  it('con el enlace vencido avisa que pida otro', async () => {
    respondiendo(401, { msg: 'invalid JWT' });
    expect(await mensajeDe(cambiarContrasena(recup, 'Clave1234'))).toContain('Pedí uno nuevo');
  });
});
