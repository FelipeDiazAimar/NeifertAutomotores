-- Los visitantes (anon) solo pueden leer las columnas públicas de los
-- vehículos y sus fotos. Antes tenían `select` sobre la tabla entera
-- (2026-09-13-unificacion-admin-crm.sql) y, con la clave pública del sitio,
-- podían leer datos internos: dueño y su contacto, patente, precio de canje,
-- notas, quién cargó cada auto, etc. Las políticas RLS siguen decidiendo QUÉ
-- autos se ven; esto decide QUÉ columnas.
--
-- Las columnas son las de COLUMNAS_PUBLICAS en
-- src/crm/services/vehiculosPublico.service.js, más `publicado` (se filtra por
-- ella). Si el sitio público empieza a pedir otra columna, hay que agregarla acá.
-- Los usuarios con sesión (authenticated) no cambian.

revoke select on crm.vehiculos from anon;
grant select (
  id, marca, modelo, version, color, anio, moneda, precio_contado, km,
  combustible, transmision, categoria, es_nuevo, es_nuevo_en, es_0km,
  descripcion, estado, publicado, creado_en, orden_relevancia
) on crm.vehiculos to anon;

revoke select on crm.vehiculo_fotos from anon;
grant select (id, vehiculo_id, orden, url, es_portada) on crm.vehiculo_fotos to anon;
