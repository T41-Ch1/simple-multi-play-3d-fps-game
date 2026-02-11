// ============================================================
//  マルチプレイヤー 3D FPS ゲーム — クライアント
//  Three.js + WebSocket によるリアルタイムCO-OPシューター
// ============================================================
import * as THREE from "three";

// ===== 定数 =====
const MOVE_SPEED = 12;
const SPRINT_MULT = 1.6;
const JUMP_FORCE = 10;
const GRAVITY = 25;
const MOUSE_SENS = 0.002;
const MAX_AMMO = 30;
const RELOAD_TIME = 1.5;
const FIRE_RATE = 0.1;
const ARENA_SIZE = 80;
const WALL_HEIGHT = 6;
const LERP_SPEED = 0.18; // ネットワークエンティティの補間速度

// プレイヤー色パレット（サーバーと同じ）
const PLAYER_COLORS = [
  0x4488ff, 0x44ff88, 0xff8844, 0xff44ff, 0xffff44, 0x44ffff, 0xff4444,
  0xaa44ff,
];

// ===== シード付き乱数（サーバーと同一のアルゴリズム・シードで一致させる） =====
function createRNG(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) & 0xffffffff;
    return (s >>> 0) / 0xffffffff;
  };
}

// ===== 状態変数 =====
let myId = null;
let ws = null;
let isConnected = false;
let isLocked = false;
let isDead = false;
let myScore = 0;
let myHp = 100;
let myAmmo = MAX_AMMO;
let currentWave = 0;
let isReloading = false;
let reloadTimer = 0;
let fireCooldown = 0;
let velocityY = 0;
let onGround = true;

const keys = {};
const otherPlayers = new Map(); // id → { group, targetPos, targetRy, data }
const enemyMeshes = new Map(); // id → { group, targetPos, targetRy }
const particles = [];
const tracers = [];

// ===== DOM要素 =====
const scoreEl = document.getElementById("score");
const ammoEl = document.getElementById("ammo");
const hpEl = document.getElementById("hp");
const waveEl = document.getElementById("wave");
const playerCountEl = document.getElementById("playerCount");
const messageEl = document.getElementById("message");
const startScreen = document.getElementById("startScreen");
const deathScreen = document.getElementById("deathScreen");
const respawnTimerEl = document.getElementById("respawnTimer");
const killFeedEl = document.getElementById("killFeed");
const scoreboard = document.getElementById("scoreboard");
const scoreTableBody = document.querySelector("#scoreTable tbody");
const connStatus = document.getElementById("connStatus");
const nameInput = document.getElementById("nameInput");

// ===== Three.js セットアップ =====
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a1a2e);
scene.fog = new THREE.Fog(0x1a1a2e, 40, 120);

const camera = new THREE.PerspectiveCamera(
  75,
  innerWidth / innerHeight,
  0.1,
  200,
);
camera.position.set(0, 2, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

// ===== ライティング =====
scene.add(new THREE.AmbientLight(0x404060, 0.6));

const dirLight = new THREE.DirectionalLight(0xffeedd, 1.0);
dirLight.position.set(30, 50, 30);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(2048, 2048);
dirLight.shadow.camera.left = -60;
dirLight.shadow.camera.right = 60;
dirLight.shadow.camera.top = 60;
dirLight.shadow.camera.bottom = -60;
scene.add(dirLight);

scene.add(new THREE.PointLight(0x00aaff, 0.4, 60).translateY(10));

// ===== 床 =====
const floorMat = new THREE.MeshStandardMaterial({
  color: 0x333344,
  roughness: 0.85,
  metalness: 0.1,
});
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(ARENA_SIZE * 2, ARENA_SIZE * 2, 40, 40),
  floorMat,
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
scene.add(new THREE.GridHelper(ARENA_SIZE * 2, 60, 0x444466, 0x2a2a3e));

// ===== 障害物配列 =====
const obstacles = [];

// 壁生成ユーティリティ
function createWall(x, y, z, w, h, d, color = 0x555577) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color, roughness: 0.7 }),
  );
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  obstacles.push(mesh);
  return mesh;
}

