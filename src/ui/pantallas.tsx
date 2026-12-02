import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { aCentavos, pesos, type Cent } from '../domain/money.ts';
import { diaLocal, diaYMes, fechaCorta, fechaLarga, mismoDiaLocal } from '../domain/fechas.ts';
import type { CategoriaGasto, Gasto, Uuid } from '../domain/types.ts';
import type { EstadoApp } from '../app/estado.ts';
import {
  sugerenciasPendientes,
  cuantosActivos,
  filasDePlanilla,
  lineasDeLista,
  valorDelStock,
  vistaDeudas,
  vistaHoy,
  vistaNumeros,
  vistaParaVender,
  vistaProductos,
  vistaProveedores,
  type ProductoVista,
} from './vistas.ts';
import {
  DIRECCION_INICIAL, DIRECCION_INICIAL_CLIENTE, DIRECCION_INICIAL_PROVEEDOR,
  ORDENES_CLIENTE, ORDENES_PRODUCTO, ORDENES_PROVEEDOR,
  buscarClientes, buscarProductos, buscarProveedores,
  ordenarClientes, ordenarProductos, ordenarProveedores,
  type Direccion, type OrdenCliente, type OrdenProducto, type OrdenProveedor,
} from './orden.ts';
import {
  Alerta, Cantidad, Codigo, Icono, Paginado, claseCategoria, plata, plataCorta,
} from './componentes.tsx';
import { paginaDe } from './paginado.ts';
import {
  CATEGORIAS, MEDIOS, categoria, centavosDeMonto, porCategoria, textoDeMonto, totalDeGastos,
} from './gastos.ts';
import {
  caja, comprasSinPagar, flujoDeCaja, gastosDelPeriodo, planillaDeCaja, planillaDeGastos,
  planillaDeProductos, planillaDeStock, planillaPorCobrar, porCobrar, resultado,
  valorizacionDeStock, ventanaDe, ventasDelPeriodo, ventasPorProducto,
  type Periodo, type Planilla, type ReporteId,
} from './numeros.ts';
import {
  CHAPA, EN_EL_INICIO, FILTROS, ICONO, POR_PAGINA_ACTIVIDAD, SIGNO,
  actividades, agruparPorDia, buscarActividades, filtrarActividades, horaDe, momentoDe,
  type Actividad, type FiltroActividad,
} from './actividad.ts';
import { borrarBorrador, guardarBorrador, leerBorrador } from './borrador.ts';
import { bajarTexto, compartirTexto } from './compartir.ts';
import { conBom, csvDe, listaDePreciosTexto, nombreDeArchivo, planillaCsv } from './exportar.ts';
import { NEGOCIO } from './marca.ts';
/*
 * `tour` marca los elementos que el recorrido puede señalar. El import cruzado
 * con recorrido.ts no es un ciclo real: lo que va en la otra dirección es solo
 * el tipo `Ruta`, y los `import type` se borran al compilar.
 */
import { tour } from './recorrido.ts';

/*
 * La lista vive en `rutas.ts` y el tipo sale de ella. Antes el tipo era la única
 * forma que tenía la app de saber qué pantallas hay, y un tipo no se puede
 * recorrer: el test que controla el recorrido guiado terminaba con la lista
 * copiada adentro, y una copia se despega. Se reexporta desde acá para no tocar
 * los veinte archivos que ya la importan de este.
 */
export { RUTAS, type Ruta } from './rutas.ts';
import type { Ruta } from './rutas.ts';

export interface Acciones {
  ir: (r: Ruta) => void;
  vender: (
    clienteId: Uuid,
    items: { productoId: Uuid; cantidad: number }[],
    forma: 'efectivo' | 'cuenta' | 'mixto',
    /** Cuánto entregó de verdad. Es lo que decide qué parte va a la deuda. */
    cobradoCent: Cent,
  ) => void;
  cobrar: (clienteId: Uuid) => void;
  /** Carga un gasto operativo: flete, combustible, empaque. */
  gastar: (
    montoCent: Cent,
    categoria: CategoriaGasto,
    medio: Gasto['medio'],
    nota?: string,
  ) => void;
  entrar: (
    proveedorId: Uuid,
    items: { productoId: Uuid; cantidad: number; costoUnitarioCent: Cent }[],
    condicion: 'contado' | 'cuenta',
    /** Si viene, este ingreso REEMPLAZA a ese: el viejo se anula en el mismo paso. */
    corrigeId?: Uuid,
  ) => void;
  verProducto: (p: ProductoVista) => void;
  nuevoCliente: (origen: 'vender' | 'clientes') => void;
  verCliente: (id: Uuid) => void;
  /** Abre el detalle de una venta ya hecha, con su comprobante. */
  verVenta: (id: Uuid) => void;
  /** Abre el detalle de un ingreso de mercadería, con la opción de anularlo. */
  verIngreso: (id: Uuid) => void;
  /** Abre el detalle de un gasto, con la opción de anularlo. */
  verGasto: (id: Uuid) => void;
  /** Abre la pantalla de ingreso cargada con los datos de ese, para corregirlo. */
  corregirIngreso: (id: Uuid) => void;
  nuevoProducto: () => void;
  nuevoProveedor: () => void;
  verProveedor: (id: Uuid) => void;
  /** El recorrido guiado: lo arranca el botón de la pantalla "Hoy". */
  iniciarRecorrido: () => void;
  recorridoDisponible: boolean;
  /** El mail de la sesión, o null si la app corre sin backend. */
  email: string | null;
  salir: () => void;
}

interface Props {
  estado: EstadoApp;
  hoy: string;
  acc: Acciones;
  /** Comercio recién dado de alta: la venta arranca directamente con él elegido. */
  clienteInicial?: Uuid | null;
  /**
   * Un ingreso que se está corrigiendo: la pantalla arranca con sus datos
   * cargados y, al confirmar, el viejo se anula. Ver `corregirIngreso`.
   */
  corrigiendo?: CorreccionIngreso | null;
}

/** Los datos de un ingreso, tal como los necesita la pantalla para rehacerlo. */
export interface CorreccionIngreso {
  compraId: Uuid;
  proveedorId: Uuid;
  /** Lo que tenía cargado: cantidad y costo por unidad, en pesos. */
  items: Record<Uuid, { cantidad: number; costo: number }>;
  condicion: 'contado' | 'cuenta';
  /** Para poder decirle cuál está corrigiendo: "el del 21/09 a las 14:24". */
  cuando: string;
}

const Volver = ({ acc }: { acc: Acciones }) => (
  <button className="btn ghost" style={{ alignSelf: 'flex-start', padding: '9px 14px', fontSize: 14 }}
    onClick={() => acc.ir('cosas')}>
    <Icono id="i-back" clase="ico-s" /> Mis cosas
  </button>
);

// ---------------------------------------------------------------------------
// Hoy
// ---------------------------------------------------------------------------
/**
 * Buscador + "ordenar por", la barra que llevan las tres listas del catálogo.
 *
 * Chips y no un `<select>` a propósito: en un celular un desplegable nativo tapa
 * media pantalla y pide dos toques. Acá las opciones se ven todas y cambiar el
 * orden es un solo toque, que es lo que va a hacer parado en la vereda.
 *
 * La dirección es un botón aparte y no dos chips por criterio. Con cuatro
 * criterios serían ocho chips, dos filas, y la mitad diciendo lo mismo al revés.
 * Así son cuatro chips y una flecha que se entiende sola.
 */
/**
 * El buscador solo, sin los chips de ordenar.
 *
 * Sale de adentro de `Barra` porque las pantallas de vender y de ingreso lo
 * necesitan sin el resto: ahí la lista no se ordena —el orden lo decide el
 * catálogo— pero sí hace falta encontrar un producto entre cien sin scrollear
 * con el comercio esperando enfrente.
 */
function Buscador({
  valor, alBuscar, ejemplo, cuantos, total,
}: {
  valor: string;
  alBuscar: (q: string) => void;
  ejemplo: string;
  cuantos: number;
  total: number;
}) {
  return (
    <>
      <div className="buscador">
        <Icono id="i-search" clase="ico-s" />
        <input className="texto" type="search" inputMode="search"
          value={valor} placeholder={ejemplo} aria-label="Buscar"
          onChange={(ev: ChangeEvent<HTMLInputElement>) => alBuscar(ev.target.value)} />
        {valor && (
          <button className="buscador-x" onClick={() => alBuscar('')} aria-label="Borrar la búsqueda">
            <Icono id="i-close" clase="ico-s" />
          </button>
        )}
      </div>

      {/* Solo cuando la búsqueda achica la lista: si no, es ruido permanente. */}
      {valor.trim() && (
        <p className="orden-et" role="status">
          {cuantos === 0 ? 'No encontré nada con eso' : `${cuantos} de ${total}`}
        </p>
      )}
    </>
  );
}

