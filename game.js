// ============================================================
//  3D FPS Game — Three.js
//  Three.jsを使用した一人称視点シューティングゲーム
// ============================================================
import * as THREE from "three";

// ---------- 定数定義 ----------
// ゲーム全体のバランスを制御するパラメータ群
const MOVE_SPEED = 12; // プレイヤーの基本移動速度
const SPRINT_MULT = 1.6; // ダッシュ時の速度倍率
const JUMP_FORCE = 10; // ジャンプの初速度
const GRAVITY = 25; // 重力加速度
const MOUSE_SENS = 0.002; // マウス感度（視点操作）
const BULLET_SPEED = 80; // 弾の飛行速度
const BULLET_LIFE = 2.0; // 弾の生存時間（秒）
const MAX_AMMO = 30; // 最大弾数
const RELOAD_TIME = 1.5; // リロードにかかる時間（秒）
const FIRE_RATE = 0.1; // 連射間隔（秒）
const ARENA_SIZE = 80; // アリーナの半径サイズ
const WALL_HEIGHT = 6; // 外壁の高さ

// ---------- ゲーム状態変数 ----------
// ゲームの進行状態を管理する変数群
let score = 0; // 現在のスコア
let hp = 100; // プレイヤーのHP（体力）
let ammo = MAX_AMMO; // 現在の残弾数
let wave = 1; // 現在のウェーブ数
let isReloading = false; // リロード中フラグ
let reloadTimer = 0; // リロード残り時間
let fireCooldown = 0; // 次の射撃までのクールダウン
let isLocked = false; // ポインターロック状態（マウスがゲームに捕捉されているか）
let gameOver = false; // ゲームオーバーフラグ
let velocityY = 0; // 垂直方向の速度（ジャンプ・重力用）
let onGround = true; // 地面に立っているかどうか

const keys = {}; // 現在押されているキーの状態を保持するオブジェクト
const enemies = []; // 画面上の全敵オブジェクトの配列
const bullets = []; // 画面上の全弾丸オブジェクトの配列
const particles = []; // エフェクト用パーティクルの配列
const obstacles = []; // 壁・障害物メッシュの配列（当たり判定で使用）

// ---------- DOM要素の取得 ----------
// HUDや画面オーバーレイなど、HTMLから各UI要素を取得
const scoreEl = document.getElementById("score"); // スコア表示
const ammoEl = document.getElementById("ammo"); // 残弾表示
const hpEl = document.getElementById("hp"); // HP表示
const waveEl = document.getElementById("wave"); // ウェーブ表示
const messageEl = document.getElementById("message"); // 画面中央メッセージ
const startScreen = document.getElementById("startScreen"); // スタート画面
const gameOverScreen = document.getElementById("gameOverScreen"); // ゲームオーバー画面
const finalScoreEl = document.getElementById("finalScore"); // 最終スコア表示

// ---------- Three.js 基本セットアップ ----------
// シーン: 3D空間の「舞台」。すべてのオブジェクト・ライトをここに追加する
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a1a2e); // 背景色（暗い紺色）
scene.fog = new THREE.Fog(0x1a1a2e, 40, 120); // フォグ（遠くのオブジェクトを霧で薄くする）

// カメラ: プレイヤーの「目」。FPSなのでPerspectiveCamera（透視投影）を使用
// 引数: 視野角75°, アスペクト比, ニアクリップ0.1, ファークリップ200
const camera = new THREE.PerspectiveCamera(
  75,
  innerWidth / innerHeight,
  0.1,
  200,
);
camera.position.set(0, 2, 0); // 初期位置: 地面から高さ2の位置（目線の高さ）

// レンダラー: シーンとカメラの情報をもとにcanvasに描画する
const renderer = new THREE.WebGLRenderer({ antialias: true }); // アンチエイリアス有効
renderer.setSize(innerWidth, innerHeight); // キャンバスサイズをウィンドウに合わせる
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); // Retinaディスプレイ対応（最大2倍）
renderer.shadowMap.enabled = true; // 影の描画を有効化
renderer.shadowMap.type = THREE.PCFSoftShadowMap; // ソフトな影の種類を指定
document.body.appendChild(renderer.domElement); // canvasをDOMに追加

// ---------- ライティング（照明）設定 ----------
// 環境光: シーン全体を均一に照らす。影を作らないが、暗すぎるのを防ぐ
const ambientLight = new THREE.AmbientLight(0x404060, 0.6); // 色: 薄い青紫, 強度: 0.6
scene.add(ambientLight);

