# Graph Report - mogpog-waterworks  (2026-12-17)

## Corpus Check
- 73 files · ~86,434 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 9 file(s) not represented in the graph (top: .ttf 3, .bat 3, (none) 2)

## Summary
- 747 nodes · 2005 edges · 37 communities (35 shown, 2 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 85 edges (avg confidence: 0.94)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `f6db8758`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- format.ts
- history.tsx
- logActivity
- queries.ts
- schema.ts
- package.json
- expo
- Button
- getDb
- Plan: phone deletes names only with Admin approval; no adding on the phone; readings with no Accept
- Communities (13 total, 0 thin omitted)
- evalArithmetic
- tsconfig.json
- Communities (12 total, 0 thin omitted)
- Communities (12 total, 0 thin omitted)
- Communities (10 total, 0 thin omitted)
- Sheet
- build.mjs
- Encrypted export - update 4
- Graph Report - mogpog-waterworks  (2026-10-10)
- Graph Report - mogpog-waterworks  (2026-10-12)
- Plan: new look (Material 3 tonal), account edits that reach the website, activity log
- Billing, e-receipt and monthly remarks - update 2
- Update 3 - blurred meter flat rate and amount after due date
- AGENTS.md
- syncRemote.ts
- Next steps: sending readings from the phone to the website (database fix)
- SupabaseRemote
- Graph Report - mogpog-waterworks  (2026-10-28)
- auth.ts
- receipt/[id].tsx
- theme.ts
- reading/[id].tsx
- useTheme
- types/index.ts
- account/[id].tsx

## God Nodes (most connected - your core abstractions)
1. `getDb()` - 70 edges
2. `useTheme()` - 43 edges
3. `AccountDetailScreen()` - 38 edges
4. `logActivity()` - 30 edges
5. `ReadingEntryScreen()` - 29 edges
6. `norm()` - 27 edges
7. `getSetting()` - 27 edges
8. `parseOfficialWorkbook()` - 22 edges
9. `ImportScreen()` - 21 edges
10. `react` - 21 edges

## Surprising Connections (you probably didn't know these)
- `Status` --references--> `SupabaseRemote`  [INFERRED]
  NEXT-STEPS-DATABASE.md → lib/syncRemote.ts
- `Step 2 - the phone (done on `offline-sync`)` --references--> `SupabaseRemote`  [INFERRED]
  NEXT-STEPS-DATABASE.md → lib/syncRemote.ts
- `What `offline-sync` already does (tested on the phone 2026-12-16)` --references--> `SupabaseRemote`  [INFERRED]
  NEXT-STEPS-DATABASE.md → lib/syncRemote.ts
- `God Nodes (most connected - your core abstractions)` --references--> `AccountDetailScreen()`  [INFERRED]
  graphify-exports/mogpog-waterworks_GRAPH_REPORT_2026-10-01_2234.md → app/account/[id].tsx
- `God Nodes (most connected - your core abstractions)` --references--> `AccountDetailScreen()`  [INFERRED]
  graphify-exports/mogpog-waterworks_GRAPH_REPORT_2026-10-10_2006.md → app/account/[id].tsx

## Import Cycles
- None detected.

## Communities (37 total, 2 thin omitted)

### Community 0 - "format.ts"
Cohesion: 0.06
Nodes (93): hashBytes(), ImportScreen(), handleConfirm(), handlePick(), readAndPlan(), Pending, Stat(), useStyles (+85 more)

### Community 1 - "history.tsx"
Cohesion: 0.20
Nodes (11): ACTION_LABEL, FIELD, FILTERS, HistoryScreen(), markFor(), summary(), useStyles, when() (+3 more)

### Community 2 - "logActivity"
Cohesion: 0.27
Nodes (17): SettingsScreen(), handleSave(), useStyles, getSunlight(), setSunlightState(), useSunlight(), logActivity(), getSetting() (+9 more)

### Community 3 - "queries.ts"
Cohesion: 0.08
Nodes (48): BarangayScreen(), handleMarkNoReading(), Filter, useStyles, ExportScreen(), doExport(), KEY_FINGERPRINT, monthLabel() (+40 more)

### Community 4 - "schema.ts"
Cohesion: 0.12
Nodes (31): ensureDb(), RootLayout(), Database, Export, Import, Official WATER READING SYSTEM workbook - update, ACCOUNT_DATA_COLUMNS, addSyncTracking() (+23 more)

### Community 5 - "package.json"
Cohesion: 0.05
Nodes (49): dependencies, expo@~54.0.35, expo-crypto@~15.0.0, expo-document-picker@~13.0.1, expo-file-system@~19.0.23, expo-linking@~8.0.12, expo-sharing@~14.0.8, expo-splash-screen@~31.0.13 (+41 more)

### Community 6 - "expo"
Cohesion: 0.07
Nodes (26): backgroundImage, foregroundImage, monochromeImage, adaptiveIcon, package, predictiveBackGestureEnabled, projectId, expo (+18 more)

### Community 7 - "Button"
Cohesion: 0.22
Nodes (13): LoginScreen(), onSignIn(), useStyles, resultMessage(), SyncBar(), onPress(), timeAgo(), useStyles (+5 more)

### Community 8 - "getDb"
Cohesion: 0.07
Nodes (64): AccountDetailScreen(), handleCancelDelete(), handleDeleteAccount(), handleDeleteReading(), saveEdit(), DetailItem(), monthLabel(), shortMonth() (+56 more)

### Community 9 - "Plan: phone deletes names only with Admin approval; no adding on the phone; readings with no Accept"
Cohesion: 0.13
Nodes (14): 10. Rollout, 11. Decisions (owner, 2026-12-16), 12. Review findings, 1. What we are building, 2. Why (premise), 3. How it flows, 4. Supabase (`supabase/002_account_requests.sql`, new; undo and check files too), 5. Phone (`offline-sync`) (+6 more)

### Community 10 - "Communities (13 total, 0 thin omitted)"
Cohesion: 0.14
Nodes (14): Communities (13 total, 0 thin omitted), Community 0 - "Community 0", Community 10 - "Community 10", Community 11 - "Community 11", Community 12 - "Community 12", Community 1 - "Community 1", Community 2 - "Community 2", Community 3 - "Community 3" (+6 more)

### Community 11 - "evalArithmetic"
Cohesion: 0.80
Nodes (6): evalArithmetic(), expression(), factor(), number(), peek(), term()

### Community 12 - "tsconfig.json"
Cohesion: 0.40
Nodes (4): expo/tsconfig.base, compilerOptions, strict, extends

### Community 13 - "Communities (12 total, 0 thin omitted)"
Cohesion: 0.15
Nodes (13): Communities (12 total, 0 thin omitted), Community 0 - "Community 0", Community 10 - "Community 10", Community 11 - "Community 11", Community 1 - "Community 1", Community 2 - "Community 2", Community 3 - "Community 3", Community 4 - "Community 4" (+5 more)

### Community 14 - "Communities (12 total, 0 thin omitted)"
Cohesion: 0.15
Nodes (13): Communities (12 total, 0 thin omitted), Community 0 - "Community 0", Community 10 - "Community 10", Community 11 - "Community 11", Community 1 - "Community 1", Community 2 - "Community 2", Community 3 - "Community 3", Community 4 - "Community 4" (+5 more)

### Community 15 - "Communities (10 total, 0 thin omitted)"
Cohesion: 0.10
Nodes (21): BarangayMeta, Communities (10 total, 0 thin omitted), Community 0 - "Community 0", Community 1 - "Community 1", Community 2 - "Community 2", Community 3 - "Community 3", Community 4 - "Community 4", Community 5 - "Community 5" (+13 more)

### Community 16 - "Sheet"
Cohesion: 0.39
Nodes (9): ImportResult, ReadingRow, Sheet, Knowledge Gaps, Suggested Questions, Knowledge Gaps, Suggested Questions, Knowledge Gaps (+1 more)

### Community 17 - "build.mjs"
Cohesion: 0.29
Nodes (3): here, nacl, tpl

### Community 18 - "Encrypted export - update 4"
Cohesion: 0.29
Nodes (6): Behaviour, Encrypted export - update 4, File format (for reference), Files, Not changed, One-time setup by the admin

### Community 19 - "Graph Report - mogpog-waterworks  (2026-10-10)"
Cohesion: 0.29
Nodes (6): Community Hubs (Navigation), Corpus Check, Graph Freshness, Graph Report - mogpog-waterworks  (2026-10-10), Import Cycles, Summary

### Community 20 - "Graph Report - mogpog-waterworks  (2026-10-12)"
Cohesion: 0.29
Nodes (6): Community Hubs (Navigation), Corpus Check, Graph Freshness, Graph Report - mogpog-waterworks  (2026-10-12), Import Cycles, Summary

### Community 21 - "Plan: new look (Material 3 tonal), account edits that reach the website, activity log"
Cohesion: 0.07
Nodes (28): 10. Decisions (owner, 2026-12-17), 11. Still open, 1. What we are building, 2. Why (premise), 3. How it flows, 4. Part A: the new look, 5. Part B: account edits without approval, 6. Part C: activity log (+20 more)

### Community 22 - "Billing, e-receipt and monthly remarks - update 2"
Cohesion: 0.33
Nodes (5): Billing, e-receipt and monthly remarks - update 2, Database, Files, New behaviour, Not changed

### Community 23 - "Update 3 - blurred meter flat rate and amount after due date"
Cohesion: 0.33
Nodes (5): Behaviour, Database, Files, Known limits, Update 3 - blurred meter flat rate and amount after due date

### Community 26 - "syncRemote.ts"
Cohesion: 0.09
Nodes (13): PendingEdit, LogRow, DeleteRequest, Outbox, ServerRequest, activeRemote, EditsResult, LogResult (+5 more)

### Community 27 - "Next steps: sending readings from the phone to the website (database fix)"
Cohesion: 0.13
Nodes (14): Decisions (2026-12-16), Decisions still open, Known limits / review notes, Next steps: sending readings from the phone to the website (database fix), Rules for the database work, Status, Step 1 - run the SQL, Step 2 - the phone (done on `offline-sync`) (+6 more)

### Community 28 - "SupabaseRemote"
Cohesion: 0.22
Nodes (3): PendingReading, SupabaseRemote, post()

### Community 29 - "Graph Report - mogpog-waterworks  (2026-10-28)"
Cohesion: 0.29
Nodes (6): Community Hubs (Navigation), Corpus Check, Graph Freshness, Graph Report - mogpog-waterworks  (2026-10-28), Import Cycles, Summary

### Community 31 - "auth.ts"
Cohesion: 0.15
Nodes (21): handleLogout(), AuthUser, getAccessToken(), listeners, load(), Role, ROLE_LABEL, save() (+13 more)

### Community 32 - "receipt/[id].tsx"
Cohesion: 0.19
Nodes (15): longDate(), monthLabel(), ReceiptScreen(), handleShare(), useStyles, BlankRow(), Receipt(), RECEIPT_WIDTH (+7 more)

### Community 33 - "theme.ts"
Cohesion: 0.15
Nodes (14): TabIcon(), TabLayout(), DARK, DARK_M3, fontFor(), LIGHT, LIGHT_M3, listeners (+6 more)

### Community 34 - "reading/[id].tsx"
Cohesion: 0.20
Nodes (15): formatDateLabel(), generateMonthOptions(), monthLabel(), ReadingEntryScreen(), doSave(), handleSave(), REMARKS, useStyles (+7 more)

### Community 35 - "useTheme"
Cohesion: 0.28
Nodes (14): HomeScreen(), onQuery(), monthName(), Row, useStyles, BarangayRow(), Props, useStyles (+6 more)

### Community 36 - "types/index.ts"
Cohesion: 0.26
Nodes (10): AccountRow(), Props, shortRemark(), useStyles, LeadIcon(), formatCuM(), Account, Reading (+2 more)

### Community 38 - "account/[id].tsx"
Cohesion: 0.32
Nodes (9): FIELD_LABEL, LINE_STATUSES, METER_STATUSES, ButtonKind, Radius, Spacing, TOUCH, lucide-react-native (+1 more)

## Knowledge Gaps
- **1 isolated node(s):** `expo/tsconfig.base`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 251 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **2 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `getDb()` connect `getDb` to `format.ts`, `history.tsx`, `logActivity`, `queries.ts`, `receipt/[id].tsx`, `reading/[id].tsx`, `schema.ts`, `Communities (10 total, 0 thin omitted)`?**
  _High betweenness centrality (0.091) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `getDb()` (e.g. with `God Nodes (most connected - your core abstractions)` and `God Nodes (most connected - your core abstractions)`) actually correct?**
  _`getDb()` has 4 INFERRED edges - model-reasoned connections that need verification._
- **What connects `expo/tsconfig.base` to the rest of the system?**
  _1 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `format.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05862939235099981 - nodes in this community are weakly interconnected._
- **Why does `makeStyles()` connect `useTheme` to `receipt/[id].tsx`, `history.tsx`, `reading/[id].tsx`, `queries.ts`, `logActivity`, `format.ts`, `account/[id].tsx`, `types/index.ts`, `Button`, `theme.ts`, `Plan: new look (Material 3 tonal), account edits that reach the website, activity log`?**
  _High betweenness centrality (0.059) - this node is a cross-community bridge._
- **Are the 5 inferred relationships involving `AccountDetailScreen()` (e.g. with `God Nodes (most connected - your core abstractions)` and `God Nodes (most connected - your core abstractions)`) actually correct?**
  _`AccountDetailScreen()` has 5 INFERRED edges - model-reasoned connections that need verification._
- **Should `queries.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.0780399274047187 - nodes in this community are weakly interconnected._