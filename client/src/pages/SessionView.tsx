import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { useNavigate, useParams } from "react-router";
import * as signalr from "@microsoft/signalr";
import { API_BASE, validateDisplayName } from "../config";
import { useUserStore } from "../stores/useUserStore";
import { useSessionStore } from "../stores/useSessionStore";
import { useBundleStore } from "../stores/useBundleStore";
import MapCanvas, { type PingMarker } from "../components/MapCanvas";
import MapToolbar, { type MapTool } from "../components/MapToolbar";
import RollLog from "../components/RollLog";
import CharacterSheet from "../components/CharacterSheet";
import type { Token } from "../interfaces/Token";
import type { ChatMessage } from "../interfaces/ChatMessage";
import type { Character, CharacterUpdate } from "../interfaces/Character";

export default function SessionView() {
  const { code } = useParams();
  const navigate = useNavigate();
  const connectionRef = useRef<signalr.HubConnection | null>(null);

  const gmToken = useUserStore((s) => (code ? s.gmTokens[code] : undefined)) ?? null;
  const displayName = useUserStore((s) => s.displayName);
  const setDisplayName = useUserStore((s) => s.setDisplayName)

  // Players
  const setPlayers = useSessionStore((s) => s.setPlayers);
  const players = useSessionStore((s) => s.players);

  // Tokens
  const setTokens = useSessionStore((s) => s.setTokens);
  const upsertToken = useSessionStore((s) => s.upsertToken);
  const removeToken = useSessionStore((s) => s.removeToken);
  const tokens = useSessionStore((s) => s.tokens);

  // Chat log
  const setMessages = useSessionStore((s) => s.setMessages);
  const appendMessage = useSessionStore((s) => s.appendMessage);

  // Characters
  const setCharacters = useSessionStore((s) => s.setCharacters);
  const upsertCharacter = useSessionStore((s) => s.upsertCharacter);
  const removeCharacter = useSessionStore((s) => s.removeCharacter);
  const characters = useSessionStore((s) => s.characters);

  // Bundles
  const loadWeapons = useBundleStore((s) => s.loadWeapons);

  const reset = useSessionStore((s) => s.reset);

  const [checking, setChecking] = useState(true);
  const [hydrating, setHydrating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Initialise from the persisted name
  const [isValidDisplayName, setIsValidDisplayName] = useState(() => Boolean(useUserStore.getState().displayName));
  const [selectedCharacterId, setSelectedCharacterId] = useState<number | null>(null);
  const [newCharacterName, setNewCharacterName] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [connectionStatus, setConnectionStatus] = useState<"connecting" | "connected" | "reconnecting" | "disconnected">("connecting");
  const [mapTool, setMapTool] = useState<MapTool>("pointer");
  const [gridVisible, setGridVisible] = useState(true);
  const [pings, setPings] = useState<PingMarker[]>([]);
  const pingIdRef = useRef(0);
  // "" = generic token
  const [newTokenCharacter, setNewTokenCharacter] = useState<string>("");

  const hydrate = useCallback(async () => {
    if (!code) return;
    setHydrating(true);
    try {
      const [tokensRes, logRes, charactersRes] = await Promise.all([
        fetch(`${API_BASE}/api/sessions/${code}/tokens`),
        fetch(`${API_BASE}/api/sessions/${code}/log`),
        fetch(`${API_BASE}/api/sessions/${code}/characters`),
      ]);

      if (tokensRes.ok) setTokens((await tokensRes.json()) as Token[]);
      if (logRes.ok) setMessages((await logRes.json()) as ChatMessage[]);
      if (charactersRes.ok) setCharacters((await charactersRes.json()) as Character[]);
    } finally {
      setHydrating(false);
    }
  }, [code, setTokens, setMessages, setCharacters]);

  useEffect(() => {
      async function validateSession() {
        try {
          const res = await fetch(`${API_BASE}/api/sessions/${code}`);

          if (!res.ok) {
            alert("Session is invalid or does not exist.");
            navigate("/")
            return;
          }

          setChecking(false);
        } catch {
          alert("Couldn't reach the server.");
          navigate("/")
          return;
        }

        await hydrate();
        loadWeapons();
    }
    validateSession();
  }, [code, navigate, hydrate, loadWeapons])


  // SignalR effect
  useEffect(() => {
    if (checking || !displayName) return;

    const connection = new signalr.HubConnectionBuilder()
      .withUrl(`${API_BASE}/hubs/session`)
      .withAutomaticReconnect()
      .build();

    connectionRef.current = connection;

    connection.on("PlayersChanged", (names: string[]) => setPlayers(names));
    connection.on("TokenPlaced", (t: Token) => upsertToken(t));
    connection.on("TokenMoved", (t: Token) => upsertToken(t));
    connection.on("TokenRemoved", (id: number) => removeToken(id));
    connection.on("RollResultPosted", (m: ChatMessage) => appendMessage(m));
    connection.on("ChatMessagePosted", (m: ChatMessage) => appendMessage(m));
    connection.on("CharacterCreated", (c: Character) => upsertCharacter(c));
    connection.on("CharacterUpdated", (c: Character) => upsertCharacter(c));
    connection.on("CharacterRemoved", (id: number) => removeCharacter(id));
    connection.on("Pinged", (p: { senderName: string; x: number; y: number }) => {
      const id = ++pingIdRef.current;
      setPings((prev) => [...prev, { id, ...p }]);
      // Transient marker drop it after 2s so the map doesn't accumulate pings.
      setTimeout(() => setPings((prev) => prev.filter((m) => m.id !== id)), 2000);
    });
    connection.on("SessionEnded", () => {
      alert("The GM has ended this session.");
      navigate("/");
    });

    connection.onreconnecting(() => setConnectionStatus("reconnecting"));

    // On reconnect the group membership is lost, so re-join. We also re-fetch the
    // session's state because any broadcasts that landed during the outage are gone.
    connection.onreconnected(async () => {
      try {
        await connection.invoke("JoinSession", code, displayName, gmToken);
        await hydrate();
        setConnectionStatus("connected");
      } catch (err) {
        console.error("Rejoin failed:", err);
        setConnectionStatus("disconnected");
        setError(err instanceof Error ? err.message : "Could not rejoin session.");
      }
    });

    connection.onclose((err) => {
      setConnectionStatus("disconnected");
      if (err) setError("Connection lost. The session may have ended.");
    });

    // Start SignalR connection
    setConnectionStatus("connecting");
    connection.start()
      .then(() => connection.invoke("JoinSession", code, displayName, gmToken))
      .then(() => setConnectionStatus("connected"))
      .catch(err => {
        console.error("SignalR connection failed: ", err);
        setConnectionStatus("disconnected");
        setError(err instanceof Error ? err.message : "Could not connect to the session.");
      });

    return () => {
      connection.stop();
      reset();
    };
  }, [checking, code, displayName, setPlayers, reset, hydrate, upsertToken, removeToken, appendMessage, upsertCharacter, removeCharacter, gmToken, navigate]);

  async function handleSessionEnd() {
    setError(null);
    setLoading(true);

    try {
      const res = await fetch(`${API_BASE}/api/sessions/${code}/end`, {method: "POST"});

      if (!res.ok) {
        setError("Could not end session.")
        return;
      }

      navigate("/");
    } catch {
      setError("Could not reach the server.")
    } finally {
      setLoading(false);
    }
  }

  async function handleAddToken() {
    const color = "#" + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, "0");
    const characterId = newTokenCharacter ? Number(newTokenCharacter) : null;
    // Label is a fallback; if a character is attached the map renders their name instead.
    const character = characterId !== null ? characters.find((c) => c.characterId === characterId) : null;
    const label = character?.name ?? `Token ${tokens.length + 1}`;
    try {
      await connectionRef.current?.invoke("PlaceToken", 500, 500, label, color, characterId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not place token.");
    }
  }

  async function handleRemoveToken(tokenId: number) {
    try {
      await connectionRef.current?.invoke("RemoveToken", tokenId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove token.");
    }
  }

  const handleTokenMove = useCallback(async (tokenId: number, x: number, y: number) => {
    try {
      await connectionRef.current?.invoke("MoveToken", tokenId, x, y);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not move token.");
    }
  }, []);

  const handlePing = useCallback(async (x: number, y: number) => {
    try {
      await connectionRef.current?.invoke("Ping", x, y);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not ping.");
    }
  }, []);

  const handleRoll = useCallback(async (notation: string, label: string | null) => {
    await connectionRef.current?.invoke("RollDice", notation, label);
  }, []);

  const handleChat = useCallback(async (content: string) => {
    await connectionRef.current?.invoke("PostChatMessage", content);
  }, []);

  const handleSaveCharacter = useCallback(async (characterId: number, patch: CharacterUpdate) => {
    await connectionRef.current?.invoke("UpdateCharacter", characterId, patch);
  }, []);

  const handleRemoveCharacter = useCallback(async (characterId: number) => {
    await connectionRef.current?.invoke("RemoveCharacter", characterId);
  }, []);

  async function handleCreateCharacter(asNpc: boolean) {
    const name = newCharacterName.trim();
    if (!name) return;
    try {
      await connectionRef.current?.invoke("CreateCharacter", name, asNpc);
      setNewCharacterName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create character.");
    }
  }

  const isGm = gmToken !== null;

  // The character the player owns (if any). Also available to GM when selecting their own sheet.
  const ownCharacter = useMemo(
    () => characters.find((c) => c.ownerName === displayName) ?? null,
    [characters, displayName]
  );

  // The currently displayed sheet. Non-GM sees their own; GM sees the one they've picked.
  const selectedCharacter = useMemo(() => {
    if (!isGm) return ownCharacter;
    if (selectedCharacterId === null) return ownCharacter ?? characters[0] ?? null;
    return characters.find((c) => c.characterId === selectedCharacterId) ?? null;
  }, [isGm, selectedCharacterId, characters, ownCharacter]);

  if (!isValidDisplayName) {
    return (
      <div className="min-h-screen bg-neutral-950 flex items-center justify-center px-4">
        <div className="bg-neutral-900 border border-neutral-700 rounded-lg shadow-sm p-6 w-full max-w-sm space-y-4">
          <p className="text-md tracking-tight text-neutral-200 mb-2">Display Name:</p>
          <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={24}
              placeholder="Example Name"
              className="flex-1 w-full border border-neutral-600 bg-neutral-800 rounded-md px-3 py-2 text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              onClick={() => setIsValidDisplayName(true)}
              disabled={!validateDisplayName(displayName)}
              className="bg-blue-600 hover:bg-blue-500 text-white font-medium px-4 py-2 rounded-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
              Join
            </button>
        </div>
      </div>
    );
  }

  if(checking) {
      return (
        <div className="min-h-screen bg-neutral-950 flex items-center justify-center">
          <p className="text-neutral-400">Validating Session...</p>
        </div>
      );
    }

  return (
    <div className="min-h-screen bg-neutral-950 flex flex-row">
      <main className="flex-1 min-w-0 flex flex-col items-center px-4 py-8 relative overflow-x-auto">
        <div className="absolute top-4 left-4 z-10 flex items-center gap-2">
          <ConnectionBadge status={connectionStatus} hydrating={hydrating} />
          {isGm && (
            <button
              onClick={handleSessionEnd}
              disabled={loading}
              className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-2.5 py-0.5 rounded-full cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              End Session
            </button>
          )}
        </div>

        <button
          onClick={() => setSidebarOpen((v) => !v)}
          aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
          className="absolute top-4 right-4 z-10 bg-neutral-800 hover:bg-neutral-700 text-neutral-100 text-sm font-medium px-3 py-1 rounded-md cursor-pointer transition-colors border border-neutral-700"
        >
          {sidebarOpen ? "Hide panel" : "Show panel"}
        </button>

        <h1 className="font-display text-6xl text-neutral-100 mb-2 mt-2">Scribe</h1>
        <p className="text-neutral-400 mb-4 text-center">Session: {code} — Hello, {displayName}</p>

        <div className="flex gap-3 items-start">
          <MapToolbar
            tool={mapTool}
            onToolChange={setMapTool}
            gridVisible={gridVisible}
            onGridToggle={() => setGridVisible((v) => !v)}
          />
          <MapCanvas
            canDrag={isGm}
            onTokenMove={handleTokenMove}
            tool={mapTool}
            gridVisible={gridVisible}
            pings={pings}
            onPing={handlePing}
          />
        </div>

        {error && <p className="text-neutral-100 font-semibold text-sm mt-4">{error}</p>}
      </main>

      {sidebarOpen && (
        <aside className="w-1/3 min-w-70 h-screen sticky top-0 overflow-y-auto border-l border-neutral-800 bg-neutral-950 p-3 space-y-3">
          <section className="bg-neutral-900 border border-neutral-700 rounded-md p-3">
            <h2 className="font-display text-xl text-neutral-100 mb-2">
              Connected ({players.length})
            </h2>
            <ul className="text-neutral-200 text-sm">
              {players.map((name, i) => <li key={`${name}-${i}`}>{name}</li>)}
            </ul>
          </section>

          {isGm && (
            <section className="bg-neutral-900 border border-neutral-700 rounded-md p-3">
              <h2 className="font-display text-xl text-neutral-100 mb-2">Tokens ({tokens.length})</h2>

              <div className="flex gap-2 mb-2 min-w-0">
                <select
                  value={newTokenCharacter}
                  onChange={(e) => setNewTokenCharacter(e.target.value)}
                  className="min-w-0 flex-1 border border-neutral-600 bg-neutral-800 rounded-md px-2 py-1 text-neutral-100 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">Generic token</option>
                  {characters.map((c) => (
                    <option key={c.characterId} value={c.characterId}>
                      {c.name} {c.ownerName === "" ? "(NPC)" : `(${c.ownerName})`}
                    </option>
                  ))}
                </select>
                <button
                  onClick={handleAddToken}
                  className="shrink-0 bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-2 py-1 rounded-md cursor-pointer transition-colors whitespace-nowrap"
                >
                  Add
                </button>
              </div>

              <ul className="space-y-1">
                {tokens.map((t) => {
                  const linked = t.characterId !== null ? characters.find((c) => c.characterId === t.characterId) : null;
                  const downed = linked !== undefined && linked !== null && linked.hitPoints <= 0;
                  return (
                    <li
                      key={t.tokenId}
                      className={"flex items-center gap-2 text-sm " + (downed ? "text-neutral-500" : "text-neutral-200")}
                    >
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: downed ? "#4b4b4b" : t.color }} />
                      <span className={"flex-1 truncate " + (downed ? "line-through" : "")}>
                        {linked?.name ?? t.label}
                      </span>
                      {linked && (
                        <span className="text-xs text-neutral-400 shrink-0">{linked.hitPoints} HP</span>
                      )}
                      <button
                        onClick={() => handleRemoveToken(t.tokenId)}
                        className="text-neutral-400 hover:text-neutral-100 text-xs cursor-pointer underline"
                      >
                        Remove
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section className="bg-neutral-900 border border-neutral-700 rounded-md p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl text-neutral-100">Character</h2>
              {isGm && characters.length > 0 && (
                <select
                  value={selectedCharacter?.characterId ?? ""}
                  onChange={(e) => setSelectedCharacterId(Number(e.target.value))}
                  className="min-w-0 shrink border border-neutral-600 bg-neutral-800 rounded-md px-2 py-1 text-neutral-100 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {characters.map((c) => (
                    <option key={c.characterId} value={c.characterId}>
                      {c.name} {c.ownerName === "" ? "(NPC)" : `(${c.ownerName})`}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {!ownCharacter && !isGm && (
              <div className="flex gap-2">
                <input
                  value={newCharacterName}
                  onChange={(e) => setNewCharacterName(e.target.value)}
                  placeholder="Character name"
                  maxLength={40}
                  className="min-w-0 flex-1 border border-neutral-600 bg-neutral-800 rounded-md px-2 py-1 text-sm text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  onClick={() => handleCreateCharacter(false)}
                  disabled={!newCharacterName.trim()}
                  className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-2 py-1 rounded-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                >
                  Create
                </button>
              </div>
            )}

            {isGm && (
              <div className="flex gap-2">
                <input
                  value={newCharacterName}
                  onChange={(e) => setNewCharacterName(e.target.value)}
                  placeholder="New NPC name"
                  maxLength={40}
                  className="min-w-0 flex-1 border border-neutral-600 bg-neutral-800 rounded-md px-2 py-1 text-sm text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  onClick={() => handleCreateCharacter(true)}
                  disabled={!newCharacterName.trim()}
                  className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-2 py-1 rounded-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                >
                  Add NPC
                </button>
              </div>
            )}

            {selectedCharacter ? (
              <CharacterSheet
                character={selectedCharacter}
                canEdit={isGm || selectedCharacter.ownerName === displayName}
                canRemove={isGm}
                onSave={handleSaveCharacter}
                onRoll={handleRoll}
                onRemove={handleRemoveCharacter}
              />
            ) : (
              <p className="text-neutral-500 text-sm italic">No character selected.</p>
            )}
          </section>

          <RollLog onRoll={handleRoll} onChat={handleChat} />
        </aside>
      )}
    </div>
  );
}

function ConnectionBadge({
  status,
  hydrating,
}: {
  status: "connecting" | "connected" | "reconnecting" | "disconnected";
  hydrating: boolean;
}) {
  const label =
    hydrating && status === "connected"
      ? "Syncing..."
      : status === "connecting"
      ? "Connecting..."
      : status === "reconnecting"
      ? "Reconnecting..."
      : status === "disconnected"
      ? "Disconnected"
      : "Connected";

  const color =
    status === "connected" && !hydrating
      ? "bg-blue-950 text-blue-200 border-blue-800"
      : status === "disconnected"
      ? "bg-neutral-200 text-neutral-900 border-neutral-300"
      : "bg-neutral-800 text-neutral-100 border-neutral-600 animate-pulse";

  return (
    <span className={`inline-flex items-center gap-1.5 border rounded-full px-2.5 py-0.5 text-xs font-medium ${color}`}>
      <span className="w-2 h-2 rounded-full bg-current opacity-70" />
      {label}
    </span>
  );
}