// 平行光源: 太陽光のような指向性のある光。影を生成する
const dirLight = new THREE.DirectionalLight(0xffeedd, 1.0); // 暖色系の光
dirLight.position.set(30, 50, 30); // 光源の位置（斜め上方から照射）
dirLight.castShadow = true; // この光源から影を生成
dirLight.shadow.mapSize.set(2048, 2048); // シャドウマップの解像度（高いほどきれい）
dirLight.shadow.camera.left = -60; // 影の描画範囲を設定
dirLight.shadow.camera.right = 60;
dirLight.shadow.camera.top = 60;
dirLight.shadow.camera.bottom = -60;
scene.add(dirLight);

// ポイントライト: 特定の位置から全方向に光る点光源。アリーナ中央を青く照らす
const pointLight = new THREE.PointLight(0x00aaff, 0.4, 60); // 青い光, 強度0.4, 到達距離60
pointLight.position.set(0, 10, 0);
scene.add(pointLight);

// ---------- 床（フロア）の作成 ----------
// PlaneGeometryで平面を作成し、X軸で90度回転させて水平の床にする
const floorGeo = new THREE.PlaneGeometry(
  ARENA_SIZE * 2, // 幅
  ARENA_SIZE * 2, // 奥行き
  40, // 幅方向の分割数
  40, // 奥行き方向の分割数
);
// MeshStandardMaterial: PBR（物理ベースレンダリング）対応のマテリアル
const floorMat = new THREE.MeshStandardMaterial({
  color: 0x333344, // 暗い青灰色
  roughness: 0.85, // 粗さ（1に近いほどマット）
  metalness: 0.1, // 金属度（0に近いほど非金属）
});
const floor = new THREE.Mesh(floorGeo, floorMat); // ジオメトリ＋マテリアル＝メッシュ
floor.rotation.x = -Math.PI / 2; // PlaneGeometryはデフォルトで垂直なので、水平に回転
floor.receiveShadow = true; // この面に影が投影されるようにする
scene.add(floor);

// グリッドヘルパー: 床の上にグリッド線を重ねて表示（視覚的な目安）
const gridHelper = new THREE.GridHelper(ARENA_SIZE * 2, 60, 0x444466, 0x2a2a3e);
scene.add(gridHelper);

// ---------- アリーナの壁 ----------
/**
 * 壁（BoxGeometry）を生成してシーンに追加する汎用関数
 * @param {number} x, y, z - 壁の中心座標
 * @param {number} w, h, d - 壁の幅・高さ・奥行き
 * @param {number} color - 壁の色
 * obstacles配列にも登録し、当たり判定の対象にする
 */
function createWall(x, y, z, w, h, d, color = 0x555577) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true; // この壁が影を落とす
  mesh.receiveShadow = true; // この壁の上に影が映る
  scene.add(mesh);
  obstacles.push(mesh); // 当たり判定用配列に追加
  return mesh;
}

// 外壁: アリーナの四辺を囲む壁（北・南・西・東）
createWall(0, WALL_HEIGHT / 2, -ARENA_SIZE, ARENA_SIZE * 2, WALL_HEIGHT, 1); // 北
createWall(0, WALL_HEIGHT / 2, ARENA_SIZE, ARENA_SIZE * 2, WALL_HEIGHT, 1); // 南
createWall(-ARENA_SIZE, WALL_HEIGHT / 2, 0, 1, WALL_HEIGHT, ARENA_SIZE * 2); // 西
createWall(ARENA_SIZE, WALL_HEIGHT / 2, 0, 1, WALL_HEIGHT, ARENA_SIZE * 2); // 東

// アリーナ内部の遮蔽物（カバー）を配置する
// プレイヤーが身を隠したり、敵の進路を塞ぐ障害物
function createCover() {
  // 各遮蔽物の配置座標（アリーナ内に散らばるように配置）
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
    // サイズをランダムに変化させて、見た目に変化をつける
    const w = 2 + Math.random() * 4; // 幅: 2〜6
    const h = 2 + Math.random() * 3; // 高さ: 2〜5
    const d = 2 + Math.random() * 4; // 奥行き: 2〜6
    // 色相をランダムに微調整（暗い青紫系）
    const hue = Math.random() * 0.1 + 0.6;
    const color = new THREE.Color().setHSL(hue, 0.2, 0.3);
    createWall(pos.x, h / 2, pos.z, w, h, d, color);
  }
}
createCover(); // ゲーム開始時に遮蔽物を生成

