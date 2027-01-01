// ============================================================
// シフト管理システム 共通設定
// ============================================================

// ============================================================
// ログイン情報の保存場所について
//
// ログイン画面で「ログイン状態を保存する」にチェックを入れた場合は
// localStorage（ブラウザを閉じても消えない）に、チェックを外した場合は
// 今まで通りsessionStorage（ブラウザ・タブを閉じると消える）に保存する。
// どちらに保存したかはページごとに覚えていないので、読み込むとき・消すときは
// 両方を見て、入っている方を使うようにする。
// ============================================================

// ログイン情報が入っている方のStorageを返す（なければsessionStorageを返す）
function getAuthStorage() {
  if (localStorage.getItem('shiftAppAuth')) return localStorage;
  return sessionStorage;
}

// ログイン情報を両方のStorageから消す（どちらに入っていても確実に消すため）
function clearAuthStorage() {
  localStorage.removeItem('shiftAppAuth');
  localStorage.removeItem('shiftAppAuthTime');
  sessionStorage.removeItem('shiftAppAuth');
  sessionStorage.removeItem('shiftAppAuthTime');
}

// ============================================================
// パスワードの保存方法について
//
// パスワードは生の文字列のままでは保存せず、「ソルト（ランダムな文字列）」を
// 混ぜたうえで、元に戻せない形（ハッシュ）に変換してから保存する。
// ログイン時は、入力されたパスワードを同じソルトで同じ方法に変換し、
// 保存されているハッシュと一致するかどうかで確認する。
// ============================================================

// ランダムなソルトを作る（32文字の16進数）
function makeSalt() {
  const arr = new Uint8Array(16);
  crypto.getRandomValues(arr);
  return Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
}

// パスワード＋ソルトを、元に戻せない文字列（ハッシュ）に変換する
async function hashPassword(password, salt) {
  const data = new TextEncoder().encode(salt + ':' + password);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

// 新しいパスワードを保存用の形（ハッシュ＋ソルト）に変換する
async function makePasswordRecord(password) {
  const salt = makeSalt();
  const hash = await hashPassword(password, salt);
  return { password: hash, password_salt: salt };
}

// ============================================================
// 保管庫（Supabase）接続設定
// ※ ログインチェック（このすぐ下）でも使うので、先にここで作っておく
// ============================================================

const SUPABASE_URL = 'https://ztswbtiualzlmqffjgus.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inp0c3didGl1YWx6bG1xZmZqZ3VzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIwNzEwNTAsImV4cCI6MjA5NzY0NzA1MH0.fOZFEe1RCMMjSpiWF7xqg3wCPhn6atiqfavkrO-3UIg';

// Supabaseクライアント
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// ============================================================
// 簡易ログインチェック（社員コードでログイン）
//
// 画面に名前を表示したり、操作できるかどうかを判定するための「表示用」の
// チェックはこれまで通りブラウザの中だけで行う。
// ただし、実際にデータの読み書きができるかどうかは、保管庫（Supabase）側の
// 鍵（RLS）が見ている「本当のログイン（Supabaseのセッション）」で決まる。
// ここでは、その「本当のログイン」が切れていないかも合わせて確認する。
// ============================================================
(async function () {
  const isLoginPage = /\/login\.html$/.test(location.pathname) || location.pathname.endsWith('login.html');

  // ログインしなくても見られる画面（ログイン画面のみ。それ以外は全画面でログインを必須にする）
  const publicPages = ['login.html'];
  const currentPage = location.pathname.split('/').pop();
  const isPublicPage = publicPages.includes(currentPage);

  // 1時間、操作（クリック・タップ・キー入力・画面の切り替え）がなければ、
  // ログインしたままでも「期限切れ」として扱い、もう一度ログインを求める
  const AUTH_TIMEOUT_MS = 60 * 60 * 1000;

  const store = getAuthStorage();
  let authRaw = store.getItem('shiftAppAuth');
  if (authRaw) {
    const lastActive = parseInt(store.getItem('shiftAppAuthTime') || '0', 10);
    if (!lastActive || Date.now() - lastActive > AUTH_TIMEOUT_MS) {
      clearAuthStorage();
      authRaw = null;
    }
  }

  if (!isPublicPage && !authRaw) {
    // ログイン後に、もとの画面（スマホのホーム画面に置いているアイコンの行き先など）へ
    // そのまま戻れるように、今いた場所（ファイル名＋?以降のパラメータ）を覚えさせておく
    const returnTo = location.pathname.split('/').pop() + location.search;
    location.href = 'login.html?return=' + encodeURIComponent(returnTo);
    return;
  }

  // 表示用のログイン状態（上のauthRaw）とは別に、保管庫側が見ている「本当のログイン」
  // （Supabaseのセッション）が残っているかどうかも確認する。
  // これが切れている（またはそもそも無い）と、画面には何か表示されていても
  // データの読み書きは全てできない状態になってしまうので、ログイン画面に戻す。
  if (!isPublicPage) {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) {
      clearAuthStorage();
      const returnTo = location.pathname.split('/').pop() + location.search;
      location.href = 'login.html?return=' + encodeURIComponent(returnTo);
      return;
    }
  }

  // ここまで来た＝有効なログイン状態なので、「今、操作した」ことにして期限を延ばす
  if (authRaw) {
    store.setItem('shiftAppAuthTime', String(Date.now()));
  }

  // ログイン済みなら、画面の一番上に細い帯で名前とログアウトを出す（他の表示と重ならないよう、浮かせずに差し込む）
  if (!isLoginPage && authRaw) {
    // クリック・タップ・キー入力があるたびに期限を延ばす（1つの画面を使い続けていても
    // ログアウトされてしまわないように。何も操作しない時間が5分続いた時だけ期限切れにする）
    ['click', 'touchstart', 'keydown'].forEach(evt => {
      document.addEventListener(evt, () => {
        store.setItem('shiftAppAuthTime', String(Date.now()));
      }, { passive: true });
    });

    window.addEventListener('DOMContentLoaded', () => {
      let auth;
      try { auth = JSON.parse(authRaw); } catch (e) { auth = null; }
      const bar = document.createElement('div');
      bar.id = 'shift-auth-bar';
      bar.style.cssText = 'background:#333;color:white;font-size:0.7rem;padding:2px 8px;text-align:right;box-sizing:border-box;';
      const nameLabel = auth && auth.name ? `👤 ${auth.name}さん　` : '';
      bar.innerHTML = `${nameLabel}<a href="#" style="color:#9cf;" id="shiftAppLogoutLink">ログアウト</a>`;
      // 画面の中身を囲んでいる#page-wrap（中央寄せされた部分）があれば、その中の
      // 一番上にこのバーを入れる。こうすると、下の内容とぴったり同じ幅・同じ位置に揃う。
      // #page-wrapがない古い画面では、今まで通り<body>の一番上に入れる
      const pageWrap = document.getElementById('page-wrap');
      if (pageWrap) {
        pageWrap.prepend(bar);
      } else {
        document.body.prepend(bar);
        // <body>に直接max-widthが指定されている画面向けに、念のためバーの幅も合わせておく
        const bodyMaxWidth = getComputedStyle(document.body).maxWidth;
        if (bodyMaxWidth && bodyMaxWidth !== 'none') {
          bar.style.maxWidth = bodyMaxWidth;
          bar.style.marginLeft = 'auto';
          bar.style.marginRight = 'auto';
        }
      }
      document.getElementById('shiftAppLogoutLink').onclick = async (e) => {
        e.preventDefault();
        clearAuthStorage();
        await sb.auth.signOut();
        location.href = 'login.html';
      };
      // この帯の高さを覚えておき、画面全体の高さ計算（100vh基準のもの）が
      // ずれないよう、CSS側から参照できる変数として渡しておく
      document.documentElement.style.setProperty('--shift-auth-bar-h', bar.offsetHeight + 'px');
    });
  }
})();

// ============================================================
// PC権限（作成・修正ができるかどうか）関連
// ============================================================

// 今ログインしている人の情報を取得する
function getAuth() {
  try { return JSON.parse(getAuthStorage().getItem('shiftAppAuth')); } catch (e) { return null; }
}

// PC権限（作成・修正ができるか）があるかどうか
function isAdmin() {
  const auth = getAuth();
  return !!(auth && auth.isAdmin);
}

// 実際に「作成・修正できるか」の最終判定。
// PC権限があること、かつ、パソコンサイズの画面で見ていることの両方が必要。
// スマホ（画面幅768px以下）では、PC権限がある人でも操作できないようにする。
function canEdit() {
  return isAdmin() && window.innerWidth > 768;
}

// 操作できない人には、画面の一番上に「閲覧のみ」の帯を出す
function showReadOnlyBannerIfNeeded() {
  if (canEdit()) return;
  window.addEventListener('DOMContentLoaded', () => {
    const bar = document.createElement('div');
    bar.textContent = isAdmin()
      ? '👀 閲覧のみモード（スマホでは操作できません。作成・修正はパソコンでお願いします）'
      : '👀 閲覧のみモード（作成・修正にはPC権限が必要です）';
    bar.style.cssText = 'background:#f39c12;color:white;text-align:center;font-size:0.8rem;font-weight:bold;padding:5px;';
    document.body.prepend(bar);
  });
}

// マスタ画面など、共通の部品（フォームや追加・更新・削除ボタン）を使っている画面向け：
// 操作できない人（PC権限がない、またはスマホで見ている）は、書き込み系のボタンや入力欄をまとめて無効にする
// extraSelector：そのページ特有のボタン・入力欄のクラス名などを追加で指定できる（例：'.qty-input, .btn-import'）
function lockMasterFormIfNeeded(extraSelector) {
  if (canEdit()) return;
  showReadOnlyBannerIfNeeded();
  window.addEventListener('DOMContentLoaded', () => {
    let selector =
      '.btn-add, .btn-update, .btn-delete, .btn-del-row, .btn-save, .btn-del, .btn-move, .btn-clear, .btn-add-slot, .btn-del-slot, .btn-copy, ' +
      '.form-box input, .form-box select, .form-box textarea';
    if (extraSelector) selector += ', ' + extraSelector;
    document.querySelectorAll(selector).forEach(el => { el.disabled = true; });
  });
}

// ============================================================
// 変更履歴（誰が・いつ・何をしたか）
// ============================================================

// 変更履歴を1件記録する。記録に失敗しても、今やっている作業自体は止めない
async function logChange(screen, action, target, detail) {
  try {
    const auth = getAuth();
    await sb.from('shift_change_log').insert({
      staff_code: auth ? auth.code : null,
      staff_name: auth ? auth.name : null,
      screen: screen,
      action: action,
      target: target,
      detail: detail || null,
    });
  } catch (e) {
    console.error('変更履歴の記録に失敗しました', e);
  }
}

// ============================================================
// 共通ユーティリティ関数
// ============================================================

// 明るさから文字色を決定する（背景色が明るければ黒、暗ければ白）
function getTextColor(hex) {
  if (!hex || hex.length < 7) return '#000';
  const r = parseInt(hex.slice(1,3),16);
  const g = parseInt(hex.slice(3,5),16);
  const b = parseInt(hex.slice(5,7),16);
  return (r*299+g*587+b*114)/1000 > 128 ? '#000' : '#fff';
}

// 曜日番号から曜日名を取得
function getWeekdayName(wd) {
  return ['日','月','火','水','木','金','土'][wd];
}

