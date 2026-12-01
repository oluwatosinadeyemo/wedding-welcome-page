import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

interface GuestRow {
  id: string;
  full_name: string;
  party_size: number;
  side: string | null;
  table_assignment: string | null;
  checked_in: boolean;
  rsvps: RsvpEmbed<{ attending: string; number_of_guests: number }>;
}

// rsvps.guest_id is unique, so the API embeds a guest's RSVP as a single object;
// older code expected a list. Accept either so a guest's answer is never missed.
export type RsvpEmbed<T> = T | T[] | null | undefined;
export function firstRsvp<T>(embed: RsvpEmbed<T>): T | null {
  if (Array.isArray(embed)) return embed[0] ?? null;
  return embed ?? null;
}

// A guest as every seating screen sees them: declined guests are left out,
// and chairs come from their latest RSVP rather than the original invite.
export interface SeatingGuest {
  id: string;
  full_name: string;
  side: string | null;
  table_assignment: string | null;
  checked_in: boolean;
  /** The RSVP answer ("yes", "maybe"), or null if they haven't replied. */
  attending: string | null;
  /** Chairs this guest's party needs at their table. */
  seats: number;
}

// Someone who said "yes, 1 guest" after first saying 2 needs one chair, not two.
// guests.party_size only ever grows, so the RSVP count wins whenever there is one.
export function seatsFor(row: Pick<GuestRow, "party_size" | "rsvps">): number {
  const rsvp = firstRsvp(row.rsvps);
  return Math.max(1, rsvp?.number_of_guests ?? row.party_size ?? 1);
}

const toSeatingGuest = (row: GuestRow): SeatingGuest => ({
  id: row.id,
  full_name: row.full_name,
  side: row.side,
  table_assignment: row.table_assignment,
  checked_in: row.checked_in,
  attending: firstRsvp(row.rsvps)?.attending ?? null,
  seats: seatsFor(row),
});

/**
 * Loads the guest list for seating and keeps it live: any change to a guest
 * or an RSVP (from the RSVP tab, the public RSVP form or another device)
 * refreshes the Seating, Floor Plan and Table Layout views.
 */
export function useSeatingGuests() {
  const [guests, setGuests] = useState<SeatingGuest[]>([]);
  const [loading, setLoading] = useState(true);
  const channelName = useRef(`seating-guests-${Math.random().toString(36).slice(2)}`);

  const refresh = useCallback(async () => {
    const { data } = await (supabase.from("guests" as any) as any)
      .select("id, full_name, party_size, side, table_assignment, checked_in, rsvps(attending, number_of_guests)")
      .order("full_name");
    if (data) {
      setGuests((data as GuestRow[]).filter(g => firstRsvp(g.rsvps)?.attending !== "no").map(toSeatingGuest));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
    // One RSVP save touches both tables, so bursts of events become a single reload.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const queue = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 300);
    };
    const channel = supabase
      .channel(channelName.current)
      .on("postgres_changes" as any, { event: "*", schema: "public", table: "guests" }, queue)
      .on("postgres_changes" as any, { event: "*", schema: "public", table: "rsvps" }, queue)
      .subscribe();
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [refresh]);

  return { guests, setGuests, loading, refresh };
}
