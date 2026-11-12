import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { useNavigate, useParams } from "react-router";
import * as signalr from "@microsoft/signalr";
import { API_BASE, validateDisplayName } from "../config";
import { useUserStore } from "../stores/useUserStore";
import { useSessionStore } from "../stores/useSessionStore";
import { useBundleStore } from "../stores/useBundleStore";
import MapCanvas from "../components/MapCanvas";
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
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [isValidDisplayName, setIsValidDisplayName] = useState(false);
  const [selectedCharacterId, setSelectedCharacterId] = useState<number | null>(null);
  const [newCharacterName, setNewCharacterName] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(true);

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

        if(displayName) setIsValidDisplayName(true);

        // Prime the stores with the session's current state before SignalR connects.
        const [tokensRes, logRes, charactersRes] = await Promise.all([
          fetch(`${API_BASE}/api/sessions/${code}/tokens`),
          fetch(`${API_BASE}/api/sessions/${code}/log`),
          fetch(`${API_BASE}/api/sessions/${code}/characters`),
        ]);

        if (tokensRes.ok) setTokens((await tokensRes.json()) as Token[]);
        if (logRes.ok) setMessages((await logRes.json()) as ChatMessage[]);
        if (charactersRes.ok) setCharacters((await charactersRes.json()) as Character[]);

        loadWeapons();
    }
    validateSession();
  }, [code, navigate])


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

    // When a player reconnects, the session sees them as out of a group, so re-init
    connection.onreconnected(() => {
      connection.invoke("JoinSession", code, displayName, gmToken).catch(console.error);
    });

    // Start SignalR connection
    connection.start()
      .then(() => connection.invoke("JoinSession", code, displayName, gmToken))
      .catch(err => console.error("SignalR connection failed: ", err));

    return () => {
      connection.stop();
      reset();
    };
  }, [checking, code, displayName, setPlayers, reset]);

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
    try {
      await connectionRef.current?.invoke("PlaceToken", 500, 500, `Token ${tokens.length + 1}`, color);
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
      <div className="bg-white border border-slate-200 rounded-lg justify-center shadow-sm p-6 mb-6 w-full max-w-sm space-y-4">
        <p className="text-md tracking-tight text-slate-900 mb-2">Display Name:</p>
        <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={24}
            placeholder="Example Name"
            className="flex-1 w-full border border-slate-300 rounded-md px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-500"
          />
          <button
            onClick={() => setIsValidDisplayName(true)}
            disabled={!validateDisplayName(displayName)}
            className="bg-slate-700 hover:bg-slate-800 text-white font-medium px-4 py-2 rounded-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
            Join
          </button>
      </div>
    );
  }

  if(checking) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center">
          <p className="text-slate-600">Validating Session...</p>
        </div>
      );
    }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-row">
      <main className="flex-1 min-w-0 flex flex-col items-center px-4 py-8 relative overflow-x-auto">
        <button
          onClick={() => setSidebarOpen((v) => !v)}
          aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
          className="absolute top-4 right-4 z-10 bg-slate-700 hover:bg-slate-800 text-white text-sm font-medium px-3 py-1 rounded-md cursor-pointer transition-colors"
        >
          {sidebarOpen ? "Hide panel" : "Show panel"}
        </button>

        <h1 className="text-4xl font-bold text-slate-900 mb-2 mt-2">Scribe</h1>
        <p className="text-slate-600 mb-4 text-center">Session: {code} — Hello, {displayName}</p>

        <MapCanvas canDrag={isGm} onTokenMove={handleTokenMove} />

        { isGm &&
          <button
            onClick={handleSessionEnd}
            disabled={loading}
            className="mt-6 bg-slate-700 hover:bg-slate-800 text-white font-medium px-4 py-2 rounded-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            End Session
          </button>
        }

        {error && <p className="text-red-600 text-sm mt-4">{error}</p>}
      </main>

      {sidebarOpen && (
        <aside className="w-1/3 min-w-70 h-screen sticky top-0 overflow-y-auto border-l border-slate-200 bg-slate-100 p-3 space-y-3">
          <section className="bg-white border border-slate-200 rounded-md p-3">
            <h2 className="text-sm font-semibold text-slate-700 mb-2">
              Connected ({players.length})
            </h2>
            <ul className="text-slate-900 text-sm">
              {players.map((name, i) => <li key={`${name}-${i}`}>{name}</li>)}
            </ul>
          </section>

          {isGm && (
            <section className="bg-white border border-slate-200 rounded-md p-3">
              <div className="flex items-center justify-between mb-2 gap-2">
                <h2 className="text-sm font-semibold text-slate-700">Tokens ({tokens.length})</h2>
                <button
                  onClick={handleAddToken}
                  className="bg-slate-700 hover:bg-slate-800 text-white text-xs font-medium px-2 py-1 rounded-md cursor-pointer transition-colors whitespace-nowrap"
                >
                  Add
                </button>
              </div>

              <ul className="space-y-1">
                {tokens.map((t) => (
                  <li key={t.tokenId} className="flex items-center gap-2 text-slate-900 text-sm">
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                    <span className="flex-1 truncate">{t.label}</span>
                    <button
                      onClick={() => handleRemoveToken(t.tokenId)}
                      className="text-red-600 hover:text-red-800 text-xs cursor-pointer"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="bg-white border border-slate-200 rounded-md p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-700">Character</h2>
              {isGm && characters.length > 0 && (
                <select
                  value={selectedCharacter?.characterId ?? ""}
                  onChange={(e) => setSelectedCharacterId(Number(e.target.value))}
                  className="min-w-0 shrink border border-slate-300 rounded-md px-2 py-1 text-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-slate-500"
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
                  className="min-w-0 flex-1 border border-slate-300 rounded-md px-2 py-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-500"
                />
                <button
                  onClick={() => handleCreateCharacter(false)}
                  disabled={!newCharacterName.trim()}
                  className="bg-slate-700 hover:bg-slate-800 text-white text-xs font-medium px-2 py-1 rounded-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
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
                  className="min-w-0 flex-1 border border-slate-300 rounded-md px-2 py-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-500"
                />
                <button
                  onClick={() => handleCreateCharacter(true)}
                  disabled={!newCharacterName.trim()}
                  className="bg-slate-700 hover:bg-slate-800 text-white text-xs font-medium px-2 py-1 rounded-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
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
              <p className="text-slate-400 text-sm italic">No character selected.</p>
            )}
          </section>

          <RollLog onRoll={handleRoll} onChat={handleChat} />
        </aside>
      )}
    </div>
  );
}