// 年月から日数を取得
function getDaysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

// 年月文字列（例：202606）から年と月を取得
function parseYearMonth(ym) {
  return {
    year: parseInt(ym.slice(0,4)),
    month: parseInt(ym.slice(4,6))
  };
}

// 現在の年月を取得（例：202606）
function getCurrentYearMonth() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth()+1).padStart(2,'0');
  return `${y}${m}`;
}

// マスタデータをまとめて取得する
async function loadMasters() {
  const [bushoRes, gyomuRes, staffRes, carRes] = await Promise.all([
    sb.from('shift_busho').select('*').order('busho_code'),
    sb.from('shift_gyomu').select('*').order('gyomu_code'),
    // パスワードは、ここでは絶対に取得しない（この一覧はログインしていない画面でも使われるため）
    sb.from('shift_staff').select('staff_code,name,busho_code,car_code,hire_date,retired,overtime_limit,is_admin,has_smaho').order('staff_code'),
    sb.from('shift_car').select('*').order('car_code'),
  ]);
  // 車番は文字としての並びだと3桁・4桁が混ざるため、数字として並べ直す
  const carsSorted = (carRes.data || []).slice().sort((a, b) => (parseInt(a.car_code) || 0) - (parseInt(b.car_code) || 0));

  return {
    bushos: bushoRes.data || [],
    gyomus: gyomuRes.data || [],
    staffs: staffRes.data || [],
    cars: carsSorted,
    bushoMap: Object.fromEntries((bushoRes.data||[]).map(b => [b.busho_code, b])),
    gyomuMap: Object.fromEntries((gyomuRes.data||[]).map(g => [g.gyomu_code, g])),
    staffMap: Object.fromEntries((staffRes.data||[]).map(s => [s.staff_code, s])),
    carMap: Object.fromEntries((carRes.data||[]).map(c => [c.car_code, c])),
  };
}

// ============================================================
// 900番台（休日・有休・健診・講習など「休み系」）の所属を扱う共通関数
// 所属マスタ（shift_busho）で「9」から始まるコードを登録すれば、
// ここを通じて業務シフトなどの画面に自動で反映される。
// ============================================================

// 900番台の所属だけを、コード順で取り出す
function getKyujitsuBushos(bushos) {
  return (bushos || [])
    .filter(b => /^9\d*$/.test(b.busho_code) && b.is_active !== false)
    .sort((a, b) => a.busho_code.localeCompare(b.busho_code, undefined, { numeric: true }));
}

// コード→名前のマップ（例：{901:'休日', 902:'有休', 903:'健診', 904:'講習'}）
function buildKyujitsuMap(bushos) {
  const map = {};
  getKyujitsuBushos(bushos).forEach(b => { map[b.busho_code] = b.busho_name; });
  return map;
}

// 名前→コードの逆引きマップ（例：{'休日':901, '有休':902, ...}）
function buildKyujitsuCodeMap(bushos) {
  const map = {};
  getKyujitsuBushos(bushos).forEach(b => { map[b.busho_name] = b.busho_code; });
  return map;
}

