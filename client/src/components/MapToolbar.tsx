export type MapTool = "pointer" | "ruler" | "ping";

interface Props {
  tool: MapTool;
  onToolChange: (tool: MapTool) => void;
  gridVisible: boolean;
  onGridToggle: () => void;
}

const TOOLS: { id: MapTool; label: string; hint: string }[] = [
  { id: "pointer", label: "Pointer", hint: "Drag tokens (GM only)" },
  { id: "ruler", label: "Ruler", hint: "Click two points to measure distance" },
  { id: "ping", label: "Ping", hint: "Click to flash a marker everyone can see" },
];

export default function MapToolbar({ tool, onToolChange, gridVisible, onGridToggle }: Props) {
  return (
    <div className="flex flex-col gap-2 p-2 bg-neutral-900 border border-neutral-700 rounded-md">
      {TOOLS.map((t) => {
        const active = t.id === tool;
        return (
          <button
            key={t.id}
            onClick={() => onToolChange(t.id)}
            title={t.hint}
            className={
              "text-xs font-medium px-3 py-1 rounded-md cursor-pointer transition-colors border " +
              (active
                ? "bg-blue-600 text-white border-blue-500"
                : "bg-neutral-800 text-neutral-200 border-neutral-700 hover:bg-neutral-700")
            }
          >
            {t.label}
          </button>
        );
      })}

      <div className="h-px bg-neutral-700 my-1" />

      <button
        onClick={onGridToggle}
        title="Show or hide the grid"
        className={
          "text-xs font-medium px-3 py-1 rounded-md cursor-pointer transition-colors border " +
          (gridVisible
            ? "bg-neutral-800 text-neutral-200 border-neutral-700 hover:bg-neutral-700"
            : "bg-neutral-700 text-neutral-400 border-neutral-600 hover:bg-neutral-600")
        }
      >
        Grid: {gridVisible ? "On" : "Off"}
      </button>
    </div>
  );
}
