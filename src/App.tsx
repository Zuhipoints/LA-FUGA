import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Bell,
  Camera,
  ChevronDown,
  ChevronUp,
  Coins,
  Crown,
  Flag,
  LogOut,
  Medal,
  Minus,
  Moon,
  Plus,
  RotateCcw,
  Sparkles,
  Sun,
  Sunset,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { BikeAudioEngine } from './audio/bikeAudio';
import { BikeWorldCanvas } from './components/BikeWorldCanvas';
import { CoinShopModal } from './components/CoinShopModal';
import { DailyStreakModal } from './components/DailyStreakModal';
import { MainMenuOverlay } from './components/MainMenuOverlay';
import { Minimap } from './components/Minimap';
import { ModificationsModal } from './components/ModificationsModal';
import { auth } from './firebase';
import type { BikeInputState } from './physics/bikePhysics';
import {
  abandonMultiplayerMatch,
  approvePagoMovilRequest,
  claimDailyStreakReward,
  claimMultiplayerPrize,
  claimOrReleaseCustomName,
  clearUserActiveMatch,
  computeDailyStreakStatus,
  computeRandomizedSlotMap,
  createAndJoinMatchRoom,
  ensureUserProfile,
  fetchApprovedPagoMovilRequestsForAdmin,
  fetchPendingPagoMovilRequestsForAdmin,
  fetchTopLeaderboard,
  fetchUserPagoMovilRequests,
  fetchUserProfile,
  finishMultiplayerRace,
  joinMatchByCodeOrId,
  joinMatchRoom,
  leaveWaitingRoom,
  listWaitingMatches,
  loadCachedUserProfile,
  payEntryAndMarkReady,
  purchaseShopItem,
  rejectPagoMovilRequest,
  saveUserLoadout,
  selectTeamInLobby,
  signInWithGoogle,
  signOutUser,
  submitLeaderboardRecord,
  submitPagoMovilRequest,
  subscribeMatchRoom,
  syncPlayerTelemetry,
  type DailyStreakClaimResult,
  type ShopCategory,
} from './services/gameStore';
import type {
  BikeTelemetry,
  CameraMode,
  CityWorldData,
  GameMode,
  TimeOfDay,
} from './types/city';
import {
  BIKE_MODELS,
  DEFAULT_LOADOUT,
  sanitizePersistedLoadout,
  type PlayerLoadout,
} from './types/customization';
import {
  ADMIN_VALIDATOR_EMAIL,
  getPrizeForPlacement,
  TEAM_CONFIG,
  type LeaderboardEntryDoc,
  type MatchPlayerDoc,
  type MatchRoomDoc,
  type PagoMovilRequestDoc,
  type PhaseSize,
  type PlayMode,
  type TeamId,
  type UserProfileDoc,
} from './types/multiplayer';
import { PRESET_CITIES } from './world/presetCities';
import { sampleGroundHeight } from './world/terrainMath';

const LOADOUT_STORAGE_KEY = 'lafuga-loadout-v1';

function loadSavedLoadout(): PlayerLoadout {
  try {
    const raw = localStorage.getItem(LOADOUT_STORAGE_KEY);
    if (!raw) return DEFAULT_LOADOUT;
    const parsed = JSON.parse(raw) as Partial<PlayerLoadout>;
    return sanitizePersistedLoadout(
      {
        ...DEFAULT_LOADOUT,
        ...parsed,
      },
      [],
      []
    );
  } catch {
    return DEFAULT_LOADOUT;
  }
}

