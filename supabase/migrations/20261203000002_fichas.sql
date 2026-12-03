-- Ficha de inscripción definitiva (etapa B).
-- Las respuestas incluyen datos de salud de menores: solo las administradoras pueden leerlas
-- (RLS) y solo las funciones de servidor, con la clave de servicio, pueden escribirlas.
-- El enlace de la familia no se guarda: se firma con HMAC en el servidor (ver src/lib/servidor/ficha.ts).
create table if not exists public.fichas (
  postulacion_id uuid primary key references public.postulaciones (id) on delete cascade,
  datos jsonb not null default '{}'::jsonb,
  completada_en timestamptz,
  enlace_enviado_en timestamptz,
  enlace_enviado_canal text check (enlace_enviado_canal in ('correo', 'whatsapp', 'enlace')),
  enlace_enviado_por uuid,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

alter table public.fichas enable row level security;

create policy fichas_lectura_admin on public.fichas
  for select to authenticated
  using (public.es_admin());

revoke all on public.fichas from anon, authenticated;
grant select on public.fichas to authenticated;
