// v0.8.2 - MoveNet 안정화 + 로딩 진단 + 실시간 코칭
let routineJSON = null, detector, paused = false, rafId = null, ctx, video, overlay;

document.addEventListener("DOMContentLoaded", () => {
  ["#step2", "#step3", "#sessionArea"].forEach(sel =>
    document.querySelector(sel)?.classList.add("hidden")
  );
  document.getElementById("toStep2").onclick = () => showStep(2);
  document.getElementById("back1").onclick = () => showStep(1);
  document.getElementById("requestRoutine").onclick = requestRoutine;
  showStep(1);
});

// ✅ 사용자 입력값 수집
function collectUserInput() {
  const eq = Array.from(document.querySelectorAll(".eq:checked")).map(e => e.value);
  const iss = Array.from(document.querySelectorAll(".iss:checked")).map(e => e.value);
  return {
    sex: document.getElementById("sex").value,
    age: document.getElementById("age").value,
    height: document.getElementById("height").value,
    weight: document.getElementById("weight").value,
    bodyfat: document.getElementById("bodyfat").value,
    level: document.getElementById("level").value,
    environment: document.getElementById("environment").value,
    goal: document.getElementById("goal").value,
    targetWeight: document.getElementById("targetWeight")?.value || "",
    periodWeeks: document.getElementById("periodWeeks").value,
    daysPerWeek: document.getElementById("daysPerWeek").value,
    sleepHours: document.getElementById("sleepHours").value,
    diet: document.getElementById("diet").value,
    equipment: eq,
    issues: iss
  };
}

async function requestRoutine() {
  const btn = document.getElementById("requestRoutine");
  btn.disabled = true;
  btn.textContent = "AI 분석 중...";
  try {
    const res = await fetch("/api/routine", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(collectUserInput())
    });
    routineJSON = await res.json();
    renderRoutineCards(routineJSON.schedule);
    localStorage.setItem("ai_routine_v082", JSON.stringify(routineJSON));
    showStep(3);
    speak("맞춤 루틴이 준비됐습니다. 시작할 요일을 선택하세요.");
  } catch (e) {
    alert("루틴 생성 실패: " + e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "AI 루틴 추천받기 & 코칭 시작";
  }
}

function renderRoutineCards(schedule) {
  const wrap = document.getElementById("routineCards");
  wrap.innerHTML = "";
  const order = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  const label = { mon: "월", tue: "화", wed: "수", thu: "목", fri: "금", sat: "토", sun: "일" };
  order.forEach(day => {
    const exs = schedule[day] || [];
    const c = document.createElement("div");
    c.className = "routine-card";
    c.innerHTML = `
      <h3>${label[day]}요일</h3>
      ${exs.length
        ? exs.map(x => `<div>${x.name} (${x.sets}세트×${x.reps}회)</div>`).join("")
        : `<div class='rest-day'>휴식일 💤</div>`}
      ${exs.length ? `<button data-day='${day}' class='start-btn'>바로 시작</button>` : ""}
    `;
    wrap.appendChild(c);
  });
  wrap.querySelectorAll(".start-btn").forEach(b => b.onclick = e => startSessionForDay(e.target.dataset.day));
}

function startSessionForDay(day) {
  const today = routineJSON.schedule[day] || [];
  localStorage.setItem("currentSession", JSON.stringify({ day, list: today }));
  showStep(4);
  startCamera().then(() => bootCoach(today));
}

function showStep(n) {
  ["#step1", "#step2", "#step3", "#sessionArea"].forEach(sel =>
    document.querySelector(sel)?.classList.add("hidden")
  );
  document.querySelector(`#step${n}`)?.classList.remove("hidden");
  if (n === 4) document.getElementById("sessionArea").classList.remove("hidden");
}

// ---- 카메라 + PoseGuide ----
const Alias = {
  squat: ["스쿼트", "백 스쿼트", "고블렛"],
  pushup: ["푸쉬업", "팔굽혀펴기"],
  hip_hinge: ["데드리프트", "힙힌지"],
  plank: ["플랭크"],
  lunge: ["런지", "워킹", "리버스"]
};

function normalizeExercise(name = "") {
  name = name.toLowerCase();
  for (const k in Alias) {
    if (Alias[k].some(x => name.includes(x))) return k;
  }
  return "generic";
}

const PoseGuide = {
  squat: p => {
    const a = angle(p.hip, p.knee, p.ankle);
    if (a < 70) return ["너무 깊어요. 무릎 보호!", "warn"];
    if (a > 160) return ["조금 더 내려가세요.", "info"];
    return ["좋아요! 중심 유지.", "ok"];
  },
  pushup: p => {
    const a = angle(p.shoulder, p.elbow, p.wrist);
    if (a < 60) return ["너무 낮아요. 코어 유지!", "warn"];
    if (a > 175) return ["너무 위예요.", "info"];
    return ["좋아요! 일정한 속도.", "ok"];
  },
  hip_hinge: p => {
    const a = angle(p.shoulder, p.hip, p.knee);
    if (a < 80) return ["허리가 굽었어요! 척추를 펴세요.", "alert"];
    return ["좋아요. 엉덩이 뒤로.", "ok"];
  },
  plank: p => {
    const a = angle(p.shoulder, p.hip, p.ankle);
    if (a < 160) return ["허리 처짐! 복부 힘!", "alert"];
    return ["체간 유지 잘되고 있어요.", "ok"];
  },
  lunge: p => {
    const a = angle(p.hip, p.knee, p.ankle);
    if (a < 80) return ["무릎 굽힘 주의!", "warn"];
    return ["균형 좋아요.", "ok"];
  },
  generic: p => ["자세 안정 유지.", "info"]
};

