# 3D FPS Multiplayer - ゲームの仕組み解説

## 目次

1. [ゲームの概要](#ゲームの概要)
2. [基本構造](#基本構造)
3. [ユーザーがアクセスしてからプレイ開始までの流れ](#ユーザーがアクセスしてからプレイ開始までの流れ)
4. [重要なポイント](#重要なポイント)

---

## ゲームの概要

このゲームは**マルチプレイヤー3D FPSシューティングゲーム**（CO-OPサバイバル）です。

### 主な特徴

- **クライアント・サーバー型**のリアルタイム通信
- **Three.js**による3D描画
- **WebSocket**によるマルチプレイヤー同期
- **ヒットスキャン**方式の射撃システム
- **ウェーブ制**の協力プレイ

---

## 基本構造

### アーキテクチャ

```
┌─────────────────────┐         ┌─────────────────────┐
│  クライアント        │         │  サーバー            │
│  (ブラウザ)          │         │  (Node.js)          │
├─────────────────────┤         ├─────────────────────┤
│ Three.js (3D描画)    │◄──────►│ Express (静的配信)   │
│ WebSocket (通信)     │ WS接続  │ WebSocket (通信)     │
│ FPS操作・エフェクト  │         │ ゲーム状態管理       │
└─────────────────────┘         │ 敵AI・当たり判定     │
                                └─────────────────────┘
```

---

## サーバー側（[server.js](server.js)）の役割

### 1. ゲーム状態の管理

**グローバル状態** ([server.js:151-159](server.js#L151-L159))
```javascript
const players = new Map(); // PlayerId → PlayerData
const clients = new Map(); // PlayerId → WebSocket
const enemies = [];
let wave = 0;
let nextEnemyId = 1;
let nextPlayerId = 1;
let waveCountdown = 0;
let gameActive = false;
```

- プレイヤー情報（位置、HP、スコア、弾薬）
- 敵の情報（位置、HP、移動速度）
- ウェーブ管理

### 2. 20Hzゲームループ ([server.js:590-619](server.js#L590-L619))

```javascript
setInterval(() => {
  updateEnemies(dt);   // 敵のAI更新
  updateRespawns(dt);  // リスポーン処理
  updateWaves(dt);     // ウェーブ進行管理
  broadcast(state);    // 全クライアントにゲーム状態をブロードキャスト
}, TICK_INTERVAL); // 50ms = 20Hz
```

### 3. ヒットスキャン射撃判定 ([server.js:353-449](server.js#L353-L449))

- **レイキャスト**（光線追跡）で弾道を計算
- 敵・障害物・壁との衝突判定
- ダメージ処理とスコア計算

---

## クライアント側（[game.js](game.js)）の役割

### 1. 3D描画 ([game.js:73-176](game.js#L73-L176))

```javascript
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 200);
const renderer = new THREE.WebGLRenderer({ antialias: true });
```

- Three.jsでアリーナ、プレイヤー、敵、障害物を描画
- カメラ（FPS視点）の制御

### 2. プレイヤー操作 ([game.js:778-850](game.js#L778-L850))

- **WASD**移動、**マウス**視点、**左クリック**射撃
- ジャンプ、リロード機能
- 位置・視点をサーバーに送信

### 3. ネットワーク同期 ([game.js:853-873](game.js#L853-L873))

- サーバーから受信した他プレイヤー・敵の位置を**補間**してスムーズに表示

### 4. エフェクト

- パーティクル（血しぶき、壁への着弾）
- トレーサー（弾道の軌跡）
- マズルフラッシュ、ダメージフラッシュ

---

## 通信フロー

### クライアント → サーバー

| メッセージ | 内容 |
|-----------|------|
| `join` | プレイヤー参加 |
| `move` | 位置・視点の更新 |
| `shoot` | 射撃 |
| `reload` | リロード |

### サーバー → クライアント

| メッセージ | 内容 |
|-----------|------|
| `init` | 初期データ（自分のID、既存プレイヤー・敵） |
| `state` | ゲーム状態（全プレイヤー・敵の位置、HP、スコア等） |
| `shoot` | 射撃イベント（トレーサー表示用） |
| `enemyKilled` | 敵撃破 |
| `wave` | ウェーブ開始 |
| `playerJoined` | プレイヤー参加通知 |
| `playerLeft` | プレイヤー退出通知 |

---

## ユーザーがアクセスしてからプレイ開始までの流れ

### フロー図

```
┌─────────────────────┐
│ 1. HTTPリクエスト   │  ユーザーがlocalhost:3000にアクセス
│   → index.html返却  │
└──────────┬──────────┘
           │
┌──────────▼──────────┐
│ 2. HTMLパース       │  ブラウザがHTMLを解析
│   → game.js読込     │  Three.jsをCDNから取得
└──────────┬──────────┘
           │
┌──────────▼──────────┐
│ 3. Three.js初期化   │  シーン、カメラ、ワールド生成
│   → animate()開始   │  描画ループ開始（まだ操作不可）
└──────────┬──────────┘
           │
┌──────────▼──────────┐
│ 4. WebSocket接続    │  connect()が自動実行
│   → ws.onopen       │  接続確立、joinメッセージ送信
└──────────┬──────────┘
           │
┌──────────▼──────────┐
│ 5. スタート画面表示 │  「クリックしてゲーム開始」
│   (操作待ち)        │  isLocked = false
└──────────┬──────────┘
           │
┌──────────▼──────────┐
│ 6. ユーザークリック │  ポインターロック要求
│   → isLocked=true   │
└──────────┬──────────┘
           │
┌──────────▼──────────┐
│ 7. サーバー処理     │  ・createPlayer()でプレイヤー作成
│   (joinメッセージ)  │  ・players.set()で状態に追加
│                     │  ・gameActive = true
│                     │  ・waveCountdown = 2（2秒後開始）
└──────────┬──────────┘
           │
┌──────────▼──────────┐
│ 8. 初期データ受信   │  ・initメッセージ受信
│   (initメッセージ)  │  ・myId設定
│                     │  ・他プレイヤー/敵モデル生成
└──────────┬──────────┘
           │
┌──────────▼──────────┐
│ 9. ゲーム開始！     │  サーバー: 20Hzループ動作
│                     │  クライアント: update()実行開始
│                     │  2秒後にWAVE 1の敵がスポーン
└─────────────────────┘
```

---

### 詳細な流れ

#### 1. HTTPリクエスト → 静的ファイル配信

**ブラウザ**: `http://localhost:3000` にアクセス

**サーバー** ([server.js:481-484](server.js#L481-L484)):
```javascript
const app = express();
app.use(express.static(".")); // カレントディレクトリを公開
const server = createServer(app);
```
- Expressが [index.html](index.html) を返す
- ブラウザが `game.js`, `style.css` も自動的にリクエスト

---

#### 2. HTML読み込み → Three.js初期化

**ブラウザ**: HTMLをパース

[index.html:72-80](index.html#L72-L80) の importmap により:
```html
<script type="importmap">
  {
    "imports": {
      "three": "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js",
      "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/"
    }
  }
</script>
<script type="module" src="game.js"></script>
```
- CDNからThree.jsライブラリをロード
- [game.js](game.js) がモジュールとして実行開始

---

#### 3. クライアント初期化（Three.jsシーン構築）

**[game.js](game.js)**: トップレベルコードが実行される

##### 3-1. Three.js シーンセットアップ ([game.js:74-91](game.js#L74-L91))
```javascript
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 200);
const renderer = new THREE.WebGLRenderer({ antialias: true });
```
- 3D空間、カメラ、レンダラーを作成

##### 3-2. ライティング ([game.js:94-106](game.js#L94-L106))
- 環境光、平行光源、ポイントライトを追加

##### 3-3. ワールド生成 ([game.js:108-176](game.js#L108-L176))
- 床、外壁、障害物（カバー）を生成
- **重要**: シード42で決定論的に生成（サーバーと同じ配置）

##### 3-4. 武器モデル ([game.js:179-211](game.js#L179-L211))
- カメラに銃のモデルをアタッチ

##### 3-5. アニメーションループ開始 ([game.js:907-911](game.js#L907-L911))
```javascript
function animate() {
  requestAnimationFrame(animate);
  update();
  renderer.render(scene, camera);
}
animate();
```
- 描画ループが開始（ただし、まだゲームロジックは動いていない）

---

#### 4. WebSocket接続の自動開始

**[game.js:924](game.js#L924)**: 初期化の最後に自動実行
```javascript
connect();
```

**[game.js:455-486](game.js#L455-L486)**: `connect()` 関数
```javascript
function connect() {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  ws = new WebSocket(`${protocol}//${location.host}`);

  ws.onopen = () => {
    isConnected = true;
    connStatus.textContent = "接続済み";
    const name = nameInput.value.trim() || `Player${Math.floor(Math.random() * 9999)}`;
    ws.send(JSON.stringify({ type: "join", name }));
  };

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    handleServerMessage(msg);
  };
}
```

**サーバー** ([server.js:487-492](server.js#L487-L492)): WebSocket接続を受け入れ
```javascript
wss.on("connection", (ws) => {
  if (players.size >= MAX_PLAYERS) {
    ws.send(JSON.stringify({ type: "full" }));
    ws.close();
    return;
  }
  // この時点ではまだプレイヤーは作成されない
  // joinメッセージを待つ
});
```

---

#### 5. スタート画面の表示

**状態**:
- `isLocked = false` (ポインターロックされていない)
- `isConnected = true` (WebSocketは接続済み)
- [index.html:39-61](index.html#L39-L61) のスタート画面が表示されている

**画面**:
```
┌─────────────────────────┐
│  3D FPS MULTIPLAYER     │
│  CO-OP サバイバル        │
│  [名前入力欄]           │
│  クリックしてゲーム開始  │
│  操作方法: ...          │
└─────────────────────────┘
```

---

#### 6. ユーザーがクリック → ゲーム開始

**[game.js:721-725](game.js#L721-L725)**: スタート画面クリック
```javascript
startScreen.addEventListener("click", () => {
  startScreen.style.display = "none";
  document.body.requestPointerLock(); // マウスカーソルを隠してFPS操作モードに
  if (!isConnected) connect(); // 既に接続済みなので実行されない
});
```

**[game.js:711-716](game.js#L711-L716)**: ポインターロック成功
```javascript
document.addEventListener("pointerlockchange", () => {
  isLocked = !!document.pointerLockElement; // true
  // isLocked = trueになったので、update()関数が動き始める
});
```

**注目**: WebSocket接続時に既に `join` メッセージが送信されている ([game.js:469](game.js#L469))

---

#### 7. サーバー側: プレイヤー作成とゲーム開始

**サーバー** ([server.js:505-541](server.js#L505-L541)): `join` メッセージ受信
```javascript
case "join": {
  player = createPlayer(msg.name);  // ①プレイヤーオブジェクト作成
  players.set(player.id, player);   // ②グローバル状態に追加
  clients.set(player.id, ws);       // ③WebSocketを紐付け

  // ④新プレイヤーに初期データ送信
  ws.send(JSON.stringify({
    type: "init",
    yourId: player.id,
    players: {...}, // 既存の全プレイヤー
    enemies: [...],  // 既存の全敵
    wave,
  }));

  // ⑤他プレイヤーに参加通知
  broadcast({
    type: "playerJoined",
    player: getPlayerState(player),
  });

  // ⑥ゲーム開始判定
  if (!gameActive && players.size >= 1) {
    gameActive = true;
    if (wave === 0) {
      wave = 1;
      waveCountdown = 2; // 2秒後にウェーブ1開始
    }
  }
}
```

**[server.js:162-183](server.js#L162-L183)**: `createPlayer()` の詳細
```javascript
function createPlayer(name) {
  const id = `p${nextPlayerId++}`;
  const colorIndex = (nextPlayerId - 2) % PLAYER_COLORS.length; // プレイヤー色の決定
  const angle = Math.random() * Math.PI * 2;
  const dist = 5 + Math.random() * 10;
  return {
    id,
    name: name || `Player${id}`,
    x: Math.cos(angle) * dist,  // ランダムなスポーン位置
    y: 2,
    z: Math.sin(angle) * dist,
    rx: 0, ry: 0,
    hp: 100,
    score: 0,
    ammo: MAX_AMMO,
    alive: true,
    respawnTimer: 0,
    colorIndex, // プレイヤーごとに異なる色
  };
}
```

---

#### 8. クライアント側: 初期データ受信とゲーム開始

**[game.js:491-509](game.js#L491-L509)**: `init` メッセージ受信
```javascript
case "init":
  myId = msg.yourId;           // ①自分のIDを保存
  currentWave = msg.wave;

  // ②既存プレイヤーのモデルを生成
  for (const [id, pdata] of Object.entries(msg.players)) {
    if (id === myId) {
      myHp = pdata.hp;
      myScore = pdata.score;
      myAmmo = pdata.ammo;
    } else {
      otherPlayers.set(id, createPlayerModel(pdata)); // 他プレイヤーの3Dモデル作成
    }
  }

  // ③既存の敵のモデルを生成
  for (const edata of msg.enemies) {
    enemyMeshes.set(edata.id, createEnemyModel(edata));
  }

  updateHUD();
```

---

#### 9. ゲームループ開始

##### サーバー側 ([server.js:590-619](server.js#L590-L619))
```javascript
setInterval(() => {
  const now = Date.now();
  const dt = Math.min((now - lastTick) / 1000, 0.1);

  if (!gameActive || players.size === 0) return; // ①ここでgameActiveチェック

  updateEnemies(dt);   // 敵AI更新
  updateRespawns(dt);  // リスポーン処理
  updateWaves(dt);     // ウェーブ管理（2秒後に最初の敵をスポーン）

  // ゲーム状態を全クライアントに送信
  broadcast({
    type: "state",
    players: {...},
    enemies: [...],
    wave,
  });
}, TICK_INTERVAL); // 20Hz = 50ms間隔
```

##### クライアント側 ([game.js:767-904](game.js#L767-L904))
```javascript
function update() {
  const dt = Math.min(clock.getDelta(), 0.05);

  if (!isLocked || !isConnected) return; // ①isLocked=trueになったので実行される

  if (isDead) return; // まだ死んでいないので続行

  // プレイヤー移動処理
  // 射撃処理
  // 他プレイヤー・敵の補間
  // パーティクル更新
  // etc...
}
```

---

## 重要なポイント

### 1. WebSocket接続はページ読み込み時に自動開始 ([game.js:924](game.js#L924))
- ユーザーがクリックする前に既に接続済み
- クリック時には `join` メッセージも既に送信済み

### 2. ポインターロックがゲーム操作の鍵
- `isLocked = true` になって初めて `update()` が実行される ([game.js:770](game.js#L770))

### 3. サーバーは `gameActive` フラグで制御 ([server.js:159](server.js#L159), [server.js:534-540](server.js#L534-L540))
- 1人以上参加で `gameActive = true`
- ゲームループはこのフラグをチェック ([server.js:595](server.js#L595))

### 4. 決定論的な世界生成
- サーバーとクライアント両方がシード42で障害物を生成 ([server.js:38-65](server.js#L38-L65), [game.js:147-176](game.js#L147-L176))
- ネットワークで障害物データを送らなくても一致

### 5. サーバー権威
- 射撃判定、ダメージ処理はすべてサーバー側で実行
- クライアントは描画とエフェクトのみ担当

---

## 起動方法

```bash
# 依存関係インストール
npm install

# サーバー起動
npm start
```

ブラウザで `http://localhost:3000` にアクセス