// ---------- 武器（銃モデル）の作成 ----------
// Groupで複数パーツをまとめ、カメラの子オブジェクトにすることで
// プレイヤー視点に常に追従させる
const gunGroup = new THREE.Group();

// 銃身（バレル）: 細長い黒い直方体
const barrelGeo = new THREE.BoxGeometry(0.08, 0.08, 0.6);
const barrelMat = new THREE.MeshStandardMaterial({
  color: 0x222222,
  metalness: 0.8, // 金属的な反射
  roughness: 0.2, // 滑らかな表面
});
const barrel = new THREE.Mesh(barrelGeo, barrelMat);
barrel.position.set(0.15, -0.15, -0.4); // 画面右下・前方に配置
gunGroup.add(barrel);

// 銃本体（ボディ）
const bodyGeo = new THREE.BoxGeometry(0.12, 0.16, 0.35);
const bodyMat = new THREE.MeshStandardMaterial({
  color: 0x333333,
  metalness: 0.6,
  roughness: 0.3,
});
const body = new THREE.Mesh(bodyGeo, bodyMat);
body.position.set(0.15, -0.2, -0.15);
gunGroup.add(body);

// グリップ（持ち手）: 木の色で少し傾けて配置
const handleGeo = new THREE.BoxGeometry(0.08, 0.18, 0.1);
const handleMat = new THREE.MeshStandardMaterial({
  color: 0x442200, // 木の色
  roughness: 0.8,
});
const handle = new THREE.Mesh(handleGeo, handleMat);
handle.position.set(0.15, -0.34, -0.05);
handle.rotation.x = -0.2; // グリップを少し傾ける
gunGroup.add(handle);

// 銃グループをカメラに追加（カメラの動きに追従させる）
camera.add(gunGroup);
// カメラ自体もシーンに追加する必要がある（子オブジェクトを持つ場合）
scene.add(camera);

// ---------- 敵（エネミー）システム ----------
/**
 * 敵キャラクターを生成してシーンに追加する
 * 複数のメッシュ（体・頭・目・腕）をGroupにまとめて1体の敵とする
 * @param {THREE.Vector3} position - 出現位置
 */
function createEnemy(position) {
  const group = new THREE.Group();

  // 胴体: 赤い直方体
  const bodyGeoE = new THREE.BoxGeometry(1, 1.6, 0.8);
  const bodyMatE = new THREE.MeshStandardMaterial({
    color: 0xcc2222, // 赤色
    roughness: 0.5,
  });
  const bodyE = new THREE.Mesh(bodyGeoE, bodyMatE);
  bodyE.position.y = 0.8; // 地面から浮かせて配置
  bodyE.castShadow = true;
  group.add(bodyE);

  // 頭部: 肌色の球体
  const headGeo = new THREE.SphereGeometry(0.35, 8, 8);
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffccaa, // 肌色
    roughness: 0.6,
  });
  const head = new THREE.Mesh(headGeo, headMat);
  head.position.y = 1.95; // 胴体の上に配置
  head.castShadow = true;
  group.add(head);

  // 目: 赤く光る小さな球体（emissiveで自己発光させる）
  const eyeGeo = new THREE.SphereGeometry(0.06, 6, 6);
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0xff0000,
    emissive: 0xff0000, // 自己発光色
    emissiveIntensity: 0.5, // 発光強度
  });
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.12, 2.0, -0.28); // 左目
  group.add(eyeL);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeR.position.set(0.12, 2.0, -0.28); // 右目
  group.add(eyeR);

  // 腕: 左右に配置
  const armGeo = new THREE.BoxGeometry(0.3, 1.0, 0.3);
  const armMat = new THREE.MeshStandardMaterial({ color: 0xaa1111 });
  const armL = new THREE.Mesh(armGeo, armMat);
  armL.position.set(-0.75, 0.8, 0); // 左腕
  group.add(armL);
  const armR = new THREE.Mesh(armGeo, armMat);
  armR.position.set(0.75, 0.8, 0); // 右腕
  group.add(armR);

  group.position.copy(position); // 指定位置に配置
  scene.add(group);

  // 敵のステータス: ウェーブが進むほど速く・固く・攻撃力が上がる
  const moveSpeed = 3 + Math.random() * 2 + wave * 0.3; // 移動速度（ウェーブで増加）
  const enemyHP = 2 + Math.floor(wave / 2); // 体力（ウェーブで増加）

  enemies.push({
    group, // 3Dモデルのグループ
    hp: enemyHP, // 現在HP
    maxHp: enemyHP, // 最大HP
    speed: moveSpeed, // 移動速度
    attackCooldown: 0, // 攻撃クールダウンタイマー
    attackRange: 3, // プレイヤーに攻撃する距離
    damage: 5 + wave, // 攻撃ダメージ
  });
}

