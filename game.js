// ============================================================
//  3D FPS Game — Three.js
// ============================================================
import * as THREE from "three";

// ---------- Constants ----------
const MOVE_SPEED = 12;
const SPRINT_MULT = 1.6;
const JUMP_FORCE = 10;
const GRAVITY = 25;
const MOUSE_SENS = 0.002;
const BULLET_SPEED = 80;
const BULLET_LIFE = 2.0;
const MAX_AMMO = 30;
const RELOAD_TIME = 1.5;
const FIRE_RATE = 0.1; // seconds between shots
const ARENA_SIZE = 80;
const WALL_HEIGHT = 6;

// ---------- State ----------
let score = 0;
let hp = 100;
let ammo = MAX_AMMO;
let wave = 1;
let isReloading = false;
let reloadTimer = 0;
let fireCooldown = 0;
let isLocked = false;
let gameOver = false;
let velocityY = 0;
let onGround = true;

const keys = {};
const enemies = [];
const bullets = [];
const particles = [];
const obstacles = [];

// ---------- DOM ----------
const scoreEl = document.getElementById("score");
const ammoEl = document.getElementById("ammo");
const hpEl = document.getElementById("hp");
const waveEl = document.getElementById("wave");
const messageEl = document.getElementById("message");
const startScreen = document.getElementById("startScreen");
const gameOverScreen = document.getElementById("gameOverScreen");
const finalScoreEl = document.getElementById("finalScore");

// ---------- Three.js Setup ----------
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

// ---------- Lighting ----------
const ambientLight = new THREE.AmbientLight(0x404060, 0.6);
scene.add(ambientLight);

const dirLight = new THREE.DirectionalLight(0xffeedd, 1.0);
dirLight.position.set(30, 50, 30);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(2048, 2048);
dirLight.shadow.camera.left = -60;
dirLight.shadow.camera.right = 60;
dirLight.shadow.camera.top = 60;
dirLight.shadow.camera.bottom = -60;
scene.add(dirLight);

const pointLight = new THREE.PointLight(0x00aaff, 0.4, 60);
pointLight.position.set(0, 10, 0);
scene.add(pointLight);

// ---------- Floor ----------
const floorGeo = new THREE.PlaneGeometry(
  ARENA_SIZE * 2,
  ARENA_SIZE * 2,
  40,
  40,
);
const floorMat = new THREE.MeshStandardMaterial({
  color: 0x333344,
  roughness: 0.85,
  metalness: 0.1,
});
const floor = new THREE.Mesh(floorGeo, floorMat);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

// Grid helper overlay
const gridHelper = new THREE.GridHelper(ARENA_SIZE * 2, 60, 0x444466, 0x2a2a3e);
scene.add(gridHelper);

// ---------- Arena Walls ----------
function createWall(x, y, z, w, h, d, color = 0x555577) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  obstacles.push(mesh);
  return mesh;
}

// Outer walls
createWall(0, WALL_HEIGHT / 2, -ARENA_SIZE, ARENA_SIZE * 2, WALL_HEIGHT, 1);
createWall(0, WALL_HEIGHT / 2, ARENA_SIZE, ARENA_SIZE * 2, WALL_HEIGHT, 1);
createWall(-ARENA_SIZE, WALL_HEIGHT / 2, 0, 1, WALL_HEIGHT, ARENA_SIZE * 2);
createWall(ARENA_SIZE, WALL_HEIGHT / 2, 0, 1, WALL_HEIGHT, ARENA_SIZE * 2);

