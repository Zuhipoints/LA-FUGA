import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import { BIKE_MODELS, DEFAULT_LOADOUT, PAINT_FINISHES, type PlayerLoadout } from '../types/customization';
import {
  COIN_SHOP_PACKAGES,
  DAILY_STREAK_COOLDOWN_MS,
  DAILY_STREAK_MAX_DAYS,
  DAILY_STREAK_RESET_WINDOW_MS,
  DAILY_STREAK_REWARDS,
  getPrizeForPlacement,
  INITIAL_USER_COINS,
  MULTIPLAYER_ENTRY_COST,
  PAGOMOVIL_RECIPIENT,
  type DailyStreakDayReward,
  type LeaderboardEntryDoc,
  type MatchPlayerDoc,
  type MatchRoomDoc,
  type PagoMovilRequestDoc,
  type PhaseSize,
  type TeamId,
  type UnlockedSkinPartKey,
  type UserProfileDoc,
} from '../types/multiplayer';
import type { CityWorldData } from '../types/city';
import { sampleRideSurfaceHeight } from '../world/terrainMath';

function sanitizeDisplayName(name: string | null | undefined): string {
  const cleaned = (name || 'Ciclista').trim().slice(0, 60);
  return cleaned.length > 0 ? cleaned : 'Ciclista';
}

const LEADERBOARD_CACHE_KEY = 'lafuga-leaderboard-cache-v1';
const PROFILE_CACHE_PREFIX = 'lafuga-profile-cache-v1:';
const LEADERBOARD_CACHE_TTL_MS = 120_000;
const WAITING_MATCHES_CACHE_TTL_MS = 15_000;
const USER_PAGOMOVIL_CACHE_TTL_MS = 60_000;
const ADMIN_PENDING_CACHE_TTL_MS = 30_000;
const ADMIN_APPROVED_CACHE_TTL_MS = 180_000;

interface TimedCache<T> {
  data: T;
  fetchedAt: number;
}

let leaderboardCache: TimedCache<LeaderboardEntryDoc[]> | null = null;
let waitingMatchesCache: TimedCache<MatchRoomDoc[]> | null = null;
const userPagoMovilCache = new Map<string, TimedCache<PagoMovilRequestDoc[]>>();
let adminPendingCache: TimedCache<PagoMovilRequestDoc[]> | null = null;
let adminApprovedCache: TimedCache<PagoMovilRequestDoc[]> | null = null;

function isFreshCache<T>(entry: TimedCache<T> | null | undefined, ttlMs: number): entry is TimedCache<T> {
  return Boolean(entry && Date.now() - entry.fetchedAt < ttlMs);
}

