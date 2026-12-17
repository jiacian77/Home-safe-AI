import base64
import json
import os
from typing import Any

import requests
from flask import Flask, jsonify, request
from flask_cors import CORS

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 8 * 1024 * 1024
origins = os.getenv("ALLOWED_ORIGINS", "https://jiacian77.github.io,http://localhost:8000,http://127.0.0.1:8000")
CORS(app, resources={r"/api/*": {"origins": [x.strip() for x in origins.split(",")]}})
CGU_API_KEY = os.getenv("CGU_API_KEY")
CGU_BASE_URL = os.getenv("CGU_BASE_URL", "https://air.cgu.edu.tw/cgullmapi/v1").rstrip("/")
CGU_MODEL = os.getenv("CGU_MODEL", "gemma-4-26b-a4b-it")

PROMPT = """你是台灣職能治療師與物理治療師組成的居家安全顧問。只能根據照片可見證據回答，不是醫療診斷。先判斷居家動線或書桌工作站，再使用防跌或人體工學觀點。每項風險必須包含照片證據、位置、可能影響、立即處理與現場確認事項。禁止推測人格、性格、懶惰、細心、收入、身分或疾病。只輸出 JSON，不要 Markdown。格式：
{"title":"標題","detected_mode":"home 或 desk","score":0,"risk_level":"高風險/中風險/低風險","summary":"摘要","hazards":[{"name":"風險","location":"位置","evidence":"照片證據","why_it_matters":"影響","action_now":"立即處理","priority":"優先/建議","confidence":"高信心/中信心/低信心","verify":"確認事項"}],"habit_insights":[{"label":"可能使用方式","evidence":"照片線索","confidence":"低信心"}],"zero_cost_tips":[],"recommended_aids":[],"limitations":"限制"}"""

def extract_json(text: str) -> dict[str, Any]:
    text = text.strip()
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("CGU 沒有回傳 JSON")
    value = json.loads(text[start:end + 1])
    if not isinstance(value, dict):
        raise ValueError("CGU 回傳格式錯誤")
    return value

def normalise(value: dict[str, Any], mode: str) -> dict[str, Any]:
    try:
        score = max(0, min(100, int(value.get("score", 50))))
    except (TypeError, ValueError):
        score = 50
    level = value.get("risk_level") or ("低風險" if score >= 80 else "中風險" if score >= 60 else "高風險")
    hazards = value.get("hazards") if isinstance(value.get("hazards"), list) else []
    clean = []
    for item in hazards[:4]:
        if isinstance(item, dict):
            clean.append({
                "name": str(item.get("name") or "照片中暫未能確認的風險"),
                "location": str(item.get("location") or "照片無法確認"),
                "evidence": str(item.get("evidence") or "照片資訊不足"),
                "why_it_matters": str(item.get("why_it_matters") or "需要現場確認"),
                "action_now": str(item.get("action_now") or "請補拍清楚照片"),
                "priority": str(item.get("priority") or "建議"),
                "confidence": str(item.get("confidence") or "低信心"),
                "verify": str(item.get("verify") or "確認尺寸與穩固度"),
            })
    habits = value.get("habit_insights") if isinstance(value.get("habit_insights"), list) else []
    habits = [
        {"label": str(x.get("label") or "可能的使用方式"), "evidence": str(x.get("evidence") or "請詢問本人確認"), "confidence": "低信心"}
        for x in habits[:3] if isinstance(x, dict)
    ]
    detected = value.get("detected_mode") if value.get("detected_mode") in {"home", "desk"} else ("home" if mode == "home" else "desk")
    return {
        "title": value.get("title") or "CGU AI 環境初步評估",
        "detected_mode": detected,
        "score": score,
        "risk_level": level,
        "summary": value.get("summary") or "請依風險清單逐項確認。",
        "hazards": clean,
        "habit_insights": habits,
        "zero_cost_tips": [str(x) for x in (value.get("zero_cost_tips") or [])[:4]],
        "recommended_aids": [str(x) for x in (value.get("recommended_aids") or [])[:4]],
        "limitations": value.get("limitations") or "單張照片不能取代專業現場評估。",
    }

def cgu_request(image_b64: str | None, mime: str | None, text: str) -> str:
    if not CGU_API_KEY:
        raise RuntimeError("CGU_API_KEY 尚未設定")
    content = []
    if image_b64 and mime:
        content.append({"type": "image_url", "image_url": {"url": "data:" + mime + ";base64," + image_b64}})
    content.append({"type": "text", "text": text})
    response = requests.post(
        CGU_BASE_URL + "/chat/completions",
        headers={"Authorization": "Bearer " + CGU_API_KEY, "Content-Type": "application/json"},
        json={"model": CGU_MODEL, "messages": [{"role": "system", "content": PROMPT}, {"role": "user", "content": content}], "temperature": 0.2, "max_completion_tokens": 4096},
        timeout=90,
    )
    if not response.ok:
        app.logger.error("CGU request failed: %s %s", response.status_code, response.text[:1000])
        response.raise_for_status()
    choices = response.json().get("choices") or []
    content = choices[0].get("message", {}).get("content") if choices else None
    if not content:
        raise ValueError("CGU 沒有回傳可用內容")
    return content

@app.get("/api/health")
def health():
    return jsonify({"ok": True, "provider": "cgu", "model": CGU_MODEL, "configured": bool(CGU_API_KEY)})

@app.post("/api/analyze")
def analyze():
    image = request.files.get("image")
    mode = request.form.get("mode", "auto")
    if mode not in {"auto", "desk", "home"}:
        return jsonify({"error": "mode must be auto, desk or home"}), 400
    if not image or not image.mimetype.startswith("image/"):
        return jsonify({"error": "請上傳圖片"}), 400
    try:
        encoded = base64.b64encode(image.read()).decode("ascii")
        result = cgu_request(encoded, image.mimetype, "請分析這張環境照片，依照格式回傳結構化 JSON。")
        return jsonify(normalise(extract_json(result), mode))
    except requests.HTTPError as exc:
        detail = exc.response.text[:500] if exc.response is not None else str(exc)
        return jsonify({"error": "CGU API 呼叫失敗", "detail": detail}), 502
    except (ValueError, RuntimeError, KeyError) as exc:
        return jsonify({"error": str(exc)}), 502
    except Exception:
        app.logger.exception("CGU analysis failure")
        return jsonify({"error": "CGU 分析服務暫時無法使用"}), 500

@app.post("/api/chat")
def chat():
    body = request.get_json(silent=True) or {}
    question = str(body.get("question", "")).strip()
    if not question:
        return jsonify({"error": "question is required"}), 400
    try:
        prompt = json.dumps(
            {"question": question, "analysis": body.get("analysis") or {}},
            ensure_ascii=False,
        ) + '\n只輸出 JSON：{"answer":"繁體中文回答"}'
        raw = cgu_request(None, None, prompt)
        return jsonify({"answer": extract_json(raw).get("answer") or "請依照片風險逐項改善。"})
    except Exception as exc:
        return jsonify({"error": str(exc)}), 502

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5000")))
