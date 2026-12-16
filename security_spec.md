# Security Specification — LA FUGA

## 1. Data Invariants
1. **Owner-Only Profile & Wallet**: `/users/{userId}` may only be read (`get`) and mutated (`create`, `update`) by the authenticated, email-verified user whose `request.auth.uid == userId`. Collection `list` on `/users` is denied.
2. **No Free Coin Minting**: User profile creation fixes `coins == 2500` and starter unlocks only. Shop purchases require `coins <= existing().coins - 800`. Entry payments require `coins == existing().coins - 1000`. Refunds and prize claims are atomically verified against `/matches/{matchId}/players/{userId}` state transitions via `get()`/`getAfter()`.
3. **Match Parent Integrity**: Subcollection `/matches/{matchId}/players/{playerId}` enforces the Master Gate (`exists(/databases/$(database)/documents/matches/$(matchId))`). Players can only create/update/delete their own player document (`playerId == request.auth.uid`).
4. **Match Phase & Start Gate**: Matches only support `phaseSize in [3, 6, 9, 12]`, `entryCost == 1000`, and only transition `'waiting' -> 'racing'` when `playerCount == phaseSize` and `readyCount == phaseSize`.
5. **Terminal State Locking**: Once a match reaches `status == 'finished'`, no further updates are permitted on `/matches/{matchId}`. Once a player marks `rewardClaimed == true` or `abandoned == true`, those flags cannot revert.
6. **Temporal Integrity & Path Hardening**: All `createdAt`/`updatedAt` timestamps must equal `request.time`. All document IDs are checked via `isValidId()`.
7. **24h Daily Streak (15 Days), Vaquero Parts & Unique Bike Paints**: Daily streak claims enforce `request.time >= lastStreakClaimAt + 24h` (or immediate Day 1 if never claimed or `> 48h` missed-day reset), strictly increment `streakCount` (`1..15 -> 1`), grant exact day coins (`250..5000`), and only unlock the corresponding Vaquero modular part (`vaquero:shoes` Day 2, `vaquero:legs` Day 4, `vaquero:chest` Day 6, `vaquero:head` Day 7) or unique streak paint (`streak-celeste` Day 3, `streak-lila` Day 5, `streak-rosado` Day 8, `streak-purpura` Day 10, `streak-fucsia` Day 12, `streak-azul-blanco` Day 13, `streak-negro-dorado` Day 15). Equipping Vaquero parts or streak paints in `loadout` requires ownership in `unlockedSkinParts` / `unlockedPaints`.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated `get` on `/users/u1`
2. Authenticated `list` on `/users`
3. Creating `/users/u1` with `coins: 999999`
4. Creating `/users/u1` with extra shadow field `isAdmin: true`
5. Updating `/users/u1` coins to `existing.coins + 10000` without an unpaid finished match doc
6. Purchasing an item while setting `coins: existing.coins` (zero cost bypass)
7. Creating `/matches/m1` with `phaseSize: 2` or `entryCost: 0`
8. Updating `/matches/m1` from `'waiting'` to `'racing'` when `readyCount < phaseSize`
9. Updating `/matches/m1` after `status == 'finished'`
10. Creating `/matches/missing/players/u1` when parent match does not exist
11. Updating `/matches/m1/players/u2` while authenticated as `u1`
12. Creating `/matches/m1` with `createdAt` forged to a client timestamp instead of `request.time`
13. Claiming Daily Streak reward before 24h elapsed, forging `streakCount` after `> 48h` gap, or adding un-earned `'vaquero:head'` / `'streak-negro-dorado'` before its streak day
14. Equipping `loadout.headSkinId: 'vaquero'` or `loadout.paintId: 'streak-negro-dorado'` when not in `unlockedSkinParts` / `unlockedPaints`