/**
 * ウェーブ開始時に敵を一括スポーンさせる
 * 敵の数はウェーブ数に応じて増加する（4 + wave × 2）
 */
function spawnWave() {
  const count = 4 + wave * 2; // ウェーブが進むほど敵が増える
  for (let i = 0; i < count; i++) {
    let x, z;
    // プレイヤーの近くには出現させない（距離20以上離す）
    do {
      x = (Math.random() - 0.5) * ARENA_SIZE * 1.5;
      z = (Math.random() - 0.5) * ARENA_SIZE * 1.5;
    } while (Math.sqrt(x * x + z * z) < 20);

    createEnemy(new THREE.Vector3(x, 0, z));
  }
  showMessage(`WAVE ${wave}`, 2000); // ウェーブ番号を画面に表示
}

// ---------- 射撃（弾丸）システム ----------
/**
 * 弾を発射する関数
 * 弾切れ・リロード中・クールダウン中なら何もしない
 */
function shootBullet() {
  if (ammo <= 0 || isReloading || fireCooldown > 0) return;

  ammo--; // 残弾を1減らす
  fireCooldown = FIRE_RATE; // 連射制限タイマーを設定
  updateHUD(); // HUDを更新

  // マズルフラッシュ: 銃口の発光エフェクト（CSSアニメーションで表示）
  const flash = document.createElement("div");
  flash.className = "muzzle-flash";
  document.body.appendChild(flash);
  setTimeout(() => flash.remove(), 100); // 一瞬で消す

  // リコイル（反動）アニメーション: 銃を一瞬後ろに動かす
  gunGroup.position.z = 0.08;
  gunGroup.rotation.x = -0.1;
  setTimeout(() => {
    gunGroup.position.z = 0;
    gunGroup.rotation.x = 0;
  }, 60);

  // 弾丸メッシュの生成: 黄色く光る小さな球
  const bulletGeo = new THREE.SphereGeometry(0.08, 6, 6);
  const bulletMat = new THREE.MeshStandardMaterial({
    color: 0xffff00,
    emissive: 0xffaa00, // 自己発光（オレンジ色に光る）
    emissiveIntensity: 2,
  });
  const bullet = new THREE.Mesh(bulletGeo, bulletMat);

  // カメラの向いている方向を弾の進行方向にする
  const dir = new THREE.Vector3(0, 0, -1); // カメラのローカルZ軸負の方向（前方）
  dir.applyQuaternion(camera.quaternion); // カメラの回転を適用してワールド座標に変換

  bullet.position.copy(camera.position); // 弾の初期位置はカメラ（プレイヤー）の位置
  scene.add(bullet);

  bullets.push({
    mesh: bullet, // 弾丸の3Dメッシュ
    direction: dir, // 進行方向ベクトル
    life: BULLET_LIFE, // 残り生存時間
  });

  // 弾が0になったら自動リロード開始
  if (ammo === 0) startReload();
}

/**
 * リロード処理を開始する
 * リロード中または弾が満タンの場合は何もしない
 */
function startReload() {
  if (isReloading || ammo === MAX_AMMO) return;
  isReloading = true;
  reloadTimer = RELOAD_TIME;
  showMessage("RELOADING...", RELOAD_TIME * 1000);
}

// ---------- パーティクル（エフェクト）システム ----------
/**
 * 指定位置にパーティクル（小さな球）を飛散させるエフェクトを生成
 * ヒット時やキル時の視覚効果に使用
 * @param {THREE.Vector3} position - パーティクルの発生位置
 * @param {number} color - パーティクルの色
 * @param {number} count - 生成するパーティクルの数
 */
function spawnParticles(position, color, count = 8) {
  for (let i = 0; i < count; i++) {
    // ランダムなサイズの小さな球を作成
    const geo = new THREE.SphereGeometry(0.05 + Math.random() * 0.08, 4, 4);
    const mat = new THREE.MeshBasicMaterial({ color }); // ライティング無視で純粋な色で描画
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(position);
    scene.add(mesh);

    // ランダムな方向への初速度を設定（上方向に多めに飛ぶ）
    const velocity = new THREE.Vector3(
      (Math.random() - 0.5) * 8,
      Math.random() * 6,
      (Math.random() - 0.5) * 8,
    );

    particles.push({ mesh, velocity, life: 0.6 + Math.random() * 0.4 });
  }
}

