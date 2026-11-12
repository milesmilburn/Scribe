import { create } from "zustand";
import { API_BASE } from "../config";
import type { Weapon } from "../interfaces/Weapon";

interface BundleState {
  weapons: Weapon[];
  loaded: boolean;
  loadWeapons: () => Promise<void>;
}

export const useBundleStore = create<BundleState>((set, get) => ({
  weapons: [],
  loaded: false,
  loadWeapons: async () => {
    if (get().loaded) return;

    try {
      const res = await fetch(`${API_BASE}/api/bundles/core/weapons`);
      if (!res.ok) {
        console.error("Failed to load weapons bundle:", res.status);
        return;
      }
      const weapons: Weapon[] = await res.json();
      set({ weapons, loaded: true });
    } catch (err) {
      console.error("Could not reach the bundle endpoint:", err);
    }
  },
}));
