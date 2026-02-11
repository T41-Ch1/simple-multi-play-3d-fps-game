// ============================================================
//  マルチプレイヤー3D FPS サーバー
//  Express (静的ファイル配信) + WebSocket (リアルタイム通信)
// ============================================================
import express from "express";
import { createServer } from "http";
import { WebSocketServer } from "ws";

// ===== 定数 =====
const PORT = 3000;
const TICK_RATE = 20; // サーバーのゲームループ実行頻度 (1秒あたり20回)
const TICK_INTERVAL = 1000 / TICK_RATE;
const ARENA_SIZE = 80;
const WALL_HEIGHT = 6;
const MAX_PLAYERS = 8;
const MAX_AMMO = 30;
const ENEMY_HIT_RADIUS = 1.0; // 敵の当たり判定半径
const RESPAWN_TIME = 5; // リスポーンまでの秒数
const WAVE_DELAY = 3; // ウェーブ間の待ち時間（秒）

// プレイヤー色パレット
const PLAYER_COLORS = [
  0x4488ff, 0x44ff88, 0xff8844, 0xff44ff, 0xffff44, 0x44ffff, 0xff4444,
  0xaa44ff,
];

// ===== シード付き乱数生成器 =====
// サーバーとクライアントで同じシードを使い、同一の障害物配置を保証する
function createRNG(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) & 0xffffffff;
    return (s >>> 0) / 0xffffffff;
  };
}

// ===== 障害物データの生成（決定論的） =====
function generateObstacles() {
  const rng = createRNG(42);
  const positions = [
    { x: 15, z: 15 },
    { x: -15, z: 15 },
    { x: 15, z: -15 },
    { x: -15, z: -15 },
    { x: 0, z: 30 },
    { x: 30, z: 0 },
    { x: -30, z: 0 },
    { x: 0, z: -30 },
    { x: 25, z: 25 },
    { x: -25, z: -25 },
    { x: -25, z: 25 },
    { x: 25, z: -25 },
    { x: 40, z: 10 },
    { x: -40, z: -10 },
    { x: 10, z: -40 },
    { x: -10, z: 40 },
  ];
  return positions.map((pos) => ({
    x: pos.x,
    z: pos.z,
    w: 2 + rng() * 4,
    h: 2 + rng() * 3,
    d: 2 + rng() * 4,
  }));
}

const obstacleData = generateObstacles();

// アリーナ外壁のAABB (4面)
const arenaWalls = [
  {
    min: { x: -ARENA_SIZE, y: 0, z: -ARENA_SIZE - 0.5 },
    max: { x: ARENA_SIZE, y: WALL_HEIGHT, z: -ARENA_SIZE + 0.5 },
  },
  {
    min: { x: -ARENA_SIZE, y: 0, z: ARENA_SIZE - 0.5 },
    max: { x: ARENA_SIZE, y: WALL_HEIGHT, z: ARENA_SIZE + 0.5 },
  },
  {
    min: { x: -ARENA_SIZE - 0.5, y: 0, z: -ARENA_SIZE },
    max: { x: -ARENA_SIZE + 0.5, y: WALL_HEIGHT, z: ARENA_SIZE },
  },
  {
    min: { x: ARENA_SIZE - 0.5, y: 0, z: -ARENA_SIZE },
    max: { x: ARENA_SIZE + 0.5, y: WALL_HEIGHT, z: ARENA_SIZE },
  },
];

// ===== レイキャスト用の数学関数 =====

