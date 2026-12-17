# 安居 AI HomeSafe AI 展示網站

這是一個可直接用瀏覽器開啟的安居 AI 展示網站，包含前端展示頁與可部署的 Flask + Gemini Vision 後端。專題以職能治療（OT）與物理治療（PT）跨專業觀點，進行居家環境、動作安全與人體工學的初步篩檢。網站包含：

- 長輩居家防跌／宿舍辦公人體工學雙模式
- 照片拖曳、選擇與本機預覽
- 0–100 安全評分、風險清單與改善前後示範
- 零成本與低成本改善建議
- 延伸追問的 AI 顧問互動區
- 負責任 AI、醫療倫理與隱私提醒

## 開啟方式

直接雙擊 `index.html` 即可預覽。若要用本機伺服器展示，可以在此資料夾執行：

```bash
python3 -m http.server 8000
```

再開啟 `http://localhost:8000`。

## 部署真正 Gemini API 版本

後端位於 `backend/`，提供：

- `POST /api/analyze`：上傳圖片與 `mode=desk` 或 `mode=home`
- `POST /api/chat`：根據本次分析進行延伸問答
- `GET /api/health`：檢查服務與金鑰是否已設定

請在 Render 建立 Web Service，設定：

```text
Build Command: pip install -r backend/requirements.txt
Start Command: gunicorn --chdir backend app:app
```

再於 Render 的 Environment Variables 設定 `GEMINI_API_KEY`。API 金鑰不要放在 GitHub Pages 的前端程式碼中。部署完成後，將 `app.js` 的 `API_BASE_URL` 改成 Render 服務網址，再提交到 GitHub。

目前若 Render 尚未部署或暫時無法連線，前端會自動回到展示模式。

## 交件前需要補上的內容

1. 將報告中的 GitHub Pages 網址替換成正式網址。
2. 使用自己的 Before / After 環境照片測試，將真實分數與截圖放入報告。
3. 若有部署 Flask 後端，再於 Demo 影片中實際展示一次 API 分析流程。