function saveCachedProfileLocally(uid: string, profile: UserProfileDoc): void {
  try {
    localStorage.setItem(`${PROFILE_CACHE_PREFIX}${uid}`, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCachedUserProfile(uid: string): UserProfileDoc | null {
  try {
    const raw = localStorage.getItem(`${PROFILE_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    return JSON.parse(raw) as UserProfileDoc;
  } catch {
    return null;
  }
}

export function invalidateWaitingMatchesCache(): void {
  waitingMatchesCache = null;
}

export function invalidateLeaderboardCache(): void {
  leaderboardCache = null;
  try {
    localStorage.removeItem(LEADERBOARD_CACHE_KEY);
  } catch {
    // Ignore
  }
}

export function invalidatePagoMovilCaches(uid?: string): void {
  if (uid) {
    userPagoMovilCache.delete(uid);
  } else {
    userPagoMovilCache.clear();
  }
  adminPendingCache = null;
  adminApprovedCache = null;
}

function makeMatchId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `sala_${Date.now()}_${rand}`;
}

export function computeGridSpawn(
  city: CityWorldData,
  slotIndex: number
): { x: number; y: number; z: number; heading: number } {
  const heading = city.spawn.heading;
  const fx = -Math.sin(heading);
  const fz = -Math.cos(heading);
  const rx = Math.cos(heading);
  const rz = -Math.sin(heading);

  const row = Math.floor(slotIndex / 3);
  const col = (slotIndex % 3) - 1; // -1, 0, +1
  const lateralOffset = col * 1.95;
  // Place all 4 starting rows (0..11) cleanly on the start straight strictly behind the +14m INICIO gate
  const aheadOffset = 10.5 - row * 2.5;

  const x = city.spawn.x + rx * lateralOffset + fx * aheadOffset;
  const z = city.spawn.z + rz * lateralOffset + fz * aheadOffset;
  const y = sampleRideSurfaceHeight(city.elevation, city.roads, x, z);
  return { x, y, z, heading };
}

export function computeRandomizedSlotMap(
  seedKey: string,
  players: MatchPlayerDoc[]
): Map<string, number> {
  const active = [...players]
    .filter((p) => !p.abandoned)
    .sort((a, b) => a.uid.localeCompare(b.uid));
  const indices = active.map((_, i) => i);

  // Deterministic PRNG seeded by matchId so every client sees the exact same randomized grid
  let h = 2166136261;
  for (let i = 0; i < seedKey.length; i++) {
    h ^= seedKey.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const nextRand = () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = indices[i];
    indices[i] = indices[j];
    indices[j] = tmp;
  }

  const map = new Map<string, number>();
  active.forEach((p, idx) => {
    map.set(p.uid, indices[idx]);
  });
  return map;
}

function formatAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const host = typeof window !== 'undefined' ? window.location.hostname : 'este dominio';

  switch (code) {
    case 'auth/popup-blocked':
      return 'El navegador bloqueó la ventana de Google (auth/popup-blocked). Permite ventanas emergentes en este sitio o abre el enlace en una pestaña nueva.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'La ventana de Google se cerró antes de conectar el correo (auth/popup-closed-by-user). Verifica las ventanas emergentes, cookies de terceros y que este dominio esté autorizado.';
    case 'auth/unauthorized-domain':
      return `Dominio no autorizado en Firebase (${host}). Agrégalo en Firebase Console > Authentication > Settings > Authorized domains.`;
    case 'auth/admin-restricted-operation':
      return 'El registro de nuevos usuarios está bloqueado en Firebase (auth/admin-restricted-operation). Activa "Enable create (sign-up)" en Firebase Console > Authentication > Settings > User actions y verifica que Google esté habilitado.';
    case 'auth/operation-not-supported-in-this-environment':
      return 'Este navegador o marco incrustado no permite abrir Google aquí (auth/operation-not-supported-in-this-environment). Abre el enlace compartido directamente en una pestaña nueva.';
    case 'auth/network-request-failed':
      return 'Sin conexión con Google Auth (auth/network-request-failed). Verifica el internet de esta PC.';
    default:
      if (error instanceof Error) {
        return code ? `${error.message} (${code})` : error.message;
      }
      return 'No se pudo abrir la ventana de Google en esta PC.';
  }
}

export async function signInWithGoogle(): Promise<User> {
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    if (cred.user && cred.user.emailVerified === false) {
      throw new Error('Tu cuenta debe tener el correo verificado para jugar multijugador.');
    }
    return cred.user;
  } catch (error) {
    throw new Error(formatAuthError(error));
  }
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export async function ensureUserProfile(user: User): Promise<UserProfileDoc> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const profile = snap.data() as UserProfileDoc;
      saveCachedProfileLocally(user.uid, profile);
      return profile;
    }

    const now = serverTimestamp();
    const initialDoc = {
      uid: user.uid,
      displayName: sanitizeDisplayName(user.displayName),
      customName: '',
      coins: INITIAL_USER_COINS,
      unlockedRiders: [DEFAULT_LOADOUT.riderId],
      unlockedBikes: [DEFAULT_LOADOUT.bikeModelId],
      unlockedWheels: [DEFAULT_LOADOUT.wheelId],
      unlockedHandlebars: [DEFAULT_LOADOUT.handlebarId],
      unlockedForks: [DEFAULT_LOADOUT.forkId],
      unlockedPaints: [DEFAULT_LOADOUT.paintId],
      unlockedSkinParts: [] as UnlockedSkinPartKey[],
      streakCount: 0,
      loadout: { ...DEFAULT_LOADOUT },
      activeMatchId: '',
      racesPlayed: 0,
      racesWon: 0,
      lastSoloClaimAt: now,
      createdAt: now,
      updatedAt: now,
    };

    await setDoc(ref, initialDoc);
    const createdSnap = await getDoc(ref);
    const profile = (createdSnap.data() ?? initialDoc) as UserProfileDoc;
    saveCachedProfileLocally(user.uid, profile);
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface DailyStreakStatus {
  currentStreak: number;
  nextDay: number;
  canClaimNow: boolean;
  wasResetByExpiry: boolean;
  msUntilNextClaim: number;
  msUntilReset: number;
  nextReward: DailyStreakDayReward;
  unlockedSkinParts: UnlockedSkinPartKey[];
  unlockedPaints: string[];
}

export interface DailyStreakClaimResult {
  claimedDay: number;
  coinsAwarded: number;
  unlockedPart: UnlockedSkinPartKey | null;
  unlockedPartLabel?: string;
  unlockedPaintId: string | null;
  unlockedPaintLabel?: string;
  wasReset: boolean;
}

export function extractFirestoreTimeMs(value: unknown): number | null {
  if (!value) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'object') {
    const maybeTs = value as { toMillis?: () => number; seconds?: number; nanoseconds?: number };
    if (typeof maybeTs.toMillis === 'function') {
      return maybeTs.toMillis();
    }
    if (typeof maybeTs.seconds === 'number') {
      return maybeTs.seconds * 1000 + Math.floor((maybeTs.nanoseconds ?? 0) / 1e6);
    }
  }
  return null;
}

export function computeDailyStreakStatus(
  profile: UserProfileDoc | null,
  nowMs = Date.now()
): DailyStreakStatus {
  const savedStreak = Math.max(
    0,
    Math.min(DAILY_STREAK_MAX_DAYS, Number(profile?.streakCount ?? 0))
  );
  const lastMs = extractFirestoreTimeMs(profile?.lastStreakClaimAt);
  const unlockedSkinParts: UnlockedSkinPartKey[] = Array.isArray(profile?.unlockedSkinParts)
    ? profile.unlockedSkinParts
    : [];
  const unlockedPaints: string[] = Array.isArray(profile?.unlockedPaints)
    ? profile.unlockedPaints
    : [];

  if (!lastMs) {
    return {
      currentStreak: 0,
      nextDay: 1,
      canClaimNow: true,
      wasResetByExpiry: false,
      msUntilNextClaim: 0,
      msUntilReset: 0,
      nextReward: DAILY_STREAK_REWARDS[0],
      unlockedSkinParts,
      unlockedPaints,
    };
  }

  const elapsed = Math.max(0, nowMs - lastMs);
  const cycleNextDay =
    savedStreak >= 1 && savedStreak < DAILY_STREAK_MAX_DAYS ? savedStreak + 1 : 1;

  if (elapsed < DAILY_STREAK_COOLDOWN_MS) {
    return {
      currentStreak: savedStreak,
      nextDay: cycleNextDay,
      canClaimNow: false,
      wasResetByExpiry: false,
      msUntilNextClaim: DAILY_STREAK_COOLDOWN_MS - elapsed,
      msUntilReset: DAILY_STREAK_RESET_WINDOW_MS - elapsed,
      nextReward: DAILY_STREAK_REWARDS[cycleNextDay - 1] ?? DAILY_STREAK_REWARDS[0],
      unlockedSkinParts,
      unlockedPaints,
    };
  }

  if (elapsed <= DAILY_STREAK_RESET_WINDOW_MS) {
    return {
      currentStreak: savedStreak,
      nextDay: cycleNextDay,
      canClaimNow: true,
      wasResetByExpiry: false,
      msUntilNextClaim: 0,
      msUntilReset: DAILY_STREAK_RESET_WINDOW_MS - elapsed,
      nextReward: DAILY_STREAK_REWARDS[cycleNextDay - 1] ?? DAILY_STREAK_REWARDS[0],
      unlockedSkinParts,
      unlockedPaints,
    };
  }

  return {
    currentStreak: 0,
    nextDay: 1,
    canClaimNow: true,
    wasResetByExpiry: savedStreak > 0,
    msUntilNextClaim: 0,
    msUntilReset: 0,
    nextReward: DAILY_STREAK_REWARDS[0],
    unlockedSkinParts,
    unlockedPaints,
  };
}

export async function claimDailyStreakReward(uid: string): Promise<DailyStreakClaimResult> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  try {
    let result: DailyStreakClaimResult = {
      claimedDay: 1,
      coinsAwarded: 250,
      unlockedPart: null,
      unlockedPaintId: null,
      wasReset: false,
    };

    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) {
        throw new Error('Perfil no encontrado.');
      }
      const data = snap.data() as UserProfileDoc;
      const lastMs = extractFirestoreTimeMs(data.lastStreakClaimAt);
      const prevStreak = Math.max(
        0,
        Math.min(DAILY_STREAK_MAX_DAYS, Number(data.streakCount ?? 0))
      );
      const nowMs = Date.now();
      const elapsed = lastMs ? nowMs - lastMs : Number.POSITIVE_INFINITY;

      if (lastMs && elapsed < DAILY_STREAK_COOLDOWN_MS) {
        throw new Error('Todavía no han pasado 24 horas desde tu último premio de racha.');
      }

      const isResetOrFirst = !lastMs || elapsed > DAILY_STREAK_RESET_WINDOW_MS;
      const nextDay = isResetOrFirst
        ? 1
        : prevStreak >= 1 && prevStreak < DAILY_STREAK_MAX_DAYS
        ? prevStreak + 1
        : 1;
      const reward = DAILY_STREAK_REWARDS[nextDay - 1] ?? DAILY_STREAK_REWARDS[0];
      const prevParts: UnlockedSkinPartKey[] = Array.isArray(data.unlockedSkinParts)
        ? [...data.unlockedSkinParts]
        : [];
      const prevPaints: string[] = Array.isArray(data.unlockedPaints)
        ? [...data.unlockedPaints]
        : [];

      const updatePayload: Record<string, unknown> = {
        coins: data.coins + reward.coins,
        streakCount: nextDay,
        lastStreakClaimAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      let unlockedPart: UnlockedSkinPartKey | null = null;
      if (reward.skinPart && !prevParts.includes(reward.skinPart)) {
        updatePayload.unlockedSkinParts = [...prevParts, reward.skinPart];
        unlockedPart = reward.skinPart;
      }

      let unlockedPaintId: string | null = null;
      if (reward.paintId && !prevPaints.includes(reward.paintId)) {
        updatePayload.unlockedPaints = [...prevPaints, reward.paintId];
        unlockedPaintId = reward.paintId;
      }

      tx.update(ref, updatePayload);
      result = {
        claimedDay: nextDay,
        coinsAwarded: reward.coins,
        unlockedPart,
        unlockedPartLabel: reward.skinPartLabel,
        unlockedPaintId,
        unlockedPaintLabel: reward.paintLabel,
        wasReset: Boolean(lastMs && isResetOrFirst && prevStreak > 0),
      };
    });

    return result;
  } catch (error) {
    if (error instanceof Error && error.message.includes('24 horas')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchUserProfile(uid: string): Promise<UserProfileDoc | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const profile = snap.data() as UserProfileDoc;
    saveCachedProfileLocally(uid, profile);
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export type ShopCategory = 'rider' | 'bike' | 'wheel' | 'handlebar' | 'fork' | 'paint';

export async function purchaseShopItem(
  uid: string,
  category: ShopCategory,
  itemId: string,
  priceCoins: number,
  nextLoadout?: PlayerLoadout
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  if (category === 'bike') {
    const bikePreset = BIKE_MODELS.find((b) => b.id === itemId);
    if (!bikePreset || bikePreset.comingSoon) {
      throw new Error('Esta bicicleta PRO estará disponible próximamente.');
    }
  }
  if (category === 'paint') {
    const paintPreset = PAINT_FINISHES.find((p) => p.id === itemId);
    if (!paintPreset || paintPreset.streakOnly) {
      throw new Error('Esta pintura exclusiva se desbloquea en la Racha Diaria.');
    }
  }

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) {
        throw new Error('Perfil no encontrado.');
      }
      const data = snap.data() as UserProfileDoc;

      const fieldMap: Record<ShopCategory, keyof UserProfileDoc> = {
        rider: 'unlockedRiders',
        bike: 'unlockedBikes',
        wheel: 'unlockedWheels',
        handlebar: 'unlockedHandlebars',
        fork: 'unlockedForks',
        paint: 'unlockedPaints',
      };

      const arrayField = fieldMap[category];
      const currentList = [...(data[arrayField] as string[])];

      if (currentList.includes(itemId)) {
        if (nextLoadout) {
          tx.update(ref, {
            loadout: nextLoadout,
            updatedAt: serverTimestamp(),
          });
        }
        return;
      }

      if (data.coins < priceCoins) {
        throw new Error('No tienes suficientes monedas de oro.');
      }

      currentList.push(itemId);

      const updatePayload: Record<string, unknown> = {
        coins: data.coins - priceCoins,
        [arrayField]: currentList,
        updatedAt: serverTimestamp(),
      };
      if (nextLoadout) {
        updatePayload.loadout = nextLoadout;
      }

      tx.update(ref, updatePayload);
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('monedas') ||
        error.message.includes('Racha Diaria') ||
        error.message.includes('próximamente'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveUserLoadout(uid: string, loadout: PlayerLoadout): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      loadout,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function makePagoMovilRequestId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `pm_${Date.now()}_${rand}`;
}

export async function submitPagoMovilRequest(params: {
  uid: string;
  playerName: string;
  packageId: string;
  bcvRate: number;
  senderPhoneLast4: string;
  referenceLast6: string;
  paidBs: number;
}): Promise<PagoMovilRequestDoc> {
  const pkg = COIN_SHOP_PACKAGES.find((p) => p.id === params.packageId);
  if (!pkg) {
    throw new Error('Paquete de monedas no válido.');
  }

  const cleanPhone4 = params.senderPhoneLast4.replace(/\D/g, '').trim();
  if (!/^\d{4}$/.test(cleanPhone4)) {
    throw new Error('Ingresa los últimos 4 dígitos numéricos del teléfono desde donde pagaste.');
  }

  const cleanRef6 = params.referenceLast6.replace(/\D/g, '').trim();
  if (!/^\d{6}$/.test(cleanRef6)) {
    throw new Error('Ingresa los últimos 6 dígitos numéricos de la referencia del PagoMóvil.');
  }

  if (!Number.isFinite(params.bcvRate) || params.bcvRate < 10 || params.bcvRate > 100000) {
    throw new Error('La tasa oficial BCV no es válida. Actualiza la tasa e intenta de nuevo.');
  }

  const expectedBs = Number((pkg.priceUsdValue * params.bcvRate).toFixed(2));
  const cleanPaidBs = Number(params.paidBs.toFixed(2));
  const minAcceptedBs = Number((expectedBs * 0.99).toFixed(2));

  if (!Number.isFinite(cleanPaidBs) || cleanPaidBs < minAcceptedBs) {
    throw new Error(
      `El monto reportado (${cleanPaidBs.toFixed(2)} Bs.) es menor al monto BCV requerido (${expectedBs.toFixed(2)} Bs.).`
    );
  }
  if (cleanPaidBs > 50000000) {
    throw new Error('El monto en Bolívares supera el límite permitido.');
  }

  const reqId = makePagoMovilRequestId();
  const reqRef = doc(db, 'pagomovil_requests', reqId);
  const lockRef = doc(db, 'pagomovil_refs', cleanRef6);
  const cleanName = sanitizeDisplayName(params.playerName);
  const cleanBcv = Number(params.bcvRate.toFixed(4));

  const docPayload: PagoMovilRequestDoc = {
    id: reqId,
    uid: params.uid,
    playerName: cleanName,
    packageId: pkg.id,
    coins: pkg.coins,
    usdAmount: pkg.priceUsdValue,
    bcvRate: cleanBcv,
    expectedBs,
    paidBs: cleanPaidBs,
    senderPhoneLast4: cleanPhone4,
    referenceLast6: cleanRef6,
    targetBank: PAGOMOVIL_RECIPIENT.bankCode,
    targetCedula: PAGOMOVIL_RECIPIENT.cedula,
    targetPhone: PAGOMOVIL_RECIPIENT.phone,
    status: 'pending',
    rejectionReason: '',
    reviewedBy: '',
  };

  try {
    await runTransaction(db, async (tx) => {
      const lockSnap = await tx.get(lockRef);
      if (lockSnap.exists()) {
        throw new Error(
          `La referencia #${cleanRef6} ya fue registrada anteriormente en el validador.`
        );
      }

      const now = serverTimestamp();
      tx.set(lockRef, {
        referenceLast6: cleanRef6,
        uid: params.uid,
        requestId: reqId,
        createdAt: now,
      });

      tx.set(reqRef, {
        ...docPayload,
        createdAt: now,
        updatedAt: now,
      });
    });

    invalidatePagoMovilCaches(params.uid);
    return docPayload;
  } catch (error) {
    if (error instanceof Error && error.message.includes('referencia')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, `pagomovil_requests/${reqId}`);
  }
}

