-- Pagos con cobros y abonos (acordado el 18 dic 2026).
-- · `conceptos`: catálogo de conceptos de cobro con su monto por defecto (administrador de conceptos).
-- · `cobros`: lo que debe cada atleta (se crean desde el desglose de la preinscripción y se pueden editar).
-- · `pagos`: se registra monto, fecha y medio; opcionalmente se asigna a un cobro (`cobro_id`).
--   Sin asignación es un abono y se aplica a los cobros en orden (lo calcula el CRM).
-- Solo agrega tablas y columnas: no cambia ni borra datos existentes.

create table if not exists public.conceptos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique check (length(trim(nombre)) between 1 and 80),
  monto_defecto integer check (monto_defecto is null or monto_defecto >= 0),
  orden integer not null default 100,
  activo boolean not null default true,
  creado_en timestamptz not null default now()
);

alter table public.conceptos enable row level security;
create policy "conceptos: gestión de administradores" on public.conceptos for all to authenticated
  using (public.es_admin()) with check (public.es_admin());
revoke all on public.conceptos from anon;

create table if not exists public.cobros (
  id uuid primary key default gen_random_uuid(),
  postulacion_id uuid not null references public.postulaciones (id) on delete cascade,
  concepto text not null check (length(trim(concepto)) between 1 and 80),
  monto integer not null check (monto >= 0),
  orden integer not null default 0,
  creado_por uuid references auth.users (id),
  creado_en timestamptz not null default now()
);

create index if not exists cobros_postulacion_idx on public.cobros (postulacion_id, orden);
alter table public.cobros enable row level security;
create policy "cobros: gestión de administradores" on public.cobros for all to authenticated
  using (public.es_admin()) with check (public.es_admin());
revoke all on public.cobros from anon;

alter table public.pagos add column if not exists fecha date not null default ((now() at time zone 'America/Santiago')::date);
alter table public.pagos add column if not exists medio text not null default 'transferencia' check (medio in ('transferencia', 'efectivo', 'otro'));
alter table public.pagos add column if not exists cobro_id uuid references public.cobros (id) on delete set null;
alter table public.pagos add column if not exists nota text check (nota is null or length(nota) <= 300);

-- Catálogo inicial, con los valores del informativo 2027 (docs/contenido/huracan-2027.json).
-- La mensualidad depende del equipo: sin monto por defecto.
insert into public.conceptos (nombre, monto_defecto, orden) values
  ('Inscripción', 15000, 10),
  ('Mensualidad', null, 20),
  ('Vestimenta de entrenamiento · cuota 1', 25000, 30),
  ('Vestimenta de entrenamiento · cuota 2', 25000, 31),
  ('Cinta de entrenamiento', 10000, 40),
  ('Polera institucional · cuota 1', 14000, 50),
  ('Polera institucional · cuota 2', 14000, 51),
  ('Uniforme de competencia · cuota 1', 95000, 60),
  ('Uniforme de competencia · cuota 2', 95000, 61),
  ('Accesorio de cabello de competencia', 16500, 70),
  ('Música de competencia', 45000, 80),
  ('Pack competencias circuito nacional · cuota', 50000, 90)
on conflict (nombre) do nothing;
