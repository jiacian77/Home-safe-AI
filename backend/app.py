import base64
import json
import os
from typing import Any

import requests
from flask import Flask, jsonify, request
from flask_cors import CORS


app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 8 * 1024 * 1024

# Limit CORS to the public site when configured. During local development, the
# default allows the local static server and the GitHub Pages site.
allowed_origins = os.getenv(
    "ALLOWED_ORIGINS",
    "https://jiacian77.github.io,http://localhost:8000,http://127.0.0.1:8000",
)
CORS(app, resources={r"/api/*": {"origins": [origin.strip() for origin in allowed_origins.split(",")]}})

GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.0-flash")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")


def _mode_prompt(mode: str) -> str:
    if mode == "auto":
        return "你是台灣職能治療師與物理治療師組成的居家安全跨專業顧問。請先從照片判斷主要場景：若是走廊、浴室、玄關、臥室、樓梯或其他通行／居家空間，使用長輩居家防跌觀點；若是書桌、電腦、辦公桌或工作站，使用宿舍／辦公人體工學觀點。若無法確定，請選擇較保守的居家環境觀點，並在 limitations 說明。"
    if mode == "home":
        return """
你是台灣職能治療師與物理治療師組成的居家安全跨專業顧問。請以職能治療的日常活動／環境調整觀點，加上物理治療的動作安全、平衡與肌肉骨骼負荷觀點，針對長輩居家防跌進行「初步視覺篩檢」，關注浴室、走廊、玄關、臥室的地面防滑、照明、扶手、門檻、雜物與電線動線。
"""
    return """
你是台灣職能治療師與物理治療師組成的人體工學跨專業顧問。請以職能治療的工作活動與環境調整觀點，加上物理治療的姿勢、動作與肌肉骨骼負荷觀點，針對宿舍或辦公工作站進行「初步視覺篩檢」，關注螢幕高度、座椅腰部支撐、檯燈是否位於慣用手對側、桌面整潔與延長線安全。
"""


def _system_instruction(mode: str) -> str:
    return f"""
{_mode_prompt(mode)}
這不是醫療診斷。只能根據照片中可觀察的線索回答，不要假裝知道照片看不到的尺寸、摩擦係數、照度或家具穩固度。所有建議要溫和、具體、台灣在地化，並優先提供零成本調整，再提供低成本輔具。

請只輸出 JSON，不要 Markdown，不要額外說明。JSON 必須符合以下結構：
{{
  "title": "本次評估標題",
  "detected_mode": "home"或"desk",
  "score": 0到100的整數,
  "risk_level": "高風險"或"中風險"或"低風險",
  "summary": "一句話摘要",
  "hazards": [{{"name":"風險名稱","reason":"影像依據與可能影響","priority":"優先"或"建議"}}],
  "habit_insights": [{{"label":"可觀察的可能使用習慣","evidence":"照片中可見的證據與需要向本人確認的事項","confidence":"低信心"}}],
  "zero_cost_tips": ["零成本建議"],
  "recommended_aids": ["低成本輔具或改善方式"],
  "limitations": "一段限制與專業轉介提醒"
}}
habit_insights 最多 3 項，只能描述照片中的可觀察線索與可能使用方式，confidence 必須為「低信心」；禁止推測人格、性格、疾病、收入、身分或其他敏感特徵。
hazards 最多 4 項；zero_cost_tips 與 recommended_aids 各最多 4 項。若照片資訊不足，請降低信心並在 limitations 說明。
"""


def _extract_json(text: str) -> dict[str, Any]:
    text = text.strip()
    if text.startswith("```"):
        text = text.strip("`")
        if text.startswith("json"):
            text = text[4:].strip()
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("Gemini did not return a JSON object")
    value = json.loads(text[start : end + 1])
    if not isinstance(value, dict):
        raise ValueError("Gemini response is not an object")
    return value


