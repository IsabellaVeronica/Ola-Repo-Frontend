export interface SessionData {
    sessionId: string;
    productosIds: number[];
    indiceActual: number;
    productosCargados: any[];
    createdAt: string;
    cost_percentage?: string;
    savedProductIds?: number[];
    isGeneralEdit?: boolean;
    autoStart?: boolean;
    label?: string;
    sourceType?: 'excel' | 'manual' | 'edit' | 'history';
    totalInitialCount?: number;
}

export interface QueueStore {
    activeSessionId: string | null;
    sessions: SessionData[];
}

const MULTI_STORAGE_KEY = 'productosColas';
const LEGACY_STORAGE_KEY = 'productosCola';

function sanitizeSession(raw: any): SessionData | null {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.productosIds) || raw.productosIds.length === 0) {
        return null;
    }
    const maxIndex = raw.productosIds.length - 1;
    const parsedIndex = typeof raw.indiceActual === 'number' && !Number.isNaN(raw.indiceActual)
        ? Math.max(0, Math.min(raw.indiceActual, maxIndex))
        : 0;

    return {
        ...raw,
        sessionId: String(raw.sessionId || `session_${Date.now()}`),
        productosIds: raw.productosIds,
        indiceActual: parsedIndex,
        productosCargados: Array.isArray(raw.productosCargados) ? raw.productosCargados : [],
        createdAt: raw.createdAt || new Date().toISOString(),
        totalInitialCount: typeof raw.totalInitialCount === 'number'
            ? raw.totalInitialCount
            : raw.productosIds.length,
    };
}

function writeStore(store: QueueStore): QueueStore {
    if (typeof window === 'undefined') return store;

    const cleanSessions = store.sessions
        .map(sanitizeSession)
        .filter((s): s is SessionData => s !== null);

    const hasActive = cleanSessions.some(s => s.sessionId === store.activeSessionId);
    const nextStore: QueueStore = {
        activeSessionId: hasActive ? store.activeSessionId : (cleanSessions[0]?.sessionId ?? null),
        sessions: cleanSessions,
    };

    if (cleanSessions.length === 0) {
        localStorage.removeItem(MULTI_STORAGE_KEY);
    } else {
        localStorage.setItem(MULTI_STORAGE_KEY, JSON.stringify(nextStore));
    }
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    return nextStore;
}

export function getQueueStore(): QueueStore {
    if (typeof window === 'undefined') {
        return { activeSessionId: null, sessions: [] };
    }

    let sessions: SessionData[] = [];
    let activeSessionId: string | null = null;

    const rawMulti = localStorage.getItem(MULTI_STORAGE_KEY);
    if (rawMulti) {
        try {
            const parsed = JSON.parse(rawMulti);
            if (Array.isArray(parsed)) {
                sessions = parsed.map(sanitizeSession).filter((s: SessionData | null): s is SessionData => s !== null);
            } else if (parsed && typeof parsed === 'object') {
                const rawSessions: unknown[] = Array.isArray(parsed.sessions) ? parsed.sessions : [];
                sessions = rawSessions
                    .map(sanitizeSession)
                    .filter((s: SessionData | null): s is SessionData => s !== null);
                activeSessionId = typeof parsed.activeSessionId === 'string' ? parsed.activeSessionId : null;
            }
        } catch {
            localStorage.removeItem(MULTI_STORAGE_KEY);
        }
    }

    // Migrate legacy single-session key if present
    const rawLegacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (rawLegacy) {
        try {
            const legacySession = sanitizeSession(JSON.parse(rawLegacy));
            if (legacySession) {
                const exists = sessions.some(s => s.sessionId === legacySession.sessionId);
                if (!exists) {
                    sessions = [legacySession, ...sessions];
                }
                if (!activeSessionId || legacySession.autoStart) {
                    activeSessionId = legacySession.sessionId;
                }
            }
        } catch {
            // Ignore malformed legacy entry
        }
        return writeStore({ activeSessionId, sessions });
    }

    const hasActive = sessions.some(s => s.sessionId === activeSessionId);
    return {
        activeSessionId: hasActive ? activeSessionId : (sessions[0]?.sessionId ?? null),
        sessions,
    };
}

export function getAllQueueSessions(): SessionData[] {
    return getQueueStore().sessions;
}

export function getActiveQueueSession(preferredId?: string | null): SessionData | null {
    const store = getQueueStore();
    const targetId = preferredId ?? store.activeSessionId;
    if (!targetId) return store.sessions[0] ?? null;
    return store.sessions.find(s => s.sessionId === targetId) ?? store.sessions[0] ?? null;
}

export function upsertQueueSession(session: SessionData, activate: boolean = true): QueueStore {
    const store = getQueueStore();
    const clean = sanitizeSession(session);
    if (!clean) return store;

    const existingIndex = store.sessions.findIndex(s => s.sessionId === clean.sessionId);
    const nextSessions = [...store.sessions];
    if (existingIndex >= 0) {
        nextSessions[existingIndex] = clean;
    } else {
        nextSessions.unshift(clean);
    }

    return writeStore({
        activeSessionId: activate ? clean.sessionId : store.activeSessionId,
        sessions: nextSessions,
    });
}

export function updateQueueSession(session: SessionData): QueueStore {
    const store = getQueueStore();
    const clean = sanitizeSession(session);
    if (!clean) {
        return removeQueueSession(session.sessionId);
    }

    const exists = store.sessions.some(s => s.sessionId === clean.sessionId);
    const nextSessions = exists
        ? store.sessions.map(s => (s.sessionId === clean.sessionId ? clean : s))
        : [clean, ...store.sessions];

    return writeStore({
        activeSessionId: store.activeSessionId ?? clean.sessionId,
        sessions: nextSessions,
    });
}

export function setActiveQueueSession(sessionId: string | null): QueueStore {
    const store = getQueueStore();
    return writeStore({
        activeSessionId: sessionId,
        sessions: store.sessions,
    });
}

export function removeQueueSession(sessionId: string): QueueStore {
    const store = getQueueStore();
    const nextSessions = store.sessions.filter(s => s.sessionId !== sessionId);
    const nextActiveId =
        store.activeSessionId === sessionId
            ? (nextSessions[0]?.sessionId ?? null)
            : store.activeSessionId;

    return writeStore({
        activeSessionId: nextActiveId,
        sessions: nextSessions,
    });
}
