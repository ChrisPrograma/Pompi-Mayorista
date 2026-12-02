# Recuperar la contraseña por mail

Pedido del cliente del 01/12/2026: poder cambiar su contraseña solo, desde el mail
con el que se registró. Hasta ahora la pantalla de ingreso decía "escribile a quien
te armó la aplicación y te la cambia".

---

## Cómo funciona

```
Entrar → "¿No te acordás la contraseña?"
       → escribe su mail → POST /auth/v1/recover
       → Supabase manda un mail con un enlace de un solo uso
       → el enlace vuelve a pompi-mayorista.vercel.app con la sesión en el #
       → la app la lee, la saca de la barra de direcciones y muestra
         "Elegí tu contraseña nueva"
       → PUT /auth/v1/user con ese token → guarda y entra
```

Todo por `fetch` directo, como el resto de la sesión: no se sumó el cliente oficial
de Supabase (120 kB) ni ninguna dependencia. Código en `src/data/sesion.ts`
(`pedirRecuperacion`, `leerRecuperacion`, `recuperacionDeLaUrl`,
`cambiarContrasena`) y `src/ui/ingreso.tsx`.

## Decisiones

| Decisión | Por qué |
|---|---|
| **Mensaje neutro** al pedir el enlace: "si ese mail tiene una cuenta, te mandamos…" | Supabase responde igual exista o no la cuenta. Si la pantalla dijera "ese mail no está registrado", el formulario serviría para averiguar quién tiene cuenta |
| **El token vive solo en memoria** y se borra del `#` apenas se lee | No queda en el historial del navegador ni viaja si comparte la pantalla |
| **No se guarda como sesión hasta cambiar la contraseña** | Haber abierto el enlace prueba acceso al mail, no más. Recién con la contraseña nueva guardada se entra |
| **Se lee una sola vez y se recuerda** (`recuperacionDeLaUrl`) | React en desarrollo llama dos veces a los inicializadores y la segunda ya encontraría la URL limpia |
| **Se reusan las reglas de siempre** (8 caracteres, mayúscula y número) | Una sola fuente de verdad: `contrasenaValida` |
| **Espera de 60 s para volver a pedir** | Supabase no deja pedir otro antes; es mejor decirlo que mostrar un error |
| **Sin señal**: avisa "No se pudo conectar" y la app sigue abriendo igual | Recuperar necesita internet por definición; abrir la app no |
| **Enlace vencido o ya usado**: vuelve a "pedir enlace" con el aviso | Los antivirus de mail a veces abren el enlace antes que la persona y lo gastan |

## Lo que NO es de código: dejar listo Supabase

### 1. URL del sitio — **hecho el 01/12/2026**

Supabase → Authentication → URL Configuration:

- **Site URL**: `https://pompi-mayorista.vercel.app` (decía
  `https://pompi-mayorista.netlify.app/`, el hosting anterior).
- **Redirect URLs**: `https://pompi-mayorista.vercel.app/**`

### 2. Mail de salida (SMTP) — **pendiente, lo hace Chris**

El mail de prueba de Supabase **solo entrega a miembros del equipo de la
organización**, tiene un tope bajo por hora y no es para producción. Con eso, el
mail le llega a Chris pero **no a Pablo**. Hace falta un SMTP propio, gratuito.

**Opción recomendada, sin costo: una cuenta de Gmail como remitente.**

1. En esa cuenta de Gmail: activar la **verificación en dos pasos** y crear una
   **contraseña de aplicación** (Cuenta de Google → Seguridad → Contraseñas de
   aplicaciones). Son 16 letras; se muestran una sola vez.
2. Supabase → Authentication → **SMTP Settings** → activar *Enable custom SMTP*:

   | Campo | Valor |
   |---|---|
   | Sender email | la dirección de Gmail |
   | Sender name | `Pompi Mayorista` |
   | Host | `smtp.gmail.com` |
   | Port | `465` |
   | Username | la dirección de Gmail |
   | Password | la contraseña de aplicación (**la pone Chris; no se comparte con nadie**) |

3. Guardar. Supabase aplica su propio tope de envíos por hora (se ve y se ajusta en
   Authentication → Rate Limits), de sobra para tres usuarios.