// ---------- ダメージフラッシュ ----------
/**
 * 被ダメージ時に画面を一瞬赤くフラッシュさせる演出
 * 赤い半透明のオーバーレイを生成し、150ms後に自動削除する
 */
function damageFlash() {
  const overlay = document.createElement("div");
  overlay.style.cssText = `
    position: fixed; top:0; left:0; width:100%; height:100%;
    background: rgba(255,0,0,0.3); pointer-events: none; z-index: 15;
  `;
  document.body.appendChild(overlay);
  setTimeout(() => overlay.remove(), 150);
}

// ---------- 当たり判定（コリジョン） ----------
/**
 * プレイヤーの新位置が壁や障害物と衝突するか判定し、
 * 衝突している場合は位置を補正する
 * @param {THREE.Vector3} newPos - プレイヤーの移動先候補の位置
 * @returns {THREE.Vector3} 補正後の位置
 */
function checkPlayerWallCollision(newPos) {
  const playerRadius = 0.5; // プレイヤーの当たり判定半径

  // アリーナ境界: プレイヤーが外壁の外に出ないようにクランプ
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

  // 障害物との衝突判定: 各障害物のバウンディングボックスで判定
  for (const obs of obstacles) {
    const box = new THREE.Box3().setFromObject(obs); // 障害物のAABBを取得
    box.expandByScalar(playerRadius); // プレイヤー半径分拡大して簡易的に衝突判定
    if (box.containsPoint(newPos)) {
      // 衝突時: プレイヤーを障害物の外に押し出す
      const center = new THREE.Vector3();
      box.getCenter(center); // 障害物の中心座標
      const diff = new THREE.Vector3().subVectors(newPos, center); // プレイヤーと中心の差分
      const size = new THREE.Vector3();
      box.getSize(size); // 障害物のサイズ

      // X軸とZ軸のどちらで衝突しているかを判定し、適切な方向に押し出す
      if (Math.abs(diff.x) / size.x > Math.abs(diff.z) / size.z) {
        newPos.x = diff.x > 0 ? box.max.x : box.min.x; // X方向に押し出し
      } else {
        newPos.z = diff.z > 0 ? box.max.z : box.min.z; // Z方向に押し出し
      }
    }
  }

  return newPos;
}

// ---------- HUD（ヘッドアップディスプレイ）更新 ----------
/**
 * 画面上のUI要素を現在のゲーム状態に合わせて更新する
 * - スコア、残弾数、HP、ウェーブ番号を各DOM要素に反映
 * - HPに応じて色を変化させる（緑→黄→赤）
 */
function updateHUD() {
  scoreEl.textContent = `SCORE: ${score}`;
  ammoEl.textContent = `AMMO: ${ammo}${isReloading ? " (RELOADING)" : ""}`;
  hpEl.textContent = `HP: ${hp}`;
  hpEl.style.color = hp > 60 ? "#4f4" : hp > 30 ? "#ff4" : "#f44"; // HP量で色を変える
  waveEl.textContent = `WAVE: ${wave}`;
}

/**
 * 画面中央にメッセージを一定時間表示する
 * @param {string} text - 表示するメッセージ
 * @param {number} duration - 表示時間（ミリ秒）
 */
function showMessage(text, duration = 2000) {
  messageEl.textContent = text;
  messageEl.style.opacity = "1";
  setTimeout(() => {
    messageEl.style.opacity = "0";
  }, duration);
}

// ---------- 入力制御（コントロール） ----------
// Euler角: カメラの回転をYXZ順で管理（FPSの視点操作に適した回転順序）
const euler = new THREE.Euler(0, 0, 0, "YXZ");

// キーボード入力: 押下/解放をkeysオブジェクトで追跡
document.addEventListener("keydown", (e) => {
  keys[e.code] = true;
});
document.addEventListener("keyup", (e) => {
  keys[e.code] = false;
});

