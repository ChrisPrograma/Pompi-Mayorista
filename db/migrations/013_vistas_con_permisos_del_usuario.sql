-- ===========================================================================
-- 013 · Las vistas respetan los permisos de quien las consulta
-- ===========================================================================
--
-- QUE ARREGLA
--
-- Las ocho vistas (v_stock, v_stock_producto, v_precio_vigente, v_costo_ultimo,
-- v_costo_promedio, v_saldo_cliente, v_saldo_proveedor, v_ganancia_venta) se
-- crearon con el comportamiento por defecto de Postgres: corren con los
-- permisos de quien las CREO, no de quien las consulta. Eso saltea la seguridad
-- por fila (004_rls.sql) que protege las tablas.
--
-- Resultado hasta hoy: con solo la clave pública de la app, SIN iniciar sesion,
-- cualquiera podia leer stock, precios, costos, saldos de clientes y ganancia
-- por venta de todos los negocios. Lo detecto la revision del 02/12/2026
-- (aviso "security_definer_view" de Supabase) y se confirmo con una consulta
-- real desde el navegador. Las tablas estaban bien protegidas; las vistas no.
--
-- QUE HACE
--
--   1. `security_invoker = true`: la vista consulta las tablas con los permisos
--      de quien pregunta, asi que rige la misma seguridad por fila que en las
--      tablas. Cada usuario ve solo lo de su negocio.
--   2. Se le quita el acceso a `anon` (sin sesion). `authenticated` lo conserva.
--
-- QUE NO CAMBIA
--
--   - Ninguna tabla, ninguna funcion, ningun dato, ninguna pantalla.
--   - La app no lee estas vistas directamente (lee tablas y llama funciones);
--     solo las usan `registrar_venta` y `registrar_compra` por adentro, y
--     corren como el usuario que ya inicio sesion.
--   - Para un usuario del negocio las vistas devuelven exactamente las mismas
--     filas que antes (se comparo fila por fila el 02/12/2026: 230 / 230 / 230 /
--     215 / 215 / 30 / 4 / 56, antes y despues).
--
-- COMO VOLVER ATRAS
--
--   alter view <nombre> set (security_invoker = false);
--   grant select on <nombre> to anon;
-- ===========================================================================
begin;

alter view public.v_stock            set (security_invoker = true);
alter view public.v_stock_producto   set (security_invoker = true);
alter view public.v_precio_vigente   set (security_invoker = true);
alter view public.v_costo_ultimo     set (security_invoker = true);
alter view public.v_costo_promedio   set (security_invoker = true);
alter view public.v_saldo_cliente    set (security_invoker = true);
alter view public.v_saldo_proveedor  set (security_invoker = true);
alter view public.v_ganancia_venta   set (security_invoker = true);

revoke all on public.v_stock            from anon;
revoke all on public.v_stock_producto   from anon;
revoke all on public.v_precio_vigente   from anon;
revoke all on public.v_costo_ultimo     from anon;
revoke all on public.v_costo_promedio   from anon;
revoke all on public.v_saldo_cliente    from anon;
revoke all on public.v_saldo_proveedor  from anon;
revoke all on public.v_ganancia_venta   from anon;

commit;
