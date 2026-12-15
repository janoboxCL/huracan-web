-- Flujo simplificado de inscripción (acordado con el head coach el 11 dic 2026).
-- · `primer_entrenamiento`: fecha en que la atleta se presenta a su primera clase (opcional).
-- · `historial_equipo`: cada cambio de `equipo_asignado` queda registrado por un trigger,
--   sin depender de que el navegador lo anote.
-- Solo agrega columnas y una tabla: no cambia ni borra datos existentes.

alter table public.postulaciones add column if not exists primer_entrenamiento date;

create table if not exists public.historial_equipo (
  id bigint generated always as identity primary key,
  postulacion_id uuid not null references public.postulaciones (id) on delete cascade,
  equipo_anterior text,
  equipo_nuevo text,
  cambiado_por uuid references auth.users (id),
  cambiado_en timestamptz not null default now()
);

create index if not exists historial_equipo_postulacion_idx on public.historial_equipo (postulacion_id, cambiado_en desc);

alter table public.historial_equipo enable row level security;

create policy "historial_equipo: lectura de administradores"
  on public.historial_equipo for select
  to authenticated
  using (public.es_admin());

revoke all on public.historial_equipo from anon, authenticated;
grant select on public.historial_equipo to authenticated;

create or replace function public.registrar_cambio_equipo()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.equipo_asignado is distinct from old.equipo_asignado then
    insert into public.historial_equipo (postulacion_id, equipo_anterior, equipo_nuevo, cambiado_por)
    values (new.id, old.equipo_asignado, new.equipo_asignado, auth.uid());
  end if;
  return new;
end;
$$;

revoke all on function public.registrar_cambio_equipo() from public, anon, authenticated;

drop trigger if exists postulaciones_historial_equipo on public.postulaciones;
create trigger postulaciones_historial_equipo
  after update of equipo_asignado on public.postulaciones
  for each row execute function public.registrar_cambio_equipo();
