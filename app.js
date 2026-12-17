const modeButtons = document.querySelectorAll('.mode-button');
const uploadZone = document.getElementById('uploadZone');
const photoInput = document.getElementById('photoInput');
const choosePhoto = document.getElementById('choosePhoto');
const analyzeButton = document.getElementById('analyzeButton');
const resetButton = document.getElementById('resetButton');
const resultTitle = document.getElementById('resultTitle');
const riskBadge = document.getElementById('riskBadge');
const scoreValue = document.getElementById('scoreValue');
const scoreMessage = document.getElementById('scoreMessage');
const riskList = document.getElementById('riskList');
const uploadTitle = document.getElementById('uploadTitle');
const uploadHint = document.getElementById('uploadHint');
const questionInput = document.getElementById('questionInput');
const askButton = document.getElementById('askButton');
const chatReplies = document.getElementById('chatReplies');

let currentMode = 'desk';
let photoUrl = null;
let analyzed = false;
let selectedFile = null;
let currentAnalysis = null;

// Set this to your Render URL after deploying the backend. Until then the
// website automatically keeps using the local exhibition/demo result.
const API_BASE_URL = window.HOMESAFE_API_URL || 'https://homesafe-ai-api.onrender.com';

const datasets = {
  desk: {
    title: '宿舍書桌初步評估',
    prompt: '或點擊選擇一張書桌、工作站照片',
    sampleScore: 52,
    improvedScore: 84,
    risk: '中風險',
    message: '空間有幾個可快速改善的風險點',
    risks: [
      ['螢幕高度偏低', '長時間低頭可能增加頸肩負擔，建議先墊高螢幕。', '優先'],
      ['檯燈位於慣用手側', '書寫時容易產生手部陰影，可能影響閱讀與姿勢。', '建議'],
      ['桌下電線未固定', '垂落線材可能進入腳部活動區，增加勾纏與絆倒風險。', '建議']
    ]
  },
  home: {
    title: '長輩居家防跌初步評估',
    prompt: '或點擊選擇浴室、走廊或玄關照片',
    sampleScore: 48,
    improvedScore: 79,
    risk: '高風險',
    message: '建議先處理地面與動線，再評估支撐設備',
    risks: [
      ['地面缺乏明確防滑措施', '浴室或入口處若有水氣，可能增加滑倒風險。', '優先'],
      ['常用物品放置偏低', '需要彎腰取物，對平衡或下肢肌力較弱者較不友善。', '建議'],
      ['缺少穩固支撐點', '起身與轉位時可能缺少可依靠的支撐，應由專業人員評估。', '建議']
    ]
  }
};

function renderRisks(items) {
  riskList.innerHTML = items.map((risk, index) => {
    const name = Array.isArray(risk) ? risk[0] : risk.name;
    const reason = Array.isArray(risk) ? risk[1] : risk.reason;
    const priority = Array.isArray(risk) ? risk[2] : (risk.priority || '建議');
    return `<div class="risk-item"><span class="risk-index">${index + 1}</span><div><h4>${name}</h4><p>${reason}</p></div><span class="risk-level ${priority === '建議' || priority === '已改善' ? 'good' : ''}">${priority}</span></div>`;
  }).join('');
}

function setResult(score, isImproved = false) {
  const data = datasets[currentMode];
  scoreValue.textContent = score;
  resultTitle.textContent = data.title;
  scoreMessage.textContent = isImproved ? '完成示範改善後，主要風險已下降' : data.message;
  riskBadge.textContent = isImproved ? '低風險' : data.risk;
  riskBadge.className = `result-badge ${isImproved || score >= 80 ? 'low' : score < 60 ? 'high' : ''}`;
  renderRisks(isImproved ? data.risks.map((risk, i) => i === 0 ? [risk[0], '主要項目已改善，請持續維持。', '已改善'] : risk) : data.risks);
}

function setWaitingResult() {
  const data = datasets[currentMode];
  scoreValue.textContent = '—';
  resultTitle.textContent = '等待照片';
  riskBadge.textContent = '尚未分析';
  riskBadge.className = 'result-badge';
  scoreMessage.textContent = '請先選擇一張環境照片，分析結果會顯示在這裡。';
  riskList.innerHTML = '<div class="empty-result">選擇照片後，這裡會顯示 AI 辨識到的風險項目。</div>';
}

function renderMode() {
  const data = datasets[currentMode];
  uploadHint.textContent = data.prompt;
  if (analyzed) {
    setResult(data.improvedScore, true);
  } else {
    setWaitingResult();
  }
}

modeButtons.forEach(button => button.addEventListener('click', () => {
  modeButtons.forEach(item => { item.classList.remove('active'); item.setAttribute('aria-selected', 'false'); });
  button.classList.add('active');
  button.setAttribute('aria-selected', 'true');
  currentMode = button.dataset.mode;
  analyzed = false;
  renderMode();
}));

function openPicker(event) {
  if (event) event.stopPropagation();
  photoInput.click();
}

choosePhoto.addEventListener('click', openPicker);
uploadZone.addEventListener('click', openPicker);
uploadZone.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') openPicker(event); });
photoInput.addEventListener('change', event => handlePhoto(event.target.files[0]));

['dragenter', 'dragover'].forEach(name => uploadZone.addEventListener(name, event => { event.preventDefault(); uploadZone.classList.add('dragging'); }));
['dragleave', 'drop'].forEach(name => uploadZone.addEventListener(name, event => { event.preventDefault(); uploadZone.classList.remove('dragging'); }));
uploadZone.addEventListener('drop', event => handlePhoto(event.dataTransfer.files[0]));