function angle(a, b, c) {
  if (!a || !b || !c) return 180;
  const abx = b.x - a.x, aby = b.y - a.y;
  const cbx = b.x - c.x, cby = b.y - c.y;
  const dot = abx * cbx + aby * cby;
  const m1 = Math.hypot(abx, aby), m2 = Math.hypot(cbx, cby);
  return Math.acos(Math.max(-1, Math.min(1, dot / (m1 * m2)))) * 180 / Math.PI;
}

// ✅ 카메라 + MoveNet 초기화 (안정화)
async function startCamera() {
  video = document.getElementById("video");
  overlay = document.getElementById("overlay");
  ctx = overlay.getContext("2d");

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    video.srcObject = stream;
    await video.play();
  } catch (err) {
    alert("카메라 접근 권한이 필요합니다.");
    console.error("❌ Camera access failed:", err);
    return;
  }

  await new Promise(resolve => {
    if (video.readyState >= 2) resolve();
    else video.onloadedmetadata = resolve;
  });

  overlay.width = video.videoWidth || 640;
  overlay.height = video.videoHeight || 480;
  console.log("🎥 Video ready:", overlay.width, overlay.height);

  try {
    const backend = tf.getBackend();
    console.log("🧠 TensorFlow backend:", backend);
  } catch (e) {
    console.warn("⚠️ TensorFlow backend unavailable:", e);
  }

  const model = poseDetection.SupportedModels.MoveNet;
  try {
    detector = await poseDetection.createDetector(model, {
      modelType: poseDetection.movenet.modelType.SINGLEPOSE_LIGHTNING,
      enableSmoothing: true
    });
    console.log("✅ MoveNet loaded successfully");
  } catch (err) {
    console.error("❌ MoveNet load failed:", err);
    alert("AI 포즈 인식 모델을 불러오지 못했습니다. 잠시 후 다시 시도해주세요.");
    return;
  }

  console.log("🚀 Pose detection started");
}

// ✅ 자세 감지 루프
async function coachLoop(exName) {
  if (!detector || paused) return;

  let poses;
  try {
    poses = await detector.estimatePoses(video);
  } catch (e) {
    console.error("❌ Pose estimation failed:", e);
    return requestAnimationFrame(() => coachLoop(exName));
  }

  const p = poses[0];
  if (!p || !p.keypoints) {
    console.warn("⚠️ No pose detected");
    return requestAnimationFrame(() => coachLoop(exName));
  }

  ctx.clearRect(0, 0, overlay.width, overlay.height);
  p.keypoints.forEach(k => {
    if (k.score > 0.4) {
      ctx.beginPath();
      ctx.arc(k.x, k.y, 4, 0, 2 * Math.PI);
      ctx.fillStyle = "#22c55e";
      ctx.fill();
    }
  });

  const kp = {};
  p.keypoints.forEach(k => (kp[k.name] = { x: k.x, y: k.y, score: k.score }));
  const guide = PoseGuide[normalizeExercise(exName)] || PoseGuide.generic;
  const [msg, lvl] = guide({
    shoulder: kp["left_shoulder"] || kp["right_shoulder"],
    elbow: kp["left_elbow"] || kp["right_elbow"],
    wrist: kp["left_wrist"] || kp["right_wrist"],
    hip: kp["left_hip"] || kp["right_hip"],
    knee: kp["left_knee"] || kp["right_knee"],
    ankle: kp["left_ankle"] || kp["right_ankle"]
  });

  const fb = document.getElementById("feedback");
  fb.textContent = msg;
  fb.className = `feedback ${lvl}`;
  if (lvl !== "ok") speakOnce(msg);
  rafId = requestAnimationFrame(() => coachLoop(exName));
}

function bootCoach(list) {
  const first = list[0];
  if (!first) {
    showFeedback("휴식일입니다.");
    return;
  }
  showFeedback(`${first.name} 준비 중...`);
  coachLoop(first.name);
}

function showFeedback(msg) {
  const fb = document.getElementById("feedback");
  fb.textContent = msg;
}

function speakOnce(msg) {
  if (window._sp) return;
  const u = new SpeechSynthesisUtterance(msg);
  u.lang = "ko-KR";
  u.rate = 1;
  u.onstart = () => (window._sp = true);
  u.onend = () => (window._sp = false);
  window.speechSynthesis.speak(u);
}

function speak(msg) {
  const u = new SpeechSynthesisUtterance(msg);
  u.lang = "ko-KR";
  window.speechSynthesis.speak(u);
}
