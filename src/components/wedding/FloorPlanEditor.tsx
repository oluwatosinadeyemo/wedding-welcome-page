import { useEffect, useMemo, useState } from "react";
import { Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import type { SeatingGuest } from "@/hooks/use-seating-guests";
import { buildSlots, HallConfig, normaliseConfig, Slot } from "@/lib/hall-layout";
import { useHallLayout } from "@/hooks/use-hall-layout";
import { renameTable, tableKey } from "@/lib/table-names";
import FloorPlanSvg, { readFloorPlanTheme } from "./FloorPlanSvg";
import DownloadPlanButton from "./DownloadPlanButton";

interface Props {
  guests: SeatingGuest[];
  onGuestsChanged: () => void;
}

export default function FloorPlanEditor({ guests, onGuestsChanged }: Props) {
  // The saved plan is shared with Seating and Table Layout; `config` is this screen's draft
  // of the chair settings, which follows the saved plan until you start changing it.
  const { config: saved, loading, save: saveHallLayout } = useHallLayout();
  const [config, setConfig] = useState<HallConfig>(saved);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [editing, setEditing] = useState<Slot | null>(null);
  const [tagInput, setTagInput] = useState("");
  const { toast } = useToast();
  const theme = useMemo(() => readFloorPlanTheme(), []);

  useEffect(() => { if (!dirty) setConfig(saved); }, [saved, dirty]);

  // Guests grouped by table, matched the same way as every other screen.
  const tableMap = useMemo(() => {
    const map = new Map<string, SeatingGuest[]>();
    for (const g of guests) {
      const key = tableKey(g.table_assignment);
      if (!key) continue;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(g);
    }
    return map;
  }, [guests]);
  const slots = useMemo(() => buildSlots(config), [config]);
  const occupancy = useMemo(() => {
    const o: Record<string, number> = {};
    tableMap.forEach((gs, key) => { o[key] = gs.reduce((s, g) => s + g.seats, 0); });
    return o;
  }, [tableMap]);
  const placed = new Set(slots.map(s => tableKey(s.label)));
  const unplaced = Array.from(new Set(
    guests.map(g => g.table_assignment?.trim()).filter((n): n is string => !!n && !placed.has(tableKey(n)))
  ));

  const update = (patch: Partial<HallConfig>) => { setConfig(c => normaliseConfig({ ...c, ...patch })); setDirty(true); };

  const save = async (next = config) => {
    setSaving(true);
    try {
      await saveHallLayout(next);
    } catch (err: any) {
      setSaving(false);
      toast({ title: "Could not save floor plan", description: err.message, variant: "destructive" });
      return false;
    }
    setSaving(false);
    setDirty(false);
    toast({ title: "Floor plan saved" });
    return true;
  };

  // Same rename as Seating and Table Layout: guests and the plan's name tag change together.
  const applyTag = async () => {
    if (!editing) return;
    const name = tagInput.trim();
    if (!name) return;
    setSaving(true);
    try {
      const next = await renameTable(saved, guests, editing.label, name);
      // Keep any unsaved chair settings, with the new name.
      setConfig(c => normaliseConfig({ ...c, labels: next.labels }));
      onGuestsChanged();
      toast({ title: `${editing.label} is now ${name}` });
      setEditing(null);
    } catch (err: any) {
      toast({ title: "Could not rename the table", description: err.message, variant: "destructive" });
    }
    setSaving(false);
  };

  if (loading) return <div className="py-16 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;

  const guestsAt = editing ? tableMap.get(tableKey(editing.label)) ?? [] : [];
  const num = (label: string, key: keyof HallConfig, min: number, max: number) => (
    <label className="text-xs text-muted-foreground space-y-1">
      <span>{label}</span>
      <Input type="number" min={min} max={max} value={config[key] as number} onChange={e => update({ [key]: Number(e.target.value) } as Partial<HallConfig>)} className="w-24 bg-background/50" />
    </label>
  );

  return (
    <div className="grid lg:grid-cols-[260px_1fr] gap-6">
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3">
          {num("Tables per row", "tablesPerRow", 1, 5)}
          {num("Rows per section", "rowsPerBlock", 1, 6)}
          {num("Chairs per table", "seatsPerTable", 2, 14)}
          {num("Chairs per VIP table", "vipSeats", 2, 16)}
        </div>
        <Button onClick={() => save()} disabled={!dirty || saving} className="w-full">
          {saving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}Save Floor Plan
        </Button>
        <div className="[&>button]:w-full">
          <DownloadPlanButton config={config} slots={slots} occupancy={occupancy} />
        </div>
        <p className="text-xs text-muted-foreground">Tap any table to change its name tag. A guest's table on their access card is found by matching this name tag.</p>
        {unplaced.length > 0 && (
          <div className="text-xs rounded-lg border border-border/50 p-3 space-y-1">
            <p className="font-semibold text-foreground">Seated tables not on the floor plan yet</p>
            <p className="text-muted-foreground">{unplaced.join(", ")}</p>
            <p className="text-muted-foreground">Tap a table on the plan and give it one of these names.</p>
          </div>
        )}
      </div>
      <div className="rounded-xl overflow-hidden border border-border/50 max-w-3xl w-full">
        <div className="[&>svg]:w-full [&>svg]:h-auto">
          <FloorPlanSvg config={config} slots={slots} colors={theme.colors} serif={theme.serif} sans={theme.sans} occupancy={occupancy}
            onSelect={s => { setEditing(s); setTagInput(s.label); }} />
        </div>
      </div>

      <Dialog open={!!editing} onOpenChange={o => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle className="font-serif">{editing?.kind === "vip" ? "VIP long table" : "Round table"} · {editing?.seats} chairs</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <label className="block text-xs text-muted-foreground space-y-1">
              <span>Name tag</span>
              <Input value={tagInput} maxLength={40} onChange={e => setTagInput(e.target.value)} onKeyDown={e => e.key === "Enter" && applyTag()} autoFocus />
            </label>
            {unplaced.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {unplaced.map(n => (
                  <button key={n} onClick={() => setTagInput(n)} className={`text-xs px-2.5 py-1 rounded-full border ${tagInput === n ? "border-primary text-primary" : "border-border/50 text-muted-foreground"}`}>{n}</button>
                ))}
              </div>
            )}
            <div>
              <p className="text-xs font-semibold text-foreground mb-1">Seated here ({guestsAt.reduce((s, g) => s + g.seats, 0)}/{editing?.seats})</p>
              {guestsAt.length === 0 ? <p className="text-xs text-muted-foreground italic">Nobody yet — assign guests to “{editing?.label}” in the List view.</p> : (
                <ul className="text-sm text-muted-foreground max-h-40 overflow-y-auto">
                  {guestsAt.map(g => <li key={g.id}>{g.full_name}{g.seats > 1 ? ` (+${g.seats - 1})` : ""}</li>)}
                </ul>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={applyTag} disabled={!tagInput.trim()}>Save Name Tag</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