// マウス移動: ポインターロック中のみ視点を回転させる
document.addEventListener("mousemove", (e) => {
  if (!isLocked) return; // ポインターロックされていない場合は無視
  euler.setFromQuaternion(camera.quaternion); // 現在のカメラ回転をEuler角に変換
  euler.y -= e.movementX * MOUSE_SENS; // 左右の視点回転（Y軸回転）
  euler.x -= e.movementY * MOUSE_SENS; // 上下の視点回転（X軸回転）
  // 上下の視点を±約85度に制限（真上や真下を向きすぎないように）
  euler.x = THREE.MathUtils.clamp(euler.x, -Math.PI / 2.1, Math.PI / 2.1);
  camera.quaternion.setFromEuler(euler); // Euler角をクォータニオンに戻してカメラに適用
});

// マウスクリック: 左クリックで射撃
document.addEventListener("mousedown", (e) => {
  if (!isLocked || gameOver) return;
  if (e.button === 0) shootBullet(); // 左ボタン(0)で射撃
});

// ポインターロック状態の変化を監視
// ESCキーでロック解除された場合、スタート画面を再表示する
document.addEventListener("pointerlockchange", () => {
  isLocked = !!document.pointerLockElement;
  if (!isLocked && !gameOver) {
    startScreen.style.display = "flex";
  }
});

// スタート画面クリック: ポインターロックを取得してゲーム開始
startScreen.addEventListener("click", () => {
  startScreen.style.display = "none";
  document.body.requestPointerLock(); // マウスをゲームに捕捉
  if (gameOver) restartGame();
  if (enemies.length === 0) spawnWave(); // 初回のウェーブをスポーン
});

// ゲームオーバー画面クリック: リスタート
gameOverScreen.addEventListener("click", () => {
  gameOverScreen.style.display = "none";
  restartGame();
  document.body.requestPointerLock();
});

// ---------- ゲームロジック ----------
/**
 * ゲームをリスタートする
 * すべての状態を初期化し、最初のウェーブから再開
 */
function restartGame() {
  gameOver = false;
  score = 0;
  hp = 100;
  ammo = MAX_AMMO;
  wave = 1;
  isReloading = false;

  // シーン上の全オブジェクトをクリア
  for (const e of enemies) scene.remove(e.group); // 全敵を削除
  enemies.length = 0;
  for (const b of bullets) scene.remove(b.mesh); // 全弾丸を削除
  bullets.length = 0;
  for (const p of particles) scene.remove(p.mesh); // 全パーティクルを削除
  particles.length = 0;

  // カメラ（プレイヤー）の位置と向きを初期化
  camera.position.set(0, 2, 0);
  euler.set(0, 0, 0);
  camera.quaternion.setFromEuler(euler);
  velocityY = 0;

  updateHUD(); // HUDを初期状態に更新
  spawnWave(); // 最初のウェーブをスポーン
}

/**
 * ゲームオーバー処理
 * ポインターロックを解除し、ゲームオーバー画面を表示
 */
function endGame() {
  gameOver = true;
  document.exitPointerLock(); // マウスの捕捉を解除
  finalScoreEl.textContent = `SCORE: ${score}`; // 最終スコアを表示
  gameOverScreen.style.display = "flex"; // ゲームオーバー画面を表示
}

// ---------- メインアップデートループ ----------
// Three.js の Clock を利用してフレーム間の経過時間（デルタタイム）を計測
const clock = new THREE.Clock();

/**
 * 毎フレーム呼ばれる更新処理
 * プレイヤー移動・弾丸更新・敵AI・パーティクル・ウェーブ管理を行う
 */
