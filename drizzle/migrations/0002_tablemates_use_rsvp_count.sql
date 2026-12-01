-- Tablemates on a guest's pass use the number coming from their latest RSVP,
-- matching the dashboard seating (guests.party_size only ever grows).
CREATE OR REPLACE FUNCTION public.get_guest_seating(p_guest_id uuid)
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_table text;
BEGIN
  SELECT table_assignment INTO v_table FROM public.guests WHERE id = p_guest_id;
  IF v_table IS NULL OR length(trim(v_table)) = 0 THEN
    RETURN json_build_object('table_name', NULL, 'tablemates', '[]'::json);
  END IF;
  RETURN json_build_object(
    'table_name', v_table,
    'tablemates', COALESCE((
      SELECT json_agg(json_build_object('full_name', g.full_name, 'party_size', GREATEST(1, COALESCE(r.number_of_guests, g.party_size))) ORDER BY g.full_name)
      FROM public.guests g LEFT JOIN public.rsvps r ON r.guest_id = g.id
      WHERE g.table_assignment = v_table AND g.id <> p_guest_id AND COALESCE(r.attending, '') <> 'no'
    ), '[]'::json));
END;
$$;
GRANT EXECUTE ON FUNCTION public.get_guest_seating(uuid) TO anon, authenticated;
