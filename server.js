// v0.8.0 - AI Routine JSON Engine (GPT-5)
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import fetch from "node-fetch";

dotenv.config();
const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static("public"));

const OPENAI_API_URL = "https://api.openai.com/v1/chat/completions";
const MODEL = "gpt-4o-mini"; // ✅ GPT-5 모델 사용

const MAX_SETS = 5;
const MAX_REPS = 20;

// 기본 요일 구조
const emptySchedule = () => ({
  mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: []
});

app.post("/api/routine", async (req, res) => {
  try {
    const u = req.body || {};
    if (!process.env.OPENAI_API_KEY)
      return res.status(500).json({ error: "OPENAI_API_KEY 누락" });

    // ===== Prompt =====
    const prompt = `
너는 전문 피트니스 트레이너다.
아래 사용자의 데이터를 기반으로 현실적이고 안전한 1주 운동 루틴을 JSON 형식으로 생성해라.
설명문, 주석, 불필요한 문장은 절대 포함하지 말 것.

규칙:
- 주당 운동일수(daysPerWeek) 만큼만 운동일을 채우고 나머지는 휴식일([]).
- 체중이 높거나 초보자는 무리한 운동(점프, 버피 등) 제외.
- 감량=전신, 증량=복합, 유지=균형, 재활=가벼운 스트레칭 중심.
- 장비 없으면 맨몸/밴드로 대체.
- 각 운동은 {"name":"운동명","sets":숫자,"reps":숫자} 형식.
- 세트는 2~5, 반복은 6~15 범위.
- 반드시 아래 스키마로 JSON만 반환:

{
  "summary": {
    "gender": "", "age": 0, "height_cm": 0, "weight_kg": 0,
    "level": "", "goal": "", "environment": "", "equipment": [], "issues": [],
    "daysPerWeek": 0, "periodWeeks": 0, "sleepHours": 0, "diet": ""
  },
  "schedule": {
    "mon": [], "tue": [], "wed": [], "thu": [], "fri": [], "sat": [], "sun": []
  },
  "nutrition": { "tip": "" },
  "notes": { "coaching": "" }
}

사용자 정보:
성별:${u.sex}, 나이:${u.age}, 키:${u.height}, 몸무게:${u.weight}, 체지방:${u.bodyfat}
레벨:${u.level}, 환경:${u.environment}, 장비:${(u.equipment||[]).join(",")}
부상:${(u.issues||[]).join(",")}, 목표:${u.goal}
주당일수:${u.daysPerWeek}, 수면:${u.sleepHours}, 기간:${u.periodWeeks}, 식단:${u.diet}
`;

    const r = await fetch(OPENAI_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [
          { role: "system", content: "반드시 JSON 객체로만 응답하라." },
          { role: "user", content: prompt }
        ],
        temperature: 0.6,
        response_format: { type: "json_object" }
      }),
    });

    const data = await r.json();
    const content = data?.choices?.[0]?.message?.content || "{}";
    console.log("🔥 GPT 응답 원본:", content);
    let json = {};
    try { json = JSON.parse(content); }
    catch { return res.status(502).json({ error: "AI JSON 파싱 실패", raw: content }); }

    // 세트/반복 보정 및 휴식일 처리
    json.schedule = { ...emptySchedule(), ...(json.schedule || {}) };
    Object.values(json.schedule).forEach(arr => {
      arr.forEach(ex => {
        if (ex.sets > MAX_SETS) ex.sets = MAX_SETS;
        if (ex.reps > MAX_REPS) ex.reps = MAX_REPS;
      });
    });

    const want = Number(u.daysPerWeek || json?.summary?.daysPerWeek || 7);
    const order = ["mon","tue","wed","thu","fri","sat","sun"];
    const filled = order.filter(k => (json.schedule[k]||[]).length>0);
    if (filled.length > want) filled.slice(want).forEach(k => json.schedule[k]=[]);

    return res.json(json);
  } catch (e) {
    console.error("❌ 루틴 생성 실패:", e);
    res.status(500).json({ error: "루틴 생성 실패", detail: e.message });
  }
});

app.get("*", (req,res)=>res.sendFile(process.cwd()+"/public/index.html"));
app.listen(PORT, ()=>console.log(`✅ v0.8.0 API on http://localhost:${PORT}`));