// レイとAABBの交差判定 (slab法)
function rayAABBIntersect(origin, dir, boxMin, boxMax) {
  let tmin = -Infinity;
  let tmax = Infinity;
  const keys = ["x", "y", "z"];
  for (const k of keys) {
    if (Math.abs(dir[k]) < 1e-8) {
      if (origin[k] < boxMin[k] || origin[k] > boxMax[k]) return null;
    } else {
      let t1 = (boxMin[k] - origin[k]) / dir[k];
      let t2 = (boxMax[k] - origin[k]) / dir[k];
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
  }
  if (tmax < 0) return null;
  return Math.max(tmin, 0);
}

// レイと球体の交差判定
function raySphereIntersect(origin, dir, center, radius) {
  const ocx = origin.x - center.x;
  const ocy = origin.y - center.y;
  const ocz = origin.z - center.z;
  const a = dir.x * dir.x + dir.y * dir.y + dir.z * dir.z;
  const b = 2 * (ocx * dir.x + ocy * dir.y + ocz * dir.z);
  const c = ocx * ocx + ocy * ocy + ocz * ocz - radius * radius;
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return null;
  const t = (-b - Math.sqrt(discriminant)) / (2 * a);
  return t >= 0 ? t : null;
}

// 障害物の内部にいるか判定 (2D: X-Z平面)
function isInsideObstacle(x, z, radius) {
  for (const obs of obstacleData) {
    const halfW = obs.w / 2 + radius;
    const halfD = obs.d / 2 + radius;
    if (
      x > obs.x - halfW &&
      x < obs.x + halfW &&
      z > obs.z - halfD &&
      z < obs.z + halfD
    ) {
      return true;
    }
  }
  if (
    x < -ARENA_SIZE + radius ||
    x > ARENA_SIZE - radius ||
    z < -ARENA_SIZE + radius ||
    z > ARENA_SIZE - radius
  ) {
    return true;
  }
  return false;
}

// ===== ゲーム状態 =====
const players = new Map(); // PlayerId → PlayerData
const clients = new Map(); // PlayerId → WebSocket
const enemies = [];
let wave = 0;
let nextEnemyId = 1;
let nextPlayerId = 1;
let waveCountdown = 0;
let gameActive = false;

// ===== プレイヤー管理 =====
function createPlayer(name) {
  const id = `p${nextPlayerId++}`;
  const colorIndex = (nextPlayerId - 2) % PLAYER_COLORS.length;
  // スポーン位置をランダムにばらけさせる
  const angle = Math.random() * Math.PI * 2;
  const dist = 5 + Math.random() * 10;
  return {
    id,
    name: name || `Player${id}`,
    x: Math.cos(angle) * dist,
    y: 2,
    z: Math.sin(angle) * dist,
    rx: 0,
    ry: 0,
    hp: 100,
    score: 0,
    ammo: MAX_AMMO,
    alive: true,
    respawnTimer: 0,
    colorIndex,
  };
}

// ===== 敵管理 =====
function spawnEnemy() {
  const id = nextEnemyId++;
  let x, z;
  // プレイヤーから離れた位置にスポーン
  let tries = 0;
  do {
    x = (Math.random() - 0.5) * ARENA_SIZE * 1.5;
    z = (Math.random() - 0.5) * ARENA_SIZE * 1.5;
    tries++;
  } while (Math.sqrt(x * x + z * z) < 20 && tries < 50);

  const speed = 3 + Math.random() * 2 + wave * 0.3;
  const hp = 2 + Math.floor(wave / 2);
  enemies.push({
    id,
    x,
    z,
    y: 0,
    ry: 0,
    hp,
    maxHp: hp,
    speed,
    damage: 5 + wave,
    attackRange: 3,
    attackCooldown: 0,
  });
}

function spawnWave() {
  const count = 4 + wave * 2;
  for (let i = 0; i < count; i++) spawnEnemy();
  broadcast({ type: "wave", num: wave, count });
}

// ===== 敵AI更新 =====
function updateEnemies(dt) {
  const alivePlayers = [...players.values()].filter((p) => p.alive);
  if (alivePlayers.length === 0) return;

  for (const enemy of enemies) {
    // 最寄りの生存プレイヤーを探す
    let nearest = null;
    let nearestDist = Infinity;
    for (const p of alivePlayers) {
      const dx = p.x - enemy.x;
      const dz = p.z - enemy.z;
      const dist = Math.sqrt(dx * dx + dz * dz);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = p;
      }
    }
    if (!nearest) continue;

    const dx = nearest.x - enemy.x;
    const dz = nearest.z - enemy.z;
    const dist = Math.sqrt(dx * dx + dz * dz);

    // プレイヤーの方を向く
    enemy.ry = Math.atan2(dx, dz);

    // 移動: 攻撃範囲外なら接近する
    if (dist > enemy.attackRange) {
      const dirX = dx / dist;
      const dirZ = dz / dist;
      const newX = enemy.x + dirX * enemy.speed * dt;
      const newZ = enemy.z + dirZ * enemy.speed * dt;

      if (!isInsideObstacle(newX, newZ, 0.6)) {
        enemy.x = newX;
        enemy.z = newZ;
      } else {
        // 迂回: 直交方向へ移動
        const altX = enemy.x + -dirZ * enemy.speed * dt;
        const altZ = enemy.z + dirX * enemy.speed * dt;
        if (!isInsideObstacle(altX, altZ, 0.6)) {
          enemy.x = altX;
          enemy.z = altZ;
        }
      }
    }

    // 攻撃: 射程内に入ったらダメージ
    if (dist < enemy.attackRange) {
      enemy.attackCooldown -= dt;
      if (enemy.attackCooldown <= 0) {
        nearest.hp -= enemy.damage;
        enemy.attackCooldown = 1.0;
        sendTo(nearest.id, {
          type: "playerHit",
          playerId: nearest.id,
          hp: nearest.hp,
          damage: enemy.damage,
        });
        broadcast({
          type: "playerDamaged",
          playerId: nearest.id,
          hp: nearest.hp,
        });
        if (nearest.hp <= 0) {
          nearest.alive = false;
          nearest.hp = 0;
          nearest.respawnTimer = RESPAWN_TIME;
          broadcast({ type: "playerDied", playerId: nearest.id });
        }
      }
    }

    // 浮遊アニメーション (Y軸)
    enemy.y = Math.sin(Date.now() * 0.003 + enemy.id) * 0.15;
  }
}

