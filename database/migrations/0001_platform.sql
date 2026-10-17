-- Infrastructure baseline only; domain/identity tables belong to later stages.
CREATE TABLE public.platform_metadata (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.platform_metadata(key,value) VALUES ('schema', '{"version":1}');
REVOKE ALL ON TABLE public.platform_metadata FROM PUBLIC;
GRANT SELECT ON TABLE public.platform_metadata TO vega_app, vega_worker;
