-- La web pública (sin sesión) ve los vehículos publicados en estado
-- disponible, reservado o vendido. Los vendidos van al catálogo /entregas y
-- los reservados se muestran en Usados / 0 km. "baja" sigue oculto.
drop policy if exists vehiculos_publico_select on crm.vehiculos;
create policy vehiculos_publico_select on crm.vehiculos
  for select to anon
  using (estado in ('disponible', 'reservado', 'vendido') and publicado = true);

drop policy if exists vehiculo_fotos_publico_select on crm.vehiculo_fotos;
create policy vehiculo_fotos_publico_select on crm.vehiculo_fotos
  for select to anon
  using (
    exists (
      select 1 from crm.vehiculos v
      where v.id = vehiculo_id
        and v.estado in ('disponible', 'reservado', 'vendido')
        and v.publicado = true
    )
  );