// ============================================================
// 盤面・業務シフトの「お楽しみ演出」（banmen_event.htmlで登録する季節のお知らせ・飾り）
// 実際の業務には関係ない、見た目だけのお楽しみ要素。
// テーマ（theme_key）ごとに、絵文字と動き方（motion）をあらかじめ決めておく。
// ============================================================
// 雪・桜・紅葉などは上から降ってくる（fall）、花火・星空は点滅する（blink）、
// 鯉のぼりは横に流れる（drift）、それ以外はその場でポンと出て消える（pop）
//
// 月ごとに3パターンずつ比べられるよう、同じ絵文字で動きだけ変えた「〜_pop」「〜_fall」「〜_blink」の
// バリエーションも用意している。banmen_event.htmlの確認ボタンで見比べて、気に入ったものだけ
// 有効にすればよい（他は登録したまま無効にしておける）。
// 1月は雪に決まったので、固定の1テーマだけ（name：短い名前。label：詳しい説明）。
// 2月〜12月はまだ検討中なので、候補を何種類か用意しておき、banmen_event.htmlの
// 確認ボタンで見比べながら選べるようにしている（気に入ったものだけ有効にする）。
const BANMEN_THEME_PRESETS = {
  none:  { label: 'なし（演出なし）', name: 'なし', emoji: [], motion: 'pop' },

  // 雪：絵文字ではなく、自分で描いた雪の結晶の絵（SVG）を使っている。色も自由に変えられる
  snow:        { label: '❄ 雪（1月）', name: '雪', emoji: [], shape: 'snowflake', motion: 'fall', color: '#ffffff', glow: '#2f6fb3' },

  mamemaki:       { label: '👹 豆まき（2月）- ポンと出る',   name: '豆まき（ポン）',     emoji: ['🫘','👹'], motion: 'pop' },
  mamemaki_fall:  { label: '👹 豆まき（2月）- 降ってくる',   name: '豆まき（降ってくる）', emoji: ['🫘','👹'], motion: 'fall' },
  mamemaki_blink: { label: '👹 豆まき（2月）- 点滅',         name: '豆まき（点滅）',     emoji: ['🫘','👹'], motion: 'blink' },
  oniface:        { label: '👺 鬼のお面（2月）',             name: '鬼のお面',           emoji: ['👺'], motion: 'pop' },
  ehomaki:        { label: '🍙 恵方巻（2月）',               name: '恵方巻',             emoji: ['🍙'], motion: 'pop' },

  // バレンタイン：チョコとハートが降ってくる/ポンと出る
  valentine_fall: { label: '🍫 バレンタイン（2月）- 降ってくる', name: 'バレンタイン（降ってくる）', emoji: ['🍫','💕','❤️'], motion: 'fall' },
  valentine_pop:  { label: '🍫 バレンタイン（2月）- ポンと出る', name: 'バレンタイン（ポン）',       emoji: ['🍫','💕','❤️'], motion: 'pop' },

  // 雪だるま：1月の雪（結晶）とはちがい、2月の寒さ・雪だるまの絵文字を使う
  yukidaruma:     { label: '⛄ 雪だるま（2月）- ポンと出る',   name: '雪だるま（ポン）',     emoji: ['⛄','❄️'], motion: 'pop' },
  yukidaruma_fall:{ label: '⛄ 雪だるま（2月）- 降ってくる',   name: '雪だるま（降ってくる）', emoji: ['⛄','❄️'], motion: 'fall' },

  // 2月（イラスト）は、他の画像イラストと仕組みを揃えるため、「画像を追加」から登録する
  // アップロード画像の方式（CUSTOM_BANMEN_THEMES）に移行した。ここには残さない。

  hinamatsuri:       { label: '🎎 ひな祭り（3月）- ポンと出る', name: 'ひな祭り（ポン）',     emoji: ['🎎','🌸'], motion: 'pop' },
  hinamatsuri_fall:  { label: '🎎 ひな祭り（3月）- 降ってくる', name: 'ひな祭り（降ってくる）', emoji: ['🎎','🌸'], motion: 'fall' },
  hinamatsuri_blink: { label: '🎎 ひな祭り（3月）- 点滅',       name: 'ひな祭り（点滅）',     emoji: ['🎎','🌸'], motion: 'blink' },
  sotsugyo:          { label: '🎓 卒業シーズン（3月）',         name: '卒業シーズン',         emoji: ['🎓'], motion: 'pop' },
  nanohana:          { label: '🌼 菜の花（3月）',               name: '菜の花',               emoji: ['🌼'], motion: 'pop' },
  // 梅：絵文字ではなく、自分で描いた梅の花の絵（SVG）を使っている。色も自由に変えられる
  ume:               { label: '🌸 梅（3月）', name: '梅', emoji: [], shape: 'ume_petal', motion: 'flutter', color: '#f2a7c3', glow: '#8a3b57' },
  ume_kou:           { label: '🌸 紅梅（3月）', name: '紅梅', emoji: [], shape: 'ume_petal', motion: 'flutter', color: '#c2185b', glow: '#6a0d36' },
  ume_haku:          { label: '🌸 白梅（3月）', name: '白梅', emoji: [], shape: 'ume_petal', motion: 'flutter', color: '#ffffff', glow: '#777777' },
  // 紅梅・白梅（半々）：1枚ずつランダムに紅梅色・白梅色のどちらかを選び、混ぜて表示する
  ume_mix:           { label: '🌸 紅梅・白梅（3月）- 半々', name: '紅梅・白梅（半々）', emoji: [], shape: 'ume_petal', motion: 'flutter',
    colorSet: [
      { color: '#c2185b', glow: '#6a0d36' },
      { color: '#ffffff', glow: '#777777' },
    ] },
  // 桃の花：梅（丸い花びら）・桜（先に切れ込みがある花びら）と見分けられるよう、
  // 桃だけの専用の花びらの形（先が1点にとがる形、切れ込みなし）を使い、色は鮮やかなピンクにしている
  momo:              { label: '🌸 桃の花（3月）', name: '桃の花', emoji: [], shape: 'momo_petal', motion: 'flutter', color: '#ff4fa0', glow: '#ad1457' },

  // 桜：絵文字ではなく、自分で描いた桜の花の絵（SVG）を使っている（花びらの先に、桜らしい切れ込みを付けている）。
  // countMultiplierで、他のテーマより花びらの量を1.5倍に増やしている
  sakura:       { label: '🌸 桜（4月）', name: '桜', emoji: [], shape: 'sakura_petal', motion: 'flutter', color: '#f6b8d0', glow: '#9c5770', countMultiplier: 1.5 },
  sakura_pop:   { label: '🌸 桜（4月）- ポンと出る', name: '桜（ポン）',       emoji: [], shape: 'sakura_petal', motion: 'pop', color: '#f6b8d0', glow: '#9c5770', countMultiplier: 1.5 },
  sakura_blink: { label: '🌸 桜（4月）- 点滅',       name: '桜（点滅）',       emoji: [], shape: 'sakura_petal', motion: 'blink', color: '#f6b8d0', glow: '#9c5770', countMultiplier: 1.5 },
  nyugakushiki: { label: '🎒 入学式（4月）',         name: '入学式',           emoji: ['🎒'], motion: 'pop' },
  chou:         { label: '🦋 ちょうちょ（4月）',     name: 'ちょうちょ',       emoji: ['🦋'], motion: 'float' },

  koinobori:      { label: '🎏 鯉のぼり（5月）- 横に流れる', name: '鯉のぼり（流れる）', emoji: ['🎏'], motion: 'drift' },
  koinobori_pop:  { label: '🎏 鯉のぼり（5月）- ポンと出る', name: '鯉のぼり（ポン）',   emoji: ['🎏'], motion: 'pop' },
  koinobori_fall: { label: '🎏 鯉のぼり（5月）- 降ってくる', name: '鯉のぼり（降ってくる）', emoji: ['🎏'], motion: 'fall' },
  kabuto:         { label: '⚔️ 兜・五月人形（5月）',         name: '兜・五月人形',       emoji: ['⚔️'], motion: 'pop' },
  shinryoku:      { label: '🌿 新緑（5月）',                 name: '新緑',               emoji: ['🌿'], motion: 'pop' },
  // 新緑のもみじ：形は紅葉と同じ葉っぱのシルエットだが、色を黄緑・明るい緑・深緑の3色から
  // 1枚ずつランダムに選び、秋の赤い紅葉と見分けられるようにしている。
  // sizeRangeで大小さまざまな大きさにし、durationMultiplierで桜（flutter）より少しゆっくり
  // 回転しながら左右に揺れて落ちるようにしている
  aomomiji: { label: '🍃 新緑のもみじ（5月）', name: '新緑のもみじ', emoji: [], shape: 'maple_leaf', motion: 'flutter',
    sizeRange: [0.6, 2.0], durationMultiplier: 1.2,
    colorSet: [
      { color: '#c9df5e', glow: '#8aa83a' }, // 黄緑
      { color: '#5bbd5b', glow: '#2e7d32' }, // 明るい緑
      { color: '#2f6b35', glow: '#163d19' }, // 深緑
    ] },

  // しずく：じめじめした梅雨ではなく、明るく楽しい雨の日のイメージ。丸みのあるかわいい水滴の形で、
  // 水色・淡い青・薄い水色の3色からランダム。回転させず、少し斜めに・桜より速めに・少なめに降らせ、
  // 半透明（opacityRange）にして、画面の文字や操作の邪魔にならないようにしている
  shizuku: { label: '💧 しずく（6月）', name: 'しずく', emoji: [], shape: 'shizuku_drop', motion: 'fall_drop',
    sizeRange: [0.5, 1.15], opacityRange: [0.4, 0.7], driftRange: [50, 110],
    colorSet: [
      { color: '#5bc8e8', glow: '#2d7ea8' }, // 水色
      { color: '#8fc9f0', glow: '#4a84b8' }, // 淡い青
      { color: '#bfe8fb', glow: '#6fa8c4' }, // 薄い水色
    ] },
  tsuyu:       { label: '☔ 梅雨（6月）- 降ってくる', name: '梅雨（降ってくる）', emoji: ['☔','💧'], motion: 'fall' },
  tsuyu_pop:   { label: '☔ 梅雨（6月）- ポンと出る', name: '梅雨（ポン）',       emoji: ['☔','💧'], motion: 'pop' },
  tsuyu_blink: { label: '☔ 梅雨（6月）- 点滅',       name: '梅雨（点滅）',       emoji: ['☔','💧'], motion: 'blink' },
  katatsumuri: { label: '🐌 かたつむり（6月）',       name: 'かたつむり',         emoji: ['🐌'], motion: 'pop' },
  kaeru:       { label: '🐸 蛙（6月）',               name: '蛙',                 emoji: ['🐸'], motion: 'pop' },

  // 七夕：星をゆっくり漂わせながら、時々キラキラ点滅させる演出。1種類の動きだけにせず、
  // 「その場でゆっくり点滅する小さな星」「左右（斜め）にゆらゆら漂いながらゆっくり回転する黄色い星」
  // 「時々、画面を斜めに横切る流れ星」の3つの動きをcombineWithで同時に出している。
  // 漂う星・流れ星は、ここでは選べない内部専用のテーマ（hidden: true）にして、一覧には出さない
  // 黄色い星：横にゆっくり漂わせるのではなく、白い星と同じように、ランダムな場所でその場点滅させる
  // （respawnColor: trueで、光るたびに場所を引き直す）
  tanabata_hoshi_drift: { hidden: true, label: '(内部用) 七夕・漂う星', name: '七夕（漂う星）', emoji: [],
    shape: 'xmas_star', motion: 'blink', color: '#ffe066', glow: '#ffb300',
    sizeRange: [0.4, 0.9], durationMultiplier: 1.8, countMultiplier: 0.4, respawnColor: true },
  // 流れ星：絵（尾を引く向き）と同じ傾きで、画面を揺れずに斜め一直線に流れていく
  tanabata_hoshi_shooting: { hidden: true, label: '(内部用) 七夕・流れ星', name: '七夕（流れ星）', emoji: [],
    shape: 'shooting_star', shapeAspect: 2, motion: 'shoot_diag', color: '#fff6da', glow: '#ffe066',
    sizeRange: [1.6, 2.3] },
  tanabata_hoshi: { label: '🌟 七夕（7月）- 星空', name: '七夕（星空）', emoji: [],
    shapeSet: [
      { shape: 'xmas_star',    color: '#ffffff', glow: '#fff4c2' }, // 白色の五角星
      { shape: 'sparkle_star', color: '#f5d992', glow: '#ffecb3' }, // 淡い金色の四角い光の星
    ],
    motion: 'blink', durationMultiplier: 2.6, sizeRange: [0.32, 0.9], respawnColor: true,
    combineWith: ['tanabata_hoshi_drift', 'tanabata_hoshi_shooting'] },
  tanabata:      { label: '🎋 七夕（7月）- 点滅',       name: '七夕（点滅）',       emoji: ['🎋','⭐'], motion: 'blink' },
  tanabata_fall: { label: '🎋 七夕（7月）- 降ってくる', name: '七夕（降ってくる）', emoji: ['🎋','⭐'], motion: 'fall' },
  tanabata_pop:  { label: '🎋 七夕（7月）- ポンと出る', name: '七夕（ポン）',       emoji: ['🎋','⭐'], motion: 'pop' },
  furin:         { label: '🎐 風鈴（7月）',             name: '風鈴',               emoji: ['🎐'], motion: 'drift' },
  yukata:        { label: '👘 浴衣（7月）',             name: '浴衣',               emoji: ['👘'], motion: 'pop' },

  // 花火：絵文字ではなく、自分で描いた花火の絵（SVG、光が放射状に広がる形）を使っている。
  // colorSetで色を金・赤・青・緑・ピンク・紫からランダムに選び、sizeRangeで大小さまざまな大きさにしている
  // flashColor：点滅の瞬間、白い閃光からだんだん色が付いていくように見せる効果（花火の点滅だけに使用）
  // durationMultiplier：動きの速さをゆっくりにする（1より大きいほどゆっくり）
  // respawnColor：1回光るたびに場所・色・大きさを引き直し、毎回違う場所に違う色の花火が上がるようにする
  // bgColor：盤面の背景を夜空のような暗い色に変えて、花火が映えるようにする
  // countMultiplier：0.5にして、量を半分に減らしている（多すぎたため）
  // launchTrail：花火が開く前に、下から白い点（打ち上げの光）が上に上がっていく演出を追加する
  hanabi:      { label: '🎆 花火（8月）- 点滅',       name: '花火（点滅）',       emoji: [], shape: 'hanabi_burst', motion: 'blink',
    sizeRange: [0.9, 3.2], flashColor: true, durationMultiplier: 1.8, respawnColor: true, bgColor: '#070b1f', countMultiplier: 0.5, launchTrail: true,
    colorSet: [
      { color: '#ffca28', glow: '#ff6f00' },
      { color: '#ff5252', glow: '#c62828' },
      { color: '#448aff', glow: '#1565c0' },
      { color: '#69f0ae', glow: '#1b5e20' },
      { color: '#ff4fa3', glow: '#ad1457' },
      { color: '#b388ff', glow: '#512da8' },
    ] },
  hanabi_fall: { label: '🎆 花火（8月）- 降ってくる', name: '花火（降ってくる）', emoji: [], shape: 'hanabi_burst', motion: 'fall',
    sizeRange: [0.9, 3.2], durationMultiplier: 1.8, respawnColor: true, bgColor: '#070b1f', countMultiplier: 0.5,
    colorSet: [
      { color: '#ffca28', glow: '#ff6f00' },
      { color: '#ff5252', glow: '#c62828' },
      { color: '#448aff', glow: '#1565c0' },
      { color: '#69f0ae', glow: '#1b5e20' },
      { color: '#ff4fa3', glow: '#ad1457' },
      { color: '#b388ff', glow: '#512da8' },
    ] },
  hanabi_pop:  { label: '🎆 花火（8月）- ポンと出る', name: '花火（ポン）',       emoji: [], shape: 'hanabi_burst', motion: 'pop',
    sizeRange: [0.9, 3.2], durationMultiplier: 1.8, respawnColor: true, bgColor: '#070b1f', countMultiplier: 0.5, launchTrail: true,
    colorSet: [
      { color: '#ffca28', glow: '#ff6f00' },
      { color: '#ff5252', glow: '#c62828' },
      { color: '#448aff', glow: '#1565c0' },
      { color: '#69f0ae', glow: '#1b5e20' },
      { color: '#ff4fa3', glow: '#ad1457' },
      { color: '#b388ff', glow: '#512da8' },
    ] },
  suikawari:   { label: '🍉 西瓜割り（8月）',         name: '西瓜割り',           emoji: ['🍉'], motion: 'pop' },
  kingyo:      { label: '🐠 金魚すくい（8月）',       name: '金魚すくい',         emoji: ['🐠'], motion: 'drift' },

  // お月見：8月の花火のような華やかさではなく、落ち着いた秋の夜のイメージ。金色の光の粒が
  // ゆっくり漂いながら明滅し（drift_blink）、combineWithで薄い雲（横にゆっくり流れるだけ・半透明）も
  // 一緒に出している。雲は内部専用（hidden: true）にして、一覧には出さない
  tsukimi_kumo: { hidden: true, label: '(内部用) お月見・雲', name: 'お月見（雲）', emoji: [],
    shape: 'usugumo', shapeAspect: 2, motion: 'drift_fade', color: '#cfd6e6',
    sizeRange: [3.0, 5.0], opacityRange: [0.12, 0.28], durationMultiplier: 1.3, bobRange: [-10, 10] },
  tsukimi_hikari: { label: '🌕 お月見（9月）- 光と雲', name: 'お月見（光と雲）', emoji: [],
    shape: 'hikari_tama', motion: 'drift_blink', color: '#f4d35e', glow: '#caa23a',
    sizeRange: [0.35, 1.0], combineWith: ['tsukimi_kumo'] },
  // 赤とんぼ：候補の中で特におすすめされていたので追加。出てきた場所の近くで、ジグザグに飛び回る（flit）
  akatonbo: { label: '🔴 赤とんぼ（9月）', name: '赤とんぼ', emoji: [],
    shape: 'akatonbo', shapeAspect: 2, motion: 'flit', color: '#c0392b',
    sizeRange: [1.4, 2.0] },
  tsukimi:       { label: '🌕 お月見（9月）- ポンと出る', name: 'お月見（ポン）',       emoji: ['🌕','🐰'], motion: 'pop' },
  tsukimi_fall:  { label: '🌕 お月見（9月）- 降ってくる', name: 'お月見（降ってくる）', emoji: ['🌕','🐰'], motion: 'fall' },
  tsukimi_blink: { label: '🌕 お月見（9月）- 点滅',       name: 'お月見（点滅）',       emoji: ['🌕','🐰'], motion: 'blink' },
  susuki:        { label: '🌾 すすき（9月）',             name: 'すすき',               emoji: ['🌾'], motion: 'pop' },
  kuri:          { label: '🌰 栗（9月）',                 name: '栗',                   emoji: ['🌰'], motion: 'fall' },

  halloween:       { label: '🎃 ハロウィン（10月）- ポンと出る', name: 'ハロウィン（ポン）',       emoji: ['🎃','👻'], motion: 'pop' },
  halloween_fall:  { label: '🎃 ハロウィン（10月）- 降ってくる', name: 'ハロウィン（降ってくる）', emoji: ['🎃','👻'], motion: 'fall' },
  halloween_blink: { label: '🎃 ハロウィン（10月）- 点滅',       name: 'ハロウィン（点滅）',       emoji: ['🎃','👻'], motion: 'blink' },
  yakiimo:         { label: '🍠 焼き芋（10月）',                 name: '焼き芋',                   emoji: ['🍠'], motion: 'pop' },
  donguri:         { label: '🌰 どんぐり（10月）',               name: 'どんぐり',                 emoji: ['🌰'], motion: 'fall' },

  momiji:       { label: '🍁 紅葉（11月）- 降ってくる', name: '紅葉（降ってくる）', emoji: ['🍁','🍂'], motion: 'fall' },
  momiji_pop:   { label: '🍁 紅葉（11月）- ポンと出る', name: '紅葉（ポン）',       emoji: ['🍁','🍂'], motion: 'pop' },
  momiji_blink: { label: '🍁 紅葉（11月）- 点滅',       name: '紅葉（点滅）',       emoji: ['🍁','🍂'], motion: 'blink' },
  shichigosan:  { label: '👘 七五三（11月）',           name: '七五三',             emoji: ['👘'], motion: 'pop' },
  dokusho:      { label: '📚 読書の秋（11月）',         name: '読書の秋',           emoji: ['📚'], motion: 'pop' },

  christmas:       { label: '🎄 クリスマス（12月）- 降ってくる', name: 'クリスマス（降ってくる）', emoji: ['❄','🎄','🎅'], motion: 'fall' },
  christmas_pop:   { label: '🎄 クリスマス（12月）- ポンと出る', name: 'クリスマス（ポン）',       emoji: ['❄','🎄','🎅'], motion: 'pop' },
  christmas_blink: { label: '🎄 クリスマス（12月）- 点滅',       name: 'クリスマス（点滅）',       emoji: ['❄','🎄','🎅'], motion: 'blink' },
  // クリスマス（SVGの絵）：絵文字ではなく、自分で描いた星・雪の結晶の絵（SVG）を使っている。
  // サンタ・そりの演出は見た目が見本と合わなかったため取りやめ、星と雪の結晶の組み合わせにした
  // shapeSet：星と雪の結晶を1枚ずつランダムに選んで出す（星は金色、雪は白っぽい水色の光彩）
  // respawnColor：花火と同じように、1回出るたびに場所・絵・大きさを引き直し、毎回違う場所に出るようにする
  // bgColor：花火（8月）と同じように、盤面の背景を暗くして、星・雪の結晶がくっきり見えるようにしている
  // extraSmallRange・smallRatio：大きい絵(sizeRange)はそのままに、小さい絵をもっと多め(65%)に混ぜて、大小の差をはっきりさせている
  christmas_svg_pop:   { label: '🎄 クリスマス（12月）- 星と雪（ポン）', name: 'クリスマス（星と雪・ポン）', emoji: [], motion: 'pop',
    shapeSet: [
      { shape: 'xmas_star', color: '#ffd54f', glow: '#ff9800' },
      { shape: 'snowflake', color: '#ffffff', glow: '#90caf9' },
    ],
    sizeRange: [1.2, 2.6], extraSmallRange: [0.5, 1.0], smallRatio: 0.65, respawnColor: true, bgColor: '#0a1830' },
  christmas_svg_blink: { label: '🎄 クリスマス（12月）- 星と雪（点滅）', name: 'クリスマス（星と雪・点滅）', emoji: [], motion: 'blink',
    shapeSet: [
      { shape: 'xmas_star', color: '#ffd54f', glow: '#ff9800' },
      { shape: 'snowflake', color: '#ffffff', glow: '#90caf9' },
    ],
    sizeRange: [1.2, 2.6], extraSmallRange: [0.5, 1.0], smallRatio: 0.65, respawnColor: true, bgColor: '#0a1830' },
  // クリスマス（イラスト・サンタのそり）は、他の画像イラストと仕組みを揃えるため、「画像を追加」から登録する
  // アップロード画像の方式（CUSTOM_BANMEN_THEMES）に移行した。ここには残さない。
  osoji:           { label: '🧹 年末の大掃除（12月）',           name: '年末の大掃除',             emoji: ['🧹'], motion: 'pop' },
  toshikoshi:      { label: '🍜 年越しそば（12月）',             name: '年越しそば',               emoji: ['🍜'], motion: 'pop' },
};

