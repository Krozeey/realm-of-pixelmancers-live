import { initializeApp } from 'firebase/app';
import {
  Auth,
  User,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  getFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { canClassEquip, CLASS_LIST, CLASSES } from './game/classes';
import { getItem } from './game/items';
import {
  AuctionDurationHours,
  AuctionListing,
  AuctionRefund,
  ClassId,
  ItemDefinition,
  RoomPlayerEntry,
  SavedCharacter,
  ZoneId,
} from './game/types';

const app = initializeApp(firebaseConfig);
export const auth: Auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const firebaseProjectId = firebaseConfig.projectId;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration. Firestore client is offline.');
    }
  }
}

void testConnection();

const USERNAME_EMAIL_DOMAIN = 'users.pixelmancers.game';
let pendingDisplayName: string | null = null;

export function formatAccountLabel(user: User): string {
  if (user.email && user.email.endsWith(`@${USERNAME_EMAIL_DOMAIN}`)) {
    return user.displayName || user.email.split('@')[0] || 'Player';
  }
  return user.email || user.displayName || 'Signed-in Player';
}

function usernameToSyntheticEmail(username: string): string {
  const clean = username.trim();
  if (!/^[a-zA-Z0-9_-]{3,16}$/.test(clean)) {
    throw new Error('Username must be 3–16 characters using only letters, numbers, _ or -.');
  }
  return `${clean.toLowerCase()}@${USERNAME_EMAIL_DOMAIN}`;
}

export async function registerWithUsername(username: string, password: string): Promise<User> {
  const clean = username.trim();
  const syntheticEmail = usernameToSyntheticEmail(clean);
  pendingDisplayName = clean;
  try {
    const cred = await createUserWithEmailAndPassword(auth, syntheticEmail, password);
    await updateProfile(cred.user, { displayName: clean });
    return cred.user;
  } catch (err) {
    pendingDisplayName = null;
    throw err;
  }
}

export async function loginWithUsername(username: string, password: string): Promise<User> {
  const syntheticEmail = usernameToSyntheticEmail(username);
  const cred = await signInWithEmailAndPassword(auth, syntheticEmail, password);
  return cred.user;
}

export {
  onAuthStateChanged,
  signOut,
};
export type { User };

export interface UserAccountProfile {
  uid: string;
  email: string;
  bestFame: number;
  lastUsername: string;
  gold: number;
  vaultSlotsUnlocked: number;
  vaultItems: (string | null)[];
  housingTier: number;
  housingChest: (string | null)[];
}

const VALID_CLASSES: ClassId[] = ['wizard', 'archer', 'knight', 'priest', 'rogue', 'necromancer'];
const VALID_ZONES: ZoneId[] = ['TUTORIAL', 'NEXUS', 'BEACH', 'LOWLANDS', 'HIGHLANDS', 'GODLANDS'];

function sanitizeUsername(raw: string | null | undefined): string {
  const clean = (raw ?? '').trim().slice(0, 16);
  return clean.length > 0 ? clean : 'PixelHero';
}

