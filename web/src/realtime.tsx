import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import { isApp } from './bridge';
import { getToken, isLocalMode, serverBase } from './mode';
import { useAuth } from './store';
import type {
  CharacterSheet,
  CompendiumMergeChange,
  CompendiumMergeProposal,
  Message,
  RollResult,
  SessionState,
} from './types';

const SocketContext = createContext<Socket | null>(null);

export function SocketProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);
  // Local mode has no server at all; the pseudo-user must not open a socket.
  const online = Boolean(user) && !isLocalMode();

  useEffect(() => {
    if (!online) {
      setSocket(null);
      return undefined;
    }

    const token = getToken();
    const instance = io(serverBase() || undefined, {
      withCredentials: !isApp(),
      auth: token ? { token } : undefined,
      transports: ['websocket', 'polling'],
      reconnectionDelay: 800,
      reconnectionDelayMax: 5000,
    });
    setSocket(instance);

    return () => {
      instance.disconnect();
    };
  }, [user?.id, online]);

  return <SocketContext.Provider value={socket}>{children}</SocketContext.Provider>;
}

export const useSocket = () => useContext(SocketContext);

export interface OnlineUser {
  userId: string;
  name: string;
}

interface ChannelHandlers {
  onMessage?: (message: Message) => void;
  onState?: (state: SessionState, by: string) => void;
  onCharacter?: (payload: { characterId: string; name: string; sheet: CharacterSheet; by: string }) => void;
  onKicked?: () => void;
  onCompendiumOffer?: (payload: {
    sessionId: string;
    needsMerge: boolean;
    newCount: number;
    editCount: number;
    pendingCount: number;
  }) => void;
  onCompendiumProposal?: (payload: { sessionId: string; proposal: CompendiumMergeProposal }) => void;
  onCompendiumMergeResult?: (payload: {
    sessionId: string;
    proposal: CompendiumMergeProposal;
    change: CompendiumMergeChange;
    applied: boolean;
    conflict: string | null;
  }) => void;
  onCompendiumChanged?: (payload: { sessionId: string; by?: string }) => void;
}

/**
 * Joins one session room and keeps handlers in a ref so re-renders never
 * re-subscribe (which would drop messages between unsubscribe and resubscribe).
 */