// 外壁
createWall(0, WALL_HEIGHT / 2, -ARENA_SIZE, ARENA_SIZE * 2, WALL_HEIGHT, 1);
createWall(0, WALL_HEIGHT / 2, ARENA_SIZE, ARENA_SIZE * 2, WALL_HEIGHT, 1);
createWall(-ARENA_SIZE, WALL_HEIGHT / 2, 0, 1, WALL_HEIGHT, ARENA_SIZE * 2);
createWall(ARENA_SIZE, WALL_HEIGHT / 2, 0, 1, WALL_HEIGHT, ARENA_SIZE * 2);

// 内部カバー（決定論的生成 — サーバーと同じシード42）
function createCover() {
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
  for (const pos of positions) {
    const w = 2 + rng() * 4;
    const h = 2 + rng() * 3;
    const d = 2 + rng() * 4;
    const hue = rng() * 0.1 + 0.6;
    const color = new THREE.Color().setHSL(hue, 0.2, 0.3);
    createWall(pos.x, h / 2, pos.z, w, h, d, color);
  }
}
createCover();

// ===== 武器モデル =====
const gunGroup = new THREE.Group();
const barrelMesh = new THREE.Mesh(
  new THREE.BoxGeometry(0.08, 0.08, 0.6),
  new THREE.MeshStandardMaterial({
    color: 0x222222,
    metalness: 0.8,
    roughness: 0.2,
  }),
);
barrelMesh.position.set(0.15, -0.15, -0.4);
gunGroup.add(barrelMesh);

const bodyMesh = new THREE.Mesh(
  new THREE.BoxGeometry(0.12, 0.16, 0.35),
  new THREE.MeshStandardMaterial({
    color: 0x333333,
    metalness: 0.6,
    roughness: 0.3,
  }),
);
bodyMesh.position.set(0.15, -0.2, -0.15);
gunGroup.add(bodyMesh);

const handleMesh = new THREE.Mesh(
  new THREE.BoxGeometry(0.08, 0.18, 0.1),
  new THREE.MeshStandardMaterial({ color: 0x442200, roughness: 0.8 }),
);
handleMesh.position.set(0.15, -0.34, -0.05);
handleMesh.rotation.x = -0.2;
gunGroup.add(handleMesh);

camera.add(gunGroup);
scene.add(camera);

// ===== ネームタグ生成 =====
function createNameSprite(name, color = "#ffffff") {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  ctx.font = "bold 28px Arial";
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = color;
  ctx.fillText(name, 128, 42);
  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.5, 0.6, 1);
  sprite.position.y = 2.8;
  return sprite;
}

// ===== 他プレイヤーモデル生成 =====
function createPlayerModel(data) {
  const group = new THREE.Group();
  const color = PLAYER_COLORS[data.colorIndex || 0];

  const bodyE = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1.6, 0.8),
    new THREE.MeshStandardMaterial({ color, roughness: 0.5 }),
  );
  bodyE.position.y = 0.8;
  bodyE.castShadow = true;
  group.add(bodyE);

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.35, 8, 8),
    new THREE.MeshStandardMaterial({ color: 0xffccaa, roughness: 0.6 }),
  );
  head.position.y = 1.95;
  head.castShadow = true;
  group.add(head);

  const armMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color).multiplyScalar(0.7),
  });
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.0, 0.3), armMat);
  armL.position.set(-0.75, 0.8, 0);
  group.add(armL);
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.0, 0.3), armMat);
  armR.position.set(0.75, 0.8, 0);
  group.add(armR);

  const colorHex = "#" + new THREE.Color(color).getHexString();
  group.add(createNameSprite(data.name, colorHex));

  group.position.set(data.x, 0, data.z);
  scene.add(group);

  return {
    group,
    targetPos: new THREE.Vector3(data.x, 0, data.z),
    targetRy: data.ry || 0,
    data,
  };
}

