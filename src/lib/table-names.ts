import { supabase } from "@/integrations/supabase/client";
import type { SeatingGuest } from "@/hooks/use-seating-guests";
import { saveHallLayout } from "@/hooks/use-hall-layout";
import { buildSlots, findSlot, HallConfig, normaliseConfig } from "./hall-layout";

// Table names are matched the same way everywhere: ignoring spaces at the ends and capitals.
export const tableKey = (name: string | null | undefined) => (name ?? "").trim().toLowerCase();

// The name to store for what someone typed: the floor plan's spelling when it matches a plan table.
export function canonicalTableName(typed: string, config: HallConfig) {
  const name = typed.trim();
  return findSlot(buildSlots(config), name)?.label ?? name;
}

// Moves a set of guests (by id, captured beforehand so groups never mix) to a table name.
export async function seatGuests(ids: string[], table: string | null) {
  if (ids.length === 0) return;
  const { error } = await supabase.from("guests").update({ table_assignment: table }).in("id", ids);
  if (error) throw error;
}

export class TableNameTaken extends Error {}

/**
 * Renames a table everywhere at once: the guests seated there and, when the table is on the
 * floor plan, its name tag. Refuses a name another plan table already has. A name only guests
 * use (a table not on the plan yet) is allowed: those guests join this table, placing it.
 */
export async function renameTable(config: HallConfig, guests: SeatingGuest[], from: string, to: string) {
  const name = to.trim();
  // Nothing to do for an empty or unchanged name (a change of capitals still goes through).
  if (!name || name === from.trim()) return config;
  const slots = buildSlots(config);
  const slot = findSlot(slots, from);
  const clash = slots.find(s => s.id !== slot?.id && tableKey(s.label) === tableKey(name));
  if (clash) throw new TableNameTaken(`${clash.label} is already a table on the floor plan`);
  await seatGuests(guests.filter(g => tableKey(g.table_assignment) === tableKey(from)).map(g => g.id), name);
  if (!slot) return config;
  return saveHallLayout(normaliseConfig({ ...config, labels: { ...config.labels, [slot.id]: name } }));
}