function Barra<T extends string>({
  opciones, valor, alCambiar, direccion, alInvertir,
  busqueda, alBuscar, ejemplo, cuantos, total,
}: {
  opciones: readonly { id: T; texto: string }[];
  valor: T;
  alCambiar: (v: T) => void;
  direccion: Direccion;
  alInvertir: () => void;
  busqueda: string;
  alBuscar: (q: string) => void;
  ejemplo: string;
  cuantos: number;
  total: number;
}) {
  const alfabetico = valor !== 'precio' && valor !== 'deuda';
  return (
    <div className="barra">
      <Buscador valor={busqueda} alBuscar={alBuscar} ejemplo={ejemplo}
        cuantos={cuantos} total={total} />

      <div className="orden" role="group" aria-label="Ordenar por">
        <span className="orden-et">Ordenar por</span>
        <div className="chips">
          {opciones.map((o) => (
            <button key={o.id} type="button"
              className={`chip ${o.id === valor ? 'on' : ''}`}
              aria-pressed={o.id === valor}
              onClick={() => alCambiar(o.id)}>
              {o.texto}
            </button>
          ))}
          <button type="button" className="chip dir" onClick={alInvertir}
            aria-label={direccion === 'asc' ? 'Cambiar a orden descendente' : 'Cambiar a orden ascendente'}
            title={direccion === 'asc' ? 'De menor a mayor' : 'De mayor a menor'}>
            {direccion === 'asc' ? '↑' : '↓'}
            <span className="dir-et">
              {alfabetico ? (direccion === 'asc' ? 'A–Z' : 'Z–A') : (direccion === 'asc' ? 'menor' : 'mayor')}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Una fila del feed de actividad.
 *
 * La misma en el inicio y en el historial completo: si fueran dos, se
 * despegarían al primer cambio y lo que él aprendió a leer en una pantalla no le
 * serviría en la otra.
 *
 * Tres cosas la definen de un vistazo, en este orden de importancia: el ícono
 * redondo de la izquierda dice QUÉ pasó, el importe de la derecha dice CUÁNTO y
 * con qué signo, y la chapita dice el tipo con todas las letras — porque un
 * ícono solo se aprende con el uso y esto lo tiene que entender el primer día.
 */
const FilaDeActividad = ({ a, cuando, alTocar }: {
  a: Actividad;
  /** Ya formateado: la hora sola en el historial, el día adelante en el inicio. */
  cuando: string;
  alTocar: () => void;
}) => {
  const chapa = CHAPA[a.tipo];
  return (
    <button className={`row act act-${a.tipo} ${a.anulada ? 'anulada' : ''}`}
      onClick={alTocar}>
      <span className={`thumb act-ico act-ico-${a.tipo}`}>
        <Icono id={ICONO[a.tipo]} />
      </span>
      <span className="row-main">
        <b>{a.conQuien}</b>
        {/*
          * El tipo encabeza el renglón chico, pintado, y no va en una chapita
          * adentro del nombre: en un teléfono angosto la chapita se llevaba un
          * renglón entero y el nombre del comercio arrancaba abajo.
          */}
        <span>
          {/* El espacio duro pega el "·" a la palabra del tipo: sin él, al
              cortarse el renglón el separador quedaba solo al principio de la
              línea siguiente. */}
          <em className={`act-tipo ${chapa.clase}`}>{chapa.texto}</em>
          {'\u00A0· '}{cuando}{' · '}{a.detalle}
        </span>
      </span>
      <span className="row-end">
        {/*
          * El signo va pegado al número y con la clase que lo pinta. Sin él, un
          * ingreso de mercadería y una venta del mismo importe se ven idénticos,
          * y son lo contrario: uno es plata que entra y el otro plata que sale.
          */}
        <b className={a.direccion ? `act-monto ${a.direccion}` : 'act-monto'}>
          {a.direccion ? SIGNO[a.direccion] : ''}{plata(a.montoCent)}
        </b>
        <span>{a.estado}</span>
      </span>
      <Icono id="i-arrow" clase="ico-s ico-arrow" />
    </button>
  );
};

/** Adónde lleva tocar una fila. */
const abrir = (a: Actividad, acc: Acciones) => () => {
  if (a.destino.que === 'venta') acc.verVenta(a.destino.id);
  else if (a.destino.que === 'ingreso') acc.verIngreso(a.destino.id);
  else if (a.destino.que === 'gasto') acc.verGasto(a.destino.id);
  else acc.verCliente(a.destino.id);
};

export const PantallaHoy = ({ estado, hoy, acc }: Props) => {
  /*
   * Los números de arriba —cobré hoy, me deben, la ruta— siguen saliendo de
   * `vistaHoy`. Lo que cambió es lo de abajo: donde había tres bloques con su
   * rango y su paginado cada uno, ahora hay una sola tira de movimientos.
   *
   * El rango se fue con los bloques. Para el inicio no hacía falta: acá se ven
   * las tres últimas cosas que pasaron, sean de hoy o de la semana pasada, y el
   * que quiera mirar un período entra a "Actividad", que tiene el buscador y los
   * filtros.
   */
  const v = useMemo(() => vistaHoy(estado, hoy), [estado, hoy]);
  const ultimas = useMemo(() => actividades(estado).slice(0, EN_EL_INICIO), [estado]);
  const pend = sugerenciasPendientes(estado);
  const hechas = Number(v.misiones.venta) + Number(v.misiones.cobro);

  /*
   * Primer día: la app está vacía porque recién se creó la cuenta.
   *
   * Acá NO va la pantalla normal con todo en cero. Dos razones. La primera es
   * que mentiría: "tu día en 2 pasos" le pide vender antes de tener qué vender.
   * La segunda es la que importa — abandonó dos o tres sistemas antes porque
   * "siempre me tranco con algo", y el momento de trancarse es justo este, con
   * una app en blanco y ninguna indicación de por dónde empezar.
   *
   * El orden de los tres pasos no es decorativo: un producto puede llevar su
   * carga inicial de stock, y para eso necesita un proveedor ya cargado.
   */
  if (cuantosActivos(estado.productos) === 0 && cuantosActivos(estado.clientes) === 0) {
    const pasos = [
      ['proveedores', 'i-truck', 'Cargá tus proveedores', 'A quién le comprás'],
      ['productos', 'i-box', 'Cargá tus productos', 'Qué vendés y a cuánto'],
      ['clientes', 'i-store', 'Cargá tus comercios', 'A quién le vendés'],
    ] as const;

    return (
      <div className="view">
        {acc.recorridoDisponible && (
          <button className="btn-recorrido" onClick={acc.iniciarRecorrido}>
            <Icono id="i-star" clase="ico-s" /> Ver cómo funciona, paso a paso
          </button>
        )}

        <Alerta tipo="ok" icono="i-paw" titulo="Tu negocio, en blanco"
          texto="No hay nada cargado todavía, y está bien: lo que pongas es lo tuyo, sin datos de ejemplo mezclados." />

        <p className="eyebrow">Para arrancar, en este orden</p>

        {pasos.map(([destino, icono, texto, sub], i) => (
          <button key={destino} className={i === 0 ? 'big-action' : 'second-action'}
            onClick={() => acc.ir(destino as Ruta)}>
            <span className="circ"><Icono id={icono} clase={i === 0 ? 'ico-xl' : ''} /></span>
            <span><b>{texto}</b><span>{sub}</span></span>
            <Icono id="i-arrow" clase={i === 0 ? 'ico-arrow' : 'ico-arrow ico-s'} />
          </button>
        ))}

        <p className="ingreso-pie" style={{ marginTop: 16, color: 'var(--ink-3)' }}>
          No hace falta cargar todo de una. Con un proveedor y un producto ya podés vender.
        </p>
      </div>
    );
  }

  return (
    <div className="view">
      {acc.recorridoDisponible && (
        <button className="btn-recorrido" onClick={acc.iniciarRecorrido}>
          <Icono id="i-star" clase="ico-s" /> Ver cómo funciona, paso a paso
        </button>
      )}

      <button className="big-action" {...tour('vender-ya')} onClick={() => acc.ir('vender')}>
        <span className="circ"><Icono id="i-cart" clase="ico-xl" /></span>
        <span><b>Vender ahora</b><span>Cargás el pedido y cobrás</span></span>
        <Icono id="i-arrow" clase="ico-arrow" />
      </button>

      <button className="second-action" {...tour('me-llego')} onClick={() => acc.ir('ingreso')}>
        <span className="circ"><Icono id="i-inbox" /></span>
        <span><b>Me llegó mercadería</b><span>Cargás lo que te trajo el proveedor</span></span>
        <Icono id="i-arrow" clase="ico-arrow ico-s" />
      </button>

      {/*
        * El gasto va acá, al lado de las otras dos, y no escondido en un menú:
        * se carga parado al lado del surtidor, con el ticket en la mano. Si hay
        * que buscarlo, no se carga.
        */}
      <button className="second-action" {...tour('cargar-gasto')} onClick={() => acc.ir('gasto')}>
        <span className="circ"><Icono id="i-fuel" /></span>
        <span><b>Cargar un gasto</b><span>Nafta, flete, bolsas, lo que pagaste</span></span>
        <Icono id="i-arrow" clase="ico-arrow ico-s" />
      </button>

      {pend.length > 0 && (
        <Alerta tipo="warn" icono="i-tag"
          titulo={`${pend.length} ${pend.length === 1 ? 'producto te llegó' : 'productos te llegaron'} más caro${pend.length === 1 ? '' : 's'}`}
          texto="Si no tocás tus precios, ganás menos sin darte cuenta."
          accion={{ texto: 'Revisar', alTocar: () => acc.ir('cosas') }} />
      )}

      {v.alertaDeuda && (
        <div {...tour('alerta')}>
        <Alerta tipo="bad" icono="i-alert"
          titulo={`${v.alertaDeuda.nombre} te debe hace ${v.alertaDeuda.dias} días`}
          texto={`Son ${plata(v.alertaDeuda.saldoCent)}. Es la deuda más vieja que tenés.`}
          accion={{ texto: 'Ver', alTocar: () => acc.ir('deudas') }} />
        </div>
      )}

      {/*
        * Sin productos no hay nada que vender, y es lo único que hay que decirle
        * acá. El cartel de "el auto está cargado" se fue con el auto: un solo
        * stock no tiene dos estados posibles que valga la pena avisar.
        */}
      {cuantosActivos(estado.productos) === 0 && (
        <Alerta tipo="warn" icono="i-box" titulo="Todavía no cargaste productos"
          texto="Sin productos no podés vender. Es lo primero."
          accion={{ texto: 'Cargar', alTocar: () => acc.ir('productos') }} />
      )}

      <div className="misiones" {...tour('misiones')}>
        <div className="mis-head">
          <Icono id="i-star" />
          <h3>Tu día en 2 pasos</h3>
          <span className="mis-count">{hechas} de 2</span>
        </div>
        <div className="progress"><i style={{ width: `${(hechas / 2) * 100}%` }} /></div>
        <ul className="mis-list">
          {([
            ['venta', 'Hacer una venta', 'vender'],
            ['cobro', 'Cobrar un saldo', 'deudas'],
          ] as const).map(([k, texto, destino]) => (
            <li key={k} className={v.misiones[k] ? 'done' : ''}>
              <span className="tick"><Icono id="i-check" clase="ico-s" /></span>
              <span>{texto}</span>
              {!v.misiones[k] && (
                <button className="mis-go" onClick={() => acc.ir(destino as Ruta)}>Ir</button>
              )}
            </li>
          ))}
        </ul>
      </div>

      {v.ruta.length > 0 && (
        <>
          <div className="section-h">
            <h2>La ruta de hoy</h2>
            <span className="hint">{v.ruta.filter((r) => !r.visitado).length} sin visitar</span>
          </div>
          <div className="stack">
            {v.ruta.map((c) => (
              <div className="row" key={c.clienteId}>
                <span className={`thumb ${c.visitado ? '' : 'c-juguete'}`}>
                  <Icono id={c.visitado ? 'i-check' : 'i-route'} />
                </span>
                <span className="row-main">
                  <b>{c.nombre}</b>
                  <span>{c.zona} · {c.visitado ? 'ya pasaste' : 'te falta pasar'}</span>
                </span>
                <span className="row-end">
                  {c.saldoCent > 0
                    ? <span className="pill warn">saldo {plataCorta(c.saldoCent)}</span>
                    : <span className="pill ok">sin saldo</span>}
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      {/*
        * Últimas actividades.
        *
        * Reemplaza a los tres bloques que había —lo vendido, lo que entró, lo
        * anulado—, cada uno con su rango y su paginado. Tres listas separadas
        * obligaban a armar el orden de los hechos en la cabeza: la venta de las
        * 14, el ingreso de las 15 y la anulación de las 16 estaban en tres
        * lugares distintos de la pantalla.
        *
        * Tres filas y no más. El inicio es para saber cómo viene el día de un
        * vistazo, no para revisar: revisar es entrar a "Actividad".
        */}
      {ultimas.length > 0 && (
        <>
          <div className="section-h">
            <h2>Últimas actividades</h2>
            <button className="ver-todo" onClick={() => acc.ir('actividad')}>
              Consultar todas <Icono id="i-arrow" clase="ico-s" />
            </button>
          </div>
          <div className="stack" {...tour('ultimas-actividades')}>
            {ultimas.map((a) => (
              <FilaDeActividad key={a.clave} a={a} cuando={momentoDe(a, hoy)}
                alTocar={abrir(a, acc)} />
            ))}
          </div>
        </>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Cargar un gasto
// ---------------------------------------------------------------------------
/**
 * El formulario de un gasto: cuánto, de qué, y con qué pagó.
 *
 * Tiene que poder completarse con el motor andando y el ticket en la mano, así
 * que es una sola pantalla sin pasos: el importe arriba con el teclado numérico
 * abierto, las cinco categorías en chapitas grandes, y el resto opcional.
 *
 * La nota es opcional A PROPÓSITO. Obligarlo a escribir algo en cada carga
 * rápida es la forma más segura de que dentro de un mes deje de cargar gastos —
 * y un gasto sin nota vale infinitamente más que un gasto que no se cargó.
 */
export const PantallaGasto = ({ estado, acc }: Props) => {
  const [monto, setMonto] = useState('');
  const [cat, setCat] = useState<CategoriaGasto | null>(null);
  const [medio, setMedio] = useState<Gasto['medio']>('efectivo');
  const [nota, setNota] = useState('');

  const centavos = centavosDeMonto(monto);
  const listo = centavos !== null && cat !== null;

  /* Lo gastado hoy, para que vea que lo que carga va a algún lado. */
  const hoyCent = useMemo(
    () => totalDeGastos(estado.gastos.filter((g) => mismoDiaLocal(g.fecha, new Date().toISOString()))),
    [estado.gastos],
  );

  return (
    <div className="view">
      <button className="btn ghost" style={{ alignSelf: 'flex-start', padding: '9px 14px', fontSize: 14 }}
        onClick={() => acc.ir('hoy')}>
        <Icono id="i-back" clase="ico-s" /> Inicio
      </button>

      <div className="section-h">
        <h2>Cargar un gasto</h2>
        {hoyCent > 0 && <span className="hint">hoy llevás {plata(hoyCent)}</span>}
      </div>

      <label className="campo-monto">
        <span className="campo-et">¿Cuánto fue?</span>
        <span className="monto-fila">
          <span className="monto-signo">$</span>
          {/*
            * `type="text"` con teclado numérico, igual que el campo de cantidad:
            * en `type="number"` el teléfono acepta la "e" y el signo menos, y
            * `select()` no está definido. Ver `cantidad.ts`.
            */}
          <input className="monto-input" type="text" inputMode="decimal"
            placeholder="0" autoComplete="off" autoFocus
            aria-label="Importe del gasto"
            value={monto}
            onChange={(ev: ChangeEvent<HTMLInputElement>) => setMonto(textoDeMonto(ev.target.value))} />
        </span>
      </label>

      <p className="eyebrow">¿De qué fue?</p>
      <div className="cat-grilla">
        {CATEGORIAS.map((c) => (
          <button key={c.id} type="button"
            className={`cat ${c.id === cat ? 'on' : ''}`}
            aria-pressed={c.id === cat}
            onClick={() => setCat(c.id)}>
            <Icono id={c.icono} />
            <b>{c.texto}</b>
            <span>{c.ejemplo}</span>
          </button>
        ))}
      </div>

      <div className="orden" role="group" aria-label="Con qué lo pagaste">
        <span className="orden-et">Pagaste con</span>
        <div className="chips">
          {MEDIOS.map((m) => (
            <button key={m.id} type="button" className={`chip ${m.id === medio ? 'on' : ''}`}
              aria-pressed={m.id === medio} onClick={() => setMedio(m.id)}>
              {m.texto}
            </button>
          ))}
        </div>
      </div>

      <label className="campo">
        <span className="campo-et">Una nota, si querés</span>
        <input type="text" placeholder="Nafta YPF, viaje a Corrientes"
          value={nota} maxLength={120}
          onChange={(ev: ChangeEvent<HTMLInputElement>) => setNota(ev.target.value)} />
      </label>

      <button className="btn lg block" disabled={!listo}
        onClick={() => { if (listo) acc.gastar(centavos, cat, medio, nota.trim() || undefined); }}>
        {listo ? `Guardar el gasto de ${plata(centavos)}` : 'Poné el importe y de qué fue'}
      </button>

      <p className="ingreso-pie">
        Se descuenta de la caja del mes y de tu ganancia. Si lo cargás mal, se
        anula: nada se borra.
      </p>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Actividad
// ---------------------------------------------------------------------------
/**
 * El historial completo: todo lo que pasó, agrupado por día.
 *
 * Es la pantalla a la que lleva "Consultar todas". Arriba el buscador y las
 * chapitas de tipo, abajo la tira agrupada por día y paginada de a veinte.
 *
 * Veinte y no diez como en el resto de la app: acá se viene a buscar algo, y una
 * página corta obliga a pasar de a poco. Diez está bien para una lista que
 * acompaña; ésta es la lista principal de la pantalla.
 */
export const PantallaActividad = ({ estado, hoy, acc }: Props) => {
  const [filtro, setFiltro] = useState<FiltroActividad>('todos');
  const [q, setQ] = useState('');
  const [pagina, setPagina] = useState(0);

  const todas = useMemo(() => actividades(estado), [estado]);
  const visibles = useMemo(
    () => buscarActividades(filtrarActividades(todas, filtro), q),
    [todas, filtro, q],
  );

  /*
   * Se agrupa DESPUÉS de paginar. Al revés, una página podría cortar un día por
   * la mitad y el encabezado quedaría arriba sin nada abajo.
   */
  const grupos = useMemo(
    () => agruparPorDia(paginaDe(visibles, pagina, POR_PAGINA_ACTIVIDAD), hoy, diaYMes),
    [visibles, pagina, hoy],
  );

  /* Cambiar de filtro o de búsqueda vuelve a la primera página: quedarse en la
     tercera mostraría un vacío que parece "no hay nada". */
  const cambiar = (f: () => void) => { f(); setPagina(0); };

  return (
    <div className="view">
      {/* Vuelve al inicio y no a "Mis cosas": acá se entra desde el inicio. */}
      <button className="btn ghost" style={{ alignSelf: 'flex-start', padding: '9px 14px', fontSize: 14 }}
        onClick={() => acc.ir('hoy')}>
        <Icono id="i-back" clase="ico-s" /> Inicio
      </button>

      <div className="section-h">
        <h2>Actividad</h2>
        <span className="hint">
          {visibles.length === 1 ? '1 movimiento' : `${visibles.length} movimientos`}
        </span>
      </div>

      <div className="barra" {...tour('filtros-actividad')}>
        <div className="buscador">
          <Icono id="i-search" clase="ico-s" />
          {/* Las mismas clases que los otros buscadores de la app: `texto` y
              `buscador-x`. Sin ellas el campo se dibuja con el borde que le pone
              el navegador, adentro del recuadro — dos marcos, uno adentro del
              otro. */}
          <input className="texto" type="search" inputMode="search"
            placeholder="Buscar comercio o proveedor"
            aria-label="Buscar en la actividad"
            value={q} onChange={(ev: ChangeEvent<HTMLInputElement>) =>
              cambiar(() => setQ(ev.target.value))} />
          {q && (
            <button className="buscador-x" aria-label="Borrar la búsqueda"
              onClick={() => cambiar(() => setQ(''))}>
              <Icono id="i-close" clase="ico-s" />
            </button>
          )}
        </div>
        <div className="orden" role="group" aria-label="Qué movimientos mostrar">
          <span className="orden-et">Mostrar</span>
          <div className="chips">
            {FILTROS.map((f) => (
              <button key={f.id} type="button" className={`chip ${f.id === filtro ? 'on' : ''}`}
                aria-pressed={f.id === filtro}
                onClick={() => cambiar(() => setFiltro(f.id))}>
                {f.texto}
              </button>
            ))}
          </div>
        </div>
      </div>

      {visibles.length === 0 ? (
        <Alerta tipo="ok" icono="i-clock"
          titulo={q.trim() || filtro !== 'todos' ? 'No hay movimientos así' : 'Todavía no hay movimientos'}
          texto={q.trim() || filtro !== 'todos'
            ? 'Probá con otra palabra, o tocá "Todos" para ver todo lo que hiciste.'
            : 'Acá va a aparecer todo lo que hagas: ventas, cobros, entradas de mercadería y anulaciones.'} />
      ) : (
        <>
          {grupos.map((g) => (
            <div key={g.dia}>
              <p className="dia-et">{g.etiqueta}</p>
              <div className="stack">
                {g.items.map((a) => (
                  <FilaDeActividad key={a.clave} a={a} cuando={horaDe(a)}
                    alTocar={abrir(a, acc)} />
                ))}
              </div>
            </div>
          ))}
          <Paginado pagina={pagina} porPagina={POR_PAGINA_ACTIVIDAD}
            total={visibles.length} alCambiar={setPagina} />
        </>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Vender
// ---------------------------------------------------------------------------
export const PantallaVender = ({ estado, hoy, acc, clienteInicial }: Props) => {
  /*
   * El pedido a medio armar sobrevive a irse de la pantalla.
   *
   * Se lee UNA sola vez, al montar, y de ahí en más manda el estado de React.
   * Leerlo en cada dibujado pisaría lo que está tocando en ese momento. El
   * comercio que venía del alta (`clienteInicial`) gana sobre el borrador: si
   * acaba de cargar un comercio para venderle, es a ese y no al de ayer.
   */
  const borrador = useMemo(
    () => (clienteInicial ? null : leerBorrador(hoy)),
    // Solo al montar: `hoy` cambia de minuto a minuto y volvería a leer siempre.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  // El comercio del borrador puede haberse archivado desde ayer.
  const clienteDelBorrador = borrador
    && estado.clientes.some((c) => c.id === borrador.clienteId && c.activo)
    ? borrador.clienteId : null;

  const [paso, setPaso] = useState(clienteInicial || clienteDelBorrador ? 2 : 1);
  const [clienteId, setClienteId] = useState<Uuid | null>(
    clienteInicial ?? clienteDelBorrador ?? null,
  );
  const [items, setItems] = useState<Record<Uuid, number>>(
    clienteDelBorrador ? borrador!.items : {},
  );
  /*
   * Las tres opciones son del cliente, y están puestas en el orden en el que
   * pasan de verdad: casi siempre le pagan todo, a veces una parte, y de vez en
   * cuando queda anotado. Antes eran "efectivo" y "transferencia", que son la
   * misma cosa para la cuenta corriente y lo obligaban a elegir algo que no le
   * cambia nada.
   */
  const [forma, setForma] = useState<'total' | 'parte' | 'debe' | null>(null);
  /** Lo que entrega, en pesos, tal como él lo tipea. Solo aplica a "una parte". */
  const [entrega, setEntrega] = useState('');
  /** Lo que escribió en el buscador del paso 2. */
  const [q, setQ] = useState('');

  /*
   * Se guarda en cada cambio del pedido. Es una escritura chica a `localStorage`
   * y pasa solo cuando toca un + o un −, así que no hay nada que optimizar.
   * Cuando el pedido queda vacío, `guardarBorrador` borra en vez de guardar un
   * carrito vacío.
   */
  useEffect(() => {
    guardarBorrador({ clienteId, items }, hoy);
  }, [clienteId, items, hoy]);

  /** Tirar el pedido y arrancar de cero. */
  const vaciar = () => {
    setItems({});
    setForma(null);
    setEntrega('');
    setQ('');
    borrarBorrador();
    setClienteId(null);
    setPaso(1);
  };

  const productos = useMemo(() => vistaParaVender(estado), [estado]);
  /*
   * Lo que se DIBUJA. Filtrar acá y no en `productos` es lo que hace que las
   * cantidades ya elegidas no se pierdan: el pedido vive en `items`, por id de
   * producto, así que buscar solo cambia qué filas se ven. Escribe "col", carga
   * tres collares, borra la búsqueda, y los tres collares siguen en el carrito.
   */
  const visibles = useMemo(() => buscarProductos(productos, q), [productos, q]);
  const deudas = useMemo(() => vistaDeudas(estado, hoy), [estado, hoy]);
  const cliente = estado.clientes.find((c) => c.id === clienteId);

  const lineas = Object.entries(items).filter(([, q]) => q > 0);
  const total = lineas.reduce((a, [id, q]) => {
    const p = productos.find((x) => x.id === id);
    return a + (p?.precioCent ?? 0) * q;
  }, 0);
  const unidades = lineas.reduce((a, [, q]) => a + q, 0);

  if (paso === 1) {
    return (
      <div className="view">
        <div className="steps"><i className="on" /><i /><i /></div>
        <div className="step-title"><span className="n">1</span><h2>¿A quién le vendés?</h2></div>
        <div className="stack" {...tour('lista-clientes')}>
          {estado.clientes.filter((c) => c.activo).length === 0 && (
            <Alerta tipo="ok" icono="i-store" titulo="Todavía no tenés comercios cargados"
              texto="No importa: cargalo acá abajo y seguís con la venta sin salir de esta pantalla." />
          )}
          {estado.clientes.filter((c) => c.activo).map((c) => {
            const d = deudas.lista.find((x) => x.clienteId === c.id);
            return (
              <button className="row" key={c.id}
                onClick={() => { setClienteId(c.id); setPaso(2); }}>
                <span className="thumb"><Icono id="i-user" /></span>
                <span className="row-main"><b>{c.nombre}</b><span>{c.zona}</span></span>
                <span className="row-end">
                  {d ? <span className={`pill ${d.antiguedad === 'muy_atrasado' ? 'bad' : 'warn'}`}>
                    saldo {plataCorta(d.saldoCent)}</span>
                    : <span className="pill ok">sin saldo</span>}
                </span>
              </button>
            );
          })}

          <button className="row" {...tour('cliente-nuevo')} onClick={() => acc.nuevoCliente('vender')}>
            <span className="thumb c-juguete"><Icono id="i-plus" /></span>
            <span className="row-main">
              <b>Es un comercio nuevo</b>
              <span>Lo cargás en diez segundos y seguís con la venta</span>
            </span>
          </button>
        </div>
      </div>
    );
  }

  if (paso === 2) {
    const d = deudas.lista.find((x) => x.clienteId === clienteId);
    return (
      <div className="view">
        <div className="steps"><i className="on" /><i className="on" /><i /></div>
        <div className="step-title"><span className="n">2</span><h2>¿Qué se lleva?</h2></div>
        <Alerta tipo={d ? 'warn' : 'ok'} icono={d ? 'i-alert' : 'i-check'}
          titulo={cliente?.nombre ?? ''}
          texto={d
            ? `Ojo: ya tiene un saldo de ${plata(d.saldoCent)}, de hace ${d.dias} días.`
            : 'No tiene saldo pendiente.'}
          accion={{ texto: 'Cambiar', alTocar: () => setPaso(1) }} />

        <p className="eyebrow">Qué le vendés</p>
        {/* El buscador aparece recién cuando hay lista como para perderse. */}
        {(productos.length > 6 || q) && (
          <div {...tour('buscador-venta')}>
            <Buscador valor={q} alBuscar={setQ} ejemplo="Buscar por código o nombre…"
              cuantos={visibles.length} total={productos.length} />
          </div>
        )}
        <div className="stack" {...tour('lista-productos')}>
          {/*
            * Esta lista sale de `vistaParaVender`, que muestra lo que hay EN EL
            * AUTO. Puede estar vacía por dos motivos muy distintos, y decir
            * "no hay nada" para los dos lo dejaría sin saber qué hacer.
            */}
          {productos.length === 0 && (
            cuantosActivos(estado.productos) === 0 ? (
              <Alerta tipo="warn" icono="i-box" titulo="Todavía no cargaste productos"
                texto="Sin productos no hay nada para vender. Se cargan una sola vez y quedan."
                accion={{ texto: 'Cargar', alTocar: () => acc.ir('productos') }} />
            ) : (
              /*
               * Hay productos pero ninguno aparece: a todos les falta el precio.
               * Antes este caso era "no tenés nada arriba del auto"; sin el auto,
               * el único motivo que queda es ese, y conviene decirlo exacto.
               */
              <Alerta tipo="warn" icono="i-tag" titulo="Ninguno tiene precio de venta"
                texto="Para vender algo hace falta saber a cuánto. Ponéselo en la ficha del producto."
                accion={{ texto: 'Ver productos', alTocar: () => acc.ir('productos') }} />
            )
          )}
          {visibles.map((p) => (
            <div className="row" key={p.id}>
              <span className={`thumb ${claseCategoria(p.categoria)}`}><Icono id="i-box" /></span>
              <span className="row-main">
                <b><Codigo valor={p.codigo} />{p.nombre}</b>
                {/*
                  * Sin tope en la cantidad, a propósito. El stock que muestra es
                  * lo que el sistema cree que hay, y puede estar atrasado: si él
                  * ya vendió seis y la app dice cuatro, lo que está mal es la
                  * app. Poner un máximo acá haría que la venta no se anote.
                  */}
                <span>
                  {plata(p.precioCent!)} c/u
                  {p.enStock > 0 ? ` · quedan ${p.enStock}` : ' · sin stock anotado'}
                </span>
              </span>
              <Cantidad valor={items[p.id] ?? 0} etiqueta={`Cantidad de ${p.nombre}`}
                alCambiar={(n) => setItems({ ...items, [p.id]: Math.max(0, n) })} />
            </div>
          ))}
        </div>

        {/*
          * Vaciar el pedido. Está abajo de la lista y no arriba: es la acción
          * que menos se usa y la única que destruye trabajo, así que no puede
          * estar donde se toca sin querer.
          */}
        {unidades > 0 && (
          <button className="btn ghost block" style={{ color: 'var(--bad)' }}
            onClick={vaciar}>
            Vaciar el pedido y empezar de nuevo
          </button>
        )}

        <div className="cartbar">
          <span className="tot">
            <span>{unidades} productos</span>
            <b className="num">{plata(total)}</b>
          </span>
          <button className="btn accent" style={{ marginLeft: 'auto' }}
            disabled={unidades === 0} onClick={() => setPaso(3)}>
            Cobrar <Icono id="i-arrow" clase="ico-s" />
          </button>
        </div>
      </div>
    );
  }

  /*
   * Las cuentas del pago parcial.
   *
   * `entregaCent` se recorta contra el total: si tipea de más, se toma la venta
   * entera y nada más. Un cobrado mayor que el total daría una deuda negativa,
   * o sea el sistema diciéndole que él le debe plata al comercio.
   *
   * El botón se bloquea solo en los dos casos en que el número no quiere decir
   * nada: cero (ahí la opción correcta es "queda todo como saldo") y el total exacto
   * (ahí es "me paga el total"). No es rigor por el rigor — si dejara pasar un
   * parcial de cero, la venta quedaría igual que una a cuenta pero anotada como
   * pago parcial, y el comprobante diría dos cosas distintas.
   */
  const entregaCent = Math.min(aCentavos(entrega), total);
  const restoCent = Math.max(0, total - entregaCent);
  const avisoParcial =
    forma !== 'parte' || !entrega.trim() ? null
      : entregaCent <= 0 ? 'Poné cuánto te entrega. Si no te paga nada, elegí "Queda todo como saldo".'
      : restoCent === 0 ? 'Te está pagando todo. Para eso está "Me paga el total".'
      : null;
  const puedeCerrar =
    forma === 'total' || forma === 'debe'
      ? true
      : forma === 'parte' && entregaCent > 0 && restoCent > 0;

  return (
    <div className="view">
      <div className="steps"><i className="on" /><i className="on" /><i className="on" /></div>
      <div className="step-title"><span className="n">3</span><h2>¿Cómo te paga?</h2></div>

      <div className="card">
        <div className="eyebrow">{cliente?.nombre} se lleva</div>
        <div className="stack" style={{ marginTop: 10 }}>
          {lineas.map(([id, q]) => {
            const p = productos.find((x) => x.id === id)!;
            return (
              <div key={id} style={{ display: 'flex', gap: 10, alignItems: 'baseline', fontSize: 14 }}>
                <b style={{ fontFamily: 'Archivo', minWidth: 30 }}>{q}×</b>
                <span style={{ flex: 1 }}>{p.nombre}</span>
                <span className="num" style={{ fontWeight: 600 }}>{plata(p.precioCent! * q)}</span>
              </div>
            );
          })}
        </div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginTop: 13, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
          <span style={{ fontWeight: 600 }}>Total</span>
          <b className="num" style={{ marginLeft: 'auto', fontFamily: 'Archivo', fontSize: 25, fontWeight: 700 }}>
            {plata(total)}
          </b>
        </div>
      </div>

      <div className="stack">
        {([
          ['total', 'i-cash', 'Me paga el total', 'Registra el cobro completo de la venta', false],
          ['parte', 'i-split', 'Me paga una parte', 'Ingresás lo que te entrega y el resto queda como saldo', false],
          ['debe', 'i-clock', 'Queda todo como saldo', 'El total se suma al saldo del comercio', true],
        ] as const).map(([valor, icono, titulo, sub, esDeuda]) => (
          <div key={valor}>
            <button className={`pay-opt ${esDeuda ? 'debt' : ''}`}
              aria-pressed={forma === valor} onClick={() => setForma(valor)}>
              <span className={`thumb ${esDeuda ? 'c-higiene' : ''}`}><Icono id={icono} /></span>
              <span style={{ flex: 1 }}><b>{titulo}</b><span>{sub}</span></span>
            </button>

            {/*
              * El campo aparece pegado a la opción y solo cuando la elige. Si
              * estuviera siempre visible sería un campo vacío que hay que
              * ignorar en el 90% de las ventas, y esas son las que lo cansan.
              */}
            {valor === 'parte' && forma === 'parte' && (
              <div className="parcial">
                <label className="campo">
                  <span>¿Cuánto te entrega?</span>
                  <input className="texto num" inputMode="decimal" autoFocus
                    value={entrega} placeholder="0"
                    onChange={(ev: ChangeEvent<HTMLInputElement>) =>
                      setEntrega(ev.target.value.replace(/[^0-9.,]/g, ''))} />
                </label>

                <div className="parcial-cuentas">
                  <div><span>Te entrega</span><b className="num">{plata(entregaCent)}</b></div>
                  <div className={restoCent > 0 ? 'debe' : ''}>
                    <span>Saldo</span><b className="num">{plata(restoCent)}</b>
                  </div>
                </div>

                {avisoParcial && <p className="parcial-aviso" role="status">{avisoParcial}</p>}
              </div>
            )}
          </div>
        ))}
      </div>

      <button className="btn accent lg block" disabled={!puedeCerrar}
        onClick={() => puedeCerrar && clienteId && acc.vender(
          clienteId,
          lineas.map(([productoId, cantidad]) => ({ productoId, cantidad })),
          forma === 'debe' ? 'cuenta' : forma === 'parte' ? 'mixto' : 'efectivo',
          forma === 'total' ? total : forma === 'parte' ? entregaCent : 0,
        )}>
        Cerrar la venta
      </button>
      <button className="btn outline block" onClick={() => setPaso(2)}>Volver a los productos</button>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Me deben
// ---------------------------------------------------------------------------
export const PantallaDeudas = ({ estado, hoy, acc }: Props) => {
  const v = useMemo(() => vistaDeudas(estado, hoy), [estado, hoy]);
  const etiqueta = { muy_atrasado: 'muy atrasado', atrasado: 'atrasado', reciente: 'reciente' };

  return (
    <div className="view">
      <div className="hero-n">
        <span>Saldo total en la calle</span>
        <b>{plata(v.totalCent)}</b>
        <em>{v.lista.length === 1 ? 'en 1 comercio' : `repartidos en ${v.lista.length} comercios`}</em>
      </div>

      <div className="section-h"><h2>Saldo por comercio</h2><span className="hint">de más viejo a más nuevo</span></div>
      <div className="stack" {...tour('lista-deudas')}>
        {/* Con cero comercios, "cobraste todo" sería un elogio por no haber vendido. */}
        {v.lista.length === 0 && (
          estado.clientes.filter((c) => c.activo).length === 0 ? (
            <Alerta tipo="ok" icono="i-store" titulo="Todavía no tenés comercios cargados"
              texto="Acá vas a ver el saldo de cada comercio y desde cuándo lo tiene, del más viejo al más nuevo."
              accion={{ texto: 'Cargar', alTocar: () => acc.ir('clientes') }} />
          ) : (
            <Alerta tipo="ok" icono="i-check" titulo="Ningún comercio tiene saldo"
              texto="Cobraste todo. Rarísimo y hermoso." />
          )
        )}
        {v.lista.map((d) => (
          <button className="row" key={d.clienteId} onClick={() => acc.cobrar(d.clienteId)}>
            <span className={`thumb ${d.antiguedad === 'muy_atrasado' ? 'c-bad' : ''}`}>
              <Icono id={d.antiguedad === 'muy_atrasado' ? 'i-alert' : 'i-clock'} />
            </span>
            <span className="row-main"><b>{d.nombre}</b><span>{d.zona} · hace {d.dias} días</span></span>
            <span className="row-end">
              <b>{plata(d.saldoCent)}</b>
              <span className={`pill ${d.antiguedad === 'muy_atrasado' ? 'bad' : d.antiguedad === 'atrasado' ? 'warn' : 'mute'}`}>
                {etiqueta[d.antiguedad]}
              </span>
            </span>
          </button>
        ))}
      </div>

      {v.alDia.length > 0 && (
        <>
          <div className="section-h"><h2>Sin saldo</h2><span className="hint">{v.alDia.length} comercios</span></div>
          <div className="stack">
            {v.alDia.map((c) => (
              <div className="row" key={c.clienteId}>
                <span className="thumb" style={{ background: 'var(--ok-soft)', color: 'var(--ok)' }}>
                  <Icono id="i-check" />
                </span>
                <span className="row-main"><b>{c.nombre}</b><span>{c.zona}</span></span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Mis cosas (hub)
// ---------------------------------------------------------------------------
export const PantallaCosas = ({ estado, acc }: Props) => {
  const prov = vistaProveedores(estado);
  const pend = sugerenciasPendientes(estado);
  // Los mismos que muestran las listas: archivar tiene que bajar el número.
  const nProductos = cuantosActivos(estado.productos);
  const nClientes = cuantosActivos(estado.clientes);
  const nProveedores = prov.lista.length;

  return (
    <div className="view">
      {pend.length > 0 && (
        <Alerta tipo="warn" icono="i-tag"
          titulo={`${pend.length} ${pend.length === 1 ? 'precio para revisar' : 'precios para revisar'}`}
          texto="Te llegaron más caros y todavía no tocaste el precio de venta."
          accion={{ texto: 'Ver', alTocar: () => acc.ir('productos') }} />
      )}

      <div className="section-h"><h2>Mis cosas</h2><span className="hint">todo lo tuyo, ordenado</span></div>
      <div className="hub" {...tour('hub')}>
        <button onClick={() => acc.ir('ingreso')}>
          <span className="thumb"><Icono id="i-inbox" /></span>
          <b>Me llegó mercadería</b><span>Entrás lo que te trajo el proveedor</span>
        </button>
        <button onClick={() => acc.ir('productos')}>
          <span className="thumb"><Icono id="i-box" /></span>
          <b>Mis productos</b>
          <span>{nProductos === 1 ? '1 producto' : `${nProductos} productos`}</span>
        </button>
        <button onClick={() => acc.ir('proveedores')}>
          <span className="thumb c-higiene"><Icono id="i-store" /></span>
          <b>Mis proveedores</b>
          {/*
            * Esta tarjeta mostraba solo la deuda, así que era la única del hub
            * sin decir cuántos hay. Va el número primero, como en las otras dos,
            * y la deuda atrás, que es lo que él mira todos los días.
            */}
          <span>
            {nProveedores === 1 ? '1 proveedor' : `${nProveedores} proveedores`}
            {prov.totalCent > 0 ? ` · les debés ${plataCorta(prov.totalCent)}` : ' · estás al día'}
          </span>
        </button>
        <button onClick={() => acc.ir('clientes')}>
          <span className="thumb c-descanso"><Icono id="i-user" /></span>
          <b>Mis clientes</b>
          <span>{nClientes === 1 ? '1 comercio' : `${nClientes} comercios`}</span>
        </button>
        <button onClick={() => acc.ir('numeros')}>
          <span className="thumb c-juguete"><Icono id="i-chart" /></span>
          <b>Cómo me fue</b><span>Ganancia del mes</span>
        </button>
      </div>



      {/* Solo aparece si entró con su cuenta. Va acá abajo y no en un menú: es
          algo que hace una vez por año, y esconderlo en un engranaje sería peor. */}
      {acc.email && (
        <button className="btn-salir" onClick={acc.salir}>
          Salir de {acc.email}
          <span>Vas a tener que poner la contraseña de nuevo para entrar</span>
        </button>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Productos
// ---------------------------------------------------------------------------
export const PantallaProductos = ({ estado, hoy, acc }: Props) => {
  const capital = useMemo(() => valorDelStock(estado), [estado]);
  /** Cuántos se pueden listar: sin precio no hay lista de precios que mandar. */
  const conPrecio = useMemo(() => lineasDeLista(estado).length, [estado]);
  const [saliendo, setSaliendo] = useState<'lista' | 'planilla' | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const compartirLista = async () => {
    setSaliendo('lista'); setAviso(null);
    const texto = listaDePreciosTexto(lineasDeLista(estado), NEGOCIO, fechaLarga(hoy));
    const r = await compartirTexto(
      texto,
      `Lista de precios · ${NEGOCIO}`,
      nombreDeArchivo(`lista-${NEGOCIO}`, diaLocal(hoy), 'txt'),
    );
    setSaliendo(null);
    setAviso(
      r === 'copiado' ? 'La lista quedó copiada: pegala en el chat de WhatsApp.'
        : r === 'descargado' ? 'Se bajó la lista como archivo de texto.'
        : r === 'falló' ? 'No se pudo compartir la lista en este navegador.'
        : null,
    );
  };

  const bajarPlanilla = () => {
    setSaliendo('planilla'); setAviso(null);
    try {
      bajarTexto(
        nombreDeArchivo(`productos-${NEGOCIO}`, diaLocal(hoy), 'csv'),
        conBom(planillaCsv(filasDePlanilla(estado))),
        'text/csv;charset=utf-8',
      );
      setAviso('Se bajó la planilla. Abrila con Excel: ya viene en columnas.');
    } catch {
      setAviso('No se pudo bajar la planilla en este navegador.');
    }
    setSaliendo(null);
  };

  const [orden, setOrden] = useState<OrdenProducto>('nombre');
  const [dir, setDir] = useState<Direccion>(DIRECCION_INICIAL.nombre);
  const [q, setQ] = useState('');
  const todos = useMemo(() => vistaProductos(estado), [estado]);
  const productos = useMemo(
    () => ordenarProductos(buscarProductos(todos, q), orden, dir),
    [todos, q, orden, dir],
  );
  // Al cambiar de criterio se vuelve a su dirección natural: el precio arranca de
  // mayor a menor, el nombre de la A a la Z. Si se conservara la dirección
  // anterior, pasar de "nombre Z–A" a "precio" daría el precio al revés de lo
  // esperado sin que nadie lo haya pedido.
  const cambiarOrden = (o: OrdenProducto) => { setOrden(o); setDir(DIRECCION_INICIAL[o]); };
  return (
    <div className="view">
      <Volver acc={acc} />
      <div className="section-h"><h2>Mis productos</h2><span className="hint">tocá uno para ver la ganancia</span></div>

      {/*
        * Cuánta plata tiene parada en mercadería.
        *
        * Dos números porque son dos preguntas: cuánto PUSO (a costo, el capital
        * inmovilizado) y cuánto va a SACAR si lo vende todo. El primero le dice
        * si está sobrecargado de stock; el segundo, cuánto tiene para facturar.
        */}
      {capital.productos > 0 && (
        <>
          <div className="capital" {...tour('capital')}>
            <div className="fuerte">
              <b>{plata(capital.costoCent)}</b>
              <span>capital en productos</span>
            </div>
            <div>
              <b>{plata(capital.ventaCent)}</b>
              <span>si lo vendés todo</span>
            </div>
          </div>
          <p className="hint" style={{ fontSize: 14.5, marginTop: -8 }}>
            {capital.unidades} unidades en {capital.productos === 1 ? '1 producto' : `${capital.productos} productos`}
          </p>
          {/*
            * Sin esto el capital estaría subestimado EN SILENCIO, y encima se
            * arreglaría solo a medida que cargue costos, que es la peor forma de
            * que un número se mueva: sin que nadie sepa por qué.
            */}
          {capital.sinCosto > 0 && (
            <p className="capital-nota" role="status">
              {capital.sinCosto === 1
                ? '1 producto con stock no tiene costo cargado, así que no suma en el capital.'
                : `${capital.sinCosto} productos con stock no tienen costo cargado, así que no suman en el capital.`}
            </p>
          )}
        </>
      )}

      {/*
        * Dos salidas, y la diferencia entre las dos es lo único que importa acá:
        *
        *  - **La lista de precios es PÚBLICA.** La recibe un comercio por
        *    WhatsApp y de ahí va a donde sea. Lleva código, nombre y precio de
        *    venta, y nada más — ni costo, ni ganancia, ni stock. Que un comercio
        *    vea cuánto le cuesta cada cosa no se puede deshacer.
        *  - **La planilla es PRIVADA.** Se la baja él a la computadora y ahí sí
        *    va todo.
        *
        * Están juntas a propósito, con el candado y el texto que dice cuál es
        * cuál: la peor versión de esto sería que un día mande la equivocada.
        */}
      {conPrecio > 0 && (
        <div className="salidas" {...tour('salidas')}>
          <button className="btn outline" onClick={compartirLista} disabled={saliendo !== null}>
            <Icono id="i-share" clase="ico-s" />
            {saliendo === 'lista' ? 'Preparando…' : 'Compartir lista de precios'}
          </button>
          <button className="btn outline" onClick={bajarPlanilla} disabled={saliendo !== null}>
            <Icono id="i-box" clase="ico-s" />
            Exportar a Excel
          </button>
          <p className="salidas-nota">
            La lista que se comparte lleva <b>solo código, nombre y precio de venta</b>.
            La planilla, con costos y stock, se baja a tu computadora y no se comparte.
          </p>
          {aviso && <p className="salidas-ok" role="status">{aviso}</p>}
        </div>
      )}

      <button className="second-action" {...tour('producto-nuevo')} onClick={acc.nuevoProducto}>
        <span className="circ"><Icono id="i-plus" /></span>
        <span><b>Agregar un producto</b><span>Nombre y a cuánto lo vendés</span></span>
        <Icono id="i-arrow" clase="ico-arrow ico-s" />
      </button>

      {(todos.length > 1 || q) && (
        <div {...tour('buscador')}>
          <Barra opciones={ORDENES_PRODUCTO} valor={orden} alCambiar={cambiarOrden}
            direccion={dir} alInvertir={() => setDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
            busqueda={q} alBuscar={setQ} ejemplo="Buscar por código, nombre o rubro"
            cuantos={productos.length} total={todos.length} />
        </div>
      )}

      <div className="stack" {...tour('lista-productos-todos')}>
        {productos.length === 0 && (
          <Alerta tipo="ok" icono="i-box" titulo="Todavía no cargaste ningún producto"
            texto="Con el nombre y el precio de venta ya alcanza para empezar a vender. El costo y el stock los podés poner después."
            accion={{ texto: 'Agregar', alTocar: acc.nuevoProducto }} />
        )}
        {productos.map((p) => (
          <button className="row" key={p.id} onClick={() => acc.verProducto(p)}>
            <span className={`thumb ${claseCategoria(p.categoria)}`}><Icono id="i-box" /></span>
            <span className="row-main">
              <b><Codigo valor={p.codigo} />{p.nombre}</b>
              <span>{[p.variante, `${p.enStock} unidades`].filter(Boolean).join(' · ')}</span>
            </span>
            <span className="row-end">
              <b>{p.precioCent !== null ? plata(p.precioCent) : '—'}</b>
              {p.margen !== null && (
                <span className={`pill ${p.margen >= 0.42 ? 'ok' : 'mute'}`}>
                  ganás {Math.round(p.margen * 100)}%
                </span>
              )}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Me llegó mercadería
// ---------------------------------------------------------------------------
export const PantallaIngreso = ({ estado, acc, corrigiendo }: Props) => {
  /*
   * Corrigiendo un ingreso, la pantalla arranca en el paso 2 con todo cargado:
   * el proveedor ya se sabe, y lo que hay que cambiar es una cantidad o un
   * costo. Mandarlo de nuevo por el paso 1 sería hacerle elegir algo que ya
   * eligió.
   */
  const [paso, setPaso] = useState(corrigiendo ? 2 : 1);
  const [proveedorId, setProveedorId] = useState<Uuid | null>(corrigiendo?.proveedorId ?? null);
  const [items, setItems] = useState<Record<Uuid, { cantidad: number; costo: number }>>(
    corrigiendo?.items ?? {},
  );
  const [condicion, setCondicion] = useState<'contado' | 'cuenta' | null>(
    corrigiendo?.condicion ?? null,
  );
  const [q, setQ] = useState('');

  const prov = vistaProveedores(estado);
  const productos = useMemo(() => vistaProductos(estado), [estado]);
  const delProveedor = productos.filter(
    (p) => estado.productos.find((x) => x.id === p.id)?.proveedorId === proveedorId,
  );
  // Igual que en la venta: filtrar solo cambia qué filas se ven; lo cargado vive
  // en `items` y no se pierde al buscar.
  const visibles = buscarProductos(delProveedor, q);
  const lineas = Object.entries(items).filter(([, v]) => v.cantidad > 0);
  const total = lineas.reduce((a, [, v]) => a + pesos(v.costo) * v.cantidad, 0);
  const unidades = lineas.reduce((a, [, v]) => a + v.cantidad, 0);

  if (paso === 1) {
    return (
      <div className="view">
        <div className="steps"><i className="on" /><i /><i /></div>
        <div className="step-title"><span className="n">1</span><h2>¿Quién te trajo?</h2></div>
        <div className="stack">
          {/*
            * Sin esto la pantalla quedaba en blanco y sin salida: ni un botón
            * para agregar el proveedor, ni una explicación. Es justo el tipo de
            * pantalla donde alguien se tranca y no vuelve a abrir la app.
            */}
          {prov.lista.length === 0 && (
            <Alerta tipo="warn" icono="i-store" titulo="Todavía no cargaste proveedores"
              texto="Para anotar una entrada de mercadería hace falta saber quién te la trajo. Con el nombre alcanza."
              accion={{ texto: 'Cargar', alTocar: () => acc.ir('proveedores') }} />
          )}
          {prov.lista.map((p) => (
            <button className="row" key={p.id} onClick={() => { setProveedorId(p.id); setPaso(2); }}>
              <span className="thumb"><Icono id="i-store" /></span>
              <span className="row-main"><b>{p.nombre}</b><span>{p.rubro}</span></span>
              <span className="row-end">
                {p.deboCent > 0
                  ? <span className="pill warn">le debés {plataCorta(p.deboCent)}</span>
                  : <span className="pill ok">al día</span>}
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (paso === 2) {
    return (
      <div className="view">
        <div className="steps"><i className="on" /><i className="on" /><i /></div>
        <div className="step-title">
          <span className="n">2</span>
          <h2>{corrigiendo ? '¿Qué entró de verdad?' : '¿Qué te trajo?'}</h2>
        </div>

        {/*
          * Corrigiendo, el cartel de arriba explica qué va a pasar con el
          * ingreso viejo. Que no se entere después es la peor versión de esto:
          * vería dos entradas en la lista del día y pensaría que se duplicó.
          */}
        {corrigiendo ? (
          <Alerta tipo="warn" icono="i-alert"
            titulo={`Estás corrigiendo el ingreso del ${corrigiendo.cuando}`}
            texto="Dejá las cantidades y los costos como fueron de verdad. Al confirmar, el ingreso anterior queda anulado y este lo reemplaza."
            accion={{ texto: 'Cancelar', alTocar: () => acc.ir('hoy') }} />
        ) : (
          <Alerta tipo="ok" icono="i-store"
            titulo={prov.lista.find((p) => p.id === proveedorId)?.nombre ?? ''}
            texto="Te muestro solo lo que le comprás a él."
            accion={{ texto: 'Cambiar', alTocar: () => setPaso(1) }} />
        )}

        <p className="eyebrow">Cuántas unidades entraron y a qué precio</p>
        {(delProveedor.length > 6 || q) && (
          <Buscador valor={q} alBuscar={setQ} ejemplo="Buscar por código o nombre…"
            cuantos={visibles.length} total={delProveedor.length} />
        )}
        <div className="stack">
          {/*
            * La lista filtra por proveedor, así que puede estar vacía aunque
            * haya productos cargados: si el producto se dio de alta sin decir de
            * quién es, no aparece acá. Eso confunde mucho más que no tener
            * ninguno, así que se explica el motivo real.
            */}
          {delProveedor.length === 0 && (
            <Alerta tipo="warn" icono="i-box"
              titulo={cuantosActivos(estado.productos) === 0
                ? 'Todavía no cargaste productos'
                : 'Ningún producto figura como de este proveedor'}
              texto={cuantosActivos(estado.productos) === 0
                ? 'Cargá primero lo que vendés y después volvé a anotar la entrada.'
                : 'En la ficha de cada producto se elige de qué proveedor es. Los que no lo tengan puesto no aparecen en esta lista.'}
              accion={{ texto: 'Ver productos', alTocar: () => acc.ir('productos') }} />
          )}
          {visibles.map((p) => {
            const it = items[p.id] ?? { cantidad: 0, costo: (p.costoCent ?? 0) / 100 };
            const subio = pesos(it.costo) > (p.costoCent ?? 0);
            return (
              <div className="card" key={p.id}>
                <div className="row" style={{ border: 0, padding: 0, background: 'none' }}>
                  <span className={`thumb ${claseCategoria(p.categoria)}`}><Icono id="i-box" /></span>
                  <span className="row-main">
                    <b><Codigo valor={p.codigo} />{p.nombre}</b>
                    <span>{subio
                      ? <span className="up"><Icono id="i-up" clase="ico-s" />
                          {plata(p.costoCent ?? 0)} → {plata(pesos(it.costo))}</span>
                      : `te costaba ${plata(p.costoCent ?? 0)}`}</span>
                  </span>
                  <Cantidad valor={it.cantidad} etiqueta={`Cantidad de ${p.nombre}`}
                    alCambiar={(n) => setItems({ ...items, [p.id]: { ...it, cantidad: Math.max(0, n) } })} />
                </div>
                {it.cantidad > 0 && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 11 }}>
                    <span style={{ fontSize: 13.5, color: 'var(--ink-3)' }}>Te costó c/u</span>
                    <input type="number" inputMode="numeric" className="amount-in num"
                      style={{ fontSize: 18, padding: 9, flex: 1, textAlign: 'right' }}
                      value={it.costo}
                      onChange={(ev: ChangeEvent<HTMLInputElement>) => setItems({
                        ...items, [p.id]: { ...it, costo: Number(ev.target.value) || 0 },
                      })} />
                  </label>
                )}
              </div>
            );
          })}
        </div>

        <div className="cartbar">
          <span className="tot">
            <span>{unidades} unidades · te salió</span>
            <b className="num">{plata(total)}</b>
          </span>
          <button className="btn" style={{ marginLeft: 'auto' }}
            disabled={unidades === 0} onClick={() => setPaso(3)}>
            Seguir <Icono id="i-arrow" clase="ico-s" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="view">
      <div className="steps"><i className="on" /><i className="on" /><i className="on" /></div>
      <div className="step-title"><span className="n">3</span><h2>¿Cómo se lo pagás?</h2></div>

      <div className="card">
        <div className="eyebrow">Te trajo</div>
        <div className="stack" style={{ marginTop: 10 }}>
          {lineas.map(([id, v]) => (
            <div key={id} style={{ display: 'flex', gap: 10, alignItems: 'baseline', fontSize: 14 }}>
              <b style={{ fontFamily: 'Archivo', minWidth: 30 }}>{v.cantidad}×</b>
              <span style={{ flex: 1 }}>
                <Codigo valor={productos.find((p) => p.id === id)?.codigo} />
                {productos.find((p) => p.id === id)?.nombre}
              </span>
              <span className="num" style={{ fontWeight: 600 }}>{plata(pesos(v.costo) * v.cantidad)}</span>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginTop: 13, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
          <span style={{ fontWeight: 600 }}>Total</span>
          <b className="num" style={{ marginLeft: 'auto', fontFamily: 'Archivo', fontSize: 25, fontWeight: 700 }}>{plata(total)}</b>
        </div>
      </div>

      <div className="stack">
        <button className="pay-opt" aria-pressed={condicion === 'contado'} onClick={() => setCondicion('contado')}>
          <span className="thumb"><Icono id="i-cash" /></span>
          <span style={{ flex: 1 }}><b>Se lo pagué ahora</b><span>Queda saldado con él</span></span>
        </button>
        <button className="pay-opt debt" aria-pressed={condicion === 'cuenta'} onClick={() => setCondicion('cuenta')}>
          <span className="thumb c-higiene"><Icono id="i-clock" /></span>
          <span style={{ flex: 1 }}><b>Se lo pago después</b><span>Se suma a lo que vos le debés a él</span></span>
        </button>
      </div>

      {corrigiendo && (
        <p className="parcial-aviso" role="status">
          Al confirmar, el ingreso del {corrigiendo.cuando} queda anulado y este lo reemplaza.
          El stock se ajusta solo por la diferencia.
        </p>
      )}
      <button className="btn lg block" disabled={!condicion}
        onClick={() => condicion && proveedorId && acc.entrar(
          proveedorId,
          lineas.map(([productoId, v]) => ({
            productoId, cantidad: v.cantidad, costoUnitarioCent: pesos(v.costo),
          })),
          condicion,
          corrigiendo?.compraId,
        )}>
        {corrigiendo ? 'Guardar la corrección' : 'Entrar la mercadería'}
      </button>
      <button className="btn outline block" onClick={() => setPaso(2)}>Volver a la lista</button>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Proveedores y clientes
// ---------------------------------------------------------------------------
export const PantallaProveedores = ({ estado, acc }: Props) => {
  const [orden, setOrden] = useState<OrdenProveedor>('nombre');
  const [dir, setDir] = useState<Direccion>(DIRECCION_INICIAL_PROVEEDOR.nombre);
  const [q, setQ] = useState('');
  const v = vistaProveedores(estado);
  const lista = useMemo(
    () => ordenarProveedores(buscarProveedores(v.lista, q), orden, dir),
    [estado, q, orden, dir],
  );
  const cambiarOrden = (o: OrdenProveedor) => { setOrden(o); setDir(DIRECCION_INICIAL_PROVEEDOR[o]); };
  return (
    <div className="view">
      <Volver acc={acc} />
      <div className="hero-n" style={{ background: 'linear-gradient(165deg,#4a3524,#6b4c2f)' }}>
        <span>Vos les debés</span>
        <b>{plata(v.totalCent)}</b>
        <em>a tus proveedores</em>
      </div>
      <button className="second-action" onClick={acc.nuevoProveedor}>
        <span className="circ"><Icono id="i-plus" /></span>
        <span><b>Agregar un proveedor</b><span>Con el nombre alcanza</span></span>
        <Icono id="i-arrow" clase="ico-arrow ico-s" />
      </button>

      {(v.lista.length > 1 || q) && (
        <Barra opciones={ORDENES_PROVEEDOR} valor={orden} alCambiar={cambiarOrden}
          direccion={dir} alInvertir={() => setDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
          busqueda={q} alBuscar={setQ} ejemplo="Buscar por nombre, ubicación o rubro"
          cuantos={lista.length} total={v.lista.length} />
      )}

      <div className="stack" {...tour('lista-proveedores-todos')}>
        {lista.length === 0 && (
          <Alerta tipo="ok" icono="i-store" titulo="Todavía no cargaste proveedores"
            texto="Con el nombre alcanza. Sirven para saber a quién le debés y de dónde vino cada producto."
            accion={{ texto: 'Agregar', alTocar: acc.nuevoProveedor }} />
        )}
        {lista.map((p) => (
          <button className="row" key={p.id} onClick={() => acc.verProveedor(p.id)}>
            <span className="thumb"><Icono id="i-store" /></span>
            <span className="row-main"><b>{p.nombre}</b>
              <span>{[p.zona, p.rubro, `${p.productos} productos`].filter(Boolean).join(' · ')}</span></span>
            <span className="row-end">
              {p.deboCent > 0
                ? <><b>{plata(p.deboCent)}</b><span className="pill warn">le debés</span></>
                : <span className="pill ok">al día</span>}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};

export const PantallaClientes = ({ estado, hoy, acc }: Props) => {
  const [orden, setOrden] = useState<OrdenCliente>('nombre');
  const [dir, setDir] = useState<Direccion>(DIRECCION_INICIAL_CLIENTE.nombre);
  const [q, setQ] = useState('');
  const deudas = vistaDeudas(estado, hoy);
  const activos = estado.clientes.filter((c) => c.activo);
  const lista = useMemo(
    () => ordenarClientes(buscarClientes(activos, q), orden, dir, deudas.lista),
    [estado, hoy, q, orden, dir],
  );
  const cambiarOrden = (o: OrdenCliente) => { setOrden(o); setDir(DIRECCION_INICIAL_CLIENTE[o]); };
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  return (
    <div className="view">
      <Volver acc={acc} />
      <div className="section-h"><h2>Mis clientes</h2><span className="hint">{estado.clientes.filter((c) => c.activo).length} comercios</span></div>

      <button className="second-action" onClick={() => acc.nuevoCliente('clientes')}>
        <span className="circ"><Icono id="i-plus" /></span>
        <span><b>Agregar un comercio</b><span>Solo hace falta el nombre</span></span>
        <Icono id="i-arrow" clase="ico-arrow ico-s" />
      </button>

      {(activos.length > 1 || q) && (
        <Barra opciones={ORDENES_CLIENTE} valor={orden} alCambiar={cambiarOrden}
          direccion={dir} alInvertir={() => setDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
          busqueda={q} alBuscar={setQ} ejemplo="Buscar por nombre, ubicación o rubro"
          cuantos={lista.length} total={activos.length} />
      )}

      <div className="stack" {...tour('lista-clientes-todos')}>
        {lista.length === 0 && (
          <Alerta tipo="ok" icono="i-store" titulo="Todavía no cargaste comercios"
            texto="Con el nombre alcanza. La zona y el día de visita los podés completar después, cuando tengas un rato."
            accion={{ texto: 'Agregar', alTocar: () => acc.nuevoCliente('clientes') }} />
        )}
        {lista.map((c) => {
          const d = deudas.lista.find((x) => x.clienteId === c.id);
          return (
            <button className="row" key={c.id} onClick={() => acc.verCliente(c.id)}>
              <span className="thumb"><Icono id="i-user" /></span>
              <span className="row-main">
                <b>{c.nombre}</b>
                <span>
                  {[c.zona, c.rubro, c.diaVisita !== undefined ? `lo visitás los ${DIAS[c.diaVisita]}` : null, c.contacto]
                    .filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className="row-end">
                {d ? <span className={`pill ${d.antiguedad === 'muy_atrasado' ? 'bad' : 'warn'}`}>
                  saldo {plataCorta(d.saldoCent)}</span>
                  : <span className="pill ok">sin saldo</span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Números
// ---------------------------------------------------------------------------

/*
 * LA PANTALLA TIENE DOS NIVELES Y NO TRES
 *
 * Arriba, el resumen del período: la caja, el cuadro de resultados y cinco
 * tarjetas. Tocando una tarjeta se abre su detalle, y de ahí se vuelve. Nada
 * más.
 *
 * El detalle NO es una ruta nueva. Es estado de esta pantalla, y eso es a
 * propósito: mientras está abierto, la barra de abajo sigue marcando "Números",
 * que es donde está parado. Una ruta por reporte habría puesto cinco pantallas
 * en la barra de navegación para algo que es mirar una tabla y volver.
 */

const PERIODOS: { id: Periodo; texto: string }[] = [
  { id: 'mes', texto: 'Este mes' },
  { id: 'anterior', texto: 'Mes anterior' },
  { id: 'personalizado', texto: 'Otro rango' },
];

/** El signo y el color de un importe que entra o sale. */
const Monto = ({ cent, direccion }: { cent: Cent; direccion: 'entra' | 'sale' }) => (
  <b className={direccion === 'entra' ? 'entra' : 'sale'}>
    {direccion === 'entra' ? '+' : '−'} {plata(cent)}
  </b>
);

const porcentaje = (m: number): string => `${Math.round(m * 100)}%`;

export const PantallaNumeros = ({ estado, hoy }: Props) => {
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  // Arranca en "del 1 a hoy": es el rango a mano más probable, y así los dos
  // campos nunca están vacíos, que es cuando un input de fecha se ve roto.
  const [desde, setDesde] = useState(`${diaLocal(hoy).slice(0, 7)}-01`);
  const [hasta, setHasta] = useState(diaLocal(hoy));
  const [abierto, setAbierto] = useState<ReporteId | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const v = useMemo(
    () => ventanaDe(periodo, hoy, { desde, hasta }),
    [periodo, hoy, desde, hasta],
  );

  const movimientos = useMemo(() => flujoDeCaja(estado, v), [estado, v]);
  const c = useMemo(() => caja(movimientos), [movimientos]);
  const res = useMemo(() => resultado(estado, v), [estado, v]);
  const sinPagar = useMemo(() => comprasSinPagar(estado, v), [estado, v]);
  const productos = useMemo(() => ventasPorProducto(estado, v), [estado, v]);
  const gastos = useMemo(() => gastosDelPeriodo(estado, v), [estado, v]);
  const deudas = useMemo(() => porCobrar(estado, hoy), [estado, hoy]);
  const stock = useMemo(() => valorizacionDeStock(estado), [estado]);
  const semana = useMemo(() => vistaNumeros(estado, hoy, 30).ultimos7, [estado, hoy]);

  const hayVentas = ventasDelPeriodo(estado, v).length > 0;

  const bajar = (nombre: string, p: Planilla) => {
    setAviso(null);
    try {
      bajarTexto(
        nombreDeArchivo(`${nombre}-${NEGOCIO}`, diaLocal(hoy), 'csv'),
        conBom(csvDe(p.columnas, p.filas)),
        'text/csv;charset=utf-8',
      );
      setAviso('Se bajó la planilla. Abrila con Excel: ya viene en columnas.');
    } catch {
      setAviso('No se pudo bajar la planilla en este navegador.');
    }
  };

  // -------------------------------------------------------------------------
  // El detalle de un reporte
  // -------------------------------------------------------------------------
  if (abierto) {
    const volver = (
      <button type="button" className="volver" onClick={() => { setAbierto(null); setAviso(null); }}>
        <Icono id="i-back" /> Números
      </button>
    );

    const pie = aviso && <p className="aviso-exp">{aviso}</p>;

    if (abierto === 'caja') {
      return (
        <div className="view">
          {volver}
          <div className="section-h"><h2>Flujo de caja</h2><span className="hint">{v.titulo}</span></div>
          <div className="kpi">
            <div><b className="entra">{plata(c.entroCent)}</b><span>entró</span></div>
            <div><b className="sale">{plata(c.salioCent)}</b><span>salió</span></div>
          </div>
          {movimientos.length === 0
            ? <Alerta tipo="ok" icono="i-cash" titulo="No se movió plata en este período"
                texto="Ni cobros ni salidas. Probá con otro período." />
            : (
              <div className="lista">
                {movimientos.map((m, i) => (
                  <div className="row" key={`${m.fecha}-${i}`}>
                    <span className="row-main">
                      <b>{m.concepto}</b>
                      <span>{fechaCorta(m.fecha)} · {m.detalle}</span>
                    </span>
                    <span className="row-end"><Monto cent={m.montoCent} direccion={m.direccion} /></span>
                  </div>
                ))}
              </div>
            )}
          <button type="button" className="btn ghost"
            onClick={() => bajar('caja', planillaDeCaja(movimientos))}>
            <Icono id="i-up" /> Bajar a Excel
          </button>
          {pie}
        </div>
      );
    }

    if (abierto === 'productos') {
      return (
        <div className="view">
          {volver}
          <div className="section-h"><h2>Ventas y margen por producto</h2><span className="hint">{v.titulo}</span></div>
          {productos.length === 0
            ? <Alerta tipo="ok" icono="i-box" titulo="No vendiste nada en este período"
                texto="Cuando cargues una venta, acá vas a ver qué te dejó cada producto." />
            : (
              <div className="lista">
                {productos.map((p) => (
                  <div className="row" key={p.productoId}>
                    <span className="row-main">
                      <b><Codigo valor={p.codigo} />{p.nombre}</b>
                      <span>{p.unidades} u. · vendiste {plata(p.ventaCent)}</span>
                    </span>
                    <span className="row-end">
                      <b>{plata(p.gananciaCent)}</b>
                      <span>{porcentaje(p.margen)} de margen</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          <button type="button" className="btn ghost"
            onClick={() => bajar('productos', planillaDeProductos(productos))}>
            <Icono id="i-up" /> Bajar a Excel
          </button>
          {pie}
        </div>
      );
    }

    if (abierto === 'gastos') {
      const desglose = porCategoria(gastos);
      return (
        <div className="view">
          {volver}
          <div className="section-h"><h2>Gastos operativos</h2><span className="hint">{v.titulo}</span></div>
          {gastos.length === 0
            ? <Alerta tipo="ok" icono="i-fuel" titulo="No cargaste gastos en este período"
                texto="La nafta, el flete, las bolsas. Se cargan desde el inicio, con Cargar un gasto." />
            : (
              <>
                <div className="card">
                  <div className="eyebrow">En qué se fue</div>
                  <div className="rank" style={{ marginTop: 12 }}>
                    {desglose.map((d) => (
                      <div className="rank-item" key={d.categoria.id}>
                        <b>{d.categoria.texto}</b><em>{plata(d.totalCent)}</em>
                        <span className="rank-track"><i style={{ width: `${d.porcentaje}%` }} /></span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="lista">
                  {gastos.map((g) => (
                    <div className="row" key={g.id}>
                      <span className="thumb"><Icono id={categoria(g.categoria).icono} /></span>
                      <span className="row-main">
                        <b>{g.nota ?? categoria(g.categoria).texto}</b>
                        <span>{fechaCorta(g.fecha)} · {categoria(g.categoria).texto} · {g.medio}</span>
                      </span>
                      <span className="row-end"><b className="sale">{plata(g.montoCent)}</b></span>
                    </div>
                  ))}
                </div>
              </>
            )}
          <button type="button" className="btn ghost"
            onClick={() => bajar('gastos', planillaDeGastos(gastos))}>
            <Icono id="i-up" /> Bajar a Excel
          </button>
          {pie}
        </div>
      );
    }

    if (abierto === 'cobrar') {
      return (
        <div className="view">
          {volver}
          <div className="section-h"><h2>Saldos a cobrar</h2><span className="hint">a hoy</span></div>
          <Alerta tipo="ok" icono="i-clock" titulo="Esto no depende del período"
            texto="Un saldo es plata que está en la calle hoy, no algo que pasó en un mes, así que no cambia al cambiar de período. Acá se mira y se baja a Excel; para cobrar, la pantalla es Saldo." />
          {deudas.length === 0
            ? <Alerta tipo="ok" icono="i-check" titulo="Ningún comercio tiene saldo" texto="Está todo cobrado." />
            : (
              <div className="lista">
                {deudas.map((d) => (
                  <div className="row" key={d.clienteId}>
                    <span className="row-main">
                      <b>{d.nombre}</b>
                      <span>{d.dias === null ? 'sin fecha' : d.dias === 0 ? 'de hoy' : `hace ${d.dias} días`}</span>
                    </span>
                    <span className="row-end"><b>{plata(d.saldoCent)}</b></span>
                  </div>
                ))}
              </div>
            )}
          <button type="button" className="btn ghost"
            onClick={() => bajar('por-cobrar', planillaPorCobrar(deudas))}>
            <Icono id="i-up" /> Bajar a Excel
          </button>
          {pie}
        </div>
      );
    }

    return (
      <div className="view">
        {volver}
        <div className="section-h"><h2>Valorización de stock</h2><span className="hint">a hoy</span></div>
        <div className="kpi">
          <div><b>{plata(stock.totalCent)}</b><span>en mercadería</span></div>
          <div><b>{stock.unidades}</b><span>unidades</span></div>
        </div>
        {stock.sinCosto > 0 && (
          <Alerta tipo="warn" icono="i-alert"
            titulo={`${stock.sinCosto} ${stock.sinCosto === 1 ? 'producto no suma' : 'productos no suman'}`}
            texto="Tienen stock pero no tienen costo cargado, así que no entran en el total. Se arregla cargando la entrada de esa mercadería." />
        )}
        {stock.filas.length === 0
          ? <Alerta tipo="ok" icono="i-box" titulo="No hay stock cargado"
              texto="Cuando entres mercadería, acá vas a ver cuánta plata tenés parada." />
          : (
            <div className="lista">
              {stock.filas.map((f) => (
                <div className={`row ${f.stock < 0 ? 'anulada' : ''}`} key={f.productoId}>
                  <span className="row-main">
                    <b><Codigo valor={f.codigo} />{f.nombre}</b>
                    <span>
                      {f.stock} u.
                      {f.costoCent === null ? ' · sin costo cargado' : ` × ${plata(f.costoCent)}`}
                    </span>
                  </span>
                  <span className="row-end">
                    <b>{f.valorCent === null ? '—' : plata(f.valorCent)}</b>
                  </span>
                </div>
              ))}
            </div>
          )}
        <button type="button" className="btn ghost"
          onClick={() => bajar('stock', planillaDeStock(stock.filas))}>
          <Icono id="i-up" /> Bajar a Excel
        </button>
        {pie}
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // El resumen
  // -------------------------------------------------------------------------
  const tarjetas: { id: ReporteId; titulo: string; monto: string; pie: string; icono: string }[] = [
    {
      id: 'caja', titulo: 'Flujo de caja', icono: 'i-cash',
      monto: plata(c.netoCent),
      pie: `${movimientos.length} ${movimientos.length === 1 ? 'movimiento' : 'movimientos'}`,
    },
    {
      id: 'productos', titulo: 'Ventas por producto', icono: 'i-box',
      monto: plata(res.brutaCent),
      pie: `${productos.length} ${productos.length === 1 ? 'producto' : 'productos'}`,
    },
    {
      id: 'gastos', titulo: 'Gastos operativos', icono: 'i-fuel',
      monto: plata(res.gastosCent),
      pie: `${gastos.length} ${gastos.length === 1 ? 'gasto' : 'gastos'}`,
    },
    {
      id: 'cobrar', titulo: 'Saldos a cobrar', icono: 'i-wallet',
      monto: plata(deudas.reduce((a, d) => a + d.saldoCent, 0)),
      pie: 'a hoy',
    },
    {
      id: 'stock', titulo: 'Stock valorizado', icono: 'i-store',
      monto: plata(stock.totalCent),
      pie: 'a hoy',
    },
  ];

  const maxSemana = Math.max(...semana.map((d) => d.ventaCent), 1);

  return (
    <div className="view">
      <div className="chips periodo">
        {PERIODOS.map((p) => (
          <button key={p.id} type="button" className={`chip ${p.id === periodo ? 'on' : ''}`}
            aria-pressed={p.id === periodo} onClick={() => setPeriodo(p.id)}>
            {p.texto}
          </button>
        ))}
      </div>

      {periodo === 'personalizado' && (
        <div className="card rango-mano">
          <label className="campo">
            <span>Desde</span>
            <input type="date" value={desde} max={hasta}
              onChange={(ev: ChangeEvent<HTMLInputElement>) => setDesde(ev.target.value)} />
          </label>
          <label className="campo">
            <span>Hasta</span>
            <input type="date" value={hasta} min={desde}
              onChange={(ev: ChangeEvent<HTMLInputElement>) => setHasta(ev.target.value)} />
          </label>
        </div>
      )}

      <div className="hero-n" {...tour('ganancia')}>
        <span>Te quedó {v.titulo}</span>
        <b>{plata(res.netaCent)}</b>
        <em>después de la mercadería y de los gastos</em>
      </div>

      {!hayVentas && (
        <Alerta tipo="ok" icono="i-chart" titulo="Todavía no hay ventas en este período"
          texto="Estos números se llenan solos con cada venta que cargues. No hay nada que configurar." />
      )}

      {/* ------------------------------------------------------------------
        * La caja. Va ANTES del cuadro de resultados porque es la pregunta que
        * se hace todos los días —"¿cuánta plata me quedó?"— mientras que el
        * resultado es la que se hace a fin de mes.
        * ---------------------------------------------------------------- */}
      <div className="card caja">
        <div className="section-h" style={{ margin: 0 }}>
          <h2>La caja</h2><span className="hint">plata que se movió</span>
        </div>
        <div className="kpi" style={{ marginTop: 12 }}>
          <div><b className="entra">{plata(c.entroCent)}</b><span>entró</span></div>
          <div><b className="sale">{plata(c.salioCent)}</b><span>salió</span></div>
        </div>
        <div className={`neto ${c.netoCent < 0 ? 'rojo' : ''}`}>
          <span>Quedó</span><b>{plata(c.netoCent)}</b>
        </div>
      </div>

      {sinPagar.cuantas > 0 && (
        <Alerta tipo="warn" icono="i-alert" titulo="Falta contar lo que le debés a proveedores"
          texto={`Hay ${sinPagar.cuantas} ${sinPagar.cuantas === 1 ? 'compra' : 'compras'} en cuenta por ${plata(sinPagar.totalCent)} en este período. No salen de la caja porque todavía no las pagaste, y la app todavía no registra pagos a proveedores: cuando los pagues, esa plata no va a figurar. Avisame y lo agregamos.`} />
      )}

      {/* ------------------------------------------------------------------
        * El cuadro de resultados. Cinco renglones y en este orden, porque es
        * una resta que se lee de arriba abajo: si se reordenan, deja de
        * explicarse solo.
        * ---------------------------------------------------------------- */}
      <div className="card resultado">
        <div className="section-h" style={{ margin: 0 }}>
          <h2>Cómo te fue</h2><span className="hint">la ganancia del negocio</span>
        </div>
        <dl>
          <div><dt>Vendiste</dt><dd>{plata(res.ventasCent)}</dd></div>
          <div className="resta"><dt>Te costó la mercadería</dt><dd>− {plata(res.costoCent)}</dd></div>
          <div className="sub"><dt>Ganancia bruta</dt><dd>{plata(res.brutaCent)}</dd></div>
          <div className="resta"><dt>Gastos del negocio</dt><dd>− {plata(res.gastosCent)}</dd></div>
          <div className="total"><dt>Te quedó</dt><dd>{plata(res.netaCent)}</dd></div>
        </dl>
        {res.ventasCent > 0 && (
          <p className="margenes">
            De cada $100 que vendés te quedan <b>{porcentaje(res.margenNeto)}</b> limpios
            {' '}(antes de los gastos, {porcentaje(res.margenBruto)}).
          </p>
        )}
      </div>

      <div className="section-h"><h2>Para mirar de cerca</h2><span className="hint">se bajan a Excel</span></div>
      <div className="reportes" {...tour('reportes')}>
        {tarjetas.map((t) => (
          <button key={t.id} type="button" className="rep" onClick={() => setAbierto(t.id)}>
            <span className="rep-ico"><Icono id={t.icono} /></span>
            <span className="rep-txt">
              <b>{t.titulo}</b>
              <em>{t.monto}</em>
              <span>{t.pie}</span>
            </span>
            <Icono id="i-arrow" />
          </button>
        ))}
      </div>

      <div className="card">
        <div className="section-h" style={{ margin: 0 }}>
          <h2>Los últimos 7 días</h2><span className="hint">no depende del período</span>
        </div>
        <div className="chart">
          {semana.map((d) => {
            const destacado = d.esHoy || d.ventaCent === maxSemana;
            return (
              <div key={d.diaIso}
                className={`cbar ${d.esHoy ? 'today' : ''} ${d.ventaCent === 0 ? 'zero' : destacado ? '' : 'dim'}`}
                title={`${d.etiqueta}: ${d.ventaCent ? plata(d.ventaCent) : 'no saliste'}`}>
                {destacado && d.ventaCent > 0 && <b>{plataCorta(d.ventaCent)}</b>}
                <i style={{ height: `${Math.max(3, (d.ventaCent / maxSemana) * 100)}%` }} />
                <em>{d.etiqueta}</em>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