function handlePhoto(file) {
  if (!file || !file.type.startsWith('image/')) return;
  selectedFile = file;
  analyzed = false;
  currentAnalysis = null;
  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = URL.createObjectURL(file);
  uploadZone.classList.add('has-photo');
  uploadZone.querySelectorAll('.upload-preview,.upload-overlay').forEach(item => item.remove());
  const preview = document.createElement('img');
  preview.className = 'upload-preview';
  preview.src = photoUrl;
  preview.alt = '已選擇的環境照片';
  const overlay = document.createElement('div');
  overlay.className = 'upload-overlay';
  overlay.innerHTML = '<strong>照片已準備好</strong><small>按下右側「開始分析」查看示範結果</small>';
  uploadZone.append(preview, overlay);
  uploadTitle.textContent = '照片已載入';
  uploadHint.textContent = file.name;
  analyzeButton.disabled = false;
  analyzeButton.innerHTML = '開始分析 <span>✦</span>';
  setWaitingResult();
}

analyzeButton.addEventListener('click', () => {
  analyzeButton.disabled = true;
  analyzeButton.innerHTML = '正在分析影像 <span>…</span>';
  if (selectedFile) {
    analyzeWithApi(selectedFile).finally(() => {
      analyzeButton.disabled = false;
      analyzeButton.innerHTML = analyzed ? '已完成分析 <span>✓</span>' : '開始分析 <span>✦</span>';
    });
    return;
  }
  setTimeout(() => {
    analyzed = true;
    setResult(datasets[currentMode].improvedScore, true);
    analyzeButton.disabled = false;
    analyzeButton.innerHTML = '已完成示範分析 <span>✓</span>';
  }, 850);
});

async function analyzeWithApi(file) {
  const formData = new FormData();
  formData.append('image', file);
  formData.append('mode', currentMode);
  try {
    const response = await fetch(`${API_BASE_URL}/api/analyze`, { method: 'POST', body: formData });
    if (!response.ok) throw new Error('API response was not OK');
    const result = await response.json();
    if (result.error) throw new Error(result.error);
    currentAnalysis = result;
    analyzed = true;
    scoreValue.textContent = result.score;
    resultTitle.textContent = result.title;
    scoreMessage.textContent = result.summary;
    riskBadge.textContent = result.risk_level;
    riskBadge.className = `result-badge ${result.score >= 80 ? 'low' : result.score < 60 ? 'high' : ''}`;
    renderRisks(result.hazards || []);
  } catch (error) {
    // Keep the poster-demo usable if Render is sleeping, unavailable, or not
    // configured yet. No image is sent anywhere in this fallback path.
    currentAnalysis = null;
    analyzed = true;
    setResult(datasets[currentMode].improvedScore, true);
    scoreMessage.textContent = '目前使用展示模式；後端未連線，以下為示範結果';
  }
}

resetButton.addEventListener('click', () => {
  analyzed = false;
  currentAnalysis = null;
  selectedFile = null;
  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = null;
  uploadZone.classList.remove('has-photo');
  uploadZone.querySelectorAll('.upload-preview,.upload-overlay').forEach(item => item.remove());
  uploadTitle.textContent = '拖曳照片到這裡';
  uploadHint.textContent = datasets[currentMode].prompt;
  photoInput.value = '';
  analyzeButton.innerHTML = '開始分析 <span>✦</span>';
  analyzeButton.disabled = true;
  setWaitingResult();
});

const cannedReplies = [
  ['租屋', '如果不能鑽牆，可以先使用免鑽孔的防滑貼條、獨立式扶手或可移動置物架；吸盤式扶手不適合所有牆面，正式安裝前仍應確認承重與穩固度。'],
  ['預算', '預算有限時，先處理「容易造成立即絆倒或滑倒」的項目，再處理姿勢舒適度。書本墊高螢幕、整理線材與調整檯燈位置都可以先零成本完成。'],
  ['其他', '本次示範結果之外，建議再確認夜間照明、常用物品是否需要彎腰取用，以及走道是否被延長線或雜物占用。']
];

function replyTo(question) {
  const q = question.trim();
  if (!q) return;
  if (currentAnalysis) {
    askApi(q).catch(() => replyWithCanned(q));
    return;
  }
  replyWithCanned(q);
}

function replyWithCanned(q) {
  const match = cannedReplies.find(item => q.includes(item[0]));
  const reply = match ? match[1] : '我會先建議你從最常使用、最容易發生滑倒或絆倒的區域開始拍攝。若要做精確尺寸或輔具選擇，請再請職能治療師或物理治療師現場評估。';
  chatReplies.innerHTML = `<div class="reply-bubble"><b>安居 AI 顧問</b><br />${reply}</div>`;
  questionInput.value = '';
}

async function askApi(question) {
  const response = await fetch(`${API_BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, mode: currentMode, analysis: currentAnalysis })
  });
  if (!response.ok) throw new Error('API response was not OK');
  const result = await response.json();
  if (result.error) throw new Error(result.error);
  const bubble = document.createElement('div');
  bubble.className = 'reply-bubble';
  const title = document.createElement('b');
  title.textContent = '安居 AI 顧問';
  bubble.append(title, document.createElement('br'), document.createTextNode(result.answer || '請再換個方式提問。'));
  chatReplies.replaceChildren(bubble);
  questionInput.value = '';
}

askButton.addEventListener('click', () => replyTo(questionInput.value));
questionInput.addEventListener('keydown', event => { if (event.key === 'Enter') replyTo(questionInput.value); });
document.querySelectorAll('.quick-asks button').forEach(button => button.addEventListener('click', () => { questionInput.value = button.dataset.question; replyTo(questionInput.value); }));

renderMode();