function clampInt(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function normalizeFixedSlots(raw: unknown, size: number, unlockedCount = size): (string | null)[] {
  const out: (string | null)[] = new Array(size).fill(null);
  if (Array.isArray(raw)) {
    for (let i = 0; i < Math.min(size, unlockedCount); i++) {
      const val = raw[i];
      out[i] = typeof val === 'string' && val.length > 0 ? val.slice(0, 48) : null;
    }
  }
  return out;
}

function normalizeCharacterPayload(uid: string, char: SavedCharacter) {
  const cls = CLASSES[char.classId] ?? CLASSES.wizard;
  const inv: (string | null)[] = new Array(8).fill(null);
  for (let i = 0; i < 8; i++) {
    const item = char.inventoryIds[i];
    inv[i] = typeof item === 'string' && item.length > 0 ? item.slice(0, 48) : null;
  }
  const safeZone: ZoneId = VALID_ZONES.includes(char.highestZone) ? char.highestZone : 'TUTORIAL';

  return {
    id: char.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
    ownerId: uid,
    username: sanitizeUsername(char.username),
    classId: VALID_CLASSES.includes(char.classId) ? char.classId : 'wizard',
    level: clampInt(char.level, 1, 20),
    xp: clampInt(char.xp, 0, 10000000),
    totalXp: clampInt(char.totalXp, 0, 100000000),
    fame: clampInt(char.fame, 0, 100000000),
    kills: clampInt(char.kills, 0, 10000000),
    godKills: clampInt(char.godKills, 0, 10000000),
    highestZone: safeZone,
    timeAlive: clampInt(char.timeAlive, 0, 100000000),
    tutorialCleared: Boolean(char.tutorialCleared),
    baseStats: {
      maxHp: clampInt(char.baseStats?.maxHp ?? cls.startingStats.maxHp, 0, 5000),
      maxMp: clampInt(char.baseStats?.maxMp ?? cls.startingStats.maxMp, 0, 5000),
      att: clampInt(char.baseStats?.att ?? cls.startingStats.att, 0, 500),
      def: clampInt(char.baseStats?.def ?? cls.startingStats.def, 0, 500),
      spd: clampInt(char.baseStats?.spd ?? cls.startingStats.spd, 0, 500),
      dex: clampInt(char.baseStats?.dex ?? cls.startingStats.dex, 0, 500),
      vit: clampInt(char.baseStats?.vit ?? cls.startingStats.vit, 0, 500),
      wis: clampInt(char.baseStats?.wis ?? cls.startingStats.wis, 0, 500),
    },
    equipmentIds: {
      weapon:
        typeof char.equipmentIds?.weapon === 'string' && char.equipmentIds.weapon.length > 0
          ? char.equipmentIds.weapon.slice(0, 48)
          : null,
      ability:
        typeof char.equipmentIds?.ability === 'string' && char.equipmentIds.ability.length > 0
          ? char.equipmentIds.ability.slice(0, 48)
          : null,
      armor:
        typeof char.equipmentIds?.armor === 'string' && char.equipmentIds.armor.length > 0
          ? char.equipmentIds.armor.slice(0, 48)
          : null,
      ring:
        typeof char.equipmentIds?.ring === 'string' && char.equipmentIds.ring.length > 0
          ? char.equipmentIds.ring.slice(0, 48)
          : null,
    },
    inventoryIds: inv,
    hpPotions: clampInt(char.hpPotions, 0, 6),
    mpPotions: clampInt(char.mpPotions, 0, 6),
  };
}

export async function ensureUserProfile(user: User): Promise<UserAccountProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      const vaultSlotsUnlocked =
        typeof data.vaultSlotsUnlocked === 'number' ? clampInt(data.vaultSlotsUnlocked, 6, 10) : 6;
      const housingTier = typeof data.housingTier === 'number' ? clampInt(data.housingTier, 1, 3) : 1;
      const gold = typeof data.gold === 'number' ? clampInt(data.gold, 0, 100000000) : 0;
      const vaultItems = normalizeFixedSlots(data.vaultItems, 10, vaultSlotsUnlocked);
      const housingChest = normalizeFixedSlots(data.housingChest, 4, 4);

      const needsBackfill =
        typeof data.gold !== 'number' ||
        typeof data.vaultSlotsUnlocked !== 'number' ||
        !Array.isArray(data.vaultItems) ||
        typeof data.housingTier !== 'number' ||
        !Array.isArray(data.housingChest);

      if (needsBackfill) {
        await updateDoc(ref, {
          gold,
          vaultSlotsUnlocked,
          vaultItems,
          housingTier,
          housingChest,
          updatedAt: serverTimestamp(),
        });
      }

      return {
        uid: user.uid,
        email: typeof data.email === 'string' ? data.email : user.email ?? '',
        bestFame: typeof data.bestFame === 'number' ? Math.max(0, Math.round(data.bestFame)) : 0,
        lastUsername: sanitizeUsername(typeof data.lastUsername === 'string' ? data.lastUsername : null),
        gold,
        vaultSlotsUnlocked,
        vaultItems,
        housingTier,
        housingChest,
      };
    }

    const defaultName = sanitizeUsername(
      pendingDisplayName ?? user.displayName ?? user.email?.split('@')[0] ?? 'PixelHero'
    );
    pendingDisplayName = null;
    const email = (user.email ?? '').slice(0, 254);
    const vaultItems = new Array(10).fill(null);
    const housingChest = new Array(4).fill(null);

    await setDoc(ref, {
      uid: user.uid,
      email,
      bestFame: 0,
      lastUsername: defaultName,
      gold: 0,
      vaultSlotsUnlocked: 6,
      vaultItems,
      housingTier: 1,
      housingChest,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      uid: user.uid,
      email,
      bestFame: 0,
      lastUsername: defaultName,
      gold: 0,
      vaultSlotsUnlocked: 6,
      vaultItems,
      housingTier: 1,
      housingChest,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserProfileStats(
  uid: string,
  updates: { bestFame?: number; lastUsername?: string }
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (typeof updates.bestFame === 'number') {
    payload.bestFame = clampInt(updates.bestFame, 0, 100000000);
  }
  if (typeof updates.lastUsername === 'string') {
    payload.lastUsername = sanitizeUsername(updates.lastUsername);
  }
  try {
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adjustAccountGold(uid: string, delta: number): Promise<number> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Account profile not found.');
      const currentGold = clampInt(Number(snap.data().gold ?? 0), 0, 100000000);
      const nextGold = clampInt(currentGold + Math.round(delta), 0, 100000000);
      if (delta < 0 && currentGold + Math.round(delta) < 0) {
        throw new Error('Not enough Gold.');
      }
      tx.update(ref, {
        gold: nextGold,
        updatedAt: serverTimestamp(),
      });
      return nextGold;
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'Not enough Gold.') {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveAccountVault(
  uid: string,
  vaultItems: (string | null)[],
  unlockedSlots = 6
): Promise<(string | null)[]> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const normalized = normalizeFixedSlots(vaultItems, 10, unlockedSlots);
  try {
    await updateDoc(ref, {
      vaultItems: normalized,
      updatedAt: serverTimestamp(),
    });
    return normalized;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveAccountHousingChest(
  uid: string,
  housingChest: (string | null)[]
): Promise<(string | null)[]> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const normalized = normalizeFixedSlots(housingChest, 4, 4);
  try {
    await updateDoc(ref, {
      housingChest: normalized,
      updatedAt: serverTimestamp(),
    });
    return normalized;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function mapAuctionDoc(id: string, data: Record<string, unknown>): AuctionListing {
  const createdAtMs = data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : Date.now();
  const expiresAtMs = data.expiresAt instanceof Timestamp ? data.expiresAt.toMillis() : Date.now();
  const durRaw = Number(data.durationHours ?? 2);
  const durationHours: AuctionDurationHours = durRaw === 24 ? 24 : durRaw === 8 ? 8 : 2;
  return {
    id,
    sellerId: String(data.sellerId ?? ''),
    sellerName: String(data.sellerName ?? 'Adventurer'),
    itemId: String(data.itemId ?? ''),
    itemName: String(data.itemName ?? 'Unknown Item'),
    category: (data.category as AuctionListing['category']) ?? 'weapon',
    tier: String(data.tier ?? 'T1'),
    usableClasses: Array.isArray(data.usableClasses)
      ? (data.usableClasses as ClassId[])
      : ['wizard'],
    startingBid: clampInt(Number(data.startingBid ?? 1), 1, 100000000),
    currentBid: clampInt(Number(data.currentBid ?? 0), 0, 100000000),
    buyoutPrice:
      typeof data.buyoutPrice === 'number' ? clampInt(data.buyoutPrice, 1, 100000000) : null,
    highestBidderId: typeof data.highestBidderId === 'string' ? data.highestBidderId : null,
    highestBidderName: typeof data.highestBidderName === 'string' ? data.highestBidderName : null,
    durationHours,
    status: (data.status as AuctionListing['status']) ?? 'active',
    sellerClaimed: Boolean(data.sellerClaimed),
    bidderClaimed: Boolean(data.bidderClaimed),
    createdAtMs,
    expiresAtMs,
  };
}

export async function fetchActiveAuctions(): Promise<AuctionListing[]> {
  const path = 'auctions';
  try {
    const q = query(collection(db, 'auctions'), where('status', '==', 'active'), limit(60));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapAuctionDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.expiresAtMs - b.expiresAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchMyAuctions(uid: string): Promise<AuctionListing[]> {
  const path = 'auctions';
  try {
    const q = query(collection(db, 'auctions'), where('sellerId', '==', uid), limit(40));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapAuctionDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchMyBids(uid: string): Promise<AuctionListing[]> {
  const path = 'auctions';
  try {
    const q = query(collection(db, 'auctions'), where('highestBidderId', '==', uid), limit(40));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapAuctionDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.expiresAtMs - b.expiresAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPendingRefunds(uid: string): Promise<AuctionRefund[]> {
  const path = 'auctionRefunds';
  try {
    const q = query(
      collection(db, 'auctionRefunds'),
      where('recipientId', '==', uid),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          auctionId: String(data.auctionId ?? ''),
          recipientId: String(data.recipientId ?? ''),
          amount: clampInt(Number(data.amount ?? 0), 1, 100000000),
          itemName: String(data.itemName ?? 'Auction Refund'),
          claimed: Boolean(data.claimed),
          createdAtMs: data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : Date.now(),
        };
      })
      .filter((r) => !r.claimed);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function claimPendingRefunds(uid: string): Promise<{ totalGold: number; newGold: number }> {
  const refunds = await fetchPendingRefunds(uid);
  if (refunds.length === 0) {
    const userSnap = await getDoc(doc(db, 'users', uid));
    const g = userSnap.exists() ? clampInt(Number(userSnap.data().gold ?? 0), 0, 100000000) : 0;
    return { totalGold: 0, newGold: g };
  }

  let totalClaimed = 0;
  let latestGold = 0;
  for (const r of refunds) {
    const refundRef = doc(db, 'auctionRefunds', r.id);
    const userRef = doc(db, 'users', uid);
    try {
      await runTransaction(db, async (tx) => {
        const [rSnap, uSnap] = await Promise.all([tx.get(refundRef), tx.get(userRef)]);
        if (!rSnap.exists() || !uSnap.exists()) return;
        const rData = rSnap.data();
        if (rData.claimed === true || rData.recipientId !== uid) return;
        const amt = clampInt(Number(rData.amount ?? 0), 1, 100000000);
        const curGold = clampInt(Number(uSnap.data().gold ?? 0), 0, 100000000);
        const nextGold = clampInt(curGold + amt, 0, 100000000);
        tx.update(refundRef, { claimed: true, updatedAt: serverTimestamp() });
        tx.update(userRef, { gold: nextGold, updatedAt: serverTimestamp() });
        totalClaimed += amt;
        latestGold = nextGold;
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `auctionRefunds/${r.id}`);
    }
  }
  return { totalGold: totalClaimed, newGold: latestGold };
}

export async function createAuctionListing(params: {
  uid: string;
  sellerName: string;
  item: ItemDefinition;
  startingBid: number;
  buyoutPrice: number | null;
  durationHours: AuctionDurationHours;
}): Promise<string> {
  const auctionId = `auc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `auctions/${auctionId}`;
  const usableClasses = CLASS_LIST.filter((c) => canClassEquip(c.id, params.item)).map((c) => c.id);
  const startingBid = clampInt(params.startingBid, 1, 100000000);
  const buyoutPrice =
    params.buyoutPrice !== null ? clampInt(params.buyoutPrice, startingBid, 100000000) : null;
  const expiresAt = Timestamp.fromMillis(Date.now() + params.durationHours * 3600 * 1000);

  try {
    await setDoc(doc(db, 'auctions', auctionId), {
      id: auctionId,
      sellerId: params.uid,
      sellerName: sanitizeUsername(params.sellerName),
      itemId: params.item.id.slice(0, 48),
      itemName: params.item.name.slice(0, 64),
      category: params.item.category,
      tier: params.item.tier,
      usableClasses: usableClasses.length > 0 ? usableClasses : ['wizard'],
      startingBid,
      currentBid: 0,
      buyoutPrice,
      highestBidderId: null,
      highestBidderName: null,
      durationHours: params.durationHours,
      status: 'active',
      sellerClaimed: false,
      bidderClaimed: false,
      createdAt: serverTimestamp(),
      expiresAt,
      updatedAt: serverTimestamp(),
    });
    return auctionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function placeAuctionBid(params: {
  auctionId: string;
  bidderUid: string;
  bidderName: string;
  bidAmount: number;
}): Promise<{ newGold: number }> {
  const auctionRef = doc(db, 'auctions', params.auctionId);
  const bidderRef = doc(db, 'users', params.bidderUid);
  const cleanName = sanitizeUsername(params.bidderName);
  const bidAmount = clampInt(params.bidAmount, 1, 100000000);

  try {
    return await runTransaction(db, async (tx) => {
      const [aSnap, uSnap] = await Promise.all([tx.get(auctionRef), tx.get(bidderRef)]);
      if (!aSnap.exists()) throw new Error('Auction no longer exists.');
      if (!uSnap.exists()) throw new Error('Player account not found.');

      const a = aSnap.data();
      if (a.status !== 'active') throw new Error('This auction has already ended.');
      const expMs = a.expiresAt instanceof Timestamp ? a.expiresAt.toMillis() : 0;
      if (Date.now() >= expMs) throw new Error('This auction has expired.');
      if (a.sellerId === params.bidderUid) throw new Error('You cannot bid on your own auction.');
      if (a.highestBidderId === params.bidderUid) {
        throw new Error('You are already the highest bidder.');
      }

      const currentBid = Number(a.currentBid ?? 0);
      const startingBid = Number(a.startingBid ?? 1);
      const minBid = currentBid > 0 ? currentBid + 1 : startingBid;
      if (bidAmount < minBid) throw new Error(`Bid must be at least ${minBid}g.`);
      if (typeof a.buyoutPrice === 'number' && bidAmount >= a.buyoutPrice) {
        throw new Error('Use Buyout to match or exceed the buyout price.');
      }

      const curGold = clampInt(Number(uSnap.data().gold ?? 0), 0, 100000000);
      if (curGold < bidAmount) throw new Error('Not enough Gold for this bid.');

      const nextGold = curGold - bidAmount;
      tx.update(bidderRef, { gold: nextGold, updatedAt: serverTimestamp() });
      tx.update(auctionRef, {
        currentBid: bidAmount,
        highestBidderId: params.bidderUid,
        highestBidderName: cleanName,
        updatedAt: serverTimestamp(),
      });

      if (typeof a.highestBidderId === 'string' && a.highestBidderId !== params.bidderUid && currentBid > 0) {
        const refundId = `ref_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        tx.set(doc(db, 'auctionRefunds', refundId), {
          id: refundId,
          auctionId: params.auctionId,
          recipientId: a.highestBidderId,
          amount: currentBid,
          itemName: String(a.itemName ?? 'Auction Item').slice(0, 64),
          claimed: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      return { newGold: nextGold };
    });
  } catch (error) {
    if (error instanceof Error && !error.message.startsWith('{')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `auctions/${params.auctionId}`);
  }
}

export async function buyoutAuction(params: {
  auctionId: string;
  buyerUid: string;
  buyerName: string;
}): Promise<{ itemId: string; newGold: number }> {
  const auctionRef = doc(db, 'auctions', params.auctionId);
  const buyerRef = doc(db, 'users', params.buyerUid);
  const cleanName = sanitizeUsername(params.buyerName);

  try {
    return await runTransaction(db, async (tx) => {
      const [aSnap, uSnap] = await Promise.all([tx.get(auctionRef), tx.get(buyerRef)]);
      if (!aSnap.exists()) throw new Error('Auction no longer exists.');
      if (!uSnap.exists()) throw new Error('Player account not found.');

      const a = aSnap.data();
      if (a.status !== 'active') throw new Error('This auction has already ended.');
      const expMs = a.expiresAt instanceof Timestamp ? a.expiresAt.toMillis() : 0;
      if (Date.now() >= expMs) throw new Error('This auction has expired.');
      if (a.sellerId === params.buyerUid) throw new Error('You cannot buy your own auction.');
      if (typeof a.buyoutPrice !== 'number') throw new Error('This auction has no buyout price.');

      const buyoutPrice = clampInt(a.buyoutPrice, 1, 100000000);
      const currentBid = clampInt(Number(a.currentBid ?? 0), 0, 100000000);
      const alreadyHighBidder = a.highestBidderId === params.buyerUid;
      const costToPay = alreadyHighBidder ? Math.max(0, buyoutPrice - currentBid) : buyoutPrice;

      const curGold = clampInt(Number(uSnap.data().gold ?? 0), 0, 100000000);
      if (curGold < costToPay) throw new Error('Not enough Gold for instant buyout.');

      const nextGold = curGold - costToPay;
      tx.update(buyerRef, { gold: nextGold, updatedAt: serverTimestamp() });
      tx.update(auctionRef, {
        status: 'sold',
        currentBid: buyoutPrice,
        highestBidderId: params.buyerUid,
        highestBidderName: cleanName,
        bidderClaimed: true,
        updatedAt: serverTimestamp(),
      });

      if (
        typeof a.highestBidderId === 'string' &&
        a.highestBidderId !== params.buyerUid &&
        currentBid > 0
      ) {
        const refundId = `ref_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        tx.set(doc(db, 'auctionRefunds', refundId), {
          id: refundId,
          auctionId: params.auctionId,
          recipientId: a.highestBidderId,
          amount: currentBid,
          itemName: String(a.itemName ?? 'Auction Item').slice(0, 64),
          claimed: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      return { itemId: String(a.itemId), newGold: nextGold };
    });
  } catch (error) {
    if (error instanceof Error && !error.message.startsWith('{')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `auctions/${params.auctionId}`);
  }
}

export async function cancelOrReclaimAuction(
  auctionId: string,
  sellerUid: string
): Promise<{ itemId: string }> {
  const auctionRef = doc(db, 'auctions', auctionId);
  try {
    return await runTransaction(db, async (tx) => {
      const aSnap = await tx.get(auctionRef);
      if (!aSnap.exists()) throw new Error('Auction not found.');
      const a = aSnap.data();
      if (a.sellerId !== sellerUid) throw new Error('Not your auction.');
      if (a.status !== 'active') throw new Error('Auction is already closed.');
      if (a.highestBidderId !== null) throw new Error('Cannot cancel an auction that already has bids.');
      const expMs = a.expiresAt instanceof Timestamp ? a.expiresAt.toMillis() : 0;
      const nextStatus = Date.now() >= expMs ? 'expired' : 'cancelled';
      tx.update(auctionRef, {
        status: nextStatus,
        sellerClaimed: true,
        updatedAt: serverTimestamp(),
      });
      return { itemId: String(a.itemId) };
    });
  } catch (error) {
    if (error instanceof Error && !error.message.startsWith('{')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `auctions/${auctionId}`);
  }
}

export async function claimSoldAuctionGold(
  auctionId: string,
  sellerUid: string
): Promise<{ goldEarned: number; newGold: number }> {
  const auctionRef = doc(db, 'auctions', auctionId);
  const sellerRef = doc(db, 'users', sellerUid);
  try {
    return await runTransaction(db, async (tx) => {
      const [aSnap, uSnap] = await Promise.all([tx.get(auctionRef), tx.get(sellerRef)]);
      if (!aSnap.exists() || !uSnap.exists()) throw new Error('Record not found.');
      const a = aSnap.data();
      if (a.sellerId !== sellerUid || a.sellerClaimed) {
        throw new Error('Already claimed or unauthorized.');
      }
      const expMs = a.expiresAt instanceof Timestamp ? a.expiresAt.toMillis() : 0;
      const isWonExpired = a.status === 'active' && Date.now() >= expMs && a.highestBidderId !== null;
      if (a.status !== 'sold' && !isWonExpired) {
        throw new Error('Auction has not been sold yet.');
      }
      const goldEarned = clampInt(Number(a.currentBid ?? 0), 0, 100000000);
      const curGold = clampInt(Number(uSnap.data().gold ?? 0), 0, 100000000);
      const nextGold = clampInt(curGold + goldEarned, 0, 100000000);

      tx.update(auctionRef, {
        status: 'sold',
        sellerClaimed: true,
        updatedAt: serverTimestamp(),
      });
      tx.update(sellerRef, {
        gold: nextGold,
        updatedAt: serverTimestamp(),
      });
      return { goldEarned, newGold: nextGold };
    });
  } catch (error) {
    if (error instanceof Error && !error.message.startsWith('{')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `auctions/${auctionId}`);
  }
}

export async function claimWonAuctionItem(
  auctionId: string,
  winnerUid: string
): Promise<{ item: ItemDefinition }> {
  const auctionRef = doc(db, 'auctions', auctionId);
  try {
    return await runTransaction(db, async (tx) => {
      const aSnap = await tx.get(auctionRef);
      if (!aSnap.exists()) throw new Error('Auction not found.');
      const a = aSnap.data();
      if (a.highestBidderId !== winnerUid || a.bidderClaimed) {
        throw new Error('Already claimed or not the winner.');
      }
      const expMs = a.expiresAt instanceof Timestamp ? a.expiresAt.toMillis() : 0;
      if (a.status !== 'sold' && !(a.status === 'active' && Date.now() >= expMs)) {
        throw new Error('Auction has not ended yet.');
      }
      const item = getItem(String(a.itemId));
      if (!item) throw new Error('Item definition missing.');
      tx.update(auctionRef, {
        status: 'sold',
        bidderClaimed: true,
        updatedAt: serverTimestamp(),
      });
      return { item };
    });
  } catch (error) {
    if (error instanceof Error && !error.message.startsWith('{')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `auctions/${auctionId}`);
  }
}

export async function fetchUserCharacters(uid: string): Promise<SavedCharacter[]> {
  const path = `users/${uid}/characters`;
  try {
    const q = query(collection(db, 'users', uid, 'characters'), where('ownerId', '==', uid), limit(6));
    const snap = await getDocs(q);
    const list: SavedCharacter[] = [];
    for (const d of snap.docs) {
      const data = d.data();
      if (!VALID_CLASSES.includes(data.classId as ClassId)) continue;
      const createdTs = data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : Date.now();
      const inv: (string | null)[] = new Array(8).fill(null);
      if (Array.isArray(data.inventoryIds)) {
        for (let i = 0; i < 8; i++) {
          inv[i] = typeof data.inventoryIds[i] === 'string' ? data.inventoryIds[i] : null;
        }
      }
      list.push({
        id: d.id,
        username: sanitizeUsername(typeof data.username === 'string' ? data.username : 'PixelHero'),
        classId: data.classId as ClassId,
        level: clampInt(Number(data.level ?? 1), 1, 20),
        xp: clampInt(Number(data.xp ?? 0), 0, 10000000),
        totalXp: clampInt(Number(data.totalXp ?? 0), 0, 100000000),
        fame: clampInt(Number(data.fame ?? 0), 0, 100000000),
        kills: clampInt(Number(data.kills ?? 0), 0, 10000000),
        godKills: clampInt(Number(data.godKills ?? 0), 0, 10000000),
        highestZone: VALID_ZONES.includes(data.highestZone as ZoneId)
          ? (data.highestZone as ZoneId)
          : 'TUTORIAL',
        timeAlive: clampInt(Number(data.timeAlive ?? 0), 0, 100000000),
        tutorialCleared: Boolean(data.tutorialCleared),
        baseStats: data.baseStats ?? { ...CLASSES[data.classId as ClassId].startingStats },
        equipmentIds: {
          weapon: typeof data.equipmentIds?.weapon === 'string' ? data.equipmentIds.weapon : null,
          ability: typeof data.equipmentIds?.ability === 'string' ? data.equipmentIds.ability : null,
          armor: typeof data.equipmentIds?.armor === 'string' ? data.equipmentIds.armor : null,
          ring: typeof data.equipmentIds?.ring === 'string' ? data.equipmentIds.ring : null,
        },
        inventoryIds: inv,
        hpPotions: clampInt(Number(data.hpPotions ?? 3), 0, 6),
        mpPotions: clampInt(Number(data.mpPotions ?? 2), 0, 6),
        createdAt: createdTs,
      });
    }
    list.sort((a, b) => a.createdAt - b.createdAt);
    return list.slice(0, 6);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCloudCharacter(uid: string, char: SavedCharacter): Promise<void> {
  const payload = normalizeCharacterPayload(uid, char);
  const path = `users/${uid}/characters/${payload.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'characters', payload.id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCloudCharacter(uid: string, char: SavedCharacter): Promise<void> {
  const payload = normalizeCharacterPayload(uid, char);
  const path = `users/${uid}/characters/${payload.id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'characters', payload.id), {
      username: payload.username,
      level: payload.level,
      xp: payload.xp,
      totalXp: payload.totalXp,
      fame: payload.fame,
      kills: payload.kills,
      godKills: payload.godKills,
      highestZone: payload.highestZone,
      timeAlive: payload.timeAlive,
      tutorialCleared: payload.tutorialCleared,
      baseStats: payload.baseStats,
      equipmentIds: payload.equipmentIds,
      inventoryIds: payload.inventoryIds,
      hpPotions: payload.hpPotions,
      mpPotions: payload.mpPotions,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudCharacter(uid: string, characterId: string): Promise<void> {
  const cleanId = characterId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const path = `users/${uid}/characters/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'characters', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

const VALID_ROOM_ZONES = new Set([
  'TUTORIAL',
  'NEXUS',
  'REALM',
  'VAULT',
  'AUCTION',
  'HOUSING',
  'BEACH',
  'LOWLANDS',
  'HIGHLANDS',
  'GODLANDS',
]);
const ROOM_ENTRY_TTL_MS = 30000;

function sanitizeRoomPlayer(raw: unknown, fallbackNow: number): RoomPlayerEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const peerId = typeof r.peerId === 'string' ? r.peerId.trim().slice(0, 96) : '';
  const uid = typeof r.uid === 'string' ? r.uid.trim().slice(0, 64) : '';
  const zone = typeof r.zone === 'string' && VALID_ROOM_ZONES.has(r.zone) ? r.zone : '';
  const updatedAt = typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? Math.round(r.updatedAt) : 0;
  if (!peerId || !uid || !zone || updatedAt <= 0) return null;
  if (fallbackNow - updatedAt > ROOM_ENTRY_TTL_MS) return null;
  return {
    peerId,
    uid,
    username: sanitizeUsername(typeof r.username === 'string' ? r.username : 'PixelHero'),
    zone,
    updatedAt,
  };
}

export async function syncNexusRoomPresence(entry: RoomPlayerEntry): Promise<RoomPlayerEntry[]> {
  const ref = doc(db, 'rooms', 'nexus');
  const now = Date.now();
  const cleanEntry: RoomPlayerEntry = {
    peerId: entry.peerId.trim().slice(0, 96),
    uid: entry.uid.trim().slice(0, 64),
    username: sanitizeUsername(entry.username),
    zone: VALID_ROOM_ZONES.has(entry.zone) ? entry.zone : 'NEXUS',
    updatedAt: now,
  };

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const rawPlayers = snap.exists() && Array.isArray(snap.data().players) ? snap.data().players : [];
      const activeOthers: RoomPlayerEntry[] = [];
      for (const raw of rawPlayers) {
        const parsed = sanitizeRoomPlayer(raw, now);
        if (!parsed) continue;
        if (parsed.peerId === cleanEntry.peerId) continue;
        activeOthers.push(parsed);
      }

      // Keep newest 59 peers plus current player to respect max list cap of 60
      activeOthers.sort((a, b) => b.updatedAt - a.updatedAt);
      const trimmedOthers = activeOthers.slice(0, 59);
      const nextPlayers: RoomPlayerEntry[] = [cleanEntry, ...trimmedOthers];

      if (!snap.exists()) {
        tx.set(ref, {
          players: nextPlayers,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(ref, {
          players: nextPlayers,
          updatedAt: serverTimestamp(),
        });
      }

      return trimmedOthers;
    });
  } catch (error) {
    console.warn('Nexus room sync skipped:', error);
    return [];
  }
}

export async function removeNexusRoomPresence(uid: string, peerId: string | null): Promise<void> {
  if (!uid) return;
  const ref = doc(db, 'rooms', 'nexus');
  const now = Date.now();
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return;
      const rawPlayers = Array.isArray(snap.data().players) ? snap.data().players : [];
      const nextPlayers: RoomPlayerEntry[] = [];
      for (const raw of rawPlayers) {
        const parsed = sanitizeRoomPlayer(raw, now);
        if (!parsed) continue;
        if (peerId ? parsed.peerId === peerId : parsed.uid === uid) continue;
        nextPlayers.push(parsed);
      }
      tx.update(ref, {
        players: nextPlayers.slice(0, 60),
        updatedAt: serverTimestamp(),
      });
    });
  } catch {
    // Best-effort cleanup on leave/signout
  }
}
