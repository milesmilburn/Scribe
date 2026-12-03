import { useEffect, useState } from "react";
import type { Character, CharacterUpdate } from "../interfaces/Character";
import { useBundleStore } from "../stores/useBundleStore";

type SaveHandler = (characterId: number, patch: CharacterUpdate) => Promise<void>;
type RollHandler = (notation: string, label: string | null) => Promise<void>;
type RemoveHandler = (characterId: number) => Promise<void>;

interface Props {
  character: Character;
  canEdit: boolean;
  canRemove: boolean;
  onSave: SaveHandler;
  onRoll: RollHandler;
  onRemove?: RemoveHandler;
}

const abilityKeys = [
  "strength",
  "dexterity",
  "constitution",
  "intelligence",
  "wisdom",
  "charisma",
] as const;

const abilityShort: Record<(typeof abilityKeys)[number], string> = {
  strength: "STR",
  dexterity: "DEX",
  constitution: "CON",
  intelligence: "INT",
  wisdom: "WIS",
  charisma: "CHA",
};

function modifier(score: number) {
  return Math.floor((score - 10) / 2);
}

function formatMod(score: number) {
  const m = modifier(score);
  return m >= 0 ? `+${m}` : `${m}`;
}

export default function CharacterSheet({ character, canEdit, canRemove, onSave, onRoll, onRemove }: Props) {
  const weapons = useBundleStore((s) => s.weapons);

  const [mode, setMode] = useState<"view" | "edit">("view");
  const [draft, setDraft] = useState<Character>(character);
  const [error, setError] = useState<string | null>(null);
  const [addingWeaponIdx, setAddingWeaponIdx] = useState<string>("");

  // When not actively editing, mirror upstream changes into the draft so the next edit
  // starts from the current server state. Pausing while `mode === "edit"` prevents a
  // concurrent broadcast from clobbering unsaved input.
  useEffect(() => {
    if (mode === "view") setDraft(character);
  }, [character, mode]);

  async function handleSave() {
    setError(null);
    const patch: CharacterUpdate = {
      name: draft.name,
      hitPoints: draft.hitPoints,
      armorClass: draft.armorClass,
      strength: draft.strength,
      dexterity: draft.dexterity,
      constitution: draft.constitution,
      intelligence: draft.intelligence,
      wisdom: draft.wisdom,
      charisma: draft.charisma,
      classId: draft.classId,
    };
    try {
      await onSave(character.characterId, patch);
      setMode("view");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save character.");
    }
  }

  async function handleAbilityRoll(ability: (typeof abilityKeys)[number]) {
    const mod = modifier(character[ability]);
    const sign = mod >= 0 ? "+" : "-";
    try {
      await onRoll(`1d20${sign}${Math.abs(mod)}`, `${character.name} ${abilityShort[ability]} check`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not roll dice.");
    }
  }

  async function handleWeaponDamageRoll(weaponIndex: number) {
    const weapon = weapons[weaponIndex];
    if (!weapon) return;
    try {
      await onRoll(weapon.damage, `${character.name} ${weapon.name} damage`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not roll dice.");
    }
  }

  async function handleAddWeapon() {
    if (!addingWeaponIdx) return;
    const idx = Number(addingWeaponIdx);
    if (Number.isNaN(idx)) return;
    try {
      await onSave(character.characterId, {
        inventoryIds: [...character.inventoryIds, idx],
      });
      setAddingWeaponIdx("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add weapon.");
    }
  }

  async function handleRemoveWeapon(index: number) {
    const next = character.inventoryIds.filter((_, i) => i !== index);
    try {
      await onSave(character.characterId, { inventoryIds: next });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove weapon.");
    }
  }

  async function handleRemoveCharacter() {
    if (!onRemove) return;
    try {
      await onRemove(character.characterId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove character.");
    }
  }

  const isNpc = character.ownerName === "";

  return (
    <div className="bg-neutral-800 border border-neutral-700 rounded-lg shadow-sm p-4 w-full min-w-0">
      <div className="flex items-start justify-between mb-3 gap-2">
        <div className="min-w-0 flex-1">
          {mode === "edit" ? (
            <input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              maxLength={40}
              className="w-full min-w-0 border border-neutral-600 bg-neutral-900 rounded-md px-2 py-1 text-neutral-100 text-lg font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          ) : (
            <h2 className="font-display text-2xl text-neutral-100 truncate">{character.name}</h2>
          )}
          <p className="text-xs text-neutral-400">
            {isNpc ? "NPC" : `Owned by ${character.ownerName}`}
          </p>
        </div>

        <div className="flex gap-2 shrink-0">
          {canEdit && mode === "view" && (
            <button
              onClick={() => setMode("edit")}
              className="bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium px-3 py-1 rounded-md cursor-pointer transition-colors"
            >
              Edit
            </button>
          )}
          {canEdit && mode === "edit" && (
            <>
              <button
                onClick={handleSave}
                className="bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium px-3 py-1 rounded-md cursor-pointer transition-colors"
              >
                Save
              </button>
              <button
                onClick={() => {
                  setDraft(character);
                  setMode("view");
                }}
                className="border border-neutral-600 text-neutral-200 text-sm font-medium px-3 py-1 rounded-md cursor-pointer hover:bg-neutral-700 transition-colors"
              >
                Cancel
              </button>
            </>
          )}
          {canRemove && onRemove && mode === "view" && (
            <button
              onClick={handleRemoveCharacter}
              className="text-neutral-400 hover:text-neutral-100 text-sm cursor-pointer underline"
            >
              Remove
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 mb-4">
        <StatField
          label="HP"
          value={mode === "edit" ? draft.hitPoints : character.hitPoints}
          editing={mode === "edit"}
          onChange={(v) => setDraft({ ...draft, hitPoints: v })}
        />
        <StatField
          label="AC"
          value={mode === "edit" ? draft.armorClass : character.armorClass}
          editing={mode === "edit"}
          onChange={(v) => setDraft({ ...draft, armorClass: v })}
        />
      </div>

      <div className="grid grid-cols-3 gap-2 mb-4">
        {abilityKeys.map((key) => (
          <div key={key} className="border border-neutral-700 rounded-md p-2 text-center">
            <p className="text-xs text-neutral-400 font-semibold">{abilityShort[key]}</p>
            {mode === "edit" ? (
              <input
                type="number"
                value={draft[key]}
                onChange={(e) => setDraft({ ...draft, [key]: Number(e.target.value) })}
                className="w-full text-center border border-neutral-600 bg-neutral-900 rounded-md px-1 py-0.5 text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            ) : (
              <>
                <p className="text-lg font-semibold text-neutral-100">{character[key]}</p>
                <button
                  onClick={() => handleAbilityRoll(key)}
                  className="text-xs text-neutral-400 hover:text-neutral-100 cursor-pointer"
                >
                  Roll {formatMod(character[key])}
                </button>
              </>
            )}
          </div>
        ))}
      </div>

      <div>
        <h3 className="font-display text-lg text-neutral-100 mb-2">Inventory</h3>
        {character.inventoryIds.length === 0 && (
          <p className="text-neutral-500 text-sm italic mb-2">No items.</p>
        )}
        <ul className="space-y-1 mb-2">
          {character.inventoryIds.map((weaponKey, i) => {
            const weapon = weapons[weaponKey];
            return (
              <li key={i} className="flex items-center gap-2 text-neutral-200 text-sm">
                <span className="flex-1 min-w-0 truncate">
                  {weapon ? `${weapon.name} (${weapon.damage} ${weapon.damageType})` : `Unknown item #${weaponKey}`}
                </span>
                {weapon && (
                  <button
                    onClick={() => handleWeaponDamageRoll(weaponKey)}
                    className="text-xs text-neutral-400 hover:text-neutral-100 cursor-pointer"
                  >
                    Roll damage
                  </button>
                )}
                {canEdit && (
                  <button
                    onClick={() => handleRemoveWeapon(i)}
                    className="text-neutral-400 hover:text-neutral-100 text-xs cursor-pointer underline"
                  >
                    Remove
                  </button>
                )}
              </li>
            );
          })}
        </ul>

        {canEdit && weapons.length > 0 && (
          <div className="flex gap-2 min-w-0">
            <select
              value={addingWeaponIdx}
              onChange={(e) => setAddingWeaponIdx(e.target.value)}
              className="flex-1 min-w-0 border border-neutral-600 bg-neutral-900 rounded-md px-2 py-1 text-neutral-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Add a weapon...</option>
              {weapons.map((w, i) => (
                <option key={w.id} value={i}>
                  {w.name} ({w.damage} {w.damageType})
                </option>
              ))}
            </select>
            <button
              onClick={handleAddWeapon}
              disabled={!addingWeaponIdx}
              className="bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium px-3 py-1 rounded-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              Add
            </button>
          </div>
        )}
      </div>

      {error && <p className="text-neutral-100 font-semibold text-sm mt-2">{error}</p>}
    </div>
  );
}

function StatField({
  label,
  value,
  editing,
  onChange,
}: {
  label: string;
  value: number;
  editing: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <div className="border border-neutral-700 rounded-md p-2 text-center">
      <p className="text-xs text-neutral-400 font-semibold">{label}</p>
      {editing ? (
        <input
          type="number"
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-full text-center border border-neutral-600 bg-neutral-900 rounded-md px-1 py-0.5 text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      ) : (
        <p className="text-lg font-semibold text-neutral-100">{value}</p>
      )}
    </div>
  );
}