Límites: Gmail permite unos 500 envíos por día con una cuenta personal. Si Google
bloqueara la cuenta por actividad inusual, el mail deja de salir y la app muestra
"No se pudo enviar el mail ahora". Alternativa gratuita si eso pasara: Brevo
(plan gratuito con SMTP; pide verificar el remitente).

### 3. Plantilla del mail en castellano — opcional

Authentication → Email Templates → **Reset Password**. Con SMTP propio activado la
plantilla se puede editar en el plan gratuito. Texto sugerido:

- Asunto: `Elegí tu contraseña nueva — Pompi Mayorista`
- Cuerpo: `Pediste cambiar tu contraseña. Tocá acá para elegir una nueva: {{ .ConfirmationURL }}. Si no fuiste vos, ignorá este mail: tu contraseña sigue igual.`

### 4. No se pudo activar: protección contra contraseñas filtradas

Es una función de pago de Supabase (plan Pro). Queda anotada en el chequeo mensual
como aviso sin resolver; la app ya traduce el error por si algún día se activa.

## Cómo probarlo, sin molestar a Pablo

1. **Antes de configurar el SMTP**: con la cuenta de Chris (miembro del equipo, a
   quien el mail de prueba sí le llega). Pedir el enlace, abrirlo, elegir una
   contraseña nueva. **Ojo: cambia la contraseña real de esa cuenta.**
2. **Después del SMTP**: pedirle a Pablo que lo pruebe él cuando haga falta, o
   crear una cuenta de prueba aparte.

## Tests

`src/data/__tests__/sesion-recuperacion.test.ts`: lectura del `#` (sesión de
recuperación, enlace vencido, URL común, token de otro tipo, tokens incompletos),
traducción de errores, y las dos llamadas con `fetch` simulado (mail limpio y en
minúsculas, contraseña inválida que no llega a la red, enlace vencido).
No se puede probar "que llegue el mail" sin mandar uno de verdad.

## Revisión del recorrido guiado

Revisado como pide la regla del 01/10: **sin cambios**. El recorrido arranca
adentro de la app y la pantalla de ingreso queda fuera de él; no menciona
contraseñas ni cuentas. Lo único que toca a un usuario ya adentro es el texto de
"Salir" en *Mis cosas* ("Vas a tener que poner la contraseña de nuevo para
entrar"), que sigue siendo cierto.

---

## Estado al 01/12/2026 y cómo retomar

**Listo y probado:** el código (417 tests verdes, tipos limpios en los dos chequeos, build
OK, flujo completo probado en navegador con un servidor simulado) y la configuración de URL en
Supabase. **Sin subir:** nada de esto está en GitHub todavía.

**Dónde está el lote, sin subir:**

- Proyecto: en el pendrive, `D:\Pompi Mayorista\lote-recuperar-contrasena\` — el `.zip` con el
  proyecto completo, el `.patch` con solo los cambios y esta guía.
- En la nube: el parche está como documento del proyecto,
  `claude/recuperar-contrasena-parche.md` (el contenido es el `.patch`, listo para guardar como
  archivo y aplicar).

**Para subirlo desde la computadora principal** (con la carpeta del proyecto conectada):

1. Aplicar el parche sobre la carpeta (`git apply recuperar-contrasena.patch`, lo puede hacer
   Claude con la carpeta conectada) **o** reemplazar la carpeta por el contenido del `.zip`.
2. `SUBIR-CAMBIOS.bat`. La lista de cambios tiene que ser solo estos 10 archivos:
   `docs/bitacora-despliegue.md`, `docs/recuperar-contrasena.md` (nuevo), `manifest.webmanifest`,
   `src/data/sesion.ts`, `src/data/__tests__/sesion-recuperacion.test.ts` (nuevo),
   `src/ui/App.tsx`, `src/ui/estilos.css`, `src/ui/ingreso.tsx`, `src/ui/pantallas.tsx`,
   `vite.config.ts`. Descripción sugerida: *Recuperar contraseña por mail; iconos del manifiesto con
   rutas absolutas; "1 comercio" en singular*.
3. Esperar el deploy en Vercel (**Ready**) y verificar: `/assets/icono-192.png` ya no debe devolver
   la pantalla de la app, y la pantalla de ingreso debe mostrar "Cambiala desde tu mail".

**Pendiente de Chris antes de que le llegue el mail a Pablo:** configurar el SMTP (punto 2).
