-- La evaluación se asigna desde el CRM después del pago: la inscripción nace sin jornada.
alter table public.postulaciones drop constraint if exists postulaciones_jornada_tipo_check;
alter table public.postulaciones add constraint postulaciones_jornada_tipo_check
  check (jornada_tipo in ('jornadas', 'sin-evaluacion', 'inicio-diferido', 'horario-equipo', 'por-asignar'));

-- Horario que ve la familia (texto libre, p. ej. «Viernes 4 de diciembre, 18:00 a 20:00») y registro del envío del correo.
alter table public.postulaciones add column if not exists evaluacion_horario text;
alter table public.postulaciones add column if not exists evaluacion_enviada_en timestamptz;
alter table public.postulaciones add column if not exists evaluacion_enviada_por uuid references auth.users (id);