// ============================================================
// 自分でアップロードしたイラストのテーマ（shift_banmen_themeテーブル）
// 上のBANMEN_THEME_PRESETSはプログラムに書き込んだ固定の候補だが、
// こちらは演出設定の画面から画像をアップロードして、自由に追加・削除できる候補。
// ページを開いたときに一度だけ読み込んで、CUSTOM_BANMEN_THEMESに入れておく
// ============================================================
let CUSTOM_BANMEN_THEMES = {};

// shift_banmen_themeの1行を、BANMEN_THEME_PRESETSと同じ形（image・motionなどを持つオブジェクト）に変換する
function buildCustomThemePreset(row) {
  return {
    label: '🖼 ' + row.name + '（アップロード画像）',
    name: row.name,
    emoji: [],
    motion: row.motion,
    image: getBanmenImagePublicUrl(row.image_path),
    flipX: !!row.flip_x,
    shapeAspect: row.shape_aspect || 1,
    sizeRange: [row.size_min, row.size_max],
    isCustom: true,
    dbId: row.id,
    // image_countを指定している画像テーマは、1つだけでなく複数同時に出す
    // （通常のアップロード画像は、大きく目立つので1つだけにしているが、
    // 小さくして数を増やしたい場合はこれを使う）
    imageCount: row.image_count || undefined,
    // combine_withを指定している画像テーマは、一緒に出したい他の画像テーマ（カンマ区切りのキー）を
    // 自動的に同時表示する（例：紅葉を赤・オレンジ・金色の3枚まとめて降らせる）
    combineWith: row.combine_with ? row.combine_with.split(',').map(s => s.trim()).filter(Boolean) : undefined,
    // hidden: trueの画像テーマは、combineWith専用の内部パーツなので、候補一覧には単独で出さない
    hidden: !!row.hidden,
  };
}

// storageに保存した画像ファイルの、誰でも見られるURLを組み立てる
function getBanmenImagePublicUrl(path) {
  return SUPABASE_URL + '/storage/v1/object/public/banmen_images/' + path;
}

// shift_banmen_themeテーブルを読み込み、CUSTOM_BANMEN_THEMESを作り直す
// （演出の一覧・確認・実際の盤面など、画像テーマを使う可能性がある画面では、必ず最初に呼んでおく）
async function loadCustomBanmenThemes() {
  try {
    const { data, error } = await sb.from('shift_banmen_theme').select('*');
    if (error || !data) return;
    const presets = {};
    data.forEach(row => { presets[row.theme_key] = buildCustomThemePreset(row); });
    CUSTOM_BANMEN_THEMES = presets;
  } catch (e) {
    console.error('アップロード画像テーマの読み込みに失敗しました', e);
  }
}

// テーマのキーから、固定の候補（BANMEN_THEME_PRESETS）かアップロード画像の候補
// （CUSTOM_BANMEN_THEMES）のどちらかを探して返す
function getBanmenPreset(themeKey) {
  return BANMEN_THEME_PRESETS[themeKey] || CUSTOM_BANMEN_THEMES[themeKey];
}

// ============================================================
// 演出テーマの候補（BANMEN_THEME_PRESETSの固定候補）を自分で「消す」仕組み
// BANMEN_THEME_PRESETSはプログラムに書き込んだ固定の候補なので、本当にファイルから
// 消すには毎回プログラムを直す必要がある。その代わりに「消した候補」のキーだけを
// shift_banmen_theme_removedテーブルに記録しておき、演出テーマの選択肢一覧から
// 除外する（＝見た目には消えたのと同じになる）。すでに月に登録して使っている
// 演出は、候補一覧から消しても今まで通りそのまま表示され続ける
// ============================================================
let REMOVED_PRESET_KEYS = new Set();

async function loadRemovedPresetKeys() {
  try {
    const { data, error } = await sb.from('shift_banmen_theme_removed').select('theme_key');
    if (error || !data) return;
    REMOVED_PRESET_KEYS = new Set(data.map(row => row.theme_key));
  } catch (e) {
    console.error('削除済みテーマ候補の読み込みに失敗しました', e);
  }
}

