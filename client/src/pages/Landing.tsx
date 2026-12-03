import { useState } from "react";
import { useNavigate } from "react-router";
import {API_BASE} from '../config'
import { validateDisplayName } from "../config";
import { useUserStore } from "../stores/useUserStore";

export default function Landing() {
  const navigate = useNavigate();
  const [joinCode, setJoinCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const displayName = useUserStore((s) => s.displayName);
  const setDisplayName = useUserStore((s) => s.setDisplayName);

  const setGmToken = useUserStore((s) => s.setGmToken);


  async function handleSessionCreate() {
    setError(null);
    setLoading(true);

    try {
      // Create new request and get back the created session details in the res variable
      const res = await fetch(`${API_BASE}/api/sessions`, {method: "POST"});
      if (!res.ok) {
        setError("Could not create session.")
        return;
      }

      const session = await res.json();
      setGmToken(session.joinCode, session.gmToken);
      navigate(`/session/${session.joinCode}/created`);
    } catch {
      setError("Could not reach the server.")
    } finally {
      setLoading(false);
    }
  }

  async function handleSessionJoin() {
    if(!joinCode.trim()) {
      setError("Enter a session code.")
      return;
    }

    setError(null);
    setLoading(true);

    try {
      const code = joinCode.trim().toUpperCase();
      const res = await fetch(`${API_BASE}/api/sessions/${code}`);

      if (res.status === 404) {
        setError("Session not found.");
        return;
      }
      if (res.status === 409) {
        setError("That session has ended.");
        return;
      }
      if (!res.ok) {
        setError("Something went wrong.");
        return;
      }

      await fetch(`${API_BASE}/sessions/${code}/join`, {method: "POST"});
      navigate(`/session/${code}`);
    } catch {
      setError("Could not reach the server.")
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-neutral-950 flex flex-col items-center justify-center px-4">
      <h1 className="font-display text-7xl text-neutral-100 mb-8">Scribe</h1>

      <div className="bg-neutral-900 border border-neutral-700 rounded-lg shadow-sm p-6 mb-6 w-full max-w-sm space-y-4">
        <p className="text-md tracking-tight text-neutral-200 mb-2">Display Name:</p>
        <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={24}
            placeholder="Example Name"
            className="flex-1 w-full border border-neutral-600 bg-neutral-800 rounded-md px-3 py-2 text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
      </div>

      <div className="bg-neutral-900 border border-neutral-700 rounded-lg shadow-sm p-6 w-full max-w-sm space-y-4">
        <button
          onClick={handleSessionCreate}
          disabled={!loading && !validateDisplayName(displayName)}
          className="w-full bg-blue-600 hover:bg-blue-500 text-white font-medium py-2 rounded-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          Create Session
        </button>

        <div className="flex items-center gap-3 text-neutral-500 text-sm">
          <div className="h-px bg-neutral-700 flex-1" />
          or
          <div className="h-px bg-neutral-700 flex-1" />
        </div>

        <div className="flex gap-2">
          <input
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value)}
            placeholder="Session Code"
            className="flex-1 min-w-0 border border-neutral-600 bg-neutral-800 rounded-md px-3 py-2 text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            onClick={handleSessionJoin}
            disabled={!loading && !validateDisplayName(displayName)}
            className="bg-blue-600 hover:bg-blue-500 text-white font-medium px-4 py-2 rounded-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            Join
          </button>
        </div>

        {error && <p className="text-neutral-100 font-semibold text-sm">{error}</p>}
      </div>
    </div>
  );
}