// Interior cover obstacles
function createCover() {
  const coverPositions = [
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

  for (const pos of coverPositions) {
    const w = 2 + Math.random() * 4;
    const h = 2 + Math.random() * 3;
    const d = 2 + Math.random() * 4;
    const hue = Math.random() * 0.1 + 0.6;
    const color = new THREE.Color().setHSL(hue, 0.2, 0.3);
    createWall(pos.x, h / 2, pos.z, w, h, d, color);
  }
}
createCover();

// ---------- Weapon (simple gun mesh) ----------
const gunGroup = new THREE.Group();

// Barrel
const barrelGeo = new THREE.BoxGeometry(0.08, 0.08, 0.6);
const barrelMat = new THREE.MeshStandardMaterial({
  color: 0x222222,
  metalness: 0.8,
  roughness: 0.2,
});
const barrel = new THREE.Mesh(barrelGeo, barrelMat);
barrel.position.set(0.15, -0.15, -0.4);
gunGroup.add(barrel);

// Body
const bodyGeo = new THREE.BoxGeometry(0.12, 0.16, 0.35);
const bodyMat = new THREE.MeshStandardMaterial({
  color: 0x333333,
  metalness: 0.6,
  roughness: 0.3,
});
const body = new THREE.Mesh(bodyGeo, bodyMat);
body.position.set(0.15, -0.2, -0.15);
gunGroup.add(body);

// Handle
const handleGeo = new THREE.BoxGeometry(0.08, 0.18, 0.1);
const handleMat = new THREE.MeshStandardMaterial({
  color: 0x442200,
  roughness: 0.8,
});
const handle = new THREE.Mesh(handleGeo, handleMat);
handle.position.set(0.15, -0.34, -0.05);
handle.rotation.x = -0.2;
gunGroup.add(handle);

camera.add(gunGroup);
scene.add(camera);

// ---------- Enemy System ----------
function createEnemy(position) {
  const group = new THREE.Group();

  // Body
  const bodyGeoE = new THREE.BoxGeometry(1, 1.6, 0.8);
  const bodyMatE = new THREE.MeshStandardMaterial({
    color: 0xcc2222,
    roughness: 0.5,
  });
  const bodyE = new THREE.Mesh(bodyGeoE, bodyMatE);
  bodyE.position.y = 0.8;
  bodyE.castShadow = true;
  group.add(bodyE);

  // Head
  const headGeo = new THREE.SphereGeometry(0.35, 8, 8);
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffccaa,
    roughness: 0.6,
  });
  const head = new THREE.Mesh(headGeo, headMat);
  head.position.y = 1.95;
  head.castShadow = true;
  group.add(head);

  // Eyes
  const eyeGeo = new THREE.SphereGeometry(0.06, 6, 6);
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0xff0000,
    emissive: 0xff0000,
    emissiveIntensity: 0.5,
  });
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.12, 2.0, -0.28);
  group.add(eyeL);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeR.position.set(0.12, 2.0, -0.28);
  group.add(eyeR);

  // Arms
  const armGeo = new THREE.BoxGeometry(0.3, 1.0, 0.3);
  const armMat = new THREE.MeshStandardMaterial({ color: 0xaa1111 });
  const armL = new THREE.Mesh(armGeo, armMat);
  armL.position.set(-0.75, 0.8, 0);
  group.add(armL);
  const armR = new THREE.Mesh(armGeo, armMat);
  armR.position.set(0.75, 0.8, 0);
  group.add(armR);

  group.position.copy(position);
  scene.add(group);

  const moveSpeed = 3 + Math.random() * 2 + wave * 0.3;
  const enemyHP = 2 + Math.floor(wave / 2);

  enemies.push({
    group,
    hp: enemyHP,
    maxHp: enemyHP,
    speed: moveSpeed,
    attackCooldown: 0,
    attackRange: 3,
    damage: 5 + wave,
  });
}

function spawnWave() {
  const count = 4 + wave * 2;
  for (let i = 0; i < count; i++) {
    let x, z;
    do {
      x = (Math.random() - 0.5) * ARENA_SIZE * 1.5;
      z = (Math.random() - 0.5) * ARENA_SIZE * 1.5;
    } while (Math.sqrt(x * x + z * z) < 20); // don't spawn too close

    createEnemy(new THREE.Vector3(x, 0, z));
  }
  showMessage(`WAVE ${wave}`, 2000);
}

// ---------- Bullet System ----------
function shootBullet() {
  if (ammo <= 0 || isReloading || fireCooldown > 0) return;

  ammo--;
  fireCooldown = FIRE_RATE;
  updateHUD();

  // Muzzle flash
  const flash = document.createElement("div");
  flash.className = "muzzle-flash";
  document.body.appendChild(flash);
  setTimeout(() => flash.remove(), 100);

  // Gun recoil animation
  gunGroup.position.z = 0.08;
  gunGroup.rotation.x = -0.1;
  setTimeout(() => {
    gunGroup.position.z = 0;
    gunGroup.rotation.x = 0;
  }, 60);

  // Create bullet
  const bulletGeo = new THREE.SphereGeometry(0.08, 6, 6);
  const bulletMat = new THREE.MeshStandardMaterial({
    color: 0xffff00,
    emissive: 0xffaa00,
    emissiveIntensity: 2,
  });
  const bullet = new THREE.Mesh(bulletGeo, bulletMat);

  // Direction from camera
  const dir = new THREE.Vector3(0, 0, -1);
  dir.applyQuaternion(camera.quaternion);

  bullet.position.copy(camera.position);
  scene.add(bullet);

  bullets.push({
    mesh: bullet,
    direction: dir,
    life: BULLET_LIFE,
  });

  // Auto-reload
  if (ammo === 0) startReload();
}

function startReload() {
  if (isReloading || ammo === MAX_AMMO) return;
  isReloading = true;
  reloadTimer = RELOAD_TIME;
  showMessage("RELOADING...", RELOAD_TIME * 1000);
}

