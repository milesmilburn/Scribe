import { create } from "zustand";
import type { Token } from "../interfaces/Token";
import type { ChatMessage } from "../interfaces/ChatMessage";
import type { Character } from "../interfaces/Character";

interface SessionState {
  players: string[];
  tokens: Token[];
  messages: ChatMessage[];
  characters: Character[];
  setPlayers: (players: string[]) => void;
  setTokens: (tokens: Token[]) => void;
  upsertToken: (token: Token) => void;
  removeToken: (tokenId: number) => void;
  setMessages: (messages: ChatMessage[]) => void;
  appendMessage: (message: ChatMessage) => void;
  setCharacters: (characters: Character[]) => void;
  upsertCharacter: (character: Character) => void;
  removeCharacter: (characterId: number) => void;
  reset: () => void;
}

export const useSessionStore = create<SessionState>((set) => ({
  players: [],
  tokens: [],
  messages: [],
  characters: [],
  setPlayers: (players) => set({ players }),
  setTokens: (tokens: Token[]) => set({ tokens }),

  upsertToken: (token: Token) =>
    set((state) => {
      const exists = state.tokens.some((t) => t.tokenId === token.tokenId);
      return {
        tokens: exists
          ? state.tokens.map((t) => (t.tokenId === token.tokenId ? token : t))
          : [...state.tokens, token],
      };
    }),

  removeToken: (tokenId: number) =>
    set((state) => ({
      tokens: state.tokens.filter((t) => t.tokenId !== tokenId),
    })),

  setMessages: (messages: ChatMessage[]) => set({ messages }),

  appendMessage: (message: ChatMessage) =>
    // Idempotent: a message arriving via both initial fetch and a live broadcast
    // (common during reconnect resync) should only appear once.
    set((state) =>
      state.messages.some((m) => m.chatMessageId === message.chatMessageId)
        ? state
        : { messages: [...state.messages, message] }
    ),

  setCharacters: (characters: Character[]) => set({ characters }),

  upsertCharacter: (character: Character) =>
    set((state) => {
      const exists = state.characters.some((c) => c.characterId === character.characterId);
      return {
        characters: exists
          ? state.characters.map((c) => (c.characterId === character.characterId ? character : c))
          : [...state.characters, character],
      };
    }),

  removeCharacter: (characterId: number) =>
    set((state) => ({
      characters: state.characters.filter((c) => c.characterId !== characterId),
    })),

  reset: () => set({ players: [], tokens: [], messages: [], characters: [] }),
}));