export function useSessionChannel(sessionId: string | null, handlers: ChannelHandlers) {
  const socket = useSocket();
  const [online, setOnline] = useState<OnlineUser[]>([]);
  const [connected, setConnected] = useState(false);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (!socket || !sessionId) return undefined;

    const handleMessage = (message: Message) => handlersRef.current.onMessage?.(message);
    const handleState = (payload: { state: SessionState; by: string }) =>
      handlersRef.current.onState?.(payload.state, payload.by);
    const handleCharacter = (payload: {
      characterId: string;
      name: string;
      sheet: CharacterSheet;
      by: string;
    }) => handlersRef.current.onCharacter?.(payload);
    const handlePresence = (payload: { sessionId: string; online: OnlineUser[] }) => {
      if (payload.sessionId === sessionId) setOnline(payload.online);
    };
    const handleKicked = (payload: { sessionId: string }) => {
      if (payload.sessionId !== sessionId) return;
      setOnline([]);
      setConnected(false);
      handlersRef.current.onKicked?.();
    };
    const handleConnect = () => {
      setConnected(true);
      socket.emit('session:join', { sessionId });
    };
    const handleDisconnect = () => setConnected(false);

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('message', handleMessage);
    socket.on('state', handleState);
    socket.on('character:updated', handleCharacter);
    socket.on('presence', handlePresence);
    socket.on('session:kicked', handleKicked);
    const handleCompendiumOffer = (payload: Parameters<NonNullable<ChannelHandlers['onCompendiumOffer']>>[0]) =>
      handlersRef.current.onCompendiumOffer?.(payload);
    const handleCompendiumProposal = (payload: { sessionId: string; proposal: CompendiumMergeProposal }) =>
      handlersRef.current.onCompendiumProposal?.(payload);
    const handleCompendiumMergeResult = (payload: Parameters<NonNullable<ChannelHandlers['onCompendiumMergeResult']>>[0]) =>
      handlersRef.current.onCompendiumMergeResult?.(payload);
    const handleCompendiumChanged = (payload: { sessionId: string; by?: string }) =>
      handlersRef.current.onCompendiumChanged?.(payload);
    socket.on('compendium:offer', handleCompendiumOffer);
    socket.on('compendium:proposal', handleCompendiumProposal);
    socket.on('compendium:merge-result', handleCompendiumMergeResult);
    socket.on('compendium:changed', handleCompendiumChanged);

    if (socket.connected) {
      setConnected(true);
      socket.emit('session:join', { sessionId });
    }

    return () => {
      socket.emit('session:leave', { sessionId });
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('message', handleMessage);
      socket.off('state', handleState);
      socket.off('character:updated', handleCharacter);
      socket.off('presence', handlePresence);
      socket.off('session:kicked', handleKicked);
      socket.off('compendium:offer', handleCompendiumOffer);
      socket.off('compendium:proposal', handleCompendiumProposal);
      socket.off('compendium:merge-result', handleCompendiumMergeResult);
      socket.off('compendium:changed', handleCompendiumChanged);
      setOnline([]);
      setConnected(false);
    };
  }, [socket, sessionId]);

  const actions = useMemo(
    () => ({
      sendMessage: (text: string) =>
        new Promise<{ ok?: boolean; error?: string }>((resolve) => {
          if (!socket || !sessionId) return resolve({ error: 'Нет соединения' });
          socket.emit('chat:send', { sessionId, text }, resolve);
        }),
    rollDice: (
      formula: string,
      mode: 'normal' | 'advantage' | 'disadvantage' = 'normal',
      label = '',
      hidden = false,
    ) =>
    new Promise<{ ok?: boolean; error?: string; roll?: RollResult }>((resolve) => {
      if (!socket || !sessionId) return resolve({ error: 'Нет соединения' });
      socket.emit('dice:roll', { sessionId, formula, mode, label, hidden: Boolean(hidden) }, resolve);
        }),
      updateState: (patch: Partial<SessionState>) =>
        new Promise<{ ok?: boolean; error?: string; state?: SessionState }>((resolve) => {
          if (!socket || !sessionId) return resolve({ error: 'Нет соединения' });
          socket.emit('state:update', { sessionId, patch }, resolve);
        }),
      updateCharacter: (characterId: string, sheet: CharacterSheet, name?: string) =>
        new Promise<{ ok?: boolean; error?: string }>((resolve) => {
          if (!socket) return resolve({ error: 'Нет соединения' });
          socket.emit('character:update', { characterId, sheet, name }, resolve);
        }),
      proposeCompendium: () =>
        new Promise<{
          ok?: boolean;
          error?: string;
          created?: boolean;
          newCount?: number;
          editCount?: number;
        }>((resolve) => {
          if (!socket || !sessionId) return resolve({ error: 'Нет соединения' });
          socket.emit('compendium:propose', { sessionId }, resolve);
        }),
      decideCompendium: (
        proposalId: string,
        changeId: string,
        decision: 'approved' | 'rejected',
      ) =>
        new Promise<{
          ok?: boolean;
          error?: string;
          proposal?: CompendiumMergeProposal;
          change?: CompendiumMergeChange;
          applied?: boolean;
          conflict?: string | null;
        }>((resolve) => {
          if (!socket || !sessionId) return resolve({ error: 'Нет соединения' });
          socket.emit('compendium:decide', { sessionId, proposalId, changeId, decision }, resolve);
        }),
    }),
    [socket, sessionId],
  );

  return { online, connected, ...actions };
}