// ===== 敵モデル生成 =====
function createEnemyModel(data) {
  const group = new THREE.Group();

  const bodyE = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1.6, 0.8),
    new THREE.MeshStandardMaterial({ color: 0xcc2222, roughness: 0.5 }),
  );
  bodyE.position.y = 0.8;
  bodyE.castShadow = true;
  group.add(bodyE);

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.35, 8, 8),
    new THREE.MeshStandardMaterial({ color: 0xffccaa, roughness: 0.6 }),
  );
  head.position.y = 1.95;
  head.castShadow = true;
  group.add(head);

  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0xff0000,
    emissive: 0xff0000,
    emissiveIntensity: 0.5,
  });
  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), eyeMat);
  eyeL.position.set(-0.12, 2.0, -0.28);
  group.add(eyeL);
  const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), eyeMat);
  eyeR.position.set(0.12, 2.0, -0.28);
  group.add(eyeR);

  const armMat = new THREE.MeshStandardMaterial({ color: 0xaa1111 });
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.0, 0.3), armMat);
  armL.position.set(-0.75, 0.8, 0);
  group.add(armL);
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.0, 0.3), armMat);
  armR.position.set(0.75, 0.8, 0);
  group.add(armR);

  group.position.set(data.x, data.y || 0, data.z);
  scene.add(group);

  return {
    group,
    targetPos: new THREE.Vector3(data.x, data.y || 0, data.z),
    targetRy: data.ry || 0,
  };
}

// ===== パーティクルシステム =====
function spawnParticles(position, color, count = 8) {
  for (let i = 0; i < count; i++) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.05 + Math.random() * 0.08, 4, 4),
      new THREE.MeshBasicMaterial({ color, transparent: true }),
    );
    mesh.position.copy(position);
    scene.add(mesh);
    const velocity = new THREE.Vector3(
      (Math.random() - 0.5) * 8,
      Math.random() * 6,
      (Math.random() - 0.5) * 8,
    );
    particles.push({ mesh, velocity, life: 0.6 + Math.random() * 0.4 });
  }
}

// ===== トレーサー =====
function drawTracer(from, to) {
  const geo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(from.x, from.y, from.z),
    new THREE.Vector3(to.x, to.y, to.z),
  ]);
  const mat = new THREE.LineBasicMaterial({
    color: 0xffff44,
    transparent: true,
    opacity: 0.7,
  });
  const line = new THREE.Line(geo, mat);
  scene.add(line);
  tracers.push({ line, life: 0.15 });
}

// ===== ダメージフラッシュ =====
function damageFlash() {
  const overlay = document.createElement("div");
  overlay.style.cssText = `
    position:fixed;top:0;left:0;width:100%;height:100%;
    background:rgba(255,0,0,0.3);pointer-events:none;z-index:15;
  `;
  document.body.appendChild(overlay);
  setTimeout(() => overlay.remove(), 150);
}

// ===== マズルフラッシュ =====
function muzzleFlash() {
  const flash = document.createElement("div");
  flash.className = "muzzle-flash";
  document.body.appendChild(flash);
  setTimeout(() => flash.remove(), 100);
}

// ===== キルフィード =====
function addKillFeed(text) {
  const el = document.createElement("div");
  el.className = "kill-entry";
  el.innerHTML = text;
  killFeedEl.prepend(el);
  setTimeout(() => el.classList.add("fade-out"), 3000);
  setTimeout(() => el.remove(), 3500);
  // 最大5件
  while (killFeedEl.children.length > 5) killFeedEl.lastChild.remove();
}