// 絵文字の代わりに自分で描いた絵（SVG＝線や円で描く絵）。色は currentColor にしているので、
// 上のBANMEN_THEME_PRESETSで指定したcolorがそのまま絵の色になる（絵文字と違って自由に色を変えられる）
const BANMEN_SHAPE_SVGS = {
  // 雪の結晶：6本の線を中心から放射状に伸ばし、それぞれに小さな枝を付けている
  snowflake: `<svg viewBox="0 0 24 24" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
    <g transform="rotate(0 12 12)"><line x1="12" y1="12" x2="21" y2="12"/><line x1="17" y1="12" x2="18.6" y2="10.4"/><line x1="17" y1="12" x2="18.6" y2="13.6"/></g>
    <g transform="rotate(60 12 12)"><line x1="12" y1="12" x2="21" y2="12"/><line x1="17" y1="12" x2="18.6" y2="10.4"/><line x1="17" y1="12" x2="18.6" y2="13.6"/></g>
    <g transform="rotate(120 12 12)"><line x1="12" y1="12" x2="21" y2="12"/><line x1="17" y1="12" x2="18.6" y2="10.4"/><line x1="17" y1="12" x2="18.6" y2="13.6"/></g>
    <g transform="rotate(180 12 12)"><line x1="12" y1="12" x2="21" y2="12"/><line x1="17" y1="12" x2="18.6" y2="10.4"/><line x1="17" y1="12" x2="18.6" y2="13.6"/></g>
    <g transform="rotate(240 12 12)"><line x1="12" y1="12" x2="21" y2="12"/><line x1="17" y1="12" x2="18.6" y2="10.4"/><line x1="17" y1="12" x2="18.6" y2="13.6"/></g>
    <g transform="rotate(300 12 12)"><line x1="12" y1="12" x2="21" y2="12"/><line x1="17" y1="12" x2="18.6" y2="10.4"/><line x1="17" y1="12" x2="18.6" y2="13.6"/></g>
  </svg>`,
  // 梅の花：丸みのある花びらを5枚、中心の周りに並べている（中心は黄色いしべ）
  ume_petal: `<svg viewBox="0 0 24 24" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" fill="currentColor">
    <g transform="rotate(0 12 12)"><ellipse cx="12" cy="6.5" rx="3" ry="4"/></g>
    <g transform="rotate(72 12 12)"><ellipse cx="12" cy="6.5" rx="3" ry="4"/></g>
    <g transform="rotate(144 12 12)"><ellipse cx="12" cy="6.5" rx="3" ry="4"/></g>
    <g transform="rotate(216 12 12)"><ellipse cx="12" cy="6.5" rx="3" ry="4"/></g>
    <g transform="rotate(288 12 12)"><ellipse cx="12" cy="6.5" rx="3" ry="4"/></g>
    <circle cx="12" cy="12" r="1.6" fill="#ffd54f"/>
  </svg>`,
  // 桜の花：花びらの先に小さな切れ込み（くぼみ）を付けて、梅と見分けられるようにしている
  sakura_petal: `<svg viewBox="0 0 24 24" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" fill="currentColor">
    <g transform="rotate(0 12 12)"><path d="M12,12 C10.3,10 9,7.5 9.6,5 C9.9,3.8 10.8,3 12,4.4 C13.2,3 14.1,3.8 14.4,5 C15,7.5 13.7,10 12,12 Z"/></g>
    <g transform="rotate(72 12 12)"><path d="M12,12 C10.3,10 9,7.5 9.6,5 C9.9,3.8 10.8,3 12,4.4 C13.2,3 14.1,3.8 14.4,5 C15,7.5 13.7,10 12,12 Z"/></g>
    <g transform="rotate(144 12 12)"><path d="M12,12 C10.3,10 9,7.5 9.6,5 C9.9,3.8 10.8,3 12,4.4 C13.2,3 14.1,3.8 14.4,5 C15,7.5 13.7,10 12,12 Z"/></g>
    <g transform="rotate(216 12 12)"><path d="M12,12 C10.3,10 9,7.5 9.6,5 C9.9,3.8 10.8,3 12,4.4 C13.2,3 14.1,3.8 14.4,5 C15,7.5 13.7,10 12,12 Z"/></g>
    <g transform="rotate(288 12 12)"><path d="M12,12 C10.3,10 9,7.5 9.6,5 C9.9,3.8 10.8,3 12,4.4 C13.2,3 14.1,3.8 14.4,5 C15,7.5 13.7,10 12,12 Z"/></g>
    <circle cx="12" cy="12" r="1.6" fill="#ffd54f"/>
  </svg>`,
  // 桃の花：梅（丸いだ円）・桜（先に切れ込みがある形）と見分けられるよう、花びらの先が
  // 1点にすっと尖る形にしている（切れ込みなし）
  momo_petal: `<svg viewBox="0 0 24 24" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" fill="currentColor">
    <g transform="rotate(0 12 12)"><path d="M12,12 C10.3,10 9,7.3 9.6,5 C10,3.3 11,2.2 12,2.2 C13,2.2 14,3.3 14.4,5 C15,7.3 13.7,10 12,12 Z"/></g>
    <g transform="rotate(72 12 12)"><path d="M12,12 C10.3,10 9,7.3 9.6,5 C10,3.3 11,2.2 12,2.2 C13,2.2 14,3.3 14.4,5 C15,7.3 13.7,10 12,12 Z"/></g>
    <g transform="rotate(144 12 12)"><path d="M12,12 C10.3,10 9,7.3 9.6,5 C10,3.3 11,2.2 12,2.2 C13,2.2 14,3.3 14.4,5 C15,7.3 13.7,10 12,12 Z"/></g>
    <g transform="rotate(216 12 12)"><path d="M12,12 C10.3,10 9,7.3 9.6,5 C10,3.3 11,2.2 12,2.2 C13,2.2 14,3.3 14.4,5 C15,7.3 13.7,10 12,12 Z"/></g>
    <g transform="rotate(288 12 12)"><path d="M12,12 C10.3,10 9,7.3 9.6,5 C10,3.3 11,2.2 12,2.2 C13,2.2 14,3.3 14.4,5 C15,7.3 13.7,10 12,12 Z"/></g>
    <circle cx="12" cy="12" r="1.6" fill="#ffd54f"/>
  </svg>`,
  // 新緑のもみじ：花びらではなく、ギザギザした1枚の葉っぱの形（茎付き）にして、
  // 梅・桃・桜の花びらとはっきり違う形にしている
  maple_leaf: `<svg viewBox="0 0 24 24" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" fill="currentColor">
    <path d="M12,2 C12.8,4 13.6,5.8 15,7 C16.6,6 18.3,5.4 20,5.2 C19,6.6 18,8 17.6,9.6 C19.1,10.2 20.6,11 22,12 C20.4,12.4 18.8,12.6 17.2,12.5 C17.9,14 18.8,15.4 20,16.6 C18.3,16.2 16.7,15.5 15.3,14.5 C15.2,16.3 15,18.1 14.4,19.8 C13.5,18.4 12.7,17 12,15.5 C11.3,17 10.5,18.4 9.6,19.8 C9,18.1 8.8,16.3 8.7,14.5 C7.3,15.5 5.7,16.2 4,16.6 C5.2,15.4 6.1,14 6.8,12.5 C5.2,12.6 3.6,12.4 2,12 C3.4,11 4.9,10.2 6.4,9.6 C6,8 5,6.6 4,5.2 C5.7,5.4 7.4,6 9,7 C10.4,5.8 11.2,4 12,2 Z"/>
    <line x1="12" y1="15.5" x2="12" y2="22" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
  </svg>`,
  // しずく：丸みのある水滴の形。左上に小さな白い反射（ハイライト）を付けて、
  // つるっとした光沢のある、かわいらしい見た目にしている
  shizuku_drop: `<svg viewBox="0 0 24 24" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
    <path d="M12,2 C12,2 18,11.2 18,15.5 C18,19.09 15.31,22 12,22 C8.69,22 6,19.09 6,15.5 C6,11.2 12,2 12,2 Z" fill="currentColor"/>
    <ellipse cx="9.3" cy="13.3" rx="1.3" ry="1.9" fill="#ffffff" opacity="0.85" transform="rotate(-25 9.3 13.3)"/>
  </svg>`,
  // 花火：中心に小さな空白を残し、そこから10本の光が外向きに伸びる「爆発」のような形にしている。
  // 中心から光がびっしり詰まった花の形にならないよう、線を中心から離れた位置から始めている
  hanabi_burst: `<svg viewBox="0 0 24 24" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linecap="round">
    <g transform="rotate(0 12 12)"><line x1="12" y1="9" x2="12" y2="1.8"/><circle cx="12" cy="1.8" r="0.55"/></g>
    <g transform="rotate(36 12 12)"><line x1="12" y1="9" x2="12" y2="1.8"/><circle cx="12" cy="1.8" r="0.55"/></g>
    <g transform="rotate(72 12 12)"><line x1="12" y1="9" x2="12" y2="1.8"/><circle cx="12" cy="1.8" r="0.55"/></g>
    <g transform="rotate(108 12 12)"><line x1="12" y1="9" x2="12" y2="1.8"/><circle cx="12" cy="1.8" r="0.55"/></g>
    <g transform="rotate(144 12 12)"><line x1="12" y1="9" x2="12" y2="1.8"/><circle cx="12" cy="1.8" r="0.55"/></g>
    <g transform="rotate(180 12 12)"><line x1="12" y1="9" x2="12" y2="1.8"/><circle cx="12" cy="1.8" r="0.55"/></g>
    <g transform="rotate(216 12 12)"><line x1="12" y1="9" x2="12" y2="1.8"/><circle cx="12" cy="1.8" r="0.55"/></g>
    <g transform="rotate(252 12 12)"><line x1="12" y1="9" x2="12" y2="1.8"/><circle cx="12" cy="1.8" r="0.55"/></g>
    <g transform="rotate(288 12 12)"><line x1="12" y1="9" x2="12" y2="1.8"/><circle cx="12" cy="1.8" r="0.55"/></g>
    <g transform="rotate(324 12 12)"><line x1="12" y1="9" x2="12" y2="1.8"/><circle cx="12" cy="1.8" r="0.55"/></g>
    <circle cx="12" cy="12" r="0.9" fill="#ffffff" opacity="0.95"/>
  </svg>`,
  // クリスマス用の星：5つの角を持つ星形。色はcurrentColorなので、shapeSetで指定した色（金色）になる
  xmas_star: `<svg viewBox="0 0 24 24" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" fill="currentColor">
    <path d="M12 2 L14.59 8.36 L21.51 8.82 L16.06 13.64 L17.77 20.41 L12 16.69 L6.23 20.41 L7.94 13.64 L2.49 8.82 L9.41 8.36 Z"/>
  </svg>`,
  // サンタ・そりの絵は見本と見た目が合わなかったため取りやめ、星と雪の結晶だけにした（上のpreset参照）
  // 七夕用の「四角い光の星」：縦横に伸びた4つの角を持つ、キラキラした光の粒のような形
  sparkle_star: `<svg viewBox="0 0 24 24" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" fill="currentColor">
    <path d="M12 1 C12.6 7.3 13.7 9.8 23 12 C13.7 14.2 12.6 16.7 12 23 C11.4 16.7 10.3 14.2 1 12 C10.3 9.8 11.4 7.3 12 1 Z"/>
  </svg>`,
  // 七夕用の流れ星：右下に星の頭、左上に向かってだんだん薄くなる尾を引かせた形
  // （斜め下に移動する流れ星に合わせて、頭を右下・尾を左上にしている）
  shooting_star: `<svg viewBox="0 0 48 24" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
    <path d="M2 3 L40 16" stroke="currentColor" stroke-width="3" stroke-linecap="round" opacity="0.15"/>
    <path d="M12 5 L40 16" stroke="currentColor" stroke-width="3" stroke-linecap="round" opacity="0.3"/>
    <path d="M22 7.7 L40 16" stroke="currentColor" stroke-width="3" stroke-linecap="round" opacity="0.55"/>
    <g transform="translate(40,16)" fill="currentColor">
      <path d="M0 -6.5 L1.7 -1.7 L6.5 0 L1.7 1.7 L0 6.5 L-1.7 1.7 L-6.5 0 L-1.7 -1.7 Z"/>
    </g>
  </svg>`,
  // お月見用の「光の粒」：中心がはっきり明るく、まわりがぼんやりにじむ、小さな光の玉の形
  hikari_tama: `<svg viewBox="0 0 24 24" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" fill="currentColor">
    <circle cx="12" cy="12" r="11" opacity="0.18"/>
    <circle cx="12" cy="12" r="7" opacity="0.45"/>
    <circle cx="12" cy="12" r="3.2" opacity="0.95"/>
  </svg>`,
  // お月見用の「薄い雲」：横に長い、もこもこした雲の形。半透明にして、夜空の背景にうっすら見えるようにする
  usugumo: `<svg viewBox="0 0 48 24" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" fill="currentColor">
    <ellipse cx="14" cy="16" rx="12" ry="6"/>
    <ellipse cx="26" cy="12" rx="14" ry="7"/>
    <ellipse cx="38" cy="16" rx="10" ry="5.5"/>
  </svg>`,
  // 赤とんぼ：細長い体と、半透明の4枚の羽根を持つ形
  // 赤とんぼ：上から見た形ではなく、横から見て飛んでいるイメージ。
  // 頭を左に、長い尾（胴体）を右に伸ばし、羽根は体の上で重なって見える横向きの形にしている。
  // 羽根は体の色（赤）を使わず、透け感のある白っぽい灰色にして対比をつけている
  akatonbo: `<svg viewBox="0 0 40 20" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
    <g fill="#dce7ee" opacity="0.75" stroke="#8ea3b0" stroke-width="0.4">
      <ellipse cx="18" cy="3.4" rx="12.5" ry="2.1" transform="rotate(-9 18 3.4)"/>
      <ellipse cx="14.5" cy="6.1" rx="10" ry="1.8" transform="rotate(-5 14.5 6.1)"/>
    </g>
    <g fill="currentColor">
      <circle cx="5" cy="9.3" r="1.8"/>
      <ellipse cx="8.6" cy="9.6" rx="2" ry="2.4"/>
      <path d="M10.8 8.3 C 19 7.1, 29 7.4, 38 9 C 29 10.6, 19 10.9, 10.8 10.9 Z"/>
    </g>
  </svg>`,
};