function formatClock(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export default function App() {
  const city: CityWorldData = PRESET_CITIES[0];
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('morning');
  const gameMode: GameMode = 'circuit';
  const [inMenu, setInMenu] = useState(true);
  const [showRiderInMenu, setShowRiderInMenu] = useState(true);

  const [equippedLoadout, setEquippedLoadout] = useState<PlayerLoadout>(loadSavedLoadout);
  const [previewLoadout, setPreviewLoadout] = useState<PlayerLoadout>(loadSavedLoadout);

  const [muted, setMuted] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [showTouchControls, setShowTouchControls] = useState(false);
  const [autoGear, setAutoGear] = useState(true);
  const [autoPedal, setAutoPedal] = useState(false);
  const [confirmAbandon, setConfirmAbandon] = useState(false);

  // Auth & Firestore Profile State
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfileDoc | null>(null);

  // Modes, Coin Shop, Daily Streak, Modifications, Leaderboard & Countdown State
  const [coinShopOpen, setCoinShopOpen] = useState(false);
  const [coinShopAdminOpened, setCoinShopAdminOpened] = useState(false);
  const [modsModalOpen, setModsModalOpen] = useState(false);
  const [streakModalOpen, setStreakModalOpen] = useState(false);
  const [streakNowMs, setStreakNowMs] = useState(() => Date.now());
  const [lastStreakClaimResult, setLastStreakClaimResult] =
    useState<DailyStreakClaimResult | null>(null);
  const [leaderboardEntries, setLeaderboardEntries] = useState<LeaderboardEntryDoc[]>([]);
  const [refreshingLeaderboard, setRefreshingLeaderboard] = useState(false);
  const [userPagoMovilRequests, setUserPagoMovilRequests] = useState<PagoMovilRequestDoc[]>([]);
  const [adminPendingPagoMovil, setAdminPendingPagoMovil] = useState<PagoMovilRequestDoc[]>([]);
  const [adminApprovedPagoMovil, setAdminApprovedPagoMovil] = useState<PagoMovilRequestDoc[]>([]);
  const [refreshingShop, setRefreshingShop] = useState(false);
  const [refreshingAdmin, setRefreshingAdmin] = useState(false);
  const [countdownSeconds, setCountdownSeconds] = useState(0);
  const [goFlash, setGoFlash] = useState(false);
  const [soloGridSlot, setSoloGridSlot] = useState(0);

  const [playMode, setPlayMode] = useState<PlayMode>('solo');
  const [selectedPhase, setSelectedPhase] = useState<PhaseSize>(3);
  const [selectedTeam, setSelectedTeam] = useState<TeamId>('ambar');
  const [waitingRooms, setWaitingRooms] = useState<MatchRoomDoc[]>([]);
  const [refreshingRooms, setRefreshingRooms] = useState(false);
  const [activeMatchId, setActiveMatchId] = useState<string | null>(null);
  const [activeMatch, setActiveMatch] = useState<MatchRoomDoc | null>(null);
  const [matchPlayers, setMatchPlayers] = useState<MatchPlayerDoc[]>([]);
  const [busy, setBusy] = useState(false);
  const [uiError, setUiError] = useState<string | null>(null);

  // End-of-race Finish State & Metrics (Solo + Multiplayer)
  const [raceCompleted, setRaceCompleted] = useState(false);
  const [finishLapSeconds, setFinishLapSeconds] = useState(0);
  const [finishPlaySeconds, setFinishPlaySeconds] = useState(0);
  const [finishDistanceMeters, setFinishDistanceMeters] = useState(0);
  const [multiplayerOutcome, setMultiplayerOutcome] = useState<{
    place: number;
    prize: number;
  } | null>(null);

  const audioEngine = useMemo(() => new BikeAudioEngine(), []);
  const virtualInputRef = useRef<Partial<BikeInputState>>({});
  const gearCommandRef = useRef<{
    delta: number;
    resetTrigger: number;
    recoverTrigger: number;
    elbowDir: -1 | 0 | 1;
    bonusTrigger: number;
  }>({ delta: 0, resetTrigger: 0, recoverTrigger: 0, elbowDir: 0, bonusTrigger: 0 });
  const finishHandledRef = useRef(false);
  const startedRaceMatchIdRef = useRef<string | null>(null);
  const raceStartTimestampRef = useRef<number>(Date.now());
  const inMenuRef = useRef(inMenu);
  inMenuRef.current = inMenu;

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setActiveMatchId(null);
        setActiveMatch(null);
        setMatchPlayers([]);
        setLastStreakClaimResult(null);
        setEquippedLoadout((prev) => sanitizePersistedLoadout(prev, [], []));
        setPreviewLoadout((prev) => sanitizePersistedLoadout(prev, [], []));
      }
    });
    return unsub;
  }, []);

  const applyUserProfileState = useCallback((next: UserProfileDoc, syncPreview = false) => {
    const cleanNext = sanitizePersistedLoadout(
      next.loadout,
      next.unlockedSkinParts ?? [],
      next.unlockedPaints ?? []
    );
    setProfile(next);
    setEquippedLoadout(cleanNext);
    if (syncPreview) {
      setPreviewLoadout(cleanNext);
    }
  }, []);

  const refreshUserProfile = useCallback(
    async (uid: string) => {
      try {
        const next = await fetchUserProfile(uid);
        if (next) {
          applyUserProfileState(next);
        }
      } catch (err) {
        setUiError(err instanceof Error ? err.message : 'Error sincronizando tu perfil.');
      }
    },
    [applyUserProfileState]
  );

  // Load user profile once on authentication (no permanent onSnapshot listener)
  useEffect(() => {
    if (!authReady || !authUser) return;
    let cancelled = false;

    const cached = loadCachedUserProfile(authUser.uid);
    if (cached) {
      applyUserProfileState(cached, true);
    }

    ensureUserProfile(authUser)
      .then((initial) => {
        if (cancelled) return;
        applyUserProfileState(initial, true);
        if (initial.activeMatchId) {
          setActiveMatchId(initial.activeMatchId);
          setPlayMode('multiplayer');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setUiError(err instanceof Error ? err.message : 'Error al cargar perfil.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, authUser, applyUserProfileState]);

  // Clear cached UI leaderboard entries on sign out; load lazily only when Ranking tab opens
  useEffect(() => {
    if (!authReady || !authUser) {
      setLeaderboardEntries([]);
    }
  }, [authReady, authUser]);

  const loadLeaderboard = useCallback(
    async (forceRefresh = false) => {
      if (!authReady || !authUser) return;
      setRefreshingLeaderboard(true);
      try {
        const entries = await fetchTopLeaderboard(forceRefresh);
        setLeaderboardEntries(entries);
      } catch (err) {
        setUiError(err instanceof Error ? err.message : 'No se pudo cargar el ranking.');
      } finally {
        setRefreshingLeaderboard(false);
      }
    },
    [authReady, authUser]
  );

  const streakStatus = useMemo(
    () => computeDailyStreakStatus(profile, streakNowMs),
    [profile, streakNowMs]
  );

  // Tick menu clock once per second only while viewing the streak modal or waiting on a 24h cooldown
  useEffect(() => {
    if (!inMenu) return;
    if (!streakModalOpen && (!authUser || streakStatus.canClaimNow)) return;
    setStreakNowMs(Date.now());
    const id = window.setInterval(() => {
      setStreakNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [inMenu, streakModalOpen, authUser, streakStatus.canClaimNow]);

  const isAdminValidator = Boolean(
    authUser?.emailVerified && authUser.email?.toLowerCase() === ADMIN_VALIDATOR_EMAIL
  );

  const loadUserPagoMovilData = useCallback(
    async (forceRefresh = false) => {
      if (!authReady || !authUser) return;
      setRefreshingShop(true);
      try {
        const [reqs, freshProfile] = await Promise.all([
          fetchUserPagoMovilRequests(authUser.uid, forceRefresh),
          forceRefresh ? fetchUserProfile(authUser.uid) : Promise.resolve(null),
        ]);
        setUserPagoMovilRequests(reqs);
        if (freshProfile) {
          applyUserProfileState(freshProfile);
        }
      } catch (err) {
        setUiError(
          err instanceof Error ? err.message : 'Error cargando tus recargas PagoMóvil.'
        );
      } finally {
        setRefreshingShop(false);
      }
    },
    [authReady, authUser, applyUserProfileState]
  );

  const loadAdminPagoMovilData = useCallback(
    async (forceRefresh = false) => {
      if (!authReady || !authUser || !isAdminValidator) return;
      setRefreshingAdmin(true);
      try {
        const [pending, approved] = await Promise.all([
          fetchPendingPagoMovilRequestsForAdmin(forceRefresh),
          fetchApprovedPagoMovilRequestsForAdmin(forceRefresh),
        ]);
        setAdminPendingPagoMovil(pending);
        setAdminApprovedPagoMovil(approved);
      } catch (err) {
        setUiError(
          err instanceof Error ? err.message : 'Error cargando solicitudes PagoMóvil.'
        );
      } finally {
        setRefreshingAdmin(false);
      }
    },
    [authReady, authUser, isAdminValidator]
  );

  // Fetch user PagoMóvil requests only once when Coin Shop opens (cached 60s, no background listener)
  useEffect(() => {
    if (!authReady || !authUser || !coinShopOpen) {
      setUserPagoMovilRequests([]);
      setAdminPendingPagoMovil([]);
      setAdminApprovedPagoMovil([]);
      setCoinShopAdminOpened(false);
      return;
    }
    void loadUserPagoMovilData(false);
  }, [authReady, authUser, coinShopOpen, loadUserPagoMovilData]);

  // Fetch Admin pending/approved queries ONLY when the admin opens the Admin validator tab
  useEffect(() => {
    if (!authReady || !authUser || !coinShopOpen || !coinShopAdminOpened || !isAdminValidator) {
      return;
    }
    void loadAdminPagoMovilData(false);
  }, [authReady, authUser, coinShopOpen, coinShopAdminOpened, isAdminValidator, loadAdminPagoMovilData]);

  // 10-second Pre-Race Countdown timer
  useEffect(() => {
    if (inMenu || countdownSeconds <= 0) return;
    if (countdownSeconds <= 3) {
      audioEngine.playCheckpoint(false);
    }
    const id = window.setTimeout(() => {
      if (countdownSeconds === 1) {
        audioEngine.playCheckpoint(true);
        setCountdownSeconds(0);
        setGoFlash(true);
      } else {
        setCountdownSeconds((prev) => Math.max(0, prev - 1));
      }
    }, 1000);
    return () => window.clearTimeout(id);
  }, [inMenu, countdownSeconds, audioEngine]);

  useEffect(() => {
    if (!goFlash) return;
    const id = window.setTimeout(() => setGoFlash(false), 1800);
    return () => window.clearTimeout(id);
  }, [goFlash]);

  const loadWaitingRooms = useCallback(
    async (forceRefresh = false) => {
      if (!authReady || !authUser) return;
      setRefreshingRooms(true);
      try {
        const rooms = await listWaitingMatches(forceRefresh);
        setWaitingRooms(rooms);
      } catch (err) {
        setUiError(
          err instanceof Error
            ? `No se pudieron cargar las salas abiertas: ${err.message}`
            : 'No se pudieron cargar las salas abiertas.'
        );
      } finally {
        setRefreshingRooms(false);
      }
    },
    [authReady, authUser]
  );

  // Fetch open waiting rooms on-demand when browsing multiplayer lobby (no continuous listener)
  useEffect(() => {
    if (!authReady || !authUser || !inMenu || playMode !== 'multiplayer' || activeMatchId) {
      setWaitingRooms([]);
      return;
    }
    void loadWaitingRooms(false);
  }, [authReady, authUser, inMenu, playMode, activeMatchId, loadWaitingRooms]);

  // Subscribe to current active match room & players (stays attached across lobby->race transition)
  useEffect(() => {
    if (!authReady || !authUser || !activeMatchId) {
      setActiveMatch(null);
      setMatchPlayers([]);
      return;
    }

    return subscribeMatchRoom(
      activeMatchId,
      (room) => {
        if (!room || (inMenuRef.current && room.status === 'finished')) {
          setActiveMatch(null);
          setActiveMatchId(null);
          setMatchPlayers([]);
          startedRaceMatchIdRef.current = null;
          setProfile((prev) => (prev ? { ...prev, activeMatchId: '' } : prev));
          void clearUserActiveMatch(authUser.uid);
          return;
        }
        setActiveMatch(room);
      },
      (players) => {
        setMatchPlayers(players);
      },
      (errMsg) => {
        setUiError(errMsg);
        setActiveMatch(null);
        setActiveMatchId(null);
        setMatchPlayers([]);
        startedRaceMatchIdRef.current = null;
        setProfile((prev) => (prev ? { ...prev, activeMatchId: '' } : prev));
        void clearUserActiveMatch(authUser.uid);
      }
    );
  }, [authReady, authUser, activeMatchId]);

  // Transition into active multiplayer race ONLY once local player membership is verified
  useEffect(() => {
    if (!authReady || !authUser || !activeMatch || !inMenu) return;
    if (activeMatch.status === 'finished') {
      setActiveMatch(null);
      setActiveMatchId(null);
      setMatchPlayers([]);
      startedRaceMatchIdRef.current = null;
      void clearUserActiveMatch(authUser.uid);
      return;
    }
    if (activeMatch.status === 'racing' && matchPlayers.length > 0) {
      const me = matchPlayers.find((p) => p.uid === authUser.uid);
      if (!me || me.abandoned || me.finished) {
        setActiveMatch(null);
        setActiveMatchId(null);
        setMatchPlayers([]);
        startedRaceMatchIdRef.current = null;
        void clearUserActiveMatch(authUser.uid);
        return;
      }
      if (startedRaceMatchIdRef.current !== activeMatch.id) {
        startedRaceMatchIdRef.current = activeMatch.id;
        finishHandledRef.current = false;
        raceStartTimestampRef.current = Date.now();
        setRaceCompleted(false);
        setMultiplayerOutcome(null);
        setConfirmAbandon(false);
        setGoFlash(false);
        setCountdownSeconds(10);
        setInMenu(false);
      }
    }
  }, [authReady, authUser, activeMatch, matchPlayers, inMenu]);

  const handleEquipLoadout = useCallback(
    (next: PlayerLoadout) => {
      if (activeMatchId || !inMenu) return;
      if (BIKE_MODELS.find((b) => b.id === next.bikeModelId)?.comingSoon) return;
      const sanitized = sanitizePersistedLoadout(
        next,
        profile?.unlockedSkinParts ?? [],
        profile?.unlockedPaints ?? []
      );
      setEquippedLoadout(sanitized);
      setPreviewLoadout(sanitized);
      try {
        localStorage.setItem(LOADOUT_STORAGE_KEY, JSON.stringify(sanitized));
      } catch {
        // Ignore storage quota errors
      }
      if (authUser) {
        setProfile((prev) => (prev ? { ...prev, loadout: sanitized } : prev));
        void saveUserLoadout(authUser.uid, sanitized);
      }
    },
    [activeMatchId, inMenu, authUser, profile?.unlockedSkinParts, profile?.unlockedPaints]
  );

  const handlePurchaseItem = useCallback(
    async (
      category: ShopCategory,
      itemId: string,
      priceCoins: number,
      nextLoadout: PlayerLoadout
    ) => {
      if (!authUser || activeMatchId || !inMenu) return;
      if (category === 'bike' && BIKE_MODELS.find((b) => b.id === itemId)?.comingSoon) {
        return;
      }
      const sanitized = sanitizePersistedLoadout(
        nextLoadout,
        profile?.unlockedSkinParts ?? [],
        profile?.unlockedPaints ?? []
      );
      setBusy(true);
      setUiError(null);
      try {
        await purchaseShopItem(authUser.uid, category, itemId, priceCoins, sanitized);
        setEquippedLoadout(sanitized);
        setPreviewLoadout(sanitized);
        await refreshUserProfile(authUser.uid);
      } catch (err) {
        setUiError(err instanceof Error ? err.message : 'No se pudo completar la compra.');
      } finally {
        setBusy(false);
      }
    },
    [authUser, activeMatchId, inMenu, profile?.unlockedSkinParts, profile?.unlockedPaints, refreshUserProfile]
  );

  const handleClaimDailyStreak = useCallback(async () => {
    if (!authUser) return;
    setBusy(true);
    setUiError(null);
    try {
      const result = await claimDailyStreakReward(authUser.uid);
      setLastStreakClaimResult(result);
      setStreakNowMs(Date.now());
      await refreshUserProfile(authUser.uid);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo reclamar el premio diario.';
      if (msg.includes('Missing or insufficient permissions')) {
        setUiError(
          'Faltan unos segundos en el reloj del servidor para completar las 24 horas. Intenta de nuevo en un momento.'
        );
      } else {
        setUiError(msg);
      }
    } finally {
      setBusy(false);
    }
  }, [authUser, refreshUserProfile]);

  const handleSubmitPagoMovil = useCallback(
    async (payload: {
      packageId: string;
      bcvRate: number;
      senderPhoneLast4: string;
      referenceLast6: string;
      paidBs: number;
    }): Promise<PagoMovilRequestDoc | null> => {
      if (!authUser) return null;
      setBusy(true);
      setUiError(null);
      try {
        const created = await submitPagoMovilRequest({
          uid: authUser.uid,
          playerName: profile?.displayName || authUser.displayName || 'Ciclista',
          ...payload,
        });
        void loadUserPagoMovilData(true);
        return created;
      } catch (err) {
        setUiError(
          err instanceof Error ? err.message : 'No se pudo enviar la validación PagoMóvil.'
        );
        return null;
      } finally {
        setBusy(false);
      }
    },
    [authUser, profile?.displayName, loadUserPagoMovilData]
  );

  const handleApprovePagoMovil = useCallback(
    async (requestId: string): Promise<number | null> => {
      if (!authUser || !isAdminValidator) return null;
      setBusy(true);
      setUiError(null);
      try {
        const added = await approvePagoMovilRequest(requestId, authUser.uid);
        void Promise.all([
          loadAdminPagoMovilData(true),
          refreshUserProfile(authUser.uid),
        ]);
        return added;
      } catch (err) {
        setUiError(
          err instanceof Error ? err.message : 'No se pudo aprobar el pago.'
        );
        return null;
      } finally {
        setBusy(false);
      }
    },
    [authUser, isAdminValidator, loadAdminPagoMovilData, refreshUserProfile]
  );

  const handleRejectPagoMovil = useCallback(
    async (requestId: string, reason: string): Promise<boolean> => {
      if (!authUser || !isAdminValidator) return false;
      setBusy(true);
      setUiError(null);
      try {
        await rejectPagoMovilRequest(requestId, authUser.uid, reason);
        void loadAdminPagoMovilData(true);
        return true;
      } catch (err) {
        setUiError(
          err instanceof Error ? err.message : 'No se pudo rechazar el pago.'
        );
        return false;
      } finally {
        setBusy(false);
      }
    },
    [authUser, isAdminValidator, loadAdminPagoMovilData]
  );

  const handleSaveCustomName = useCallback(
    async (rawName: string): Promise<boolean> => {
      if (!authUser) return false;
      setBusy(true);
      setUiError(null);
      try {
        await claimOrReleaseCustomName(
          authUser.uid,
          rawName,
          authUser.displayName || 'Ciclista'
        );
        await refreshUserProfile(authUser.uid);
        return true;
      } catch (err) {
        setUiError(err instanceof Error ? err.message : 'No se pudo actualizar el nombre.');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [authUser, refreshUserProfile]
  );

  const handleSignIn = useCallback(async () => {
    setBusy(true);
    setUiError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setUiError(err instanceof Error ? err.message : 'No se pudo iniciar sesión con Google.');
    } finally {
      setBusy(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    if (activeMatchId && activeMatch?.status === 'waiting' && authUser) {
      await leaveWaitingRoom(activeMatchId, authUser.uid);
    }
    setActiveMatchId(null);
    setActiveMatch(null);
    setCoinShopOpen(false);
    setModsModalOpen(false);
    setStreakModalOpen(false);
    setLastStreakClaimResult(null);
    await signOutUser();
  }, [activeMatchId, activeMatch?.status, authUser]);

  const handleCreateRoom = useCallback(async () => {
    if (!authUser || !profile) return;
    setBusy(true);
    setUiError(null);
    try {
      const id = await createAndJoinMatchRoom(
        authUser.uid,
        profile.displayName,
        equippedLoadout,
        city,
        selectedPhase,
        selectedTeam
      );
      setActiveMatchId(id);
    } catch (err) {
      setUiError(err instanceof Error ? err.message : 'No se pudo crear la sala.');
    } finally {
      setBusy(false);
    }
  }, [authUser, profile, equippedLoadout, city, selectedPhase, selectedTeam]);

  const handleJoinRoom = useCallback(
    async (room: MatchRoomDoc) => {
      if (!authUser || !profile) return;
      setBusy(true);
      setUiError(null);
      try {
        const res = await joinMatchRoom(
          room.id,
          authUser.uid,
          profile.displayName,
          equippedLoadout,
          selectedTeam,
          city
        );
        setActiveMatchId(room.id);
        if (res.alreadyMember) {
          setUiError(
            'Reconectado con tu misma cuenta de Google. Para jugar con otro corredor desde otra PC, debe iniciar sesión con una cuenta de Google diferente.'
          );
        }
      } catch (err) {
        setUiError(err instanceof Error ? err.message : 'No se pudo unir a la sala.');
      } finally {
        setBusy(false);
      }
    },
    [authUser, profile, city, equippedLoadout, selectedTeam]
  );

  const handleJoinByCode = useCallback(
    async (codeOrId: string) => {
      if (!authUser || !profile) return;
      setBusy(true);
      setUiError(null);
      try {
        const res = await joinMatchByCodeOrId(
          codeOrId,
          authUser.uid,
          profile.displayName,
          equippedLoadout,
          selectedTeam,
          city
        );
        setActiveMatchId(res.matchId);
        if (res.alreadyMember) {
          setUiError(
            'Reconectado con tu misma cuenta de Google. Para probar con otro jugador en otra PC, inicia sesión con una cuenta distinta.'
          );
        }
      } catch (err) {
        setUiError(err instanceof Error ? err.message : 'No se pudo unir con ese código.');
      } finally {
        setBusy(false);
      }
    },
    [authUser, profile, city, equippedLoadout, selectedTeam]
  );

  const handleSwitchLobbyTeam = useCallback(
    async (team: TeamId) => {
      setSelectedTeam(team);
      if (!authUser || !activeMatchId) return;
      try {
        await selectTeamInLobby(activeMatchId, authUser.uid, team);
      } catch (err) {
        setUiError(err instanceof Error ? err.message : 'No se pudo cambiar de equipo.');
      }
    },
    [authUser, activeMatchId]
  );

  const handlePayAndReady = useCallback(async () => {
    if (!authUser || !activeMatchId) return;
    setBusy(true);
    setUiError(null);
    try {
      audioEngine.unlock();
      await payEntryAndMarkReady(activeMatchId, authUser.uid);
      void refreshUserProfile(authUser.uid);
    } catch (err) {
      setUiError(err instanceof Error ? err.message : 'No se pudo confirmar inscripción.');
    } finally {
      setBusy(false);
    }
  }, [authUser, activeMatchId, audioEngine, refreshUserProfile]);

  const handleLeaveWaitingRoom = useCallback(async () => {
    if (!authUser || !activeMatchId) return;
    setBusy(true);
    setUiError(null);
    try {
      await leaveWaitingRoom(activeMatchId, authUser.uid);
      setActiveMatchId(null);
      setActiveMatch(null);
      setMatchPlayers([]);
      void refreshUserProfile(authUser.uid);
    } catch (err) {
      setUiError(err instanceof Error ? err.message : 'No se pudo salir de la sala.');
    } finally {
      setBusy(false);
    }
  }, [authUser, activeMatchId, refreshUserProfile]);

  const handleStartSoloPractice = useCallback(() => {
    audioEngine.unlock();
    startedRaceMatchIdRef.current = null;
    finishHandledRef.current = false;
    raceStartTimestampRef.current = Date.now();
    setAutoPedal(false);
    virtualInputRef.current = {};
    setRaceCompleted(false);
    setFinishLapSeconds(0);
    setFinishPlaySeconds(0);
    setFinishDistanceMeters(0);
    setMultiplayerOutcome(null);
    setConfirmAbandon(false);
    setGoFlash(false);
    setSoloGridSlot(Math.floor(Math.random() * 3));
    setCountdownSeconds(10);
    setPreviewLoadout(equippedLoadout);
    setModsModalOpen(false);
    setInMenu(false);
  }, [audioEngine, equippedLoadout]);

  const handleAbandonMatch = useCallback(async () => {
    setAutoPedal(false);
    virtualInputRef.current = {};
    setConfirmAbandon(false);
    setRaceCompleted(false);
    setCountdownSeconds(0);
    setGoFlash(false);
    startedRaceMatchIdRef.current = null;
    if (activeMatchId && authUser) {
      try {
        await abandonMultiplayerMatch(activeMatchId, authUser.uid);
        void refreshUserProfile(authUser.uid);
      } catch (err) {
        console.error(err);
      }
      setActiveMatchId(null);
      setActiveMatch(null);
      setMatchPlayers([]);
    }
    setMultiplayerOutcome(null);
    gearCommandRef.current.resetTrigger += 1;
    setInMenu(true);
  }, [activeMatchId, authUser, refreshUserProfile]);

  const handleLivePositionSync = useCallback(
    (snapshot: {
      x: number;
      y: number;
      z: number;
      heading: number;
      pitchAngle: number;
      speed: number;
      checkpointIndex: number;
      elbowDir?: -1 | 0 | 1;
      elbowWide?: boolean;
      isSpinning360?: boolean;
      canThrowSeq?: number;
      bananaSeq?: number;
      bananaX?: number;
      bananaZ?: number;
    }) => {
      if (!activeMatchId || !authUser) return;
      void syncPlayerTelemetry(activeMatchId, authUser.uid, snapshot);
    },
    [activeMatchId, authUser]
  );

  const [telemetry, setTelemetry] = useState<BikeTelemetry>(() => {
    const first = PRESET_CITIES[0];
    const startH = sampleGroundHeight(first.elevation, first.spawn.x, first.spawn.z);
    return {
      speedKmh: 0,
      slopePercent: 0,
      altitudeMeters: Math.round(first.elevation.minRealElevation + startH),
      gear: 3,
      autoGear: true,
      cadenceRpm: 0,
      stamina: 100,
      distanceMeters: 0,
      elapsedSeconds: 0,
      currentCheckpointIndex: 0,
      totalCheckpoints: first.checkpoints.length,
      circuitFinished: false,
      bestTimeSeconds: null,
      onRoad: true,
      playerX: first.spawn.x,
      playerZ: first.spawn.z,
      heading: first.spawn.heading,
      activeRoadName: first.roads[first.roads.length - 1]?.name || 'Ruta Principal',
      driftIntensity: 0,
      crashed: false,
      crashReason: null,
      elbowSide: 0,
      elbowCooldownRatio: 0,
      activeBonus: null,
      bonusCharges: 0,
      bonusTimer: 0,
      spin360Timer: 0,
      isAirborne: false,
      activeHazard: null,
    };
  });

  const telemetryRef = useRef(telemetry);
  const handleTelemetryUpdate = useCallback((next: BikeTelemetry) => {
    telemetryRef.current = next;
    setTelemetry(next);
  }, []);

  const handleCircuitFinished = useCallback(
    async (snapshot: {
      x: number;
      y: number;
      z: number;
      heading: number;
      pitchAngle: number;
      speed: number;
      checkpointIndex: number;
      elapsedSeconds: number;
    }) => {
      if (finishHandledRef.current) return;
      finishHandledRef.current = true;
      setAutoPedal(false);
      virtualInputRef.current = {};
      setConfirmAbandon(false);

      const sessionSec = Math.max(
        snapshot.elapsedSeconds,
        (Date.now() - raceStartTimestampRef.current) / 1000
      );
      setFinishLapSeconds(snapshot.elapsedSeconds);
      setFinishPlaySeconds(sessionSec);
      setFinishDistanceMeters(telemetryRef.current.distanceMeters);
      setRaceCompleted(true);

      if (authUser) {
        void submitLeaderboardRecord(
          authUser.uid,
          profile?.displayName || authUser.displayName || 'Ciclista',
          snapshot.elapsedSeconds,
          Math.max(telemetryRef.current.distanceMeters, 100),
          equippedLoadout.bikeModelId
        );
      }

      if (activeMatchId && authUser && profile && activeMatch) {
        try {
          const place = await finishMultiplayerRace(
            activeMatchId,
            authUser.uid,
            profile.displayName,
            snapshot
          );
          const expectedPrize = getPrizeForPlacement(activeMatch.phaseSize, place);
          let prize = 0;
          if (place > 0) {
            prize = await claimMultiplayerPrize(activeMatchId, authUser.uid);
          }
          setMultiplayerOutcome({
            place,
            prize: prize || expectedPrize,
          });
          void refreshUserProfile(authUser.uid);
        } catch (err) {
          console.error('Error al registrar llegada:', err);
        }
      }
    },
    [activeMatchId, authUser, profile, activeMatch, equippedLoadout.bikeModelId, refreshUserProfile]
  );

  useEffect(() => {
    const isCoarse = window.matchMedia?.('(pointer: coarse)').matches;
    const isTabletOrPhone = window.innerWidth < 1024;
    if (isCoarse || isTabletOrPhone) {
      setShowTouchControls(true);
      if (window.innerWidth < 768) {
        setDockOpen(false);
      }
    }
    return () => {
      audioEngine.dispose();
    };
  }, [audioEngine]);

  const cycleCamera = useCallback(() => {
    setCameraMode((prev) =>
      prev === 'chase' ? 'first-person' : prev === 'first-person' ? 'cinematic' : 'chase'
    );
  }, []);

  const cycleTimeOfDay = useCallback(() => {
    setTimeOfDay((prev) =>
      prev === 'morning' ? 'sunset' : prev === 'sunset' ? 'night' : 'morning'
    );
  }, []);

  const toggleMute = useCallback(() => {
    audioEngine.unlock();
    setMuted((prev) => {
      const next = !prev;
      audioEngine.setMuted(next);
      return next;
    });
  }, [audioEngine]);

  const toggleDock = useCallback(() => {
    setDockOpen((prev) => !prev);
  }, []);

  const handleRecoverToRoad = useCallback(() => {
    gearCommandRef.current.recoverTrigger += 1;
  }, []);

  const setVirtualKey = (key: keyof BikeInputState, pressed: boolean) => {
    audioEngine.unlock();
    virtualInputRef.current[key] = pressed;
  };

  useEffect(() => {
    virtualInputRef.current.forward = autoPedal;
  }, [autoPedal]);

  useEffect(() => {
    if (inMenu) {
      setAutoPedal(false);
      virtualInputRef.current = {};
    }
  }, [inMenu]);

  const toggleAutoGear = useCallback(() => {
    setAutoGear((prev) => !prev);
  }, []);

  const cancelAutoPedalOnBrake = useCallback(() => {
    setAutoPedal(false);
    virtualInputRef.current.forward = false;
  }, []);

  const makePointerHoldHandlers = (
    key: keyof BikeInputState,
    onPressExtra?: () => void
  ) => ({
    onContextMenu: (e: React.PointerEvent<HTMLButtonElement> | React.MouseEvent<HTMLButtonElement>) =>
      e.preventDefault(),
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported
      }
      onPressExtra?.();
      setVirtualKey(key, true);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      }
      setVirtualKey(key, false);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      }
      setVirtualKey(key, false);
    },
  });

  const remotePlayers = useMemo(() => {
    if (!authUser || !activeMatchId) return [];
    return matchPlayers.filter((p) => p.uid !== authUser.uid && !p.abandoned);
  }, [authUser, activeMatchId, matchPlayers]);

  const localMatchPlayer = useMemo(() => {
    if (!authUser || !activeMatchId) return null;
    return matchPlayers.find((p) => p.uid === authUser.uid) ?? null;
  }, [authUser, activeMatchId, matchPlayers]);

  const randomizedSlotMap = useMemo(() => {
    if (!activeMatchId || matchPlayers.length === 0) return new Map<string, number>();
    return computeRandomizedSlotMap(activeMatchId, matchPlayers);
  }, [activeMatchId, matchPlayers]);

  const localGridSlot = useMemo(() => {
    if (activeMatchId && authUser) {
      return randomizedSlotMap.get(authUser.uid) ?? localMatchPlayer?.slotIndex ?? 0;
    }
    return soloGridSlot;
  }, [activeMatchId, authUser, randomizedSlotMap, localMatchPlayer?.slotIndex, soloGridSlot]);

  const randomizedGridLineup = useMemo(() => {
    if (!activeMatchId || matchPlayers.length === 0) return [];
    return matchPlayers
      .filter((p) => !p.abandoned)
      .map((p) => ({
        uid: p.uid,
        name: p.displayName,
        team: p.team,
        gridPos: (randomizedSlotMap.get(p.uid) ?? p.slotIndex) + 1,
      }))
      .sort((a, b) => a.gridPos - b.gridPos);
  }, [activeMatchId, matchPlayers, randomizedSlotMap]);

  // Compute live multiplayer race standing (1..N) and sorted table rows
  const multiplayerStandingsRows = useMemo(() => {
    if (!activeMatchId || !authUser || matchPlayers.length === 0) return [];
    const active = matchPlayers.filter((p) => !p.abandoned);
    const sorted = [...active].sort((a, b) => {
      if (a.finished && b.finished) return a.finishOrder - b.finishOrder;
      if (a.finished) return -1;
      if (b.finished) return 1;
      const aCp = a.uid === authUser.uid ? telemetry.currentCheckpointIndex : a.checkpointIndex;
      const bCp = b.uid === authUser.uid ? telemetry.currentCheckpointIndex : b.checkpointIndex;
      return bCp - aCp;
    });
    return sorted.map((p, index) => ({
      uid: p.uid,
      rank: index + 1,
      name: p.displayName,
      team: p.team,
      isLocal: p.uid === authUser.uid,
      finished: p.finished,
      finishOrder: p.finishOrder,
      checkpointIndex:
        p.uid === authUser.uid ? telemetry.currentCheckpointIndex : p.checkpointIndex,
      prizeCoins:
        index === 0 && activeMatch ? getPrizeForPlacement(activeMatch.phaseSize, 1) : 0,
    }));
  }, [activeMatchId, authUser, matchPlayers, telemetry.currentCheckpointIndex, activeMatch]);

  const liveStanding = useMemo(() => {
    if (!activeMatchId || !authUser || multiplayerStandingsRows.length === 0) return null;
    const idx = multiplayerStandingsRows.findIndex((p) => p.uid === authUser.uid);
    return {
      rank: idx >= 0 ? idx + 1 : 1,
      total: multiplayerStandingsRows.length,
    };
  }, [activeMatchId, authUser, multiplayerStandingsRows]);

  // Compute live Solo Practice standings (Player vs 8/10 Bot)
  const soloStandingsRows = useMemo(() => {
    if (activeMatchId || inMenu || !telemetry.practiceBot) return [];
    const playerName = profile?.displayName || authUser?.displayName || 'Tú';
    const playerFinished = raceCompleted || telemetry.circuitFinished;
    const playerTime = finishLapSeconds > 0 ? finishLapSeconds : telemetry.elapsedSeconds;
    const bot = telemetry.practiceBot;
    const entries = [
      {
        id: 'local-player',
        name: playerName,
        isLocal: true,
        isBot: false,
        finished: playerFinished,
        finishTimeSeconds: playerFinished ? playerTime : null,
        checkpointIndex: telemetry.currentCheckpointIndex,
        distanceMeters:
          finishDistanceMeters > 0 ? finishDistanceMeters : telemetry.distanceMeters,
        crashed: telemetry.crashed,
      },
      {
        id: 'practice-bot',
        name: bot.name,
        isLocal: false,
        isBot: true,
        finished: bot.finished,
        finishTimeSeconds: bot.finishTimeSeconds,
        checkpointIndex: bot.checkpointIndex,
        distanceMeters: bot.distanceMeters,
        crashed: bot.crashed,
      },
    ];
    entries.sort((a, b) => {
      if (a.finished && b.finished) {
        return (a.finishTimeSeconds ?? 9999) - (b.finishTimeSeconds ?? 9999);
      }
      if (a.finished) return -1;
      if (b.finished) return 1;
      if (b.checkpointIndex !== a.checkpointIndex) {
        return b.checkpointIndex - a.checkpointIndex;
      }
      return b.distanceMeters - a.distanceMeters;
    });
    return entries.map((entry, idx) => ({
      ...entry,
      rank: idx + 1,
    }));
  }, [
    activeMatchId,
    inMenu,
    telemetry.practiceBot,
    telemetry.circuitFinished,
    telemetry.elapsedSeconds,
    telemetry.currentCheckpointIndex,
    telemetry.distanceMeters,
    telemetry.crashed,
    profile?.displayName,
    authUser?.displayName,
    raceCompleted,
    finishLapSeconds,
    finishDistanceMeters,
  ]);

  const soloLiveRank = useMemo(() => {
    const idx = soloStandingsRows.findIndex((r) => r.isLocal);
    return idx >= 0 ? idx + 1 : 1;
  }, [soloStandingsRows]);

  const nextCheckpoint = city.checkpoints[telemetry.currentCheckpointIndex];
  const distToNext = nextCheckpoint
    ? Math.round(
        Math.hypot(nextCheckpoint.x - telemetry.playerX, nextCheckpoint.z - telemetry.playerZ)
      )
    : 0;

  const circuitElevationSvg = useMemo(() => {
    const path = city.circuitPath;
    if (!path || path.length < 3) return null;
    const heights = path.map((p) => sampleGroundHeight(city.elevation, p.x, p.z));
    const minH = Math.min(...heights);
    const maxH = Math.max(...heights);
    const span = Math.max(10, maxH - minH);
    const w = 220;
    const h = 30;
    const coords = heights.map((val, idx) => ({
      x: (idx / (heights.length - 1)) * w,
      y: h - 3 - ((val - minH) / span) * (h - 6),
    }));
    const pts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`);
    const areaD = `M0,${h} L${pts.join(' L')} L${w},${h} Z`;
    const lineD = `M${pts.join(' L')}`;
    return {
      w,
      h,
      areaD,
      lineD,
      coords,
      minAbs: Math.round(city.elevation.minRealElevation + minH),
      maxAbs: Math.round(city.elevation.minRealElevation + maxH),
    };
  }, [city]);

  const cameraLabel =
    cameraMode === 'chase'
      ? 'Persecución'
      : cameraMode === 'first-person'
      ? 'Manillar 1ª P.'
      : 'Cinematográfica';

  const timeLabel =
    timeOfDay === 'morning' ? 'Día' : timeOfDay === 'sunset' ? 'Atardecer' : 'Nocturno';

  const canvasLoadout = inMenu ? previewLoadout : equippedLoadout;
  const isMultiplayerRace = Boolean(!inMenu && activeMatchId && activeMatch);
  const showFinishScreen =
    !inMenu && (raceCompleted || telemetry.circuitFinished || (isMultiplayerRace && activeMatch?.status === 'finished'));

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-slate-950 text-slate-100">
      {/* Full-viewport 3D WebGL World */}
      <BikeWorldCanvas
        city={city}
        cameraMode={cameraMode}
        timeOfDay={timeOfDay}
        gameMode={gameMode}
        loadout={canvasLoadout}
        isMenuActive={inMenu}
        showRiderInMenu={showRiderInMenu}
        audioEngine={audioEngine}
        virtualInputRef={virtualInputRef}
        gearCommandRef={gearCommandRef}
        autoGear={autoGear}
        onToggleAutoGear={toggleAutoGear}
        onBrakeCancelAutoPedal={cancelAutoPedalOnBrake}
        remotePlayers={remotePlayers}
        localSlotIndex={localGridSlot}
        matchId={isMultiplayerRace ? activeMatchId : null}
        countdownActive={countdownSeconds > 0}
        onTelemetry={handleTelemetryUpdate}
        onLivePositionSync={handleLivePositionSync}
        onCircuitFinished={handleCircuitFinished}
        onCameraCycle={cycleCamera}
        onToggleDock={toggleDock}
      />

      {/* Fullscreen Non-Blocking Screen Effects for Red Bull Turbo & Cambur 360° */}
      {!inMenu && !showFinishScreen && countdownSeconds <= 0 && (
        <>
          {telemetry.activeBonus === 'speed_boost' && telemetry.bonusTimer > 0 && (
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 z-10 overflow-hidden"
            >
              <div
                className="absolute inset-0 animate-turbo-pulse"
                style={{
                  background:
                    'radial-gradient(circle at center, transparent 52%, rgba(14,165,233,0.22) 78%, rgba(56,189,248,0.52) 100%)',
                }}
              />
              <div
                className="absolute -inset-24 animate-turbo-streaks opacity-45"
                style={{
                  background:
                    'repeating-conic-gradient(from 0deg, rgba(56,189,248,0) 0deg 8deg, rgba(125,211,252,0.34) 8.5deg 10deg, rgba(56,189,248,0) 10.5deg 20deg)',
                  maskImage: 'radial-gradient(circle at center, transparent 48%, black 85%)',
                  WebkitMaskImage:
                    'radial-gradient(circle at center, transparent 48%, black 85%)',
                }}
              />
              <div className="absolute top-16 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-500/20 border border-sky-300/60 text-sky-200 text-[11px] font-extrabold tracking-widest uppercase">
                <Zap className="w-3.5 h-3.5 text-sky-300" />
                TURBO ACTIVO
              </div>
            </div>
          )}

          {telemetry.spin360Timer > 0 && (
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 z-10 overflow-hidden"
            >
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'radial-gradient(circle at center, transparent 46%, rgba(234,179,8,0.28) 76%, rgba(250,204,21,0.58) 100%)',
                }}
              />
              <div
                className="absolute -inset-20 animate-cambur-swirl opacity-55"
                style={{
                  background:
                    'repeating-conic-gradient(from 0deg, rgba(250,204,21,0) 0deg 18deg, rgba(254,240,138,0.42) 20deg 26deg, rgba(250,204,21,0) 28deg 45deg)',
                  maskImage: 'radial-gradient(circle at center, transparent 44%, black 86%)',
                  WebkitMaskImage:
                    'radial-gradient(circle at center, transparent 44%, black 86%)',
                }}
              />
            </div>
          )}

          {telemetry.activeHazard === 'water' && (
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 z-10 overflow-hidden"
            >
              <div
                className="absolute inset-0 animate-water-ripple"
                style={{
                  background:
                    'radial-gradient(circle at center, transparent 50%, rgba(14,116,144,0.34) 78%, rgba(56,189,248,0.56) 100%)',
                }}
              />
              {[
                { left: '8%', top: '14%', delay: '0s' },
                { left: '19%', top: '68%', delay: '0.25s' },
                { left: '84%', top: '18%', delay: '0.15s' },
                { left: '90%', top: '62%', delay: '0.4s' },
                { left: '30%', top: '82%', delay: '0.55s' },
                { left: '72%', top: '79%', delay: '0.32s' },
              ].map((drop, idx) => (
                <span
                  key={idx}
                  className="absolute w-2.5 h-5 rounded-full bg-sky-200/65 animate-water-drop"
                  style={{ left: drop.left, top: drop.top, animationDelay: drop.delay }}
                />
              ))}
              <div className="absolute top-16 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-cyan-950/90 border border-cyan-300/60 text-cyan-200 text-[11px] font-extrabold tracking-wider uppercase shadow-lg whitespace-nowrap">
                Charco de Agua · Velocidad Reducida
              </div>
            </div>
          )}

          {telemetry.activeHazard === 'stones' && (
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 z-10 overflow-hidden animate-stone-shake"
            >
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'radial-gradient(circle at center, transparent 52%, rgba(120,90,56,0.32) 80%, rgba(180,120,62,0.52) 100%)',
                }}
              />
              <div className="absolute top-16 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-amber-950/90 border border-amber-400/60 text-amber-200 text-[11px] font-extrabold tracking-wider uppercase shadow-lg whitespace-nowrap">
                Camino de Piedras · Terreno Irregular
              </div>
            </div>
          )}
        </>
      )}

      {/* LA FUGA Start & Multiplayer Lobby Menu */}
      {inMenu && (
        <MainMenuOverlay
          city={city}
          equippedLoadout={equippedLoadout}
          showRider={showRiderInMenu}
          isAuthenticated={Boolean(authUser)}
          userDisplayName={profile?.displayName ?? authUser?.displayName ?? null}
          profile={profile}
          playMode={playMode}
          selectedPhase={selectedPhase}
          selectedTeam={selectedTeam}
          waitingRooms={waitingRooms}
          activeMatch={activeMatch}
          matchPlayers={matchPlayers}
          leaderboardEntries={leaderboardEntries}
          currentUid={authUser?.uid ?? null}
          busy={busy}
          errorMsg={uiError}
          onToggleShowRider={() => setShowRiderInMenu((v) => !v)}
          onSelectPlayMode={setPlayMode}
          onStartSoloPractice={handleStartSoloPractice}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
          onSelectPhase={setSelectedPhase}
          onSelectTeam={setSelectedTeam}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onJoinByCode={handleJoinByCode}
          onSwitchLobbyTeam={handleSwitchLobbyTeam}
          onPayAndReady={handlePayAndReady}
          onLeaveRoom={handleLeaveWaitingRoom}
          onOpenCoinShop={() => {
            setUiError(null);
            setCoinShopOpen(true);
          }}
          onOpenMods={() => {
            if (activeMatch) return;
            setUiError(null);
            setPreviewLoadout(equippedLoadout);
            setModsModalOpen(true);
          }}
          streakStatus={streakStatus}
          onOpenDailyStreak={() => {
            setUiError(null);
            setLastStreakClaimResult(null);
            setStreakNowMs(Date.now());
            setStreakModalOpen(true);
          }}
          onRefreshRooms={() => void loadWaitingRooms(true)}
          refreshingRooms={refreshingRooms}
          onOpenRankingTab={() => void loadLeaderboard(false)}
          onRefreshLeaderboard={() => void loadLeaderboard(true)}
          refreshingLeaderboard={refreshingLeaderboard}
        />
      )}

      {/* Separate Modifications Modal (Personaje, Bicicleta y Piezas) */}
      <ModificationsModal
        open={inMenu && !activeMatch && modsModalOpen}
        equippedLoadout={equippedLoadout}
        previewLoadout={previewLoadout}
        isAuthenticated={Boolean(authUser)}
        profile={profile}
        busy={busy}
        errorMsg={uiError}
        onClose={() => {
          setPreviewLoadout(equippedLoadout);
          setModsModalOpen(false);
        }}
        onSignIn={handleSignIn}
        onOpenCoinShop={() => {
          setUiError(null);
          setCoinShopOpen(true);
        }}
        onPreviewLoadout={setPreviewLoadout}
        onEquipLoadout={handleEquipLoadout}
        onPurchaseItem={handlePurchaseItem}
        onSaveCustomName={handleSaveCustomName}
        onOpenDailyStreak={() => {
          setUiError(null);
          setLastStreakClaimResult(null);
          setStreakNowMs(Date.now());
          setStreakModalOpen(true);
        }}
      />

      {/* Separate Daily Streak Modal (24h Coins + Vaquero 4-Part Skin) */}
      <DailyStreakModal
        open={inMenu && streakModalOpen}
        isAuthenticated={Boolean(authUser)}
        coins={profile?.coins ?? 0}
        streakStatus={streakStatus}
        lastClaimResult={lastStreakClaimResult}
        busy={busy}
        errorMsg={uiError}
        onClose={() => setStreakModalOpen(false)}
        onSignIn={handleSignIn}
        onClaimReward={handleClaimDailyStreak}
        onOpenMods={() => {
          if (activeMatch) return;
          setUiError(null);
          setPreviewLoadout(equippedLoadout);
          setModsModalOpen(true);
        }}
      />

      {/* Separate Coin Store Modal (PagoMóvil BDV 0102 + BCV Rate + Firebase Validator) */}
      <CoinShopModal
        open={inMenu && coinShopOpen}
        coins={profile?.coins ?? 0}
        isAuthenticated={Boolean(authUser)}
        isAdmin={isAdminValidator}
        userRequests={userPagoMovilRequests}
        adminPendingRequests={adminPendingPagoMovil}
        adminApprovedRequests={adminApprovedPagoMovil}
        busy={busy}
        errorMsg={uiError}
        onClose={() => setCoinShopOpen(false)}
        onSignIn={handleSignIn}
        onSubmitPagoMovil={handleSubmitPagoMovil}
        onApprovePagoMovil={handleApprovePagoMovil}
        onRejectPagoMovil={handleRejectPagoMovil}
        onOpenAdminTab={() => setCoinShopAdminOpened(true)}
        onRefreshShopData={() => void loadUserPagoMovilData(true)}
        refreshingShop={refreshingShop}
        onRefreshAdminData={() => void loadAdminPagoMovilData(true)}
        refreshingAdmin={refreshingAdmin}
      />

      {/* Responsive Top HUD during active race (hidden once finish menu takes over) */}
      {!inMenu && !showFinishScreen && (
        <div className="pointer-events-none fixed top-2.5 inset-x-2.5 sm:top-4 sm:inset-x-4 z-20 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-4">
          {/* Top Action Controls (+ Desktop Minimap) */}
          <div className="order-1 sm:order-2 flex flex-col items-stretch sm:items-end gap-3 shrink-0">
            <div className="pointer-events-auto flex items-center justify-between sm:justify-end gap-1.5 sm:gap-2 flex-wrap">
              {!confirmAbandon ? (
                <button
                  type="button"
                  onClick={() => setConfirmAbandon(true)}
                  className="px-2.5 py-1.5 sm:px-3 sm:py-2 bg-rose-950/90 hover:bg-rose-900 text-rose-200 border border-rose-500/40 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5 text-rose-400" />
                  Abandonar partida
                </button>
              ) : (
                <div className="flex items-center gap-1.5 bg-slate-950/95 border border-rose-500/50 rounded-lg px-2 py-1">
                  <button
                    type="button"
                    onClick={handleAbandonMatch}
                    className="px-2 py-1 bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold rounded"
                  >
                    Sí, abandonar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmAbandon(false)}
                    className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-medium rounded"
                  >
                    Seguir
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={cycleCamera}
                className="px-2.5 py-1.5 sm:px-3 sm:py-2 bg-slate-950/90 hover:bg-slate-900 text-slate-100 border border-white/15 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
                title="Cambiar cámara (C)"
              >
                <Camera className="w-3.5 h-3.5 text-sky-400" />
                <span className="hidden sm:inline">{cameraLabel}</span>
              </button>

              <button
                type="button"
                onClick={cycleTimeOfDay}
                className="px-2.5 py-1.5 sm:px-3 sm:py-2 bg-slate-950/90 hover:bg-slate-900 text-slate-100 border border-white/15 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
                title="Cambiar iluminación"
              >
                {timeOfDay === 'morning' ? (
                  <Sun className="w-3.5 h-3.5 text-amber-300" />
                ) : timeOfDay === 'sunset' ? (
                  <Sunset className="w-3.5 h-3.5 text-orange-400" />
                ) : (
                  <Moon className="w-3.5 h-3.5 text-indigo-300" />
                )}
                <span className="hidden md:inline">{timeLabel}</span>
              </button>

              <button
                type="button"
                onClick={toggleMute}
                className="p-1.5 sm:p-2 bg-slate-950/90 hover:bg-slate-900 text-slate-100 border border-white/15 rounded-lg transition-colors shrink-0"
                aria-label={muted ? 'Activar audio' : 'Silenciar audio'}
                title={muted ? 'Activar audio' : 'Silenciar audio'}
              >
                {muted ? (
                  <VolumeX className="w-4 h-4 text-slate-400" />
                ) : (
                  <Volume2 className="w-4 h-4 text-emerald-400" />
                )}
              </button>
            </div>

            {/* Real-time OSM Radar Minimap (desktop / tablet) */}
            <div className="pointer-events-auto hidden sm:block">
              <Minimap
                city={city}
                playerX={telemetry.playerX}
                playerZ={telemetry.playerZ}
                heading={telemetry.heading}
                currentCheckpointIndex={telemetry.currentCheckpointIndex}
                circuitFinished={telemetry.circuitFinished}
                gameMode={gameMode}
                remotePlayers={remotePlayers}
              />
            </div>
          </div>

          {/* Telemetry, Live Standing & Circuit Progress */}
          <div className="order-2 sm:order-1 flex flex-col gap-1.5 sm:gap-2.5 w-full sm:w-auto sm:max-w-md min-w-0">
            <div className="pointer-events-auto bg-slate-950/85 border border-white/15 rounded-xl px-3 py-2 sm:px-4 sm:py-3 shadow-xl">
              <div className="flex items-baseline justify-between gap-3">
                <div className="min-w-0">
                  <h1 className="text-xs sm:text-sm font-semibold font-display text-white tracking-tight truncate">
                    {city.name}
                  </h1>
                  <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-slate-400 mt-0.5 truncate">
                    <span className="truncate">{telemetry.activeRoadName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums shrink-0">{telemetry.altitudeMeters} m</span>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="text-2xl sm:text-3xl font-bold font-display tabular-nums leading-none text-white">
                    {telemetry.speedKmh}
                    <span className="text-[11px] sm:text-xs font-medium text-slate-400 ml-1">
                      km/h
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-1.5 pt-1.5 sm:mt-2.5 sm:pt-2.5 border-t border-white/10 flex items-center justify-between gap-3 text-[11px] sm:text-xs tabular-nums">
                <div className="flex items-center gap-2 sm:gap-3 text-slate-300">
                  <span>
                    Pend.{' '}
                    <strong
                      className={
                        telemetry.slopePercent >= 5
                          ? 'text-amber-400'
                          : telemetry.slopePercent <= -4
                          ? 'text-emerald-400'
                          : 'text-white'
                      }
                    >
                      {telemetry.slopePercent > 0
                        ? `+${telemetry.slopePercent}%`
                        : `${telemetry.slopePercent}%`}
                    </strong>
                  </span>
                  <span aria-hidden="true" className="text-slate-600">
                    /
                  </span>
                  <span>
                    Marcha <strong className="text-amber-400 font-mono">{telemetry.gear}</strong>
                  </span>
                </div>
                <div className="text-slate-300 font-mono shrink-0">
                  {telemetry.distanceMeters} m
                </div>
              </div>
            </div>

            {/* Live Race Standing Strip (Multiplayer OR Solo vs 8/10 Bot) */}
            {isMultiplayerRace && liveStanding && localMatchPlayer ? (
              <div className="pointer-events-auto bg-slate-950/85 border border-white/15 rounded-xl px-3 py-1.5 sm:px-4 sm:py-2 shadow-lg flex items-center justify-between gap-3 text-[11px] sm:text-xs tabular-nums">
                <div className="flex items-center gap-2">
                  <Trophy className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="font-bold text-white">
                    Posición #{liveStanding.rank} / {liveStanding.total}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: TEAM_CONFIG[localMatchPlayer.team].colorHex }}
                  />
                  <span className="text-slate-300 font-medium">
                    {TEAM_CONFIG[localMatchPlayer.team].name}
                  </span>
                </div>
              </div>
            ) : !isMultiplayerRace && telemetry.practiceBot ? (
              <div className="pointer-events-auto bg-slate-950/85 border border-amber-400/25 rounded-xl px-3 py-1.5 sm:px-4 sm:py-2 shadow-lg flex items-center justify-between gap-3 text-[11px] sm:text-xs tabular-nums">
                <div className="flex items-center gap-2">
                  <Trophy
                    className={`w-3.5 h-3.5 shrink-0 ${
                      soloLiveRank === 1 ? 'text-amber-400' : 'text-slate-400'
                    }`}
                  />
                  <span className="font-bold text-white">Posición #{soloLiveRank} / 2</span>
                </div>
                <span className="text-slate-300 truncate">
                  vs <strong className="text-amber-300">{telemetry.practiceBot.name}</strong> (
                  {telemetry.practiceBot.finished
                    ? 'Meta'
                    : `Ctrl ${telemetry.practiceBot.checkpointIndex + 1}/${
                        telemetry.totalCheckpoints
                      }`}
                  )
                </span>
              </div>
            ) : null}

            {/* Circuit Progress Strip */}
            {gameMode === 'circuit' && (
              <div className="pointer-events-auto bg-slate-950/85 border border-white/15 rounded-xl px-3 py-1.5 sm:px-4 sm:py-2.5 shadow-lg flex flex-col gap-2 text-[11px] sm:text-xs tabular-nums">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                    <Flag className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="text-slate-200 truncate">
                      {telemetry.circuitFinished
                        ? 'Circuito completado'
                        : `Control ${telemetry.currentCheckpointIndex + 1}/${
                            telemetry.totalCheckpoints
                          } · ${distToNext} m`}
                    </span>
                  </div>
                  <span className="font-mono font-semibold text-white shrink-0">
                    {formatClock(telemetry.elapsedSeconds)}
                  </span>
                </div>
                {circuitElevationSvg && (
                  <div className="hidden sm:flex items-center gap-2 pt-1 border-t border-white/10">
                    <span className="text-[10px] text-slate-400 shrink-0 font-mono">
                      {circuitElevationSvg.minAbs}–{circuitElevationSvg.maxAbs}m
                    </span>
                    <svg
                      viewBox={`0 0 ${circuitElevationSvg.w} ${circuitElevationSvg.h}`}
                      className="w-full h-6 overflow-visible"
                      aria-hidden="true"
                    >
                      <path d={circuitElevationSvg.areaD} fill="rgba(14, 165, 233, 0.25)" />
                      <path
                        d={circuitElevationSvg.lineD}
                        fill="none"
                        stroke="#38bdf8"
                        strokeWidth="1.6"
                      />
                      {(() => {
                        const ratio =
                          telemetry.currentCheckpointIndex /
                          Math.max(1, telemetry.totalCheckpoints - 1);
                        const idx = Math.min(
                          circuitElevationSvg.coords.length - 1,
                          Math.round(ratio * (circuitElevationSvg.coords.length - 1))
                        );
                        const pt = circuitElevationSvg.coords[idx];
                        return <circle cx={pt.x} cy={pt.y} r="3" fill="#f59e0b" />;
                      })()}
                    </svg>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Unified "¡GLORIA!" Race Finished Standings Modal */}
      {showFinishScreen && (
        <div className="fixed inset-0 z-40 bg-slate-950/90 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="relative w-full max-w-lg bg-slate-950/98 border border-amber-400/60 rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4 overflow-hidden animate-glory-pop my-auto">
            {/* Subtle Gold Confetti Dots */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-36 overflow-hidden">
              {[
                { left: '10%', delay: '0s', color: '#fbbf24' },
                { left: '24%', delay: '0.35s', color: '#38bdf8' },
                { left: '42%', delay: '0.7s', color: '#34d399' },
                { left: '58%', delay: '0.2s', color: '#f59e0b' },
                { left: '76%', delay: '0.55s', color: '#f43f5e' },
                { left: '90%', delay: '0.85s', color: '#fde047' },
              ].map((dot, idx) => (
                <span
                  key={idx}
                  className="absolute top-1 w-2 h-2 rounded-sm animate-glory-confetti"
                  style={{
                    left: dot.left,
                    animationDelay: dot.delay,
                    backgroundColor: dot.color,
                  }}
                />
              ))}
            </div>

            {/* Header with Spinning ¡GLORIA! Trophy Sunburst */}
            <div className="relative flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="relative w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-400/50 flex items-center justify-center shrink-0 overflow-hidden">
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 animate-glory-rays opacity-60"
                    style={{
                      background:
                        'repeating-conic-gradient(from 0deg, rgba(251,191,36,0.35) 0deg 18deg, transparent 18deg 36deg)',
                    }}
                  />
                  {(!isMultiplayerRace && soloLiveRank === 1) ||
                  (isMultiplayerRace &&
                    (multiplayerOutcome?.place ?? liveStanding?.rank ?? 1) === 1) ? (
                    <Crown className="relative w-6 h-6 text-amber-300 drop-shadow" />
                  ) : (
                    <Trophy className="relative w-6 h-6 text-amber-400 drop-shadow" />
                  )}
                </div>

                <div>
                  <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/50 text-[10px] font-black uppercase tracking-[0.18em] text-amber-300">
                    <Sparkles className="w-3 h-3 text-amber-300" />
                    ¡GLORIA EN LA META!
                  </div>
                  <h2 className="text-xl sm:text-2xl font-extrabold font-display text-white mt-1 leading-tight">
                    {isMultiplayerRace
                      ? `${multiplayerOutcome?.place ?? liveStanding?.rank ?? 1}º Lugar · Multijugador`
                      : `${soloLiveRank}º Lugar · ${
                          soloLiveRank === 1 ? '¡Victoria sobre el Bot!' : 'Meta Completada'
                        }`}
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {city.name} ·{' '}
                    {isMultiplayerRace
                      ? `Fase ${activeMatch?.phaseSize ?? 3} Jugadores`
                      : 'Solo Práctica vs Bot 8/10'}
                  </p>
                </div>
              </div>

              {isMultiplayerRace && multiplayerOutcome && multiplayerOutcome.prize > 0 && (
                <div className="px-3 py-1.5 bg-amber-500/20 border border-amber-400/60 rounded-xl text-xs font-extrabold text-amber-300 flex items-center gap-1.5 tabular-nums shrink-0">
                  <Coins className="w-4 h-4 text-amber-400" />
                  +{multiplayerOutcome.prize.toLocaleString()}
                </div>
              )}
            </div>

            {/* Summary Stats Grid */}
            <div className="relative grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="bg-slate-900/90 border border-white/10 rounded-xl p-2.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  Posición
                </div>
                <div className="text-base font-extrabold font-display text-amber-300 mt-0.5 tabular-nums">
                  {isMultiplayerRace
                    ? `#${multiplayerOutcome?.place ?? liveStanding?.rank ?? 1}/${
                        liveStanding?.total ?? activeMatch?.phaseSize ?? 3
                      }`
                    : `#${soloLiveRank}/2`}
                </div>
              </div>

              <div className="bg-slate-900/90 border border-white/10 rounded-xl p-2.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  Recorrido
                </div>
                <div className="text-base font-extrabold font-mono text-emerald-300 mt-0.5 tabular-nums">
                  {formatClock(finishLapSeconds > 0 ? finishLapSeconds : telemetry.elapsedSeconds)}
                </div>
              </div>

              <div className="bg-slate-900/90 border border-white/10 rounded-xl p-2.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  Tiempo Total
                </div>
                <div className="text-base font-extrabold font-mono text-sky-300 mt-0.5 tabular-nums">
                  {formatClock(finishPlaySeconds > 0 ? finishPlaySeconds : telemetry.elapsedSeconds)}
                </div>
              </div>

              <div className="bg-slate-900/90 border border-white/10 rounded-xl p-2.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  Distancia
                </div>
                <div className="text-base font-extrabold font-mono text-white mt-0.5 tabular-nums">
                  {(
                    (finishDistanceMeters > 0 ? finishDistanceMeters : telemetry.distanceMeters) /
                    1000
                  ).toFixed(2)}{' '}
                  km
                </div>
              </div>
            </div>

            {/* Animated ¡GLORIA! Standings Table */}
            <div className="relative space-y-2 bg-slate-900/80 border border-white/10 rounded-xl p-3">
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider font-bold text-amber-300">
                <span className="flex items-center gap-1.5">
                  <Medal className="w-3.5 h-3.5 text-amber-400" />
                  Tabla de Posiciones · ¡GLORIA!
                </span>
                <span className="text-slate-400 font-medium">
                  {isMultiplayerRace ? 'Premio al 1º Lugar' : 'Duelo de Práctica'}
                </span>
              </div>

              {isMultiplayerRace ? (
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                  {multiplayerStandingsRows.map((row, idx) => (
                    <div
                      key={row.uid}
                      style={{ animationDelay: `${idx * 80}ms` }}
                      className={`animate-glory-row flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-xs ${
                        row.rank === 1
                          ? 'bg-amber-500/15 border-amber-400/50 text-amber-100'
                          : row.isLocal
                          ? 'bg-emerald-500/15 border-emerald-400/40 text-white'
                          : 'bg-slate-950/75 border-white/10 text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-6 h-6 rounded-full font-extrabold text-[11px] flex items-center justify-center shrink-0 tabular-nums ${
                            row.rank === 1
                              ? 'bg-amber-400 text-slate-950'
                              : row.rank === 2
                              ? 'bg-slate-300 text-slate-950'
                              : row.rank === 3
                              ? 'bg-amber-700 text-amber-100'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          {row.rank}º
                        </span>
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: TEAM_CONFIG[row.team].colorHex }}
                        />
                        <span className="font-bold truncate">
                          {row.name}
                          {row.isLocal ? ' (Tú)' : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 text-[11px] tabular-nums">
                        {row.prizeCoins > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold flex items-center gap-1">
                            <Coins className="w-3 h-3" />
                            {row.prizeCoins.toLocaleString()}
                          </span>
                        )}
                        <span className={row.finished ? 'text-emerald-300 font-semibold' : 'text-slate-400'}>
                          {row.finished
                            ? 'En Meta'
                            : `Ctrl ${row.checkpointIndex + 1}/${telemetry.totalCheckpoints}`}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {soloStandingsRows.map((row, idx) => (
                    <div
                      key={row.id}
                      style={{ animationDelay: `${idx * 90}ms` }}
                      className={`animate-glory-row flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-xs ${
                        row.rank === 1
                          ? 'bg-amber-500/15 border-amber-400/50 text-amber-100'
                          : 'bg-slate-950/75 border-white/10 text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-6 h-6 rounded-full font-extrabold text-[11px] flex items-center justify-center shrink-0 tabular-nums ${
                            row.rank === 1
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-slate-300 text-slate-950'
                          }`}
                        >
                          {row.rank}º
                        </span>
                        <span className="font-bold truncate">
                          {row.name}
                          {row.isLocal ? ' (Tú)' : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono tabular-nums">
                        {row.finished && row.finishTimeSeconds !== null ? (
                          <span className="text-emerald-300 font-bold">
                            {formatClock(row.finishTimeSeconds)}
                          </span>
                        ) : (
                          <span className="text-slate-400">
                            Ctrl {row.checkpointIndex + 1}/{telemetry.totalCheckpoints} ·{' '}
                            {Math.round(row.distanceMeters)}m
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Action: Always return to main menu so players must form a group and pay again to ride */}
            <div className="relative pt-1">
              <button
                type="button"
                onClick={handleAbandonMatch}
                className="w-full py-3 px-4 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm rounded-xl transition-colors shadow-lg"
              >
                Volver al Menú Principal
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Drift, Crash & Red Bull Powerup / Spin Alert Pill during active race */}
      {!inMenu && !showFinishScreen && countdownSeconds <= 0 && (telemetry.crashed || telemetry.spin360Timer > 0 || telemetry.activeBonus || telemetry.driftIntensity > 0.36) && (
        <div className="fixed inset-x-0 top-24 sm:top-20 z-30 flex flex-col items-center gap-1.5 px-3 pointer-events-none">
          {telemetry.crashed ? (
            <div className="px-4 py-2 rounded-xl bg-rose-950/95 border border-rose-400/70 text-rose-100 text-xs sm:text-sm font-extrabold shadow-2xl tracking-wide">
              {telemetry.crashReason || '¡CAÍDA! Controla la velocidad en la curva'} · Recuperando...
            </div>
          ) : telemetry.spin360Timer > 0 ? (
            <div className="px-4 py-1.5 rounded-xl bg-amber-950/95 border border-yellow-400/80 text-yellow-200 text-xs sm:text-sm font-extrabold shadow-2xl">
              ¡Concha de Cambur! Girando 360° ({telemetry.spin360Timer.toFixed(1)}s) · Si tocas un rival solo lo frenas
            </div>
          ) : telemetry.driftIntensity > 0.72 ? (
            <div className="px-3.5 py-1.5 rounded-xl bg-rose-950/90 border border-rose-400/60 text-rose-200 text-xs font-bold shadow-xl">
              ¡DERRAPE CRÍTICO! Usa Freno para no chocar
            </div>
          ) : telemetry.driftIntensity > 0.36 ? (
            <div className="px-3.5 py-1.5 rounded-xl bg-amber-950/90 border border-amber-400/50 text-amber-200 text-xs font-bold shadow-xl">
              Derrapando en tierra
            </div>
          ) : null}

          {telemetry.activeBonus && (
            <div className="px-3.5 py-1.5 rounded-xl bg-sky-950/95 border border-sky-400/70 text-sky-100 text-xs font-extrabold shadow-xl">
              {telemetry.activeBonus === 'speed_boost' &&
                `RED BULL TURBO · Velocidad máxima (${telemetry.bonusTimer.toFixed(1)}s)`}
              {telemetry.activeBonus === 'wide_elbow' &&
                `SUPER CODAZO RED BULL · Área x2 golpeando hasta 3 rivales (${telemetry.bonusTimer.toFixed(1)}s)`}
              {telemetry.activeBonus === 'can_throw' &&
                'Lata Red Bull lista · Pulsa F o botón Lanzar Lata'}
              {telemetry.activeBonus === 'double_jump' &&
                `Salto Red Bull (${telemetry.bonusCharges}/2) · Pulsa F o Saltar sobre rivales`}
              {telemetry.activeBonus === 'banana_peel' &&
                'Concha de Cambur lista · Pulsa F o botón Soltar Cambur'}
            </div>
          )}
        </div>
      )}

      {/* Pre-Race 10-Second Starting Grid & Countdown Banner */}
      {!inMenu && !showFinishScreen && (countdownSeconds > 0 || goFlash) && (
        <div className="fixed inset-x-0 top-36 sm:top-20 z-30 flex justify-center px-3 pointer-events-none">
          <div className="bg-slate-950/92 border border-amber-400/50 rounded-2xl px-5 py-3.5 shadow-2xl text-center max-w-md w-full space-y-2">
            {countdownSeconds > 0 ? (
              <>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">
                  Línea de Inicio · Parrilla Aleatoria
                </div>
                <div className="text-4xl sm:text-5xl font-extrabold font-display text-white tabular-nums leading-none">
                  {countdownSeconds}s
                </div>
                <div className="text-xs text-slate-200">
                  Inicias en posición{' '}
                  <strong className="text-emerald-300 font-bold">#{localGridSlot + 1}</strong> ·
                  Prepárate para pedalear
                </div>
                {randomizedGridLineup.length > 0 && (
                  <div className="pt-2 border-t border-white/10 flex flex-wrap justify-center gap-1.5">
                    {randomizedGridLineup.map((slot) => (
                      <span
                        key={slot.uid}
                        className={`px-2 py-0.5 rounded text-[10px] font-medium flex items-center gap-1 ${
                          slot.uid === authUser?.uid
                            ? 'bg-emerald-500/25 border border-emerald-400/60 text-white'
                            : 'bg-slate-900 border border-white/10 text-slate-300'
                        }`}
                      >
                        <strong className="text-amber-300">#{slot.gridPos}</strong>
                        <span className="max-w-[82px] truncate">{slot.name}</span>
                      </span>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="text-2xl sm:text-3xl font-extrabold font-display text-emerald-400 tracking-wide">
                ¡INICIO! ¡A RODAR!
              </div>
            )}
          </div>
        </div>
      )}

      {/* Desktop Quick Bonus Action Button (when touch controls are hidden) */}
      {!inMenu &&
        !showFinishScreen &&
        !showTouchControls &&
        countdownSeconds <= 0 &&
        (telemetry.activeBonus === 'can_throw' ||
          telemetry.activeBonus === 'double_jump' ||
          telemetry.activeBonus === 'banana_peel') && (
          <div className="fixed bottom-24 right-5 z-20">
            <button
              type="button"
              onClick={() => {
                audioEngine.unlock();
                gearCommandRef.current.bonusTrigger += 1;
              }}
              className="px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-xs shadow-2xl border border-sky-200 transition-colors"
            >
              {telemetry.activeBonus === 'can_throw'
                ? 'Lanzar Lata (F)'
                : telemetry.activeBonus === 'double_jump'
                ? `Saltar (${telemetry.bonusCharges}/2) (F)`
                : 'Soltar Cambur (F)'}
            </button>
          </div>
        )}

      {/* Ergonomic Multi-Touch Controls: Left-Hand Steering (← →) & Right-Hand Sticky Pedal, Brake, Elbows, Gears & Bonus */}
      {!inMenu && !showFinishScreen && showTouchControls && (
        <div
          className={`fixed inset-x-2.5 sm:inset-x-5 z-20 flex items-end justify-between pointer-events-none transition-all duration-200 ${
            dockOpen ? 'bottom-[88px] sm:bottom-24' : 'bottom-12 sm:bottom-14'
          }`}
        >
          {/* Left-Hand Steering Cluster: ← and → side-by-side so right thumb stays free */}
          <div className="pointer-events-auto flex flex-col items-start gap-2">
            {/* Compact Gear Control right on screen for mobile/tablet */}
            <div className="flex items-center gap-1 bg-slate-950/88 border border-white/15 rounded-xl px-1.5 py-1 shadow-lg">
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  toggleAutoGear();
                }}
                className={`touch-none select-none px-2 py-1 rounded-lg text-[10px] font-bold transition-colors ${
                  autoGear
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                {autoGear ? 'Auto' : 'Manual'}
              </button>
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setAutoGear(false);
                  gearCommandRef.current.delta -= 1;
                }}
                className="touch-none select-none w-7 h-7 rounded-lg bg-slate-800 active:bg-amber-500 active:text-slate-950 text-slate-200 font-bold text-sm flex items-center justify-center"
                aria-label="Bajar marcha"
              >
                -
              </button>
              <span className="w-5 text-center font-mono font-extrabold text-xs text-amber-400 tabular-nums">
                {telemetry.gear}
              </span>
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setAutoGear(false);
                  gearCommandRef.current.delta += 1;
                }}
                className="touch-none select-none w-7 h-7 rounded-lg bg-slate-800 active:bg-amber-500 active:text-slate-950 text-slate-200 font-bold text-sm flex items-center justify-center"
                aria-label="Subir marcha"
              >
                +
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                {...makePointerHoldHandlers('left')}
                className="touch-none select-none w-16 h-16 sm:w-20 sm:h-16 rounded-2xl bg-slate-950/88 border border-white/25 text-white font-bold text-2xl active:bg-amber-500 active:text-slate-950 shadow-xl flex items-center justify-center"
                aria-label="Girar izquierda"
              >
                ←
              </button>
              <button
                type="button"
                {...makePointerHoldHandlers('right')}
                className="touch-none select-none w-16 h-16 sm:w-20 sm:h-16 rounded-2xl bg-slate-950/88 border border-white/25 text-white font-bold text-2xl active:bg-amber-500 active:text-slate-950 shadow-xl flex items-center justify-center"
                aria-label="Girar derecha"
              >
                →
              </button>
            </div>
          </div>

          {/* Right-Hand Action Cluster: Bonus, Elbows (instant onPointerDown), Sprint, Brake & Sticky Pedal */}
          <div className="pointer-events-auto flex flex-col items-end gap-2">
            {/* Usable Red Bull Bonus button + Sprint */}
            <div className="flex items-center gap-1.5">
              {(telemetry.activeBonus === 'can_throw' ||
                telemetry.activeBonus === 'double_jump' ||
                telemetry.activeBonus === 'banana_peel') &&
                countdownSeconds <= 0 && (
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      audioEngine.unlock();
                      gearCommandRef.current.bonusTrigger += 1;
                    }}
                    className="touch-none select-none px-3.5 py-2 rounded-xl bg-sky-500 active:bg-sky-300 text-slate-950 font-extrabold text-xs shadow-xl border border-sky-200"
                  >
                    {telemetry.activeBonus === 'can_throw'
                      ? 'Lanzar Lata'
                      : telemetry.activeBonus === 'double_jump'
                      ? `Saltar (${telemetry.bonusCharges}/2)`
                      : 'Soltar Cambur'}
                  </button>
                )}

              <button
                type="button"
                {...makePointerHoldHandlers('sprint')}
                className="touch-none select-none px-3 py-2 rounded-xl bg-slate-950/90 border border-sky-400/45 text-sky-300 font-bold text-[11px] shadow-lg active:bg-sky-500 active:text-slate-950"
              >
                Sprint
              </button>
            </div>

            {/* Instant Multi-Touch Elbows (works simultaneously while holding ← or →!) */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={telemetry.elbowCooldownRatio > 0 || countdownSeconds > 0}
                onPointerDown={(e) => {
                  e.preventDefault();
                  if (telemetry.elbowCooldownRatio > 0 || countdownSeconds > 0) return;
                  audioEngine.unlock();
                  gearCommandRef.current.elbowDir = -1;
                }}
                className={`touch-none select-none px-3 py-2 rounded-xl border font-bold text-[11px] shadow-lg transition-colors ${
                  telemetry.activeBonus === 'wide_elbow'
                    ? 'bg-sky-950/95 border-sky-400 text-sky-200 active:bg-sky-400 active:text-slate-950'
                    : 'bg-slate-950/90 border-amber-400/45 text-amber-300 active:bg-amber-500 active:text-slate-950'
                } disabled:opacity-45`}
              >
                Codazo ←
              </button>
              <button
                type="button"
                disabled={telemetry.elbowCooldownRatio > 0 || countdownSeconds > 0}
                onPointerDown={(e) => {
                  e.preventDefault();
                  if (telemetry.elbowCooldownRatio > 0 || countdownSeconds > 0) return;
                  audioEngine.unlock();
                  gearCommandRef.current.elbowDir = 1;
                }}
                className={`touch-none select-none px-3 py-2 rounded-xl border font-bold text-[11px] shadow-lg transition-colors ${
                  telemetry.activeBonus === 'wide_elbow'
                    ? 'bg-sky-950/95 border-sky-400 text-sky-200 active:bg-sky-400 active:text-slate-950'
                    : 'bg-slate-950/90 border-amber-400/45 text-amber-300 active:bg-amber-500 active:text-slate-950'
                } disabled:opacity-45`}
              >
                Codazo →
              </button>
            </div>

            {/* Brake (unlatches Pedal) + Sticky Pedal Toggle */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                {...makePointerHoldHandlers('brake', cancelAutoPedalOnBrake)}
                className="touch-none select-none px-4 sm:px-5 h-16 rounded-2xl bg-slate-950/90 border border-rose-400/40 text-rose-300 font-bold text-xs sm:text-sm active:bg-rose-500 active:text-white shadow-xl"
              >
                Freno
              </button>
              <button
                type="button"
                onContextMenu={(e) => e.preventDefault()}
                onPointerDown={(e) => {
                  e.preventDefault();
                  audioEngine.unlock();
                  setAutoPedal((prev) => !prev);
                }}
                className={`touch-none select-none px-4 sm:px-6 h-16 rounded-2xl font-extrabold text-xs sm:text-sm shadow-xl border transition-colors ${
                  autoPedal
                    ? 'bg-emerald-500 border-emerald-200 text-slate-950'
                    : 'bg-amber-500 border-amber-300 text-slate-950 active:bg-amber-400'
                }`}
              >
                {autoPedal ? 'Pedal: ON' : 'Pedalear'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Collapsible Bottom Control Dock */}
      {!inMenu && !showFinishScreen && (
        <div
          className="fixed bottom-2 sm:bottom-4 left-1/2 z-20 transition-transform duration-200"
          style={{
            transform: dockOpen ? 'translate(-50%, 0)' : 'translate(-50%, calc(100% - 30px))',
            maxWidth: 'min(940px, 95vw)',
            width: 'max-content',
          }}
        >
          <div className="flex justify-center">
            <button
              type="button"
              onClick={toggleDock}
              className="px-3 py-1 bg-slate-950/90 border border-b-0 border-white/15 rounded-t-lg text-[11px] font-medium text-slate-300 hover:text-white flex items-center gap-1 whitespace-nowrap"
            >
              {dockOpen ? (
                <>
                  <ChevronDown className="w-3.5 h-3.5" /> Ocultar barra{' '}
                  <span className="hidden sm:inline">(H)</span>
                </>
              ) : (
                <>
                  <ChevronUp className="w-3.5 h-3.5" /> Marchas y Opciones{' '}
                  <span className="hidden sm:inline">(H)</span>
                </>
              )}
            </button>
          </div>

          <div className="bg-slate-950/92 border border-white/15 rounded-xl px-2.5 py-1.5 sm:px-4 sm:py-2.5 shadow-2xl flex items-center justify-start sm:justify-center gap-2.5 sm:gap-4 overflow-x-auto max-w-[95vw]">
            {/* Gear Shifter + Universal Auto-Gear Toggle */}
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              <button
                type="button"
                onClick={toggleAutoGear}
                className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors ${
                  autoGear
                    ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-300'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border border-white/10'
                }`}
                title="Alternar marcha automática (G)"
              >
                {autoGear ? 'Auto' : 'Manual'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAutoGear(false);
                  gearCommandRef.current.delta -= 1;
                }}
                className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
                aria-label="Bajar marcha"
                title="Bajar marcha (Q)"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="w-5 sm:w-6 text-center font-mono font-bold text-xs sm:text-sm text-amber-400 tabular-nums">
                {telemetry.gear}
              </span>
              <button
                type="button"
                onClick={() => {
                  setAutoGear(false);
                  gearCommandRef.current.delta += 1;
                }}
                className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
                aria-label="Subir marcha"
                title="Subir marcha (E)"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="h-5 w-px bg-white/10 shrink-0" />

            {/* Stamina Bar */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <span className="text-[11px] sm:text-xs text-slate-400 hidden sm:inline">
                Energía
              </span>
              <div className="w-14 sm:w-20 h-2 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-400 transition-all duration-100"
                  style={{ width: `${telemetry.stamina}%` }}
                />
              </div>
            </div>

            <div className="h-5 w-px bg-white/10 shrink-0" />

            {/* Quick Actions */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                disabled={telemetry.elbowCooldownRatio > 0 || countdownSeconds > 0}
                onClick={() => {
                  audioEngine.unlock();
                  gearCommandRef.current.elbowDir = -1;
                }}
                className={`px-2 py-1.5 sm:px-2.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  telemetry.elbowSide === -1
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-800 hover:bg-slate-700 disabled:opacity-45 text-amber-300'
                }`}
                title="Codazo izquierdo (Z)"
              >
                ← Codazo (Z)
              </button>
              <button
                type="button"
                disabled={telemetry.elbowCooldownRatio > 0 || countdownSeconds > 0}
                onClick={() => {
                  audioEngine.unlock();
                  gearCommandRef.current.elbowDir = 1;
                }}
                className={`px-2 py-1.5 sm:px-2.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  telemetry.elbowSide === 1
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-800 hover:bg-slate-700 disabled:opacity-45 text-amber-300'
                }`}
                title="Codazo derecho (X)"
              >
                Codazo → (X)
              </button>
              <button
                type="button"
                onClick={() => audioEngine.ringBell()}
                className="px-2 py-1.5 sm:px-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
                title="Timbre (B)"
              >
                <Bell className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline">Timbre</span>
              </button>
              <button
                type="button"
                onClick={handleRecoverToRoad}
                className="px-2 py-1.5 sm:px-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
                title="Volver a la calle más cercana (R)"
              >
                <RotateCcw className="w-3.5 h-3.5 text-sky-400" />
                Centrar
              </button>
              <button
                type="button"
                onClick={() => setShowTouchControls((v) => !v)}
                className="px-2 py-1.5 sm:px-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {showTouchControls ? 'Ocultar Táctil' : 'Táctil'}
              </button>
            </div>

            {/* Concise Keyboard Guide */}
            <div className="hidden lg:flex items-center gap-2 text-[11px] text-slate-400 pl-2 border-l border-white/10 shrink-0">
              <span>W/A/S/D</span>
              <span aria-hidden="true">·</span>
              <span>Espacio Freno</span>
              <span aria-hidden="true">·</span>
              <span>Z/X Codazo</span>
              <span aria-hidden="true">·</span>
              <span>F Bonus</span>
              <span aria-hidden="true">·</span>
              <span>G Auto</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