// ===== リスポーン処理 =====
function updateRespawns(dt) {
  for (const [, player] of players) {
    if (!player.alive) {
      player.respawnTimer -= dt;
      if (player.respawnTimer <= 0) {
        player.alive = true;
        player.hp = 100;
        player.ammo = MAX_AMMO;
        const angle = Math.random() * Math.PI * 2;
        player.x = Math.cos(angle) * 5;
        player.y = 2;
        player.z = Math.sin(angle) * 5;
        sendTo(player.id, {
          type: "respawn",
          player: getPlayerState(player),
        });
        broadcast({
          type: "playerRespawned",
          playerId: player.id,
          player: getPlayerState(player),
        });
      }
    }
  }
}

// ===== ウェーブ管理 =====
function updateWaves(dt) {
  if (!gameActive) return;

  // 全敵が倒された → 次のウェーブへ
  if (enemies.length === 0 && waveCountdown <= 0) {
    waveCountdown = WAVE_DELAY;
    broadcast({ type: "waveCleared", nextWave: wave + 1, delay: WAVE_DELAY });
  }

  if (waveCountdown > 0) {
    waveCountdown -= dt;
    if (waveCountdown <= 0) {
      wave++;
      // ウェーブ間に生存プレイヤーのHPを少し回復
      for (const [, p] of players) {
        if (p.alive) {
          p.hp = Math.min(p.hp + 20, 100);
          p.ammo = MAX_AMMO;
        }
      }
      spawnWave();
    }
  }
}

// ===== ヒットスキャン処理 =====
function processShoot(player) {
  if (!player.alive || player.ammo <= 0) return;

  player.ammo--;

  // カメラの向きから射線の方向を計算
  const cosRx = Math.cos(player.rx);
  const dir = {
    x: -Math.sin(player.ry) * cosRx,
    y: Math.sin(player.rx),
    z: -Math.cos(player.ry) * cosRx,
  };
  const origin = { x: player.x, y: player.y, z: player.z };

  let closestDist = Infinity;
  let closestHit = null;

  // 敵との判定
  for (const enemy of enemies) {
    const center = { x: enemy.x, y: 1.0, z: enemy.z };
    const t = raySphereIntersect(origin, dir, center, ENEMY_HIT_RADIUS);
    if (t !== null && t < closestDist) {
      closestDist = t;
      closestHit = { type: "enemy", target: enemy, t };
    }
  }

  // 障害物との判定
  for (const obs of obstacleData) {
    const boxMin = { x: obs.x - obs.w / 2, y: 0, z: obs.z - obs.d / 2 };
    const boxMax = { x: obs.x + obs.w / 2, y: obs.h, z: obs.z + obs.d / 2 };
    const t = rayAABBIntersect(origin, dir, boxMin, boxMax);
    if (t !== null && t < closestDist) {
      closestDist = t;
      closestHit = { type: "wall", t };
    }
  }

  // 外壁との判定
  for (const wall of arenaWalls) {
    const t = rayAABBIntersect(origin, dir, wall.min, wall.max);
    if (t !== null && t < closestDist) {
      closestDist = t;
      closestHit = { type: "wall", t };
    }
  }

  // ヒットポイントの計算
  const hitPos =
    closestDist < Infinity
      ? {
          x: origin.x + dir.x * closestDist,
          y: origin.y + dir.y * closestDist,
          z: origin.z + dir.z * closestDist,
        }
      : {
          x: origin.x + dir.x * 100,
          y: origin.y + dir.y * 100,
          z: origin.z + dir.z * 100,
        };

  // 射撃イベントをブロードキャスト（トレーサー表示用）
  broadcast({
    type: "shoot",
    shooterId: player.id,
    origin: { x: origin.x, y: origin.y, z: origin.z },
    hitPos,
    hitType: closestHit ? closestHit.type : "none",
  });

  // 敵へのヒット処理
  if (closestHit && closestHit.type === "enemy") {
    const enemy = closestHit.target;
    enemy.hp--;

    if (enemy.hp <= 0) {
      player.score += 100 * wave;
      const idx = enemies.indexOf(enemy);
      if (idx >= 0) enemies.splice(idx, 1);
      broadcast({
        type: "enemyKilled",
        enemyId: enemy.id,
        shooterId: player.id,
        shooterName: player.name,
        score: player.score,
        hitPos,
      });
    } else {
      broadcast({
        type: "enemyHit",
        enemyId: enemy.id,
        hp: enemy.hp,
        hitPos,
      });
    }
  }
}