def _normalise_result(result: dict[str, Any], mode: str) -> dict[str, Any]:
    score = max(0, min(100, int(result.get("score", 50))))
    level = result.get("risk_level")
    if level not in {"高風險", "中風險", "低風險"}:
        level = "低風險" if score >= 80 else "中風險" if score >= 60 else "高風險"
    hazards = result.get("hazards") if isinstance(result.get("hazards"), list) else []
    hazards = [item for item in hazards if isinstance(item, dict)][:4]
    habit_insights = result.get("habit_insights") if isinstance(result.get("habit_insights"), list) else []
    habit_insights = [{"label": str(item.get("label") or "可能的使用方式"), "evidence": str(item.get("evidence") or "請直接詢問使用者以確認實際習慣。"), "confidence": "低信心"} for item in habit_insights if isinstance(item, dict)][:3]
    return {
        "title": result.get("title") or ("長輩居家防跌初步評估" if mode in {"home", "auto"} else "宿舍書桌初步評估"),
        "detected_mode": result.get("detected_mode") if result.get("detected_mode") in {"home", "desk"} else ("home" if mode in {"home", "auto"} else "desk"),
        "score": score,
        "risk_level": level,
        "summary": result.get("summary") or "請依照下方風險清單逐項確認。",
        "hazards": hazards,
        "habit_insights": habit_insights,
        "zero_cost_tips": [str(item) for item in result.get("zero_cost_tips", [])[:4]],
        "recommended_aids": [str(item) for item in result.get("recommended_aids", [])[:4]],
        "limitations": result.get("limitations") or "單張照片只能做初步篩檢，不能取代專業現場評估。",
    }


def _gemini_request(parts: list[dict[str, Any]], system_instruction: str) -> str:
    if not GEMINI_API_KEY:
        raise RuntimeError("GEMINI_API_KEY is not configured on the server")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent"
    response = requests.post(
        url,
        params={"key": GEMINI_API_KEY},
        json={
            "systemInstruction": {"parts": [{"text": system_instruction}]},
            "contents": [{"role": "user", "parts": parts}],
            "generationConfig": {"temperature": 0.2, "responseMimeType": "application/json"},
        },
        timeout=45,
    )
    response.raise_for_status()
    payload = response.json()
    return payload["candidates"][0]["content"]["parts"][0]["text"]


@app.get("/api/health")
def health():
    return jsonify({"ok": True, "model": GEMINI_MODEL, "configured": bool(GEMINI_API_KEY)})


@app.post("/api/analyze")
def analyze():
    image = request.files.get("image")
    mode = request.form.get("mode", "auto")
    if mode not in {"auto", "desk", "home"}:
        return jsonify({"error": "mode must be auto, desk or home"}), 400
    if not image or not image.mimetype.startswith("image/"):
        return jsonify({"error": "請上傳 JPG、PNG 或其他圖片檔案"}), 400
    try:
        encoded = base64.b64encode(image.read()).decode("ascii")
        prompt = "請分析這張環境照片，依照系統規格回傳結構化 JSON。"
        raw = _gemini_request(
            [
                {"inline_data": {"mime_type": image.mimetype, "data": encoded}},
                {"text": prompt},
            ],
            _system_instruction(mode),
        )
        return jsonify(_normalise_result(_extract_json(raw), mode))
    except requests.HTTPError as exc:
        detail = exc.response.text[:500] if exc.response is not None else str(exc)
        return jsonify({"error": "Gemini API 呼叫失敗", "detail": detail}), 502
    except (KeyError, ValueError, RuntimeError) as exc:
        return jsonify({"error": str(exc)}), 502
    except Exception:
        app.logger.exception("Unexpected analysis failure")
        return jsonify({"error": "分析服務暫時無法使用，請稍後再試"}), 500


@app.post("/api/chat")
def chat():
    body = request.get_json(silent=True) or {}
    question = str(body.get("question", "")).strip()
    mode = body.get("mode", "auto")
    if mode not in {"auto", "desk", "home"}:
        mode = "auto"
    analysis = body.get("analysis") or {}
    if not question:
        return jsonify({"error": "question is required"}), 400
    try:
        raw = _gemini_request(
            [{"text": json.dumps({"question": question, "analysis": analysis}, ensure_ascii=False)}],
            _system_instruction(mode)
            + "\n這次是延伸問答。請只輸出 JSON：{\"answer\":\"給使用者的繁體中文回答\"}。",
        )
        answer = _extract_json(raw).get("answer")
        return jsonify({"answer": answer or "請依照片中可觀察的風險逐項改善，必要時諮詢專業人員。"})
    except Exception as exc:
        return jsonify({"error": str(exc)}), 502


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5000")))
