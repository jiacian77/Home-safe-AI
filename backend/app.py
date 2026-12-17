import base64
import json
import os
import requests
from flask import Flask, jsonify, request
from flask_cors import CORS

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 8 * 1024 * 1024
CORS(app, resources={r"/api/*": {"origins": os.getenv("ALLOWED_ORIGINS", "https://jiacian77.github.io,http://localhost:8000").split(",")}})
KEY = os.getenv("GEMINI_API_KEY")
MODEL = os.getenv("GEMINI_MODEL", "gemini-2.0-flash")

def system_prompt(mode):
    focus = "長輩居家防跌：地面防滑、照明、扶手、門檻、雜物與電線動線" if mode == "home" else "宿舍或辦公人體工學：螢幕高度、腰部支撐、檯燈方向、桌面與延長線安全"
    return "你是台灣資深職能治療師，請做" + focus + "的初步視覺篩檢。這不是醫療診斷，只能根據照片可見內容回答，不可假裝知道看不到的尺寸、照度、摩擦係數或穩固度。請只輸出 JSON，格式：{\"title\":\"評估標題\",\"score\":50,\"risk_level\":\"中風險\",\"summary\":\"摘要\",\"hazards\":[{\"name\":\"風險\",\"reason\":\"原因\",\"priority\":\"優先\"}],\"zero_cost_tips\":[\"建議\"],\"recommended_aids\":[\"輔具\"],\"limitations\":\"限制\"}。各陣列最多4項。"

def call_gemini(parts, instruction):
    if not KEY:
        raise RuntimeError("GEMINI_API_KEY is not configured")
    url = "https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent"
    response = requests.post(url, params={"key": KEY}, json={"systemInstruction": {"parts": [{"text": instruction}]}, "contents": [{"role": "user", "parts": parts}], "generationConfig": {"temperature": 0.2, "responseMimeType": "application/json"}}, timeout=45)
    response.raise_for_status()
    return response.json()["candidates"][0]["content"]["parts"][0]["text"]

def parse_json(text):
    text = text.strip().replace("```json", "").replace("```", "").strip()
    return json.loads(text[text.find("{"):text.rfind("}") + 1])

@app.get("/api/health")
def health():
    return jsonify({"ok": True, "configured": bool(KEY), "model": MODEL})

@app.post("/api/analyze")
def analyze():
    image = request.files.get("image")
    mode = request.form.get("mode", "desk")
    if mode not in {"desk", "home"}:
        return jsonify({"error": "mode must be desk or home"}), 400
    if not image or not image.mimetype.startswith("image/"):
        return jsonify({"error": "請上傳圖片檔案"}), 400
    try:
        parts = [{"inline_data": {"mime_type": image.mimetype, "data": base64.b64encode(image.read()).decode("ascii")}}, {"text": "請分析這張環境照片並回傳指定 JSON。"}]
        result = parse_json(call_gemini(parts, system_prompt(mode)))
        score = max(0, min(100, int(result.get("score", 50))))
        result["score"] = score
        result["risk_level"] = result.get("risk_level") or ("低風險" if score >= 80 else "中風險" if score >= 60 else "高風險")
        result["hazards"] = result.get("hazards", [])[:4]
        result["zero_cost_tips"] = result.get("zero_cost_tips", [])[:4]
        result["recommended_aids"] = result.get("recommended_aids", [])[:4]
        return jsonify(result)
    except requests.HTTPError as exc:
        return jsonify({"error": "Gemini API 呼叫失敗", "detail": exc.response.text[:500]}), 502
    except Exception as exc:
        return jsonify({"error": str(exc)}), 502

@app.post("/api/chat")
def chat():
    body = request.get_json(silent=True) or {}
    question = str(body.get("question", "")).strip()
    if not question:
        return jsonify({"error": "question is required"}), 400
    try:
        payload = json.dumps({"question": question, "analysis": body.get("analysis", {})}, ensure_ascii=False)
        answer = parse_json(call_gemini([{ "text": payload }], system_prompt(body.get("mode", "desk")) + " 延伸問答只輸出 JSON：{\"answer\":\"繁體中文回答\"}" )).get("answer", "請諮詢專業人員。")
        return jsonify({"answer": answer})
    except Exception as exc:
        return jsonify({"error": str(exc)}), 502

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5000")))