// ===== ネットワーク =====
function getPlayerState(p) {
  return {
    id: p.id,
    name: p.name,
    x: p.x,
    y: p.y,
    z: p.z,
    rx: p.rx,
    ry: p.ry,
    hp: p.hp,
    score: p.score,
    ammo: p.ammo,
    alive: p.alive,
    colorIndex: p.colorIndex,
  };
}

function broadcast(msg) {
  const data = JSON.stringify(msg);
  for (const [, ws] of clients) {
    if (ws.readyState === 1) ws.send(data);
  }
}

function sendTo(playerId, msg) {
  const ws = clients.get(playerId);
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

// ===== Express + WebSocket サーバー起動 =====
const app = express();
app.use(express.static("."));
const server = createServer(app);
const wss = new WebSocketServer({ server });

wss.on("connection", (ws) => {
  if (players.size >= MAX_PLAYERS) {
    ws.send(JSON.stringify({ type: "full" }));
    ws.close();
    return;
  }

  let player = null;

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    switch (msg.type) {
      case "join": {
        player = createPlayer(msg.name);
        players.set(player.id, player);
        clients.set(player.id, ws);

        // 新プレイヤーに初期情報を送信
        ws.send(
          JSON.stringify({
            type: "init",
            yourId: player.id,
            players: Object.fromEntries(
              [...players.entries()].map(([k, v]) => [k, getPlayerState(v)]),
            ),
            enemies: enemies.map((e) => ({ ...e })),
            wave,
          }),
        );

        // 他プレイヤーに参加通知
        broadcast({
          type: "playerJoined",
          player: getPlayerState(player),
        });

        console.log(
          `[+] ${player.name} (${player.id}) が参加 (${players.size}人)`,
        );

        // ゲーム開始の判定
        if (!gameActive && players.size >= 1) {
          gameActive = true;
          if (wave === 0) {
            wave = 1;
            waveCountdown = 2; // 少し待ってから開始
          }
        }
        break;
      }

      case "move": {
        if (!player) return;
        player.x = msg.x;
        player.y = msg.y;
        player.z = msg.z;
        player.rx = msg.rx;
        player.ry = msg.ry;
        break;
      }

      case "shoot": {
        if (!player) return;
        processShoot(player);
        break;
      }

      case "reload": {
        if (!player) return;
        player.ammo = MAX_AMMO;
        break;
      }
    }
  });

  ws.on("close", () => {
    if (!player) return;
    players.delete(player.id);
    clients.delete(player.id);
    broadcast({ type: "playerLeft", playerId: player.id });
    console.log(`[-] ${player.name} (${player.id}) が退出 (${players.size}人)`);

    // 全員退出したらリセット
    if (players.size === 0) {
      enemies.length = 0;
      wave = 0;
      waveCountdown = 0;
      gameActive = false;
      nextEnemyId = 1;
      console.log("[*] 全員退出 - ゲームリセット");
    }
  });
});

// ===== サーバー側ゲームループ (20Hz) =====
let lastTick = Date.now();

setInterval(() => {
  const now = Date.now();
  const dt = Math.min((now - lastTick) / 1000, 0.1);
  lastTick = now;

  if (!gameActive || players.size === 0) return;

  updateEnemies(dt);
  updateRespawns(dt);
  updateWaves(dt);

  // ゲーム状態をブロードキャスト
  const state = {
    type: "state",
    players: Object.fromEntries(
      [...players.entries()].map(([k, v]) => [k, getPlayerState(v)]),
    ),
    enemies: enemies.map((e) => ({
      id: e.id,
      x: e.x,
      y: e.y,
      z: e.z,
      ry: e.ry,
      hp: e.hp,
      maxHp: e.maxHp,
    })),
    wave,
  };
  broadcast(state);
}, TICK_INTERVAL);

// ===== サーバー起動 =====
server.listen(PORT, () => {
  console.log(`========================================`);
  console.log(`  マルチプレイヤー3D FPS サーバー起動`);
  console.log(`  http://localhost:${PORT}`);
  console.log(`  最大${MAX_PLAYERS}人まで接続可能`);
  console.log(`========================================`);
});