// ===== 壁衝突判定 =====
function checkPlayerWallCollision(newPos) {
  const r = 0.5;
  newPos.x = THREE.MathUtils.clamp(newPos.x, -ARENA_SIZE + r, ARENA_SIZE - r);
  newPos.z = THREE.MathUtils.clamp(newPos.z, -ARENA_SIZE + r, ARENA_SIZE - r);
  for (const obs of obstacles) {
    const box = new THREE.Box3().setFromObject(obs);
    box.expandByScalar(r);
    if (box.containsPoint(newPos)) {
      const center = new THREE.Vector3();
      box.getCenter(center);
      const diff = new THREE.Vector3().subVectors(newPos, center);
      const size = new THREE.Vector3();
      box.getSize(size);
      if (Math.abs(diff.x) / size.x > Math.abs(diff.z) / size.z) {
        newPos.x = diff.x > 0 ? box.max.x : box.min.x;
      } else {
        newPos.z = diff.z > 0 ? box.max.z : box.min.z;
      }
    }
  }
  return newPos;
}

// ===== HUD更新 =====
function updateHUD() {
  scoreEl.textContent = `SCORE: ${myScore}`;
  ammoEl.textContent = `AMMO: ${myAmmo}${isReloading ? " (RELOADING)" : ""}`;
  hpEl.textContent = `HP: ${myHp}`;
  hpEl.style.color = myHp > 60 ? "#4f4" : myHp > 30 ? "#ff4" : "#f44";
  waveEl.textContent = `WAVE: ${currentWave}`;
}

function showMessage(text, duration = 2000) {
  messageEl.textContent = text;
  messageEl.style.opacity = "1";
  setTimeout(() => (messageEl.style.opacity = "0"), duration);
}

// ===== スコアボード更新 =====
function updateScoreboard(playersData) {
  scoreTableBody.innerHTML = "";
  const sorted = Object.values(playersData).sort((a, b) => b.score - a.score);
  let count = 0;
  for (const p of sorted) {
    count++;
    const tr = document.createElement("tr");
    if (p.id === myId) tr.className = "self";
    const colorHex =
      "#" + new THREE.Color(PLAYER_COLORS[p.colorIndex || 0]).getHexString();
    tr.innerHTML = `
      <td style="color:${colorHex}">${p.name}</td>
      <td>${p.score}</td>
      <td>${p.hp}</td>
      <td>${p.alive ? "生存" : "死亡"}</td>
    `;
    scoreTableBody.appendChild(tr);
  }
  playerCountEl.textContent = `PLAYERS: ${count}`;
}

// ===== WebSocket接続 =====
function connect() {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  ws = new WebSocket(`${protocol}//${location.host}`);
  connStatus.textContent = "接続中...";
  connStatus.className = "";

  ws.onopen = () => {
    isConnected = true;
    connStatus.textContent = "接続済み";
    connStatus.className = "connected";
    setTimeout(() => (connStatus.style.opacity = "0"), 2000);

    const name =
      nameInput.value.trim() || `Player${Math.floor(Math.random() * 9999)}`;
    ws.send(JSON.stringify({ type: "join", name }));
  };

  ws.onclose = () => {
    isConnected = false;
    connStatus.textContent = "切断 - 再接続中...";
    connStatus.className = "disconnected";
    connStatus.style.opacity = "0.7";
    setTimeout(connect, 2000);
  };

  ws.onerror = () => {};

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    handleServerMessage(msg);
  };
}