// 演出用のCSS（降ってくる・浮かび上がる・横に流れる・ポンと出て消える、の4種類の動き）を、
// まだ入れていなければページに追加する。何度呼んでも1回しか追加されない
function injectBanmenEffectStyles() {
  if (document.getElementById('banmen-effect-styles')) return;
  const style = document.createElement('style');
  style.id = 'banmen-effect-styles';
  style.textContent = `
    .event-banner {
      text-align: center; font-size: 0.9rem; font-weight: bold;
      padding: 7px 10px; background: #fff3cd; color: #7a5c00;
      margin: 6px 10px 0;
    }
    .banmen-effect-layer { position: fixed; inset: 0; pointer-events: none; z-index: 5; overflow: hidden; }
    .banmen-effect-layer span { position: absolute; will-change: transform, opacity; animation-timing-function: linear; animation-iteration-count: infinite; }
    .banmen-effect-layer span.motion-fall  { top: -10vh; animation-name: banmen-fx-fall; }
    .banmen-effect-layer span.motion-float { top: 100vh; animation-name: banmen-fx-float; }
    .banmen-effect-layer span.motion-drift { animation-name: banmen-fx-drift; }
    /* sweep_s：そりのように、左から右へ、S字を描きながら飛んでいく動き（ease-in-outで滑らかに） */
    .banmen-effect-layer span.motion-sweep_s { animation-name: banmen-fx-sweep-s; animation-timing-function: ease-in-out; }
    /* shoot_diag：流れ星のように、揺れずに画面を斜め一直線に流れていく動き。
       絵（shooting_star）自体がすでに斜めに尾を引く形になっているので、
       その向きに合わせた斜めの直線でtranslateさせるだけで、尾も動きに沿って見える */
    .banmen-effect-layer span.motion-shoot_diag { top: 0; left: 0; animation-name: banmen-fx-shoot-diag; animation-timing-function: linear; }
    .banmen-effect-layer span.motion-pop   { animation-name: banmen-fx-pop; animation-timing-function: ease-in-out; }
    .banmen-effect-layer span.motion-blink { animation-name: banmen-fx-blink; animation-timing-function: ease-in-out; }
    /* flutter：桜の花びらのように、左右にひらひら揺れながら落ちる動き。
       左右の折り返し地点でも速度が落ちて止まって見えないよう、
       動きの刻み（keyframe）を細かくし、timing-functionはlinearのままにしている */
    .banmen-effect-layer span.motion-flutter { top: -10vh; animation-name: banmen-fx-flutter; }
    /* fall_drop：しずくのように、回転せず・少し斜めに・速めに落ちる動き。
       透明度は1枚ずつランダムに決めた値（--dropOpacity）のまま、落ちている間ずっと一定にしている */
    .banmen-effect-layer span.motion-fall_drop { top: -10vh; animation-name: banmen-fx-fall-drop; }
    @keyframes banmen-fx-fall-drop { 0% { transform: translate(0,0); opacity: var(--dropOpacity, 0.55); } 100% { transform: translate(var(--drift,80px), 115vh); opacity: var(--dropOpacity, 0.55); } }
    /* drift_spin：七夕の黄色い星のように、横にゆっくり漂いながら、同時にゆっくり回転する動き
       （driftと違い、1周の間に360度ちょうど回り切るようにしている） */
    .banmen-effect-layer span.motion-drift_spin { animation-name: banmen-fx-drift-spin; }
    @keyframes banmen-fx-drift-spin { 0% { transform: translate(-10vw, 0) rotate(0deg); opacity: 0.9; } 100% { transform: translate(110vw, var(--bob,12px)) rotate(360deg); opacity: 0.85; } }
    /* drift_blink：お月見の金色の光のように、ゆっくり漂いながら、同時に明るさがゆっくり上下する（明滅する）動き */
    .banmen-effect-layer span.motion-drift_blink { animation-name: banmen-fx-drift-blink; }
    @keyframes banmen-fx-drift-blink {
      0%   { transform: translate(-10vw, 0) scale(0.7); opacity: 0.2; }
      15%  { opacity: 0.9; }
      30%  { transform: translate(18vw, var(--bob,10px)) scale(1); opacity: 0.25; }
      45%  { opacity: 0.95; }
      60%  { transform: translate(55vw, calc(var(--bob,10px) * -1)) scale(0.8); opacity: 0.2; }
      75%  { opacity: 0.9; }
      100% { transform: translate(110vw, var(--bob,10px)) scale(1); opacity: 0.25; }
    }
    /* drift_fade：お月見の薄い雲のように、横にゆっくり流れるだけで、透明度（--dropOpacity）はずっと一定にしておく */
    .banmen-effect-layer span.motion-drift_fade { animation-name: banmen-fx-drift-fade; }
    @keyframes banmen-fx-drift-fade { 0% { transform: translate(-15vw, 0); opacity: var(--dropOpacity, 0.4); } 100% { transform: translate(115vw, var(--bob,0px)); opacity: var(--dropOpacity, 0.4); } }
    /* flit：赤とんぼのように、出てきた場所の近くで、左右・上下にジグザグに飛び回ってから元の位置に戻る動き
       （毎回スタート地点に戻ってくるので、ずっとループしても不自然に飛ばない） */
    .banmen-effect-layer span.motion-flit { animation-name: banmen-fx-flit; animation-timing-function: ease-in-out; }
    @keyframes banmen-fx-flit {
      0%   { transform: translate(0,0) rotate(0deg); }
      20%  { transform: translate(22vw, -7vh) rotate(8deg); }
      40%  { transform: translate(40vw, 5vh) rotate(-6deg); }
      60%  { transform: translate(24vw, 13vh) rotate(10deg); }
      80%  { transform: translate(6vw, 4vh) rotate(-8deg); }
      100% { transform: translate(0,0) rotate(0deg); }
    }
    @keyframes banmen-fx-fall  { 0% { transform: translate(0,0) rotate(0deg); opacity: 0.9; } 100% { transform: translate(var(--drift,30px), 115vh) rotate(360deg); opacity: 0.85; } }
    @keyframes banmen-fx-float { 0% { transform: translate(0,0) rotate(0deg); opacity: 0.9; } 100% { transform: translate(var(--drift,30px), -115vh) rotate(-360deg); opacity: 0.85; } }
    @keyframes banmen-fx-flutter {
      0%    { transform: translate(0, 0) rotate(-15deg); opacity: 0.9; }
      12.5% { transform: translate(calc(var(--sway, 30px) * 0.71), 14vh) rotate(6deg); }
      25%   { transform: translate(var(--sway, 30px), 29vh) rotate(27deg); }
      37.5% { transform: translate(calc(var(--sway, 30px) * 0.71), 43vh) rotate(48deg); }
      50%   { transform: translate(0, 58vh) rotate(69deg); opacity: 0.88; }
      62.5% { transform: translate(calc(var(--sway, 30px) * -0.71), 72vh) rotate(90deg); }
      75%   { transform: translate(calc(var(--sway, 30px) * -1), 86vh) rotate(111deg); }
      87.5% { transform: translate(calc(var(--sway, 30px) * -0.71), 101vh) rotate(132deg); }
      100%  { transform: translate(var(--drift, 15px), 115vh) rotate(150deg); opacity: 0.85; }
    }
    @keyframes banmen-fx-drift { 0% { transform: translate(-10vw, 0); opacity: 0.9; } 100% { transform: translate(110vw, var(--bob,12px)); opacity: 0.85; } }
    /* サンタのそりのように、左から右へ、上下にS字を描きながら進む動き */
    @keyframes banmen-fx-sweep-s {
      0%   { transform: translate(-15vw, 0vh)   rotate(-6deg); opacity: 0.95; }
      25%  { transform: translate(15vw, -12vh)  rotate(4deg); }
      50%  { transform: translate(50vw, 0vh)    rotate(-4deg); }
      75%  { transform: translate(85vw, 12vh)   rotate(4deg); }
      100% { transform: translate(115vw, 0vh)   rotate(-6deg); opacity: 0.95; }
    }
    /* shoot_diag：絵の尾の向き（右下に頭、左上に尾）と同じ傾きで、左上から右下へ一直線に動かす */
    @keyframes banmen-fx-shoot-diag {
      0%   { transform: translate(-20vw, 15vh); opacity: 0; }
      6%   { opacity: 0.95; }
      94%  { opacity: 0.95; }
      100% { transform: translate(120vw, 63vh); opacity: 0; }
    }
    @keyframes banmen-fx-pop   { 0%, 100% { transform: scale(0); opacity: 0; } 50% { transform: scale(1); opacity: 1; } }
    @keyframes banmen-fx-blink { 0%, 100% { opacity: 0.15; transform: scale(0.85); } 50% { opacity: 1; transform: scale(1.1); } }
    /* flash-color：花火のように、白い閃光から色が付いていくように見せる動き。
       banmen-fx-blink（明るさ・大きさ）と同時に、filter（明るさ・彩度・光彩）も一緒に動かしている */
    .banmen-effect-layer span.motion-blink.flash-color {
      animation-name: banmen-fx-blink, banmen-fx-flashcolor;
      animation-timing-function: ease-in-out, ease-in-out;
    }
    @keyframes banmen-fx-flashcolor {
      0%, 100% {
        filter: brightness(2.6) saturate(0.15)
          drop-shadow(0 0 2px var(--glow, transparent)) drop-shadow(0 0 5px var(--glow, transparent));
      }
      50% {
        filter: brightness(1) saturate(1)
          drop-shadow(0 0 1px var(--glow, transparent)) drop-shadow(0 0 2.5px var(--glow, transparent));
      }
    }
    /* launchTrail：花火が開く前に、下から白い点（打ち上げの光）が上に上がっていく演出。
       外側のspan（motion-launch-container）は場所決めの箱で、その中に
       「上がっていく点（.fx-trail）」と「実際の花火の絵（.fx-burst）」の2つを重ねて入れている。
       点が上がりきる（26%）→すぐ消える（30%）→ほぼ同時に花火が開く（32%でピーク）、という
       順番になるよう、.fx-burstは今までのbanmen-fx-blink／banmen-fx-popを使い回さず、
       このタイミング専用のbanmen-fx-launch-burstを新しく用意して、点が消えた直後に
       パッと光るように合わせている（元のblink/popは開くタイミングが真ん中＝50%だったため、
       点が消える瞬間とずれて見えていた） */
    .banmen-effect-layer span.motion-launch-container { position: absolute; }
    .banmen-effect-layer span.motion-launch-container .fx-trail {
      position: absolute; left: 50%; bottom: 0; width: 0.3rem; height: 0.3rem;
      margin-left: -0.15rem; border-radius: 50%; background: #fff;
      box-shadow: 0 0 4px #fff, 0 0 9px rgba(255,255,255,0.9);
      opacity: 0; animation-iteration-count: infinite; animation-timing-function: linear;
      animation-name: banmen-fx-trail-rise;
    }
    .banmen-effect-layer span.motion-launch-container .fx-burst {
      position: absolute; inset: 0; width: 100%; height: 100%; display: block;
      animation-iteration-count: infinite;
      animation-name: banmen-fx-launch-burst; animation-timing-function: ease-out;
    }
    .banmen-effect-layer span.motion-launch-container .fx-burst.flash-color {
      animation-name: banmen-fx-launch-burst, banmen-fx-launch-flashcolor;
      animation-timing-function: ease-out, ease-in-out;
    }
    @keyframes banmen-fx-trail-rise {
      0%   { opacity: 0; transform: translateY(var(--rise, 60vh)); }
      3%   { opacity: 1; }
      60%  { opacity: 1; transform: translateY(0); }
      64%  { opacity: 0; transform: translateY(0); }
      100% { opacity: 0; transform: translateY(0); }
    }
    /* 点が消える（64%）直後の66%で花火が一気に開き、その後ゆっくり消えて、
       次に点が上がってくる（次サイクルの0%）まではずっと消えたまま（97%〜100%）。
       点がゆっくり上がるよう、上がる時間（0%〜64%）を長めに取っている */
    @keyframes banmen-fx-launch-burst {
      0%, 62%   { opacity: 0; transform: scale(0.3); }
      66%       { opacity: 1; transform: scale(1.15); }
      75%       { opacity: 0.9; transform: scale(1); }
      88%       { opacity: 0.25; transform: scale(0.9); }
      97%, 100% { opacity: 0; transform: scale(0.3); }
    }
    /* 花火（点滅）だけで使う、白い閃光から色が付いていく効果。
       開くタイミング（62%〜70%あたり）に合わせて、白い閃光→色、の順になるようにしている */
    @keyframes banmen-fx-launch-flashcolor {
      0%, 62% {
        filter: brightness(2.6) saturate(0.15)
          drop-shadow(0 0 2px var(--glow, transparent)) drop-shadow(0 0 5px var(--glow, transparent));
      }
      70% {
        filter: brightness(1) saturate(1)
          drop-shadow(0 0 1px var(--glow, transparent)) drop-shadow(0 0 2.5px var(--glow, transparent));
      }
      97%, 100% {
        filter: brightness(2.6) saturate(0.15)
          drop-shadow(0 0 2px var(--glow, transparent)) drop-shadow(0 0 5px var(--glow, transparent));
      }
    }
    /* 確定ボタンを押したときに一度だけ舞う紙吹雪（盤面のみで使用） */
    .confetti-burst-layer { position: fixed; inset: 0; pointer-events: none; z-index: 600; overflow: hidden; }
    .confetti-burst-layer span { position: absolute; top: -5vh; opacity: 0.95; animation-name: confetti-burst-fall; animation-timing-function: ease-in; animation-fill-mode: forwards; }
    @keyframes confetti-burst-fall { 0% { transform: translate(0,0) rotate(0deg); opacity: 1; } 100% { transform: translate(var(--drift,30px), 105vh) rotate(540deg); opacity: 0; } }
  `;
  document.head.appendChild(style);
}

