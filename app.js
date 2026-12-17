const modeButtons = document.querySelectorAll('.mode-button');
const uploadZone = document.getElementById('uploadZone');
const photoInput = document.getElementById('photoInput');
const choosePhoto = document.getElementById('choosePhoto');
const analyzeButton = document.getElementById('analyzeButton');
const resetButton = document.getElementById('resetButton');
// The offline-demo button is optional. Keep the real API flow working even if an older cached HTML page does not contain that button.
const demoButton = document.getElementById('demoButton') || { hidden: true, addEventListener() {} };
const resultTitle = document.getElementById('resultTitle');
const riskBadge = document.getElementById('riskBadge');
const scoreValue = document.getElementById('scoreValue');
const scoreMessage = document.getElementById('scoreMessage');
const riskList = document.getElementById('riskList');
const analysisSourceNote = document.getElementById('analysisSourceNote');
const habitInsight = document.getElementById('habitInsight');
const habitList = document.getElementById('habitList');
const uploadTitle = document.getElementById('uploadTitle');
const uploadHint = document.getElementById('uploadHint');
const questionInput = document.getElementById('questionInput');
const askButton = document.getElementById('askButton');
const chatReplies = document.getElementById('chatReplies');

let currentMode = 'auto';
let photoUrl = null;
let analyzed = false;
let selectedFile = null;
let currentAnalysis = null;
let lastApiError = null;

// Set this to your Render URL after deploying the backend. Until then the
// website automatically keeps using the local exhibition/demo result.
const API_BASE_URL = window.HOMESAFE_API_URL || 'https://homesafe-ai-api.onrender.com';

const datasets = {
  auto: {
    title: '智慧環境初步評估',
    prompt: '或點擊選擇浴室、走廊、玄關或書桌照片',
    message: '系統會依照片中的場景線索選擇較合適的評估觀點',
    risks: []
  },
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
    const reason = Array.isArray(risk) ? risk[1] : risk.evidence || risk.reason;
    const priority = Array.isArray(risk) ? risk[2] : (risk.priority || '建議');
    if (Array.isArray(risk)) return `<div class="risk-item"><span class="risk-index">${index + 1}</span><div><h4>${escapeHtml(name)}</h4><p>${escapeHtml(reason)}</p></div><span class="risk-level ${priority === '建議' || priority === '已改善' ? 'good' : ''}">${escapeHtml(priority)}</span></div>`;
    return `<div class="risk-item risk-item-detailed">
      <span class="risk-index">${index + 1}</span>
      <div class="risk-detail-body">
        <div class="risk-detail-title"><h4>${escapeHtml(name)}</h4><span class="risk-level ${priority === '建議' ? 'good' : ''}">${escapeHtml(priority)}</span></div>
        <p><b>位置：</b>${escapeHtml(risk.location || '未能確認')}</p>
        <p><b>看到：</b>${escapeHtml(reason || '照片資訊不足')}</p>
        <p><b>為什麼：</b>${escapeHtml(risk.why_it_matters || '需要現場確認')}</p>
        <p class="risk-action"><b>現在可做：</b>${escapeHtml(risk.action_now || '請補拍更清楚的照片')}</p>
        <p class="risk-verify"><b>仍需確認：</b>${escapeHtml(risk.verify || '實際尺寸與穩固度')}</p>
      </div>
      <span class="risk-confidence">${escapeHtml(risk.confidence || '低信心')}</span>
    </div>`;
  }).join('');
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  }[character]));
}

function renderHabitInsights(items) {
  const insights = Array.isArray(items) ? items.filter(item => item && (item.label || item.evidence)).slice(0, 3) : [];
  if (!insights.length) {
    habitInsight.hidden = true;
    habitList.replaceChildren();
    return;
  }
  habitInsight.hidden = false;
  habitList.innerHTML = insights.map(item => `
    <div class="habit-item">
      <span class="habit-item-mark">⌁</span>
      <div><h4>${escapeHtml(item.label || '可能的使用方式')}</h4><p>${escapeHtml(item.evidence || '請直接詢問使用者以確認實際習慣。')}</p></div>
      <span>低信心</span>
    </div>`).join('');
}

