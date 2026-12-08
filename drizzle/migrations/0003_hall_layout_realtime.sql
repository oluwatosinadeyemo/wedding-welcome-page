-- Broadcast floor plan changes so Seating and Table Layout stay in step across devices.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'hall_layout'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.hall_layout;
  END IF;
END $$;
