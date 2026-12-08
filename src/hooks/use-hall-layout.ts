import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { DEFAULT_HALL_CONFIG, HallConfig, normaliseConfig } from "@/lib/hall-layout";

// Every screen that shows the floor plan hears about saves made on this page straight
// away, and about saves from other devices through the database's live updates.
const listeners = new Set<(config: HallConfig) => void>();

export async function saveHallLayout(next: HallConfig) {
  const config = normaliseConfig(next);
  const { error } = await supabase.from("hall_layout").upsert({ id: "main", config: config as any });
  if (error) throw error;
  listeners.forEach(listener => listener(config));
  return config;
}

/** The floor plan settings and table names, shared by Seating, Floor Plan and Table Layout. */
export function useHallLayout() {
  const [config, setConfig] = useState<HallConfig>(DEFAULT_HALL_CONFIG);
  const [loading, setLoading] = useState(true);
  const channelName = useRef(`hall-layout-${Math.random().toString(36).slice(2)}`);

  const refresh = useCallback(async () => {
    const { data } = await supabase.from("hall_layout").select("config").eq("id", "main").maybeSingle();
    setConfig(normaliseConfig(data?.config));
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
    listeners.add(setConfig);
    const channel = supabase
      .channel(channelName.current)
      .on("postgres_changes" as any, { event: "*", schema: "public", table: "hall_layout" }, () => void refresh())
      .subscribe();
    return () => {
      listeners.delete(setConfig);
      supabase.removeChannel(channel);
    };
  }, [refresh]);

  return { config, loading, refresh, save: saveHallLayout };
}
