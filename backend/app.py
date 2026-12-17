import os
from flask import Flask, jsonify

app = Flask(__name__)

@app.get("/api/health")
def health():
    return jsonify({"ok": True, "configured": bool(os.getenv("GEMINI_API_KEY")), "model": os.getenv("GEMINI_MODEL", "gemini-2.0-flash")})

@app.post("/api/analyze")
def analyze():
    return jsonify({"error": "後端已部署；請使用完整分析版本。"}), 501

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5000")))