// ===== サーバーメッセージ処理 =====
function handleServerMessage(msg) {
  switch (msg.type) {
    case "init":
      myId = msg.yourId;
      currentWave = msg.wave;
      // 既存プレイヤーのモデルを作成
      for (const [id, pdata] of Object.entries(msg.players)) {
        if (id === myId) {
          myHp = pdata.hp;
          myScore = pdata.score;
          myAmmo = pdata.ammo;
        } else {
          otherPlayers.set(id, createPlayerModel(pdata));
        }
      }
      // 既存の敵のモデルを作成
      for (const edata of msg.enemies) {
        enemyMeshes.set(edata.id, createEnemyModel(edata));
      }
      updateHUD();
      break;

    case "state":
      // プレイヤー状態の同期
      for (const [id, pdata] of Object.entries(msg.players)) {
        if (id === myId) {
          myHp = pdata.hp;
          myScore = pdata.score;
          myAmmo = pdata.ammo;
          if (!pdata.alive && !isDead) {
            isDead = true;
            deathScreen.style.display = "flex";
          }
        } else {
          if (otherPlayers.has(id)) {
            const op = otherPlayers.get(id);
            op.targetPos.set(pdata.x, 0, pdata.z);
            op.targetRy = pdata.ry;
            op.data = pdata;
            // 死亡中は半透明に
            op.group.visible = pdata.alive;
          } else {
            otherPlayers.set(id, createPlayerModel(pdata));
          }
        }
      }
      // 離脱したプレイヤーを削除
      for (const [id, op] of otherPlayers) {
        if (!(id in msg.players)) {
          scene.remove(op.group);
          otherPlayers.delete(id);
        }
      }

      // 敵の状態同期
      const serverEnemyIds = new Set();
      for (const edata of msg.enemies) {
        serverEnemyIds.add(edata.id);
        if (enemyMeshes.has(edata.id)) {
          const em = enemyMeshes.get(edata.id);
          em.targetPos.set(edata.x, edata.y, edata.z);
          em.targetRy = edata.ry;
        } else {
          enemyMeshes.set(edata.id, createEnemyModel(edata));
        }
      }
      // サーバーにいない敵を削除
      for (const [id, em] of enemyMeshes) {
        if (!serverEnemyIds.has(id)) {
          scene.remove(em.group);
          enemyMeshes.delete(id);
        }
      }

      currentWave = msg.wave;
      updateHUD();
      updateScoreboard(msg.players);
      break;

    case "playerJoined":
      if (msg.player.id !== myId) {
        otherPlayers.set(msg.player.id, createPlayerModel(msg.player));
        showMessage(`${msg.player.name} が参加!`, 2000);
      }
      break;

    case "playerLeft":
      if (otherPlayers.has(msg.playerId)) {
        scene.remove(otherPlayers.get(msg.playerId).group);
        otherPlayers.delete(msg.playerId);
      }
      break;

    case "shoot": {
      // 他プレイヤーの射撃エフェクト
      if (msg.shooterId !== myId) {
        drawTracer(msg.origin, msg.hitPos);
        if (msg.hitType === "wall") {
          spawnParticles(
            new THREE.Vector3(msg.hitPos.x, msg.hitPos.y, msg.hitPos.z),
            0xaaaaaa,
            3,
          );
        }
      }
      break;
    }

    case "enemyHit":
      spawnParticles(
        new THREE.Vector3(msg.hitPos.x, msg.hitPos.y, msg.hitPos.z),
        0xff4444,
        5,
      );
      break;

    case "enemyKilled": {
      spawnParticles(
        new THREE.Vector3(msg.hitPos.x, msg.hitPos.y, msg.hitPos.z),
        0xff2222,
        15,
      );
      if (msg.shooterId === myId) {
        myScore = msg.score;
      }
      const colorHex = "#" + new THREE.Color(PLAYER_COLORS[0]).getHexString();
      addKillFeed(
        `<span style="color:${colorHex}">${msg.shooterName}</span> → Enemy`,
      );
      // サーバーの state で敵が消えるが、即座にエフェクトを出すためここでも削除
      if (enemyMeshes.has(msg.enemyId)) {
        scene.remove(enemyMeshes.get(msg.enemyId).group);
        enemyMeshes.delete(msg.enemyId);
      }
      updateHUD();
      break;
    }

    case "playerHit":
      if (msg.playerId === myId) {
        myHp = msg.hp;
        damageFlash();
        updateHUD();
      }
      break;

    case "playerDied":
      if (msg.playerId === myId) {
        isDead = true;
        deathScreen.style.display = "flex";
      }
      break;

    case "respawn":
      if (isDead) {
        isDead = false;
        deathScreen.style.display = "none";
        myHp = msg.player.hp;
        myAmmo = msg.player.ammo;
        camera.position.set(msg.player.x, msg.player.y, msg.player.z);
        velocityY = 0;
        isReloading = false;
        updateHUD();
        showMessage("リスポーン!", 1500);
      }
      break;

    case "playerRespawned":
      // 他プレイヤーのリスポーン
      break;

    case "wave":
      currentWave = msg.num;
      showMessage(`WAVE ${msg.num} — 敵 ${msg.count}体`, 2500);
      updateHUD();
      break;

    case "waveCleared":
      showMessage(`ウェーブクリア! 次のウェーブまで...`, 2000);
      break;

    case "playerDamaged":
      // 他プレイヤーのダメージ情報（スコアボードで表示）
      break;

    case "full":
      showMessage("サーバーが満員です", 3000);
      break;
  }
}