// 画面にお楽しみ演出（雪・桜吹雪・豆まき・花火・ひな祭り・鯉のぼりなど）を1テーマ分追加する
function startBanmenEffect(themeKey) {
  const preset = getBanmenPreset(themeKey);
  if (!preset || !((preset.emoji && preset.emoji.length > 0) || preset.shape || (preset.shapeSet && preset.shapeSet.length > 0) || preset.image)) return;
  injectBanmenEffectStyles();
  const layer = document.createElement('div');
  layer.className = 'banmen-effect-layer';
  // 動きによって、数・速さ・大きさを変えている
  // fall/float：画面を流れるので、しっかり見えるように数多め
  // drift：横に流れる（鯉のぼりなど）
  // blink：花火や星空のように、その場で点滅する
  // pop：その場でポンと出て消える（控えめ）
  let count, duration;
  if (preset.motion === 'pop') { count = 7; duration = () => 4 + Math.random() * 4; }
  else if (preset.motion === 'blink') { count = 12; duration = () => 1.4 + Math.random() * 1.8; }
  else if (preset.motion === 'drift') { count = 10; duration = () => 9 + Math.random() * 8; }
  // sweep_s：そりのイラストのように、画面には1つだけ出して、消えたら次が出るようにする
  else if (preset.motion === 'sweep_s') { count = 1; duration = () => 11 + Math.random() * 6; }
  // shoot_diag：流れ星のように、画面には1つだけ出して、すっと斜めに一直線に流れて消える（そりより速め）
  else if (preset.motion === 'shoot_diag') { count = 1; duration = () => 5 + Math.random() * 4; }
  else if (preset.motion === 'flutter') { count = 16; duration = () => 8 + Math.random() * 6; }
  // fall_drop：しずくのように、桜（flutter）より速めに、量は少なめにする
  else if (preset.motion === 'fall_drop') { count = 9; duration = () => 3 + Math.random() * 2; }
  // drift_spin：七夕の黄色い星のように、ゆっくり漂いながら回転するので、数は少なめ・時間は長め（ゆっくり）
  else if (preset.motion === 'drift_spin') { count = 5; duration = () => 16 + Math.random() * 10; }
  // drift_blink：お月見の金色の光のように、ゆっくり漂いながら明滅する
  else if (preset.motion === 'drift_blink') { count = 9; duration = () => 10 + Math.random() * 8; }
  // drift_fade：お月見の薄い雲のように、とてもゆっくり・少なめに横へ流す
  else if (preset.motion === 'drift_fade') { count = 4; duration = () => 26 + Math.random() * 14; }
  // flit：赤とんぼのように、出てきた場所の近くで元気に飛び回る（速め・少なめ）
  else if (preset.motion === 'flit') { count = 6; duration = () => 6 + Math.random() * 4; }
  else { count = 18; duration = () => 7 + Math.random() * 6; } // fall / float
  // countMultiplierを指定しているテーマは、量を増減させる（例：桜は1.5倍）
  if (preset.countMultiplier) count = Math.round(count * preset.countMultiplier);
  // durationMultiplierを指定しているテーマは、動きの速さを変える（例：花火はゆっくり目にする）
  if (preset.durationMultiplier) {
    const baseDuration = duration;
    duration = () => baseDuration() * preset.durationMultiplier;
  }
  // preset.image（イラスト画像）のテーマは、絵文字と違って1つ1つが大きく目立つので、
  // どの動き方を選んでいても「画面に1つだけ」にする。また、毎回同じ場所に出て
  // 単調にならないよう、1回出終わるたび（アニメーションが1周するたび）に
  // 出てくる場所を引き直す（下のrespawnColorの仕組みをそのまま使う）
  // imageCountを指定しているテーマ（例：小さくした赤とんぼを複数飛ばす）は、その数だけ出す
  if (preset.image) count = preset.imageCount || 1;
  const useRespawn = !!preset.respawnColor || !!preset.image;

  // shapeSet：星・サンタクロース・トナカイのように、絵の種類そのものを1枚ずつランダムに
  // 選びたいテーマで使う（colorSetが「色」を選ぶのに対し、shapeSetは「絵と色の組み合わせ」を選ぶ）
  const hasShapeSet = !!(preset.shapeSet && preset.shapeSet.length > 0);
  // preset.image：自分で描いたSVGではなく、画像ファイル（PNGなど）をそのまま使いたいテーマで指定する
  const hasShape = hasShapeSet || !!(preset.shape && BANMEN_SHAPE_SVGS[preset.shape]) || !!preset.image;
  // launchTrail：花火が開く前に、下から白い点が上がっていく演出を使うテーマかどうか
  const useLaunch = hasShape && !!preset.launchTrail;

  for (let i = 0; i < count; i++) {
    const span = document.createElement('span');
    span.className = useLaunch ? 'motion-launch-container' : ('motion-' + preset.motion + (preset.flashColor ? ' flash-color' : ''));
    const dur = duration();
    const delay = Math.random() * dur; // マイナスの遅延で、最初から途中まで動いている状態にする
    // sizeRangeを指定しているテーマは、大きさの範囲を変える（例：花火はもっと大きいものも混ぜる）
    const sizeMin = preset.sizeRange ? preset.sizeRange[0] : 0.7;
    const sizeMax = preset.sizeRange ? preset.sizeRange[1] : 1.5;
    // extraSmallRange・smallRatioを指定しているテーマは、大きい方(sizeRange)はそのままに、
    // 小さい方の絵をもっと多めに混ぜる（例：12月の星と雪で、大きさの差をもっとはっきりさせたい時）
    let size;
    if (preset.extraSmallRange && Math.random() < (preset.smallRatio != null ? preset.smallRatio : 0.5)) {
      const [esMin, esMax] = preset.extraSmallRange;
      size = esMin + Math.random() * (esMax - esMin);
    } else {
      size = sizeMin + Math.random() * (sizeMax - sizeMin);
    }
    // drift・sweep_s（横に流れる動き）は、CSSのアニメーション自体が画面の端から端まで動くので、
    // leftは0にしておく（ランダムにすると、画面の途中から出てくるように見えてしまう）
    span.style.left = (preset.motion === 'drift' || preset.motion === 'drift_spin' || preset.motion === 'drift_blink' || preset.motion === 'drift_fade' || preset.motion === 'sweep_s' || preset.motion === 'shoot_diag') ? '0vw' : ((Math.random() * 100) + 'vw');
    let topVh = null;
    if (preset.motion === 'drift' || preset.motion === 'drift_spin' || preset.motion === 'drift_blink' || preset.motion === 'drift_fade' || preset.motion === 'flit' || preset.motion === 'pop' || preset.motion === 'blink' || preset.motion === 'sweep_s') {
      // sweep_sは上下にS字で揺れるので、上下の余白を広めに取って、画面の端で絵が切れないようにする
      topVh = (preset.motion === 'sweep_s') ? (15 + Math.random() * 50) : (Math.random() * 90);
      span.style.top = topVh + 'vh';
    }
    // shapeSetがあるテーマは、絵と色の組み合わせを1枚ずつランダムに選ぶ
    let shapeKey = preset.shape;
    let shapeSetColor = null, shapeSetGlow = null;
    if (hasShapeSet) {
      const shapePick = preset.shapeSet[Math.floor(Math.random() * preset.shapeSet.length)];
      shapeKey = shapePick.shape;
      shapeSetColor = shapePick.color || null;
      shapeSetGlow = shapePick.glow || null;
    }
    let burstEl = null, trailEl = null;
    if (useLaunch) {
      // 箱（span）の中に、上がっていく白い点（.fx-trail）と、実際の花火の絵（.fx-burst）を入れる
      span.innerHTML = `<span class="fx-trail"></span><span class="fx-burst${preset.flashColor ? ' flash-color' : ''}">${BANMEN_SHAPE_SVGS[shapeKey]}</span>`;
      span.style.display = 'block';
      span.style.width = size + 'rem';
      span.style.height = size + 'rem';
      burstEl = span.querySelector('.fx-burst');
      trailEl = span.querySelector('.fx-trail');
      trailEl.style.setProperty('--rise', (100 - (topVh || 0) + 8) + 'vh');
    } else if (hasShape) {
      // preset.imageがある場合は、画像ファイル（PNGなど）をそのまま表示する。
      // それ以外は、自分で描いた絵（SVG）を使うテーマ：絵文字の文字ではなく、絵そのものを埋め込む
      if (preset.image) {
        // flipX：絵が元々向いている方向と、動く向きが逆の場合に、左右反転して見た目を合わせる
        const flipStyle = preset.flipX ? 'transform:scaleX(-1);' : '';
        span.innerHTML = `<img src="${preset.image}" alt="" draggable="false" style="width:100%;height:100%;object-fit:contain;display:block;${flipStyle}">`;
      } else {
        span.innerHTML = BANMEN_SHAPE_SVGS[shapeKey];
      }
      span.style.display = 'inline-block';
      // shapeAspect：そりのように横長の絵は、高さに対して幅を何倍にするかを指定できる（省略時は正方形）
      span.style.width = (size * (preset.shapeAspect || 1)) + 'rem';
      span.style.height = size + 'rem';
    } else {
      span.textContent = preset.emoji[Math.floor(Math.random() * preset.emoji.length)];
      span.style.fontSize = size + 'rem';
    }
    if (useLaunch) {
      burstEl.style.animationDuration = dur + 's';
      burstEl.style.animationDelay = '-' + delay + 's';
      trailEl.style.animationDuration = dur + 's';
      trailEl.style.animationDelay = '-' + delay + 's';
    } else {
      span.style.animationDuration = dur + 's';
      span.style.animationDelay = '-' + delay + 's';
    }
    // driftRangeを指定しているテーマは、横に流れる幅をその範囲にする（例：しずくは、片方向に
    // 寄せて「少し斜めに降る」ように見せる。指定がなければ、これまで通り左右ランダム）
    if (preset.driftRange) {
      const [driftMin, driftMax] = preset.driftRange;
      span.style.setProperty('--drift', (driftMin + Math.random() * (driftMax - driftMin)) + 'px');
    } else {
      span.style.setProperty('--drift', (Math.random() * 80 - 40) + 'px');
    }
    // bobRangeを指定しているテーマは、上下に流れる幅をその範囲にする（例：七夕の漂う星は、
    // 通常の鯉のぼりより大きく上下させて「斜め方向にも漂う」ように見せる）
    if (preset.bobRange) {
      const [bobMin, bobMax] = preset.bobRange;
      span.style.setProperty('--bob', (bobMin + Math.random() * (bobMax - bobMin)) + 'px');
    } else {
      span.style.setProperty('--bob', (Math.random() * 24 - 12) + 'px');
    }
    // flutter（ひらひら）用：左右に揺れる幅をランダムにして、1枚ずつ違う揺れ方にする
    span.style.setProperty('--sway', (20 + Math.random() * 30) + 'px');
    // opacityRangeを指定しているテーマは、1枚ずつ透明度をその範囲でランダムに決め、
    // 落ちている間ずっとその透明度のままにする（例：しずくを半透明にして、文字の読みやすさを妨げない）
    if (preset.opacityRange) {
      const [opMin, opMax] = preset.opacityRange;
      span.style.setProperty('--dropOpacity', opMin + Math.random() * (opMax - opMin));
    }
    // 雪など、色をはっきり見せたいテーマは、文字（またはSVGの絵）の色を指定する。
    // colorSetがある場合（例：紅梅・白梅の半々）は、1枚ずつランダムにどちらかの色を選ぶ
    let particleColor = preset.color;
    let particleGlow = preset.glow;
    if (preset.colorSet && preset.colorSet.length > 0) {
      const pick = preset.colorSet[Math.floor(Math.random() * preset.colorSet.length)];
      particleColor = pick.color;
      particleGlow = pick.glow;
    }
    // shapeSetのテーマは、絵ごとに決まった色（例：星は金色、サンタ・トナカイはそれぞれの光彩の色）を使う
    if (hasShapeSet) {
      particleColor = shapeSetColor;
      particleGlow = shapeSetGlow;
    }
    if (particleColor) span.style.color = particleColor;
    if (preset.flashColor) {
      // 白い閃光から色が付いていく動き（CSSのbanmen-fx-flashcolorアニメーション）を使うテーマは、
      // 光彩の色をCSS変数で渡すだけにして、filterそのものはアニメーション側に任せる
      span.style.setProperty('--glow', particleGlow || 'transparent');
    } else if (particleGlow) {
      if (hasShape) {
        // SVGの絵は文字ではないのでtext-shadowは効かない。filter（drop-shadow）で
        // 周りに光彩を付け、薄い色の背景（実際の盤面など）でも見えやすくする
        span.style.filter = `drop-shadow(0 0 1px ${particleGlow}) drop-shadow(0 0 2.5px ${particleGlow})`;
      } else {
        // ぼかしの光彩だけだと、薄い色の背景では見えにくくなるため、
        // はっきりした色の縁取りを四方に付けて、どんな背景でも読めるようにする
        span.style.textShadow =
          `1px 1px 1px ${particleGlow}, -1px -1px 1px ${particleGlow}, ` +
          `1px -1px 1px ${particleGlow}, -1px 1px 1px ${particleGlow}, ` +
          `0 0 6px ${particleGlow}, 0 0 10px ${particleGlow}`;
      }
    }
    // 🌸などの絵文字そのものは、色付きの絵なのでcolor（文字色）では薄くできない。
    // filterを指定して、見た目を明るく・淡くしている（SVGの絵では使わない）
    if (preset.filter) span.style.filter = preset.filter;
    // respawnColor：花火のように、同じものがずっと同じ場所・同じ色で光り続けると不自然なので、
    // 1回光るたびに場所・色・大きさを引き直し、毎回違う場所に違う色の花火が上がるようにする
    if (useRespawn) {
      const primaryAnimName = useLaunch ? 'banmen-fx-launch-burst' : ('banmen-fx-' + preset.motion);
      const listenEl = useLaunch ? burstEl : span;
      listenEl.addEventListener('animationiteration', (e) => {
        if (e.animationName !== primaryAnimName) return;
        span.style.left = (preset.motion === 'drift' || preset.motion === 'sweep_s') ? '0vw' : ((Math.random() * 100) + 'vw');
        let newTopVh = null;
        if (preset.motion === 'drift' || preset.motion === 'pop' || preset.motion === 'blink' || preset.motion === 'sweep_s') {
          newTopVh = (preset.motion === 'sweep_s') ? (15 + Math.random() * 50) : (Math.random() * 90);
          span.style.top = newTopVh + 'vh';
        }
        if (useLaunch) {
          trailEl.style.setProperty('--rise', (100 - (newTopVh || 0) + 8) + 'vh');
        }
        let newSize;
        if (preset.extraSmallRange && Math.random() < (preset.smallRatio != null ? preset.smallRatio : 0.5)) {
          const [esMin2, esMax2] = preset.extraSmallRange;
          newSize = esMin2 + Math.random() * (esMax2 - esMin2);
        } else {
          newSize = sizeMin + Math.random() * (sizeMax - sizeMin);
        }
        if (hasShape) {
          span.style.width = (newSize * (preset.shapeAspect || 1)) + 'rem';
          span.style.height = newSize + 'rem';
        } else {
          span.style.fontSize = newSize + 'rem';
        }
        // shapeSetのテーマ（星・サンタ・トナカイなど）は、絵そのものも1回ごとに引き直す
        if (hasShapeSet) {
          const shapePick = preset.shapeSet[Math.floor(Math.random() * preset.shapeSet.length)];
          const burstTarget = useLaunch ? burstEl : span;
          burstTarget.innerHTML = BANMEN_SHAPE_SVGS[shapePick.shape];
          span.style.filter = '';
          if (shapePick.color) {
            span.style.color = shapePick.color;
          } else {
            span.style.color = '';
          }
          if (shapePick.glow) {
            span.style.filter = `drop-shadow(0 0 1px ${shapePick.glow}) drop-shadow(0 0 2.5px ${shapePick.glow})`;
          }
        } else if (preset.colorSet && preset.colorSet.length > 0) {
          const pick = preset.colorSet[Math.floor(Math.random() * preset.colorSet.length)];
          span.style.color = pick.color;
          if (preset.flashColor) {
            span.style.setProperty('--glow', pick.glow || 'transparent');
          } else if (hasShape && pick.glow) {
            span.style.filter = `drop-shadow(0 0 1px ${pick.glow}) drop-shadow(0 0 2.5px ${pick.glow})`;
          }
        }
      });
    }
    layer.appendChild(span);
  }
  document.body.appendChild(layer);

  // combineWith：このテーマと一緒に、別のテーマも自動的に出したい場合に使う
  // （例：クリスマスの星点滅と、サンタのそりを1つのテーマとしてまとめて出す）
  if (preset.combineWith && preset.combineWith.length > 0) {
    preset.combineWith.forEach(subKey => startBanmenEffect(subKey));
  }
}