// ---------- Particle System ----------
function spawnParticles(position, color, count = 8) {
  for (let i = 0; i < count; i++) {
    const geo = new THREE.SphereGeometry(0.05 + Math.random() * 0.08, 4, 4);
    const mat = new THREE.MeshBasicMaterial({ color });
    const mesh = new THREE.Mesh(geo, mat);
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

// ---------- Damage Flash ----------
function damageFlash() {
  const overlay = document.createElement("div");
  overlay.style.cssText = `
    position: fixed; top:0; left:0; width:100%; height:100%;
    background: rgba(255,0,0,0.3); pointer-events: none; z-index: 15;
  `;
  document.body.appendChild(overlay);
  setTimeout(() => overlay.remove(), 150);
}

// ---------- Collision ----------
function checkPlayerWallCollision(newPos) {
  const playerRadius = 0.5;
  // Arena bounds
  newPos.x = THREE.MathUtils.clamp(
    newPos.x,
    -ARENA_SIZE + playerRadius,
    ARENA_SIZE - playerRadius,
  );
  newPos.z = THREE.MathUtils.clamp(
    newPos.z,
    -ARENA_SIZE + playerRadius,
    ARENA_SIZE - playerRadius,
  );

  // Obstacle collision
  for (const obs of obstacles) {
    const box = new THREE.Box3().setFromObject(obs);
    box.expandByScalar(playerRadius);
    if (box.containsPoint(newPos)) {
      // Push player out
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

// ---------- HUD ----------
function updateHUD() {
  scoreEl.textContent = `SCORE: ${score}`;
  ammoEl.textContent = `AMMO: ${ammo}${isReloading ? " (RELOADING)" : ""}`;
  hpEl.textContent = `HP: ${hp}`;
  hpEl.style.color = hp > 60 ? "#4f4" : hp > 30 ? "#ff4" : "#f44";
  waveEl.textContent = `WAVE: ${wave}`;
}

function showMessage(text, duration = 2000) {
  messageEl.textContent = text;
  messageEl.style.opacity = "1";
  setTimeout(() => {
    messageEl.style.opacity = "0";
  }, duration);
}

// ---------- Controls ----------
const euler = new THREE.Euler(0, 0, 0, "YXZ");

document.addEventListener("keydown", (e) => {
  keys[e.code] = true;
});
document.addEventListener("keyup", (e) => {
  keys[e.code] = false;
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
  if (!isLocked || gameOver) return;
  if (e.button === 0) shootBullet();
});

document.addEventListener("pointerlockchange", () => {
  isLocked = !!document.pointerLockElement;
  if (!isLocked && !gameOver) {
    startScreen.style.display = "flex";
  }
});

// Start game
startScreen.addEventListener("click", () => {
  startScreen.style.display = "none";
  document.body.requestPointerLock();
  if (gameOver) restartGame();
  if (enemies.length === 0) spawnWave();
});

gameOverScreen.addEventListener("click", () => {
  gameOverScreen.style.display = "none";
  restartGame();
  document.body.requestPointerLock();
});

// ---------- Game Logic ----------
function restartGame() {
  gameOver = false;
  score = 0;
  hp = 100;
  ammo = MAX_AMMO;
  wave = 1;
  isReloading = false;

  // Clear enemies
  for (const e of enemies) scene.remove(e.group);
  enemies.length = 0;

  // Clear bullets
  for (const b of bullets) scene.remove(b.mesh);
  bullets.length = 0;

  // Clear particles
  for (const p of particles) scene.remove(p.mesh);
  particles.length = 0;

  camera.position.set(0, 2, 0);
  euler.set(0, 0, 0);
  camera.quaternion.setFromEuler(euler);
  velocityY = 0;

  updateHUD();
  spawnWave();
}

function endGame() {
  gameOver = true;
  document.exitPointerLock();
  finalScoreEl.textContent = `SCORE: ${score}`;
  gameOverScreen.style.display = "flex";
}

// ---------- Update Loop ----------
const clock = new THREE.Clock();

function update() {
  const dt = Math.min(clock.getDelta(), 0.05);

  if (!isLocked || gameOver) return;

  // --- Player Movement ---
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

  // Jump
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

  // Head bob
  if (moveDir.length() > 0 && onGround) {
    const bobAmount = Math.sin(clock.elapsedTime * 10) * 0.03;
    camera.position.y += bobAmount;
  }

  // Reload
  if (keys["KeyR"]) startReload();
  if (isReloading) {
    reloadTimer -= dt;
    if (reloadTimer <= 0) {
      ammo = MAX_AMMO;
      isReloading = false;
      updateHUD();
    }
  }

  // Fire cooldown
  if (fireCooldown > 0) fireCooldown -= dt;

  // --- Update Bullets ---
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    b.mesh.position.addScaledVector(b.direction, BULLET_SPEED * dt);
    b.life -= dt;

    // Check enemy hit
    let hit = false;
    for (let j = enemies.length - 1; j >= 0; j--) {
      const e = enemies[j];
      const dist = b.mesh.position.distanceTo(
        e.group.position.clone().add(new THREE.Vector3(0, 1, 0)),
      );
      if (dist < 1.2) {
        e.hp--;
        spawnParticles(b.mesh.position, 0xff4444, 5);

        if (e.hp <= 0) {
          // Enemy killed
          spawnParticles(
            e.group.position.clone().add(new THREE.Vector3(0, 1, 0)),
            0xff2222,
            15,
          );
          scene.remove(e.group);
          enemies.splice(j, 1);
          score += 100 * wave;
          updateHUD();
        }

        hit = true;
        break;
      }
    }

    // Check wall hit
    if (!hit) {
      for (const obs of obstacles) {
        const box = new THREE.Box3().setFromObject(obs);
        if (box.containsPoint(b.mesh.position)) {
          spawnParticles(b.mesh.position, 0xaaaaaa, 3);
          hit = true;
          break;
        }
      }
    }

    // Arena bounds
    if (
      Math.abs(b.mesh.position.x) > ARENA_SIZE ||
      Math.abs(b.mesh.position.z) > ARENA_SIZE
    ) {
      hit = true;
    }

    if (hit || b.life <= 0) {
      scene.remove(b.mesh);
      bullets.splice(i, 1);
    }
  }

  // --- Update Enemies ---
  for (const e of enemies) {
    const toPlayer = new THREE.Vector3().subVectors(
      camera.position,
      e.group.position,
    );
    toPlayer.y = 0;
    const dist = toPlayer.length();
    toPlayer.normalize();

    // Face player
    e.group.lookAt(camera.position.x, e.group.position.y, camera.position.z);

    // Move toward player (simple pathfinding with wall avoidance)
    if (dist > e.attackRange) {
      const moveStep = toPlayer.multiplyScalar(e.speed * dt);
      const nextPos = e.group.position.clone().add(moveStep);

      // Check obstacle collision for enemy
      let blocked = false;
      for (const obs of obstacles) {
        const box = new THREE.Box3().setFromObject(obs);
        box.expandByScalar(0.6);
        if (box.containsPoint(nextPos)) {
          blocked = true;
          // Try to go around
          const perpendicular = new THREE.Vector3(-toPlayer.z, 0, toPlayer.x);
          const altPos = e.group.position
            .clone()
            .addScaledVector(perpendicular, e.speed * dt);
          let altBlocked = false;
          for (const obs2 of obstacles) {
            const box2 = new THREE.Box3().setFromObject(obs2);
            box2.expandByScalar(0.6);
            if (box2.containsPoint(altPos)) {
              altBlocked = true;
              break;
            }
          }
          if (!altBlocked) e.group.position.copy(altPos);
          break;
        }
      }

      if (!blocked) {
        e.group.position.copy(nextPos);
      }
    }

    // Attack player
    if (dist < e.attackRange) {
      e.attackCooldown -= dt;
      if (e.attackCooldown <= 0) {
        hp -= e.damage;
        e.attackCooldown = 1.0;
        damageFlash();
        updateHUD();
        if (hp <= 0) {
          hp = 0;
          updateHUD();
          endGame();
          return;
        }
      }
    }

    // Animate: bob up and down
    e.group.position.y = Math.sin(clock.elapsedTime * 3 + e.group.id) * 0.15;
  }

  // --- Update Particles ---
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.mesh.position.addScaledVector(p.velocity, dt);
    p.velocity.y -= 15 * dt;
    p.life -= dt;
    p.mesh.material.opacity = p.life;
    if (p.life <= 0) {
      scene.remove(p.mesh);
      particles.splice(i, 1);
    }
  }

  // --- Wave Complete ---
  if (enemies.length === 0) {
    wave++;
    hp = Math.min(hp + 20, 100);
    ammo = MAX_AMMO;
    isReloading = false;
    updateHUD();
    spawnWave();
  }

  // --- Gun sway ---
  const swayX = Math.sin(clock.elapsedTime * 1.5) * 0.003;
  const swayY = Math.cos(clock.elapsedTime * 2) * 0.002;
  gunGroup.position.x = swayX;
  gunGroup.position.y = swayY;
}

// ---------- Render Loop ----------
function animate() {
  requestAnimationFrame(animate);
  update();
  renderer.render(scene, camera);
}

animate();

// ---------- Resize ----------
window.addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// Initial HUD
updateHUD();