// ===== 入力制御 =====
const euler = new THREE.Euler(0, 0, 0, "YXZ");

document.addEventListener("keydown", (e) => {
  keys[e.code] = true;
  if (e.code === "Tab") {
    e.preventDefault();
    scoreboard.style.display = "block";
  }
});
document.addEventListener("keyup", (e) => {
  keys[e.code] = false;
  if (e.code === "Tab") {
    scoreboard.style.display = "none";
  }
});

document.addEventListener("mousemove", (e) => {
  if (!isLocked) return;
  euler.setFromQuaternion(camera.quaternion);
  euler.y -= e.movementX * MOUSE_SENS;
  euler.x -= e.movementY * MOUSE_SENS;
  euler.x = THREE.MathUtils.clamp(euler.x, -Math.PI / 2.1, Math.PI / 2.1);
  camera.quaternion.setFromEuler(euler);
});

document.addEventListener("mousedown", (e) => {
  if (!isLocked || isDead) return;
  if (e.button === 0) shoot();
});

document.addEventListener("pointerlockchange", () => {
  isLocked = !!document.pointerLockElement;
  if (!isLocked && !isDead) {
    startScreen.style.display = "flex";
  }
});

// 名前入力フィールドのクリック伝播を止める
nameInput.addEventListener("click", (e) => e.stopPropagation());

startScreen.addEventListener("click", () => {
  startScreen.style.display = "none";
  document.body.requestPointerLock();
  if (!isConnected) connect();
});

// ===== 射撃 =====
function shoot() {
  if (myAmmo <= 0 || isReloading || fireCooldown > 0 || !isConnected) return;

  myAmmo--;
  fireCooldown = FIRE_RATE;
  updateHUD();

  muzzleFlash();

  // リコイルアニメーション
  gunGroup.position.z = 0.08;
  gunGroup.rotation.x = -0.1;
  setTimeout(() => {
    gunGroup.position.z = 0;
    gunGroup.rotation.x = 0;
  }, 60);

  // 自分のトレーサーも表示
  const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  const from = camera.position.clone();
  const to = from.clone().addScaledVector(dir, 100);
  drawTracer(from, to);

  // サーバーに射撃イベントを送信
  ws.send(JSON.stringify({ type: "shoot" }));

  if (myAmmo === 0) startReload();
}

function startReload() {
  if (isReloading || myAmmo === MAX_AMMO || !isConnected) return;
  isReloading = true;
  reloadTimer = RELOAD_TIME;
  showMessage("RELOADING...", RELOAD_TIME * 1000);
}

// ===== メインアップデートループ =====
const clock = new THREE.Clock();