// 今出ている演出（雪・桜吹雪など）とお知らせメッセージを消す（日付・月を切り替えたときに、
// 次のloadAndApplyBanmenEventsを呼ぶ前に使う）
function clearBanmenEffects(bannerElId) {
  document.querySelectorAll('.banmen-effect-layer').forEach(el => el.remove());
  // 演出に合わせて暗くしていた背景も、元の色に戻す
  document.body.style.backgroundColor = '';
  if (bannerElId) {
    const banner = document.getElementById(bannerElId);
    if (banner) { banner.textContent = ''; banner.style.display = 'none'; }
  }
}

// shift_banmen_event（盤面の演出設定で登録したもの）を読み込み、画面に表示する。
// bannerElId：お知らせメッセージを表示する要素のid（画面ごとに用意しておく）
// refDate：どの日に合わせて演出を選ぶか（省略時は実際の「今日」）。
// 盤面・業務シフトでは、今見ている日付（画面に表示している日）に合わせるため、必ず指定する
async function loadAndApplyBanmenEvents(bannerElId, refDate) {
  try {
    await loadCustomBanmenThemes();
    const { data, error } = await sb.from('shift_banmen_event').select('*').eq('enabled', true);
    if (error || !data || data.length === 0) return;
    const baseDate = (refDate instanceof Date && !isNaN(refDate)) ? refDate : new Date();
    const val = (baseDate.getMonth() + 1) * 100 + baseDate.getDate();
    const active = data.filter(r => {
      const sVal = r.month_start * 100 + r.day_start;
      const eVal = r.month_end * 100 + r.day_end;
      // 年をまたぐ期間（例：12/25〜1/3）にも対応
      return sVal <= eVal ? (val >= sVal && val <= eVal) : (val >= sVal || val <= eVal);
    });
    if (active.length === 0) return;

    injectBanmenEffectStyles();
    // お知らせメッセージの帯は表示しない（演出のみ使う）。bannerElIdが渡されても非表示のままにする。
    if (bannerElId) {
      const banner = document.getElementById(bannerElId);
      if (banner) { banner.textContent = ''; banner.style.display = 'none'; }
    }

    const themeKeys = [...new Set(active.map(r => r.theme_key).filter(t => t && t !== 'none'))];
    themeKeys.forEach(t => startBanmenEffect(t));

    // 背景色：演出設定画面でこのイベントに背景色を指定している場合だけ、その色を使う。
    // 指定していなければ、テーマ側に元々の暗い背景（花火・12月など）があっても使わず、盤面本来の色のままにする
    // （チェックを外したときに「指定なし」とはっきりわかるようにするため）
    const bgRow = active.find(r => r.bg_color);
    document.body.style.backgroundColor = bgRow ? bgRow.bg_color : '';
  } catch (e) {
    console.error('盤面の演出の読み込みに失敗しました', e);
  }
}