function defaultHabitInsights(mode) {
  if (mode === 'home') return [
    { label: '可能需要頻繁使用這個動線', evidence: '畫面呈現居家通行或轉位空間；實際使用頻率仍需由本人確認。' },
    { label: '可能需要留意夜間照明', evidence: '居家動線的使用時段與照明需求仍應直接詢問本人確認。' }
  ];
  if (mode === 'desk') return [
    { label: '可能長時間使用工作站', evidence: '畫面呈現桌面、螢幕或工作區；實際使用時間與工作內容需由本人確認。' },
    { label: '可能需要同時取用多項物品', evidence: '只能描述照片中的物品分布，不能據此判定個性或整潔程度。' }
  ];
  return [
    { label: '照片呈現一個日常生活空間', evidence: '可見線索不足以確認實際使用頻率、習慣或個人特質，請直接詢問使用者。' }
  ];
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

function displayAnalysis(result) {
  currentAnalysis = result;
  analyzed = true;
  scoreValue.textContent = result.score;
  resultTitle.textContent = result.title;
  scoreMessage.textContent = result.summary;
  analysisSourceNote.textContent = result.limitations || '';
  riskBadge.textContent = result.risk_level;
  riskBadge.className = `result-badge ${result.score >= 80 ? 'low' : result.score < 60 ? 'high' : ''}`;
  renderRisks(result.hazards || []);
  renderHabitInsights((result.habit_insights && result.habit_insights.length)
    ? result.habit_insights
    : defaultHabitInsights(result.detected_mode || currentMode));
}

function describeApiError(error, status, payload) {
  const detail = payload?.detail || payload?.error || error?.message || '未知錯誤';
  if (!navigator.onLine) return '目前裝置沒有網路連線，無法連到 Render 後端。';
  if (status === 401 || status === 403 || /key|api.?key|permission|unauthor/i.test(detail)) return 'CGU AIR API 金鑰無效、權限不足或已過期，請確認 Render 的 CGU_API_KEY 設定。';
  if (status === 404 || /model|not found/i.test(detail)) return 'CGU AIR 模型不存在或目前 API 版本不支援，請確認 Render 的 CGU_MODEL 設定。';
  if (status === 429 || /quota|rate.?limit|resource exhausted/i.test(detail)) return 'CGU AIR 額度已用完或請求過於頻繁，請稍後再試或檢查 CGU AIR 額度。';
  if (status >= 500 || /failed to fetch|network|cors|gateway/i.test(detail)) return 'Render 後端無法正常回應，可能正在喚醒、部署失敗或 CORS 設定不符。請查看 Render Logs。';
  return `CGU AIR 分析失敗：${detail}`;
}

function showApiError(message) {
  currentAnalysis = null;
  analyzed = false;
  scoreValue.textContent = '—';
  resultTitle.textContent = 'CGU AIR 連線失敗';
  riskBadge.textContent = '未完成分析';
  riskBadge.className = 'result-badge high';
  scoreMessage.textContent = message;
  riskList.innerHTML = '<div class="empty-result">這不是照片分析結果。請先修正 API 連線，再重新分析。</div>';
  analysisSourceNote.textContent = `API 位址：${API_BASE_URL}`;
  renderHabitInsights([]);
  demoButton.hidden = false;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function imageStats(file) {
  return new Promise(resolve => {
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    image.onload = () => {
      const size = 96;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(image, 0, 0, size, size);
      const pixels = context.getImageData(0, 0, size, size).data;
      let luminance = 0;
      let saturation = 0;
      let darkPixels = 0;
      let brightPixels = 0;
      let edgeSum = 0;
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const index = (y * size + x) * 4;
          const red = pixels[index];
          const green = pixels[index + 1];
          const blue = pixels[index + 2];
          const max = Math.max(red, green, blue);
          const min = Math.min(red, green, blue);
          const light = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
          luminance += light;
          saturation += max ? (max - min) / max : 0;
          if (light < 0.22) darkPixels += 1;
          if (light > 0.82) brightPixels += 1;
          if (x > 0) {
            const previous = (y * size + x - 1) * 4;
            const previousLight = (0.2126 * pixels[previous] + 0.7152 * pixels[previous + 1] + 0.0722 * pixels[previous + 2]) / 255;
            edgeSum += Math.abs(light - previousLight);
          }
        }
      }
      URL.revokeObjectURL(objectUrl);
      const count = size * size;
      resolve({
        luminance: luminance / count,
        saturation: saturation / count,
        darkRatio: darkPixels / count,
        brightRatio: brightPixels / count,
        edgeDensity: edgeSum / (size * (size - 1)),
        aspectRatio: image.height / image.width
      });
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      const seed = (file.size + file.name.length * 97) % 1000;
      resolve({ luminance: 0.55 + (seed % 20) / 100, saturation: 0.25, darkRatio: 0.15, brightRatio: 0.3, edgeDensity: (seed % 18) / 100, aspectRatio: 1 });
    };
    image.src = objectUrl;
  });
}