function update() {
  // デルタタイム: 前フレームからの経過秒数（最大0.05秒に制限してフレーム落ち対策）
  const dt = Math.min(clock.getDelta(), 0.05);

  // ポインターロックされていない or ゲームオーバー中は何もしない
  if (!isLocked || gameOver) return;

  // --- プレイヤーの移動処理 ---
  // カメラの前方ベクトルを取得（Y成分を除去して水平移動のみにする）
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(
    camera.quaternion,
  );
  forward.y = 0; // 上下方向を無視
  forward.normalize(); // 正規化して単位ベクトルにする

  // カメラの右方向ベクトルを取得
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  right.y = 0;
  right.normalize();

  // ダッシュ: Shift押下中は速度を倍率で増加
  let speed = MOVE_SPEED;
  if (keys["ShiftLeft"]) speed *= SPRINT_MULT;

  // WASD入力を合成して移動方向ベクトルを作成
  const moveDir = new THREE.Vector3();
  if (keys["KeyW"]) moveDir.add(forward); // 前進
  if (keys["KeyS"]) moveDir.sub(forward); // 後退
  if (keys["KeyD"]) moveDir.add(right); // 右移動
  if (keys["KeyA"]) moveDir.sub(right); // 左移動
  if (moveDir.length() > 0) moveDir.normalize(); // 斜め移動でも速度が一定になるよう正規化

  // 新しい位置を計算（現在位置 + 移動量）
  const newPos = camera.position.clone();
  newPos.x += moveDir.x * speed * dt;
  newPos.z += moveDir.z * speed * dt;

  // ジャンプ処理: スペースキー押下かつ地面の上にいるときにジャンプ
  if (keys["Space"] && onGround) {
    velocityY = JUMP_FORCE; // 上向きの速度を付与
    onGround = false;
  }
  // 重力を適用: 毎フレーム垂直速度を減少させる
  velocityY -= GRAVITY * dt;
  newPos.y += velocityY * dt;
  // 地面判定: Y座標が2以下なら地面に着地
  if (newPos.y <= 2) {
    newPos.y = 2;
    velocityY = 0;
    onGround = true;
  }

  // 壁・障害物との当たり判定を行い、めり込みを補正
  checkPlayerWallCollision(newPos);
  camera.position.copy(newPos); // 補正後の位置をカメラに反映

  // ヘッドボブ: 移動中にカメラを上下に微妙に揺らしてリアリティを出す
  if (moveDir.length() > 0 && onGround) {
    const bobAmount = Math.sin(clock.elapsedTime * 10) * 0.03;
    camera.position.y += bobAmount;
  }

  // リロード処理: Rキーでリロード開始、タイマーで弾薬を補充
  if (keys["KeyR"]) startReload();
  if (isReloading) {
    reloadTimer -= dt;
    if (reloadTimer <= 0) {
      ammo = MAX_AMMO; // 弾薬を最大まで補充
      isReloading = false;
      updateHUD();
    }
  }

  // 射撃クールダウン: 連射間隔の制御
  if (fireCooldown > 0) fireCooldown -= dt;

  // --- 弾丸の更新 ---
  // 逆順ループ: splice で要素を削除しても安全にイテレーションできる
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    // 弾丸を進行方向に移動させる（位置 += 方向 × 速度 × 経過時間）
    b.mesh.position.addScaledVector(b.direction, BULLET_SPEED * dt);
    b.life -= dt; // 生存時間を減らす

    // 敵との当たり判定: 弾と敵の中心（胴体あたり）の距離で判定
    let hit = false;
    for (let j = enemies.length - 1; j >= 0; j--) {
      const e = enemies[j];
      // 敵の中心位置（足元 + Y方向に1上げて胴体付近）との距離を計算
      const dist = b.mesh.position.distanceTo(
        e.group.position.clone().add(new THREE.Vector3(0, 1, 0)),
      );
      if (dist < 1.2) {
        // 判定半径1.2以内ならヒット
        e.hp--; // 敵のHPを1減らす
        spawnParticles(b.mesh.position, 0xff4444, 5); // ヒットエフェクト

        if (e.hp <= 0) {
          // 敵を撃破: 大きなパーティクルエフェクトを生成し、シーンから削除
          spawnParticles(
            e.group.position.clone().add(new THREE.Vector3(0, 1, 0)),
            0xff2222,
            15,
          );
          scene.remove(e.group);
          enemies.splice(j, 1); // 敵リストから削除
          score += 100 * wave; // スコア加算（ウェーブ数で倍率）
          updateHUD();
        }

        hit = true;
        break; // 1発の弾は1体の敵にのみヒット（貫通しない）
      }
    }

    // 壁・障害物への着弾判定
    if (!hit) {
      for (const obs of obstacles) {
        const box = new THREE.Box3().setFromObject(obs);
        if (box.containsPoint(b.mesh.position)) {
          spawnParticles(b.mesh.position, 0xaaaaaa, 3); // 壁着弾エフェクト（灰色）
          hit = true;
          break;
        }
      }
    }

    // アリーナ外に出た弾は消去
    if (
      Math.abs(b.mesh.position.x) > ARENA_SIZE ||
      Math.abs(b.mesh.position.z) > ARENA_SIZE
    ) {
      hit = true;
    }

    // ヒットまたは生存時間切れの弾をシーンとリストから除去
    if (hit || b.life <= 0) {
      scene.remove(b.mesh);
      bullets.splice(i, 1);
    }
  }

  // --- 敵AIの更新 ---
  for (const e of enemies) {
    // プレイヤーへの方向ベクトルを計算（水平方向のみ）
    const toPlayer = new THREE.Vector3().subVectors(
      camera.position,
      e.group.position,
    );
    toPlayer.y = 0; // Y成分を除去して水平距離のみ計算
    const dist = toPlayer.length(); // プレイヤーまでの距離
    toPlayer.normalize(); // 単位ベクトルに正規化

    // 常にプレイヤーの方を向く
    e.group.lookAt(camera.position.x, e.group.position.y, camera.position.z);

    // 移動AI: 攻撃範囲外ならプレイヤーに向かって移動（簡易的な壁回避付き）
    if (dist > e.attackRange) {
      const moveStep = toPlayer.multiplyScalar(e.speed * dt);
      const nextPos = e.group.position.clone().add(moveStep);

      // 敵の障害物衝突判定
      let blocked = false;
      for (const obs of obstacles) {
        const box = new THREE.Box3().setFromObject(obs);
        box.expandByScalar(0.6); // 敵の半径分だけ拡大
        if (box.containsPoint(nextPos)) {
          blocked = true;
          // 壁に阻まれた場合、直交方向（横）に迂回を試みる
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
          if (!altBlocked) e.group.position.copy(altPos); // 迂回路が空いていれば移動
          break;
        }
      }

      if (!blocked) {
        e.group.position.copy(nextPos); // 障害物がなければ直進
      }
    }

    // 攻撃処理: プレイヤーが攻撃範囲内に入ったらダメージを与える
    if (dist < e.attackRange) {
      e.attackCooldown -= dt;
      if (e.attackCooldown <= 0) {
        hp -= e.damage; // プレイヤーにダメージ
        e.attackCooldown = 1.0; // 攻撃クールダウンをリセット（1秒間隔）
        damageFlash(); // 被ダメージ演出
        updateHUD();
        if (hp <= 0) {
          hp = 0;
          updateHUD();
          endGame(); // HPが0以下でゲームオーバー
          return;
        }
      }
    }

    // 浮遊アニメーション: 敵を上下にゆらゆら揺らす（idで位相をずらす）
    e.group.position.y = Math.sin(clock.elapsedTime * 3 + e.group.id) * 0.15;
  }

  // --- パーティクルの更新 ---
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.mesh.position.addScaledVector(p.velocity, dt); // パーティクルを速度方向に移動
    p.velocity.y -= 15 * dt; // 簡易重力でパーティクルを落下させる
    p.life -= dt; // 残り寿命を減らす
    p.mesh.material.opacity = p.life; // 寿命に応じて透明度を下げてフェードアウト
    if (p.life <= 0) {
      scene.remove(p.mesh); // シーンから削除
      particles.splice(i, 1); // 配列から除去
    }
  }

  // --- ウェーブクリア判定 ---
  // 全敵を倒したら次のウェーブへ
  if (enemies.length === 0) {
    wave++; // ウェーブ番号を進める
    hp = Math.min(hp + 20, 100); // HPを20回復（最大100）
    ammo = MAX_AMMO; // 弾薬を全回復
    isReloading = false;
    updateHUD();
    spawnWave(); // 次のウェーブの敵をスポーン
  }

  // --- 銃の揺れ（Gun Sway） ---
  // 待機中に銃がゆっくり揺れるアニメーション（臨場感の演出）
  const swayX = Math.sin(clock.elapsedTime * 1.5) * 0.003;
  const swayY = Math.cos(clock.elapsedTime * 2) * 0.002;
  gunGroup.position.x = swayX;
  gunGroup.position.y = swayY;
}

// ---------- 描画ループ ----------
/**
 * requestAnimationFrameで毎フレーム呼び出される描画ループ
 * 1. update() でゲーム状態を更新
 * 2. renderer.render() でシーンを描画
 */
function animate() {
  requestAnimationFrame(animate); // 次フレームにこの関数を再度呼び出すよう予約
  update(); // ゲームロジック更新
  renderer.render(scene, camera); // シーンを描画
}

animate(); // 描画ループを開始

// ---------- ウィンドウリサイズ対応 ----------
// ブラウザのウィンドウサイズが変わったとき、カメラとレンダラーを調整する
window.addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight; // アスペクト比を更新
  camera.updateProjectionMatrix(); // 射影行列を再計算
  renderer.setSize(innerWidth, innerHeight); // レンダラーのサイズを更新
});

// HUDの初期表示
updateHUD();