function update() {
  const dt = Math.min(clock.getDelta(), 0.05);

  if (!isLocked || !isConnected) return;

  // リスポーン待ちタイマー
  if (isDead) {
    // タイマー表示のみ — リスポーンはサーバーから通知で行う
    return;
  }

  // --- プレイヤー移動 ---
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(
    camera.quaternion,
  );
  forward.y = 0;
  forward.normalize();
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  right.y = 0;
  right.normalize();

  let speed = MOVE_SPEED;
  if (keys["ShiftLeft"]) speed *= SPRINT_MULT;

  const moveDir = new THREE.Vector3();
  if (keys["KeyW"]) moveDir.add(forward);
  if (keys["KeyS"]) moveDir.sub(forward);
  if (keys["KeyD"]) moveDir.add(right);
  if (keys["KeyA"]) moveDir.sub(right);
  if (moveDir.length() > 0) moveDir.normalize();

  const newPos = camera.position.clone();
  newPos.x += moveDir.x * speed * dt;
  newPos.z += moveDir.z * speed * dt;

  // ジャンプ
  if (keys["Space"] && onGround) {
    velocityY = JUMP_FORCE;
    onGround = false;
  }
  velocityY -= GRAVITY * dt;
  newPos.y += velocityY * dt;
  if (newPos.y <= 2) {
    newPos.y = 2;
    velocityY = 0;
    onGround = true;
  }

  checkPlayerWallCollision(newPos);
  camera.position.copy(newPos);

  // ヘッドボブ
  if (moveDir.length() > 0 && onGround) {
    camera.position.y += Math.sin(clock.elapsedTime * 10) * 0.03;
  }

  // リロード処理
  if (keys["KeyR"]) startReload();
  if (isReloading) {
    reloadTimer -= dt;
    if (reloadTimer <= 0) {
      myAmmo = MAX_AMMO;
      isReloading = false;
      updateHUD();
      if (isConnected) ws.send(JSON.stringify({ type: "reload" }));
    }
  }

  // 射撃クールダウン
  if (fireCooldown > 0) fireCooldown -= dt;

  // --- 位置をサーバーに送信 ---
  euler.setFromQuaternion(camera.quaternion);
  if (isConnected && ws.readyState === 1) {
    ws.send(
      JSON.stringify({
        type: "move",
        x: camera.position.x,
        y: camera.position.y,
        z: camera.position.z,
        rx: euler.x,
        ry: euler.y,
      }),
    );
  }

  // --- 他プレイヤーの補間 ---
  for (const [, op] of otherPlayers) {
    op.group.position.lerp(op.targetPos, LERP_SPEED);
    // Y軸回転の補間
    const currentRy = op.group.rotation.y;
    let diff = op.targetRy - currentRy;
    // 回転の最短経路
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    op.group.rotation.y += diff * LERP_SPEED;
  }

  // --- 敵の補間 ---
  for (const [, em] of enemyMeshes) {
    em.group.position.lerp(em.targetPos, LERP_SPEED);
    const currentRy = em.group.rotation.y;
    let diff = em.targetRy - currentRy;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    em.group.rotation.y += diff * LERP_SPEED;
  }

  // --- パーティクル ---
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.mesh.position.addScaledVector(p.velocity, dt);
    p.velocity.y -= 15 * dt;
    p.life -= dt;
    p.mesh.material.opacity = Math.max(p.life, 0);
    if (p.life <= 0) {
      scene.remove(p.mesh);
      particles.splice(i, 1);
    }
  }

  // --- トレーサー ---
  for (let i = tracers.length - 1; i >= 0; i--) {
    const t = tracers[i];
    t.life -= dt;
    t.line.material.opacity = Math.max(t.life / 0.15, 0);
    if (t.life <= 0) {
      scene.remove(t.line);
      tracers.splice(i, 1);
    }
  }

  // --- 銃の揺れ ---
  const swayX = Math.sin(clock.elapsedTime * 1.5) * 0.003;
  const swayY = Math.cos(clock.elapsedTime * 2) * 0.002;
  gunGroup.position.x = swayX;
  gunGroup.position.y = swayY;
}

// ===== 描画ループ =====
function animate() {
  requestAnimationFrame(animate);
  update();
  renderer.render(scene, camera);
}
animate();

// ===== リサイズ =====
window.addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ===== 初期化 =====
updateHUD();
// ページ読み込み完了後、自動的にWebSocket接続を開始
connect();