function buildDemoAnalysis(stats) {
  const detectedMode = currentMode === 'auto'
    ? (stats.aspectRatio > 1.15 || stats.edgeDensity < 0.055 ? 'home' : 'desk')
    : currentMode;
  const data = datasets[detectedMode];
  const clutter = clamp(stats.edgeDensity * 3.2 + stats.saturation * 0.25, 0, 1);
  const darkness = clamp(stats.darkRatio * 1.8 + (0.48 - stats.luminance), 0, 1);
  const score = clamp(Math.round(92 - darkness * 35 - clutter * 22 - stats.saturation * 8), 35, 94);
  const riskLevel = score >= 80 ? '低風險' : score >= 60 ? '中風險' : '高風險';
  const darkRisk = detectedMode === 'home'
    ? ['照明與地面可見度', '照片整體偏暗，夜間或水氣環境仍需現場確認照明與防滑狀況。', '優先']
    : ['照明與螢幕視線', '照片整體偏暗，建議確認螢幕反光、閱讀照明與頸部姿勢。', '優先'];
  const clutterRisk = detectedMode === 'home'
    ? ['動線與雜物分布', '影像邊緣變化較多，請確認走道是否有雜物、門檻或電線造成絆倒風險。', '建議']
    : ['桌面與線材動線', '影像細節較複雜，請確認桌下電線、物品與腳部活動區是否互相干擾。', '建議'];
  const postureRisk = detectedMode === 'home'
    ? ['轉位與支撐點', '單張照片無法確認家具穩固度，起身、轉位與行走時請避免把不穩固物品當扶手。', '建議']
    : ['姿勢與肌肉骨骼負荷', '請從側面再確認螢幕高度、座椅腰靠與手腕是否維持自然位置。', '建議'];
  const hazards = [darkness > 0.28 ? darkRisk : postureRisk, clutter > 0.38 ? clutterRisk : postureRisk];
  if (stats.saturation > 0.48) hazards.push(detectedMode === 'home'
    ? ['可能的濕滑或反光區域', '照片中有明顯高彩度或反光區，請現場確認是否為積水、磁磚反光或其他滑倒線索。', '建議']
    : ['視覺干擾與反光', '畫面色彩或反光較強，請確認螢幕、檯燈與窗光是否造成閱讀或姿勢調整。', '建議']);
  return {
    title: currentMode === 'auto' ? '智慧環境初步評估' : data.title,
    score,
    risk_level: riskLevel,
    summary: `展示模式已依這張照片的亮度、色彩與影像細節產生初步結果（${score} 分）。請把它當作操作示範，不是醫療診斷。`,
    hazards: hazards.slice(0, 3).map((item, index) => ({
      name: item[0], location: index === 0 ? '照片整體或主要動線' : '照片中可見的相關區域', evidence: item[1],
      why_it_matters: '僅能作為初步篩檢線索，實際影響需現場確認。', action_now: item[1], priority: item[2], confidence: '低信心', verify: '請補拍近照並確認實際尺寸、照度與穩固度。'
    })),
    zero_cost_tips: detectedMode === 'home'
      ? ['開啟或補強主要動線照明', '將常用物品移到不必彎腰的位置', '清空走道並把電線固定在牆邊']
      : ['調整螢幕與視線高度', '將檯燈移至慣用手對側', '把線材固定在桌邊並離開腳部活動區'],
    detected_mode: detectedMode,
    habit_insights: detectedMode === 'home' ? [
      { label: '可能需要頻繁使用這個動線', evidence: '畫面呈現居家通行或轉位空間；實際使用頻率仍需由本人確認。', confidence: '低信心' },
      { label: stats.darkRatio > 0.22 ? '可能有夜間照明需求' : '可能偏好明亮動線', evidence: '根據照片明暗提出環境需求線索，不能代表個人偏好或性格。', confidence: '低信心' }
    ] : [
      { label: '可能長時間使用工作站', evidence: '畫面呈現桌面、螢幕或工作區；實際使用時間與工作內容需由本人確認。', confidence: '低信心' },
      { label: stats.edgeDensity > 0.08 ? '可能有多物品同時取用的需求' : '可能偏好保留清楚桌面', evidence: '只能描述照片中的物品分布，不能據此判定個性或整潔程度。', confidence: '低信心' }
    ],
    limitations: '這是後端暫時無法連線時的瀏覽器展示分析，只使用照片的基本影像特徵，不等同 CGU AIR 視覺理解或專業現場評估。'
  };
}

function setWaitingResult() {
  const data = datasets[currentMode];
  scoreValue.textContent = '—';
  resultTitle.textContent = '等待照片';
  riskBadge.textContent = '尚未分析';
  riskBadge.className = 'result-badge';
  scoreMessage.textContent = '請先選擇一張環境照片，分析結果會顯示在這裡。';
  riskList.innerHTML = '<div class="empty-result">選擇照片後，這裡會顯示 AI 辨識到的風險項目。</div>';
  analysisSourceNote.textContent = '';
  renderHabitInsights([]);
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
    const result = await response.json();
    if (!response.ok || result.error) {
      const error = new Error(result.error || `HTTP ${response.status}`);
      error.status = response.status;
      error.payload = result;
      throw error;
    }
    lastApiError = null;
    demoButton.hidden = true;
    displayAnalysis(result);
  } catch (error) {
    lastApiError = error;
    showApiError(describeApiError(error, error.status, error.payload));
  }
}

demoButton.addEventListener('click', async () => {
  if (!selectedFile) return;
  demoButton.hidden = true;
  displayAnalysis(buildDemoAnalysis(await imageStats(selectedFile)));
  analysisSourceNote.textContent = '離線展示模式：未使用 CGU AIR，只使用照片基本影像特徵，不能代表真正的視覺辨識。';
});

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
  demoButton.hidden = true;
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