export async function fetchUserPagoMovilRequests(
  uid: string,
  forceRefresh = false
): Promise<PagoMovilRequestDoc[]> {
  const cached = userPagoMovilCache.get(uid);
  if (!forceRefresh && isFreshCache(cached, USER_PAGOMOVIL_CACHE_TTL_MS)) {
    return cached.data;
  }
  const path = 'pagomovil_requests';
  try {
    const q = query(collection(db, path), where('uid', '==', uid), limit(15));
    const snap = await getDocs(q);
    const list = snap.docs
      .map((d) => d.data() as PagoMovilRequestDoc)
      .sort((a, b) => b.id.localeCompare(a.id));
    userPagoMovilCache.set(uid, { data: list, fetchedAt: Date.now() });
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPendingPagoMovilRequestsForAdmin(
  forceRefresh = false
): Promise<PagoMovilRequestDoc[]> {
  if (!forceRefresh && isFreshCache(adminPendingCache, ADMIN_PENDING_CACHE_TTL_MS)) {
    return adminPendingCache.data;
  }
  const path = 'pagomovil_requests';
  try {
    const q = query(collection(db, path), where('status', '==', 'pending'), limit(30));
    const snap = await getDocs(q);
    const list = snap.docs
      .map((d) => d.data() as PagoMovilRequestDoc)
      .sort((a, b) => b.id.localeCompare(a.id));
    adminPendingCache = { data: list, fetchedAt: Date.now() };
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchApprovedPagoMovilRequestsForAdmin(
  forceRefresh = false
): Promise<PagoMovilRequestDoc[]> {
  if (!forceRefresh && isFreshCache(adminApprovedCache, ADMIN_APPROVED_CACHE_TTL_MS)) {
    return adminApprovedCache.data;
  }
  const path = 'pagomovil_requests';
  try {
    const q = query(collection(db, path), where('status', '==', 'approved'), limit(100));
    const snap = await getDocs(q);
    const list = snap.docs
      .map((d) => d.data() as PagoMovilRequestDoc)
      .sort((a, b) => b.id.localeCompare(a.id));
    adminApprovedCache = { data: list, fetchedAt: Date.now() };
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function approvePagoMovilRequest(
  requestId: string,
  adminUid: string
): Promise<number> {
  const reqRef = doc(db, 'pagomovil_requests', requestId);
  const path = `pagomovil_requests/${requestId}`;

  try {
    let credited = 0;
    await runTransaction(db, async (tx) => {
      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists()) {
        throw new Error('La solicitud de PagoMóvil ya no existe.');
      }
      const req = reqSnap.data() as PagoMovilRequestDoc;
      if (req.status !== 'pending') {
        throw new Error('Esta solicitud ya fue procesada.');
      }

      const userRef = doc(db, 'users', req.uid);
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) {
        throw new Error('No se encontró la cuenta del jugador.');
      }
      const user = userSnap.data() as UserProfileDoc;
      const now = serverTimestamp();

      tx.update(reqRef, {
        status: 'approved',
        rejectionReason: '',
        reviewedBy: adminUid,
        updatedAt: now,
      });

      tx.update(userRef, {
        coins: user.coins + req.coins,
        updatedAt: now,
      });

      credited = req.coins;
    });
    invalidatePagoMovilCaches();
    return credited;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('solicitud') || error.message.includes('jugador'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rejectPagoMovilRequest(
  requestId: string,
  adminUid: string,
  reason: string
): Promise<void> {
  const reqRef = doc(db, 'pagomovil_requests', requestId);
  const path = `pagomovil_requests/${requestId}`;
  const cleanReason =
    reason.trim().slice(0, 160) || 'Pago no localizado o datos incorrectos.';

  try {
    await runTransaction(db, async (tx) => {
      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists()) {
        throw new Error('La solicitud ya no existe.');
      }
      const req = reqSnap.data() as PagoMovilRequestDoc;
      if (req.status !== 'pending') {
        throw new Error('Esta solicitud ya fue procesada.');
      }

      const lockRef = doc(db, 'pagomovil_refs', req.referenceLast6);
      const lockSnap = await tx.get(lockRef);
      const now = serverTimestamp();

      tx.update(reqRef, {
        status: 'rejected',
        rejectionReason: cleanReason,
        reviewedBy: adminUid,
        updatedAt: now,
      });

      if (lockSnap.exists()) {
        tx.delete(lockRef);
      }
    });
    invalidatePagoMovilCaches();
  } catch (error) {
    if (error instanceof Error && error.message.includes('solicitud')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function claimOrReleaseCustomName(
  uid: string,
  rawInput: string,
  fallbackGoogleName: string
): Promise<string> {
  const trimmed = rawInput.trim();
  const userRef = doc(db, 'users', uid);
  const lbRef = doc(db, 'leaderboard', uid);

  if (trimmed === '') {
    const safeFallback = sanitizeDisplayName(fallbackGoogleName);
    try {
      await runTransaction(db, async (tx) => {
        const userSnap = await tx.get(userRef);
        const lbSnap = await tx.get(lbRef);
        if (!userSnap.exists()) {
          throw new Error('Perfil no encontrado.');
        }
        const userData = userSnap.data() as UserProfileDoc;
        const oldCustom = userData.customName?.trim() || '';
        const now = serverTimestamp();

        if (oldCustom.length >= 3) {
          tx.delete(doc(db, 'usernames', oldCustom.toLowerCase()));
        }
        tx.update(userRef, {
          customName: '',
          displayName: safeFallback,
          updatedAt: now,
        });
        if (lbSnap.exists()) {
          tx.update(lbRef, {
            playerName: safeFallback,
            updatedAt: now,
          });
        }
      });
      return '';
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
    }
  }

  if (!/^[a-zA-Z0-9]{3,20}$/.test(trimmed)) {
    throw new Error('El nombre debe tener entre 3 y 20 caracteres (solo letras y números).');
  }

  const newKey = trimmed.toLowerCase();
  const newNameRef = doc(db, 'usernames', newKey);

  try {
    await runTransaction(db, async (tx) => {
      const [userSnap, newNameSnap, lbSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(newNameRef),
        tx.get(lbRef),
      ]);

      if (!userSnap.exists()) {
        throw new Error('Perfil no encontrado.');
      }
      if (newNameSnap.exists()) {
        const ownerUid = newNameSnap.data().ownerUid as string;
        if (ownerUid !== uid) {
          throw new Error('Este nombre ya está ocupado por otro jugador en la red.');
        }
      }

      const userData = userSnap.data() as UserProfileDoc;
      const oldCustom = userData.customName?.trim() || '';
      const oldKey = oldCustom.length >= 3 ? oldCustom.toLowerCase() : '';
      const now = serverTimestamp();

      if (oldKey && oldKey !== newKey) {
        tx.delete(doc(db, 'usernames', oldKey));
      }

      tx.set(newNameRef, {
        normalizedName: newKey,
        displayName: trimmed,
        ownerUid: uid,
        updatedAt: now,
      });

      tx.update(userRef, {
        customName: trimmed,
        displayName: trimmed,
        updatedAt: now,
      });

      if (lbSnap.exists()) {
        tx.update(lbRef, {
          playerName: trimmed,
          updatedAt: now,
        });
      }
    });
    return trimmed;
  } catch (error) {
    if (error instanceof Error && error.message.includes('ocupado')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `usernames/${newKey}`);
  }
}

export async function submitLeaderboardRecord(
  uid: string,
  playerName: string,
  timeSeconds: number,
  distanceMeters: number,
  bikeModelId: string
): Promise<boolean> {
  if (timeSeconds <= 5 || distanceMeters < 100) return false;
  const ref = doc(db, 'leaderboard', uid);
  const path = `leaderboard/${uid}`;

  try {
    let improved = false;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const cleanName = sanitizeDisplayName(playerName);
      const cleanTime = Number(timeSeconds.toFixed(2));
      const cleanDist = Math.round(distanceMeters);
      const now = serverTimestamp();

      if (!snap.exists()) {
        tx.set(ref, {
          uid,
          playerName: cleanName,
          bestTimeSeconds: cleanTime,
          bestDistanceMeters: cleanDist,
          bikeModelId,
          updatedAt: now,
        });
        improved = true;
      } else {
        const existing = snap.data() as LeaderboardEntryDoc;
        if (cleanTime < existing.bestTimeSeconds) {
          tx.update(ref, {
            playerName: cleanName,
            bestTimeSeconds: cleanTime,
            bestDistanceMeters: cleanDist,
            bikeModelId,
            updatedAt: now,
          });
          improved = true;
        }
      }
    });
    if (improved) {
      invalidateLeaderboardCache();
    }
    return improved;
  } catch (error) {
    console.debug('Error saving leaderboard record:', path, error);
    return false;
  }
}

export async function fetchTopLeaderboard(
  forceRefresh = false
): Promise<LeaderboardEntryDoc[]> {
  if (!forceRefresh && isFreshCache(leaderboardCache, LEADERBOARD_CACHE_TTL_MS)) {
    return leaderboardCache.data;
  }
  if (!forceRefresh) {
    try {
      const raw = localStorage.getItem(LEADERBOARD_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as TimedCache<LeaderboardEntryDoc[]>;
        if (isFreshCache(parsed, LEADERBOARD_CACHE_TTL_MS)) {
          leaderboardCache = parsed;
          return parsed.data;
        }
      }
    } catch {
      // Ignore storage read errors
    }
  }

  const path = 'leaderboard';
  try {
    const q = query(
      collection(db, path),
      where('bestTimeSeconds', '>', 5),
      orderBy('bestTimeSeconds', 'asc'),
      limit(10)
    );
    const snap = await getDocs(q);
    const entries = snap.docs.map((d) => d.data() as LeaderboardEntryDoc);
    const cacheEntry: TimedCache<LeaderboardEntryDoc[]> = {
      data: entries,
      fetchedAt: Date.now(),
    };
    leaderboardCache = cacheEntry;
    try {
      localStorage.setItem(LEADERBOARD_CACHE_KEY, JSON.stringify(cacheEntry));
    } catch {
      // Ignore storage quota errors
    }
    return entries;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// Keep reference used for cleanup if needed
void deleteDoc;

export async function clearUserActiveMatch(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      activeMatchId: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listWaitingMatches(
  forceRefresh = false
): Promise<MatchRoomDoc[]> {
  if (!forceRefresh && isFreshCache(waitingMatchesCache, WAITING_MATCHES_CACHE_TTL_MS)) {
    return waitingMatchesCache.data;
  }
  const path = 'matches';
  try {
    const q = query(
      collection(db, path),
      where('status', '==', 'waiting'),
      limit(20)
    );
    const snap = await getDocs(q);
    const rooms = snap.docs
      .map((d) => d.data() as MatchRoomDoc)
      .filter((r) => r.playerCount > 0)
      .sort((a, b) => b.id.localeCompare(a.id));
    waitingMatchesCache = { data: rooms, fetchedAt: Date.now() };
    return rooms;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createAndJoinMatchRoom(
  uid: string,
  displayName: string,
  loadout: PlayerLoadout,
  city: CityWorldData,
  phaseSize: PhaseSize,
  team: TeamId
): Promise<string> {
  const matchId = makeMatchId();
  const matchPath = `matches/${matchId}`;
  const matchRef = doc(db, 'matches', matchId);

  try {
    const now = serverTimestamp();
    await setDoc(matchRef, {
      id: matchId,
      hostUid: uid,
      cityId: city.id,
      cityName: city.name.slice(0, 100),
      phaseSize,
      entryCost: MULTIPLAYER_ENTRY_COST,
      status: 'waiting',
      playerCount: 0,
      readyCount: 0,
      finishCount: 0,
      winner1Uid: '',
      winner1Name: '',
      winner2Uid: '',
      winner2Name: '',
      winner3Uid: '',
      winner3Name: '',
      createdAt: now,
      startedAt: now,
      updatedAt: now,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, matchPath);
  }

  await joinMatchRoom(matchId, uid, displayName, loadout, team, city);
  return matchId;
}

export async function joinMatchRoom(
  matchId: string,
  uid: string,
  displayName: string,
  loadout: PlayerLoadout,
  team: TeamId,
  city: CityWorldData
): Promise<{ alreadyMember: boolean }> {
  const matchRef = doc(db, 'matches', matchId);
  const playerRef = doc(db, 'matches', matchId, 'players', uid);
  const userRef = doc(db, 'users', uid);
  const path = `matches/${matchId}/players/${uid}`;

  try {
    let alreadyMember = false;
    await runTransaction(db, async (tx) => {
      const matchSnap = await tx.get(matchRef);
      if (!matchSnap.exists()) {
        throw new Error('La sala ya no existe.');
      }
      const match = matchSnap.data() as MatchRoomDoc;
      if (match.status !== 'waiting') {
        throw new Error('Esta carrera ya comenzó o finalizó.');
      }

      const playerSnap = await tx.get(playerRef);
      if (playerSnap.exists()) {
        alreadyMember = true;
        tx.update(userRef, {
          activeMatchId: matchId,
          updatedAt: serverTimestamp(),
        });
        return;
      }

      if (match.playerCount >= match.phaseSize) {
        throw new Error('La sala está llena.');
      }

      const slotIndex = match.playerCount;
      const spawn = computeGridSpawn(city, slotIndex);
      const now = serverTimestamp();

      tx.set(playerRef, {
        uid,
        displayName: sanitizeDisplayName(displayName),
        team,
        slotIndex,
        loadout,
        ready: false,
        entryPaid: false,
        x: spawn.x,
        y: spawn.y,
        z: spawn.z,
        heading: spawn.heading,
        pitchAngle: 0,
        speed: 0,
        checkpointIndex: 0,
        elbowDir: 0,
        elbowWide: false,
        isSpinning360: false,
        canThrowSeq: 0,
        bananaSeq: 0,
        bananaX: 0,
        bananaZ: 0,
        finished: false,
        finishOrder: 0,
        finishTimeSeconds: 0,
        rewardClaimed: false,
        abandoned: false,
        createdAt: now,
        updatedAt: now,
      });

      tx.update(matchRef, {
        playerCount: match.playerCount + 1,
        updatedAt: now,
      });

      tx.update(userRef, {
        activeMatchId: matchId,
        updatedAt: now,
      });
    });
    invalidateWaitingMatchesCache();
    return { alreadyMember };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('sala') || error.message.includes('carrera'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function joinMatchByCodeOrId(
  codeOrId: string,
  uid: string,
  displayName: string,
  loadout: PlayerLoadout,
  team: TeamId,
  city: CityWorldData
): Promise<{ matchId: string; alreadyMember: boolean }> {
  const cleaned = codeOrId.trim();
  const needle = cleaned.replace(/^#/, '').toLowerCase();
  if (!needle) {
    throw new Error('Ingresa el código de la sala para unirte.');
  }

  let targetMatchId = '';
  if (needle.startsWith('sala_') && needle.length > 10) {
    targetMatchId = cleaned;
  } else {
    const rooms = await listWaitingMatches(true);
    const matched = rooms.find(
      (r) =>
        r.id.toLowerCase() === needle ||
        r.id.toLowerCase().endsWith(needle)
    );
    if (!matched) {
      throw new Error('No se encontró ninguna sala en espera con ese código.');
    }
    targetMatchId = matched.id;
  }

  const res = await joinMatchRoom(targetMatchId, uid, displayName, loadout, team, city);
  return { matchId: targetMatchId, alreadyMember: res.alreadyMember };
}

export async function selectTeamInLobby(
  matchId: string,
  uid: string,
  team: TeamId
): Promise<void> {
  const path = `matches/${matchId}/players/${uid}`;
  try {
    await updateDoc(doc(db, 'matches', matchId, 'players', uid), {
      team,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function payEntryAndMarkReady(
  matchId: string,
  uid: string
): Promise<{ started: boolean }> {
  const matchRef = doc(db, 'matches', matchId);
  const playerRef = doc(db, 'matches', matchId, 'players', uid);
  const userRef = doc(db, 'users', uid);
  const path = `matches/${matchId}/players/${uid}`;

  try {
    let started = false;
    await runTransaction(db, async (tx) => {
      const [matchSnap, playerSnap, userSnap] = await Promise.all([
        tx.get(matchRef),
        tx.get(playerRef),
        tx.get(userRef),
      ]);
      if (!matchSnap.exists() || !playerSnap.exists() || !userSnap.exists()) {
        throw new Error('No se encontró la sala o el perfil.');
      }

      const match = matchSnap.data() as MatchRoomDoc;
      const player = playerSnap.data() as MatchPlayerDoc;
      const user = userSnap.data() as UserProfileDoc;

      if (match.status !== 'waiting') {
        throw new Error('La partida ya inició.');
      }
      if (player.entryPaid && player.ready) {
        return;
      }
      if (user.coins < MULTIPLAYER_ENTRY_COST) {
        throw new Error('Necesitas al menos 1,000 monedas de oro para participar.');
      }

      const nextReady = match.readyCount + 1;
      const shouldStart =
        match.playerCount === match.phaseSize && nextReady === match.phaseSize;
      started = shouldStart;

      const now = serverTimestamp();

      tx.update(userRef, {
        coins: user.coins - MULTIPLAYER_ENTRY_COST,
        activeMatchId: matchId,
        racesPlayed: user.racesPlayed + 1,
        updatedAt: now,
      });

      tx.update(playerRef, {
        ready: true,
        entryPaid: true,
        updatedAt: now,
      });

      if (shouldStart) {
        tx.update(matchRef, {
          readyCount: nextReady,
          status: 'racing',
          startedAt: now,
          updatedAt: now,
        });
      } else {
        tx.update(matchRef, {
          readyCount: nextReady,
          updatedAt: now,
        });
      }
    });
    invalidateWaitingMatchesCache();
    return { started };
  } catch (error) {
    if (error instanceof Error && error.message.includes('monedas')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function leaveWaitingRoom(matchId: string, uid: string): Promise<void> {
  const matchRef = doc(db, 'matches', matchId);
  const playerRef = doc(db, 'matches', matchId, 'players', uid);
  const userRef = doc(db, 'users', uid);
  const path = `matches/${matchId}`;

  try {
    await runTransaction(db, async (tx) => {
      const [matchSnap, playerSnap, userSnap] = await Promise.all([
        tx.get(matchRef),
        tx.get(playerRef),
        tx.get(userRef),
      ]);
      const now = serverTimestamp();

      if (!matchSnap.exists() || !playerSnap.exists()) {
        if (userSnap.exists()) {
          tx.update(userRef, {
            activeMatchId: '',
            updatedAt: now,
          });
        }
        return;
      }

      const match = matchSnap.data() as MatchRoomDoc;
      const player = playerSnap.data() as MatchPlayerDoc;

      if (match.status !== 'waiting') {
        if (userSnap.exists()) {
          tx.update(userRef, {
            activeMatchId: '',
            updatedAt: now,
          });
        }
        return;
      }

      const nextPlayerCount = Math.max(0, match.playerCount - 1);
      const nextReadyCount = player.ready
        ? Math.max(0, match.readyCount - 1)
        : match.readyCount;

      tx.delete(playerRef);
      if (nextPlayerCount === 0) {
        tx.update(matchRef, {
          playerCount: 0,
          readyCount: 0,
          status: 'finished',
          updatedAt: now,
        });
      } else {
        tx.update(matchRef, {
          playerCount: nextPlayerCount,
          readyCount: nextReadyCount,
          updatedAt: now,
        });
      }

      if (userSnap.exists()) {
        const user = userSnap.data() as UserProfileDoc;
        if (player.entryPaid) {
          tx.update(userRef, {
            coins: user.coins + MULTIPLAYER_ENTRY_COST,
            activeMatchId: '',
            updatedAt: now,
          });
        } else {
          tx.update(userRef, {
            activeMatchId: '',
            updatedAt: now,
          });
        }
      }
    });
    invalidateWaitingMatchesCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeMatchRoom(
  matchId: string,
  onMatch: (match: MatchRoomDoc | null) => void,
  onPlayers: (players: MatchPlayerDoc[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const unsubMatch = onSnapshot(
    doc(db, 'matches', matchId),
    (snap) => {
      onMatch(snap.exists() ? (snap.data() as MatchRoomDoc) : null);
    },
    (error) => {
      if (onError) {
        onError(error instanceof Error ? error.message : 'Error sincronizando la sala.');
        return;
      }
      handleFirestoreError(error, OperationType.GET, `matches/${matchId}`);
    }
  );

  const playersQuery = query(
    collection(db, 'matches', matchId, 'players'),
    where('slotIndex', '>=', 0),
    orderBy('slotIndex', 'asc'),
    limit(12)
  );
  const unsubPlayers = onSnapshot(
    playersQuery,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as MatchPlayerDoc)
        .sort((a, b) => a.slotIndex - b.slotIndex);
      onPlayers(list);
    },
    (error) => {
      if (onError) {
        onError(error instanceof Error ? error.message : 'Error sincronizando jugadores.');
        return;
      }
      handleFirestoreError(error, OperationType.LIST, `matches/${matchId}/players`);
    }
  );

  return () => {
    unsubMatch();
    unsubPlayers();
  };
}

export async function syncPlayerTelemetry(
  matchId: string,
  uid: string,
  telemetry: {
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
  }
): Promise<void> {
  const path = `matches/${matchId}/players/${uid}`;
  try {
    await updateDoc(doc(db, 'matches', matchId, 'players', uid), {
      x: Number(telemetry.x.toFixed(2)),
      y: Number(telemetry.y.toFixed(2)),
      z: Number(telemetry.z.toFixed(2)),
      heading: Number(telemetry.heading.toFixed(3)),
      pitchAngle: Number(telemetry.pitchAngle.toFixed(3)),
      speed: Number(telemetry.speed.toFixed(2)),
      checkpointIndex: telemetry.checkpointIndex,
      elbowDir: telemetry.elbowDir ?? 0,
      elbowWide: Boolean(telemetry.elbowWide),
      isSpinning360: Boolean(telemetry.isSpinning360),
      canThrowSeq: telemetry.canThrowSeq ?? 0,
      bananaSeq: telemetry.bananaSeq ?? 0,
      bananaX: Number((telemetry.bananaX ?? 0).toFixed(2)),
      bananaZ: Number((telemetry.bananaZ ?? 0).toFixed(2)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    // Non-fatal during race end/abandon transition
    console.debug('Sync telemetry skipped:', path, error);
  }
}

export async function finishMultiplayerRace(
  matchId: string,
  uid: string,
  displayName: string,
  telemetry: {
    x: number;
    y: number;
    z: number;
    heading: number;
    pitchAngle: number;
    speed: number;
    checkpointIndex: number;
    elapsedSeconds: number;
  }
): Promise<number> {
  const matchRef = doc(db, 'matches', matchId);
  const playerRef = doc(db, 'matches', matchId, 'players', uid);
  const path = `matches/${matchId}`;

  try {
    let finishOrder = 0;
    await runTransaction(db, async (tx) => {
      const [matchSnap, playerSnap] = await Promise.all([
        tx.get(matchRef),
        tx.get(playerRef),
      ]);
      if (!matchSnap.exists() || !playerSnap.exists()) return;
      const match = matchSnap.data() as MatchRoomDoc;
      const player = playerSnap.data() as MatchPlayerDoc;

      if (player.finished) {
        finishOrder = player.finishOrder;
        return;
      }
      if (player.abandoned || match.status !== 'racing') return;

      const order = match.finishCount + 1;
      finishOrder = order;
      const now = serverTimestamp();

      tx.update(playerRef, {
        x: Number(telemetry.x.toFixed(2)),
        y: Number(telemetry.y.toFixed(2)),
        z: Number(telemetry.z.toFixed(2)),
        heading: Number(telemetry.heading.toFixed(3)),
        pitchAngle: Number(telemetry.pitchAngle.toFixed(3)),
        speed: Number(telemetry.speed.toFixed(2)),
        checkpointIndex: telemetry.checkpointIndex,
        finished: true,
        finishOrder: order,
        finishTimeSeconds: Number(telemetry.elapsedSeconds.toFixed(2)),
        updatedAt: now,
      });

      const shouldFinishMatch = order >= 1;

      const matchPatch: Record<string, unknown> = {
        finishCount: order,
        status: shouldFinishMatch ? 'finished' : 'racing',
        updatedAt: now,
      };
      const cleanName = sanitizeDisplayName(displayName);
      if (order === 1) {
        matchPatch.winner1Uid = uid;
        matchPatch.winner1Name = cleanName;
      } else if (order === 2) {
        matchPatch.winner2Uid = uid;
        matchPatch.winner2Name = cleanName;
      } else if (order === 3) {
        matchPatch.winner3Uid = uid;
        matchPatch.winner3Name = cleanName;
      }

      tx.update(matchRef, matchPatch);
    });
    return finishOrder;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function claimMultiplayerPrize(
  matchId: string,
  uid: string
): Promise<number> {
  const matchRef = doc(db, 'matches', matchId);
  const playerRef = doc(db, 'matches', matchId, 'players', uid);
  const userRef = doc(db, 'users', uid);
  const path = `users/${uid}`;

  try {
    let awarded = 0;
    await runTransaction(db, async (tx) => {
      const [matchSnap, playerSnap, userSnap] = await Promise.all([
        tx.get(matchRef),
        tx.get(playerRef),
        tx.get(userRef),
      ]);
      if (!matchSnap.exists() || !playerSnap.exists() || !userSnap.exists()) return;
      const match = matchSnap.data() as MatchRoomDoc;
      const player = playerSnap.data() as MatchPlayerDoc;
      const user = userSnap.data() as UserProfileDoc;

      if (!player.finished || player.rewardClaimed) return;
      const prize = getPrizeForPlacement(match.phaseSize, player.finishOrder);
      if (prize <= 0) {
        tx.update(userRef, {
          activeMatchId: '',
          updatedAt: serverTimestamp(),
        });
        return;
      }

      const now = serverTimestamp();
      tx.update(playerRef, {
        rewardClaimed: true,
        updatedAt: now,
      });
      tx.update(userRef, {
        coins: user.coins + prize,
        racesWon: user.racesWon + (player.finishOrder === 1 ? 1 : 0),
        activeMatchId: '',
        updatedAt: now,
      });
      awarded = prize;
    });
    return awarded;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function abandonMultiplayerMatch(
  matchId: string,
  uid: string
): Promise<void> {
  const matchRef = doc(db, 'matches', matchId);
  const playerRef = doc(db, 'matches', matchId, 'players', uid);
  const userRef = doc(db, 'users', uid);
  const path = `matches/${matchId}/players/${uid}`;

  try {
    await runTransaction(db, async (tx) => {
      const [matchSnap, playerSnap, userSnap] = await Promise.all([
        tx.get(matchRef),
        tx.get(playerRef),
        tx.get(userRef),
      ]);
      const now = serverTimestamp();

      let didAbandonMidRace = false;
      if (playerSnap.exists()) {
        const player = playerSnap.data() as MatchPlayerDoc;
        if (!player.abandoned && !player.finished) {
          didAbandonMidRace = true;
          tx.update(playerRef, {
            abandoned: true,
            updatedAt: now,
          });
        }
      }

      if (didAbandonMidRace && matchSnap.exists()) {
        const match = matchSnap.data() as MatchRoomDoc;
        if (match.status === 'racing') {
          const nextCount = Math.max(0, match.playerCount - 1);
          tx.update(matchRef, {
            playerCount: nextCount,
            status: nextCount <= match.finishCount ? 'finished' : 'racing',
            updatedAt: now,
          });
        }
      }

      if (userSnap.exists()) {
        tx.update(userRef, {
          activeMatchId: '',
          updatedAt: now,
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
